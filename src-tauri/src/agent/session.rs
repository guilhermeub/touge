use std::path::PathBuf;
use std::sync::Arc;

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::v1::schema::{Implementation, InitializeRequest, NewSessionRequest};
use agent_client_protocol::{Agent, Client, ConnectTo, Error};

use super::events::AgentEvent;

pub type Emit = Arc<dyn Fn(AgentEvent) + Send + Sync>;

/// Runs one ACP session in `cwd` until the connection fails.
pub async fn run(transport: impl ConnectTo<Client>, cwd: PathBuf, emit: Emit) -> Result<(), Error> {
    Client
        .v1()
        .name("touge")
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
            cx.send_request(NewSessionRequest::new(cwd))
                .block_task()
                .await?;
            emit(AgentEvent::Ready {
                agent: agent.agent_info.map(|info| info.title.unwrap_or(info.name)),
            });
            std::future::pending().await
        })
        .await
}
