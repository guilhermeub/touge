use std::path::{Path, PathBuf};

use crate::error::{Error, Result};
use crate::repo::{Repo, git, git_with};

const MAX_NAME: usize = 40;

/// Creates a worktree under `root` with a new branch that starts at the
/// repository's current commit. Both are named after `title`.
pub fn create(repo: &Repo, root: &Path, title: &str) -> Result<(PathBuf, String)> {
    let name = slug(title);
    let (path, branch) = (1..)
        .map(|n| match n {
            1 => name.clone(),
            _ => format!("{name}-{n}"),
        })
        .map(|name| (root.join(&repo.name).join(&name), format!("task/{name}")))
        .find(|(path, branch)| {
            let branch = format!("refs/heads/{branch}");
            !path.exists() && git(&repo.path, &["show-ref", "--verify", &branch]).is_err()
        })
        .expect("the range is endless");
    let folder = path.to_string_lossy();
    git(
        &repo.path,
        &["worktree", "add", "-b", &branch, &folder, "HEAD"],
    )?;
    git(&path, &["update-ref", &snapshots(&branch), "HEAD"])?;
    Ok((path, branch))
}

/// Deletes a task's worktree, branch and snapshots. Skips what is already gone.
pub fn remove(repo: &Path, worktree: &Path, branch: &str) -> Result<()> {
    if worktree.exists() {
        let folder = worktree.to_string_lossy();
        git(repo, &["worktree", "remove", "--force", &folder])?;
    } else {
        git(repo, &["worktree", "prune"])?;
    }
    for name in [format!("refs/heads/{branch}"), snapshots(branch)] {
        git(repo, &["update-ref", "-d", &name])?;
    }
    Ok(())
}

/// Where a task's snapshots are kept, so that git does not discard them.
fn snapshots(branch: &str) -> String {
    format!("refs/touge/{branch}")
}

/// Records the current files as a commit outside the branch, and returns it if
/// anything changed since the last one. Leaves the branch and index untouched.
pub fn snapshot(worktree: &Path, branch: &str) -> Result<Option<String>> {
    let io = |e: std::io::Error| Error::Git(e.to_string());
    let temp = tempfile::tempdir().map_err(io)?;
    let index = temp.path().join("index");
    let original = git(worktree, &["rev-parse", "--absolute-git-dir"])?;
    // Starting from the real index spares git from reading unchanged files.
    std::fs::copy(Path::new(&original).join("index"), &index).map_err(io)?;
    let index = index.to_string_lossy();
    let env = [
        ("GIT_INDEX_FILE", index.as_ref()),
        ("GIT_AUTHOR_NAME", "Touge"),
        ("GIT_AUTHOR_EMAIL", "touge@localhost"),
        ("GIT_COMMITTER_NAME", "Touge"),
        ("GIT_COMMITTER_EMAIL", "touge@localhost"),
    ];
    let git = |args: &[&str]| git_with(worktree, args, &env);

    git(&["add", "--all"])?;
    let tree = git(&["write-tree"])?;
    let name = snapshots(branch);
    if tree == git(&["rev-parse", &format!("{name}^{{tree}}")])? {
        return Ok(None);
    }
    let commit = git(&["commit-tree", &tree, "-p", &name, "-m", "Touge snapshot"])?;
    git(&["update-ref", &name, &commit])?;
    Ok(Some(commit))
}

/// The last snapshot of a task's files. Before the first one, it is the commit
/// that the task started from.
pub fn last_snapshot(worktree: &Path, branch: &str) -> Result<String> {
    git(worktree, &["rev-parse", &snapshots(branch)])
}

/// Turns a title into a short ASCII name that is safe in paths and branches.
fn slug(title: &str) -> String {
    let plain: String = title.to_lowercase().chars().map(plain).collect();
    let mut slug = String::new();
    for word in plain.split('-').filter(|word| !word.is_empty()) {
        if !slug.is_empty() {
            if slug.len() + word.len() >= MAX_NAME {
                break;
            }
            slug.push('-');
        }
        slug.extend(word.chars().take(MAX_NAME));
    }
    if slug.is_empty() {
        slug.push_str("untitled");
    }
    slug
}

