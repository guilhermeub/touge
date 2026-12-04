use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::schema::{
    CancelNotification, ContentBlock, Implementation, InitializeRequest, NewSessionRequest,
    PromptRequest, RequestPermissionOutcome, RequestPermissionRequest, RequestPermissionResponse,
    ResumeSessionRequest, SelectedPermissionOutcome, SessionId, SessionNotification, SessionUpdate,
    TextContent, ToolCallUpdate,
};
use agent_client_protocol::v1::{ConnectionTo, Responder};
use agent_client_protocol::{Agent, Client, ConnectTo, Error, ErrorCode};
use tokio::sync::mpsc::UnboundedReceiver;

use super::events::Event;
use crate::error;
use crate::review::{Comment, Hunk};
use crate::summary;

pub type Emit = Arc<dyn Fn(Event) + Send + Sync>;

/// What the user can ask of a running session.
#[derive(Debug)]
pub enum Command {
    Prompt {
        text: String,
    },
    /// Asks for a summary of these changes, outside the conversation.
    /// Also asks what the agent did about these comments. Either may be empty.
    Summarize {
        hunks: Vec<Hunk>,
        comments: Vec<Comment>,
    },
    Cancel,
    Answer {
        id: String,
        option_id: String,
    },
}

/// Permission requests the user has not answered yet.
#[derive(Default)]
struct Permissions {
    waiting: HashMap<String, Responder<RequestPermissionResponse>>,
    /// Set between a cancel and the next prompt, because ACP requires requests
    /// that arrive in that window to be answered as cancelled. Also set during
    /// summaries, which do not need any tools.
    cancelled: bool,
}

impl Permissions {
    fn cancel(&mut self) -> Result<(), Error> {
        self.cancelled = true;
        for (_, responder) in self.waiting.drain() {
            responder.respond(RequestPermissionResponse::new(
                RequestPermissionOutcome::Cancelled,
            ))?;
        }
        Ok(())
    }
}

