use std::collections::BTreeMap;
use std::path::PathBuf;

use agent_client_protocol::v1::schema::{
    self, AvailableCommand, AvailableCommandInput, PermissionOption, PermissionOptionKind,
    PlanEntry, PlanEntryStatus, StopReason, ToolCallContent, ToolCallStatus, ToolCallUpdate,
    ToolKind,
};
use serde::{Deserialize, Serialize};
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
    /// One of the agent's plans, whole, as steps. Replaces the plan with this
    /// id, whatever it was. A plan without an id is the only one of an agent
    /// that does not name its plans, and replaces the one before it.
    Plan {
        #[serde(skip_serializing_if = "Option::is_none")]
        id: Option<String>,
        steps: Vec<PlanStep>,
    },
    /// One of the agent's plans, whole, as Markdown. Replaces the plan with
    /// this id, whatever it was.
    PlanText {
        id: String,
        text: String,
        /// The file in which the agent keeps the plan, if it says. Absolute.
        #[serde(skip_serializing_if = "Option::is_none")]
        path: Option<PathBuf>,
    },
    /// The agent gave up the plan with this id.
    PlanRemoved {
        id: String,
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
    /// The agent asks the user something and waits for `fields` to be filled
    /// in. `message` is in the agent's own words.
    Question {
        id: String,
        message: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        title: Option<String>,
        fields: Vec<Field>,
        /// The page that the agent asks the user to go to, instead of
        /// `fields`: what it asks for is given there and not to Touge. With
        /// `shown` false, an address that Touge does not open, as the agent
        /// wrote it.
        #[serde(skip_serializing_if = "Option::is_none")]
        link: Option<String>,
        /// Whether Touge can show the question. One that it cannot show is
        /// closed before it gets here, and waits for nothing.
        shown: bool,
    },
    /// The user answered a question, or it was answered for them when the
    /// turn was stopped.
    Replied {
        id: String,
        reply: Reply,
    },
    /// The agent says that what the user went to do at a question's link is
    /// done. An agent does not have to say so.
    Finished {
        id: String,
    },
    /// The user asked the agent to stop the turn. From a subagent: it stopped
    /// with work unfinished, and no longer waits for any answer.
    Cancelled,
    /// A session that the agent started to hand part of the work to: a new
    /// one, or changes to the known one with this id. The agent runs it.
    /// Touge only shows it.
    Subagent {
        session: String,
        /// `None` leaves the title as it was. `Some(None)` takes it away.
        #[serde(skip_serializing_if = "Option::is_none")]
        title: Option<Option<String>>,
        #[serde(skip_serializing_if = "Option::is_none")]
        description: Option<Option<String>>,
        /// `None` leaves the state as it was.
        #[serde(skip_serializing_if = "Option::is_none")]
        state: Option<Work>,
    },
    /// Something that happened in a subagent's session and not in the
    /// task's own. Never holds another `Child`: the session of a subagent's
    /// subagent comes with its own id.
    Child {
        session: String,
        event: Box<Event>,
    },
    /// A message between two sessions of the agent, whole: a new one, or
    /// changes to the known one with this id.
    Message {
        id: String,
        /// The session that wrote it. `None` when the agent does not say.
        #[serde(skip_serializing_if = "Option::is_none")]
        from: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        to: Option<String>,
        /// Replaces the pieces that came before. `None` leaves them.
        #[serde(skip_serializing_if = "Option::is_none")]
        text: Option<String>,
    },
    /// A piece of a message between two sessions.
    MessagePiece {
        id: String,
        text: String,
    },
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
    /// The event itself, or the one that happened in a subagent's session.
    pub fn inner(&self) -> &Event {
        match self {
            Event::Child { event, .. } => event,
            event => event,
        }
    }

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

/// One thing that a question of the agent asks for.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Field {
    /// The key of the value in the answer.
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub required: bool,
    #[serde(flatten)]
    pub kind: FieldKind,
}

/// What a field takes. A limit that is `None` is not set.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum FieldKind {
    #[serde(rename_all = "camelCase")]
    Text {
        min: Option<u32>,
        max: Option<u32>,
        /// "email", "uri", "date" or "dateTime".
        format: Option<&'static str>,
        default: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    Number {
        integer: bool,
        min: Option<f64>,
        max: Option<f64>,
        default: Option<f64>,
    },
    Toggle {
        default: Option<bool>,
    },
    /// One of `options`.
    Choice {
        options: Vec<Pick>,
        default: Option<String>,
    },
    /// Any of `options`, at least `min` and at most `max` of them.
    Choices {
        options: Vec<Pick>,
        min: Option<u64>,
        max: Option<u64>,
        default: Vec<String>,
    },
}

/// An option of a field. `title` is what the user reads.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Pick {
    pub value: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

impl Pick {
    fn plain(value: String) -> Self {
        Self {
            title: value.clone(),
            value,
            description: None,
        }
    }
}

impl From<schema::EnumOption> for Pick {
    fn from(option: schema::EnumOption) -> Self {
        Self {
            value: option.value,
            title: option.title,
            description: option.description,
        }
    }
}

