//! Delivers an approved task: commits what is left and merges its branch.

use std::io::ErrorKind;
use std::path::Path;
use std::process::Command;

use serde::Deserialize;

use crate::error::{Error, Result};
use crate::program;
use crate::repo::{git, try_git};
use crate::shell_path;

/// What the user saw and agreed to.
#[derive(Debug, Deserialize)]
pub struct Approval {
    /// The last snapshot in the review.
    pub snapshot: String,
    /// The branch that receives the task.
    pub target: String,
    pub message: String,
}

/// The files that cannot be merged into the repository's current branch without
/// help. `base` is where `commit` left that branch. Changes nothing.
pub fn conflicts(repo: &Path, base: &str, commit: &str) -> Result<Vec<String>> {
    let base = format!("--merge-base={base}");
    let output = try_git(
        repo,
        &[
            "merge-tree",
            "--write-tree",
            "--name-only",
            "--no-messages",
            "-z",
            &base,
            "HEAD",
            commit,
        ],
    )?;
    match output.status.code() {
        Some(0) => Ok(Vec::new()),
        Some(1) => {
            let files = String::from_utf8_lossy(&output.stdout);
            // The first field is the merged tree.
            let files = files.split_terminator('\0').skip(1);
            Ok(files.map(Into::into).collect())
        }
        _ => Err(Error::Git(
            String::from_utf8_lossy(&output.stderr).trim().to_owned(),
        )),
    }
}

/// The commit that the worktree is merging, if a merge is in progress there.
pub fn merging(worktree: &Path) -> Option<String> {
    git(worktree, &["rev-parse", "-q", "--verify", "MERGE_HEAD"]).ok()
}

/// Starts to merge `target` into the worktree's branch and leaves the conflicts
/// in the files, for the agent to resolve. [`commit`] ends the merge.
pub fn bring(worktree: &Path, target: &str, message: &str) -> Result<()> {
    if merging(worktree).is_some() {
        return Ok(());
    }
    // Git refuses to merge over uncommitted changes.
    commit(worktree, message)?;
    let target = format!("refs/heads/{target}");
    let output = try_git(worktree, &["merge", "--no-commit", "--no-ff", &target])?;
    match output.status.code() {
        // 1 means that there are conflicts.
        Some(0 | 1) => Ok(()),
        _ => Err(Error::Git(
            String::from_utf8_lossy(&output.stderr).trim().to_owned(),
        )),
    }
}

/// Brings `target` into the worktree's branch with a merge commit, after
/// committing what the worktree has. Returns whether `target` had anything
/// new. The caller makes sure that there are no conflicts; if the merge fails
/// all the same, the files are left as they were.
pub fn update(worktree: &Path, target: &str, message: &str) -> Result<bool> {
    commit(worktree, message)?;
    let target_ref = format!("refs/heads/{target}");
    let has_it = try_git(
        worktree,
        &["merge-base", "--is-ancestor", &target_ref, "HEAD"],
    )?;
    if has_it.status.success() {
        return Ok(false);
    }
    let message = format!("Merge branch '{target}'");
    let merged = git(worktree, &["merge", "--no-ff", "-m", &message, &target_ref]);
    if merged.is_err() {
        let _ = git(worktree, &["merge", "--abort"]);
    }
    merged.map(|_| true)
}

/// Commits everything in the worktree. Returns whether there was anything.
pub fn commit(worktree: &Path, message: &str) -> Result<bool> {
    git(worktree, &["add", "--all"])?;
    // A merge may need a commit even if no file differs.
    if merging(worktree).is_none() && git(worktree, &["status", "--porcelain"])?.is_empty() {
        return Ok(false);
    }
    git(worktree, &["commit", "-m", message])?;
    Ok(true)
}