/// Runs one ACP session in `cwd` until the connection fails or `commands` closes.
/// Continues the session `previous` if the agent still can.
pub async fn run(
    transport: impl ConnectTo<Client>,
    cwd: PathBuf,
    previous: Option<String>,
    mut commands: UnboundedReceiver<Command>,
    emit: Emit,
) -> error::Result<()> {
    let permissions = Arc::new(Mutex::new(Permissions::default()));
    // The text of the summary that the agent is writing, if it is.
    let summary = Arc::new(Mutex::new(None::<String>));
    Client
        .v1()
        .name("touge")
        .on_receive_notification(
            {
                let emit = emit.clone();
                let summary = summary.clone();
                async move |notification: SessionNotification, _cx| {
                    let event = translate(notification.update);
                    if let Some(Event::Text { text, .. }) = &event
                        && let Some(summary) = summary.lock().unwrap().as_mut()
                    {
                        summary.push_str(text);
                    } else if let Some(event) = event {
                        emit(event);
                    }
                    Ok(())
                }
            },
            agent_client_protocol::on_receive_notification!(),
        )
        .on_receive_request(
            {
                let emit = emit.clone();
                let permissions = permissions.clone();
                // Only stores the responder: waiting here would block the connection.
                async move |request: RequestPermissionRequest, responder, _cx| {
                    let id = request.tool_call.tool_call_id.to_string();
                    {
                        let mut permissions = permissions.lock().unwrap();
                        permissions.waiting.insert(id.clone(), responder);
                        if permissions.cancelled {
                            return permissions.cancel();
                        }
                    }
                    emit(Event::Permission {
                        id,
                        tool: request.tool_call.into(),
                        options: request.options.into_iter().map(Into::into).collect(),
                    });
                    Ok(())
                }
            },
            agent_client_protocol::on_receive_request!(),
        )
        .connect_with(transport, async move |cx: ConnectionTo<Agent>| {
            // No file system or terminal capabilities: the agent uses its own tools.
            let info = Implementation::new("touge", env!("CARGO_PKG_VERSION"));
            let agent = cx
                .send_request(InitializeRequest::new(ProtocolVersion::V1).client_info(info))
                .block_task()
                .await?;
            if agent.protocol_version != ProtocolVersion::V1 {
                return Ok(Err(error::Error::UnsupportedAgent));
            }
            let can_resume = agent
                .agent_capabilities
                .session_capabilities
                .resume
                .is_some();
            let mut resumed = None;
            if let Some(id) = previous.clone().filter(|_| can_resume) {
                let request = ResumeSessionRequest::new(id.clone(), cwd.clone());
                match cx.send_request(request).block_task().await {
                    Ok(_) => resumed = Some(id.into()),
                    Err(error) if error.code == ErrorCode::AUTH_REQUIRED => return Err(error),
                    // The agent no longer has the session.
                    Err(_) => {}
                }
            }
            let forgot = previous.is_some() && resumed.is_none();
            let session: SessionId = match resumed {
                Some(session) => session,
                None => {
                    cx.send_request(NewSessionRequest::new(cwd))
                        .block_task()
                        .await?
                        .session_id
                }
            };
            emit(Event::Ready {
                agent: agent.agent_info.map(|info| info.title.unwrap_or(info.name)),
                session: session.to_string(),
                forgot,
            });

            while let Some(command) = commands.recv().await {
                match command {
                    Command::Prompt { text } => {
                        permissions.lock().unwrap().cancelled = false;
                        let prompt = vec![ContentBlock::Text(TextContent::new(text))];
                        let emit = emit.clone();
                        // The ordered callback runs after every update of the turn.
                        cx.prepare_request(PromptRequest::new(session.clone(), prompt))
                            .on_receiving_result(async move |result| {
                                emit(match result {
                                    Ok(response) => Event::TurnEnded {
                                        reason: response.stop_reason,
                                    },
                                    Err(error) => Event::TurnFailed {
                                        error: error.into(),
                                    },
                                });
                                Ok(())
                            })?;
                    }
                    Command::Summarize { hunks, comments } => {
                        permissions.lock().unwrap().cancelled = true;
                        *summary.lock().unwrap() = Some(String::new());
                        let request = ContentBlock::Text(TextContent::new(summary::request(
                            &hunks, &comments,
                        )));
                        let emit = emit.clone();
                        let summary = summary.clone();
                        cx.prepare_request(PromptRequest::new(session.clone(), vec![request]))
                            .on_receiving_result(async move |_| {
                                let reply = summary.lock().unwrap().take().unwrap_or_default();
                                if !comments.is_empty() {
                                    let replies = summary::parse_replies(&reply, &comments);
                                    let last = hunks.is_empty();
                                    emit(Event::Replies { replies, last });
                                }
                                // A summary of nothing would replace the last one.
                                if !hunks.is_empty() || comments.is_empty() {
                                    let summary = summary::parse(&reply, &hunks);
                                    emit(Event::Summary { summary });
                                }
                                Ok(())
                            })?;
                    }
                    Command::Cancel => {
                        cx.send_notification(CancelNotification::new(session.clone()))?;
                        permissions.lock().unwrap().cancel()?;
                    }
                    Command::Answer { id, option_id } => {
                        let responder = permissions.lock().unwrap().waiting.remove(&id);
                        if let Some(responder) = responder {
                            let choice = SelectedPermissionOutcome::new(option_id);
                            responder.respond(RequestPermissionResponse::new(
                                RequestPermissionOutcome::Selected(choice),
                            ))?;
                        }
                    }
                }
            }
            Ok(Ok(()))
        })
        .await?
}

