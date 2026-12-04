use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    io::Read,
    path::{Path, PathBuf},
    time::{Duration, UNIX_EPOCH},
};

#[derive(Deserialize)]
pub struct Source {
    filename: String,
    #[serde(default)]
    subfolder: String,
}

#[derive(Default, Deserialize, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    #[default]
    Recipe,
    Combo,
    #[serde(skip)]
    ComboList,
    #[serde(skip)]
    ModelCombos,
    Prompt,
}

#[derive(Deserialize)]
pub struct Store {
    root: PathBuf,
    db: PathBuf,
}

#[derive(Deserialize)]
struct Material {
    kind: Option<String>,
    timestamp: Option<f64>,
    source: Option<MaterialSource>,
}
#[derive(Deserialize)]
struct MaterialSource {
    image: Option<Source>,
}

#[derive(Deserialize)]
struct Combo {
    name: Option<String>,
    source_image: Option<Source>,
}

// For the full list a missing name defaults to the stem, while an explicit JSON null is blank.
#[derive(Deserialize)]
struct ListCombo {
    #[serde(default, deserialize_with = "list_name")]
    name: Option<String>,
    source_image: Option<Source>,
}

fn list_name<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Option<String>, D::Error> {
    Ok(Some(
        Option::<String>::deserialize(input)?.unwrap_or_default(),
    ))
}

#[derive(Deserialize)]
struct Recipe {
    #[serde(default)]
    name: String,
    #[serde(default)]
    timestamp: f64,
    source_image: Option<Source>,
}

#[derive(Serialize)]
pub struct Kept {
    filename: String,
    name: String,
}

#[derive(Serialize)]
pub struct SkippedCombos {
    count: i64,
    first_file: String,
}

#[derive(Serialize)]
pub struct Lookup {
    #[serde(skip_serializing_if = "Option::is_none")]
    skipped_combos: Option<SkippedCombos>,
    recipe: Option<Kept>,
    parsed: usize,
}

pub(crate) fn reconcile(
    root: &Path,
    db: &Path,
    kind: Kind,
) -> Result<(crate::db::Db, usize), Box<dyn std::error::Error>> {
    reconcile_files(root, db, kind, false)
}

