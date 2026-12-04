use crate::png;
use rayon::prelude::*;
use rusqlite::{OptionalExtension, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use walkdir::WalkDir;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const MAX_FILES: usize = 100_000;

struct Changed {
    path: PathBuf,
    key: String,
    stamp: i64,
    bytes: i64,
}

#[derive(Serialize)]
pub struct Image {
    filename: String,
    subfolder: String,
    mtime: f64,
    #[serde(skip)]
    stamp: i64,
}

impl Image {
    fn bookmark(&self) -> String {
        let separator = if self.subfolder.is_empty() { "" } else { "/" };
        format!(
            "{}:{}{}{}",
            self.stamp, self.subfolder, separator, self.filename
        )
    }
}

#[derive(Serialize)]
pub struct Page {
    images: Vec<Image>,
    start: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    bounds: Option<[String; 2]>,
    total: u32,
    skipped: u32,
    issue: Option<String>,
    parsed: usize,
}

impl Page {
    pub fn brief(self) -> serde_json::Value {
        let paths = self
            .images
            .into_iter()
            .take(3)
            .map(|i| {
                if i.subfolder.is_empty() {
                    i.filename
                } else {
                    format!("{}/{}", i.subfolder, i.filename)
                }
            })
            .collect::<Vec<_>>();
        let mut result = serde_json::json!({"total": self.total, "images": paths});
        if self.skipped > 0 {
            result["unreadable_pngs"] = self.skipped.into();
        }
        result
    }
}

pub(crate) fn is_link(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        metadata.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        metadata.is_symlink()
    }
}

fn output_key(root: &Path, path: &Path) -> Result<String> {
    Ok(path
        .strip_prefix(root)?
        .to_str()
        .ok_or("non-UTF-8 output name")?
        .replace(std::path::MAIN_SEPARATOR, "/"))
}

fn sync(tx: &Transaction<'_>, root: &Path) -> Result<usize> {
    let mut known: HashMap<String, (i64, i64)> = tx
        .prepare("SELECT path,stamp,bytes FROM files")?
        .query_map([], |r| Ok((r.get(0)?, (r.get(1)?, r.get(2)?))))?
        .collect::<rusqlite::Result<_>>()?;
    let mut changed = Vec::new();
    let mut files = 0;
    let mut entries = 0;
    let mut walk = WalkDir::new(root)
        .min_depth(1)
        .follow_links(false)
        .into_iter();
    while let Some(entry) = walk.next() {
        let entry = entry?;
        entries += 1;
        if entries > 500_000 || entry.depth() > 128 {
            return Err("output directory exceeds traversal limit".into());
        }
        if entry.file_type().is_symlink() {
            continue;
        }
        let path = entry.path();
        if !entry.file_type().is_dir()
            && !path
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("png"))
        {
            continue;
        }
        let metadata = entry.metadata()?;
        if is_link(&metadata) {
            if entry.file_type().is_dir() {
                walk.skip_current_dir();
            }
            continue;
        }
        if !metadata.is_file() {
            continue;
        }
        files += 1;
        if files > MAX_FILES {
            return Err("output directory exceeds 100000 PNGs".into());
        }
        let key = output_key(root, path)?;
        let stamp = i64::try_from(metadata.modified()?.duration_since(UNIX_EPOCH)?.as_nanos())?;
        let bytes = i64::try_from(metadata.len())?;
        if known.remove(&key) != Some((stamp, bytes)) {
            changed.push(Changed {
                path: path.to_owned(),
                key,
                stamp,
                bytes,
            });
        }
    }
    let mut remove = tx.prepare("DELETE FROM files WHERE path=?1")?;
    for removed in known.keys() {
        remove.execute([removed])?;
    }
    write_changes(tx, root, &changed)
}

