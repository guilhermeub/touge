//! Tells whether an agent is ready to work, and logs the user in to it.

use std::time::Duration;

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::v1::schema::{
    AuthCapabilities, AuthMethod, AuthenticateRequest, ClientCapabilities, Implementation,
    InitializeRequest, NewSessionRequest,
};
use agent_client_protocol::{Agent, Client, ErrorCode};
use serde::Serialize;
use tokio::time::timeout;

use super::process::AgentProcess;
use crate::config::AgentConfig;
use crate::error::{Error, Result};

/// The first start of an agent downloads it.
const START_WAIT: Duration = Duration::from_secs(180);
/// A login waits for the user in a browser.
const LOGIN_WAIT: Duration = Duration::from_secs(600);

/// Whether an agent can start a session, and how to log in to it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// The agent's own name.
    pub name: Option<String>,
    pub connected: bool,
    pub methods: Vec<Method>,
    /// Why no session started, when the reason is not a missing login.
    pub problem: Option<Error>,
}

/// A way to log in that the agent offers.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Method {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    /// For the user to run in a terminal. Without one, Touge can ask the agent
    /// to log in.
    pub command: Option<String>,
}

/// Starts the agent, logs in with `method` if given, and tries to open a session.
pub async fn check(config: AgentConfig, method: Option<String>) -> Result<Status> {
    // An empty folder: the agent has nothing to read or change here.
    let folder = tempfile::tempdir().map_err(|e| Error::Agent(e.to_string()))?;
    let (mut process, transport) = AgentProcess::spawn(&config, folder.path())?;
    let wait = if method.is_some() {
        LOGIN_WAIT
    } else {
        START_WAIT
    };
    let cwd = folder.path().to_owned();
    let launch = config.clone();
    let asked =
        Client
            .v1()
            .name("touge")
            .connect_with(transport, async move |cx: ConnectionTo<Agent>| {
                let info = Implementation::new("touge", env!("CARGO_PKG_VERSION"));
                // Touge has no terminal of its own. It shows the command instead.
                let auth = AuthCapabilities::new().terminal(true);
                let request = InitializeRequest::new(ProtocolVersion::V1)
                    .client_info(info)
                    .client_capabilities(ClientCapabilities::new().auth(auth));
                let agent = cx.send_request(request).block_task().await?;
                if agent.protocol_version != ProtocolVersion::V1 {
                    return Ok(Err(Error::UnsupportedAgent));
                }
                if let Some(method) = method {
                    cx.send_request(AuthenticateRequest::new(method))
                        .block_task()
                        .await?;
                }
                let (connected, problem) = match cx
                    .send_request(NewSessionRequest::new(cwd))
                    .block_task()
                    .await
                {
                    Ok(_) => (true, None),
                    Err(error) if error.code == ErrorCode::AUTH_REQUIRED => (false, None),
                    Err(error) => (false, Some(error.into())),
                };
                Ok(Ok(Status {
                    name: agent.agent_info.map(|info| info.title.unwrap_or(info.name)),
                    connected,
                    methods: agent
                        .auth_methods
                        .iter()
                        .filter_map(|method| describe(method, &launch))
                        .collect(),
                    problem,
                }))
            });
    let status = tokio::select! {
        asked = timeout(wait, asked) => match asked {
            Ok(Ok(status)) => status,
            Ok(Err(error)) => Err(error.into()),
            Err(_) => Err(Error::Agent(String::new())),
        },
        exit = process.exited() => Err(Error::Agent(exit)),
    };
    let stderr = process.stderr_tail();
    process.terminate().await;
    status.map_err(|error| match error {
        // What the agent printed says why it stopped.
        Error::Agent(detail) => Error::Agent(format!("{detail}\n{stderr}").trim().to_owned()),
        error => error,
    })
}

/// `None` for methods that need a secret from the user, which Touge does not
/// handle: those are set up in the agent's own configuration.
fn describe(method: &AuthMethod, launch: &AgentConfig) -> Option<Method> {
    let needs_secret = method
        .meta()
        .is_some_and(|meta| meta.contains_key("api-key") || meta.contains_key("gateway"));
    if needs_secret {
        return None;
    }
    let command = match method {
        AuthMethod::Terminal(terminal) => {
            let env = terminal
                .env
                .iter()
                .map(|(name, value)| format!("{name}={value}"));
            let words = std::iter::once(&launch.command)
                .chain(&launch.args)
                .chain(&terminal.args);
            let line: Vec<_> = env.chain(words.map(|word| quote(word))).collect();
            Some(line.join(" "))
        }
        _ => None,
    };
    Some(Method {
        id: method.id().to_string(),
        name: method.name().to_owned(),
        description: method.description().map(str::to_owned),
        command,
    })
}

/// `word` as one argument for a POSIX shell.
fn quote(word: &str) -> String {
    let plain = |c: char| c.is_ascii_alphanumeric() || "-_./@=:+,".contains(c);
    if !word.is_empty() && word.chars().all(plain) {
        word.to_owned()
    } else {
        format!("'{}'", word.replace('\'', "'\\''"))
    }
}

#[cfg(test)]
mod tests {
    use agent_client_protocol::v1::schema::{AuthMethodAgent, AuthMethodTerminal};

    use super::*;

    #[test]
    fn shows_terminal_logins_as_commands_and_hides_secrets() {
        let launch = AgentConfig {
            command: "npx".into(),
            args: vec!["--prefix".into(), "/my folder".into(), "agent".into()],
            env: Default::default(),
        };
        let terminal = AuthMethodTerminal::new("sub", "Subscription").args(vec!["login".into()]);
        let method = describe(&AuthMethod::Terminal(terminal), &launch).unwrap();
        assert_eq!(
            method.command.as_deref(),
            Some("npx --prefix '/my folder' agent login")
        );

        let agent = AuthMethodAgent::new("chat", "ChatGPT");
        let method = describe(&AuthMethod::Agent(agent), &launch).unwrap();
        assert_eq!((method.id.as_str(), method.command), ("chat", None));

        let key: AuthMethod =
            serde_json::from_str(r#"{"id":"k","name":"API key","_meta":{"api-key":{}}}"#).unwrap();
        assert_eq!(describe(&key, &launch), None);
    }
}