fn reconcile_files(
    root: &Path,
    db: &Path,
    kind: Kind,
    refresh: bool,
) -> Result<(crate::db::Db, usize), Box<dyn std::error::Error>> {
    let handle = crate::db::open(db)?;
    let mut conn = handle.borrow_mut();
    conn.busy_timeout(Duration::from_secs(30))?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS recipes (
        file TEXT PRIMARY KEY, modified INTEGER NOT NULL, bytes INTEGER NOT NULL,
        folder TEXT, image TEXT, name TEXT NOT NULL, created REAL NOT NULL
    ); CREATE INDEX IF NOT EXISTS source ON recipes(folder,image,created);",
    )?;
    if matches!(kind, Kind::Combo | Kind::ComboList) {
        tx.execute_batch(
            "CREATE TABLE IF NOT EXISTS issues(file TEXT PRIMARY KEY, message TEXT NOT NULL)",
        )?;
    }
    if matches!(kind, Kind::ModelCombos) {
        crate::combo_models::schema(&tx)?;
    }
    let mut known: HashMap<String, (i64, i64)> = tx
        .prepare("SELECT file,modified,bytes FROM recipes")?
        .query_map([], |row| Ok((row.get(0)?, (row.get(1)?, row.get(2)?))))?
        .collect::<rusqlite::Result<_>>()?;
    let mut parsed = 0;
    let root = root.canonicalize()?;
    let mut buffer = Vec::new();
    for entry in fs::read_dir(&root)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        let key = entry
            .file_name()
            .into_string()
            .map_err(|_| "non-UTF-8 record filename")?;
        if !matches!(kind, Kind::Recipe) && key.starts_with('.') {
            continue;
        }
        let metadata = entry.metadata()?;
        let metadata = if crate::history::is_link(&metadata) {
            let target = path.canonicalize()?;
            if !target.starts_with(&root) {
                return Err(format!("record link leaves its folder: {key}").into());
            }
            target.metadata()?
        } else {
            metadata
        };
        if !metadata.is_file() {
            continue;
        }
        let stamp = i64::try_from(metadata.modified()?.duration_since(UNIX_EPOCH)?.as_nanos())?;
        let bytes = i64::try_from(metadata.len())?;
        if known.remove(&key) == Some((stamp, bytes)) && !refresh {
            continue;
        }
        const LIMIT: u64 = 32 * 1024 * 1024;
        if matches!(kind, Kind::ModelCombos) && bytes > 2 * 1024 * 1024 {
            tx.execute("DELETE FROM refs WHERE file=?", [&key])?;
            tx.execute(
                "INSERT OR REPLACE INTO recipes VALUES(?,?,?,NULL,NULL,?,0)",
                params![key, stamp, bytes, key],
            )?;
            tx.execute(
                "INSERT OR REPLACE INTO issues VALUES(?,?)",
                params![key, "Combo exceeds 2 MiB"],
            )?;
            continue;
        }
        if matches!(kind, Kind::Combo | Kind::ComboList) {
            tx.execute("DELETE FROM issues WHERE file=?", [&key])?;
            if matches!(kind, Kind::ComboList) && bytes > 2 * 1024 * 1024 {
                record_bad_combo(&tx, &key, stamp, bytes, "Combo exceeds 2 MiB")?;
                continue;
            }
            if bytes > LIMIT as i64 {
                record_bad_combo(&tx, &key, stamp, bytes, "Combo exceeds 32 MiB")?;
                continue;
            }
        }
        if bytes > LIMIT as i64 {
            return Err(format!("record exceeds 32 MiB: {key}").into());
        }
        buffer.clear();
        fs::File::open(&path)?
            .take(LIMIT + 1)
            .read_to_end(&mut buffer)?;
        if buffer.len() as i64 != bytes {
            return Err(format!("record changed during lookup: {key}").into());
        }
        // Serde skips workflow, thumbnails and parameter trees without constructing them.
        let recipe = match kind {
            Kind::Recipe => serde_json::from_slice(&buffer),
            Kind::Prompt => serde_json::from_slice::<Material>(&buffer).map(|m| Recipe {
                name: String::new(),
                timestamp: m.timestamp.unwrap_or_default(),
                source_image: m
                    .source
                    .filter(|_| m.kind.as_deref() == Some("prompt_plan"))
                    .and_then(|s| s.image),
            }),
            Kind::ModelCombos => Ok(Recipe {
                name: crate::combo_models::record(&tx, &key, &buffer)?,
                timestamp: 0.0,
                source_image: None,
            }),
            Kind::Combo | Kind::ComboList => (if matches!(kind, Kind::ComboList) {
                serde_json::from_slice::<ListCombo>(&buffer).map(|c| Combo {
                    name: c.name,
                    source_image: c.source_image,
                })
            } else {
                serde_json::from_slice::<Combo>(&buffer)
            })
            .map(|combo| Recipe {
                name: combo
                    .name
                    .unwrap_or_else(|| key.strip_suffix(".json").unwrap_or(&key).to_owned()),
                timestamp: 0.0,
                source_image: combo.source_image,
            }),
        };
        let recipe = match recipe {
            Ok(recipe) => recipe,
            Err(error) if matches!(kind, Kind::Combo | Kind::ComboList) => {
                record_bad_combo(&tx, &key, stamp, bytes, &error.to_string())?;
                parsed += 1;
                continue;
            }
            Err(error) => return Err(format!("{key}: {error}").into()),
        };
        let (subfolder, image) = recipe
            .source_image
            .as_ref()
            .map(|s| (Some(&s.subfolder), Some(&s.filename)))
            .unwrap_or_default();
        tx.execute(
            "INSERT OR REPLACE INTO recipes VALUES(?,?,?,?,?,?,?)",
            params![
                key,
                stamp,
                bytes,
                subfolder,
                image,
                recipe.name,
                recipe.timestamp
            ],
        )?;
        parsed += 1;
    }
    for removed in known.keys() {
        if matches!(kind, Kind::Combo | Kind::ComboList) {
            tx.execute("DELETE FROM issues WHERE file=?", [removed])?;
        }
        tx.execute("DELETE FROM recipes WHERE file=?1", [removed])?;
    }
    tx.commit()?;
    drop(conn);
    Ok((handle, parsed))
}

fn record_bad_combo(
    tx: &rusqlite::Transaction,
    file: &str,
    stamp: i64,
    bytes: i64,
    message: &str,
) -> rusqlite::Result<()> {
    tx.execute(
        "INSERT OR REPLACE INTO recipes VALUES(?,?,?,NULL,NULL,?,0)",
        params![file, stamp, bytes, file],
    )?;
    tx.execute("INSERT INTO issues VALUES(?,?)", params![file, message])?;
    Ok(())
}

fn first_kept(conn: &Connection, folder: &str, image: &str) -> rusqlite::Result<Option<Kept>> {
    conn.query_row("SELECT file,name FROM recipes WHERE folder=? AND image=? ORDER BY created DESC,file LIMIT 1",
        params![folder, image], |r| Ok(Kept { filename: r.get(0)?, name: r.get(1)? })).optional()
}

