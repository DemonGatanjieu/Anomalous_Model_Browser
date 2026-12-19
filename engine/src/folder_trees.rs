use rayon::prelude::*;
use same_file::Handle;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Component, Path};
use std::rc::Rc;

const MAX_DEPTH: usize = 128;
const MAX_ENTRIES: usize = 500_000;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Query {
    pub roots: Vec<String>,
    pub extensions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct FolderEntry {
    pub path: String,
    pub name: String,
    pub has_models: bool,
    pub model_count: usize,
}

#[derive(Serialize)]
pub struct Response {
    pub trees: BTreeMap<String, BTreeMap<String, FolderEntry>>,
}

#[derive(Hash, PartialEq, Eq)]
enum DirId {
    Handle(Handle),
    Path(String),
}

pub fn run(query: Query) -> Response {
    let exts: Vec<String> = query
        .extensions
        .into_iter()
        .filter(|e| !e.is_empty())
        .map(|e| {
            let low = e.to_lowercase();
            if low.starts_with('.') {
                low
            } else {
                format!(".{low}")
            }
        })
        .collect();

    let trees: BTreeMap<String, BTreeMap<String, FolderEntry>> = query
        .roots
        .into_par_iter()
        .map(|root| {
            let tree = walk_tree(Path::new(&root), &exts);
            (root, tree)
        })
        .collect();

    Response { trees }
}

fn dir_id(path: &Path, norm_fallback: &str) -> DirId {
    match Handle::from_path(path) {
        Ok(h) => DirId::Handle(h),
        Err(_) => DirId::Path(norm_fallback.to_string()),
    }
}

fn is_reparse_point(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes() & 0x400 != 0 || meta.file_type().is_symlink()
    }
    #[cfg(not(windows))]
    {
        meta.file_type().is_symlink()
    }
}

fn normalize_path(path: &Path) -> String {
    let s = path.to_string_lossy();
    #[cfg(windows)]
    {
        let stripped = if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
            format!(r"\\{rest}")
        } else if let Some(rest) = s.strip_prefix(r"\\?\") {
            rest.to_string()
        } else {
            s.into_owned()
        };
        stripped.replace('/', r"\").to_lowercase()
    }
    #[cfg(not(windows))]
    {
        s.into_owned()
    }
}

fn is_under(root_norm: &str, path_norm: &str) -> bool {
    let sep = if cfg!(windows) { '\\' } else { '/' };
    let r = root_norm.trim_end_matches(sep);
    let p = path_norm.trim_end_matches(sep);
    if r == p {
        return true;
    }
    if r.is_empty() {
        return p.starts_with(sep);
    }
    p.len() > r.len() && p.starts_with(r) && p.as_bytes()[r.len()] == sep as u8
}

fn has_amb_component(path: &Path) -> bool {
    path.components().any(|c| match c {
        Component::Normal(s) => s.to_str().is_some_and(|n| n.eq_ignore_ascii_case(".amb")),
        _ => false,
    })
}

fn is_valid_name(name: &str) -> bool {
    if name.is_empty() || name == "." || name == ".." {
        return false;
    }
    if name.contains(['/', '\\', ':', '\0']) {
        return false;
    }
    #[cfg(windows)]
    {
        if name.ends_with([' ', '.']) {
            return false;
        }
        let stem = name.split('.').next().unwrap_or(name).to_ascii_uppercase();
        if matches!(
            stem.as_str(),
            "CON"
                | "PRN"
                | "AUX"
                | "NUL"
                | "COM1"
                | "COM2"
                | "COM3"
                | "COM4"
                | "COM5"
                | "COM6"
                | "COM7"
                | "COM8"
                | "COM9"
                | "LPT1"
                | "LPT2"
                | "LPT3"
                | "LPT4"
                | "LPT5"
                | "LPT6"
                | "LPT7"
                | "LPT8"
                | "LPT9"
        ) {
            return false;
        }
    }
    true
}

fn is_forbidden_mount_target(real_norm: &str) -> bool {
    #[cfg(windows)]
    {
        if real_norm.starts_with(r"\\") {
            return true;
        }
        if let Ok(sys) = std::env::var("SystemRoot") {
            let sys_norm = normalize_path(Path::new(&sys));
            if is_under(&sys_norm, real_norm) {
                return true;
            }
        }
    }
    let _ = real_norm;
    false
}

fn is_model_file(name: &str, exts: &[String]) -> bool {
    let lower = name.to_lowercase();
    exts.iter().any(|ext| lower.ends_with(ext))
}

fn parent_rel(rel: &str) -> &str {
    match rel.rfind('/') {
        Some(idx) => &rel[..idx],
        None => "",
    }
}

struct WalkState<'a> {
    exts: &'a [String],
    tree: BTreeMap<String, FolderEntry>,
    empty_mounted: HashSet<String>,
    ancestors: HashSet<Rc<DirId>>,
    seen_entries: usize,
}

