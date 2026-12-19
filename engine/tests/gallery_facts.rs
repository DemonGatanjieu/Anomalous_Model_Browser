use flate2::Compression;
use flate2::write::ZlibEncoder;
use serde_json::{Value, json};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

fn temp_dir(label: &str) -> PathBuf {
    let p = std::env::temp_dir().join(format!(
        "amb-gf-{label}-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&p).unwrap();
    p
}

fn call(query: &Value) -> Value {
    let mut child = Command::new(env!("CARGO_BIN_EXE_amb-engine"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(&serde_json::to_vec(query).unwrap())
        .unwrap();
    let out = child.wait_with_output().unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    serde_json::from_slice(&out.stdout).unwrap()
}

fn png_chunk(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(12 + data.len());
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(kind);
    out.extend_from_slice(data);
    out.extend_from_slice(&[0u8; 4]); // CRC ignored by header scanner
    out
}

fn make_png(w: u32, h: u32, chunks: &[(&[u8; 4], Vec<u8>)]) -> Vec<u8> {
    let mut buf = Vec::new();
    buf.extend_from_slice(b"\x89PNG\r\n\x1a\n");
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&w.to_be_bytes());
    ihdr.extend_from_slice(&h.to_be_bytes());
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]);
    buf.extend_from_slice(&png_chunk(b"IHDR", &ihdr));
    for (kind, data) in chunks {
        buf.extend_from_slice(&png_chunk(kind, data));
    }
    buf.extend_from_slice(&png_chunk(b"IDAT", b"pixels"));
    buf.extend_from_slice(&png_chunk(b"IEND", b""));
    buf
}

fn text_chunk(key: &str, val: &str) -> (&'static [u8; 4], Vec<u8>) {
    let mut data = key.as_bytes().to_vec();
    data.push(0);
    data.extend_from_slice(val.as_bytes());
    (b"tEXt", data)
}

fn ztxt_chunk(key: &str, val: &str) -> (&'static [u8; 4], Vec<u8>) {
    let mut data = key.as_bytes().to_vec();
    data.push(0);
    data.push(0); // deflate
    let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
    enc.write_all(val.as_bytes()).unwrap();
    data.extend_from_slice(&enc.finish().unwrap());
    (b"zTXt", data)
}

fn itxt_chunk(key: &str, val: &str, compressed: bool) -> (&'static [u8; 4], Vec<u8>) {
    let mut data = key.as_bytes().to_vec();
    data.push(0);
    data.push(if compressed { 1 } else { 0 });
    data.push(0); // compression method
    data.push(0); // empty language tag
    data.push(0); // empty translated keyword
    if compressed {
        let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
        enc.write_all(val.as_bytes()).unwrap();
        data.extend_from_slice(&enc.finish().unwrap());
    } else {
        data.extend_from_slice(val.as_bytes());
    }
    (b"iTXt", data)
}

fn make_gif(w: u16, h: u16) -> Vec<u8> {
    let mut b = b"GIF89a".to_vec();
    b.extend_from_slice(&w.to_le_bytes());
    b.extend_from_slice(&h.to_le_bytes());
    b.extend_from_slice(&[0; 10]);
    b
}

fn make_webp_vp8x(w: u32, h: u32) -> Vec<u8> {
    let mut b = vec![0u8; 30];
    b[0..4].copy_from_slice(b"RIFF");
    b[8..12].copy_from_slice(b"WEBP");
    b[12..16].copy_from_slice(b"VP8X");
    let wm = w - 1;
    let hm = h - 1;
    b[24..27].copy_from_slice(&wm.to_le_bytes()[..3]);
    b[27..30].copy_from_slice(&hm.to_le_bytes()[..3]);
    b
}

fn make_webp_vp8l(w: u32, h: u32) -> Vec<u8> {
    let mut b = vec![0u8; 25];
    b[0..4].copy_from_slice(b"RIFF");
    b[8..12].copy_from_slice(b"WEBP");
    b[12..16].copy_from_slice(b"VP8L");
    b[20] = 47;
    let packed = (w - 1) | ((h - 1) << 14);
    b[21..25].copy_from_slice(&packed.to_le_bytes());
    b
}

fn make_jpeg(w: u16, h: u16) -> Vec<u8> {
    let mut b = vec![0xff, 0xd8];
    // DHT marker to skip (0xc4)
    b.extend_from_slice(&[0xff, 0xc4, 0x00, 0x06, 1, 2, 3, 4]);
    // SOF0 marker (0xc0), length 11
    b.extend_from_slice(&[0xff, 0xc0, 0x00, 0x0b, 8]);
    b.extend_from_slice(&h.to_be_bytes());
    b.extend_from_slice(&w.to_be_bytes());
    b.extend_from_slice(&[1, 1, 0x11, 0]);
    b
}

#[test]
fn gallery_facts_extracts_comfy_workflow_a1111_and_headers() {
    let dir = temp_dir("main");
    let sha = "A1B2C3D4".repeat(8);

    // 1. ComfyUI prompt + workflow extra hashes + rgthree Power LoRA + conditioning chain
    let prompt = json!({
        "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "sdxl\\base.safetensors"}},
        "2": {"class_type": "Power Lora Loader (rgthree)", "inputs": {
            "lora_1": {"on": true, "lora": "styles\\ink.safetensors"},
            "lora_2": {"on": false, "lora": "disabled.safetensors"}
        }},
        "3": {"class_type": "CLIPTextEncode", "inputs": {"text": "Cat On Roof, masterpiece"}},
        "4": {"class_type": "CLIPTextEncode", "inputs": {"text": "Bad Hands"}},
        "5": {"class_type": "KSampler", "inputs": {
            "sampler_name": "euler_ancestral",
            "steps": 25,
            "cfg": 6.5,
            "positive": ["3", 0],
            "negative": ["4", 0]
        }}
    });
    let workflow = json!({
        "extra": {
            "anomalous_hashes": {
                "ckpt_base.safetensors": {"hash": sha.to_lowercase()},
                "short_bad": "deadbeef"
            }
        }
    });
    let p_comfy = dir.join("comfy.png");
    fs::write(
        &p_comfy,
        make_png(
            832,
            1216,
            &[
                text_chunk("prompt", &prompt.to_string()),
                ztxt_chunk("workflow", &workflow.to_string()),
            ],
        ),
    )
    .unwrap();

    // 2. Workflow fallback (no API prompt) via iTXt compressed
    let wf_only = json!({
        "nodes": [
            {"id": 1, "type": "CheckpointLoaderSimple", "inputs": [], "widgets_values": ["wf_model.safetensors"]},
            {"id": 2, "type": "CLIPTextEncode", "inputs": [], "widgets_values": ["Sunset Beach"]},
            {"id": 3, "type": "KSampler", "inputs": [{"name": "positive", "link": 10}], "widgets_values": [1, "fixed", 20, 7, "dpmpp_2m"]}
        ],
        "links": [[10, 2, 0, 3, 0, "CONDITIONING"]]
    });
    let p_wf = dir.join("wf.png");
    fs::write(
        &p_wf,
        make_png(512, 768, &[itxt_chunk("workflow", &wf_only.to_string(), true)]),
    )
    .unwrap();

    // 3. A1111 parameters
    let a1111 = "1girl, smile <lora:anime_style:0.8>, blue sky\nNegative prompt: blurry, lowres\nSteps: 30, Sampler: DPM++ 2M, CFG scale: 7, Model: ponyRealism.safetensors, Model hash: abc123";
    let p_a1111 = dir.join("a1111.png");
    fs::write(
        &p_a1111,
        make_png(1024, 1024, &[text_chunk("parameters", a1111)]),
    )
    .unwrap();

    // 4. Non-PNG image headers
    let p_gif = dir.join("a.gif");
    fs::write(&p_gif, make_gif(320, 240)).unwrap();
    let p_wx = dir.join("x.webp");
    fs::write(&p_wx, make_webp_vp8x(640, 480)).unwrap();
    let p_wl = dir.join("l.webp");
    fs::write(&p_wl, make_webp_vp8l(800, 600)).unwrap();
    let p_jpg = dir.join("j.jpg");
    fs::write(&p_jpg, make_jpeg(1920, 1080)).unwrap();

    // 5. Missing file & corrupt PNG for isolation
    let p_missing = dir.join("does_not_exist.png");
    let p_corrupt = dir.join("corrupt.png");
    fs::write(&p_corrupt, b"\x89PNG\r\n\x1a\ngarbage-not-valid-chunks").unwrap();

    let resp = call(&json!({
        "op": "gallery_facts",
        "needs_text": true,
        "items": [
            {"uid": "comfy", "path": p_comfy},
            {"uid": "wf", "path": p_wf},
            {"uid": "a1111", "path": p_a1111},
            {"uid": "gif", "path": p_gif},
            {"uid": "wx", "path": p_wx},
            {"uid": "wl", "path": p_wl},
            {"uid": "jpg", "path": p_jpg},
            {"uid": "missing", "path": p_missing},
            {"uid": "corrupt", "path": p_corrupt},
        ]
    }));

    let results = resp["results"].as_array().unwrap();
    assert_eq!(results.len(), 9);

    let r0 = &results[0];
    assert_eq!(r0["uid"], "comfy");
    assert_eq!(r0["ok"], true);
    assert_eq!((r0["width"].as_u64(), r0["height"].as_u64()), (Some(832), Some(1216)));
    assert_eq!(r0["models"], json!(["sdxl/base.safetensors"]));
    assert_eq!(r0["loras"], json!(["styles/ink.safetensors"]));
    assert_eq!(r0["sampler"], json!(["euler_ancestral"]));
    assert_eq!(r0["model_hashes"], json!([sha]));
    assert_eq!(r0["positive"], json!(["cat on roof, masterpiece"]));
    assert_eq!(r0["negative"], json!(["bad hands"]));
    let rec = &r0["search_record"];
    assert!(rec["text"].as_str().unwrap().contains("steps:25 25"));
    assert!(rec["text"].as_str().unwrap().contains("cfg:6.5 6.5"));
    assert!(rec["types"].as_array().unwrap().contains(&json!("KSampler")));
    assert!(rec["models"].as_array().unwrap().contains(&json!("sdxl/base.safetensors")));
    assert!(rec["models"].as_array().unwrap().contains(&json!("base.safetensors")));
    assert!(rec["hashes"].as_array().unwrap().contains(&json!(sha)));

    let r1 = &results[1];
    assert_eq!(r1["ok"], true);
    assert_eq!(r1["models"], json!(["wf_model.safetensors"]));
    assert_eq!(r1["sampler"], json!(["dpmpp_2m"]));
    assert_eq!(r1["positive"], json!(["sunset beach"]));

    let r2 = &results[2];
    assert_eq!(r2["ok"], true);
    assert_eq!(r2["models"], json!(["ponyRealism.safetensors"]));
    assert_eq!(r2["sampler"], json!(["DPM++ 2M"]));
    assert_eq!(r2["loras"], json!(["anime_style"]));
    assert_eq!(r2["positive"], json!(["1girl, smile <lora:anime_style:0.8>, blue sky"]));
    assert_eq!(r2["negative"], json!(["blurry, lowres"]));

    assert_eq!((results[3]["width"].as_u64(), results[3]["height"].as_u64()), (Some(320), Some(240)));
    assert!(results[3]["search_record"].is_null());
    assert_eq!((results[4]["width"].as_u64(), results[4]["height"].as_u64()), (Some(640), Some(480)));
    assert_eq!((results[5]["width"].as_u64(), results[5]["height"].as_u64()), (Some(800), Some(600)));
    assert_eq!((results[6]["width"].as_u64(), results[6]["height"].as_u64()), (Some(1920), Some(1080)));

    assert_eq!(results[7]["uid"], "missing");
    assert_eq!(results[7]["ok"], false);
    assert!(results[7]["search_record"].is_null());

    assert_eq!(results[8]["uid"], "corrupt");
    assert_eq!(results[8]["ok"], true);
    assert!(results[8].get("width").is_none());

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn gallery_facts_accepts_request_larger_than_64k() {
    let dir = temp_dir("large-frame");
    let png = dir.join("small.png");
    fs::write(&png, make_png(64, 64, &[])).unwrap();
    let mut items = Vec::new();
    for i in 0..800 {
        items.push(json!({"uid": format!("u{i:04}-{}", "x".repeat(60)), "path": png}));
    }
    let payload = json!({"op": "gallery_facts", "items": items, "needs_text": false});
    let bytes = serde_json::to_vec(&payload).unwrap();
    assert!(bytes.len() > 65536 && bytes.len() < 4 * 1024 * 1024);
    let resp = call(&payload);
    assert_eq!(resp["results"].as_array().unwrap().len(), 800);
    assert_eq!(resp["results"][799]["width"], 64);
    fs::remove_dir_all(dir).unwrap();
}
