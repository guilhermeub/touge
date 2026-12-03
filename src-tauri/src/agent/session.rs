use std::path::PathBuf;
use std::sync::Arc;

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::v1::schema::{
    CancelNotification, ContentBlock, Implementation, InitializeRequest, NewSessionRequest,
    PromptRequest, SessionNotification, SessionUpdate, TextContent,
};
use agent_client_protocol::{Agent, Client, ConnectTo, Error};
use serde::Deserialize;
use tokio::sync::mpsc::UnboundedReceiver;

use super::events::AgentEvent;

pub type Emit = Arc<dyn Fn(AgentEvent) + Send + Sync>;

/// What the user can ask of a running session.
#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Command {
    Prompt { text: String },
    Cancel,
}

/// Runs one ACP session in `cwd` until the connection fails or `commands` closes.
pub async fn run(
    transport: impl ConnectTo<Client>,
    cwd: PathBuf,
    mut commands: UnboundedReceiver<Command>,
    emit: Emit,
) -> Result<(), Error> {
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
        _ => None,
    }
}