/// Merges `branch` into the repository's current branch, or changes nothing.
pub fn merge(repo: &Path, branch: &str, message: &str) -> Result<()> {
    let branch_ref = format!("refs/heads/{branch}");
    let base = git(repo, &["merge-base", "HEAD", &branch_ref])?;
    let files = conflicts(repo, &base, &branch_ref)?;
    if !files.is_empty() {
        return Err(Error::Conflicts(files.join("\n")));
    }
    // Aborting would also throw away a merge that the user had started.
    let merging = merging(repo).is_some();
    let merged = git(repo, &["merge", "--no-ff", "-m", message, &branch_ref]);
    if merged.is_err() && !merging {
        // Only needed if a hook rejected the merge.
        let _ = git(repo, &["merge", "--abort"]);
    }
    merged.map(drop)
}

/// Runs the GitHub CLI, which knows the user's login.
fn gh(repo: &Path, args: &[&str]) -> Result<String> {
    let mut command = Command::new("gh");
    program::hide(&mut command);
    let output = command
        .args(args)
        .current_dir(repo)
        // Never wait for an answer that nobody can give.
        .env("GH_PROMPT_DISABLED", "1")
        .envs(shell_path::loaded().map(|path| ("PATH", path)))
        .output()
        .map_err(|e| match e.kind() {
            ErrorKind::NotFound => Error::GhMissing,
            _ => Error::GitHub(e.to_string()),
        })?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(Error::GitHub(stderr.trim().to_owned()))
    }
}

/// Fails if a pull request cannot be opened from here, before anything is sent.
pub fn check_github(repo: &Path) -> Result<()> {
    gh(repo, &["auth", "status"])?;
    remote(repo).map(drop)
}

/// The remote that receives the task's branch: `origin`, or else the first one.
fn remote(repo: &Path) -> Result<String> {
    let remotes = git(repo, &["remote"])?;
    let mut remotes = remotes.lines();
    let first = remotes.next().ok_or(Error::NoRemote)?;
    let origin = remotes.find(|name| *name == "origin");
    Ok(origin.unwrap_or(first).to_owned())
}

/// Sends the branch to the remote. Never overwrites what is there.
pub fn push(repo: &Path, branch: &str) -> Result<()> {
    let refs = format!("refs/heads/{branch}:refs/heads/{branch}");
    git(repo, &["push", &remote(repo)?, &refs]).map(drop)
}

/// Opens a pull request from `branch` into `target`, unless one is open. Returns
/// its address. The branch must be on the remote.
pub fn pull_request(repo: &Path, branch: &str, target: &str, message: &str) -> Result<String> {
    let open = gh(
        repo,
        &[
            "pr", "list", "--head", branch, "--state", "open", "--json", "url", "--jq", ".[].url",
        ],
    )?;
    if let Some(url) = open.lines().next() {
        return Ok(url.to_owned());
    }
    let (title, body) = message.split_once('\n').unwrap_or((message, ""));
    let created = gh(
        repo,
        &[
            "pr",
            "create",
            "--head",
            branch,
            "--base",
            target,
            "--title",
            title.trim(),
            "--body",
            body.trim(),
        ],
    )?;
    // The address comes last, after any notes.
    Ok(created.lines().last().unwrap_or_default().to_owned())
}

