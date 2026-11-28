use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    io::Read,
    path::Path,
    time::{Duration, UNIX_EPOCH},
};

#[derive(Deserialize)]
struct Source {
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
}

#[derive(Deserialize)]
struct Combo {
    name: Option<String>,
    source_image: Option<Source>,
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
pub struct Lookup {
    recipe: Option<Kept>,
    parsed: usize,
}

pub fn lookup(
    root: &Path,
    db: &Path,
    folder: &str,
    filename: &str,
    kind: Kind,
) -> Result<Lookup, Box<dyn std::error::Error>> {
    let mut conn = Connection::open(db)?;
    conn.busy_timeout(Duration::from_secs(30))?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS recipes (
        file TEXT PRIMARY KEY, modified INTEGER NOT NULL, bytes INTEGER NOT NULL,
        folder TEXT, image TEXT, name TEXT NOT NULL, created REAL NOT NULL
    ); CREATE INDEX IF NOT EXISTS source ON recipes(folder,image,created);",
    )?;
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
            .map_err(|_| "non-UTF-8 recipe filename")?;
        if matches!(kind, Kind::Combo) && key.starts_with('.') {
            continue;
        }
        let metadata = entry.metadata()?;
        let metadata = if crate::history::is_link(&metadata) {
            let target = path.canonicalize()?;
            if !target.starts_with(&root) {
                return Err(format!("recipe link leaves its folder: {key}").into());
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
        if known.remove(&key) == Some((stamp, bytes)) {
            continue;
        }
        const LIMIT: u64 = 32 * 1024 * 1024;
        if bytes > LIMIT as i64 {
            return Err(format!("recipe exceeds 32 MiB: {key}").into());
        }
        buffer.clear();
        fs::File::open(&path)?
            .take(LIMIT + 1)
            .read_to_end(&mut buffer)?;
        if buffer.len() as i64 != bytes {
            return Err(format!("recipe changed during lookup: {key}").into());
        }
        // Serde skips workflow, thumbnails and parameter trees without constructing them.
        let recipe = match kind {
            Kind::Recipe => serde_json::from_slice(&buffer),
            Kind::Combo => serde_json::from_slice::<Combo>(&buffer).map(|combo| Recipe {
                name: combo
                    .name
                    .unwrap_or_else(|| key.strip_suffix(".json").unwrap_or(&key).to_owned()),
                timestamp: 0.0,
                source_image: combo.source_image,
            }),
        }
        .map_err(|e| format!("{key}: {e}"))?;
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
        tx.execute("DELETE FROM recipes WHERE file=?1", [removed])?;
    }
    let recipe = tx
        .query_row(
            "SELECT file,name FROM recipes WHERE folder=? AND image=?
        ORDER BY created DESC,file LIMIT 1",
            params![folder, filename],
            |r| {
                Ok(Kept {
                    filename: r.get(0)?,
                    name: r.get(1)?,
                })
            },
        )
        .optional()?;
    tx.commit()?;
    Ok(Lookup { recipe, parsed })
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
        fs::remove_dir_all(scratch).unwrap();
    }
}
