use std::process::Stdio;
use std::time::Duration;

use tokio::process::Command;
use tokio::sync::OnceCell;
use tokio::time::timeout;

const MARKER: &str = "__TOUGE_PATH__";
const SHELL_WAIT: Duration = Duration::from_secs(5);

static PATH: OnceCell<Option<String>> = OnceCell::const_new();

/// The login shell's `PATH`, read on the first call.
pub async fn load() -> Option<&'static str> {
    PATH.get_or_init(from_login_shell).await.as_deref()
}

/// The login shell's `PATH`, if `load` has finished.
pub fn loaded() -> Option<&'static str> {
    PATH.get()?.as_deref()
}

/// The `PATH` of the user's login shell, for apps opened from the desktop. Those
/// get a minimal `PATH` without tools installed by Homebrew, nvm and the like.
/// `None` when Touge was started from a terminal, or when the shell fails.
async fn from_login_shell() -> Option<String> {
    if cfg!(not(unix)) || std::env::var_os("TERM").is_some() {
        return None;
    }
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
    // Interactive, because many tools add themselves to files such as `.zshrc`.
    let output = Command::new(shell)
        .args(["-ilc", &format!("printf '\\n{MARKER}'; printenv PATH")])
        .current_dir(std::env::home_dir()?)
        .stdin(Stdio::null())
        .kill_on_drop(true)
        .output();
    let output = timeout(SHELL_WAIT, output).await.ok()?.ok()?;
    parse(&String::from_utf8_lossy(&output.stdout))
}

/// Shell startup files may print text of their own around the marked line.
fn parse(stdout: &str) -> Option<String> {
    stdout
        .lines()
        .find_map(|line| line.strip_prefix(MARKER))
        .filter(|path| !path.is_empty())
        .map(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ignores_what_startup_files_print() {
        let stdout = format!("Welcome!\n{MARKER}/opt/bin:/usr/bin\nBye\n");
        assert_eq!(parse(&stdout).as_deref(), Some("/opt/bin:/usr/bin"));
        assert_eq!(parse("Welcome!\n"), None);
    }
}
