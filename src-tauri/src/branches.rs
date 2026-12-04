//! How each task's branch stands next to the repository's current branch, which
//! is where an approved task goes. See ADR 0021.

use std::path::Path;

use serde::Serialize;

use crate::error::Result;
use crate::repo::{git, try_git};
use crate::review;
use crate::ship;
use crate::worktree;

/// A task's branch and worktree, compared with the repository's current branch.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Branch {
    pub task: i64,
    /// The task's folder. Absent once it was deleted, and then the rest says nothing.
    pub folder: Option<String>,
    /// Commits of the task that the current branch does not have.
    pub ahead: u32,
    /// Commits of the current branch that the task does not have.
    pub behind: u32,
    /// Whether the folder has changes that are in no commit. A task's work is
    /// committed only when it is delivered.
    pub uncommitted: bool,
    /// The files that cannot be merged without help.
    pub conflicts: Vec<String>,
    /// Whether the task's branch has a pull request.
    pub pull_request: bool,
    /// How much room the folder takes, in bytes. Only for a delivered task.
    pub size: Option<u64>,
}

/// Compares a task's branch with the repository's current branch. Changes
/// nothing, and takes no snapshot: the conflicts are of the last one.
pub fn state(repo: &Path, worktree: &Path, branch: &str) -> Result<Branch> {
    let name = format!("refs/heads/{branch}");
    if !worktree.exists() || git(repo, &["show-ref", "--verify", &name]).is_err() {
        return Ok(Branch::default());
    }
    let range = format!("HEAD...{name}");
    let counts = git(repo, &["rev-list", "--left-right", "--count", &range])?;
    let mut counts = counts
        .split_whitespace()
        .map(|n| n.parse().unwrap_or_default());
    let behind = counts.next().unwrap_or_default();
    let ahead = counts.next().unwrap_or_default();
    // A merge that the task has started already has the other side's changes.
    let base = match ship::merging(worktree) {
        Some(other) => review::base_of(repo, &other)?,
        None => review::base(repo, branch)?,
    };
    let snapshot = worktree::last_snapshot(worktree, branch)?;
    Ok(Branch {
        folder: Some(worktree.to_string_lossy().into_owned()),
        ahead,
        behind,
        uncommitted: !git(worktree, &["status", "--porcelain"])?.is_empty(),
        conflicts: ship::conflicts(repo, &base, &snapshot)?,
        ..Default::default()
    })
}

/// Whether everything of the task's branch is in the repository's current branch.
pub fn merged(repo: &Path, branch: &str) -> bool {
    let name = format!("refs/heads/{branch}");
    try_git(repo, &["merge-base", "--is-ancestor", &name, "HEAD"])
        .is_ok_and(|output| output.status.success())
}

/// How many bytes the files under `dir` have. Does not follow links, and
/// leaves out what it cannot read.
pub fn size(dir: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    let sizes = entries.flatten().map(|entry| match entry.metadata() {
        Ok(data) if data.is_dir() => size(&entry.path()),
        Ok(data) => data.len(),
        Err(_) => 0,
    });
    sizes.sum()
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn tells_how_far_a_task_is_from_the_current_branch() {
        let dir = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let repo = worktree::tests::repo(dir.path());
        for (name, value) in [("user.name", "t"), ("user.email", "t@t")] {
            git(dir.path(), &["config", name, value]).unwrap();
        }
        let (path, branch) = worktree::create(&repo, root.path(), "x").unwrap();
        let state = || state(dir.path(), &path, &branch).unwrap();

        let new = state();
        assert_eq!((new.ahead, new.behind, new.uncommitted), (0, 0, false));
        assert_eq!(new.folder.as_deref(), Some(&*path.to_string_lossy()));

        // The task changes a file, and so does the repository, in two commits.
        fs::write(path.join("a.txt"), "task\n").unwrap();
        worktree::snapshot(&path, &branch).unwrap();
        fs::write(dir.path().join("b.txt"), "b\n").unwrap();
        ship::commit(dir.path(), "b").unwrap();
        fs::write(dir.path().join("a.txt"), "mine\n").unwrap();
        ship::commit(dir.path(), "mine").unwrap();
        let apart = state();
        assert_eq!((apart.ahead, apart.behind), (0, 2));
        assert!(apart.uncommitted);
        assert_eq!(apart.conflicts, ["a.txt"]);
        assert!(merged(dir.path(), &branch));

        ship::commit(&path, "task").unwrap();
        let committed = state();
        assert_eq!((committed.ahead, committed.uncommitted), (1, false));
        assert!(!merged(dir.path(), &branch));
        assert_eq!(
            size(&path),
            "task\n".len() as u64 + fs::metadata(path.join(".git")).unwrap().len()
        );

        worktree::remove(dir.path(), &path, &branch).unwrap();
        assert_eq!(state(), Branch::default());
    }
}
