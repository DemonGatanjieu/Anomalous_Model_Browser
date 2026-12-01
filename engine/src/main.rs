mod candidates;
mod combo_models;
mod history;
mod png;
mod proof_sheet;
mod recipe_sources;

use serde::{Deserialize, Serialize};
use std::io::{self, Read};
use std::path::PathBuf;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Request {
    Health,
    KeptImage {
        recipe: recipe_sources::Store,
        combo: recipe_sources::Store,
        prompt: recipe_sources::Store,
        subfolder: String,
        filename: String,
    },
    KeptPage {
        recipe: recipe_sources::Store,
        combo: recipe_sources::Store,
        prompt: recipe_sources::Store,
        sources: Vec<recipe_sources::Source>,
    },
    RecipeSource {
        #[serde(default)]
        kind: recipe_sources::Kind,
        root: PathBuf,
        db: PathBuf,
        subfolder: String,
        filename: String,
    },
    ModelCombos {
        root: PathBuf,
        db: PathBuf,
        folder: String,
        rel: String,
        index: i64,
        offset: u32,
        #[serde(default)]
        filter: String,
    },
    ModelCandidates {
        roots: Vec<PathBuf>,
        refs: Vec<candidates::Reference>,
        extensions: Vec<String>,
    },
    ModelImages(history::Query),
    ProofSheet(proof_sheet::Query),
}

#[derive(Serialize)]
struct Health {
    protocol_version: u32,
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
        Request::KeptImage {
            recipe,
            combo,
            prompt,
            subfolder,
            filename,
        } => serde_json::to_writer(
            io::stdout().lock(),
            &recipe_sources::menu(recipe, combo, prompt, &subfolder, &filename)?,
        )?,
        Request::KeptPage {
            recipe,
            combo,
            prompt,
            sources,
        } => serde_json::to_writer(
            io::stdout().lock(),
            &recipe_sources::page(recipe, combo, prompt, &sources)?,
        )?,
        Request::RecipeSource {
            kind,
            root,
            db,
            subfolder,
            filename,
        } => serde_json::to_writer(
            io::stdout().lock(),
            &recipe_sources::lookup(&root, &db, &subfolder, &filename, kind)?,
        )?,
        Request::ModelCombos {
            root,
            db,
            folder,
            rel,
            index,
            offset,
            filter,
        } => serde_json::to_writer(
            io::stdout().lock(),
            &combo_models::page(&root, &db, &folder, &rel, index, offset, &filter)?,
        )?,
        Request::ModelCandidates {
            roots,
            refs,
            extensions,
        } => serde_json::to_writer(
            io::stdout().lock(),
            &candidates::find(&roots, &refs, &extensions)?,
        )?,
        Request::ModelImages(query) => {
            serde_json::to_writer(io::stdout().lock(), &history::page(query)?)?
        }
        Request::ProofSheet(query) => {
            serde_json::to_writer(io::stdout().lock(), &proof_sheet::render(query)?)?
        }
        Request::Health => serde_json::to_writer(
            io::stdout().lock(),
            &Health {
                protocol_version: 2,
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