fn plain(c: char) -> char {
    match c {
        'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
        'é' | 'è' | 'ê' | 'ë' => 'e',
        'í' | 'ì' | 'î' | 'ï' => 'i',
        'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
        'ú' | 'ù' | 'û' | 'ü' => 'u',
        'ç' => 'c',
        'ñ' => 'n',
        c if c.is_ascii_alphanumeric() => c,
        _ => '-',
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// A repository with one commit.
    pub fn repo(dir: &Path) -> Repo {
        git(dir, &["init", "-b", "main"]).unwrap();
        // Git for Windows turns line endings into CRLF on checkout by default.
        git(dir, &["config", "core.autocrlf", "false"]).unwrap();
        std::fs::write(dir.join("a.txt"), "a\n").unwrap();
        git(dir, &["add", "."]).unwrap();
        let identity = ["-c", "user.name=t", "-c", "user.email=t@t"];
        git(dir, &[&identity[..], &["commit", "-m", "a"]].concat()).unwrap();
        Repo::open(dir).unwrap()
    }

    #[test]
    fn names_branches_after_the_title() {
        assert_eq!(slug("Corrigir a paginação!"), "corrigir-a-paginacao");
        assert_eq!(slug("../.. -x"), "x");
        assert_eq!(slug("修复"), "untitled");
        assert!(slug(&"long words ".repeat(20)).len() <= MAX_NAME);
        assert_eq!(slug(&"x".repeat(99)).len(), MAX_NAME);
    }

    #[test]
    fn gives_each_task_its_own_worktree() {
        let dir = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let repo = repo(dir.path());

        let (first, branch) = create(&repo, root.path(), "Fix it").unwrap();
        let (second, other) = create(&repo, root.path(), "Fix it").unwrap();

        assert_eq!(
            (branch.as_str(), other.as_str()),
            ("task/fix-it", "task/fix-it-2")
        );
        std::fs::write(first.join("a.txt"), "b\n").unwrap();
        assert_eq!(
            std::fs::read_to_string(second.join("a.txt")).unwrap(),
            "a\n"
        );
        assert_eq!(
            std::fs::read_to_string(dir.path().join("a.txt")).unwrap(),
            "a\n"
        );
    }

    #[test]
    fn snapshots_changes_without_touching_the_index() {
        let dir = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let (path, branch) = create(&repo(dir.path()), root.path(), "x").unwrap();
        assert_eq!(snapshot(&path, &branch).unwrap(), None);

        std::fs::write(path.join("a.txt"), "b\n").unwrap();
        std::fs::write(path.join("new.txt"), "").unwrap();
        let commit = snapshot(&path, &branch).unwrap().unwrap();

        let diff = git(
            &path,
            &["diff", "--name-only", &format!("{commit}~"), &commit],
        );
        assert_eq!(diff.unwrap(), "a.txt\nnew.txt");
        let status = git(&path, &["status", "--porcelain"]).unwrap();
        assert_eq!(status, " M a.txt\n?? new.txt");
        assert_eq!(snapshot(&path, &branch).unwrap(), None);
    }

    #[test]
    fn removes_everything_even_if_the_folder_is_gone() {
        let dir = tempfile::tempdir().unwrap();
        let root = tempfile::tempdir().unwrap();
        let repo = repo(dir.path());
        for folder_is_gone in [false, true] {
            let (path, branch) = create(&repo, root.path(), "x").unwrap();
            std::fs::write(path.join("new.txt"), "").unwrap();
            if folder_is_gone {
                std::fs::remove_dir_all(&path).unwrap();
            }

            remove(&repo.path, &path, &branch).unwrap();

            assert!(!path.exists());
            let refs = git(&repo.path, &["for-each-ref", "--format=%(refname)"]);
            assert_eq!(refs.unwrap(), "refs/heads/main");
        }
    }
}
