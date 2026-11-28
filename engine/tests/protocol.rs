use std::io::Write;
use std::process::{Command, Output, Stdio};

fn request(input: &[u8]) -> Output {
    let mut child = Command::new(env!("CARGO_BIN_EXE_amb-engine"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(input).unwrap();
    child.wait_with_output().unwrap()
}

#[test]
fn health_and_bad_input() {
    let output = request(br#"{"op":"health"}"#);
    assert!(output.status.success());
    let health: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(health["protocol"], 1);
    for input in [b"{}".as_slice(), br#"{"op":"unknown"}"#, &[b' '; 65537]] {
        let output = request(input);
        assert!(!output.status.success());
        assert!(output.stdout.is_empty());
        assert!(!output.stderr.is_empty());
    }
}

#[test]
fn related_combos_use_saved_paths_roots_and_effective_slot_values() {
    use serde_json::{Value, json};
    use std::{
        fs,
        time::{SystemTime, UNIX_EPOCH},
    };
    let temp = std::env::temp_dir().join(format!(
        "amb-model-combos-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let root = temp.join("notes");
    fs::create_dir_all(&root).unwrap();
    let find = |rel: &str, index: i32| {
        let output=request(&serde_json::to_vec(&json!({"op":"model_combos","root":root,"db":temp.join("index.sqlite"),"folder":"loras","rel":rel,"index":index,"offset":0})).unwrap());
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        serde_json::from_slice::<Value>(&output.stdout).unwrap()
    };
    let model = "brush.safetensors";
    fs::write(
        root.join("simple.json"),
        json!({"loras":[{"path_idx":1,"subfolder":"set","filename":model}]}).to_string(),
    )
    .unwrap();
    fs::write(root.join("slots.json"),json!({"kind":"nodes","values":{"s":"set\\brush.safetensors"},"structure":{
        "nodes":[{"key":"n","mode":4,"rows":[{"lora":"old.safetensors","on":false,"strength":0,"strengthTwo":-0.75}]}],
        "slots":[{"node":"n","id":"s","widget":"lora_1","field":"lora","kind":"model","folder":"loras"}]}}).to_string()).unwrap();
    fs::write(root.join("invalid.json"), b"{").unwrap();
    let page = find("set/brush.safetensors", 0);
    assert_eq!(
        (page["total"].as_i64(), page["skipped"].as_i64()),
        (Some(1), Some(1))
    );
    assert_eq!(
        page["matches"][0]["loras"][0],
        json!({"rel":"set/brush.safetensors","mode":4,"off":true,"model":0.0,"clip":-0.75})
    );
    let warm = find("set/brush.safetensors", 1);
    assert_eq!(warm["total"], 2);
    assert_eq!(warm["parsed"], 0);
    assert_eq!(find("old.safetensors", 0)["total"], 0);
    fs::write(root.join("slots.json"), b"{}").unwrap();
    fs::remove_file(root.join("invalid.json")).unwrap();
    let changed = find("set/brush.safetensors", 0);
    assert_eq!(changed["total"], 0);
    assert_eq!(changed["skipped"], 0);
    fs::remove_file(root.join("simple.json")).unwrap();
    assert_eq!(find("set/brush.safetensors", 1)["total"], 0);
    fs::remove_dir_all(temp).unwrap();
}
