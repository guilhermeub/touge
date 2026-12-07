use agent_client_protocol::ErrorCode;
use serde::Serialize;

/// Errors shown in the UI. The frontend translates `code`; `detail` comes from
/// git, the agent or the system and is shown as is.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum Error {
    NotARepository,
    /// Git is not installed, or not where Touge looks for programs.
    GitMissing,
    /// Node.js is not installed. The agents of the registry start with npx.
    NodeMissing,
    Git(String),
    /// The task and the branch it goes to changed the same lines. Holds the files.
    Conflicts(String),
    /// A change cannot be taken back, because the files changed again in the
    /// same places. Holds the files.
    CannotUndo(String),
    /// The task or the repository changed after the user last saw them.
    Outdated,
    /// The GitHub CLI is not installed.
    GhMissing,
    /// The GitHub CLI failed. Holds its message.
    GitHub(String),
    /// The repository has no remote to send a branch to.
    NoRemote,
    /// The repository has no run command.
    NoRunCommand,
    /// The repository has no test command.
    NoTestCommand,
    /// The repository has no check command.
    NoCheckCommand,
    /// The run command could not start. Holds the system's message.
    Run(String),
    /// A file of a task could not be read or saved. Holds its path and the reason.
    File(String),
    FileTooLarge,
    /// A file with that name is already there.
    FileExists,
    /// The search pattern is not a regular expression. Holds git's message.
    Pattern(String),
    /// The file is not text.
    FileBinary,
    /// The file changed after the editor read it.
    FileChanged,
    /// An image of a message could not be kept or read. Holds the reason.
    Image(String),
    /// The image is of a kind that agents do not take.
    ImageType,
    ImageTooLarge,
    TooManyImages,
    /// The agent said that it takes no images.
    ImagesNotAccepted,
    /// The terminal could not start or be used. Holds the system's message.
    Terminal(String),
    /// The task has no terminal open.
    NoTerminal,
    /// The system refused a notification. Holds its message.
    Notification(String),
    /// A page that an agent asked for could not be opened in the browser.
    /// Holds the address, or the system's message.
    Link(String),
    Config(String),
    Agent(String),
    UnsupportedAgent,
    /// The agent has no credentials. Holds its message.
    LoginRequired(String),
    Storage(String),
}

pub type Result<T> = std::result::Result<T, Error>;

impl From<rusqlite::Error> for Error {
    fn from(error: rusqlite::Error) -> Self {
        Self::Storage(error.to_string())
    }
}

impl From<serde_json::Error> for Error {
    fn from(error: serde_json::Error) -> Self {
        Self::Storage(error.to_string())
    }
}

impl From<agent_client_protocol::Error> for Error {
    fn from(error: agent_client_protocol::Error) -> Self {
        if error.code == ErrorCode::AUTH_REQUIRED {
            Self::LoginRequired(error.message)
        } else {
            Self::Agent(error.to_string())
        }
    }
}