/// Shows the branch's pull request in the user's browser.
pub fn show_pull_request(repo: &Path, branch: &str) -> Result<()> {
    gh(repo, &["pr", "view", branch, "--web"]).map(drop)
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::worktree;

    /// A repository, and a worktree where a task changed `a.txt`.
    fn task() -> (tempfile::TempDir, tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let repo = worktree::tests::repo(dir.path());
        for (name, value) in [("user.name", "t"), ("user.email", "t@t")] {
            git(dir.path(), &["config", name, value]).unwrap();
        }
        let (path, _) = worktree::create(&repo, root.path(), "x").unwrap();
        fs::write(path.join("a.txt"), "task\n").unwrap();
        (dir, root, path)
    }

    fn read(dir: &Path) -> String {
        fs::read_to_string(dir.join("a.txt")).unwrap()
    }

    #[test]
    fn merges_a_task_and_keeps_unrelated_edits() {
        let (dir, _root, path) = task();
        fs::write(dir.path().join("mine.txt"), "mine").unwrap();

        assert!(commit(&path, "Change a").unwrap());
        assert!(!commit(&path, "Again").unwrap());
        merge(dir.path(), "task/x", "Merge x").unwrap();

        assert_eq!(read(dir.path()), "task\n");
        let log = git(dir.path(), &["log", "--topo-order", "--format=%s"]).unwrap();
        assert_eq!(log, "Merge x\nChange a\na");
        let status = git(dir.path(), &["status", "--porcelain"]).unwrap();
        assert_eq!(status, "?? mine.txt");
    }

    #[test]
    fn brings_the_repository_into_a_task() {
        let (dir, _root, path) = task();
        fs::write(dir.path().join("b.txt"), "b\n").unwrap();
        commit(dir.path(), "Add b").unwrap();

        assert!(update(&path, "main", "Change a").unwrap());
        assert!(!update(&path, "main", "Change a").unwrap());

        assert_eq!(read(&path), "task\n");
        assert_eq!(fs::read_to_string(path.join("b.txt")).unwrap(), "b\n");
        let log = git(&path, &["log", "--format=%s", "-1"]).unwrap();
        assert_eq!(log, "Merge branch 'main'");
        assert_eq!(git(&path, &["status", "--porcelain"]).unwrap(), "");
        // Only the task's own change is left to merge.
        let base = git(dir.path(), &["merge-base", "HEAD", "task/x"]).unwrap();
        assert_eq!(base, git(dir.path(), &["rev-parse", "HEAD"]).unwrap());
    }

    #[test]
    fn pushes_the_branch_to_origin() {
        let (dir, _root, path) = task();
        assert_eq!(push(dir.path(), "task/x").unwrap_err(), Error::NoRemote);
        let remotes = tempfile::tempdir().unwrap();
        for name in ["backup", "origin"] {
            let bare = remotes.path().join(name);
            git(dir.path(), &["init", "--bare", &bare.to_string_lossy()]).unwrap();
            git(
                dir.path(),
                &["remote", "add", name, &bare.to_string_lossy()],
            )
            .unwrap();
        }

        commit(&path, "Change a").unwrap();
        push(dir.path(), "task/x").unwrap();

        let sent = git(
            &remotes.path().join("origin"),
            &["log", "--format=%s", "-1", "task/x"],
        );
        assert_eq!(sent.unwrap(), "Change a");
        assert!(git(&remotes.path().join("backup"), &["rev-parse", "task/x"]).is_err());
    }

    #[test]
    fn changes_nothing_when_the_merge_is_not_possible() {
        let (dir, _root, path) = task();
        commit(&path, "Change a").unwrap();
        let head = || git(dir.path(), &["rev-parse", "HEAD"]).unwrap();

        // The user is editing the same file.
        fs::write(dir.path().join("a.txt"), "mine\n").unwrap();
        let before = head();
        let error = merge(dir.path(), "task/x", "m").unwrap_err();
        assert!(matches!(error, Error::Git(_)));
        assert_eq!((head(), read(dir.path())), (before, "mine\n".into()));

        // Now the same edit is committed.
        commit(dir.path(), "Mine").unwrap();
        let before = head();
        let error = merge(dir.path(), "task/x", "m").unwrap_err();
        assert_eq!(error, Error::Conflicts("a.txt".into()));
        assert_eq!((head(), read(dir.path())), (before, "mine\n".into()));

        // The conflict is resolved inside the task.
        bring(&path, "main", "Change a").unwrap();
        assert!(read(&path).contains("<<<<<<<"));
        fs::write(path.join("a.txt"), "both\n").unwrap();
        assert!(commit(&path, "Merge main").unwrap());
        merge(dir.path(), "task/x", "m").unwrap();
        assert_eq!(read(dir.path()), "both\n");
        git(dir.path(), &["reset", "--hard", "HEAD~"]).unwrap();

        // A hook rejects the merge.
        let hook = dir.path().join(".git/hooks/commit-msg");
        fs::create_dir_all(hook.parent().unwrap()).unwrap();
        fs::write(&hook, "#!/bin/sh\nexit 1\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
            assert!(merge(dir.path(), "task/x", "m").is_err());
            assert_eq!(read(dir.path()), "mine\n");
            assert_eq!(git(dir.path(), &["status", "--porcelain"]).unwrap(), "");
        }
    }
}
