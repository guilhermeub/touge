use std::path::PathBuf;

use agent_client_protocol::v1::schema::{
    self, AvailableCommand, AvailableCommandInput, PermissionOption, PermissionOptionKind,
    PlanEntry, PlanEntryStatus, StopReason, ToolCallContent, ToolCallStatus, ToolCallUpdate,
    ToolKind,
};
use serde::Serialize;
use serde_json::Value;

use crate::error::Error;
use crate::summary::Summary;

/// What happens in a task's conversation. These are Touge's own types, so that
/// a change of ACP version stays inside this module's siblings. They are also
/// stored, so a change here must still be able to show old tasks.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Event {
    Ready {
        agent: Option<String>,
        session: String,
        /// The earlier session could not be resumed, so the agent does not know
        /// the conversation so far.
        forgot: bool,
    },
    /// Touge runs the repository's setup command in the new worktree.
    Preparing {
        command: String,
    },
    /// The setup command ended. Holds what it printed.
    Prepared {
        ok: bool,
        output: String,
    },
    /// The user's message.
    Prompt {
        text: String,
        /// The files that the message points the agent to, relative to the
        /// task's folder. Absent in tasks from before Touge had them.
        #[serde(skip_serializing_if = "Vec::is_empty")]
        files: Vec<String>,
        /// The names of the images that went with the message, as Touge
        /// keeps them. Absent likewise.
        #[serde(skip_serializing_if = "Vec::is_empty")]
        images: Vec<String>,
    },
    /// A piece of the agent's reply.
    Text {
        message_id: Option<String>,
        text: String,
    },
    /// A piece of what the agent thinks before it answers or acts.
    Thought {
        message_id: Option<String>,
        text: String,
    },
    /// The agent made the conversation shorter in its own context, or tries
    /// to: a new compaction, or changes to the known one with this id. The
    /// agent no longer has the details of what came before it.
    Compaction {
        id: String,
        status: CompactionStatus,
        /// The whole of what the agent kept in place of the conversation.
        /// Replaces the pieces that came before. `None` leaves them.
        #[serde(skip_serializing_if = "Option::is_none")]
        summary: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<String>,
    },
    /// A piece of what a compaction kept in place of the conversation.
    CompactionSummary {
        id: String,
        text: String,
    },
    /// Something the agent tells the user that is not part of what it says
    /// in the conversation, such as a limit that is near. The agent does not
    /// keep it, so it never sends it again.
    Notice {
        severity: Severity,
        title: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        description: Option<String>,
    },
    /// The commands that the agent takes at the start of a message. Replaces
    /// the previous ones. Says what the session offers now, so it is not stored.
    Commands {
        commands: Vec<SlashCommand>,
    },
    /// The ways of working that the agent offers, and the one it is in. Empty
    /// when it offers none. Not stored, like the commands.
    Modes {
        modes: Vec<Mode>,
        current: String,
    },
    /// What the agent lets the user choose besides the mode, such as its model,
    /// and what each is set to. Replaces the previous ones. Not stored, like
    /// the commands.
    Settings {
        settings: Vec<Setting>,
    },
    /// What a message to the agent may carry besides text and files. Not
    /// stored, like the commands.
    Accepts {
        images: bool,
    },
    /// How much of the agent's context the conversation takes, and what the
    /// session has cost so far. Replaces the previous one. Not an event of
    /// the conversation: Touge keeps only the last one of each task.
    Usage {
        /// Tokens in the context now.
        used: u64,
        /// Tokens that the context holds.
        size: u64,
        #[serde(skip_serializing_if = "Option::is_none")]
        cost: Option<Cost>,
    },
    /// A new tool call, or changes to a known one.
    Tool {
        tool: Tool,
    },
    /// The agent's whole plan. Replaces the previous one.
    Plan {
        steps: Vec<PlanStep>,
    },
    /// The agent waits until the user picks one of `options`.
    Permission {
        id: String,
        tool: Tool,
        options: Vec<Choice>,
    },
    /// The user answered a permission request.
    Answered {
        id: String,
    },
    /// The user asked the agent to stop the turn.
    Cancelled,
    TurnEnded {
        reason: StopReason,
    },
    /// What the agent says that it did about comments of the review: each
    /// comment's id and the answer. Kept with the comments, not as an event.
    Replies {
        replies: Vec<(i64, String)>,
        /// Whether no summary comes after it.
        last: bool,
    },
    /// The agent described its changes, or failed to.
    Summary {
        summary: Option<Summary>,
    },
    /// The user approved the task, and it was merged into `branch`.
    Merged {
        branch: String,
    },
    /// The user approved the task, and its branch has a pull request at `url`.
    PullRequest {
        url: String,
    },
    /// The turn failed, but the session can go on.
    TurnFailed {
        error: Error,
    },
    /// Touge stopped the agent, or was closed during a turn.
    Interrupted,
    /// The agent is gone and the session cannot continue.
    Stopped {
        error: Error,
    },
}

