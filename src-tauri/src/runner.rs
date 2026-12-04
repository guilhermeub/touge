//! Runs the app of one task at a time, with the repository's run command, so
//! that the user can try a change before approving it. See ADR 0006.

use std::collections::BTreeMap;
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use serde::Serialize;
use tauri::ipc::Channel;
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::oneshot;

use crate::commands;
use crate::error::{Error, Result};

/// Kept in memory only. The end of a long output is what the user needs.
const MAX_OUTPUT: usize = 200_000;
// Only Unix has a group of processes to wait for.
#[cfg_attr(not(unix), allow(dead_code))]
const SHUTDOWN_GRACE: Duration = Duration::from_secs(3);

/// What the screen shows about the run.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum RunUpdate {
    /// Replaces everything the screen knew. Without a task, nothing has run.
    State {
        task: Option<i64>,
        command: String,
        status: Status,
        output: String,
    },
    /// More output of the current run.
    Output { text: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Running,
    /// The command ended by itself, with success.
    Ended,
    Failed,
    /// The user stopped it, or started another one.
    Stopped,
}

/// The current run, if any. Clones share the same state.
#[derive(Clone, Default)]
pub struct Runner(Arc<Mutex<Inner>>);

#[derive(Default)]
struct Inner {
    run: Option<Run>,
    /// How many runs have started. Tells a run's late output from the next run's.
    runs: u64,
    watcher: Option<Channel<RunUpdate>>,
}

struct Run {
    id: u64,
    task: i64,
    command: String,
    status: Status,
    output: String,
    /// Present while the command runs: asks it to stop, and tells when it has.
    stop: Option<(oneshot::Sender<()>, oneshot::Receiver<()>)>,
}

impl Runner {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap()
    }

    /// Sends the state now and whenever it changes.
    pub fn watch(&self, watcher: Channel<RunUpdate>) {
        let mut inner = self.lock();
        inner.watcher = Some(watcher);
        inner.show();
    }

    /// The task whose command is running.
    pub fn running(&self) -> Option<i64> {
        let inner = self.lock();
        let run = inner.run.as_ref()?;
        (run.status == Status::Running).then_some(run.task)
    }

    /// Runs `line` for `task` inside `dir`, after stopping the current run.
    pub async fn start(
        &self,
        task: i64,
        line: String,
        dir: &Path,
        env: &BTreeMap<String, String>,
    ) -> Result<()> {
        self.stop().await;
        let mut child = spawn(&line, dir, env)?;
        let stdout = child.stdout.take().expect("stdout is piped");
        let stderr = child.stderr.take().expect("stderr is piped");

        let (stop, stopped) = oneshot::channel();
        let (end, ended) = oneshot::channel();
        let id = {
            let mut inner = self.lock();
            inner.runs += 1;
            inner.run = Some(Run {
                id: inner.runs,
                task,
                command: line,
                status: Status::Running,
                output: String::new(),
                stop: Some((stop, ended)),
            });
            inner.show();
            inner.runs
        };
        self.follow(id, stdout);
        self.follow(id, stderr);

        let runner = self.clone();
        tokio::spawn(async move {
            let status = tokio::select! {
                exit = child.wait() => match exit {
                    Ok(exit) if exit.success() => Status::Ended,
                    _ => Status::Failed,
                },
                _ = stopped => Status::Stopped,
            };
            // Also after it ended by itself: it may have left processes behind.
            terminate(child).await;
            let mut inner = runner.lock();
            if let Some(run) = inner.run.as_mut().filter(|run| run.id == id) {
                run.status = status;
                run.stop = None;
                inner.show();
            }
            let _ = end.send(());
        });
        Ok(())
    }

    /// Stops the current run and waits until its processes are gone.
    pub async fn stop(&self) {
        let stop = self.lock().run.as_mut().and_then(|run| run.stop.take());
        if let Some((stop, ended)) = stop {
            let _ = stop.send(());
            let _ = ended.await;
        }
    }

    /// Adds what the command prints to the run's output.
    fn follow(&self, id: u64, stream: impl AsyncRead + Unpin + Send + 'static) {
        let runner = self.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stream).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let mut text = clean(&line);
                text.push('\n');
                let mut inner = runner.lock();
                let Some(run) = inner.run.as_mut().filter(|run| run.id == id) else {
                    return;
                };
                run.output.push_str(&text);
                if run.output.len() > MAX_OUTPUT {
                    let mut cut = run.output.len() - MAX_OUTPUT / 2;
                    while !run.output.is_char_boundary(cut) {
                        cut += 1;
                    }
                    run.output.drain(..cut);
                    inner.show();
                } else if let Some(watcher) = &inner.watcher {
                    // Fails only when the window is gone.
                    let _ = watcher.send(RunUpdate::Output { text });
                }
            }
        });
    }
}

