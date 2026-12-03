use serde::Serialize;

/// Errors shown in the UI. The frontend translates `code`; `detail` comes from
/// git, the agent or the system and is shown as is.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum Error {
    NotARepository,
    Git(String),
    Config(String),
    Agent(String),
    /// The agent has no credentials. Holds a login command, when known.
    LoginRequired(Option<String>),
}

pub type Result<T> = std::result::Result<T, Error>;
