mod candidates;
mod combo_models;
mod db;
mod folder_trees;
mod gallery_facts;
mod history;
mod png;
mod proof_sheet;
mod recipe_sources;

use serde::{Deserialize, Serialize};
use std::io::{self, BufRead, Read, Write};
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
    KeptAll {
        #[serde(default)]
        refresh: bool,
        recipe: recipe_sources::Store,
        combo: recipe_sources::Store,
        prompt: recipe_sources::Store,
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
    ModelRelations {
        outputs: history::Query,
        combos: combo_models::Lookup,
    },
    ModelImages(history::Query),
    ProofSheet(proof_sheet::Query),
    GalleryFacts(gallery_facts::Query),
    FolderTrees(folder_trees::Query),
}

#[derive(Serialize)]
struct Health {
    protocol_version: u32,
    engine: &'static str,
    modes: [&'static str; 1],
    ops: [&'static str; 5],
}

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const MAX: usize = 4 * 1024 * 1024;

fn dispatch(input: &[u8], output: impl Write) -> Result<()> {
    let request: Request = serde_json::from_slice(input)?;
    match request {
        Request::KeptImage {
            recipe,
            combo,
            prompt,
            subfolder,
            filename,
        } => serde_json::to_writer(
            output,
            &recipe_sources::menu(recipe, combo, prompt, &subfolder, &filename)?,
        )?,
        Request::KeptAll {
            refresh,
            recipe,
            combo,
            prompt,
        } => serde_json::to_writer(
            output,
            &recipe_sources::all(recipe, combo, prompt, refresh)?,
        )?,
        Request::KeptPage {
            recipe,
            combo,
            prompt,
            sources,
        } => serde_json::to_writer(
            output,
            &recipe_sources::page(recipe, combo, prompt, &sources)?,
        )?,
        Request::RecipeSource {
            kind,
            root,
            db,
            subfolder,
            filename,
        } => serde_json::to_writer(
            output,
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
            output,
            &combo_models::page(&root, &db, &folder, &rel, index, offset, &filter)?,
        )?,
        Request::ModelCandidates {
            roots,
            refs,
            extensions,
        } => serde_json::to_writer(output, &candidates::find(&roots, &refs, &extensions)?)?,
        Request::ModelRelations { outputs, combos } => {
            let recent = history::page(outputs)?.brief();
            let related = combo_models::brief(combos)?;
            serde_json::to_writer(
                output,
                &serde_json::json!({
                    "recent_outputs": recent, "related_combos": related
                }),
            )?;
        }
        Request::ModelImages(query) => serde_json::to_writer(output, &history::page(query)?)?,
        Request::ProofSheet(query) => serde_json::to_writer(output, &proof_sheet::render(query)?)?,
        Request::GalleryFacts(query) => serde_json::to_writer(output, &gallery_facts::run(query))?,
        Request::FolderTrees(query) => serde_json::to_writer(output, &folder_trees::run(query))?,
        Request::Health => serde_json::to_writer(
            output,
            &Health {
                protocol_version: 2,
                engine: "amb-engine",
                modes: ["serve"],
                ops: [
                    "kept_all",
                    "refresh_keeps",
                    "model_relations",
                    "gallery_facts",
                    "folder_trees",
                ],
            },
        )?,
    }
    Ok(())
}

fn serve(mut reader: impl BufRead, mut writer: impl Write) -> Result<()> {
    db::reset();
    let mut frame = Vec::new();
    let mut reply = Vec::new();
    loop {
        frame.clear();
        if reader
            .by_ref()
            .take(MAX as u64 + 2)
            .read_until(b'\n', &mut frame)?
            == 0
        {
            return Ok(());
        }
        let input = frame.strip_suffix(b"\n").unwrap_or(&frame);
        reply.clear();
        let result = if input.len() > MAX {
            if !frame.ends_with(b"\n") {
                reader.skip_until(b'\n')?;
            }
            Err("request exceeds 4 MiB".into())
        } else {
            dispatch(input, &mut reply)
        };
        if let Err(error) = result {
            db::reset();
            reply.clear();
            serde_json::to_writer(
                &mut reply,
                &serde_json::json!({"worker_error":error.to_string()}),
            )?;
        }
        reply.push(b'\n');
        writer.write_all(&reply)?;
        writer.flush()?;
    }
}

fn run() -> Result<()> {
    let stdin = io::stdin().lock();
    let stdout = io::stdout().lock();
    if std::env::args().nth(1).as_deref() == Some("--serve") {
        return serve(stdin, stdout);
    }
    let mut input = Vec::new();
    stdin.take(MAX as u64 + 1).read_to_end(&mut input)?;
    if input.len() > MAX {
        return Err("request exceeds 4 MiB".into());
    }
    dispatch(&input, stdout)
}

fn main() {
    if let Err(error) = run() {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