fn walk_tree(base_dir: &Path, exts: &[String]) -> BTreeMap<String, FolderEntry> {
    let Ok(root_meta) = fs::metadata(base_dir) else {
        return BTreeMap::new();
    };
    if !root_meta.is_dir() {
        return BTreeMap::new();
    }
    let root_real = match fs::canonicalize(base_dir) {
        Ok(p) => p,
        Err(_) => return BTreeMap::new(),
    };
    let root_norm = normalize_path(&root_real);
    let mut state = WalkState {
        exts,
        tree: BTreeMap::new(),
        empty_mounted: HashSet::new(),
        ancestors: HashSet::new(),
        seen_entries: 0,
    };
    state.ancestors.insert(Rc::new(dir_id(base_dir, &root_norm)));

    // Top-down DFS guarantees every ancestor is recorded before its descendants,
    // so empty-mounted-dir pruning matches Python's os.walk top-down traversal.
    visit_dir(
        &mut state,
        base_dir,
        "/",
        "[Root]",
        &root_norm,
        false,
        0,
    );

    for path in state.empty_mounted {
        state.tree.remove(&path);
    }

    state.tree
}

fn visit_dir(
    state: &mut WalkState<'_>,
    abs: &Path,
    rel: &str,
    name: &str,
    boundary: &str,
    mounted: bool,
    depth: usize,
) {
    let Ok(read_dir) = fs::read_dir(abs) else {
        return;
    };

    let mut model_count = 0usize;
    let mut children = Vec::new();

    for entry_res in read_dir {
        let Ok(entry) = entry_res else {
            continue;
        };
        state.seen_entries += 1;
        if state.seen_entries > MAX_ENTRIES {
            break;
        }
        let os_name = entry.file_name();
        let Some(entry_name) = os_name.to_str() else {
            continue;
        };
        let child_path = entry.path();
        let Ok(lmeta) = fs::symlink_metadata(&child_path) else {
            continue;
        };
        let reparse = is_reparse_point(&lmeta);
        let is_dir = if reparse {
            fs::metadata(&child_path).is_ok_and(|m| m.is_dir())
        } else {
            lmeta.is_dir()
        };

        if is_dir {
            if depth >= MAX_DEPTH
                || entry_name.eq_ignore_ascii_case(".amb")
                || !is_valid_name(entry_name)
            {
                continue;
            }
            let (child_boundary, child_mounted, key) = if reparse {
                let Ok(real) = fs::canonicalize(&child_path) else {
                    continue;
                };
                if has_amb_component(&real) {
                    continue;
                }
                let real_norm = normalize_path(&real);
                let (b, m) = if !is_under(boundary, &real_norm) {
                    if mounted
                        || is_under(&real_norm, boundary)
                        || real.parent().is_none()
                        || is_forbidden_mount_target(&real_norm)
                    {
                        continue;
                    }
                    (real_norm.clone(), true)
                } else {
                    (boundary.to_string(), mounted)
                };
                let key = dir_id(&child_path, &real_norm);
                (b, m, key)
            } else {
                let fallback = normalize_path(&child_path);
                let key = dir_id(&child_path, &fallback);
                (boundary.to_string(), mounted, key)
            };

            if state.ancestors.contains(&key) {
                continue;
            }
            let child_rel = if rel == "/" {
                format!("/{entry_name}")
            } else {
                format!("{rel}/{entry_name}")
            };
            children.push((
                child_path,
                child_rel,
                entry_name.to_string(),
                child_boundary,
                child_mounted,
                key,
            ));
        } else if is_model_file(entry_name, state.exts) {
            let count_it = if mounted {
                fs::metadata(&child_path).is_ok_and(|m| m.is_file())
            } else {
                true
            };
            if count_it {
                model_count += 1;
            }
        }
    }

    if mounted {
        if model_count == 0 {
            state.empty_mounted.insert(rel.to_string());
        } else {
            let mut parent = parent_rel(rel);
            while !parent.is_empty() && state.empty_mounted.remove(parent) {
                parent = parent_rel(parent);
            }
        }
    }

    state.tree.insert(
        rel.to_string(),
        FolderEntry {
            path: rel.to_string(),
            name: name.to_string(),
            has_models: model_count > 0,
            model_count,
        },
    );

    children.sort_by(|a, b| a.2.cmp(&b.2));
    for (child_path, child_rel, entry_name, child_boundary, child_mounted, key) in children {
        let rc_key = Rc::new(key);
        if state.ancestors.insert(Rc::clone(&rc_key)) {
            visit_dir(
                state,
                &child_path,
                &child_rel,
                &entry_name,
                &child_boundary,
                child_mounted,
                depth + 1,
            );
            state.ancestors.remove(&rc_key);
        }
    }
}
