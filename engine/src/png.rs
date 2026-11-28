use flate2::read::ZlibDecoder;
use serde_json::Value;
use std::collections::BTreeSet;
use std::fs::File;
use std::io::{BufReader, Error, Read, Seek, SeekFrom};
use std::path::Path;

const MAX_TEXT: usize = 4 * 1024 * 1024;

fn after_field(bytes: &[u8]) -> Result<&[u8], Error> {
    bytes
        .iter()
        .position(|&b| b == 0)
        .map(|end| &bytes[end + 1..])
        .ok_or_else(|| Error::other("incomplete PNG text field"))
}

fn prompt_text(kind: &[u8], text: &[u8]) -> Result<Vec<u8>, Error> {
    let (compressed, text) = match kind {
        b"tEXt" => (false, text),
        b"zTXt" => (
            true,
            text.strip_prefix(&[0])
                .ok_or_else(|| Error::other("unknown zTXt method"))?,
        ),
        _ => {
            let [flag @ 0..=1, 0, rest @ ..] = text else {
                return Err(Error::other("invalid iTXt flags"));
            };
            (*flag == 1, after_field(after_field(rest)?)?)
        }
    };
    if !compressed {
        return Ok(text.to_vec());
    }
    let mut result = Vec::new();
    ZlibDecoder::new(text)
        .take(MAX_TEXT as u64 + 1)
        .read_to_end(&mut result)?;
    if result.len() > MAX_TEXT {
        return Err(Error::other("inflated prompt exceeds 4 MiB"));
    }
    Ok(result)
}

fn models(text: &[u8]) -> Result<BTreeSet<String>, Error> {
    let prompt: Value = serde_json::from_slice(text)?;
    let nodes = prompt
        .as_object()
        .ok_or_else(|| Error::other("prompt must contain nodes"))?;
    let mut found = BTreeSet::new();
    for node in nodes.values().filter(|n| n["class_type"].is_string()) {
        let Some(inputs) = node["inputs"].as_object() else {
            continue;
        };
        for (key, value) in inputs {
            // Standard loader inputs and rgthree Power LoRA rows.
            if let Some(raw) = value
                .as_str()
                .or_else(|| value.get("lora").and_then(Value::as_str))
            {
                let name = raw.rsplit(['/', '\\']).next().unwrap_or(raw);
                let lower = name.to_lowercase();
                let is_model = lower.rsplit_once('.').is_some_and(|(_, ext)| {
                    matches!(
                        ext,
                        "safetensors"
                            | "gguf"
                            | "ckpt"
                            | "pt"
                            | "pt2"
                            | "pth"
                            | "pkl"
                            | "sft"
                            | "bin"
                            | "onnx"
                            | "engine"
                    )
                });
                if (is_model
                    || matches!(
                        key.as_str(),
                        "ckpt_name"
                            | "lora_name"
                            | "unet_name"
                            | "vae_name"
                            | "clip_name"
                            | "model_name"
                    ))
                    && !name.is_empty()
                    && name.len() <= 1024
                    && !name.contains(['\n', '\r', '\0'])
                {
                    found.insert(lower);
                    if found.len() > 4096 {
                        return Err(Error::other("too many model references"));
                    }
                }
            }
        }
    }
    Ok(found)
}

pub fn references(path: &Path) -> Result<BTreeSet<String>, Error> {
    let mut input = BufReader::new(File::open(path)?);
    let mut header = [0; 8];
    input.read_exact(&mut header)?;
    if header != *b"\x89PNG\r\n\x1a\n" {
        return Err(Error::other("invalid PNG signature"));
    }
    for _ in 0..8192 {
        input.read_exact(&mut header)?;
        let len = u32::from_be_bytes(header[..4].try_into().unwrap()) as usize;
        match &header[4..] {
            b"IEND" => return Ok(BTreeSet::new()),
            kind @ (b"tEXt" | b"zTXt" | b"iTXt") => {
                // Read just the keyword first: a large unrelated workflow is never materialized.
                let mut prefix = [0; 7];
                let size = len.min(prefix.len());
                input.read_exact(&mut prefix[..size])?;
                if size == prefix.len() && &prefix == b"prompt\0" {
                    if len > MAX_TEXT {
                        return Err(Error::other("PNG prompt exceeds 4 MiB"));
                    }
                    let mut data = vec![0; len - size];
                    input.read_exact(&mut data)?;
                    return models(&prompt_text(kind, &data)?);
                }
                input.seek(SeekFrom::Current((len - size) as i64 + 4))?;
            }
            _ => {
                input.seek(SeekFrom::Current(len as i64 + 4))?;
            }
        }
    }
    Err(Error::other("PNG exceeds 8192 chunks"))
}
