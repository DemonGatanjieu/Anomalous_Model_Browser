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
    assert_eq!(health["protocol_version"], 2);
    assert_eq!(
        health["ops"],
        serde_json::json!([
            "kept_all",
            "refresh_keeps",
            "model_relations",
            "gallery_facts",
            "folder_trees"
        ])
    );
    let oversized = vec![b' '; 4 * 1024 * 1024 + 1];
    for input in [b"{}".as_slice(), br#"{"op":"unknown"}"#, oversized.as_slice()] {
        let output = request(input);
        assert!(!output.status.success());
        assert!(output.stdout.is_empty());
        assert!(!output.stderr.is_empty());
    }
}

#[test]
fn serve_recovers_frame_boundaries_after_errors() {
    let mut child = Command::new(env!("CARGO_BIN_EXE_amb-engine"))
        .arg("--serve")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut pipe = child.stdin.take().unwrap();
    pipe.write_all(&vec![b' '; 4 * 1024 * 1024 + 1024])
        .unwrap();
    pipe.write_all(b"\n{}\n{\"op\":\"health\"}\n").unwrap();
    drop(pipe);
    let output = child.wait_with_output().unwrap();
    assert!(output.status.success());
    let rows: Vec<serde_json::Value> = std::str::from_utf8(&output.stdout)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    assert_eq!(rows.len(), 3);
    assert_eq!(rows[0]["worker_error"], "request exceeds 4 MiB");
    assert!(rows[1]["worker_error"].is_string());
    assert_eq!(rows[2]["modes"][0], "serve");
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
    let filtered = |rel: &str, index: i32, filter: &str| {
        let query = json!({
            "op": "model_combos", "root": root, "db": temp.join("index.sqlite"),
            "folder": "loras", "rel": rel, "index": index, "offset": 0, "filter": filter,
        });
        let output = request(&serde_json::to_vec(&query).unwrap());
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        serde_json::from_slice::<Value>(&output.stdout).unwrap()
    };
    let find = |rel: &str, index: i32| filtered(rel, index, "");
    let model = "brush.safetensors";
    fs::write(
        root.join("simple.json"),
        json!({"loras":[{"path_idx":1,"subfolder":"set","filename":model}]}).to_string(),
    )
    .unwrap();
    let slots = json!({
        "kind": "nodes",
        "values": { "s": "set\\brush.safetensors" },
        "structure": {
            "nodes": [{"key":"n", "mode":4, "rows":[{"lora":"old.safetensors","on":false,"strength":0,"strengthTwo":-0.75}]}],
            "slots": [{"node":"n","id":"s","widget":"lora_1","field":"lora","kind":"model","folder":"loras"}]
        }
    });
    fs::write(root.join("slots.json"), slots.to_string()).unwrap();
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
    assert_eq!(warm["matches"][0]["root"], 1);
    assert!(warm["matches"][1]["root"].is_null());
    let fixed = json!({
        "kind":"nodes","structure":{
            "slots":[],
            "nodes":[
                {"key":"fixed","type":"LoraLoader","widgets":[["lora_name","locked.safetensors"],["strength_model",0],["strength_clip",0.5]]},
                {"key":"wired","type":"LoraLoader","widgets":[["lora_name","stale.safetensors"]]},
                {"key":"stack","rows":[{"lora":"stale.safetensors","strength":1}]},
                {"key":"custom","type":"CustomLoader","widgets":[["lora_name","guess.safetensors"]]}
            ],
            "links":[{"to":"wired","toName":"lora_name"},{"to":"stack","toName":"lora_1"},{"to":"fixed","toName":"strength_clip"}]
        }
    });
    fs::write(root.join("fixed.json"), fixed.to_string()).unwrap();
    let fixed = find("locked.safetensors", 0);
    assert_eq!(fixed["total"], 1);
    assert_eq!(fixed["matches"][0]["loras"][0]["model"], 0.0);
    assert!(fixed["matches"][0]["loras"][0]["clip"].is_null());
    assert_eq!(find("stale.safetensors", 0)["total"], 0);
    assert_eq!(find("guess.safetensors", 0)["total"], 0);
    assert_eq!(find("old.safetensors", 0)["total"], 0);
    let mut long = vec![json!({"filename":"brush.safetensors","subfolder":"set"}); 8];
    long.push(json!({"filename":"纸纹_50%.safetensors","subfolder":"画集"}));
    fs::write(
        root.join("stack.json"),
        json!({"name":"Paper","loras":long}).to_string(),
    )
    .unwrap();
    let ninth = filtered("set/brush.safetensors", 1, r"画集\纸纹_50%");
    assert_eq!(ninth["total"], 1);
    assert_eq!(ninth["matches"][0]["loras"].as_array().unwrap().len(), 8);
    assert_eq!(
        ninth["matches"][0]["matching_lora"],
        "画集/纸纹_50%.safetensors"
    );
    assert_eq!(filtered("set/brush.safetensors", 1, "PAPER")["total"], 1);
    assert_eq!(filtered("set/brush.safetensors", 1, "纸纹X50")["total"], 0);
    fs::remove_file(root.join("stack.json")).unwrap();
    fs::write(root.join("slots.json"), b"{}").unwrap();
    fs::remove_file(root.join("invalid.json")).unwrap();
    let changed = find("set/brush.safetensors", 0);
    assert_eq!(changed["total"], 0);
    assert_eq!(changed["skipped"], 0);
    fs::remove_file(root.join("simple.json")).unwrap();
    assert_eq!(find("set/brush.safetensors", 1)["total"], 0);
    fs::remove_dir_all(temp).unwrap();
}

