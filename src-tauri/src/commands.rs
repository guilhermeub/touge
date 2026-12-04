//! The commands that the user set for a repository. They are kept in Touge's
//! own data and never read from the repository. See ADR 0006.

use std::collections::BTreeMap;
use std::path::Path;
use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};

use crate::program;
use crate::shell_path;

/// The end of a long output says the most about how the command went.
const MAX_OUTPUT: usize = 20_000;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Commands {
    /// Runs in each new worktree, before the agent starts.
    pub setup: String,
    /// Starts the app from a task's worktree, for the user to try it.
    pub run: String,
    /// Where the app that `run` starts is, when it does not print its address.
    /// The preview shows only pages of this computer.
    pub preview: String,
    /// Checks a task's worktree. Succeeds only if the tests pass.
    pub test: String,
    /// Checks a task's worktree in another way: types or lint. What it prints
    /// is read for problems at lines of files.
    pub check: String,
    /// Whether Touge runs `test` whenever an agent finishes its turn.
    pub test_after_turn: bool,
    /// Given to the agent and to every command of the repository's tasks.
    pub env: BTreeMap<String, String>,
}

/// `line` in the user's shell, inside `dir`.
pub fn shell(line: &str, dir: &Path, env: &BTreeMap<String, String>) -> Command {
    #[cfg(windows)]
    let mut command = {
        use std::os::windows::process::CommandExt;
        let mut command = Command::new("cmd");
        // `cmd` reads its line in its own way, so the line goes as it is:
        // with /S, what is between the first quote and the last.
        command.raw_arg(format!("/D /S /C \"{line}\""));
        command
    };
    #[cfg(not(windows))]
    let mut command = {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
        let mut command = Command::new(shell);
        command.args(["-c", line]);
        command
    };
    program::hide(&mut command);
    command
        .current_dir(dir)
        .envs(shell_path::loaded().map(|path| ("PATH", path)))
        .envs(env)
        .stdin(Stdio::null());
    command
}

/// Runs `line` to its end. Returns whether it succeeded and what it printed.
pub fn run(line: &str, dir: &Path, env: &BTreeMap<String, String>) -> (bool, String) {
    match shell(line, dir, env).output() {
        Ok(output) => {
            let mut text = String::from_utf8_lossy(&output.stdout).into_owned();
            text.push_str(&String::from_utf8_lossy(&output.stderr));
            (output.status.success(), tail(text.trim_end()))
        }
        Err(e) => (false, e.to_string()),
    }
}

fn tail(text: &str) -> String {
    let skipped = text.chars().count().saturating_sub(MAX_OUTPUT);
    text.chars().skip(skipped).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runs_in_the_folder_with_the_environment() {
        let dir = tempfile::tempdir().unwrap();
        let env = BTreeMap::from([("NAME".to_owned(), "touge".to_owned())]);

        let line = program::line(
            "echo $NAME > made; cat made; echo oops >&2",
            "echo %NAME%> made& type made& echo oops>&2",
        );
        let (ok, output) = run(line, dir.path(), &env);
        assert!(ok);
        assert_eq!(output.replace("\r\n", "\n"), "touge\noops");
        assert!(dir.path().join("made").exists());

        let line = program::line("echo no; exit 3", "echo no& exit 3");
        let (ok, output) = run(line, dir.path(), &env);
        assert_eq!((ok, output.as_str()), (false, "no"));
    }
}
