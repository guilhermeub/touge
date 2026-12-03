use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::schema::{
    CancelNotification, ContentBlock, Implementation, InitializeRequest, NewSessionRequest,
    PromptRequest, RequestPermissionOutcome, RequestPermissionRequest, RequestPermissionResponse,
    SelectedPermissionOutcome, SessionNotification, SessionUpdate, TextContent, ToolCallUpdate,
};
use agent_client_protocol::v1::{ConnectionTo, Responder};
use agent_client_protocol::{Agent, Client, ConnectTo, Error};
use serde::Deserialize;
use tokio::sync::mpsc::UnboundedReceiver;

use super::events::AgentEvent;

pub type Emit = Arc<dyn Fn(AgentEvent) + Send + Sync>;

/// What the user can ask of a running session.
#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Command {
    Prompt {
        text: String,
    },
    Cancel,
    #[serde(rename_all = "camelCase")]
    Answer {
        id: String,
        option_id: String,
    },
}

/// Permission requests the user has not answered yet.
#[derive(Default)]
struct Permissions {
    waiting: HashMap<String, Responder<RequestPermissionResponse>>,
    /// Set between a cancel and the next prompt. ACP requires requests that
    /// arrive in that window to be answered as cancelled.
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
pub async fn run(
    transport: impl ConnectTo<Client>,
    cwd: PathBuf,
    mut commands: UnboundedReceiver<Command>,
    emit: Emit,
) -> Result<(), Error> {
    let permissions = Arc::new(Mutex::new(Permissions::default()));
    Client
        .v1()
        .name("touge")
        .on_receive_notification(
            {
                let emit = emit.clone();
                async move |notification: SessionNotification, _cx| {
                    if let Some(event) = translate(notification.update) {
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
                    emit(AgentEvent::Permission {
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
                return Err(Error::invalid_request().data("The agent does not support ACP v1"));
            }
            let session = cx
                .send_request(NewSessionRequest::new(cwd))
                .block_task()
                .await?
                .session_id;
            emit(AgentEvent::Ready {
                agent: agent.agent_info.map(|info| info.title.unwrap_or(info.name)),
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
                                    Ok(response) => AgentEvent::TurnEnded {
                                        reason: response.stop_reason,
                                    },
                                    Err(error) => AgentEvent::TurnFailed {
                                        error: error.into(),
                                    },
                                });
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
            Ok(())
        })
        .await
}

/// Returns `None` for updates that M1 does not show.
fn translate(update: SessionUpdate) -> Option<AgentEvent> {
    match update {
        SessionUpdate::AgentMessageChunk(chunk) => match chunk.content {
            ContentBlock::Text(text) => Some(AgentEvent::Text {
                message_id: chunk.message_id.map(|id| id.to_string()),
                text: text.text,
            }),
            _ => None,
        },
        SessionUpdate::ToolCall(call) => Some(AgentEvent::Tool {
            tool: ToolCallUpdate::from(call).into(),
        }),
        SessionUpdate::ToolCallUpdate(update) => Some(AgentEvent::Tool {
            tool: update.into(),
        }),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use agent_client_protocol::v1::schema::{
        InitializeResponse, NewSessionResponse, PermissionOption, PermissionOptionKind,
        PromptResponse, StopReason, ToolCallUpdateFields,
    };
    use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};

    use super::*;

    /// Starts a session with an agent that asks for permission on every prompt.
    /// It refuses the turn unless the answer is "yes".
    fn start() -> (UnboundedSender<Command>, UnboundedReceiver<AgentEvent>) {
        let agent = Agent
            .v1()
            .on_receive_request(
                async |_: InitializeRequest, responder, _cx| {
                    responder.respond(InitializeResponse::new(ProtocolVersion::V1))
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
        tokio::spawn(run(agent, "/".into(), received, emit));
        (commands, emitted)
    }

    async fn prompt_until_permission(
        commands: &UnboundedSender<Command>,
        events: &mut UnboundedReceiver<AgentEvent>,
    ) -> String {
        let text = "hi".into();
        commands.send(Command::Prompt { text }).unwrap();
        loop {
            if let AgentEvent::Permission { id, .. } = events.recv().await.unwrap() {
                return id;
            }
        }
    }

    #[tokio::test]
    async fn sends_the_chosen_option_to_the_agent() {
        let (commands, mut events) = start();
        let id = prompt_until_permission(&commands, &mut events).await;

        let option_id = "yes".into();
        commands.send(Command::Answer { id, option_id }).unwrap();

        let reason = StopReason::EndTurn;
        assert_eq!(events.recv().await, Some(AgentEvent::TurnEnded { reason }));
    }

    #[tokio::test]
    async fn cancelling_answers_waiting_permissions() {
        let (commands, mut events) = start();
        prompt_until_permission(&commands, &mut events).await;

        commands.send(Command::Cancel).unwrap();

        let reason = StopReason::Cancelled;
        assert_eq!(events.recv().await, Some(AgentEvent::TurnEnded { reason }));
        // The next prompt can ask again.
        prompt_until_permission(&commands, &mut events).await;
    }
}