fn write_changes(tx: &Transaction<'_>, root: &Path, changed: &[Changed]) -> Result<usize> {
    let count = changed.len();
    if count == 0 {
        return Ok(0);
    }
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(std::thread::available_parallelism()?.get().min(4))
        .build()?;
    let mut remove = tx.prepare("DELETE FROM files WHERE path=?1")?;
    let mut insert = tx.prepare("INSERT INTO files(path,stamp,bytes,issue) VALUES(?,?,?,?)")?;
    let mut link = tx.prepare("INSERT INTO refs(model,path,stamp) VALUES(?,?,?)")?;
    for batch in changed.chunks(32) {
        let data: Vec<_> = pool.install(|| {
            batch
                .par_iter()
                .map(|file| {
                    let actual = file.path.canonicalize()?;
                    if !actual.starts_with(root) {
                        return Err(std::io::Error::other("output moved outside root"));
                    }
                    png::references(&actual)
                })
                .collect()
        });
        for (file, result) in batch.iter().zip(data) {
            remove.execute([&file.key])?;
            let issue = result.as_ref().err().map(ToString::to_string);
            insert.execute(params![file.key, file.stamp, file.bytes, issue])?;
            if let Ok(names) = result {
                for name in names {
                    link.execute(params![name, file.key, file.stamp])?;
                }
            }
        }
    }
    Ok(count)
}

/// ComfyUI reports saved files through its job history. Inspect these without walking
/// unrelated outputs. Missing or linked entries are reconciled by the next full scan.
fn sync_saved(tx: &Transaction<'_>, root: &Path, saved: BTreeSet<&String>) -> Result<usize> {
    let mut known = tx.prepare("SELECT stamp,bytes FROM files WHERE path=?1")?;
    let mut changed = Vec::new();
    let mut checked = BTreeSet::new();
    for hint in saved {
        let mut path = root.to_owned();
        let mut metadata = None;
        for part in hint.split('/') {
            if part.is_empty() || part == "." || part == ".." || part.contains([':', '\\', '\0']) {
                return Err("invalid saved output path".into());
            }
            path.push(part);
            match fs::symlink_metadata(&path) {
                Ok(info) if !is_link(&info) => metadata = Some(info),
                Ok(_) => {
                    metadata = None;
                    break;
                }
                Err(err)
                    if matches!(
                        err.kind(),
                        std::io::ErrorKind::NotFound | std::io::ErrorKind::NotADirectory
                    ) =>
                {
                    metadata = None;
                    break;
                }
                Err(err) => return Err(err.into()),
            }
        }
        let Some(info) = metadata.filter(|m| m.is_file()) else {
            continue;
        };
        if !path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("png"))
        {
            continue;
        }
        // Use the spelling stored on disk, as the directory walk does on Windows.
        let path = path.canonicalize()?;
        let key = output_key(root, &path)?;
        if !checked.insert(key.clone()) {
            continue;
        }
        let stamp = i64::try_from(info.modified()?.duration_since(UNIX_EPOCH)?.as_nanos())?;
        let bytes = i64::try_from(info.len())?;
        let previous = known
            .query_row([&key], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?;
        if previous != Some((stamp, bytes)) {
            changed.push(Changed {
                path,
                key,
                stamp,
                bytes,
            });
        }
    }
    let parsed = write_changes(tx, root, &changed)?;
    if parsed > 0
        && tx.query_row("SELECT count(*) FROM files", [], |r| r.get::<_, i64>(0))?
            > MAX_FILES as i64
    {
        return Err("output directory exceeds 100000 PNGs".into());
    }
    Ok(parsed)
}

