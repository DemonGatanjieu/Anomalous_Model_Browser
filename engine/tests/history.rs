use flate2::Compression;
use flate2::write::ZlibEncoder;
use serde_json::{Value, json};
use std::fs;
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

fn write_png(path: &Path, name: &str) {
    let prompt = json!({
        "clip": {"class_type":"CLIPTextEncode","inputs":{"text":"some sentence."}},
        "node": {"class_type":"Power Lora Loader","inputs":{
            "lora_1":{"lora":format!("sub\\{name}")}, "lora_2":{"lora":name}
        }}
    });
    let mut zip = ZlibEncoder::new(Vec::new(), Compression::fast());
    zip.write_all(prompt.to_string().as_bytes()).unwrap();
    let mut chunk = b"prompt\0\x01\0\0\0".to_vec();
    chunk.extend(zip.finish().unwrap());
    let mut png = b"\x89PNG\r\n\x1a\n".to_vec();
    // A prompt beyond the image payload must still be discoverable.
    for (kind, data) in [(b"IDAT", &[0; 20][..]), (b"iTXt", &chunk), (b"IEND", &[])] {
        png.extend((data.len() as u32).to_be_bytes());
        png.extend(kind);
        png.extend(data);
        png.extend([0; 4]);
    }
    fs::write(path, png).unwrap();
}

#[test]
fn reconcile_changed_moved_and_removed_outputs() {
    let scratch = std::env::temp_dir().join(format!(
        "amb-index-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let root = scratch.join("output").join("组");
    fs::create_dir_all(&root).unwrap();
    let query = |name: &str, refresh, runs: &[&str], saved: Option<&[&str]>| {
        let req = json!({"op":"model_images","root":root.parent(),"db":scratch.join("index.sqlite"),
            "model":name, "offset":0, "limit":1,"refresh":refresh,"jobs":runs.iter().map(|id| json!({"id":id,"paths":saved})).collect::<Vec<_>>()});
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
            .write_all(req.to_string().as_bytes())
            .unwrap();
        let output = child.wait_with_output().unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        serde_json::from_slice::<Value>(&output.stdout).unwrap()
    };
    let page = |name: &str, refresh| query(name, refresh, &[], None);
    let path = root.join("my image.png");
    write_png(&path, "LoRA.gguf");
    fs::write(root.join("broken.png"), [0u8; 8]).unwrap();
    write_png(&root.join("second.png"), "LoRA.gguf");
    let first = page("lora.gguf", false);
    assert_eq!(first["total"], 2);
    assert_eq!(first["images"].as_array().unwrap().len(), 1);
    assert_eq!(first["images"][0]["subfolder"], "组");
    assert_eq!(first["parsed"], 3);
    assert_eq!(first["skipped"], 1);
    assert_eq!(page("LORA.GGUF", false)["parsed"], 0);
    assert_eq!(page("some sentence.", true)["total"], 0);
    write_png(&path, "new.safetensors");
    fs::rename(root.join("second.png"), root.join("moved.png")).unwrap();
    let changed = page("lora.gguf", true);
    assert_eq!(changed["images"][0]["filename"], "moved.png");
    assert_eq!(changed["parsed"], 2);
    fs::remove_file(&path).unwrap();
    assert_eq!(page("new.safetensors", true)["total"], 0);
    // A saved job arrives inside the snapshot window. Replaying its receipt is idempotent.
    write_png(&root.join("live.png"), "live.gguf");
    write_png(&root.join("external.png"), "outside.gguf");
    let live = query(
        "live.gguf",
        false,
        &["job-a"],
        Some(&["组/live.png", "组/LIVE.PNG", "missing.png"]),
    );
    assert_eq!(live["parsed"], 1);
    assert_eq!(live["total"], 1);
    assert_eq!(query("outside.gguf", false, &["job-a"], None)["total"], 0);
    // Oversized receipt reconciles once. Later hot requests reuse that snapshot.
    assert_eq!(query("outside.gguf", false, &["job-b"], None)["parsed"], 1);
    write_png(&root.join("later.png"), "outside.gguf");
    assert_eq!(query("outside.gguf", false, &["job-b"], None)["total"], 1);
    let gap = ["c", "d", "e", "f", "g", "h", "i", "j"];
    assert_eq!(query("outside.gguf", false, &gap, Some(&[]))["total"], 2);
    fs::remove_dir_all(scratch).unwrap();
}
