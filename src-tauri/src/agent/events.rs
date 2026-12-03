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
    /// The agent is gone and the session cannot continue.
    Stopped {
        error: Error,
    },
}
