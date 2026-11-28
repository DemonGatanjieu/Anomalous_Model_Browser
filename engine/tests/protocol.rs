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
