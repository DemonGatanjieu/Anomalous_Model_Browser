use rayon::prelude::*;
use same_file::Handle;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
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

struct ExtMatcher {
    lower: String,
    is_ascii: bool,
}

struct ChildDir {
    path: PathBuf,
    rel: String,
    name: String,
    boundary: String,
    mounted: bool,
    key: Option<Rc<DirId>>,
}

pub fn run(query: Query) -> Response {
    let exts: Vec<ExtMatcher> = query
        .extensions
        .into_iter()
        .filter(|e| !e.is_empty())
        .map(|e| {
            let low = e.to_lowercase();
            let lower = if low.starts_with('.') {
                low
            } else {
                format!(".{low}")
            };
            let is_ascii = lower.is_ascii();
            ExtMatcher { lower, is_ascii }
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

fn dir_id_lazy(path: &Path, norm_fallback: Option<&str>) -> DirId {
    match Handle::from_path(path) {
        Ok(h) => DirId::Handle(h),
        Err(_) => match norm_fallback {
            Some(s) => DirId::Path(s.to_string()),
            None => DirId::Path(normalize_path(path)),
        },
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

fn is_reparse_dir_entry(entry: &fs::DirEntry, ft: &fs::FileType) -> bool {
    if ft.is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        entry
            .metadata()
            .is_ok_and(|m| m.file_attributes() & 0x400 != 0)
    }
    #[cfg(not(windows))]
    {
        let _ = entry;
        false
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

fn is_model_file(name: &str, exts: &[ExtMatcher]) -> bool {
    let name_bytes = name.as_bytes();
    let mut lower_buf: Option<String> = None;
    for ext in exts {
        if ext.is_ascii {
            let ext_len = ext.lower.len();
            if name_bytes.len() >= ext_len
                && name_bytes[name_bytes.len() - ext_len..]
                    .eq_ignore_ascii_case(ext.lower.as_bytes())
            {
                return true;
            }
        } else {
            let low = lower_buf.get_or_insert_with(|| name.to_lowercase());
            if low.ends_with(&ext.lower) {
                return true;
            }
        }
    }
    false
}

fn parent_rel(rel: &str) -> &str {
    match rel.rfind('/') {
        Some(idx) => &rel[..idx],
        None => "",
    }
}

struct WalkState<'a> {
    exts: &'a [ExtMatcher],
    tree: BTreeMap<String, FolderEntry>,
    empty_mounted: HashSet<String>,
    ancestors: HashSet<Rc<DirId>>,
    ancestor_stack: Vec<(PathBuf, Option<Rc<DirId>>)>,
    hydrated_len: usize,
    seen_entries: usize,
}

impl WalkState<'_> {
    fn hydrate_ancestors(&mut self) {
        while self.hydrated_len < self.ancestor_stack.len() {
            let path = &self.ancestor_stack[self.hydrated_len].0;
            let key = Rc::new(dir_id_lazy(path, None));
            self.ancestors.insert(Rc::clone(&key));
            self.ancestor_stack[self.hydrated_len].1 = Some(key);
            self.hydrated_len += 1;
        }
    }

    fn push_unhydrated(&mut self, path: PathBuf) {
        self.ancestor_stack.push((path, None));
    }

    fn push_hydrated(&mut self, path: PathBuf, key: Rc<DirId>) -> bool {
        self.hydrate_ancestors();
        if !self.ancestors.insert(Rc::clone(&key)) {
            return false;
        }
        self.ancestor_stack.push((path, Some(key)));
        self.hydrated_len += 1;
        true
    }

    fn pop_ancestor(&mut self) {
        if let Some((_, opt_key)) = self.ancestor_stack.pop()
            && let Some(key) = opt_key
        {
            self.ancestors.remove(&key);
            self.hydrated_len -= 1;
        }
    }
}

fn walk_tree(base_dir: &Path, exts: &[ExtMatcher]) -> BTreeMap<String, FolderEntry> {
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
        ancestor_stack: Vec::new(),
        hydrated_len: 0,
        seen_entries: 0,
    };
    if cfg!(windows) {
        state.push_unhydrated(base_dir.to_path_buf());
    } else {
        let root_key = Rc::new(dir_id_lazy(base_dir, Some(&root_norm)));
        state.push_hydrated(base_dir.to_path_buf(), root_key);
    }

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
    state.pop_ancestor();

    for path in state.empty_mounted {
        state.tree.remove(&path);
    }

    state.tree
}

#[allow(clippy::too_many_arguments)]
fn prepare_child_dir(
    state: &mut WalkState<'_>,
    child_path: PathBuf,
    entry_name: &str,
    rel: &str,
    boundary: &str,
    mounted: bool,
    depth: usize,
    reparse: bool,
) -> Option<ChildDir> {
    if depth >= MAX_DEPTH || entry_name.eq_ignore_ascii_case(".amb") || !is_valid_name(entry_name) {
        return None;
    }
    let (child_boundary, child_mounted, key) = if reparse {
        state.hydrate_ancestors();
        let real = fs::canonicalize(&child_path).ok()?;
        if has_amb_component(&real) {
            return None;
        }
        let real_norm = normalize_path(&real);
        let (b, m) = if !is_under(boundary, &real_norm) {
            if mounted
                || is_under(&real_norm, boundary)
                || real.parent().is_none()
                || is_forbidden_mount_target(&real_norm)
            {
                return None;
            }
            (real_norm.clone(), true)
        } else {
            (boundary.to_string(), mounted)
        };
        let key = Rc::new(dir_id_lazy(&child_path, Some(&real_norm)));
        if state.ancestors.contains(&key) {
            return None;
        }
        (b, m, Some(key))
    } else if cfg!(windows) {
        // NTFS forbids directory hardlinks; non-reparse child dirs cannot form cycles.
        (boundary.to_string(), mounted, None)
    } else {
        let key = Rc::new(dir_id_lazy(&child_path, None));
        if state.ancestors.contains(&key) {
            return None;
        }
        (boundary.to_string(), mounted, Some(key))
    };

    let child_rel = if rel == "/" {
        format!("/{entry_name}")
    } else {
        format!("{rel}/{entry_name}")
    };
    Some(ChildDir {
        path: child_path,
        rel: child_rel,
        name: entry_name.to_string(),
        boundary: child_boundary,
        mounted: child_mounted,
        key,
    })
}

fn classify_entry(
    state: &mut WalkState<'_>,
    entry: fs::DirEntry,
    entry_name: &str,
    rel: &str,
    boundary: &str,
    mounted: bool,
    depth: usize,
    children: &mut Vec<ChildDir>,
) -> bool {
    let Ok(ft) = entry.file_type() else {
        return false;
    };
    if ft.is_file() {
        return is_model_file(entry_name, state.exts);
    }
    if ft.is_dir() {
        if depth >= MAX_DEPTH
            || entry_name.eq_ignore_ascii_case(".amb")
            || !is_valid_name(entry_name)
        {
            return false;
        }
        let reparse = is_reparse_dir_entry(&entry, &ft);
        if let Some(child) = prepare_child_dir(
            state,
            entry.path(),
            entry_name,
            rel,
            boundary,
            mounted,
            depth,
            reparse,
        ) {
            children.push(child);
        }
        return false;
    }

    let child_path = entry.path();
    let (reparse, is_dir) = if ft.is_symlink() {
        (true, fs::metadata(&child_path).is_ok_and(|m| m.is_dir()))
    } else {
        let Ok(lmeta) = fs::symlink_metadata(&child_path) else {
            return false;
        };
        let r = is_reparse_point(&lmeta);
        let d = if r {
            fs::metadata(&child_path).is_ok_and(|m| m.is_dir())
        } else {
            lmeta.is_dir()
        };
        (r, d)
    };

    if is_dir {
        if let Some(child) = prepare_child_dir(
            state,
            child_path,
            entry_name,
            rel,
            boundary,
            mounted,
            depth,
            reparse,
        ) {
            children.push(child);
        }
        return false;
    }
    if is_model_file(entry_name, state.exts) {
        return !mounted || fs::metadata(&child_path).is_ok_and(|m| m.is_file());
    }
    false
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
        if classify_entry(
            state,
            entry,
            entry_name,
            rel,
            boundary,
            mounted,
            depth,
            &mut children,
        ) {
            model_count += 1;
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

    children.sort_by(|a, b| a.name.cmp(&b.name));
    for child in children {
        let pushed = match child.key {
            Some(key) => state.push_hydrated(child.path.clone(), key),
            None => {
                state.push_unhydrated(child.path.clone());
                true
            }
        };
        if pushed {
            visit_dir(
                state,
                &child.path,
                &child.rel,
                &child.name,
                &child.boundary,
                child.mounted,
                depth + 1,
            );
            state.pop_ancestor();
        }
    }
}
