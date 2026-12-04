use crate::recipe_sources::{Kind, reconcile};
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    path::Path,
};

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
    #[serde(default)]
    links: Vec<Link>,
}

#[derive(Deserialize)]
struct Link {
    to: String,
    #[serde(rename = "toName")]
    input: Option<String>,
}

#[derive(Deserialize)]
struct Node {
    #[serde(default, rename = "type")]
    node_type: String,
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

// Fixed widgets lack a slot declaration. Only built-in loaders have known folder semantics.
fn fixed_folder(node_type: &str, widget: &str) -> Option<&'static str> {
    match (node_type, widget) {
        ("CheckpointLoader" | "CheckpointLoaderSimple", "ckpt_name") => Some("checkpoints"),
        ("LoraLoader" | "LoraLoaderModelOnly", "lora_name") => Some("loras"),
        ("UNETLoader", "unet_name") => Some("diffusion_models"),
        ("VAELoader", "vae_name") => Some("vae"),
        ("CLIPLoader", "clip_name") => Some("text_encoders"),
        ("DualCLIPLoader", "clip_name1" | "clip_name2") => Some("text_encoders"),
        ("CLIPVisionLoader", "clip_name") => Some("clip_vision"),
        ("ControlNetLoader", "control_net_name") => Some("controlnet"),
        ("UpscaleModelLoader", "model_name") => Some("upscale_models"),
        _ => None,
    }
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
    let linked: HashSet<_> = structure
        .links
        .iter()
        .map(|link| (link.to.as_str(), link.input.as_deref().unwrap_or("")))
        .collect();
    for node in &structure.nodes {
        let key = node.key.as_str();
        let is_linked = |name: &str| linked.contains(&(key, name));
        let slot = |name: &str| slots.get(&(key, name)).copied();
        let widgets: HashMap<_, _> = node
            .widgets
            .iter()
            .filter(|(name, _)| !is_linked(name))
            .map(|(name, value)| (name.as_str(), value))
            .collect();
        for (key, saved) in &node.widgets {
            let chosen = slot(key);
            if is_linked(key) || chosen.is_some_and(|s| s.field.is_some()) {
                continue;
            }
            let folder = chosen
                .and_then(|s| s.folder.as_deref())
                .filter(|f| !f.is_empty())
                .or_else(|| {
                    if is_linked("") {
                        None
                    } else {
                        fixed_folder(&node.node_type, key)
                    }
                });
            let Some(folder) = folder else {
                continue;
            };
            let value = chosen.and_then(|s| note.values.get(&s.id)).unwrap_or(saved);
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
            if is_linked(&key) {
                continue;
            }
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
    root: Option<i64>,
    matching_lora: Option<String>,
}
#[derive(Serialize)]
pub struct Page {
    matches: Vec<Match>,
    total: i64,
    skipped: i64,
    parsed: usize,
}

fn preview(
    conn: &Connection,
    file: String,
    name: String,
    root: Option<i64>,
    filter: &str,
) -> Result<Match, Error> {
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
    // Explain a hit beyond the eight visible LoRAs without sending the entire stack.
    let matching_lora = if !filter.is_empty() && layers > 8 {
        conn.query_row(
            "SELECT rel FROM refs WHERE file=? AND folder='loras'
                        AND instr(lower(rel),lower(replace(?,char(92),'/')))>0 ORDER BY pos LIMIT 1",
            params![file, filter],
            |row| row.get(0),
        )
        .optional()?
    } else {
        None
    };
    Ok(Match {
        filename: file,
        name,
        loras,
        layers,
        root,
        matching_lora,
    })
}

const HITS: &str = "FROM (
    SELECT file,max(root) AS root FROM refs
    WHERE folder=?1 AND rel=?2 AND (root IS NULL OR root=?3) GROUP BY file
) hits JOIN recipes USING(file)";

#[derive(serde::Deserialize)]
pub struct Lookup {
    root: std::path::PathBuf,
    db: std::path::PathBuf,
    folder: String,
    rel: String,
    index: i64,
}

pub fn brief(query: Lookup) -> Result<serde_json::Value, Error> {
    let (handle, _) = reconcile(&query.root, &query.db, Kind::ModelCombos)?;
    let mut db = handle.borrow_mut();
    let tx = db.transaction()?;
    let sql = format!(
        "SELECT name, root IS NOT NULL,
        (SELECT count(*) FROM refs WHERE refs.file=hits.file AND refs.folder='loras'),
        count(*) OVER () {HITS} ORDER BY name COLLATE NOCASE,hits.file LIMIT 3"
    );
    let mut stmt = tx.prepare(&sql)?;
    let mut rows = stmt.query(params![category(&query.folder), query.rel, query.index])?;
    let mut combos = Vec::new();
    let mut total = 0_i64;
    while let Some(row) = rows.next()? {
        total = row.get(3)?;
        combos.push(serde_json::json!({"name": row.get::<_, String>(0)?,
            "root_recorded": row.get::<_, bool>(1)?, "lora_layers": row.get::<_, i64>(2)?}));
    }
    let mut result = serde_json::json!({"total":total,"combos":combos});
    let skipped: i64 = tx.query_row("SELECT count(*) FROM issues", [], |r| r.get(0))?;
    if skipped > 0 {
        result["unreadable_combos"] = skipped.into();
    }
    Ok(result)
}

pub fn page(
    root: &Path,
    db: &Path,
    folder: &str,
    rel: &str,
    index: i64,
    offset: u32,
    filter: &str,
) -> Result<Page, Error> {
    let (handle, parsed) = reconcile(root, db, Kind::ModelCombos)?;
    let mut conn = handle.borrow_mut();
    let tx = conn.transaction()?;
    let hits = HITS;
    let matches = "WHERE ?4='' OR instr(lower(recipes.name),lower(?4))>0 OR EXISTS (
        SELECT 1 FROM refs layer WHERE layer.file=hits.file AND layer.folder='loras'
        AND instr(lower(layer.rel),lower(replace(?4,char(92),'/')))>0)";
    let folder = category(folder);
    let total = tx.query_row(
        &format!("SELECT count(*) {hits} {matches}"),
        params![folder, rel, index, filter],
        |row| row.get(0),
    )?;
    let skipped = tx.query_row("SELECT count(*) FROM issues", [], |row| row.get(0))?;
    let sql = format!(
        "SELECT hits.file,recipes.name,hits.root {hits} {matches}
                       ORDER BY recipes.name COLLATE NOCASE,hits.file LIMIT 12 OFFSET ?5"
    );
    let files = tx
        .prepare(&sql)?
        .query_map(params![folder, rel, index, filter, offset], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let matches = files
        .into_iter()
        .map(|(file, name, root)| preview(&tx, file, name, root, filter))
        .collect::<Result<_, _>>()?;
    Ok(Page {
        matches,
        total,
        skipped,
        parsed,
    })
}
