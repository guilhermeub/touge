use std::collections::VecDeque;
use std::io::ErrorKind;
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use agent_client_protocol::{ByteStreams, Client, ConnectTo};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};
use tokio_util::compat::{TokioAsyncReadCompatExt, TokioAsyncWriteCompatExt};

use crate::config::AgentConfig;
use crate::error::{Error, Result};
use crate::program;

const STDERR_LINES: usize = 20;
// Only Unix has a group of processes to wait for.
#[cfg_attr(not(unix), allow(dead_code))]
const SHUTDOWN_GRACE: Duration = Duration::from_secs(2);

/// A running agent. The SDK's own `AcpAgent` cannot set a working directory.
pub struct AgentProcess {
    child: Child,
    stderr: Arc<Mutex<VecDeque<String>>>,
}

impl AgentProcess {
    pub fn spawn(config: &AgentConfig, cwd: &Path) -> Result<(Self, impl ConnectTo<Client>)> {
        // On Windows a command such as `npx` is a file with another name.
        let program = if cfg!(windows) {
            program::resolve(&config.command)
        } else {
            None
        };
        let mut command = std::process::Command::new(
            program
                .as_deref()
                .unwrap_or_else(|| Path::new(&config.command)),
        );
        program::hide(&mut command);
        let mut command = Command::from(command);
        command
            .args(&config.args)
            .envs(&config.env)
            .current_dir(cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        // Launchers such as npx start the real agent as a child. A group of its
        // own lets `terminate` reach all of them.
        #[cfg(unix)]
        command.process_group(0);

        let mut child = command.spawn().map_err(|e| match e.kind() {
            ErrorKind::NotFound if config.command == "npx" => Error::NodeMissing,
            _ => Error::Agent(format!("{}: {e}", config.command)),
        })?;
        let stdin = child.stdin.take().expect("stdin is piped");
        let stdout = child.stdout.take().expect("stdout is piped");
        let mut lines = BufReader::new(child.stderr.take().expect("stderr is piped")).lines();

        let stderr = Arc::new(Mutex::new(VecDeque::new()));
        let tail = stderr.clone();
        tokio::spawn(async move {
            while let Ok(Some(line)) = lines.next_line().await {
                let mut tail = tail.lock().unwrap();
                if tail.len() == STDERR_LINES {
                    tail.pop_front();
                }
                tail.push_back(line);
            }
        });

        let transport = ByteStreams::new(stdin.compat_write(), stdout.compat());
        Ok((Self { child, stderr }, transport))
    }

    /// Waits for the agent to exit by itself and describes how it did.
    pub async fn exited(&mut self) -> String {
        match self.child.wait().await {
            Ok(status) => status.to_string(),
            Err(e) => e.to_string(),
        }
    }

    /// The last lines the agent wrote to stderr.
    pub fn stderr_tail(&self) -> String {
        Vec::from(self.stderr.lock().unwrap().clone()).join("\n")
    }

    /// Stops the agent and everything it started.
    pub async fn terminate(mut self) {
        #[cfg(unix)]
        if let Some(group) = self
            .child
            .id()
            .and_then(|id| rustix::process::Pid::from_raw(id as i32))
        {
            use rustix::process::{Signal, kill_process_group};
            let _ = kill_process_group(group, Signal::TERM);
            let _ = tokio::time::timeout(SHUTDOWN_GRACE, self.child.wait()).await;
            let _ = kill_process_group(group, Signal::KILL);
        }
        #[cfg(windows)]
        if let Some(id) = self.child.id() {
            program::kill_tree(id).await;
        }
        let _ = self.child.kill().await;
    }
}