#[test]
fn kept_page_agrees_with_single_image_and_preserves_order() {
    use serde_json::{Value, json};
    use std::fs;
    let tmp = std::env::temp_dir().join(format!("amb-kept-page-{}", std::process::id()));
    fs::create_dir_all(&tmp).unwrap();
    let store = |kind: &str| {
        let root = tmp.join(kind);
        fs::create_dir_all(&root).unwrap();
        json!({"root": root, "db": tmp.join(format!("{kind}.sqlite"))})
    };
    let mut query = json!({"op":"kept_page", "recipe":store("recipe"),"combo":store("combo"),"prompt":store("prompt")});
    let a = json!({"filename":"same.png","subfolder":"A"});
    let b = json!({"filename":"same.png","subfolder":"B"});
    fs::write(
        tmp.join("recipe/card.json"),
        json!({"name":"saved","source_image":a}).to_string(),
    )
    .unwrap();
    fs::write(
        tmp.join("combo/set.json"),
        json!({"name":"set","source_image":b}).to_string(),
    )
    .unwrap();
    fs::write(tmp.join("combo/bad.json"), "{").unwrap();
    fs::write(
        tmp.join("prompt/words.json"),
        json!({"kind":"prompt_plan","source":{"image":a}}).to_string(),
    )
    .unwrap();
    let call = |q: &Value| {
        let result = request(q.to_string().as_bytes());
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
        serde_json::from_slice::<Value>(&result.stdout).unwrap()
    };
    for sources in [vec![], vec![a.clone(); 51]] {
        query["sources"] = json!(sources);
        assert!(!request(query.to_string().as_bytes()).status.success());
    }
    query["sources"] = json!([b, a, b]);
    let page = call(&query);
    assert_eq!(page["skipped_combos"]["count"], 1);
    assert_eq!(page["rows"][0], page["rows"][2]);
    assert_eq!(page["rows"][0]["combo"]["name"], "set");
    assert_eq!(page["rows"][1]["recipe"]["name"], "saved");
    assert_eq!(page["rows"][1]["prompt_files"]["Ok"], json!(["words.json"]));
    for (i, source) in [(0, b), (1, a)] {
        let mut single = query.clone();
        single.as_object_mut().unwrap().remove("sources");
        single["op"] = json!("kept_image");
        single["subfolder"] = source["subfolder"].clone();
        single["filename"] = source["filename"].clone();
        let mut menu = call(&single);
        assert_eq!(
            menu.as_object_mut().unwrap().remove("skipped_combos"),
            Some(page["skipped_combos"].clone())
        );
        assert_eq!(menu, page["rows"][i]);
    }
    fs::remove_dir_all(tmp).unwrap();
}
