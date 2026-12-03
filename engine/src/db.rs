//! At most eight idle SQLite handles in the serial NDJSON worker.
use rusqlite::Connection;
use same_file::Handle;
use std::{
    cell::RefCell,
    collections::VecDeque,
    io,
    path::{Path, PathBuf},
    rc::Rc,
};

pub type Db = Rc<RefCell<Connection>>;
struct Entry {
    path: PathBuf,
    file: Handle,
    db: Db,
}
thread_local! {
    static CACHE: RefCell<Option<VecDeque<Entry>>> = const { RefCell::new(None) };
}

pub fn reset() {
    CACHE.with_borrow_mut(|cache| *cache = Some(VecDeque::new()));
}

pub fn discard() {
    CACHE.with_borrow_mut(|cache| {
        if let Some(entries) = cache {
            entries.clear();
        }
    });
}

pub fn open(path: &Path) -> Result<Db, Box<dyn std::error::Error>> {
    CACHE.with_borrow_mut(|cache| {
        let Some(entries) = cache else {
            return Ok(Rc::new(RefCell::new(Connection::open(path)?)));
        };
        let key = match path.canonicalize() {
            Ok(path) => path,
            Err(e) if e.kind() == io::ErrorKind::NotFound => path
                .parent()
                .ok_or("database needs a directory")?
                .canonicalize()?
                .join(path.file_name().ok_or("missing filename")?),
            Err(e) => return Err(e.into()),
        };
        if let Some(i) = entries.iter().position(|e| e.path == key) {
            let entry = entries.remove(i).expect("position in this queue");
            if Handle::from_path(&key).is_ok_and(|file| file == entry.file) {
                let db = entry.db.clone();
                entries.push_back(entry);
                return Ok(db);
            }
        }
        let db = Rc::new(RefCell::new(Connection::open(&key)?));
        let file = Handle::from_path(&key)?;
        if entries.len() == 8 {
            entries.pop_front();
        }
        entries.push_back(Entry {
            path: key,
            file,
            db: db.clone(),
        });
        Ok(db)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reuse_and_release_database_identity() {
        let dir = std::env::temp_dir().join(format!("amb-db-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("store.sqlite");
        reset();
        let first = open(&path).unwrap();
        first
            .borrow()
            .execute_batch("CREATE TABLE marker(id)")
            .unwrap();
        assert!(Rc::ptr_eq(
            &first,
            &open(&dir.join(".").join("store.sqlite")).unwrap()
        ));
        drop(first);
        #[cfg(unix)]
        {
            std::fs::rename(&path, dir.join("old.sqlite")).unwrap();
            assert!(
                !open(&path)
                    .unwrap()
                    .borrow()
                    .table_exists(None, "marker")
                    .unwrap()
            );
        }
        discard(); // releases both SQLite and the identity handle, also on Windows
        std::fs::remove_file(&path).unwrap();
        assert!(
            !open(&path)
                .unwrap()
                .borrow()
                .table_exists(None, "marker")
                .unwrap()
        );
        discard();
        std::fs::remove_dir_all(dir).unwrap();
    }
}
