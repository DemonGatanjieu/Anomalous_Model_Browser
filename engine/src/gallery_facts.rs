use flate2::read::ZlibDecoder;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

const MAX_CHUNKS: usize = 8192;
const MAX_CHUNK_BYTES: usize = 32 * 1024 * 1024;
const MAX_JPEG_MARKERS: usize = 512;
const MAX_JPEG_OFFSET: u64 = 1 << 20;
const MAX_AVIF_BOXES: usize = 64;
const MAX_AVIF_BOX_SIZE: u64 = 1024 * 1024;
const MAX_LIST_ITEMS: usize = 128;
const MAX_FIELD_LEN: usize = 512;
const MAX_HASH_ITEMS: usize = 128;

const MODEL_EXTS: &[&str] = &[
    ".safetensors",
    ".ckpt",
    ".pt",
    ".pth",
    ".bin",
    ".sft",
    ".gguf",
];

const NUMERIC_KEYS: &[&str] = &[
    "seed", "noise_seed", "steps", "cfg", "denoise", "width", "height",
];

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Item {
    pub uid: String,
    pub path: PathBuf,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Query {
    pub items: Vec<Item>,
    #[serde(default)]
    pub needs_text: bool,
}

#[derive(Serialize)]
pub struct SearchRecord {
    pub text: String,
    pub hashes: Vec<String>,
    pub models: Vec<String>,
    pub types: Vec<String>,
}

#[derive(Serialize)]
pub struct ItemResult {
    pub uid: String,
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub models: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub loras: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sampler: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model_hashes: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub positive: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub negative: Option<Vec<String>>,
    pub search_record: Option<SearchRecord>,
}

impl ItemResult {
    fn failed(uid: String) -> Self {
        Self {
            uid,
            ok: false,
            width: None,
            height: None,
            models: None,
            loras: None,
            sampler: None,
            model_hashes: None,
            positive: None,
            negative: None,
            search_record: None,
        }
    }
}

#[derive(Serialize)]
pub struct Response {
    pub results: Vec<ItemResult>,
}

pub fn run(query: Query) -> Response {
    let needs_text = query.needs_text;
    let results = query
        .items
        .into_par_iter()
        .map(|item| process_item(item, needs_text))
        .collect();
    Response { results }
}

fn process_item(item: Item, needs_text: bool) -> ItemResult {
    let file = match File::open(&item.path) {
        Ok(f) => f,
        Err(_) => return ItemResult::failed(item.uid),
    };
    let meta = match file.metadata() {
        Ok(m) if m.is_file() => m,
        _ => return ItemResult::failed(item.uid),
    };
    let _ = meta;

    let mut reader = BufReader::new(file);
    let size = read_dimensions(&mut reader);
    let (width, height) = match size {
        Some((w, h)) if w > 0 && h > 0 => (Some(w), Some(h)),
        _ => (None, None),
    };

    let is_png = item
        .path
        .to_str()
        .is_some_and(|s| s.len() >= 4 && s[s.len() - 4..].eq_ignore_ascii_case(".png"))
        || item
            .path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("png"));

    if !is_png {
        return ItemResult {
            uid: item.uid,
            ok: true,
            width,
            height,
            models: Some(Vec::new()),
            loras: Some(Vec::new()),
            sampler: Some(Vec::new()),
            model_hashes: Some(Vec::new()),
            positive: Some(Vec::new()),
            negative: Some(Vec::new()),
            search_record: None,
        };
    }

    let chunks = read_png_text(&mut reader).unwrap_or_default();
    let prompt_val = load_json(chunks.get("prompt").map(String::as_str));
    let workflow_val = load_json(chunks.get("workflow").map(String::as_str));
    let params = chunks.get("parameters").map(String::as_str);

    let (hashes_set, search_record) =
        build_search_record(&item.path, prompt_val.as_ref(), workflow_val.as_ref(), params, needs_text);

    let model_hashes: Vec<String> = hashes_set
        .into_iter()
        .filter(|h| h.len() == 64 && h.bytes().all(|b| b.is_ascii_digit() || (b'A'..=b'F').contains(&b)))
        .take(MAX_HASH_ITEMS)
        .collect();

    let extracted = extract_fields(prompt_val.as_ref(), workflow_val.as_ref(), params);

    ItemResult {
        uid: item.uid,
        ok: true,
        width,
        height,
        models: Some(shape_field_list(extracted.models)),
        loras: Some(shape_field_list(extracted.loras)),
        sampler: Some(shape_field_list(extracted.sampler)),
        model_hashes: Some(model_hashes),
        positive: Some(extracted.positive.into_iter().collect()),
        negative: Some(extracted.negative.into_iter().collect()),
        search_record,
    }
}

