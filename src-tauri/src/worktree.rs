use std::path::{Path, PathBuf};

use crate::error::Result;
use crate::repo::{Repo, git};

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
    Ok((path, branch))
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
}
