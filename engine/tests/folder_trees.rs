use serde_json::{Value, json};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

fn temp_dir(label: &str) -> PathBuf {
    let p = std::env::temp_dir().join(format!(
        "amb-ft-{label}-{}-{}",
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

#[cfg(windows)]
fn make_dir_link(link: &std::path::Path, target: &std::path::Path) -> bool {
    Command::new("cmd")
        .args(["/c", "mklink", "/J"])
        .arg(link)
        .arg(target)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

#[cfg(unix)]
fn make_dir_link(link: &std::path::Path, target: &std::path::Path) -> bool {
    std::os::unix::fs::symlink(target, link).is_ok()
}

#[test]
fn folder_trees_nested_amb_skip_and_extensions() {
    let dir = temp_dir("basic");
    let root_a = dir.join("root_a");
    let root_b = dir.join("root_b");
    let missing = dir.join("missing");

    fs::create_dir_all(root_a.join("anime/v2")).unwrap();
    fs::create_dir_all(root_a.join(".amb/cache")).unwrap();
    fs::create_dir_all(root_a.join("empty")).unwrap();
    fs::create_dir_all(&root_b).unwrap();

    fs::write(root_a.join("base.SAFETENSORS"), b"x").unwrap();
    fs::write(root_a.join("note.txt"), b"x").unwrap();
    fs::write(root_a.join("anime/style.ckpt"), b"x").unwrap();
    fs::write(root_a.join("anime/v2/q4.gguf"), b"x").unwrap();
    fs::write(root_a.join(".amb/hidden.safetensors"), b"x").unwrap();
    fs::write(root_b.join("upscaler.pth"), b"x").unwrap();

    let key_a = root_a.to_string_lossy().to_string();
    let key_b = root_b.to_string_lossy().to_string();
    let key_m = missing.to_string_lossy().to_string();

    let resp = call(&json!({
        "op": "folder_trees",
        "roots": [key_a, key_b, key_m],
        "extensions": [".safetensors", ".ckpt", "gguf", ".pth"]
    }));

    let ta = &resp["trees"][&key_a];
    assert_eq!(
        ta["/"],
        json!({"path": "/", "name": "[Root]", "has_models": true, "model_count": 1})
    );
    assert_eq!(
        ta["/anime"],
        json!({"path": "/anime", "name": "anime", "has_models": true, "model_count": 1})
    );
    assert_eq!(
        ta["/anime/v2"],
        json!({"path": "/anime/v2", "name": "v2", "has_models": true, "model_count": 1})
    );
    assert_eq!(
        ta["/empty"],
        json!({"path": "/empty", "name": "empty", "has_models": false, "model_count": 0})
    );
    assert!(ta.get("/.amb").is_none());
    assert!(ta.get("/.amb/cache").is_none());

    let tb = &resp["trees"][&key_b];
    assert_eq!(tb["/"]["model_count"], 1);
    assert_eq!(resp["trees"][&key_m], json!({}));

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn folder_trees_handles_mounted_pruning_and_cycles() {
    let dir = temp_dir("mounts");
    let root = dir.join("models");
    let ext_empty = dir.join("ext_empty");
    let ext_nested = dir.join("ext_nested");
    let ext_full = ext_nested.join("inner");

    fs::create_dir_all(root.join("sub")).unwrap();
    fs::create_dir_all(&ext_empty).unwrap();
    fs::create_dir_all(&ext_full).unwrap();
    fs::write(ext_full.join("m.safetensors"), b"x").unwrap();

    // Self-cycle inside root
    let cycle_link = root.join("sub/loop");
    let ok_cycle = make_dir_link(&cycle_link, &root);
    // Empty external mount -> must be pruned
    let empty_link = root.join("mount_empty");
    let ok_empty = make_dir_link(&empty_link, &ext_empty);
    // External mount with model only in nested child -> both parent mount and child kept
    let nested_link = root.join("mount_nested");
    let ok_nested = make_dir_link(&nested_link, &ext_nested);

    let key = root.to_string_lossy().to_string();
    let resp = call(&json!({
        "op": "folder_trees",
        "roots": [key],
        "extensions": [".safetensors"]
    }));
    let tree = &resp["trees"][&key];
    assert_eq!(tree["/"]["name"], "[Root]");
    if ok_cycle {
        assert!(tree.get("/sub/loop").is_none());
    }
    if ok_empty {
        assert!(tree.get("/mount_empty").is_none());
    }
    if ok_nested {
        assert_eq!(
            tree["/mount_nested"],
            json!({"path": "/mount_nested", "name": "mount_nested", "has_models": false, "model_count": 0})
        );
        assert_eq!(
            tree["/mount_nested/inner"],
            json!({"path": "/mount_nested/inner", "name": "inner", "has_models": true, "model_count": 1})
        );
    }

    // Remove links before remove_dir_all on Windows so targets aren't affected oddly
    let _ = fs::remove_dir(&cycle_link);
    let _ = fs::remove_dir(&empty_link);
    let _ = fs::remove_dir(&nested_link);
    fs::remove_dir_all(dir).unwrap();
}
