use crate::png;
use rayon::prelude::*;
use rusqlite::{Connection, Transaction, TransactionBehavior, params};
use serde::Serialize;
use std::collections::HashMap;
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
}

#[derive(Serialize)]
pub struct Page {
    images: Vec<Image>,
    total: u32,
    skipped: u32,
    issue: Option<String>,
    parsed: usize,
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
        let metadata = fs::symlink_metadata(path)?;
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
        let key = path
            .strip_prefix(root)?
            .to_str()
            .ok_or("non-UTF-8 output name")?
            .replace(std::path::MAIN_SEPARATOR, "/");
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
    let count = changed.len();
    let mut remove = tx.prepare("DELETE FROM files WHERE path=?1")?;
    for removed in known.keys() {
        remove.execute([removed])?;
    }
    if count == 0 {
        return Ok(0);
    }
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(std::thread::available_parallelism()?.get().min(4))
        .build()?;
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

pub fn page(
    root: &Path,
    db: &Path,
    model: &str,
    offset: u32,
    limit: u32,
    refresh: bool,
    filter: &str,
) -> Result<Page> {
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
    let mut conn = Connection::open(db)?;
    conn.busy_timeout(Duration::from_secs(120))?;
    conn.execute_batch("PRAGMA foreign_keys=ON;")?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS state(last_sync INTEGER NOT NULL);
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
    let parsed = if refresh || last.is_none_or(|t| !(0..10).contains(&(age - t))) {
        let parsed = sync(&tx, &root)?;
        tx.execute("DELETE FROM state", [])?;
        tx.execute("INSERT INTO state VALUES(?)", [now()?])?;
        parsed
    } else {
        0
    };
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
    let images = tx.prepare("SELECT path,stamp FROM refs WHERE model=?1 AND (?2='' OR instr(lower(path),?2)>0) ORDER BY stamp DESC,path DESC LIMIT ?3 OFFSET ?4")?
        .query_map(params![name,filter,limit,offset], |r| {
            let path: String = r.get(0)?;
            let (subfolder, filename) = path.rsplit_once('/').unwrap_or(("", &path));
            Ok(Image { subfolder:subfolder.to_owned(), filename:filename.to_owned(), mtime:r.get::<_,i64>(1)? as f64 / 1e9 })
        })?.collect::<rusqlite::Result<_>>()?;
    tx.commit()?;
    Ok(Page {
        images,
        total,
        skipped,
        issue,
        parsed,
    })
}
