//! Decides when a task is worth interrupting the user for. See ADR 0012.

use serde::Serialize;

use crate::agent::events::Event;
use crate::tasks::Status;

/// Something that the screen tells the user about, as a notification or by
/// opening the task. The screen writes the text, because it has the language.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Notice {
    pub task: i64,
    /// The task's title.
    pub title: String,
    pub kind: Kind,
    /// The agent's own words: for what it wants to do, with `Kind::Permission`,
    /// or for what it asks, with `Kind::Question`.
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    /// The agent waits for a permission.
    Permission,
    /// The agent waits for an answer to a question.
    Question,
    /// The agent finished its turn, and the task can be reviewed.
    Ready,
    /// The agent failed or is gone.
    Stopped,
    /// The tests that ran after the turn failed.
    TestsFailed,
    /// The user clicked a notification of the task.
    Open,
}

/// What `event` is worth telling, if anything. `before` is the task's status
/// until the event. Nothing that the user did themself is told: stopping a
/// turn, answering, closing Touge.
pub fn kind(before: Status, event: &Event) -> Option<(Kind, Option<String>)> {
    use agent_client_protocol::v1::schema::StopReason;
    match event {
        // Only what a subagent waits for from the user is worth telling.
        Event::Child { event, .. } => match **event {
            Event::Permission { .. } | Event::Question { .. } => kind(before, event),
            _ => None,
        },
        Event::Permission { tool, .. } => Some((Kind::Permission, tool.title.clone())),
        Event::Question {
            message,
            shown: true,
            ..
        } => Some((Kind::Question, Some(message.clone()))),
        Event::TurnEnded {
            reason: StopReason::EndTurn,
        } if before != Status::Review => Some((Kind::Ready, None)),
        // The agent gave up for a reason of its own, such as a limit.
        Event::TurnEnded { reason }
            if !matches!(reason, StopReason::EndTurn | StopReason::Cancelled) =>
        {
            Some((Kind::Stopped, None))
        }
        Event::TurnFailed { .. } | Event::Stopped { .. } => Some((Kind::Stopped, None)),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use agent_client_protocol::v1::schema::StopReason;

    use super::*;
    use crate::agent::events::Tool;
    use crate::error::Error;

    fn ended(reason: StopReason) -> Event {
        Event::TurnEnded { reason }
    }

    #[test]
    fn tells_what_needs_the_user_and_nothing_they_did() {
        let permission = Event::Permission {
            id: "p".into(),
            tool: Tool::titled("t", "rm -rf build"),
            options: Vec::new(),
        };
        let told = kind(Status::Running, &permission);
        assert_eq!(told, Some((Kind::Permission, Some("rm -rf build".into()))));
        // A second request of the same turn is told too.
        assert!(kind(Status::Approval, &permission).is_some());

        let question = |shown| Event::Question {
            id: "q1".into(),
            message: "Which database?".into(),
            title: None,
            fields: Vec::new(),
            link: None,
            shown,
        };
        let told = kind(Status::Running, &question(true));
        assert_eq!(told, Some((Kind::Question, Some("Which database?".into()))));
        // One that Touge closed by itself waits for nothing.
        assert_eq!(kind(Status::Running, &question(false)), None);

        // What a subagent waits for is told like the task's own. What it
        // says or does is not.
        let child = |event| Event::Child {
            session: "c1".into(),
            event: Box::new(event),
        };
        let told = kind(Status::Running, &child(question(true)));
        assert_eq!(told, Some((Kind::Question, Some("Which database?".into()))));
        assert!(kind(Status::Running, &child(permission.clone())).is_some());
        assert_eq!(kind(Status::Running, &child(Event::Cancelled)), None);

        let ready = kind(Status::Running, &ended(StopReason::EndTurn));
        assert_eq!(ready, Some((Kind::Ready, None)));
        assert_eq!(kind(Status::Review, &ended(StopReason::EndTurn)), None);
        let limit = kind(Status::Running, &ended(StopReason::MaxTokens));
        assert_eq!(limit, Some((Kind::Stopped, None)));
        let error = Error::Agent("gone".into());
        let failed = Event::TurnFailed {
            error: error.clone(),
        };
        assert_eq!(kind(Status::Running, &failed), Some((Kind::Stopped, None)));
        let stopped = Event::Stopped { error };
        assert_eq!(kind(Status::Running, &stopped), Some((Kind::Stopped, None)));

        for own in [
            ended(StopReason::Cancelled),
            Event::Cancelled,
            Event::Interrupted,
            Event::Answered { id: "p".into() },
            Event::Prompt {
                text: "go".into(),
                files: Vec::new(),
                images: Vec::new(),
            },
        ] {
            assert_eq!(kind(Status::Running, &own), None, "{own:?}");
        }
    }
}
