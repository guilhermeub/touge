pub mod events;
mod process;
mod session;

use std::path::Path;
use std::time::Duration;

use agent_client_protocol::ErrorCode;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;
use tokio::time::timeout;

use crate::config::AgentConfig;
use crate::error::{Error, Result};
use events::AgentEvent;
use process::AgentProcess;
use session::Emit;

const EXIT_WAIT: Duration = Duration::from_millis(500);

/// One agent process with one ACP session.
pub struct Agent {
    stop: oneshot::Sender<()>,
    task: JoinHandle<()>,
}

impl Agent {
    /// Starts the agent in `cwd`. Everything after the launch, including
    /// failures, is reported through `emit`.
    pub fn start(config: AgentConfig, cwd: &Path, emit: Emit) -> Result<Self> {
        let (mut process, transport) = AgentProcess::spawn(&config, cwd)?;
        let (stop, stopped) = oneshot::channel();
        let session = session::run(transport, cwd.to_owned(), emit.clone());

        let task = tokio::spawn(async move {
            let failure = tokio::select! {
                _ = stopped => None,
                status = process.exited() => Some(Error::Agent(status)),
                result = session => Some(match result {
                    Err(e) if e.code == ErrorCode::AUTH_REQUIRED => {
                        Error::LoginRequired(config.login_command())
                    }
                    // A closed connection usually means the process died, and
                    // its exit status says more.
                    Err(e) => Error::Agent(
                        timeout(EXIT_WAIT, process.exited())
                            .await
                            .unwrap_or_else(|_| e.to_string()),
                    ),
                    Ok(()) => Error::Agent(String::new()),
                }),
            };
            let stderr = process.stderr_tail();
            process.terminate().await;
            if let Some(mut error) = failure {
                if let Error::Agent(detail) = &mut error {
                    *detail = format!("{detail}\n{stderr}").trim().to_owned();
                }
                emit(AgentEvent::Stopped { error });
            }
        });
        Ok(Self { stop, task })
    }

    /// Stops the agent and waits until its processes are gone.
    pub async fn stop(self) {
        let _ = self.stop.send(());
        let _ = self.task.await;
    }
}