fn shape_field_list(items: BTreeSet<String>) -> Vec<String> {
    items
        .into_iter()
        .take(MAX_LIST_ITEMS)
        .filter(|name| {
            let len = name.chars().count();
            len > 0 && len <= MAX_FIELD_LEN
        })
        .map(|name| name.replace('\\', "/"))
        .collect()
}

fn read_dimensions<R: Read + Seek>(r: &mut R) -> Option<(u32, u32)> {
    let mut head = [0u8; 32];
    let mut read_len = 0;
    while read_len < head.len() {
        match r.read(&mut head[read_len..]) {
            Ok(0) => break,
            Ok(n) => read_len += n,
            Err(_) => return None,
        }
    }
    let h = &head[..read_len];

    // PNG IHDR
    if h.len() >= 24 && &h[..8] == b"\x89PNG\r\n\x1a\n" && &h[12..16] == b"IHDR" {
        let w = u32::from_be_bytes(h[16..20].try_into().ok()?);
        let ht = u32::from_be_bytes(h[20..24].try_into().ok()?);
        return Some((w, ht));
    }

    // GIF logical screen
    if h.len() >= 10 && (&h[..6] == b"GIF87a" || &h[..6] == b"GIF89a") {
        let w = u16::from_le_bytes(h[6..8].try_into().ok()?) as u32;
        let ht = u16::from_le_bytes(h[8..10].try_into().ok()?) as u32;
        return Some((w, ht));
    }

    // WebP canvas
    if h.len() >= 16 && &h[..4] == b"RIFF" && &h[8..12] == b"WEBP" {
        if &h[12..16] == b"VP8X" && h.len() >= 30 {
            let w = 1 + u24_le(&h[24..27]);
            let ht = 1 + u24_le(&h[27..30]);
            return Some((w, ht));
        }
        if &h[12..16] == b"VP8L" && h.len() >= 25 && h[20] == 47 {
            let v = u32::from_le_bytes(h[21..25].try_into().ok()?);
            return Some(((v & 16383) + 1, ((v >> 14) & 16383) + 1));
        }
        if &h[12..16] == b"VP8 " && h.len() >= 30 && &h[23..26] == b"\x9d\x01\x2a" {
            let w = (u16::from_le_bytes(h[26..28].try_into().ok()?) & 16383) as u32;
            let ht = (u16::from_le_bytes(h[28..30].try_into().ok()?) & 16383) as u32;
            return Some((w, ht));
        }
        return None;
    }

    // JPEG SOF0..SOF15 (skipping DHT 0xc4, JPG 0xc8, DAC 0xcc)
    if h.len() >= 2 && &h[..2] == b"\xff\xd8" {
        r.seek(SeekFrom::Start(2)).ok()?;
        let mut one = [0u8; 1];
        let mut hdr = [0u8; 3];
        let mut sof = [0u8; 5];
        for _ in 0..MAX_JPEG_MARKERS {
            let pos = r.stream_position().ok()?;
            if pos > MAX_JPEG_OFFSET {
                break;
            }
            if r.read_exact(&mut one).is_err() || one[0] != 0xff {
                break;
            }
            if r.read_exact(&mut hdr).is_err() {
                break;
            }
            let marker = hdr[0];
            let size = u16::from_be_bytes([hdr[1], hdr[2]]) as i64;
            if size < 2 || marker == 0xda || marker == 0xd9 {
                break;
            }
            if (0xc0..=0xcf).contains(&marker) && !matches!(marker, 0xc4 | 0xc8 | 0xcc) {
                r.read_exact(&mut sof).ok()?;
                let ht = u16::from_be_bytes([sof[1], sof[2]]) as u32;
                let w = u16::from_be_bytes([sof[3], sof[4]]) as u32;
                return Some((w, ht));
            }
            r.seek(SeekFrom::Current(size - 2)).ok()?;
        }
        return None;
    }

    // AVIF primary image properties
    if h.len() >= 12 && &h[4..8] == b"ftyp" && matches!(&h[8..12], b"avif" | b"avis") {
        r.seek(SeekFrom::Start(0)).ok()?;
        let mut box_hdr = [0u8; 8];
        for _ in 0..MAX_AVIF_BOXES {
            if r.read_exact(&mut box_hdr).is_err() {
                break;
            }
            let size = u32::from_be_bytes(box_hdr[0..4].try_into().ok()?) as u64;
            let kind = &box_hdr[4..8];
            if size < 8 || size > MAX_AVIF_BOX_SIZE || kind == b"mdat" {
                break;
            }
            if kind == b"meta" {
                let mut meta = vec![0u8; (size - 8) as usize];
                r.read_exact(&mut meta).ok()?;
                const ISPE: &[u8] = b"\0\0\0\x14ispe\0\0\0\0";
                if let Some(pos) = find_bytes(&meta, ISPE) {
                    if pos + 20 <= meta.len() {
                        let w = u32::from_be_bytes(meta[pos + 12..pos + 16].try_into().ok()?);
                        let ht = u32::from_be_bytes(meta[pos + 16..pos + 20].try_into().ok()?);
                        return Some((w, ht));
                    }
                }
                break;
            }
            r.seek(SeekFrom::Current((size - 8) as i64)).ok()?;
        }
        return None;
    }

    None
}

