use serde::Serialize;

/// Errors shown in the UI. The frontend translates `code`; `detail` comes from
/// git or the agent and is shown as is.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum Error {
    NotARepository,
    Git(String),
}

pub type Result<T> = std::result::Result<T, Error>;
