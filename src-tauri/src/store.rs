use std::path::{Path, PathBuf};

use rusqlite::types::{FromSql, FromSqlError, FromSqlResult, ToSql, ToSqlOutput, ValueRef};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde_json::Value;

use crate::agent::events::Event;
use crate::commands::Commands;
use crate::error::Result;
use crate::review::{Change, Comment, Reply, StretchKind, Turn};
use crate::tasks::{Status, Task};
use crate::tester::Test;

const SCHEMA: &str = "
    CREATE TABLE IF NOT EXISTS repos (
        path TEXT PRIMARY KEY,
        opened_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS commands (
        repo TEXT PRIMARY KEY REFERENCES repos,
        commands TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        repo TEXT NOT NULL REFERENCES repos,
        title TEXT NOT NULL,
        branch TEXT NOT NULL,
        worktree TEXT NOT NULL,
        status TEXT NOT NULL,
        activity TEXT,
        agent TEXT,
        session TEXT,
        kind TEXT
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
    CREATE TABLE IF NOT EXISTS turns (
        id INTEGER PRIMARY KEY,
        task INTEGER NOT NULL REFERENCES tasks ON DELETE CASCADE,
        prompt TEXT NOT NULL,
        start TEXT NOT NULL,
        end TEXT
    );
    CREATE INDEX IF NOT EXISTS turns_by_task ON turns (task);
    CREATE TABLE IF NOT EXISTS undos (
        id INTEGER PRIMARY KEY,
        task INTEGER NOT NULL REFERENCES tasks ON DELETE CASCADE,
        start TEXT NOT NULL,
        end TEXT NOT NULL,
        files TEXT NOT NULL,
        told INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS undos_by_task ON undos (task);
    CREATE TABLE IF NOT EXISTS updates (
        id INTEGER PRIMARY KEY,
        task INTEGER NOT NULL REFERENCES tasks ON DELETE CASCADE,
        start TEXT NOT NULL,
        end TEXT NOT NULL,
        target TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS updates_by_task ON updates (task);
    CREATE TABLE IF NOT EXISTS reviewed (
        task INTEGER NOT NULL REFERENCES tasks ON DELETE CASCADE,
        hunk TEXT NOT NULL,
        PRIMARY KEY (task, hunk)
    );
    CREATE TABLE IF NOT EXISTS comments (
        id INTEGER PRIMARY KEY,
        task INTEGER NOT NULL REFERENCES tasks ON DELETE CASCADE,
        file TEXT NOT NULL,
        line INTEGER NOT NULL,
        removed INTEGER NOT NULL,
        code TEXT NOT NULL,
        text TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS replies (
        id INTEGER PRIMARY KEY,
        comment INTEGER NOT NULL REFERENCES comments ON DELETE CASCADE,
        agent INTEGER NOT NULL,
        text TEXT NOT NULL,
        sent INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS replies_by_comment ON replies (comment);
    CREATE TABLE IF NOT EXISTS tests (
        task INTEGER PRIMARY KEY REFERENCES tasks ON DELETE CASCADE,
        test TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS checks (
        task INTEGER PRIMARY KEY REFERENCES tasks ON DELETE CASCADE,
        test TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS usage (
        task INTEGER PRIMARY KEY REFERENCES tasks ON DELETE CASCADE,
        usage TEXT NOT NULL
    );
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
        // Databases from before a task could pick its agent.
        let has_kind = db
            .prepare("SELECT 1 FROM pragma_table_info('tasks') WHERE name = 'kind'")?
            .exists([])?;
        if !has_kind {
            db.execute_batch("ALTER TABLE tasks ADD COLUMN kind TEXT")?;
        }
        // Comments used to be deleted when they were sent. `waiting` is set
        // from then until the agent is asked what it did about the comment.
        for column in ["sent", "resolved", "waiting"] {
            let has = db
                .prepare("SELECT 1 FROM pragma_table_info('comments') WHERE name = ?")?
                .exists([column])?;
            if !has {
                db.execute_batch(&format!(
                    "ALTER TABLE comments ADD COLUMN {column} INTEGER NOT NULL DEFAULT 0"
                ))?;
            }
        }
        // A repository that the user took out of the recent ones keeps its
        // row, which its tasks point at.
        let has_forgotten = db
            .prepare("SELECT 1 FROM pragma_table_info('repos') WHERE name = 'forgotten'")?
            .exists([])?;
        if !has_forgotten {
            db.execute_batch("ALTER TABLE repos ADD COLUMN forgotten INTEGER NOT NULL DEFAULT 0")?;
        }
        Ok(Self(db))
    }

    pub fn remember_repo(&self, path: &Path) -> Result<()> {
        self.0.execute(
            "INSERT INTO repos (path, opened_at) VALUES (?1, unixepoch('subsec') * 1000)
             ON CONFLICT DO UPDATE SET opened_at = excluded.opened_at, forgotten = 0",
            [path.to_string_lossy()],
        )?;
        Ok(())
    }

    pub fn last_repo(&self) -> Result<Option<PathBuf>> {
        let path = self
            .0
            .query_row(
                "SELECT path FROM repos WHERE NOT forgotten ORDER BY opened_at DESC LIMIT 1",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()?;
        Ok(path.map(PathBuf::from))
    }

    /// The repositories that were opened, the last one first, each with how
    /// many tasks it has and how many of them wait for the user.
    pub fn recent_repos(&self) -> Result<Vec<(PathBuf, u32, u32)>> {
        let mut query = self.0.prepare(
            "SELECT path,
                    (SELECT count(*) FROM tasks WHERE repo = path),
                    (SELECT count(*) FROM tasks WHERE repo = path AND status IN (?, ?, ?))
             FROM repos WHERE NOT forgotten ORDER BY opened_at DESC",
        )?;
        let waiting = (Status::Approval, Status::Stopped, Status::Review);
        let rows = query.query_map(waiting, |row| {
            Ok((
                PathBuf::from(row.get::<_, String>(0)?),
                row.get(1)?,
                row.get(2)?,
            ))
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Takes a repository out of the recent ones. Its tasks stay, and opening
    /// it again brings it back.
    pub fn forget_repo(&self, path: &Path) -> Result<()> {
        self.0.execute(
            "UPDATE repos SET forgotten = 1 WHERE path = ?",
            [path.to_string_lossy()],
        )?;
        Ok(())
    }

    /// The commands that the user set for the repository, if any.
    pub fn commands(&self, repo: &Path) -> Result<Commands> {
        let saved = self
            .0
            .query_row(
                "SELECT commands FROM commands WHERE repo = ?",
                [repo.to_string_lossy()],
                |row| row.get::<_, String>(0),
            )
            .optional()?;
        Ok(match saved {
            Some(json) => serde_json::from_str(&json)?,
            None => Commands::default(),
        })
    }

    pub fn set_commands(&self, repo: &Path, commands: &Commands) -> Result<()> {
        self.0.execute(
            "INSERT INTO commands VALUES (?1, ?2)
             ON CONFLICT DO UPDATE SET commands = excluded.commands",
            params![repo.to_string_lossy(), serde_json::to_string(commands)?],
        )?;
        Ok(())
    }

    /// `kind` is the agent that the user picked.
    pub fn add_task(
        &self,
        repo: &Path,
        title: &str,
        branch: &str,
        worktree: &Path,
        kind: Option<&str>,
    ) -> Result<i64> {
        self.0.execute(
            "INSERT INTO tasks (repo, title, branch, worktree, status, kind)
             VALUES (?, ?, ?, ?, ?, ?)",
            params![
                repo.to_string_lossy(),
                title,
                branch,
                worktree.to_string_lossy(),
                Status::Running,
                kind
            ],
        )?;
        Ok(self.0.last_insert_rowid())
    }

    /// The repository's tasks, newest first.
    pub fn tasks(&self, repo: &Path) -> Result<Vec<Task>> {
        let mut query = self
            .0
            .prepare_cached("SELECT * FROM tasks WHERE repo = ? ORDER BY id DESC")?;
        let tasks = query.query_map([repo.to_string_lossy()], task)?;
        Ok(tasks.collect::<rusqlite::Result<_>>()?)
    }

    pub fn task(&self, id: i64) -> Result<Task> {
        let mut query = self.0.prepare_cached("SELECT * FROM tasks WHERE id = ?")?;
        Ok(query.query_one([id], task)?)
    }

    /// Tasks that were in the middle of a turn when they were last saved.
    pub fn unfinished_tasks(&self) -> Result<Vec<i64>> {
        let mut query = self
            .0
            .prepare("SELECT id FROM tasks WHERE status IN (?, ?)")?;
        let ids = query.query_map([Status::Running, Status::Approval], |row| row.get(0))?;
        Ok(ids.collect::<rusqlite::Result<_>>()?)
    }

    /// Saves the parts of a task that change over time.
    pub fn update_task(&self, task: &Task) -> Result<()> {
        self.0.execute(
            "UPDATE tasks SET status = ?, activity = ?, agent = ?, session = ? WHERE id = ?",
            params![
                task.status,
                task.activity,
                task.agent,
                task.session,
                task.id
            ],
        )?;
        Ok(())
    }

    /// The last result of the task's tests, if they ever ran to the end.
    pub fn test(&self, task: i64) -> Result<Option<Test>> {
        let saved: Option<String> = self
            .0
            .query_row("SELECT test FROM tests WHERE task = ?", [task], |row| {
                row.get(0)
            })
            .optional()?;
        Ok(saved.map(|test| serde_json::from_str(&test)).transpose()?)
    }

    pub fn set_test(&self, task: i64, test: &Test) -> Result<()> {
        self.0.execute(
            "INSERT INTO tests VALUES (?1, ?2) ON CONFLICT DO UPDATE SET test = excluded.test",
            params![task, serde_json::to_string(test)?],
        )?;
        Ok(())
    }

    /// What the task's agent last said about its context and its cost, as the
    /// event that said it.
    pub fn usage(&self, task: i64) -> Result<Option<Value>> {
        let saved: Option<String> = self
            .0
            .query_row("SELECT usage FROM usage WHERE task = ?", [task], |row| {
                row.get(0)
            })
            .optional()?;
        Ok(saved
            .map(|usage| serde_json::from_str(&usage))
            .transpose()?)
    }

    pub fn set_usage(&self, task: i64, usage: &Event) -> Result<()> {
        self.0.execute(
            "INSERT INTO usage VALUES (?1, ?2) ON CONFLICT DO UPDATE SET usage = excluded.usage",
            params![task, serde_json::to_string(usage)?],
        )?;
        Ok(())
    }

    /// The last result of the task's check, if it ever ran to the end.
    pub fn check(&self, task: i64) -> Result<Option<Test>> {
        let saved: Option<String> = self
            .0
            .query_row("SELECT test FROM checks WHERE task = ?", [task], |row| {
                row.get(0)
            })
            .optional()?;
        Ok(saved.map(|test| serde_json::from_str(&test)).transpose()?)
    }

    pub fn set_check(&self, task: i64, check: &Test) -> Result<()> {
        self.0.execute(
            "INSERT INTO checks VALUES (?1, ?2) ON CONFLICT DO UPDATE SET test = excluded.test",
            params![task, serde_json::to_string(check)?],
        )?;
        Ok(())
    }

    /// Deletes a task and everything recorded about it.
    pub fn delete_task(&self, id: i64) -> Result<()> {
        self.0.execute("DELETE FROM tasks WHERE id = ?", [id])?;
        Ok(())
    }

    /// Returns the event as it was saved.
    pub fn add_event(&self, task: i64, event: &Event) -> Result<Value> {
        let event = serde_json::to_value(event)?;
        self.0
            .prepare_cached("INSERT INTO events (task, event) VALUES (?, ?)")?
            .execute(params![task, event.to_string()])?;
        Ok(event)
    }

    /// Links a snapshot to the tool call that led to it. `None` means that the
    /// change came from something else, such as an edit by the user.
    pub fn add_change(&self, task: i64, tool_call: Option<&str>, snapshot: &str) -> Result<()> {
        self.0.execute(
            "INSERT INTO changes (task, tool_call, snapshot) VALUES (?, ?, ?)",
            params![task, tool_call, snapshot],
        )?;
        Ok(())
    }

    /// The task's snapshots, in order.
    pub fn changes(&self, task: i64) -> Result<Vec<Change>> {
        let mut query = self
            .0
            .prepare_cached("SELECT tool_call, snapshot FROM changes WHERE task = ? ORDER BY id")?;
        let changes = query.query_map([task], |row| {
            Ok(Change {
                tool_call: row.get(0)?,
                snapshot: row.get(1)?,
            })
        })?;
        Ok(changes.collect::<rusqlite::Result<_>>()?)
    }

    /// Records that the agent was asked something, with the snapshot of the
    /// files at that moment. A turn that never ended, because Touge was closed
    /// or failed, ends where this one starts.
    pub fn start_turn(&self, task: i64, prompt: &str, snapshot: &str) -> Result<()> {
        self.end_turn(task, snapshot)?;
        self.0.execute(
            "INSERT INTO turns (task, prompt, start) VALUES (?, ?, ?)",
            params![task, prompt, snapshot],
        )?;
        Ok(())
    }

    /// Records the snapshot of the files when the task's turn ended, if it has
    /// one that has not ended.
    pub fn end_turn(&self, task: i64, snapshot: &str) -> Result<()> {
        self.0.execute(
            "UPDATE turns SET end = ? WHERE task = ? AND end IS NULL",
            params![snapshot, task],
        )?;
        Ok(())
    }

    /// The task's turns, in order.
    pub fn turns(&self, task: i64) -> Result<Vec<Turn>> {
        let mut query = self
            .0
            .prepare_cached("SELECT prompt, start, end FROM turns WHERE task = ? ORDER BY id")?;
        let turns = query.query_map([task], |row| {
            Ok(Turn {
                prompt: row.get(0)?,
                start: row.get(1)?,
                end: row.get(2)?,
                kind: StretchKind::Turn,
            })
        })?;
        Ok(turns.collect::<rusqlite::Result<_>>()?)
    }

    /// Records that the user took back some of the task's changes: the
    /// snapshots of the files before and after it, and the files, one on each line.
    pub fn add_undo(&self, task: i64, start: &str, end: &str, files: &str) -> Result<()> {
        self.0.execute(
            "INSERT INTO undos (task, start, end, files) VALUES (?, ?, ?, ?)",
            params![task, start, end, files],
        )?;
        Ok(())
    }

    /// The times that the user took back changes of the task, in order. Each
    /// has the files in place of a prompt.
    pub fn undos(&self, task: i64) -> Result<Vec<Turn>> {
        let mut query = self
            .0
            .prepare_cached("SELECT files, start, end FROM undos WHERE task = ? ORDER BY id")?;
        let undos = query.query_map([task], |row| {
            Ok(Turn {
                prompt: row.get(0)?,
                start: row.get(1)?,
                end: row.get(2)?,
                kind: StretchKind::Undo,
            })
        })?;
        Ok(undos.collect::<rusqlite::Result<_>>()?)
    }

    /// Records that `target` was brought into the task, with the snapshots of
    /// the files before and after it.
    pub fn add_update(&self, task: i64, start: &str, end: &str, target: &str) -> Result<()> {
        self.0.execute(
            "INSERT INTO updates (task, start, end, target) VALUES (?, ?, ?, ?)",
            params![task, start, end, target],
        )?;
        Ok(())
    }

    /// The times that a branch was brought into the task, in order. Each has
    /// the branch in place of a prompt.
    pub fn updates(&self, task: i64) -> Result<Vec<Turn>> {
        let mut query = self
            .0
            .prepare_cached("SELECT target, start, end FROM updates WHERE task = ? ORDER BY id")?;
        let updates = query.query_map([task], |row| {
            Ok(Turn {
                prompt: row.get(0)?,
                start: row.get(1)?,
                end: row.get(2)?,
                kind: StretchKind::Update,
            })
        })?;
        Ok(updates.collect::<rusqlite::Result<_>>()?)
    }

    /// Whether a pull request was ever opened for the task.
    pub fn has_pull_request(&self, task: i64) -> Result<bool> {
        let found = self.0.query_row(
            "SELECT EXISTS (SELECT 1 FROM events WHERE task = ? AND json_extract(event, '$.type') = 'pullRequest')",
            [task],
            |row| row.get(0),
        )?;
        Ok(found)
    }

    /// The files of what was taken back and the agent does not know of yet.
    pub fn untold_undos(&self, task: i64) -> Result<Vec<String>> {
        let mut query = self
            .0
            .prepare_cached("SELECT files FROM undos WHERE task = ? AND told = 0 ORDER BY id")?;
        let files = query.query_map([task], |row| row.get(0))?;
        Ok(files.collect::<rusqlite::Result<_>>()?)
    }

    /// Records that the agent was told of everything that was taken back.
    pub fn tell_undos(&self, task: i64) -> Result<()> {
        self.0
            .execute("UPDATE undos SET told = 1 WHERE task = ?", [task])?;
        Ok(())
    }

    /// The ids of the hunks that the user has reviewed.
    pub fn reviewed(&self, task: i64) -> Result<Vec<String>> {
        let mut query = self
            .0
            .prepare_cached("SELECT hunk FROM reviewed WHERE task = ?")?;
        let hunks = query.query_map([task], |row| row.get(0))?;
        Ok(hunks.collect::<rusqlite::Result<_>>()?)
    }

    pub fn set_reviewed(&self, task: i64, hunk: &str, reviewed: bool) -> Result<()> {
        self.0.execute(
            match reviewed {
                true => "INSERT OR IGNORE INTO reviewed VALUES (?, ?)",
                false => "DELETE FROM reviewed WHERE task = ? AND hunk = ?",
            },
            params![task, hunk],
        )?;
        Ok(())
    }

    /// The task's comments, oldest first, with what was said under each.
    pub fn comments(&self, task: i64) -> Result<Vec<Comment>> {
        self.comments_where(task, "")
    }

    /// The comments that the agent was sent and not yet asked about.
    pub fn waiting_comments(&self, task: i64) -> Result<Vec<Comment>> {
        self.comments_where(task, "AND waiting AND NOT resolved")
    }

    fn comments_where(&self, task: i64, condition: &str) -> Result<Vec<Comment>> {
        let mut query = self.0.prepare_cached(&format!(
            "SELECT * FROM comments WHERE task = ? {condition} ORDER BY id"
        ))?;
        let comments = query.query_map([task], |row| {
            Ok(Comment {
                id: row.get("id")?,
                file: row.get("file")?,
                line: row.get("line")?,
                removed: row.get("removed")?,
                code: row.get("code")?,
                text: row.get("text")?,
                sent: row.get("sent")?,
                resolved: row.get("resolved")?,
                replies: Vec::new(),
            })
        })?;
        let mut comments: Vec<Comment> = comments.collect::<rusqlite::Result<_>>()?;
        let mut query = self.0.prepare_cached(
            "SELECT id, agent, text, sent FROM replies WHERE comment = ? ORDER BY id",
        )?;
        for comment in &mut comments {
            let replies = query.query_map([comment.id], |row| {
                Ok(Reply {
                    id: row.get(0)?,
                    agent: row.get(1)?,
                    text: row.get(2)?,
                    sent: row.get(3)?,
                })
            })?;
            comment.replies = replies.collect::<rusqlite::Result<_>>()?;
        }
        Ok(comments)
    }

    /// Records that the agent was sent a comment and what the user said under it.
    pub fn send_comment(&self, id: i64) -> Result<()> {
        self.0.execute(
            "UPDATE comments SET sent = 1, waiting = 1 WHERE id = ?",
            [id],
        )?;
        self.0
            .execute("UPDATE replies SET sent = 1 WHERE comment = ?", [id])?;
        Ok(())
    }

    /// Records that the agent was asked what it did about a comment, whether
    /// it answered or not.
    pub fn ask_comment(&self, id: i64) -> Result<()> {
        self.0
            .execute("UPDATE comments SET waiting = 0 WHERE id = ?", [id])?;
        Ok(())
    }

    /// Adds what the agent or the user said under a comment, and returns its
    /// id. When the user goes on, the comment is not resolved anymore.
    pub fn add_reply(&self, comment: i64, agent: bool, text: &str) -> Result<i64> {
        self.0.execute(
            "INSERT INTO replies (comment, agent, text, sent) VALUES (?1, ?2, ?3, ?2)",
            params![comment, agent, text],
        )?;
        let id = self.0.last_insert_rowid();
        if !agent {
            self.resolve_comment(comment, false)?;
        }
        Ok(id)
    }

    pub fn resolve_comment(&self, id: i64, resolved: bool) -> Result<()> {
        self.0.execute(
            "UPDATE comments SET resolved = ? WHERE id = ?",
            params![resolved, id],
        )?;
        Ok(())
    }

    /// Returns the comment's id.
    pub fn add_comment(&self, task: i64, comment: &Comment) -> Result<i64> {
        self.0.execute(
            "INSERT INTO comments (task, file, line, removed, code, text)
             VALUES (?, ?, ?, ?, ?, ?)",
            params![
                task,
                comment.file,
                comment.line,
                comment.removed,
                comment.code,
                comment.text
            ],
        )?;
        Ok(self.0.last_insert_rowid())
    }

    pub fn delete_comment(&self, id: i64) -> Result<()> {
        self.0.execute("DELETE FROM comments WHERE id = ?", [id])?;
        Ok(())
    }

    /// Everything that happened in a task, in order.
    pub fn events(&self, task: i64) -> Result<Vec<Value>> {
        let mut query = self
            .0
            .prepare_cached("SELECT event FROM events WHERE task = ? ORDER BY id")?;
        let events = query.query_map([task], |row| row.get::<_, String>(0))?;
        events
            .map(|event| Ok(serde_json::from_str(&event?)?))
            .collect()
    }
}

fn task(row: &Row) -> rusqlite::Result<Task> {
    Ok(Task {
        id: row.get("id")?,
        repo: row.get("repo")?,
        title: row.get("title")?,
        branch: row.get("branch")?,
        worktree: row.get("worktree")?,
        status: row.get("status")?,
        activity: row.get("activity")?,
        agent: row.get("agent")?,
        session: row.get("session")?,
        kind: row.get("kind")?,
        requests: Vec::new(),
        questions: Vec::new(),
        tests_failed: false,
        gone: false,
    })
}

impl ToSql for Status {
    fn to_sql(&self) -> rusqlite::Result<ToSqlOutput<'_>> {
        Ok(match self {
            Self::Running => "running",
            Self::Approval => "approval",
            Self::Stopped => "stopped",
            Self::Review => "review",
            Self::Done => "done",
        }
        .into())
    }
}

impl FromSql for Status {
    fn column_result(value: ValueRef) -> FromSqlResult<Self> {
        match value.as_str()? {
            "running" => Ok(Self::Running),
            "approval" => Ok(Self::Approval),
            "stopped" => Ok(Self::Stopped),
            "review" => Ok(Self::Review),
            "done" => Ok(Self::Done),
            _ => Err(FromSqlError::InvalidType),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_last_test_of_a_task_until_the_task_is_deleted() {
        use crate::tester::{Status, Test};
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("test.db")).unwrap();
        store.remember_repo(Path::new("/a")).unwrap();
        let add = || store.add_task(Path::new("/a"), "t", "task/t", Path::new("/w"), None);
        let (task, other) = (add().unwrap(), add().unwrap());
        assert_eq!(store.test(task).unwrap(), None);

        let mut test = Test {
            command: "pnpm test".into(),
            status: Status::Failed,
            output: "1 failed\n".into(),
            snapshot: Some("abc".into()),
            ended_at: Some(7),
            problems: Vec::new(),
        };
        store.set_test(task, &test).unwrap();
        test.status = Status::Passed;
        store.set_test(task, &test).unwrap();
        assert_eq!(store.test(task).unwrap(), Some(test.clone()));
        assert_eq!(store.test(other).unwrap(), None);

        store.delete_task(task).unwrap();
        assert_eq!(store.test(task).unwrap(), None);
        assert!(store.set_test(task, &test).is_err());
    }

    #[test]
    fn keeps_the_last_usage_of_a_task_until_the_task_is_deleted() {
        use crate::agent::events::Cost;
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("test.db")).unwrap();
        store.remember_repo(Path::new("/a")).unwrap();
        let add = || store.add_task(Path::new("/a"), "t", "task/t", Path::new("/w"), None);
        let (task, other) = (add().unwrap(), add().unwrap());
        assert_eq!(store.usage(task).unwrap(), None);

        let usage = |used, cost| Event::Usage {
            used,
            size: 200_000,
            cost,
        };
        store.set_usage(task, &usage(10, None)).unwrap();
        let (amount, currency) = (0.5, "USD".into());
        let last = usage(53_000, Some(Cost { amount, currency }));
        store.set_usage(task, &last).unwrap();
        let expected = serde_json::json!({
            "type": "usage",
            "used": 53_000,
            "size": 200_000,
            "cost": { "amount": 0.5, "currency": "USD" },
        });
        assert_eq!(store.usage(task).unwrap(), Some(expected));
        assert_eq!(store.usage(other).unwrap(), None);
        // The conversation does not have it.
        assert!(store.events(task).unwrap().is_empty());

        store.delete_task(task).unwrap();
        assert_eq!(store.usage(task).unwrap(), None);
    }

    #[test]
    fn keeps_comments_after_they_are_sent_with_what_was_said_under_them() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("test.db")).unwrap();
        store.remember_repo(Path::new("/a")).unwrap();
        let task = store
            .add_task(Path::new("/a"), "t", "task/t", Path::new("/w"), None)
            .unwrap();
        let comment = Comment {
            id: 0,
            file: "a.rs".into(),
            line: 3,
            removed: false,
            code: "x".into(),
            text: "Rename it".into(),
            sent: false,
            resolved: false,
            replies: Vec::new(),
        };
        let first = store.add_comment(task, &comment).unwrap();
        let second = store.add_comment(task, &comment).unwrap();
        assert!(store.waiting_comments(task).unwrap().is_empty());

        store.send_comment(first).unwrap();
        let waiting = store.waiting_comments(task).unwrap();
        assert_eq!((waiting.len(), waiting[0].id), (1, first));
        store.ask_comment(first).unwrap();
        assert!(store.waiting_comments(task).unwrap().is_empty());
        store.add_reply(first, true, "Done.").unwrap();
        store.resolve_comment(first, true).unwrap();
        // Going on with a comment opens it again.
        store.add_reply(first, false, "Not quite").unwrap();

        let state = |comments: &[Comment]| -> Vec<_> {
            comments
                .iter()
                .map(|c| {
                    let replies: Vec<_> = c.replies.iter().map(|r| (r.agent, r.sent)).collect();
                    (c.id, c.sent, c.resolved, replies)
                })
                .collect()
        };
        assert_eq!(
            state(&store.comments(task).unwrap()),
            [
                (first, true, false, vec![(true, true), (false, false)]),
                (second, false, false, vec![]),
            ]
        );
        store.send_comment(first).unwrap();
        let waiting = store.waiting_comments(task).unwrap();
        assert_eq!(state(&waiting)[0].3, [(true, true), (false, true)]);
        store.resolve_comment(first, true).unwrap();
        assert!(store.waiting_comments(task).unwrap().is_empty());

        store.delete_comment(first).unwrap();
        assert_eq!(store.comments(task).unwrap().len(), 1);
        let left: i64 = store
            .0
            .query_row("SELECT count(*) FROM replies", [], |row| row.get(0))
            .unwrap();
        assert_eq!(left, 0);
    }

    #[test]
    fn keeps_where_each_turn_of_a_task_started_and_ended() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("test.db")).unwrap();
        store.remember_repo(Path::new("/a")).unwrap();
        let task = store
            .add_task(Path::new("/a"), "t", "task/t", Path::new("/w"), None)
            .unwrap();
        // Nothing to end yet.
        store.end_turn(task, "s0").unwrap();
        store.start_turn(task, "one", "s0").unwrap();
        store.end_turn(task, "s1").unwrap();
        // The end of a turn is not moved by what comes after it.
        store.end_turn(task, "s2").unwrap();
        store.start_turn(task, "two", "s2").unwrap();
        // Touge closed during the second turn.
        store.start_turn(task, "three", "s3").unwrap();

        let turn = |prompt: &str, start: &str, end: Option<&str>| Turn {
            prompt: prompt.into(),
            start: start.into(),
            end: end.map(Into::into),
            kind: StretchKind::Turn,
        };
        store.add_undo(task, "s1", "s2", "a.txt\nb.txt").unwrap();
        assert_eq!(store.untold_undos(task).unwrap(), ["a.txt\nb.txt"]);
        store.tell_undos(task).unwrap();
        assert!(store.untold_undos(task).unwrap().is_empty());
        let undos = store.undos(task).unwrap();
        assert_eq!((undos.len(), undos[0].kind), (1, StretchKind::Undo));
        store.add_update(task, "s2", "s3", "main").unwrap();
        let updates = store.updates(task).unwrap();
        assert_eq!(
            (updates[0].prompt.as_str(), updates[0].kind),
            ("main", StretchKind::Update)
        );
        assert!(!store.has_pull_request(task).unwrap());
        assert_eq!(
            store.turns(task).unwrap(),
            [
                turn("one", "s0", Some("s1")),
                turn("two", "s2", Some("s3")),
                turn("three", "s3", None),
            ]
        );
        store.delete_task(task).unwrap();
        assert!(store.turns(task).unwrap().is_empty());
        assert!(store.undos(task).unwrap().is_empty());
    }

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

    #[test]
    fn lists_recent_repos_until_they_are_forgotten() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("test.db")).unwrap();
        for path in ["/a", "/b"] {
            store.remember_repo(Path::new(path)).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
        let id = store.add_task(Path::new("/a"), "one", "task/one", Path::new("/w1"), None);
        let mut waits = store.task(id.unwrap()).unwrap();
        waits.status = Status::Review;
        store.update_task(&waits).unwrap();
        store
            .add_task(Path::new("/a"), "two", "task/two", Path::new("/w2"), None)
            .unwrap();
        let recent = || store.recent_repos().unwrap();
        assert_eq!(recent(), [("/b".into(), 0, 0), ("/a".into(), 2, 1)]);

        // The tasks of a forgotten repository stay, and so does it when opened again.
        store.forget_repo(Path::new("/b")).unwrap();
        store.forget_repo(Path::new("/a")).unwrap();
        assert_eq!((recent(), store.last_repo().unwrap()), (vec![], None));
        store.remember_repo(Path::new("/a")).unwrap();
        assert_eq!(recent(), [("/a".into(), 2, 1)]);
    }

    #[test]
    fn keeps_tasks_from_before_agents_could_be_picked() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("test.db");
        let old = Connection::open(&file).unwrap();
        old.execute_batch(
            "CREATE TABLE repos (path TEXT PRIMARY KEY, opened_at INTEGER NOT NULL);
             CREATE TABLE tasks (
                 id INTEGER PRIMARY KEY AUTOINCREMENT, repo TEXT NOT NULL REFERENCES repos,
                 title TEXT NOT NULL, branch TEXT NOT NULL, worktree TEXT NOT NULL,
                 status TEXT NOT NULL, activity TEXT, agent TEXT, session TEXT
             );
             INSERT INTO repos VALUES ('/a', 1);
             INSERT INTO tasks (repo, title, branch, worktree, status)
             VALUES ('/a', 'old', 'task/old', '/w/old', 'review');",
        )
        .unwrap();
        drop(old);

        for _ in 0..2 {
            let store = Store::open(&file).unwrap();
            assert_eq!(store.task(1).unwrap().kind, None);
        }
        let store = Store::open(&file).unwrap();
        let (repo, worktree) = (Path::new("/a"), Path::new("/w/new"));
        let id = store
            .add_task(repo, "new", "task/new", worktree, Some("codex"))
            .unwrap();
        assert_eq!(store.task(id).unwrap().kind.as_deref(), Some("codex"));
    }
}