/// The fields that a question's schema asks for, by name. `None` if one of
/// them is of a type that this version of Touge does not know: a form that
/// leaves out part of the question would get an answer to another question.
pub fn fields(schema: schema::ElicitationSchema) -> Option<Vec<Field>> {
    use schema::{ElicitationPropertySchema as Property, MultiSelectItems, StringFormat};
    let required = schema.required.unwrap_or_default();
    let field = |(name, property): (String, Property)| {
        let (title, description, kind) = match property {
            Property::String(text) => {
                let options = match (text.one_of, text.enum_values) {
                    (Some(options), _) => Some(options.into_iter().map(Into::into).collect()),
                    (None, Some(values)) => Some(values.into_iter().map(Pick::plain).collect()),
                    (None, None) => None,
                };
                let default = text.default;
                let kind = match options {
                    Some(options) => FieldKind::Choice { options, default },
                    None => FieldKind::Text {
                        min: text.min_length,
                        max: text.max_length,
                        format: text.format.and_then(|format| match format {
                            StringFormat::Email => Some("email"),
                            StringFormat::Uri => Some("uri"),
                            StringFormat::Date => Some("date"),
                            StringFormat::DateTime => Some("dateTime"),
                            // Only says what the text is. Not a reason to refuse it.
                            _ => None,
                        }),
                        default,
                    },
                };
                (text.title, text.description, kind)
            }
            Property::Number(number) => {
                let (min, max, default) = (number.minimum, number.maximum, number.default);
                let integer = false;
                let kind = FieldKind::Number {
                    integer,
                    min,
                    max,
                    default,
                };
                (number.title, number.description, kind)
            }
            Property::Integer(number) => {
                let float = |limit: Option<i64>| limit.map(|limit| limit as f64);
                let kind = FieldKind::Number {
                    integer: true,
                    min: float(number.minimum),
                    max: float(number.maximum),
                    default: float(number.default),
                };
                (number.title, number.description, kind)
            }
            Property::Boolean(toggle) => {
                let default = toggle.default;
                (
                    toggle.title,
                    toggle.description,
                    FieldKind::Toggle { default },
                )
            }
            Property::Array(list) => {
                let options = match list.items {
                    MultiSelectItems::String(items) => {
                        items.values.into_iter().map(Pick::plain).collect()
                    }
                    MultiSelectItems::Titled(items) => {
                        items.options.into_iter().map(Into::into).collect()
                    }
                    _ => return None,
                };
                let kind = FieldKind::Choices {
                    options,
                    min: list.min_items,
                    max: list.max_items,
                    default: list.default.unwrap_or_default(),
                };
                (list.title, list.description, kind)
            }
            _ => return None,
        };
        Some(Field {
            required: required.contains(&name),
            name,
            title,
            description,
            kind,
        })
    };
    schema.properties.into_iter().map(field).collect()
}

/// What the user did with a question of the agent.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum Reply {
    /// The values of the fields, by name. A field left empty has none.
    Accept { values: BTreeMap<String, Value> },
    /// The user agreed to go to the question's link. Says nothing of what
    /// they did there.
    Open,
    /// The user does not want to answer.
    Decline,
    /// Nobody answered: the turn was stopped, or the question was closed.
    Cancel,
}

impl From<Reply> for schema::ElicitationAction {
    fn from(reply: Reply) -> Self {
        use schema::ElicitationContentValue as Content;
        match reply {
            Reply::Accept { values } => {
                let content = values.into_iter().filter_map(|(name, value)| {
                    let value = match value {
                        Value::String(text) => Content::String(text),
                        Value::Bool(set) => Content::Boolean(set),
                        Value::Number(number) => match number.as_i64() {
                            Some(whole) => Content::Integer(whole),
                            None => Content::Number(number.as_f64()?),
                        },
                        Value::Array(items) => Content::StringArray(
                            items
                                .into_iter()
                                .filter_map(|item| item.as_str().map(str::to_owned))
                                .collect(),
                        ),
                        _ => return None,
                    };
                    Some((name, value))
                });
                Self::Accept(
                    schema::ElicitationAcceptAction::new()
                        .content(content.collect::<BTreeMap<_, _>>()),
                )
            }
            Reply::Open => Self::Accept(schema::ElicitationAcceptAction::new()),
            Reply::Decline => Self::Decline,
            Reply::Cancel => Self::Cancel,
        }
    }
}

/// What a subagent is doing, as the agent last said.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Work {
    Running,
    /// It waits for the user.
    RequiresAction,
    /// It ended its work.
    Done,
    /// It stopped before the end: cancelled, refused, failed or out of room.
    Halted,
    /// The agent does not say.
    Unknown,
}

impl From<schema::StateUpdate> for Work {
    fn from(state: schema::StateUpdate) -> Self {
        use schema::IdleStopReason;
        match state {
            schema::StateUpdate::Running(_) => Self::Running,
            schema::StateUpdate::RequiresAction(_) => Self::RequiresAction,
            schema::StateUpdate::Idle(idle) => match idle.stop_reason {
                None | Some(IdleStopReason::EndTurn) => Self::Done,
                Some(_) => Self::Halted,
            },
            _ => Self::Unknown,
        }
    }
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
