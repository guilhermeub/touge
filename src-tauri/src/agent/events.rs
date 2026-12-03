use agent_client_protocol::v1::schema::StopReason;
use serde::Serialize;

use crate::error::Error;

/// What the UI needs to know about the agent. These are Touge's own types, so
/// that a change of ACP version stays inside this module's siblings.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum AgentEvent {
    Ready {
        agent: Option<String>,
    },
    /// A piece of the agent's reply.
    Text {
        message_id: Option<String>,
        text: String,
    },
    TurnEnded {
        reason: StopReason,
    },
    /// The turn failed, but the session can go on.
    TurnFailed {
        error: Error,
    },
    /// The agent is gone and the session cannot continue.
    Stopped {
        error: Error,
    },
}
