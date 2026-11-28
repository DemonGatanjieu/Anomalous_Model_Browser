use crate::recipe_sources::{Kind, reconcile};
use rusqlite::{Connection, Transaction, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashMap, path::Path};

type Error = Box<dyn std::error::Error>;

#[derive(Default, Deserialize)]
#[serde(default)]
struct Model {
    filename: String,
    subfolder: String,
    #[serde(rename = "type")]
    folder: String,
    path_idx: Option<i64>,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Note {
    name: Option<String>,
    kind: String,
    #[serde(rename = "mainModel")]
    main: Option<Model>,
    loras: Vec<Model>,
    structure: Option<Structure>,
    values: HashMap<String, Value>,
}

#[derive(Deserialize)]
struct Structure {
    nodes: Vec<Node>,
    slots: Vec<Slot>,
}

#[derive(Deserialize)]
struct Node {
    key: String,
    #[serde(default)]
    widgets: Vec<(String, Value)>,
    #[serde(default)]
    rows: Vec<Value>,
    mode: Option<i32>,
}

#[derive(Deserialize)]
struct Slot {
    node: String,
    widget: String,
    id: String,
    kind: String,
    folder: Option<String>,
    field: Option<String>,
}

fn category(folder: &str) -> &str {
    match folder {
        "unet" => "diffusion_models",
        "clip" => "text_encoders",
        other => other,
    }
}

#[derive(Default)]
struct Reference {
    folder: String,
    rel: String,
    root: Option<i64>,
    model: Option<f64>,
    clip: Option<f64>,
    off: bool,
    mode: Option<i32>,
}

fn references(note: &Note) -> Vec<Reference> {
    let mut refs = Vec::new();
    if note.kind != "nodes" {
        for (model, default) in note
            .main
            .iter()
            .map(|m| (m, "checkpoints"))
            .chain(note.loras.iter().map(|m| (m, "loras")))
        {
            let folder = if model.folder.is_empty() {
                default
            } else {
                &model.folder
            };
            let sub = model.subfolder.trim_matches(['/', '\\']);
            refs.push(Reference {
                folder: category(folder).into(),
                root: model.path_idx,
                rel: if sub.is_empty() {
                    model.filename.clone()
                } else {
                    format!("{sub}/{}", model.filename)
                },
                ..Default::default()
            });
        }
        return refs;
    }
    let Some(structure) = &note.structure else {
        return refs;
    };
    let mut slots = HashMap::new();
    for slot in &structure.slots {
        if slot.kind == "model" {
            slots.insert((slot.node.as_str(), slot.widget.as_str()), slot);
        }
    }
    for node in &structure.nodes {
        let widgets: HashMap<_, _> = node.widgets.iter().map(|(k, v)| (k.as_str(), v)).collect();
        let slot = |k: &str| slots.get(&(node.key.as_str(), k)).copied();
        for (key, saved) in &node.widgets {
            let Some(chosen) = slot(key) else { continue };
            if chosen.field.is_some() {
                continue;
            }
            let Some(folder) = chosen.folder.as_deref().filter(|f| !f.is_empty()) else {
                continue;
            };
            let value = note.values.get(&chosen.id).unwrap_or(saved);
            let Some(rel) = value.as_str() else { continue };
            let mut reference = Reference {
                folder: category(folder).into(),
                rel: rel.into(),
                mode: node.mode,
                ..Default::default()
            };
            if folder == "loras" {
                let num = key.strip_prefix("lora_name_").or_else(|| {
                    key.strip_prefix("lora_")
                        .and_then(|n| n.strip_suffix("_name"))
                });
                let strength = |keys: &[String]| {
                    keys.iter()
                        .find_map(|k| widgets.get(k.as_str()).and_then(|v| v.as_f64()))
                };
                if let Some(n) = num {
                    reference.model = strength(&[
                        format!("lora_{n}_strength"),
                        format!("lora_{n}_model_strength"),
                        format!("lora_model_strength_{n}"),
                    ]);
                    reference.clip = strength(&[
                        format!("lora_{n}_clip_strength"),
                        format!("lora_clip_strength_{n}"),
                    ]);
                } else {
                    reference.model = widgets.get("strength_model").and_then(|v| v.as_f64());
                    reference.clip = widgets.get("strength_clip").and_then(|v| v.as_f64());
                }
            }
            refs.push(reference);
        }
        for (i, row) in node.rows.iter().enumerate() {
            let key = format!("lora_{}", i + 1);
            let value = slot(&key)
                .and_then(|s| note.values.get(&s.id))
                .unwrap_or(&row["lora"]);
            if let Some(rel) = value.as_str() {
                refs.push(Reference {
                    folder: "loras".into(),
                    rel: rel.into(),
                    model: row["strength"].as_f64(),
                    clip: row["strengthTwo"].as_f64(),
                    off: row["on"].as_bool() == Some(false),
                    mode: node.mode,
                    ..Default::default()
                });
            }
        }
    }
    refs
}

pub fn schema(tx: &Transaction<'_>) -> rusqlite::Result<()> {
    tx.execute_batch("CREATE TABLE IF NOT EXISTS refs(file TEXT, pos INTEGER, folder TEXT, rel TEXT, root INTEGER,
      model REAL, clip REAL, off INTEGER, mode INTEGER, PRIMARY KEY(file,pos));
      CREATE INDEX IF NOT EXISTS model_lookup ON refs(folder,rel,root,file);
      CREATE TABLE IF NOT EXISTS issues(file TEXT PRIMARY KEY, message TEXT);
      CREATE TRIGGER IF NOT EXISTS forget_refs AFTER DELETE ON recipes BEGIN
      DELETE FROM refs WHERE file=old.file; DELETE FROM issues WHERE file=old.file; END;")
}

pub fn record(tx: &Transaction<'_>, file: &str, bytes: &[u8]) -> Result<String, Error> {
    tx.execute("DELETE FROM refs WHERE file=?", [file])?;
    tx.execute("DELETE FROM issues WHERE file=?", [file])?;
    let fallback = file.trim_end_matches(".json");
    let note: Note = match serde_json::from_slice(bytes) {
        Ok(note) => note,
        Err(err) => {
            tx.execute(
                "INSERT INTO issues VALUES(?,?)",
                params![file, err.to_string()],
            )?;
            return Ok(fallback.into());
        }
    };
    let mut insert = tx.prepare_cached("INSERT INTO refs VALUES(?,?,?,?,?,?,?,?,?)")?;
    for (pos, r) in references(&note).into_iter().enumerate() {
        if r.rel.trim().is_empty() || r.rel.eq_ignore_ascii_case("none") {
            continue;
        }
        insert.execute(params![
            file,
            i64::try_from(pos)?,
            r.folder,
            r.rel.replace('\\', "/"),
            r.root,
            r.model,
            r.clip,
            r.off,
            r.mode
        ])?;
    }
    Ok(note.name.unwrap_or_else(|| fallback.into()))
}

#[derive(Serialize)]
struct Layer {
    rel: String,
    model: Option<f64>,
    clip: Option<f64>,
    off: bool,
    mode: Option<i32>,
}
#[derive(Serialize)]
struct Match {
    filename: String,
    name: String,
    loras: Vec<Layer>,
    layers: i64,
}
#[derive(Serialize)]
pub struct Page {
    matches: Vec<Match>,
    total: i64,
    skipped: i64,
    parsed: usize,
}

fn preview(conn: &Connection, file: String, name: String) -> Result<Match, Error> {
    let layers = conn.query_row(
        "SELECT COUNT(*) FROM refs WHERE file=? AND folder='loras'",
        [&file],
        |r| r.get(0),
    )?;
    let mut statement = conn.prepare_cached(
        "SELECT rel, model, clip, off, mode FROM refs WHERE file=? AND folder='loras' ORDER BY pos LIMIT 8"
    )?;
    let loras = statement
        .query_map([&file], |row| {
            Ok(Layer {
                rel: row.get(0)?,
                model: row.get(1)?,
                clip: row.get(2)?,
                off: row.get(3)?,
                mode: row.get(4)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(Match {
        filename: file,
        name,
        loras,
        layers,
    })
}

pub fn page(
    root: &Path,
    db: &Path,
    folder: &str,
    rel: &str,
    index: i64,
    offset: u32,
) -> Result<Page, Error> {
    let (mut conn, parsed) = reconcile(root, db, Kind::ModelCombos)?;
    let tx = conn.transaction()?;
    let filter =
        "SELECT DISTINCT file FROM refs WHERE folder=?1 AND rel=?2 AND (root IS NULL OR root=?3)";
    let folder = category(folder);
    let total = tx.query_row(
        &format!("SELECT count(*) FROM ({filter})"),
        params![folder, rel, index],
        |r| r.get(0),
    )?;
    let skipped = tx.query_row("SELECT count(*) FROM issues", [], |r| r.get(0))?;
    let sql = format!(
        "SELECT file,name FROM recipes WHERE file IN ({filter})
                       ORDER BY name COLLATE NOCASE,file LIMIT 12 OFFSET ?4"
    );
    let files = tx
        .prepare(&sql)?
        .query_map(params![folder, rel, index, offset], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let matches = files
        .into_iter()
        .map(|(file, name)| preview(&tx, file, name))
        .collect::<Result<_, _>>()?;
    Ok(Page {
        matches,
        total,
        skipped,
        parsed,
    })
}