fn combo_issues(conn: &Connection) -> rusqlite::Result<Option<SkippedCombos>> {
    conn.query_row(
        "SELECT count(*),min(file) FROM issues HAVING count(*)>0",
        [],
        |r| {
            Ok(SkippedCombos {
                count: r.get(0)?,
                first_file: r.get(1)?,
            })
        },
    )
    .optional()
}

pub fn lookup(
    root: &Path,
    db: &Path,
    folder: &str,
    filename: &str,
    kind: Kind,
) -> Result<Lookup, Box<dyn std::error::Error>> {
    let (handle, parsed) = reconcile(root, db, kind)?;
    let conn = handle.borrow();
    let recipe = first_kept(&conn, folder, filename)?;
    let skipped_combos = if matches!(kind, Kind::Combo | Kind::ComboList) {
        combo_issues(&conn)?
    } else {
        None
    };
    Ok(Lookup {
        recipe,
        parsed,
        skipped_combos,
    })
}

#[derive(Serialize)]
pub struct Menu {
    #[serde(skip_serializing_if = "Option::is_none")]
    skipped_combos: Option<SkippedCombos>,
    recipe: Option<Kept>,
    combo: Option<Kept>,
    prompt_files: Result<Vec<String>, String>,
}

fn prompt_files(
    conn: &Connection,
    folder: &str,
    image: &str,
) -> Result<Vec<String>, Box<dyn std::error::Error>> {
    Ok(conn
        .prepare(
            "SELECT file FROM recipes WHERE folder=? AND image=? ORDER BY created DESC,file DESC",
        )?
        .query_map(params![folder, image], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn menu(
    recipe: Store,
    combo: Store,
    prompt: Store,
    folder: &str,
    image: &str,
) -> Result<Menu, Box<dyn std::error::Error>> {
    let source = Source {
        filename: image.into(),
        subfolder: folder.into(),
    };
    let mut result = page(recipe, combo, prompt, &[source])?;
    let mut row = result.rows.remove(0); // one row per supplied source, in order
    row.skipped_combos = result.skipped_combos;
    Ok(row)
}

#[derive(Serialize)]
pub struct Page {
    rows: Vec<Menu>,
    #[serde(skip_serializing_if = "Option::is_none")]
    skipped_combos: Option<SkippedCombos>,
}

fn read_store(store: &Store, kind: Kind) -> Result<crate::db::Db, Box<dyn std::error::Error>> {
    Ok(reconcile(&store.root, &store.db, kind)
        .inspect_err(|_| crate::db::discard())?
        .0)
}

pub fn page(
    recipe: Store,
    combo: Store,
    prompt: Store,
    sources: &[Source],
) -> Result<Page, Box<dyn std::error::Error>> {
    if !(1..=50).contains(&sources.len()) {
        return Err("expected 1 to 50 gallery images".into());
    }
    let recipes = read_store(&recipe, Kind::Recipe)?;
    let combos = read_store(&combo, Kind::Combo)?;
    let prompts = read_store(&prompt, Kind::Prompt).map_err(|e| e.to_string());
    let mut recipe_db = recipes.try_borrow_mut()?;
    let recipes = recipe_db.transaction()?;
    let mut combo_db = combos.try_borrow_mut()?;
    let combos = combo_db.transaction()?;
    let mut prompt_db = prompts
        .as_ref()
        .ok()
        .map(|db| db.try_borrow_mut())
        .transpose()?;
    let snapshot = prompt_db.as_mut().map(|db| db.transaction()).transpose()?;
    let skipped_combos = combo_issues(&combos)?;
    let mut rows = Vec::with_capacity(sources.len());
    for Source {
        subfolder,
        filename,
    } in sources
    {
        rows.push(Menu {
            skipped_combos: None,
            recipe: first_kept(&recipes, subfolder, filename)?,
            combo: first_kept(&combos, subfolder, filename)?,
            prompt_files: match &snapshot {
                Some(conn) => prompt_files(conn, subfolder, filename).map_err(|e| e.to_string()),
                None => Err(prompts.as_ref().unwrap_err().clone()),
            },
        });
    }
    Ok(Page {
        rows,
        skipped_combos,
    })
}

// One ordered scan per store, preserving the Python list's first-winner and insertion order.
type SavedRow = (String, String, String, String);

#[derive(Serialize)]
pub struct All {
    recipes: Vec<SavedRow>,
    combos: Vec<SavedRow>,
    check_combos: Vec<String>,
    prompt_files: Result<Vec<String>, String>,
}

fn saved_rows(conn: &Connection, sql: &str) -> rusqlite::Result<Vec<SavedRow>> {
    conn.prepare(sql)?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
        .collect()
}

pub fn all(
    recipe: Store,
    combo: Store,
    prompt: Store,
    refresh: bool,
) -> Result<All, Box<dyn std::error::Error>> {
    let read = |store: &Store, kind| {
        reconcile_files(&store.root, &store.db, kind, refresh)
            .inspect_err(|_| crate::db::discard())
            .map(|(db, _)| db)
    };
    let recipes = read(&recipe, Kind::Recipe)?;
    let combos = read(&combo, Kind::ComboList)?;
    let prompt_files = (|| -> Result<Vec<String>, Box<dyn std::error::Error>> {
        let db = read(&prompt, Kind::Prompt)?;
        Ok(db
            .borrow()
            .prepare(
                "SELECT file FROM recipes WHERE image IS NOT NULL ORDER BY created DESC,file DESC",
            )?
            .query_map([], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?)
    })()
    .map_err(|e| e.to_string());
    // A typed projection can reject a readable legacy dictionary. Only these files need Python.
    let check_combos = combos
        .borrow()
        .prepare("SELECT file FROM issues ORDER BY file")?
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(All {
        check_combos,
        recipes: saved_rows(
            &recipes.borrow(),
            "SELECT folder,image,file,name FROM recipes WHERE image != '' ORDER BY created DESC,file",
        )?,
        combos: saved_rows(
            &combos.borrow(),
            "SELECT folder,image,file,name FROM recipes WHERE image != '' AND bytes<=2097152 ORDER BY file",
        )?,
        prompt_files,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconciles_per_output_without_reading_unchanged_recipes() {
        let scratch = std::env::temp_dir().join(format!(
            "amb-recipe-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let root = scratch.join("recipes");
        fs::create_dir_all(&root).unwrap();
        let db = scratch.join("index.sqlite");
        let put = |file: &str, folder: &str, timestamp| {
            fs::write(root.join(file), serde_json::json!({"name":file,"timestamp":timestamp,
                "workflow":{"nodes":[{"nodes":[1,2,3]}]}, "source_image":{"filename":"1.png","subfolder":folder}}).to_string()).unwrap();
        };
        put("first.json", "A", 1);
        put("second.json", "A", 2);
        put("other.json", "B", 3);
        let query = || lookup(&root, &db, "A", "1.png", Kind::Recipe);
        let first = query().unwrap();
        assert_eq!(first.parsed, 3);
        assert_eq!(first.recipe.unwrap().filename, "second.json");
        assert_eq!(query().unwrap().parsed, 0);
        put("second.json", "elsewhere", 4);
        let moved = query().unwrap();
        assert_eq!(moved.parsed, 1);
        assert_eq!(moved.recipe.unwrap().filename, "first.json");
        fs::write(root.join("bad.json"), b"{").unwrap();
        assert!(query().is_err());
        fs::remove_file(root.join("bad.json")).unwrap();
        fs::remove_file(root.join("first.json")).unwrap();
        assert!(query().unwrap().recipe.is_none());
        put("z.json", "A", 99);
        put("a.json", "A", 1);
        fs::write(root.join(".legacy_imported.json"), b"ignored").unwrap();
        let combo = lookup(
            &root,
            &scratch.join("combo.sqlite"),
            "A",
            "1.png",
            Kind::Combo,
        )
        .unwrap();
        assert_eq!(combo.recipe.unwrap().filename, "a.json");
        let combo_db = scratch.join("combo.sqlite");
        fs::write(root.join("a.json"), "{").unwrap();
        let damaged = || lookup(&root, &combo_db, "A", "1.png", Kind::Combo).unwrap();
        let partial = damaged();
        assert_eq!(partial.recipe.unwrap().filename, "z.json");
        assert_eq!(partial.skipped_combos.unwrap().first_file, "a.json");
        assert_eq!(damaged().parsed, 0);
        assert_eq!(fs::read(root.join("a.json")).unwrap(), b"{");
        put("a.json", "A", 12);
        let restored = damaged();
        assert_eq!(restored.recipe.unwrap().filename, "a.json");
        assert!(restored.skipped_combos.is_none());
        fs::write(root.join("z.json"), "[]").unwrap();
        assert_eq!(damaged().skipped_combos.unwrap().count, 1);
        fs::remove_file(root.join("z.json")).unwrap();
        assert!(damaged().skipped_combos.is_none());
        let prompt = Store {
            root: root.clone(),
            db: scratch.join("prompt.sqlite"),
        };
        for file in ["older.json", "z-prompt.json"] {
            fs::write(root.join(file), r#"{"kind":"prompt_plan","timestamp":7,"source":{"image":{"filename":"1.png","subfolder":"A"}}}"#).unwrap();
        }
        assert_eq!(
            prompt_files(
                &reconcile(&prompt.root, &prompt.db, Kind::Prompt)
                    .unwrap()
                    .0
                    .borrow(),
                "A",
                "1.png"
            )
            .unwrap(),
            ["z-prompt.json", "older.json"]
        );
        fs::remove_dir_all(scratch).unwrap();
    }
}
