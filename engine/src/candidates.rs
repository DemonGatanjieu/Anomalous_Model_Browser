use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use walkdir::WalkDir;

const SHOW: usize = 12;

#[derive(Deserialize)]
pub struct Reference {
    name: String,
    #[serde(default)]
    filter: String,
    size: Option<u64>,
    roots: Vec<usize>,
}

#[derive(Serialize)]
pub struct Candidate {
    root: usize,
    rel: String,
    bytes: u64,
    #[serde(skip)]
    rank: u8,
}

#[derive(Default, Serialize)]
pub struct Matches {
    total: usize,
    candidates: Vec<Candidate>,
}

impl Matches {
    fn add(&mut self, candidate: Candidate) {
        self.total += 1;
        let order =
            |a: &Candidate, b: &Candidate| (a.rank, &a.rel, a.root).cmp(&(b.rank, &b.rel, b.root));
        let pos = self
            .candidates
            .partition_point(|old| !order(old, &candidate).is_gt());
        if pos < SHOW {
            self.candidates.insert(pos, candidate);
            self.candidates.truncate(SHOW);
        }
    }
}

pub fn find(
    roots: &[PathBuf],
    refs: &[Reference],
    extensions: &[String],
) -> Result<Vec<Matches>, Box<dyn std::error::Error>> {
    if refs.len() > 128
        || roots.len() > 256
        || refs
            .iter()
            .any(|r| r.roots.iter().any(|&i| i >= roots.len()))
    {
        return Err("invalid library query".into());
    }
    let mut results: Vec<Matches> = refs.iter().map(|_| Matches::default()).collect();
    let names: Vec<String> = refs
        .iter()
        .map(|r| r.name.replace('\\', "/").to_lowercase())
        .collect();
    let filters: Vec<_> = refs
        .iter()
        .map(|r| r.filter.replace('\\', "/").to_lowercase())
        .collect();
    let mut seen = 0;
    for (slot, root) in roots.iter().enumerate() {
        let mut by_name: HashMap<&str, Vec<usize>> = HashMap::new();
        let mut by_size: HashMap<u64, Vec<usize>> = HashMap::new();
        for (i, r) in refs
            .iter()
            .enumerate()
            .filter(|(_, r)| r.roots.contains(&slot))
        {
            by_name
                .entry(names[i].rsplit('/').next().unwrap())
                .or_default()
                .push(i);
            if let Some(size) = r.size {
                by_size.entry(size).or_default().push(i);
            }
        }
        if by_name.is_empty() {
            continue;
        }
        let mut walk = WalkDir::new(root)
            .min_depth(1)
            .follow_links(false)
            .into_iter();
        while let Some(entry) = walk.next() {
            let entry = entry?;
            seen += 1;
            if seen > 500_000 || entry.depth() > 128 {
                return Err("model library exceeds traversal limit".into());
            }
            let path = entry.path();
            if entry.file_type().is_dir() {
                if entry.file_name() == ".amb" || crate::history::is_link(&entry.metadata()?) {
                    walk.skip_current_dir();
                }
                continue;
            }
            let Some(ext) = path.extension().and_then(|x| x.to_str()) else {
                continue;
            };
            if !extensions.iter().any(|e| e.eq_ignore_ascii_case(ext)) {
                continue;
            }
            let filename = entry
                .file_name()
                .to_str()
                .ok_or("non-UTF-8 model name")?
                .to_lowercase();
            let named = by_name
                .get(filename.as_str())
                .map(Vec::as_slice)
                .unwrap_or(&[]);
            if named.is_empty() && by_size.is_empty() {
                continue;
            }
            // Windows directory enumeration already carries the size of a regular file.
            // A file symlink needs the target size. Never recurse through a directory link.
            let meta = if entry.file_type().is_symlink() {
                match path.metadata() {
                    Ok(m) => m,
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                    Err(e) => return Err(e.into()),
                }
            } else {
                match entry.metadata() {
                    Ok(m) => m,
                    Err(e)
                        if e.io_error()
                            .is_some_and(|e| e.kind() == std::io::ErrorKind::NotFound) =>
                    {
                        continue;
                    }
                    Err(e) => return Err(e.into()),
                }
            };
            if !meta.is_file() {
                continue;
            }
            let bytes = meta.len();
            let sized = by_size.get(&bytes).map(Vec::as_slice).unwrap_or(&[]);
            if named.is_empty() && sized.is_empty() {
                continue;
            }
            let rel = path
                .strip_prefix(root)?
                .to_str()
                .ok_or("non-UTF-8 model path")?
                .replace(std::path::MAIN_SEPARATOR, "/");
            let normalized = rel.to_lowercase();
            for &i in named
                .iter()
                .chain(sized.iter().filter(|i| !named.contains(i)))
            {
                if !normalized.contains(&filters[i]) {
                    continue;
                }
                let rank = if refs[i].size.is_some_and(|n| n != bytes) {
                    3
                } else if normalized == names[i] {
                    0
                } else if named.contains(&i) {
                    1
                } else {
                    2
                };
                results[i].add(Candidate {
                    root: slot,
                    rel: rel.clone(),
                    bytes,
                    rank,
                });
            }
        }
    }
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn matches_exact_paths_renames_and_duplicates_within_the_requested_root() {
        let root = std::env::temp_dir().join(format!("amb-candidates-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let a = root.join("library");
        let b = root.join("other-type");
        for folder in [a.join("series"), a.join(".amb"), b.clone()] {
            fs::create_dir_all(folder).unwrap();
        }
        for name in [
            "series/model.gguf",
            "model.gguf",
            "renamed.gguf",
            ".amb/private.gguf",
        ] {
            fs::write(a.join(name), b"abc").unwrap();
        }
        fs::write(b.join("model.gguf"), b"abc").unwrap();
        for i in 0..15 {
            fs::write(a.join(format!("extra-{i}.gguf")), b"abc").unwrap();
        }
        let query = |name: &str, size| Reference {
            name: name.into(),
            filter: String::new(),
            size,
            roots: vec![0],
        };
        let mut narrowed = query("gone.gguf", Some(3));
        narrowed.filter = "extra-14".into();
        let results = find(
            &[a, b],
            &[
                query("Series/Model.GGUF", Some(3)),
                query("gone.gguf", None),
                narrowed,
            ],
            &["gguf".into()],
        )
        .unwrap();
        assert_eq!(results[0].total, 18);
        assert_eq!(results[0].candidates.len(), SHOW);
        assert_eq!(results[0].candidates[0].rel, "series/model.gguf");
        assert_eq!(results[0].candidates[1].rel, "model.gguf");
        assert_eq!(results[1].total, 0);
        assert_eq!(results[2].total, 1);
        assert_eq!(results[2].candidates[0].rel, "extra-14.gguf");
        fs::remove_dir_all(root).unwrap();
    }
}
