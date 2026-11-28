use serde::{Deserialize, Serialize};
use std::io::{self, Read};

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Request {
    Health,
}

#[derive(Serialize)]
struct Health {
    protocol: u8,
    engine: &'static str,
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let mut input = Vec::new();
    io::stdin().take(65537).read_to_end(&mut input)?;
    if input.len() > 65536 {
        return Err("request exceeds 64 KiB".into());
    }
    let request: Request = serde_json::from_slice(&input)?;
    match request {
        Request::Health => serde_json::to_writer(
            io::stdout().lock(),
            &Health {
                protocol: 1,
                engine: "amb-engine",
            },
        )?,
    }
    Ok(())
}

fn main() {
    if let Err(error) = run() {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
