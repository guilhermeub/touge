use std::path::{Path, PathBuf};

use rusqlite::{Connection, OptionalExtension};

use crate::error::Result;

const SCHEMA: &str = "
    CREATE TABLE IF NOT EXISTS repos (
        path TEXT PRIMARY KEY,
        opened_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        repo TEXT NOT NULL REFERENCES repos,
        title TEXT NOT NULL,
        branch TEXT NOT NULL,
        status TEXT NOT NULL,
        activity TEXT,
        agent TEXT,
        session TEXT
    );
    CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY,
        task INTEGER NOT NULL REFERENCES tasks ON DELETE CASCADE,
        event TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS events_by_task ON events (task);
    CREATE TABLE IF NOT EXISTS changes (
        id INTEGER PRIMARY KEY,
        task INTEGER NOT NULL REFERENCES tasks ON DELETE CASCADE,
        tool_call TEXT,
        snapshot TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS changes_by_task ON changes (task);
";

/// The local database. See ADR 0003.
pub struct Store(Connection);

impl Store {
    pub fn open(file: &Path) -> Result<Self> {
        let db = Connection::open(file)?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        db.pragma_update(None, "synchronous", "NORMAL")?;
        db.pragma_update(None, "foreign_keys", true)?;
        db.execute_batch(SCHEMA)?;
        Ok(Self(db))
    }

    pub fn remember_repo(&self, path: &Path) -> Result<()> {
        self.0.execute(
            "INSERT INTO repos VALUES (?1, unixepoch('subsec') * 1000)
             ON CONFLICT DO UPDATE SET opened_at = excluded.opened_at",
            [path.to_string_lossy()],
        )?;
        Ok(())
    }

    pub fn last_repo(&self) -> Result<Option<PathBuf>> {
        let path = self
            .0
            .query_row(
                "SELECT path FROM repos ORDER BY opened_at DESC LIMIT 1",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()?;
        Ok(path.map(PathBuf::from))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remembers_the_last_opened_repo() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("test.db")).unwrap();
        assert_eq!(store.last_repo().unwrap(), None);
        for path in ["/a", "/b", "/a"] {
            store.remember_repo(Path::new(path)).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
        assert_eq!(store.last_repo().unwrap(), Some("/a".into()));
    }
}