impl Event {
    /// Whether the event says what the running session offers, and not what
    /// happened in the conversation.
    pub fn is_state(&self) -> bool {
        matches!(
            self,
            Event::Commands { .. }
                | Event::Modes { .. }
                | Event::Settings { .. }
                | Event::Accepts { .. }
                | Event::Usage { .. }
        )
    }
}

/// A command of the agent's own, written as `/name` at the start of a message.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SlashCommand {
    pub name: String,
    pub description: String,
    /// What to write after the name, if the command takes anything.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
}

impl From<AvailableCommand> for SlashCommand {
    fn from(command: AvailableCommand) -> Self {
        let hint = match command.input {
            Some(AvailableCommandInput::Unstructured(input)) => Some(input.hint),
            _ => None,
        };
        Self {
            name: command.name,
            description: command.description,
            hint,
        }
    }
}

/// A way of working that the agent offers, such as planning before it edits.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Mode {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

/// How much a notice matters, as the agent sees it. Only a hint.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Severity {
    Info,
    Warning,
    Error,
    /// A severity that this version of Touge does not know.
    Unknown,
}

impl From<schema::NoticeSeverity> for Severity {
    fn from(severity: schema::NoticeSeverity) -> Self {
        match severity {
            schema::NoticeSeverity::Info => Self::Info,
            schema::NoticeSeverity::Warning => Self::Warning,
            schema::NoticeSeverity::Error => Self::Error,
            _ => Self::Unknown,
        }
    }
}

/// How far a compaction is.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CompactionStatus {
    InProgress,
    Completed,
    Failed,
    Cancelled,
    /// A status that this version of Touge does not know.
    Unknown,
}

impl From<schema::CompactionStatus> for CompactionStatus {
    fn from(status: schema::CompactionStatus) -> Self {
        match status {
            schema::CompactionStatus::InProgress => Self::InProgress,
            schema::CompactionStatus::Completed => Self::Completed,
            schema::CompactionStatus::Failed => Self::Failed,
            schema::CompactionStatus::Cancelled => Self::Cancelled,
            _ => Self::Unknown,
        }
    }
}

/// What a session has cost, in the unit that the agent counts in: a
/// currency's code, such as "USD", or something else, such as "credits".
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Cost {
    pub amount: f64,
    pub currency: String,
}

/// Something of the agent that the user chooses from a list, such as its
/// model or how much it thinks.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Setting {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// The id of the value that it is set to.
    pub current: String,
    pub values: Vec<SettingValue>,
}

/// One of the values that a setting can have.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SettingValue {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// The name of the group that the agent lists it under, if it groups them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlanStep {
    text: String,
    status: PlanEntryStatus,
}

impl From<PlanEntry> for PlanStep {
    fn from(entry: PlanEntry) -> Self {
        Self {
            text: entry.content,
            status: entry.status,
        }
    }
}

/// A tool call. Absent fields keep their previous value.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Tool {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<ToolCallStatus>,
    /// What the agent says that the call does: read, edit, search and so on.
    #[serde(skip_serializing_if = "Option::is_none")]
    kind: Option<ToolKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    paths: Option<Vec<PathBuf>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    input: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    content: Option<Vec<ToolCallContent>>,
}

#[cfg(test)]
impl Tool {
    pub fn titled(id: &str, title: &str) -> Self {
        Self {
            id: id.into(),
            title: Some(title.into()),
            status: None,
            kind: None,
            paths: None,
            input: None,
            content: None,
        }
    }
}

impl From<ToolCallUpdate> for Tool {
    fn from(update: ToolCallUpdate) -> Self {
        let fields = update.fields;
        Self {
            id: update.tool_call_id.to_string(),
            title: fields.title,
            status: fields.status,
            kind: fields.kind,
            paths: fields
                .locations
                .map(|locations| locations.into_iter().map(|l| l.path).collect()),
            input: fields.raw_input,
            content: fields.content,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Choice {
    pub id: String,
    pub name: String,
    pub kind: PermissionOptionKind,
}

impl From<PermissionOption> for Choice {
    fn from(option: PermissionOption) -> Self {
        Self {
            id: option.option_id.to_string(),
            name: option.name,
            kind: option.kind,
        }
    }
}

#[cfg(test)]
mod tests {
    use agent_client_protocol::v1::schema::{ToolCall, ToolCallLocation};
    use serde_json::json;

    use super::*;

    #[test]
    fn keeps_what_a_tool_call_does_and_where() {
        let call = ToolCall::new("t1", "Read refund.ts")
            .kind(ToolKind::Read)
            .locations(vec![ToolCallLocation::new("/repo/src/refund.ts")]);
        let tool = Tool::from(ToolCallUpdate::from(call));
        let value = serde_json::to_value(&tool).unwrap();
        assert_eq!(value["kind"], json!("read"));
        assert_eq!(value["paths"], json!(["/repo/src/refund.ts"]));

        let later = Tool::titled("t1", "Read refund.ts");
        assert_eq!(serde_json::to_value(&later).unwrap().get("kind"), None);
    }
}