#[derive(Deserialize)]
struct SavedJob {
    id: String,
    paths: Option<Vec<String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Adjacent {
    Before(i64, String),
    After(i64, String),
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Query {
    root: PathBuf,
    db: PathBuf,
    model: String,
    offset: u32,
    adjacent: Option<Adjacent>,
    limit: u32,
    refresh: bool,
    #[serde(default)]
    filter: String,
    #[serde(default)]
    jobs: Vec<SavedJob>,
}

pub fn page(query: Query) -> Result<Page> {
    let Query {
        root,
        db,
        model,
        offset,
        adjacent,
        limit,
        refresh,
        filter,
        jobs,
    } = query;
    if filter.len() > 512
        || filter.contains('\0')
        || model.is_empty()
        || model.len() > 1024
        || model.contains(['/', '\\', '\0'])
        || !(1..=100_000).contains(&limit)
    {
        return Err("invalid model name or limit".into());
    }
    let root = root.canonicalize()?;
    let handle = crate::db::open(&db)?;
    let mut conn = handle.borrow_mut();
    conn.busy_timeout(Duration::from_secs(120))?;
    conn.execute_batch("PRAGMA foreign_keys=ON;")?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS state(last_sync INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS seen_job(id TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY, stamp INTEGER NOT NULL, bytes INTEGER NOT NULL, issue TEXT);
      CREATE TABLE IF NOT EXISTS refs(model TEXT NOT NULL,path TEXT NOT NULL REFERENCES files(path) ON DELETE CASCADE,stamp INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS by_model ON refs(model,stamp DESC,path DESC);
      CREATE INDEX IF NOT EXISTS by_path ON refs(path);
      CREATE INDEX IF NOT EXISTS issues ON files(path) WHERE issue IS NOT NULL;")?;
    let now = || {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|t| t.as_secs() as i64)
    };
    let last: Option<i64> = tx.query_row("SELECT max(last_sync) FROM state", [], |r| r.get(0))?;
    let age = now()?;
    let seen: Option<String> = tx
        .query_row("SELECT id FROM seen_job", [], |r| r.get(0))
        .optional()?;
    let cursor = jobs.iter().position(|job| Some(&job.id) == seen.as_ref());
    let pending = &jobs[cursor.map_or(0, |i| i + 1)..];
    let gap = jobs.len() == 8 && cursor.is_none();
    let full = refresh || gap || pending.iter().any(|job| job.paths.is_none());
    let parsed = if full || last.is_none_or(|t| !(0..10).contains(&(age - t))) {
        let parsed = sync(&tx, &root)?;
        tx.execute("DELETE FROM state", [])?;
        tx.execute("INSERT INTO state VALUES(?)", [now()?])?;
        parsed
    } else if !pending.is_empty() {
        let paths = pending
            .iter()
            .filter_map(|job| job.paths.as_ref())
            .flatten()
            .collect();
        sync_saved(&tx, &root, paths)?
    } else {
        0
    };
    if let Some(last_job) = pending.last() {
        tx.execute("DELETE FROM seen_job", [])?;
        tx.execute("INSERT INTO seen_job VALUES(?)", [&last_job.id])?;
    }
    let name = model.to_lowercase();
    let filter = filter.trim().replace('\\', "/").to_ascii_lowercase();
    let total = tx.query_row(
        "SELECT count(*) FROM refs WHERE model=?1 AND (?2='' OR instr(lower(path),?2)>0)",
        params![name, filter],
        |r| r.get(0),
    )?;
    let (skipped, issue) = tx.query_row(
        "SELECT count(*),min(path || ': ' || issue) FROM files WHERE issue IS NOT NULL",
        [],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    // Count from the same ordering key even when the original file was removed.
    // The direction enum selects the operator; all request data stays bound.
    let (start, limit) = if let Some(edge) = adjacent {
        let (stamp, path, operator) = match &edge {
            Adjacent::Before(stamp, path) => (stamp, path, ">"),
            Adjacent::After(stamp, path) => (stamp, path, ">="),
        };
        let rank: u32 = tx.query_row(
            &format!(
                "SELECT count(*) FROM refs WHERE model=?1 AND (stamp,path) {operator} (?3,?4)
             AND (?2='' OR instr(lower(path),?2)>0)"
            ),
            params![name, filter, stamp, path],
            |r| r.get(0),
        )?;
        match edge {
            Adjacent::Before(..) => (rank.saturating_sub(limit), limit.min(rank)),
            Adjacent::After(..) => (rank, limit),
        }
    } else {
        (offset, limit)
    };
    let images = tx.prepare("SELECT path,stamp FROM refs WHERE model=?1 AND (?2='' OR instr(lower(path),?2)>0) ORDER BY stamp DESC,path DESC LIMIT ?3 OFFSET ?4")?
        .query_map(params![name,filter,limit,start], |r| {
            let path: String = r.get(0)?;
            let (subfolder, filename) = path.rsplit_once('/').unwrap_or(("", &path));
            let stamp: i64 = r.get(1)?;
            Ok(Image { subfolder:subfolder.to_owned(), filename:filename.to_owned(), mtime:stamp as f64 / 1e9, stamp })
        })?.collect::<rusqlite::Result<Vec<_>>>()?;
    let bounds = images
        .first()
        .zip(images.last())
        .map(|(first, last)| [first.bookmark(), last.bookmark()]);
    tx.commit()?;
    Ok(Page {
        images,
        bounds,
        start,
        total,
        skipped,
        issue,
        parsed,
    })
}