/// Returns `None` for updates that Touge does not show.
fn translate(update: SessionUpdate) -> Option<Event> {
    match update {
        SessionUpdate::AgentMessageChunk(chunk) => match chunk.content {
            ContentBlock::Text(text) => Some(Event::Text {
                message_id: chunk.message_id.map(|id| id.to_string()),
                text: text.text,
            }),
            _ => None,
        },
        SessionUpdate::ToolCall(call) => Some(Event::Tool {
            tool: ToolCallUpdate::from(call).into(),
        }),
        SessionUpdate::ToolCallUpdate(update) => Some(Event::Tool {
            tool: update.into(),
        }),
        SessionUpdate::Plan(plan) => Some(Event::Plan {
            steps: plan.entries.into_iter().map(Into::into).collect(),
        }),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use agent_client_protocol::v1::schema::{
        AgentCapabilities, InitializeResponse, NewSessionResponse, PermissionOption,
        PermissionOptionKind, PromptResponse, ResumeSessionResponse, SessionCapabilities,
        SessionResumeCapabilities, StopReason, ToolCallUpdateFields,
    };
    use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};

    use super::*;

    /// Starts a session with an agent that asks for permission on every prompt.
    /// It refuses the turn unless the answer is "yes". It can resume session "old".
    fn start(previous: Option<&str>) -> (UnboundedSender<Command>, UnboundedReceiver<Event>) {
        let agent = Agent
            .v1()
            .on_receive_request(
                async |_: InitializeRequest, responder, _cx| {
                    let resume =
                        SessionCapabilities::new().resume(SessionResumeCapabilities::new());
                    let capabilities = AgentCapabilities::new().session_capabilities(resume);
                    responder.respond(
                        InitializeResponse::new(ProtocolVersion::V1)
                            .agent_capabilities(capabilities),
                    )
                },
                agent_client_protocol::on_receive_request!(),
            )
            .on_receive_request(
                async |request: ResumeSessionRequest, responder, _cx| {
                    if request.session_id.to_string() == "old" {
                        responder.respond(ResumeSessionResponse::new())
                    } else {
                        responder.respond_with_error(Error::invalid_params())
                    }
                },
                agent_client_protocol::on_receive_request!(),
            )
            .on_receive_request(
                async |_: NewSessionRequest, responder, _cx| {
                    responder.respond(NewSessionResponse::new("s1"))
                },
                agent_client_protocol::on_receive_request!(),
            )
            .on_receive_request(
                async |prompt: PromptRequest, responder, cx: ConnectionTo<Client>| {
                    let permission = RequestPermissionRequest::new(
                        prompt.session_id,
                        ToolCallUpdate::new("t1", ToolCallUpdateFields::new()),
                        vec![PermissionOption::new(
                            "yes",
                            "Allow",
                            PermissionOptionKind::AllowOnce,
                        )],
                    );
                    cx.clone().spawn(async move {
                        let answer = cx.send_request(permission).block_task().await?;
                        responder.respond(PromptResponse::new(match answer.outcome {
                            RequestPermissionOutcome::Selected(choice)
                                if choice.option_id.to_string() == "yes" =>
                            {
                                StopReason::EndTurn
                            }
                            RequestPermissionOutcome::Cancelled => StopReason::Cancelled,
                            _ => StopReason::Refusal,
                        }))
                    })
                },
                agent_client_protocol::on_receive_request!(),
            );

        let (commands, received) = unbounded_channel();
        let (events, emitted) = unbounded_channel();
        let emit: Emit = Arc::new(move |event| drop(events.send(event)));
        tokio::spawn(run(
            agent,
            "/".into(),
            previous.map(Into::into),
            received,
            emit,
        ));
        (commands, emitted)
    }

    async fn prompt_until_permission(
        commands: &UnboundedSender<Command>,
        events: &mut UnboundedReceiver<Event>,
    ) -> String {
        let text = "hi".into();
        commands.send(Command::Prompt { text }).unwrap();
        loop {
            if let Event::Permission { id, .. } = events.recv().await.unwrap() {
                return id;
            }
        }
    }

    #[tokio::test]
    async fn sends_the_chosen_option_to_the_agent() {
        let (commands, mut events) = start(None);
        let id = prompt_until_permission(&commands, &mut events).await;

        let option_id = "yes".into();
        commands.send(Command::Answer { id, option_id }).unwrap();

        let reason = StopReason::EndTurn;
        assert_eq!(events.recv().await, Some(Event::TurnEnded { reason }));
    }

    #[tokio::test]
    async fn cancelling_answers_waiting_permissions() {
        let (commands, mut events) = start(None);
        prompt_until_permission(&commands, &mut events).await;

        commands.send(Command::Cancel).unwrap();

        let reason = StopReason::Cancelled;
        assert_eq!(events.recv().await, Some(Event::TurnEnded { reason }));
        // The next prompt can ask again.
        prompt_until_permission(&commands, &mut events).await;
    }

    #[tokio::test]
    async fn summaries_do_not_ask_the_user_for_permission() {
        let (commands, mut events) = start(None);
        assert!(matches!(events.recv().await, Some(Event::Ready { .. })));

        let hunks = Vec::new();
        let comments = Vec::new();
        commands
            .send(Command::Summarize { hunks, comments })
            .unwrap();

        let summary = None;
        assert_eq!(events.recv().await, Some(Event::Summary { summary }));
        // The next prompt can ask again.
        prompt_until_permission(&commands, &mut events).await;
    }

    #[tokio::test]
    async fn resumes_the_previous_session_or_starts_a_new_one() {
        for (previous, expected) in [
            (None, ("s1", false)),
            (Some("old"), ("old", false)),
            (Some("lost"), ("s1", true)),
        ] {
            let (_commands, mut events) = start(previous);
            let Some(Event::Ready {
                session, forgot, ..
            }) = events.recv().await
            else {
                panic!("the session did not start");
            };
            assert_eq!((session.as_str(), forgot), expected);
        }
    }
}