impl Inner {
    fn show(&self) {
        let Some(watcher) = &self.watcher else {
            return;
        };
        let state = match &self.run {
            Some(run) => RunUpdate::State {
                task: Some(run.task),
                command: run.command.clone(),
                status: run.status,
                output: run.output.clone(),
            },
            None => RunUpdate::State {
                task: None,
                command: String::new(),
                status: Status::Ended,
                output: String::new(),
            },
        };
        // Fails only when the window is gone.
        let _ = watcher.send(state);
    }
}

/// Starts `line` in the user's shell, with its output piped.
pub fn spawn(line: &str, dir: &Path, env: &BTreeMap<String, String>) -> Result<Child> {
    let mut command = Command::from(commands::shell(line, dir, env));
    command
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    // Commands such as `pnpm dev` start the real app as a child. A group of
    // its own lets `terminate` reach all of them.
    #[cfg(unix)]
    command.process_group(0);
    command.spawn().map_err(|e| Error::Run(e.to_string()))
}

/// Stops the command and everything it started.
pub async fn terminate(mut child: Child) {
    #[cfg(unix)]
    if let Some(group) = child
        .id()
        .and_then(|id| rustix::process::Pid::from_raw(id as i32))
    {
        use rustix::process::{Signal, kill_process_group};
        let _ = kill_process_group(group, Signal::TERM);
        let _ = tokio::time::timeout(SHUTDOWN_GRACE, child.wait()).await;
        let _ = kill_process_group(group, Signal::KILL);
    }
    #[cfg(windows)]
    if let Some(id) = child.id() {
        crate::program::kill_tree(id).await;
    }
    let _ = child.kill().await;
}

/// A line as a terminal would end up showing it: without colors, and with only
/// the last state of a progress bar.
pub fn clean(line: &str) -> String {
    let shown = line
        .trim_end_matches('\r')
        .rsplit('\r')
        .next()
        .unwrap_or("");
    let mut text = String::with_capacity(shown.len());
    let mut chars = shown.chars();
    while let Some(c) = chars.next() {
        if c != '\x1b' {
            text.push(c);
        } else if chars.next() == Some('[') {
            // A control sequence ends with a letter.
            for c in chars.by_ref() {
                if c.is_ascii_alphabetic() {
                    break;
                }
            }
        }
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shows_lines_like_a_terminal() {
        assert_eq!(
            clean("\x1b[1m\x1b[92m   Compiling\x1b[0m touge"),
            "   Compiling touge"
        );
        assert_eq!(clean("Building 1/9\rBuilding 9/9\x1b[K\r"), "Building 9/9");
        assert_eq!(clean("plain"), "plain");
    }

    #[tokio::test]
    async fn stops_what_the_command_started() {
        let dir = tempfile::tempdir().unwrap();
        let runner = Runner::default();
        // The command starts another program and writes its id to a file.
        let line = crate::program::line(
            "echo up; sleep 30 & echo $! > child; wait",
            "powershell -NoProfile -Command \"echo up; \
             $p = Start-Process ping -ArgumentList '-n','30','127.0.0.1' \
             -PassThru -NoNewWindow -RedirectStandardOutput ping.log; \
             Set-Content child $p.Id; $p.WaitForExit()\"",
        );
        runner
            .start(7, line.into(), dir.path(), &BTreeMap::new())
            .await
            .unwrap();
        let child = dir.path().join("child");
        while std::fs::read_to_string(&child).map_or(true, |pid| pid.is_empty()) {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert_eq!(runner.running(), Some(7));

        runner.stop().await;
        assert_eq!(runner.running(), None);
        let run = runner.lock().run.take().unwrap();
        assert_eq!((run.status, run.output.as_str()), (Status::Stopped, "up\n"));
        let pid = std::fs::read_to_string(&child).unwrap();
        let pid = pid.trim();
        #[cfg(unix)]
        let alive = || {
            let kill = std::process::Command::new("kill")
                .args(["-0", pid])
                .stderr(Stdio::null())
                .status();
            kill.unwrap().success()
        };
        #[cfg(windows)]
        let alive = || {
            let list = std::process::Command::new("tasklist")
                .args(["/FI", &format!("PID eq {pid}"), "/NH", "/FO", "CSV"])
                .output();
            String::from_utf8_lossy(&list.unwrap().stdout).contains(&format!("\"{pid}\""))
        };
        // The signal has been sent, and the system takes a moment to end the process.
        for _ in 0..100 {
            if !alive() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert!(!alive());
    }

    #[tokio::test]
    async fn tells_how_the_command_ended() {
        let dir = tempfile::tempdir().unwrap();
        let runner = Runner::default();
        for (line, status) in [("exit 0", Status::Ended), ("exit 1", Status::Failed)] {
            runner
                .start(1, line.into(), dir.path(), &BTreeMap::new())
                .await
                .unwrap();
            while runner.running().is_some() {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
            assert_eq!(runner.lock().run.as_ref().unwrap().status, status);
        }
    }
}
