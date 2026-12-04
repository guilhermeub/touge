//! What differs between systems in starting and stopping other programs.
//! See ADR 0023.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use crate::shell_path;

/// The file that the command `name` starts: the first one in the folders of
/// `path`. On Windows a command is found by its name and one of `extensions`,
/// so `npx` is `npx.cmd` and never the script without an extension that comes
/// next to it. Elsewhere `extensions` is empty.
pub fn find(name: &str, path: &OsStr, extensions: &[String]) -> Option<PathBuf> {
    let has_extension = |name: &str| {
        let name = name.to_lowercase();
        extensions
            .iter()
            .any(|extension| name.ends_with(&extension.to_lowercase()))
    };
    let names: Vec<String> = if extensions.is_empty() || has_extension(name) {
        vec![name.to_owned()]
    } else {
        extensions.iter().map(|e| format!("{name}{e}")).collect()
    };
    // A name with a folder is not looked for.
    if Path::new(name).components().count() > 1 {
        return names.iter().map(PathBuf::from).find(|file| runs(file));
    }
    std::env::split_paths(path)
        .filter(|folder| !folder.as_os_str().is_empty())
        .find_map(|folder| names.iter().map(|n| folder.join(n)).find(|file| runs(file)))
}

fn runs(file: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        file.metadata()
            .is_ok_and(|data| data.is_file() && data.permissions().mode() & 0o111 != 0)
    }
    #[cfg(not(unix))]
    file.is_file()
}

/// The file that `name` starts on this computer, with the `PATH` that Touge
/// gives to what it starts.
pub fn resolve(name: &str) -> Option<PathBuf> {
    let path = match shell_path::loaded() {
        Some(path) => path.into(),
        None => std::env::var_os("PATH")?,
    };
    find(name, &path, &extensions())
}

/// The programs that Touge cannot work without and did not find: `git`, and
/// `node` for the agents that start with npx.
pub fn missing() -> Vec<&'static str> {
    let found = |name: &&str| resolve(name).is_none();
    ["git", "node"].into_iter().filter(found).collect()
}

fn extensions() -> Vec<String> {
    if cfg!(not(windows)) {
        return Vec::new();
    }
    let known = std::env::var("PATHEXT").unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".into());
    known
        .split(';')
        .filter(|extension| extension.starts_with('.'))
        .map(str::to_owned)
        .collect()
}

/// Windows opens a console window for each program that a windowed app starts,
/// unless it is told not to.
pub fn hide(command: &mut std::process::Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    let _ = command;
}

/// Ends a process and everything it started. Windows has no groups of
/// processes to signal, and its own `taskkill` follows the tree.
#[cfg(windows)]
pub async fn kill_tree(id: u32) {
    let mut command = std::process::Command::new("taskkill");
    command
        .args(["/PID", &id.to_string(), "/T", "/F"])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    hide(&mut command);
    let _ = tokio::process::Command::from(command).status().await;
}

/// A line for the system's shell, which is `cmd` on Windows.
#[cfg(test)]
pub fn line<'a>(unix: &'a str, windows: &'a str) -> &'a str {
    if cfg!(windows) { windows } else { unix }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(path: &Path) {
        std::fs::write(path, "").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
    }

    #[test]
    fn finds_a_command_in_the_first_folder_that_has_it() {
        let (first, second) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        file(&second.path().join("tool"));
        let path = std::env::join_paths([first.path(), second.path()]).unwrap();

        assert_eq!(find("tool", &path, &[]), Some(second.path().join("tool")));
        assert_eq!(find("other", &path, &[]), None);

        file(&first.path().join("tool"));
        assert_eq!(find("tool", &path, &[]), Some(first.path().join("tool")));
    }

    #[test]
    fn a_windows_command_is_a_file_with_a_known_extension() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().as_os_str();
        let known = [".EXE".to_owned(), ".CMD".to_owned()];
        // npm puts a script for other shells next to `npx.cmd`.
        file(&dir.path().join("npx"));
        assert_eq!(find("npx", path, &known), None);

        file(&dir.path().join("npx.CMD"));
        assert_eq!(find("npx", path, &known), Some(dir.path().join("npx.CMD")));
        // The name can say which one.
        assert_eq!(
            find("npx.CMD", path, &known),
            Some(dir.path().join("npx.CMD"))
        );

        file(&dir.path().join("npx.EXE"));
        assert_eq!(find("npx", path, &known), Some(dir.path().join("npx.EXE")));
    }

    #[cfg(unix)]
    #[test]
    fn a_file_that_cannot_run_is_not_a_command() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("notes"), "").unwrap();
        assert_eq!(find("notes", dir.path().as_os_str(), &[]), None);
    }

    #[test]
    fn a_name_with_a_folder_is_not_looked_for() {
        let dir = tempfile::tempdir().unwrap();
        file(&dir.path().join("agent"));
        let name = dir.path().join("agent");
        let empty = OsStr::new("");
        assert_eq!(find(&name.to_string_lossy(), empty, &[]), Some(name));
        assert_eq!(find("agent", empty, &[]), None);
    }
}
