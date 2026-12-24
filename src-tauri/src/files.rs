//! The files of a task's worktree, for the editor. Nothing outside the
//! worktree is read or written. See ADR 0010.

use std::ffi::OsStr;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Component, Path, PathBuf};

use serde::Serialize;

use crate::error::{Error, Result};
use crate::repo::git;

/// Larger files are not opened: the editor holds a file's whole text.
const MAX_SIZE: u64 = 2 * 1024 * 1024;

#[derive(Debug, Serialize)]
pub struct File {
    pub text: String,
    /// Changes when the file's content does. Saving gives it back, so that a
    /// change made in the meantime is not overwritten.
    pub version: String,
}

fn version(content: &[u8]) -> String {
    let mut hasher = DefaultHasher::new();
    content.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

fn failed(path: &str, error: impl std::fmt::Display) -> Error {
    Error::File(format!("{path}: {error}"))
}

/// The files that git tracks or would track, relative to the worktree.
pub fn list(worktree: &Path) -> Result<Vec<String>> {
    let args = [
        "ls-files",
        "--cached",
        "--others",
        "--exclude-standard",
        "-z",
    ];
    let mut files: Vec<String> = git(worktree, &args)?
        .split('\0')
        .filter(|path| !path.is_empty() && worktree.join(path).is_file())
        .map(str::to_owned)
        .collect();
    files.sort();
    files.dedup();
    Ok(files)
}

/// Whether `path` is a file of the worktree.
pub fn is_file(worktree: &Path, path: &str) -> bool {
    resolve(worktree, path).is_ok_and(|full| full.is_file())
}

/// Whether a part of a path is git's own folder, the worktree's or that of a
/// repository inside it. In any case, because the disks of macOS and Windows
/// find `.git` under `.GIT` too.
fn is_git(part: &OsStr) -> bool {
    part.eq_ignore_ascii_case(".git")
}

/// Where `path` is on disk. Refuses a path that leaves the worktree, by its
/// own parts or through a link, and git's own folder.
fn resolve(worktree: &Path, path: &str) -> Result<PathBuf> {
    let outside = || failed(path, "not a file of this task");
    let relative = Path::new(path);
    let plain = relative
        .components()
        .all(|part| matches!(part, Component::Normal(_)));
    if !plain || relative.iter().any(is_git) || path.is_empty() {
        return Err(outside());
    }
    let root = worktree.canonicalize().map_err(|e| failed(path, e))?;
    let full = root.join(relative);
    // The file and its folders may not exist yet. What does exist says where
    // the rest would be. `symlink_metadata`, so that a broken link counts.
    let mut target = full.as_path();
    while target.symlink_metadata().is_err() {
        target = target.parent().ok_or_else(outside)?;
    }
    let real = target.canonicalize().map_err(|e| failed(path, e))?;
    if !real.starts_with(&root) {
        return Err(outside());
    }
    Ok(full)
}

pub fn read(worktree: &Path, path: &str) -> Result<File> {
    let full = resolve(worktree, path)?;
    let size = full.metadata().map_err(|e| failed(path, e))?.len();
    if size > MAX_SIZE {
        return Err(Error::FileTooLarge);
    }
    let content = std::fs::read(&full).map_err(|e| failed(path, e))?;
    let version = version(&content);
    match String::from_utf8(content) {
        Ok(text) if !text.contains('\0') => Ok(File { text, version }),
        _ => Err(Error::FileBinary),
    }
}

/// Saves `text` if the file still is what the editor read. Returns the new version.
pub fn write(worktree: &Path, path: &str, text: &str, read: &str) -> Result<String> {
    let full = resolve(worktree, path)?;
    let unchanged = std::fs::read(&full).is_ok_and(|content| version(&content) == read);
    if !unchanged {
        return Err(Error::FileChanged);
    }
    std::fs::write(&full, text).map_err(|e| failed(path, e))?;
    Ok(version(text.as_bytes()))
}

/// Creates an empty file, and the folders it is in.
pub fn create(worktree: &Path, path: &str) -> Result<()> {
    let full = resolve(worktree, path)?;
    if full.symlink_metadata().is_ok() {
        return Err(Error::FileExists);
    }
    let folder = full.parent().expect("inside the worktree");
    std::fs::create_dir_all(folder).map_err(|e| failed(path, e))?;
    let created = std::fs::File::create_new(&full);
    created.map(drop).map_err(|e| failed(path, e))
}

/// Gives a file another name, which can be in another folder.
pub fn rename(worktree: &Path, from: &str, to: &str) -> Result<()> {
    let old = resolve(worktree, from)?;
    let new = resolve(worktree, to)?;
    if !old.is_file() {
        return Err(failed(from, "not a file"));
    }
    if new.symlink_metadata().is_ok() {
        return Err(Error::FileExists);
    }
    let folder = new.parent().expect("inside the worktree");
    std::fs::create_dir_all(folder).map_err(|e| failed(to, e))?;
    std::fs::rename(&old, &new).map_err(|e| failed(from, e))?;
    remove_empty_folders(worktree, &old);
    Ok(())
}

/// Deletes a file. It does not go to the system's trash.
pub fn delete(worktree: &Path, path: &str) -> Result<()> {
    let full = resolve(worktree, path)?;
    if !full.is_file() {
        return Err(failed(path, "not a file"));
    }
    std::fs::remove_file(&full).map_err(|e| failed(path, e))?;
    remove_empty_folders(worktree, &full);
    Ok(())
}

/// Removes the folders that the file left empty. Git does not know folders.
fn remove_empty_folders(worktree: &Path, file: &Path) {
    let Ok(root) = worktree.canonicalize() else {
        return;
    };
    let mut folder = file.parent();
    // `remove_dir` fails on a folder with something in it.
    while let Some(empty) = folder.filter(|folder| *folder != root && folder.starts_with(&root)) {
        if std::fs::remove_dir(empty).is_err() {
            break;
        }
        folder = empty.parent();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::worktree::tests::repo;

    #[test]
    fn lists_what_git_tracks_or_would_track() {
        let dir = tempfile::tempdir().unwrap();
        repo(dir.path());
        std::fs::write(dir.path().join(".gitignore"), "ignored.txt\n").unwrap();
        std::fs::write(dir.path().join("ignored.txt"), "").unwrap();
        std::fs::create_dir(dir.path().join("src")).unwrap();
        std::fs::write(dir.path().join("src/new.rs"), "").unwrap();

        let files = list(dir.path()).unwrap();
        assert!(files.contains(&"src/new.rs".to_owned()));
        assert!(files.contains(&".gitignore".to_owned()));
        assert!(!files.contains(&"ignored.txt".to_owned()));
        assert!(files.is_sorted());
    }

    #[test]
    fn stays_inside_the_worktree() {
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("secret"), "s").unwrap();
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.txt"), "a").unwrap();
        std::fs::create_dir(dir.path().join(".git")).unwrap();
        std::fs::write(dir.path().join(".git/config"), "").unwrap();
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(outside.path(), dir.path().join("link")).unwrap();
            std::os::unix::fs::symlink(outside.path().join("secret"), dir.path().join("file"))
                .unwrap();
            assert!(read(dir.path(), "link/secret").is_err());
            assert!(read(dir.path(), "file").is_err());
            assert!(write(dir.path(), "link/new", "x", "").is_err());
        }
        let absolute = outside.path().join("secret");
        for path in [
            "../a.txt",
            "./a.txt",
            "",
            ".git/config",
            absolute.to_str().unwrap(),
        ] {
            assert!(
                matches!(read(dir.path(), path), Err(Error::File(_))),
                "{path}"
            );
        }
        assert_eq!(read(dir.path(), "a.txt").unwrap().text, "a");
    }

    #[test]
    fn creates_renames_and_deletes_without_overwriting_or_leaving() {
        let outside = tempfile::tempdir().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let exists = |path: &str| dir.path().join(path).exists();

        create(dir.path(), "src/deep/new.rs").unwrap();
        assert_eq!(read(dir.path(), "src/deep/new.rs").unwrap().text, "");
        assert_eq!(
            create(dir.path(), "src/deep/new.rs"),
            Err(Error::FileExists)
        );
        // A folder is in the way.
        assert_eq!(create(dir.path(), "src/deep"), Err(Error::FileExists));

        create(dir.path(), "other.rs").unwrap();
        rename(dir.path(), "src/deep/new.rs", "lib/moved.rs").unwrap();
        assert!(exists("lib/moved.rs") && !exists("src"));
        let taken = rename(dir.path(), "lib/moved.rs", "other.rs");
        assert_eq!(taken, Err(Error::FileExists));
        assert!(rename(dir.path(), "gone.rs", "x.rs").is_err());
        assert!(rename(dir.path(), "lib", "lib2").is_err());

        std::fs::create_dir(dir.path().join(".git")).unwrap();
        #[cfg(unix)]
        let through_a_link = {
            std::os::unix::fs::symlink(outside.path(), dir.path().join("link")).unwrap();
            ["link/x", "link/new/x"]
        };
        #[cfg(not(unix))]
        let through_a_link: [&str; 0] = [];
        for path in [
            "../x",
            ".git/hooks/pre-commit",
            ".Git/hooks/pre-commit",
            "vendor/x/.git/config",
            "",
        ]
        .into_iter()
        .chain(through_a_link)
        {
            assert!(
                matches!(create(dir.path(), path), Err(Error::File(_))),
                "{path}"
            );
            assert!(
                matches!(rename(dir.path(), "other.rs", path), Err(Error::File(_))),
                "{path}"
            );
            assert!(
                matches!(delete(dir.path(), path), Err(Error::File(_))),
                "{path}"
            );
        }
        assert!(std::fs::read_dir(outside.path()).unwrap().next().is_none());
        assert!(exists("other.rs"));

        assert!(delete(dir.path(), "lib").is_err());
        delete(dir.path(), "lib/moved.rs").unwrap();
        assert!(!exists("lib") && dir.path().exists());
        assert!(delete(dir.path(), "lib/moved.rs").is_err());
    }

    #[test]
    fn saves_only_what_it_read() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.txt");
        std::fs::write(&path, "one").unwrap();
        let file = read(dir.path(), "a.txt").unwrap();

        let saved = write(dir.path(), "a.txt", "two", &file.version).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "two");
        assert_eq!(read(dir.path(), "a.txt").unwrap().version, saved);

        // Someone else, such as the agent, changed the file.
        std::fs::write(&path, "three").unwrap();
        assert_eq!(
            write(dir.path(), "a.txt", "four", &saved),
            Err(Error::FileChanged)
        );
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "three");
        std::fs::remove_file(&path).unwrap();
        assert_eq!(
            write(dir.path(), "a.txt", "four", &saved),
            Err(Error::FileChanged)
        );
    }

    #[test]
    fn opens_only_text_of_a_size_it_can_hold() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("image"), [0xff, 0xd8, 0x00]).unwrap();
        std::fs::write(dir.path().join("zero"), "a\0b").unwrap();
        std::fs::write(dir.path().join("big"), vec![b'a'; MAX_SIZE as usize + 1]).unwrap();
        assert!(matches!(read(dir.path(), "image"), Err(Error::FileBinary)));
        assert!(matches!(read(dir.path(), "zero"), Err(Error::FileBinary)));
        assert!(matches!(read(dir.path(), "big"), Err(Error::FileTooLarge)));
    }
}
