pub mod connect;
pub mod events;
mod process;
mod session;

use std::path::Path;
use std::time::Duration;

use tokio::sync::{mpsc, oneshot};
use tokio::task::JoinHandle;
use tokio::time::timeout;

use crate::config::AgentConfig;
use crate::error::{Error, Result};
use events::Event;
use process::AgentProcess;
pub use session::Command;
use session::Emit;

const EXIT_WAIT: Duration = Duration::from_millis(500);

/// One agent process with one ACP session.
pub struct Agent {
    commands: mpsc::UnboundedSender<Command>,
    stop: oneshot::Sender<()>,
    task: JoinHandle<()>,
}

impl Agent {
    /// Starts the agent in `cwd` and resumes `session`, if given. Everything after the launch, including
    /// failures, is reported through `emit`.
    pub fn start(
        config: AgentConfig,
        cwd: &Path,
        session: Option<String>,
        emit: Emit,
    ) -> Result<Self> {
        let (mut process, transport) = AgentProcess::spawn(&config, cwd)?;
        let (stop, stopped) = oneshot::channel();
        let (commands, received) = mpsc::unbounded_channel();
        let session = session::run(transport, cwd.to_owned(), session, received, emit.clone());

        let task = tokio::spawn(async move {
            let failure = tokio::select! {
                _ = stopped => None,
                status = process.exited() => Some(Error::Agent(status)),
                result = session => Some(match result {
                    // A closed connection usually means the process died, and
                    // its exit status says more.
                    Err(Error::Agent(message)) => Error::Agent(
                        timeout(EXIT_WAIT, process.exited()).await.unwrap_or(message),
                    ),
                    Err(error) => error,
                    Ok(()) => Error::Agent(String::new()),
                }),
            };
            let stderr = process.stderr_tail();
            process.terminate().await;
            if let Some(mut error) = failure {
                if let Error::Agent(detail) = &mut error {
                    *detail = format!("{detail}\n{stderr}").trim().to_owned();
                }
                emit(Event::Stopped { error });
            }
        });
        Ok(Self {
            commands,
            stop,
            task,
        })
    }

    /// Does nothing if the agent has stopped: the UI already knows from `emit`.
    pub fn send(&self, command: Command) {
        let _ = self.commands.send(command);
    }

    /// Stops the agent and waits until its processes are gone.
    pub async fn stop(self) {
        let _ = self.stop.send(());
        let _ = self.task.await;
    }
}