fn u24_le(b: &[u8]) -> u32 {
    (b[0] as u32) | ((b[1] as u32) << 8) | ((b[2] as u32) << 16)
}

fn find_bytes(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn decode_latin1(bytes: &[u8]) -> String {
    bytes.iter().map(|&b| b as char).collect()
}

fn decode_utf8_or_latin1(bytes: Vec<u8>) -> String {
    match String::from_utf8(bytes) {
        Ok(s) => s,
        Err(e) => {
            let raw = e.into_bytes();
            decode_latin1(&raw)
        }
    }
}

fn partition_nul(bytes: &[u8]) -> (&[u8], &[u8]) {
    match bytes.iter().position(|&b| b == 0) {
        Some(idx) => (&bytes[..idx], &bytes[idx + 1..]),
        None => (bytes, &[]),
    }
}

enum InflateOutcome {
    Ok(Vec<u8>),
    Overflow,
    Corrupt,
}

fn inflate_bounded(data: &[u8], budget: usize) -> InflateOutcome {
    let mut result = Vec::new();
    let res = ZlibDecoder::new(data)
        .take(budget as u64 + 1)
        .read_to_end(&mut result);
    match res {
        Ok(_) => {
            if result.len() > budget {
                InflateOutcome::Overflow
            } else {
                InflateOutcome::Ok(result)
            }
        }
        Err(_) => InflateOutcome::Corrupt,
    }
}

fn read_png_text<R: Read + Seek>(r: &mut R) -> Option<HashMap<String, String>> {
    r.seek(SeekFrom::Start(0)).ok()?;
    let mut sig = [0u8; 8];
    if r.read_exact(&mut sig).is_err() || sig != *b"\x89PNG\r\n\x1a\n" {
        return Some(HashMap::new());
    }
    let mut chunks = HashMap::new();
    let mut remaining = MAX_CHUNK_BYTES;
    let mut decoded = MAX_CHUNK_BYTES;
    let mut header = [0u8; 8];

    for _ in 0..MAX_CHUNKS {
        if r.read_exact(&mut header).is_err() {
            break;
        }
        let length = u32::from_be_bytes(header[0..4].try_into().unwrap()) as usize;
        let kind = &header[4..8];
        if kind == b"IDAT" || kind == b"IEND" || length > remaining || decoded == 0 {
            break;
        }
        remaining -= length;
        if !matches!(kind, b"tEXt" | b"iTXt" | b"zTXt") {
            if r.seek(SeekFrom::Current(length as i64 + 4)).is_err() {
                break;
            }
            continue;
        }
        let mut data = vec![0u8; length];
        if r.read_exact(&mut data).is_err() {
            break;
        }
        let _ = r.seek(SeekFrom::Current(4));

        match kind {
            b"tEXt" => {
                let (key, value) = partition_nul(&data);
                if value.len() > decoded {
                    break;
                }
                decoded -= value.len();
                let key_str = decode_latin1(key);
                if matches!(key_str.as_str(), "prompt" | "workflow" | "parameters") {
                    chunks.insert(key_str, decode_utf8_or_latin1(value.to_vec()));
                }
            }
            b"zTXt" => {
                let (key, rest) = partition_nul(&data);
                if rest.is_empty() || rest[0] != 0 {
                    continue;
                }
                match inflate_bounded(&rest[1..], decoded) {
                    InflateOutcome::Ok(value) => {
                        decoded -= value.len();
                        let key_str = decode_latin1(key);
                        if matches!(key_str.as_str(), "prompt" | "workflow" | "parameters") {
                            chunks.insert(key_str, decode_utf8_or_latin1(value));
                        }
                    }
                    InflateOutcome::Overflow => break,
                    InflateOutcome::Corrupt => continue,
                }
            }
            b"iTXt" => {
                let (key, rest) = partition_nul(&data);
                if rest.len() < 2 {
                    continue;
                }
                let compressed = rest[0];
                let rest = &rest[2..];
                let (_lang, rest) = partition_nul(rest);
                let (_translated, text) = partition_nul(rest);
                if compressed != 0 {
                    match inflate_bounded(text, decoded) {
                        InflateOutcome::Ok(value) => {
                            decoded -= value.len();
                            let key_str = decode_latin1(key);
                            if matches!(key_str.as_str(), "prompt" | "workflow" | "parameters") {
                                chunks.insert(
                                    key_str,
                                    String::from_utf8_lossy(&value).into_owned(),
                                );
                            }
                        }
                        InflateOutcome::Overflow => break,
                        InflateOutcome::Corrupt => continue,
                    }
                } else {
                    if text.len() > decoded {
                        break;
                    }
                    decoded -= text.len();
                    let key_str = decode_latin1(key);
                    if matches!(key_str.as_str(), "prompt" | "workflow" | "parameters") {
                        chunks.insert(key_str, String::from_utf8_lossy(text).into_owned());
                    }
                }
            }
            _ => {}
        }
    }
    Some(chunks)
}

fn load_json(raw: Option<&str>) -> Option<Value> {
    let raw = raw?;
    if raw.is_empty() {
        return None;
    }
    serde_json::from_str(raw).ok()
}

fn is_model_file(s: &str) -> bool {
    let lower = s.to_lowercase();
    MODEL_EXTS.iter().any(|ext| lower.ends_with(ext))
}

fn add_normalised_model_ref(models: &mut BTreeSet<String>, value: &str) {
    let norm = value.replace('\\', "/").trim().to_lowercase();
    let base = norm.rsplit('/').next().unwrap_or(&norm).to_string();
    models.insert(norm);
    models.insert(base);
}

fn prompt_nodes(prompt: &Map<String, Value>) -> Vec<(&str, &str, &Map<String, Value>)> {
    let mut out = Vec::new();
    for (uid, node) in prompt {
        if let Some(obj) = node.as_object() {
            if let (Some(kind), Some(inputs)) = (
                obj.get("class_type").and_then(Value::as_str),
                obj.get("inputs").and_then(Value::as_object),
            ) {
                out.push((uid.as_str(), kind, inputs));
            }
        }
    }
    out
}

fn build_search_record(
    path: &Path,
    prompt: Option<&Value>,
    workflow: Option<&Value>,
    params: Option<&str>,
    needs_text: bool,
) -> (BTreeSet<String>, Option<SearchRecord>) {
    let mut texts = if needs_text {
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or_default()
            .to_string();
        vec![name]
    } else {
        Vec::new()
    };
    let mut hashes = BTreeSet::new();
    let mut models = BTreeSet::new();
    let mut types = BTreeSet::new();

    if needs_text {
        if let Some(obj) = prompt.and_then(Value::as_object) {
            for (_, kind, inputs) in prompt_nodes(obj) {
                texts.push(kind.to_string());
                types.insert(kind.to_string());
                for (key, value) in inputs {
                    let eff_str = if let Some(s) = value.as_str() {
                        Some(s)
                    } else if let Some(s) = value
                        .as_object()
                        .and_then(|m| m.get("lora"))
                        .and_then(Value::as_str)
                    {
                        Some(s)
                    } else {
                        None
                    };
                    if let Some(s) = eff_str {
                        texts.push(s.to_string());
                        if is_model_file(s) {
                            add_normalised_model_ref(&mut models, s);
                        }
                    } else if let Some(n) = value.as_number() {
                        if NUMERIC_KEYS.contains(&key.as_str()) {
                            texts.push(format!("{key}:{n} {n}"));
                        }
                    }
                }
            }
        }
    }

    if let Some(recorded) = workflow
        .and_then(Value::as_object)
        .and_then(|w| w.get("extra"))
        .and_then(Value::as_object)
        .and_then(|e| e.get("anomalous_hashes"))
        .and_then(Value::as_object)
    {
        for (key, entry) in recorded {
            let sha = entry
                .as_object()
                .and_then(|m| m.get("hash"))
                .unwrap_or(entry)
                .as_str();
            if let Some(s) = sha {
                if !s.is_empty() {
                    hashes.insert(s.to_uppercase());
                }
            }
            if needs_text {
                let model_name = key.split_once('_').map(|(_, rest)| rest).unwrap_or(key);
                if is_model_file(model_name) {
                    add_normalised_model_ref(&mut models, model_name);
                }
            }
        }
    }

    let search_record = if needs_text {
        if let Some(p) = params {
            if !p.is_empty() {
                texts.push(p.to_string());
            }
        }
        Some(SearchRecord {
            text: texts.join("\n").to_lowercase(),
            hashes: hashes.iter().cloned().collect(),
            models: models.into_iter().collect(),
            types: types.into_iter().collect(),
        })
    } else {
        None
    };

    (hashes, search_record)
}

#[derive(Default)]
struct ExtractedFields {
    models: BTreeSet<String>,
    loras: BTreeSet<String>,
    sampler: BTreeSet<String>,
    positive: BTreeSet<String>,
    negative: BTreeSet<String>,
}

fn link_target(value: &Value) -> Option<String> {
    let arr = value.as_array()?;
    if arr.len() != 2 {
        return None;
    }
    if arr[1].as_i64().is_none() {
        return None;
    }
    if let Some(s) = arr[0].as_str() {
        return Some(s.to_string());
    }
    if let Some(n) = arr[0].as_i64() {
        return Some(n.to_string());
    }
    None
}

fn value_id_string(v: Option<&Value>) -> String {
    match v {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => if *b { "True" } else { "False" }.to_string(),
        Some(Value::Null) | None => "None".to_string(),
        Some(other) => other.to_string(),
    }
}

fn workflow_prompt(workflow: Option<&Value>) -> Map<String, Value> {
    let mut result = Map::new();
    let Some(wf) = workflow.and_then(Value::as_object) else {
        return result;
    };
    let Some(nodes) = wf.get("nodes").and_then(Value::as_array) else {
        return result;
    };

    let mut links: HashMap<i64, Value> = HashMap::new();
    if let Some(raw_links) = wf.get("links").and_then(Value::as_array) {
        for link in raw_links {
            if let Some(arr) = link.as_array() {
                if arr.len() >= 3 {
                    if let Some(id) = arr[0].as_i64() {
                        links.insert(id, Value::Array(vec![arr[1].clone(), arr[2].clone()]));
                    }
                }
            }
        }
    }

    for node in nodes {
        let Some(obj) = node.as_object() else {
            continue;
        };
        let Some(kind) = obj.get("type").and_then(Value::as_str) else {
            continue;
        };
        let mut inputs = Map::new();
        if let Some(slots) = obj.get("inputs").and_then(Value::as_array) {
            for slot in slots {
                if let Some(so) = slot.as_object() {
                    if let (Some(name), Some(link_id)) = (
                        so.get("name").and_then(Value::as_str),
                        so.get("link").and_then(Value::as_i64),
                    ) {
                        let val = links.get(&link_id).cloned().unwrap_or(Value::Null);
                        inputs.insert(name.to_string(), val);
                    }
                }
            }
        }
        if let Some(widgets) = obj.get("widgets_values").and_then(Value::as_array) {
            if !widgets.is_empty() {
                let first_name = match kind {
                    "CheckpointLoaderSimple" => Some("ckpt_name"),
                    "UNETLoader" => Some("unet_name"),
                    "LoraLoader" | "LoraLoaderModelOnly" => Some("lora_name"),
                    "CLIPTextEncode" => Some("text"),
                    _ => None,
                };
                if let Some(field) = first_name {
                    inputs
                        .entry(field.to_string())
                        .or_insert_with(|| widgets[0].clone());
                }
                if kind == "KSampler" && widgets.len() > 4 {
                    inputs
                        .entry("sampler_name".to_string())
                        .or_insert_with(|| widgets[4].clone());
                }
            }
        }
        let mut node_map = Map::new();
        node_map.insert("class_type".to_string(), Value::String(kind.to_string()));
        node_map.insert("inputs".to_string(), Value::Object(inputs));
        result.insert(value_id_string(obj.get("id")), Value::Object(node_map));
    }
    result
}

fn extract_fields(
    prompt: Option<&Value>,
    workflow: Option<&Value>,
    params: Option<&str>,
) -> ExtractedFields {
    let mut out = ExtractedFields::default();

    let fallback_map;
    let prompt_map: &Map<String, Value> = match prompt.and_then(Value::as_object) {
        Some(m) if !m.is_empty() => m,
        _ => {
            fallback_map = workflow_prompt(workflow);
            &fallback_map
        }
    };

    let nodes_vec = prompt_nodes(prompt_map);
    let nodes: HashMap<&str, (&str, &Map<String, Value>)> = nodes_vec
        .iter()
        .map(|&(uid, kind, inputs)| (uid, (kind, inputs)))
        .collect();

    let mut pos_roots: HashSet<String> = HashSet::new();
    let mut neg_roots: HashSet<String> = HashSet::new();

    for &(_, kind, inputs) in &nodes_vec {
        let kind_lower = kind.to_lowercase();
        for (name, value) in inputs {
            if matches!(name.as_str(), "ckpt_name" | "unet_name" | "diffusion_model") {
                if let Some(s) = value.as_str() {
                    out.models.insert(s.to_string());
                }
            }
            if name == "lora_name" {
                if let Some(s) = value.as_str() {
                    out.loras.insert(s.to_string());
                }
            }
            if let Some(obj) = value.as_object() {
                if obj.get("on") != Some(&Value::Bool(false)) {
                    if let Some(lora) = obj.get("lora").and_then(Value::as_str) {
                        out.loras.insert(lora.to_string());
                    }
                }
            }
            if name == "sampler_name" {
                if let Some(s) = value.as_str() {
                    out.sampler.insert(s.to_string());
                }
            }
            let role = if name == "positive" {
                Some("positive")
            } else if name == "negative" {
                Some("negative")
            } else if name == "conditioning" && kind_lower.contains("guider") {
                Some("positive")
            } else {
                None
            };
            if let Some(r) = role {
                if let Some(target) = link_target(value) {
                    if r == "positive" {
                        pos_roots.insert(target);
                    } else {
                        neg_roots.insert(target);
                    }
                } else if let Some(s) = value.as_str() {
                    let lowered = s.to_lowercase();
                    if r == "positive" {
                        out.positive.insert(lowered);
                    } else {
                        out.negative.insert(lowered);
                    }
                }
            }
        }
    }

    walk_prompts(&nodes, "positive", pos_roots, &mut out.positive);
    walk_prompts(&nodes, "negative", neg_roots, &mut out.negative);

    if let Some(p) = params {
        if !p.is_empty() {
            let (body, sep, settings) = match p.rfind("\nSteps:") {
                Some(idx) => (&p[..idx], true, &p[idx + "\nSteps:".len()..]),
                None => (p, false, ""),
            };
            let (pos, neg) = match body.find("\nNegative prompt:") {
                Some(idx) => (&body[..idx], &body[idx + "\nNegative prompt:".len()..]),
                None => (body, ""),
            };
            out.positive.insert(pos.trim().to_lowercase());
            out.negative.insert(neg.trim().to_lowercase());
            for lora in find_a1111_loras(pos) {
                out.loras.insert(lora);
            }
            if sep {
                for (is_model, val) in find_a1111_settings(settings) {
                    if is_model {
                        out.models.insert(val);
                    } else {
                        out.sampler.insert(val);
                    }
                }
            }
        }
    }

    out
}

fn walk_prompts(
    nodes: &HashMap<&str, (&str, &Map<String, Value>)>,
    role: &str,
    roots: HashSet<String>,
    dest: &mut BTreeSet<String>,
) {
    let mut todo: Vec<String> = roots.into_iter().collect();
    let mut reached: HashSet<String> = HashSet::new();
    while let Some(uid) = todo.pop() {
        let Some(&(_, fields)) = nodes.get(uid.as_str()) else {
            continue;
        };
        if !reached.insert(uid) {
            continue;
        }
        for (name, value) in fields {
            if (name == "positive" || name == "negative") && name != role {
                continue;
            }
            let edge_ok = name.starts_with("text")
                || name.starts_with("conditioning")
                || name.starts_with(role)
                || name.starts_with("string")
                || name.starts_with("value")
                || name.starts_with("prompt");
            if !edge_ok {
                continue;
            }
            if let Some(target) = link_target(value) {
                todo.push(target);
            } else if let Some(s) = value.as_str() {
                let text_ok = name.starts_with("text")
                    || name.starts_with("string")
                    || name.starts_with("prompt")
                    || name.starts_with("value");
                if text_ok {
                    dest.insert(s.to_lowercase());
                }
            }
        }
    }
}

/// Match `<lora:([^:>\n]+)(?::[^>\n]*)?>` case-insensitively.
fn find_a1111_loras(input: &str) -> Vec<String> {
    let mut out = Vec::new();
    let bytes = input.as_bytes();
    let mut i = 0;
    while i + 6 <= bytes.len() {
        if bytes[i] == b'<' && bytes[i + 1..i + 6].eq_ignore_ascii_case(b"lora:") {
            let start = i + 6;
            let mut j = start;
            while j < bytes.len() && bytes[j] != b':' && bytes[j] != b'>' && bytes[j] != b'\n' {
                j += 1;
            }
            if j > start && j < bytes.len() {
                let name = &input[start..j];
                let mut end = j;
                if bytes[end] == b':' {
                    while end < bytes.len() && bytes[end] != b'>' && bytes[end] != b'\n' {
                        end += 1;
                    }
                }
                if end < bytes.len() && bytes[end] == b'>' {
                    out.push(name.to_string());
                    i = end + 1;
                    continue;
                }
            }
        }
        i += 1;
    }
    out
}

/// Match `(?:^|,\s*)(Model|Sampler):\s*([^,\n]+)` case-insensitively.
fn find_a1111_settings(input: &str) -> Vec<(bool, String)> {
    let mut out = Vec::new();
    let bytes = input.as_bytes();
    let mut i = 0;
    let mut at_boundary = true;

    while i < bytes.len() {
        if at_boundary {
            let is_model = i + 6 <= bytes.len() && bytes[i..i + 6].eq_ignore_ascii_case(b"model:");
            let is_sampler =
                !is_model && i + 8 <= bytes.len() && bytes[i..i + 8].eq_ignore_ascii_case(b"sampler:");
            if is_model || is_sampler {
                let mut j = i + if is_model { 6 } else { 8 };
                while j < bytes.len() {
                    let ch = input[j..].chars().next().unwrap();
                    if ch.is_whitespace() {
                        j += ch.len_utf8();
                    } else {
                        break;
                    }
                }
                let start = j;
                while j < bytes.len() && bytes[j] != b',' && bytes[j] != b'\n' {
                    j += 1;
                }
                if j > start {
                    out.push((is_model, input[start..j].trim().to_string()));
                }
                i = j;
                at_boundary = false;
                continue;
            }
            at_boundary = false;
        }
        if bytes[i] == b',' {
            i += 1;
            while i < bytes.len() {
                let ch = input[i..].chars().next().unwrap();
                if ch.is_whitespace() {
                    i += ch.len_utf8();
                } else {
                    break;
                }
            }
            at_boundary = true;
            continue;
        }
        let ch = input[i..].chars().next().unwrap();
        i += ch.len_utf8();
    }
    out
}
