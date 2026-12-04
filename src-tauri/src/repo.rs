use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use serde::Serialize;

use crate::error::{Error, Result};
use crate::program;
use crate::shell_path;

#[derive(Debug, Clone, Serialize)]
pub struct Repo {
    pub path: PathBuf,
    pub name: String,
    /// `None` when HEAD is detached.
    pub branch: Option<String>,
}

impl Repo {
    /// Opens the repository that contains `folder`, at its root.
    pub fn open(folder: &Path) -> Result<Self> {
        let path = PathBuf::from(git(folder, &["rev-parse", "--show-toplevel"])?);
        let branch = git(&path, &["branch", "--show-current"])?;
        let name = path
            .file_name()
            .unwrap_or(path.as_os_str())
            .to_string_lossy()
            .into_owned();
        Ok(Self {
            path,
            name,
            branch: (!branch.is_empty()).then_some(branch),
        })
    }
}

pub fn git(dir: &Path, args: &[&str]) -> Result<String> {
    git_with(dir, args, &[])
}

/// Runs git and leaves it to the caller to check whether it succeeded.
pub fn try_git(dir: &Path, args: &[&str]) -> Result<Output> {
    run(dir, args, &[])
}

fn run(dir: &Path, args: &[&str], env: &[(&str, &str)]) -> Result<Output> {
    let mut command = Command::new("git");
    program::hide(&mut command);
    command
        .args(args)
        .current_dir(dir)
        // Keeps the message checked below in English.
        .env("LC_ALL", "C")
        // Hooks and filters such as git-lfs need it.
        .envs(shell_path::loaded().map(|path| ("PATH", path)))
        .envs(env.iter().copied())
        .output()
        .map_err(|e| match e.kind() {
            // A folder that is gone gives the same error as a missing program.
            ErrorKind::NotFound if dir.is_dir() => Error::GitMissing,
            _ => Error::Git(e.to_string()),
        })
}

/// Runs git with extra environment variables.
pub fn git_with(dir: &Path, args: &[&str], env: &[(&str, &str)]) -> Result<String> {
    let output = run(dir, args, env)?;
    if output.status.success() {
        let stdout = String::from_utf8_lossy(&output.stdout);
        return Ok(stdout.trim_end_matches(['\r', '\n']).to_owned());
    }
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_owned();
    if stderr.contains("not a git repository") {
        Err(Error::NotARepository)
    } else {
        Err(Error::Git(stderr))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_a_plain_folder() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(Repo::open(dir.path()).unwrap_err(), Error::NotARepository);
    }

    #[test]
    fn opens_the_root_from_a_subfolder() {
        let dir = tempfile::tempdir().unwrap();
        git(dir.path(), &["init", "-b", "trunk"]).unwrap();
        let sub = dir.path().join("a/b");
        std::fs::create_dir_all(&sub).unwrap();

        let repo = Repo::open(&sub).unwrap();

        // Git answers `C:/...` on Windows, where canonicalize gives `\\?\C:\...`.
        assert_eq!(
            repo.path.canonicalize().unwrap(),
            dir.path().canonicalize().unwrap()
        );
        assert_eq!(repo.branch.as_deref(), Some("trunk"));
    }
}
