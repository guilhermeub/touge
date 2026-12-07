use std::collections::HashMap;
use std::fmt::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use agent_client_protocol::schema::MaybeUndefined;
use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::schema::{
    CancelNotification, ClientCapabilities, ClientSessionCapabilities, CompactionCapabilities,
    CompleteElicitationNotification, ContentBlock, CreateElicitationRequest,
    CreateElicitationResponse, ElicitationAction, ElicitationCapabilities,
    ElicitationFormCapabilities, ElicitationMode, ElicitationScope, ElicitationUrlCapabilities,
    IdleStopReason, ImageContent, Implementation, InitializeRequest, NewSessionRequest,
    NoticeCapabilities, PlanCapabilities, PlanUpdateContent, PromptRequest,
    RequestPermissionOutcome, RequestPermissionRequest, RequestPermissionResponse, ResourceLink,
    ResumeSessionRequest, SelectedPermissionOutcome, SessionConfigId, SessionConfigKind,
    SessionConfigOption, SessionConfigOptionCategory, SessionConfigSelectOption,
    SessionConfigSelectOptions, SessionId, SessionModeState, SessionNotification, SessionUpdate,
    SetSessionConfigOptionRequest, SetSessionModeRequest, StateUpdate, SubagentCapabilities,
    TextContent, ToolCallUpdate,
};
use agent_client_protocol::v1::{ConnectionTo, Responder};
use agent_client_protocol::{Agent, Client, ConnectTo, Error, ErrorCode};
use tokio::sync::mpsc::UnboundedReceiver;

use super::events::{self, Cost, Event, Mode, Reply, Setting, SettingValue, Work};
use crate::error;
use crate::images::Picture;
use crate::link;
use crate::review::{Comment, Hunk};
use crate::summary;

pub type Emit = Arc<dyn Fn(Event) + Send + Sync>;

/// What the user can ask of a running session.
#[derive(Debug)]
pub enum Command {
    Prompt {
        text: String,
        /// The files that the message points the agent to.
        files: Vec<PathBuf>,
        /// The images that go with the message.
        images: Vec<Picture>,
        /// The mode to work in from this message on. `None` keeps the agent's.
        mode: Option<String>,
        /// Settings to change before the message, each with its new value.
        settings: Vec<(String, String)>,
    },
    /// Changes how the agent works, to one of the modes that it offers.
    Mode {
        id: String,
    },
    /// Changes one of the agent's settings to one of its values.
    Set {
        setting: String,
        value: String,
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
    /// Answers the question with this id.
    Reply {
        id: String,
        reply: Reply,
    },
}

/// Permission requests the user has not answered yet.
#[derive(Default)]
struct Permissions {
    waiting: HashMap<String, Responder<RequestPermissionResponse>>,
    /// Questions of the agent that the user has not answered yet. The
    /// protocol gives a question no id, so each gets the next number.
    asking: HashMap<String, Responder<CreateElicitationResponse>>,
    asked: u64,
    /// The subagent's session that each request and question of a subagent
    /// came from, by the request's id. Those of the task's own session are
    /// not here.
    owners: HashMap<String, String>,
    /// The questions that send the user to a page, by the id that the agent
    /// gave each: the question's own id and the subagent that asked, if one
    /// did. Kept after the answer, until the agent says that it is done.
    links: HashMap<String, (String, Option<String>)>,
    /// Set between a cancel and the next prompt, because ACP requires requests
    /// that arrive in that window to be answered as cancelled. Also set during
    /// summaries, which do not need any tools.
    cancelled: bool,
}

impl Permissions {
    /// Answers what the task's own session waits for as cancelled. ACP
    /// leaves what a subagent waits for until the subagent itself stops.
    fn cancel(&mut self) -> Result<(), Error> {
        self.cancelled = true;
        self.close_if(|owner| owner.is_none()).map(|_| ())
    }

    /// Answers what the subagent `session` waits for as cancelled. Returns
    /// whether it waited for anything.
    fn close(&mut self, session: &str) -> Result<bool, Error> {
        let closed = self.close_if(|owner| owner.is_some_and(|owner| owner == session))?;
        self.owners.retain(|_, owner| owner != session);
        Ok(closed)
    }

    /// `closes` gets the subagent that a request came from, if from one.
    fn close_if(&mut self, closes: impl Fn(Option<&String>) -> bool) -> Result<bool, Error> {
        let Self {
            waiting,
            asking,
            owners,
            links,
            ..
        } = self;
        let mut closed = false;
        for (_, responder) in waiting.extract_if(|id, _| closes(owners.get(id))) {
            closed = true;
            responder.respond(RequestPermissionResponse::new(
                RequestPermissionOutcome::Cancelled,
            ))?;
        }
        for (id, responder) in asking.extract_if(|id, _| closes(owners.get(id))) {
            closed = true;
            links.retain(|_, (question, _)| *question != id);
            responder.respond(CreateElicitationResponse::new(ElicitationAction::Cancel))?;
        }
        Ok(closed)
    }
}

/// The id of the task's own session, once the agent gave it.
type Main = Arc<Mutex<Option<SessionId>>>;

/// The session's id if it is a subagent's, and not the task's own.
fn child(main: &Main, session: &SessionId) -> Option<String> {
    let main = main.lock().unwrap();
    let other = main.as_ref().is_some_and(|main| main != session);
    other.then(|| session.to_string())
}

/// Says that `event` happened in the subagent's session, if in one.
fn within(child: Option<String>, event: Event) -> Event {
    match child {
        Some(session) => Event::Child {
            session,
            event: Box::new(event),
        },
        None => event,
    }
}

/// A question with a link that Touge does not open. It waits for nothing.
/// The link is kept as the agent wrote it, to be read and never opened.
fn unshown(permissions: &Mutex<Permissions>, message: String, link: String) -> Event {
    let mut permissions = permissions.lock().unwrap();
    permissions.asked += 1;
    Event::Question {
        id: format!("q{}", permissions.asked),
        message,
        title: None,
        fields: Vec::new(),
        link: Some(link),
        shown: false,
    }
}

/// How the session's mode is changed. ACP has two ways, and the docs ask
/// clients to prefer the newer one when the agent gives both.
#[derive(Clone)]
enum Via {
    /// `session/set_config_option`, on the option with this id.
    Option(SessionConfigId),
    /// `session/set_mode`, which a later version of ACP removes.
    Mode,
}

/// The modes that the agent offers and the one it is in.
struct Modes {
    via: Via,
    modes: Vec<Mode>,
    current: String,
}

impl Modes {
    /// Reads them from a session's setup. Only a select in the "mode" category
    /// counts among the options: the others choose models and the like.
    fn of(
        options: Option<Vec<SessionConfigOption>>,
        state: Option<SessionModeState>,
    ) -> Option<Self> {
        Self::of_options(options.unwrap_or_default()).or_else(|| {
            let state = state?;
            let mode = |mode: agent_client_protocol::v1::schema::SessionMode| Mode {
                id: mode.id.0.to_string(),
                name: mode.name,
                description: mode.description,
            };
            Some(Self {
                via: Via::Mode,
                modes: state.available_modes.into_iter().map(mode).collect(),
                current: state.current_mode_id.0.to_string(),
            })
        })
    }

    fn of_options(options: Vec<SessionConfigOption>) -> Option<Self> {
        options.into_iter().find_map(|option| {
            let (SessionConfigKind::Select(select), Some(SessionConfigOptionCategory::Mode)) =
                (option.kind, option.category)
            else {
                return None;
            };
            let values = match select.options {
                SessionConfigSelectOptions::Ungrouped(values) => values,
                SessionConfigSelectOptions::Grouped(groups) => {
                    groups.into_iter().flat_map(|group| group.options).collect()
                }
                _ => return None,
            };
            let mode = |value: agent_client_protocol::v1::schema::SessionConfigSelectOption| Mode {
                id: value.value.0.to_string(),
                name: value.name,
                description: value.description,
            };
            Some(Self {
                via: Via::Option(option.id),
                modes: values.into_iter().map(mode).collect(),
                current: select.current_value.0.to_string(),
            })
        })
    }
}

/// What the screen is told about the session's modes.
fn modes_event(modes: &Option<Modes>) -> Event {
    match modes {
        Some(Modes { modes, current, .. }) => Event::Modes {
            modes: modes.clone(),
            current: current.clone(),
        },
        None => Event::Modes {
            modes: Vec::new(),
            current: String::new(),
        },
    }
}

/// The settings among a session's options: the selects that choose a model,
/// something of the model, how much the agent thinks or how fast it answers,
/// in the agent's order. The mode has its own list, and an option of a kind
/// that Touge does not know is left as the agent has it.
fn settings_of(options: &[SessionConfigOption]) -> Vec<Setting> {
    let shown = |category: &SessionConfigOptionCategory| match category {
        SessionConfigOptionCategory::Model
        | SessionConfigOptionCategory::ModelConfig
        | SessionConfigOptionCategory::ThoughtLevel => true,
        // The crate still keeps this category behind an unstable feature.
        SessionConfigOptionCategory::Other(name) => name == "speed",
        _ => false,
    };
    let value = |value: &SessionConfigSelectOption, group: Option<&str>| SettingValue {
        id: value.value.0.to_string(),
        name: value.name.clone(),
        description: value.description.clone(),
        group: group.map(Into::into),
    };
    let setting = |option: &SessionConfigOption| {
        let SessionConfigKind::Select(select) = &option.kind else {
            return None;
        };
        if !option.category.as_ref().is_some_and(shown) {
            return None;
        }
        let values = match &select.options {
            SessionConfigSelectOptions::Ungrouped(values) => {
                values.iter().map(|each| value(each, None)).collect()
            }
            SessionConfigSelectOptions::Grouped(groups) => groups
                .iter()
                .flat_map(|group| {
                    let name = group.name.as_str();
                    group.options.iter().map(move |each| (each, name))
                })
                .map(|(each, name)| value(each, Some(name)))
                .collect(),
            _ => return None,
        };
        Some(Setting {
            id: option.id.0.to_string(),
            name: option.name.clone(),
            description: option.description.clone(),
            current: select.current_value.0.to_string(),
            values,
        })
    };
    options.iter().filter_map(setting).collect()
}

/// What a session knows of the lists that the agent offers.
#[derive(Default)]
struct Offered {
    modes: Option<Modes>,
    settings: Vec<Setting>,
}

impl Offered {
    fn of(options: Option<Vec<SessionConfigOption>>, state: Option<SessionModeState>) -> Self {
        let settings = settings_of(options.as_deref().unwrap_or_default());
        let modes = Modes::of(options, state);
        Self { modes, settings }
    }

    /// Takes the agent's whole list of options, which it sends when any
    /// changes, and tells the screen.
    fn replace(&mut self, options: Vec<SessionConfigOption>, emit: &Emit) {
        let settings = settings_of(&options);
        if settings != self.settings {
            self.settings = settings.clone();
            emit(Event::Settings { settings });
        }
        // An agent that is asked the older way says so the older way.
        if !matches!(&self.modes, Some(known) if matches!(known.via, Via::Mode)) {
            self.modes = Modes::of_options(options);
        }
        emit(modes_event(&self.modes));
    }
}

/// The `file:` address of `path`, which must be absolute.
fn file_uri(path: &Path) -> String {
    let path = path.to_string_lossy().replace('\\', "/");
    let mut uri = String::from("file://");
    // A Windows path starts with its drive.
    if !path.starts_with('/') {
        uri.push('/');
    }
    for byte in path.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' | b'/' | b':' => {
                uri.push(byte as char)
            }
            _ => write!(uri, "%{byte:02X}").expect("writing to a string"),
        }
    }
    uri
}

/// A message for the agent: its text, its images, then a link to each of
/// `files`. Links, which every agent takes, and not the files' text.
fn blocks(text: String, images: Vec<Picture>, files: &[PathBuf]) -> Vec<ContentBlock> {
    let images = images
        .into_iter()
        .map(|image| ContentBlock::Image(ImageContent::new(image.data, image.mime)));
    let links = files.iter().map(|file| {
        let name = file.file_name().unwrap_or_default().to_string_lossy();
        ContentBlock::ResourceLink(ResourceLink::new(name, file_uri(file)))
    });
    let text = ContentBlock::Text(TextContent::new(text));
    std::iter::once(text).chain(images).chain(links).collect()
}

/// Asks the agent to work in the mode `id`, if it offers it and is in another.
fn set_mode(
    cx: &ConnectionTo<Agent>,
    session: &SessionId,
    offered: &Arc<Mutex<Offered>>,
    id: String,
    emit: &Emit,
) -> Result<(), Error> {
    let via = match offered.lock().unwrap().modes.as_ref() {
        Some(known) if known.current != id && known.modes.iter().any(|mode| mode.id == id) => {
            known.via.clone()
        }
        _ => return Ok(()),
    };
    match via {
        Via::Option(option) => set_option(cx, session, offered, option, id, emit),
        Via::Mode => {
            let (offered, emit) = (offered.clone(), emit.clone());
            cx.prepare_request(SetSessionModeRequest::new(session.clone(), id.clone()))
                .on_receiving_result(async move |result| {
                    if result.is_ok() {
                        let mut offered = offered.lock().unwrap();
                        if let Some(known) = offered.modes.as_mut() {
                            known.current = id;
                        }
                        emit(modes_event(&offered.modes));
                    }
                    Ok(())
                })
        }
    }
}

/// Asks the agent to set `setting` to `value`, if it offers both and the
/// setting has another value.
fn set_setting(
    cx: &ConnectionTo<Agent>,
    session: &SessionId,
    offered: &Arc<Mutex<Offered>>,
    (setting, value): (String, String),
    emit: &Emit,
) -> Result<(), Error> {
    let known = offered.lock().unwrap().settings.iter().any(|known| {
        known.id == setting
            && known.current != value
            && known.values.iter().any(|known| known.id == value)
    });
    match known {
        true => set_option(cx, session, offered, setting.into(), value, emit),
        false => Ok(()),
    }
}

fn set_option(
    cx: &ConnectionTo<Agent>,
    session: &SessionId,
    offered: &Arc<Mutex<Offered>>,
    option: SessionConfigId,
    value: String,
    emit: &Emit,
) -> Result<(), Error> {
    let (offered, emit) = (offered.clone(), emit.clone());
    let request = SetSessionConfigOptionRequest::new(session.clone(), option, value.as_str());
    cx.prepare_request(request)
        .on_receiving_result(async move |result| {
            // The answer has every option, because one may change another.
            if let Ok(response) = result {
                let mut offered = offered.lock().unwrap();
                offered.replace(response.config_options, &emit);
            }
            Ok(())
        })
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
    let offered = Arc::new(Mutex::new(Offered::default()));
    let main = Main::default();
    Client
        .v1()
        .name("touge")
        .on_receive_notification(
            {
                let emit = emit.clone();
                let summary = summary.clone();
                let offered = offered.clone();
                let permissions = permissions.clone();
                let main = main.clone();
                async move |notification: SessionNotification, _cx| {
                    let child = child(&main, &notification.session_id);
                    // A subagent that ended its work waits for nothing more.
                    let ended = match &notification.update {
                        SessionUpdate::SubagentUpdate(update) => match &update.state {
                            MaybeUndefined::Value(StateUpdate::Idle(idle)) => Some((
                                update.session_id.to_string(),
                                idle.stop_reason == Some(IdleStopReason::Cancelled),
                            )),
                            _ => None,
                        },
                        _ => None,
                    };
                    let event = match notification.update {
                        // What a subagent's session offers is not the user's to set.
                        SessionUpdate::CurrentModeUpdate(_)
                        | SessionUpdate::ConfigOptionUpdate(_)
                            if child.is_some() =>
                        {
                            None
                        }
                        SessionUpdate::CurrentModeUpdate(update) => {
                            let mut offered = offered.lock().unwrap();
                            if let Some(known) = offered.modes.as_mut() {
                                known.current = update.current_mode_id.0.to_string();
                            }
                            Some(modes_event(&offered.modes))
                        }
                        SessionUpdate::ConfigOptionUpdate(update) => {
                            let mut offered = offered.lock().unwrap();
                            offered.replace(update.config_options, &emit);
                            None
                        }
                        update => translate(update),
                    };
                    if child.is_some() {
                        // Nor does its usage or its commands say anything of the task's.
                        if let Some(event) = event.filter(|event| !event.is_state()) {
                            emit(within(child, event));
                        }
                    } else {
                        let mut summary = summary.lock().unwrap();
                        match (event, summary.as_mut()) {
                            // What the agent writes for a summary is not the conversation's.
                            (Some(Event::Text { text, .. }), Some(summary)) => {
                                summary.push_str(&text);
                            }
                            (Some(Event::Thought { .. }), Some(_)) => {}
                            (Some(event), _) => emit(event),
                            (None, _) => {}
                        }
                    }
                    if let Some((session, cancelled)) = ended {
                        let waited = permissions.lock().unwrap().close(&session)?;
                        if waited || cancelled {
                            emit(within(Some(session), Event::Cancelled));
                        }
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
                let main = main.clone();
                // Only stores the responder: waiting here would block the connection.
                async move |request: RequestPermissionRequest, responder, _cx| {
                    let id = request.tool_call.tool_call_id.to_string();
                    let child = child(&main, &request.session_id);
                    {
                        let mut permissions = permissions.lock().unwrap();
                        permissions.waiting.insert(id.clone(), responder);
                        match &child {
                            Some(session) => {
                                permissions.owners.insert(id.clone(), session.clone());
                            }
                            None if permissions.cancelled => return permissions.cancel(),
                            None => {}
                        }
                    }
                    let event = Event::Permission {
                        id,
                        tool: request.tool_call.into(),
                        options: request.options.into_iter().map(Into::into).collect(),
                    };
                    emit(within(child, event));
                    Ok(())
                }
            },
            agent_client_protocol::on_receive_request!(),
        )
        .on_receive_request(
            {
                let emit = emit.clone();
                let permissions = permissions.clone();
                let main = main.clone();
                // Only stores the responder, as for a permission.
                async move |request: CreateElicitationRequest, responder, _cx| {
                    let child = match request.scope() {
                        ElicitationScope::Session(scope) => child(&main, &scope.session_id),
                        _ => None,
                    };
                    let (title, fields, link) = match request.mode {
                        ElicitationMode::Form(form) => {
                            let title = form.requested_schema.title.clone();
                            (title, events::fields(form.requested_schema), None)
                        }
                        ElicitationMode::Url(page) => match link::accepted(&page.url) {
                            Some(link) => {
                                let asked = (page.elicitation_id.to_string(), link);
                                (None, Some(Vec::new()), Some(asked))
                            }
                            // Not a page that Touge sends the user to.
                            None => {
                                let asked = unshown(&permissions, request.message, page.url);
                                emit(within(child, asked));
                                return responder.respond_with_error(Error::invalid_params());
                            }
                        },
                        // Touge said that it shows forms and links.
                        _ => return responder.respond_with_error(Error::invalid_params()),
                    };
                    let id = {
                        let mut permissions = permissions.lock().unwrap();
                        permissions.asked += 1;
                        let id = format!("q{}", permissions.asked);
                        permissions.asking.insert(id.clone(), responder);
                        match &child {
                            Some(session) if fields.is_some() => {
                                permissions.owners.insert(id.clone(), session.clone());
                            }
                            None if permissions.cancelled => return permissions.cancel(),
                            _ => {}
                        }
                        if fields.is_none() {
                            let responder = permissions.asking.remove(&id);
                            let cancel = CreateElicitationResponse::new(ElicitationAction::Cancel);
                            responder.map_or(Ok(()), |responder| responder.respond(cancel))?;
                        }
                        if let Some((page, _)) = &link {
                            let asked = (id.clone(), child.clone());
                            permissions.links.insert(page.clone(), asked);
                        }
                        id
                    };
                    let event = Event::Question {
                        id,
                        message: request.message,
                        title,
                        shown: fields.is_some(),
                        fields: fields.unwrap_or_default(),
                        link: link.map(|(_, link)| link),
                    };
                    emit(within(child, event));
                    Ok(())
                }
            },
            agent_client_protocol::on_receive_request!(),
        )
        .on_receive_notification(
            {
                let emit = emit.clone();
                let permissions = permissions.clone();
                async move |done: CompleteElicitationNotification, _cx| {
                    let found = {
                        let mut permissions = permissions.lock().unwrap();
                        let known = permissions.links.remove(&*done.elicitation_id.0);
                        known.map(|(id, child)| {
                            permissions.owners.remove(&id);
                            (permissions.asking.remove(&id), id, child)
                        })
                    };
                    // The protocol asks to ignore an id that is unknown or done.
                    let Some((responder, id, child)) = found else {
                        return Ok(());
                    };
                    // Done some other way before the user answered here.
                    if let Some(responder) = responder {
                        let reply = Reply::Cancel;
                        responder.respond(CreateElicitationResponse::new(reply.clone()))?;
                        let id = id.clone();
                        emit(within(child.clone(), Event::Replied { id, reply }));
                    }
                    emit(within(child, Event::Finished { id }));
                    Ok(())
                }
            },
            agent_client_protocol::on_receive_notification!(),
        )
        .connect_with(transport, async move |cx: ConnectionTo<Agent>| {
            // No file system or terminal capabilities: the agent uses its own tools.
            // An agent tells that it made its context shorter, and sends
            // its notices, only to a client that says it can show them.
            let session = ClientSessionCapabilities::new()
                .compaction(CompactionCapabilities::new())
                .notices(NoticeCapabilities::new());
            // The agent may ask the user with a form, or with a page to go to.
            let forms = ElicitationCapabilities::new()
                .form(ElicitationFormCapabilities::new())
                .url(ElicitationUrlCapabilities::new());
            // The agent may have several plans, as steps or as text, and give one up.
            // It may tell of the sessions that it hands work to, and send what
            // happens in them.
            let capabilities = ClientCapabilities::new()
                .session(session)
                .elicitation(forms)
                .plan(PlanCapabilities::new())
                .subagents(SubagentCapabilities::new());
            let info = Implementation::new("touge", env!("CARGO_PKG_VERSION"));
            let request = InitializeRequest::new(ProtocolVersion::V1)
                .client_capabilities(capabilities)
                .client_info(info);
            let agent = cx.send_request(request).block_task().await?;
            if agent.protocol_version != ProtocolVersion::V1 {
                return Ok(Err(error::Error::UnsupportedAgent));
            }
            let can_resume = agent
                .agent_capabilities
                .session_capabilities
                .resume
                .is_some();
            let mut resumed = None;
            let mut setup = Offered::default();
            if let Some(id) = previous.clone().filter(|_| can_resume) {
                let request = ResumeSessionRequest::new(id.clone(), cwd.clone());
                match cx.send_request(request).block_task().await {
                    Ok(response) => {
                        setup = Offered::of(response.config_options, response.modes);
                        resumed = Some(id.into());
                    }
                    Err(error) if error.code == ErrorCode::AUTH_REQUIRED => return Err(error),
                    // The agent no longer has the session.
                    Err(_) => {}
                }
            }
            let forgot = previous.is_some() && resumed.is_none();
            let session: SessionId = match resumed {
                Some(session) => session,
                None => {
                    let response = cx
                        .send_request(NewSessionRequest::new(cwd))
                        .block_task()
                        .await?;
                    setup = Offered::of(response.config_options, response.modes);
                    response.session_id
                }
            };
            // From here on, any other session's id is a subagent's.
            *main.lock().unwrap() = Some(session.clone());
            // ACP lets a message carry images only to an agent that says so.
            let takes_images = agent.agent_capabilities.prompt_capabilities.image;
            emit(Event::Ready {
                agent: agent.agent_info.map(|info| info.title.unwrap_or(info.name)),
                session: session.to_string(),
                forgot,
            });
            emit(Event::Accepts {
                images: takes_images,
            });
            {
                let mut offered = offered.lock().unwrap();
                // An update that came first is newer than the session's setup.
                if setup.modes.is_some() {
                    if offered.modes.is_none() {
                        offered.modes = setup.modes;
                    }
                    emit(modes_event(&offered.modes));
                }
                if !setup.settings.is_empty() && offered.settings.is_empty() {
                    offered.settings = setup.settings;
                    let settings = offered.settings.clone();
                    emit(Event::Settings { settings });
                }
            }

            while let Some(command) = commands.recv().await {
                match command {
                    Command::Prompt { images, .. } if !images.is_empty() && !takes_images => {
                        emit(Event::TurnFailed {
                            error: error::Error::ImagesNotAccepted,
                        });
                    }
                    Command::Prompt {
                        text,
                        files,
                        images,
                        mode,
                        settings,
                    } => {
                        permissions.lock().unwrap().cancelled = false;
                        if let Some(id) = mode {
                            set_mode(&cx, &session, &offered, id, &emit)?;
                        }
                        for setting in settings {
                            set_setting(&cx, &session, &offered, setting, &emit)?;
                        }
                        let prompt = blocks(text, images, &files);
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
                    Command::Mode { id } => set_mode(&cx, &session, &offered, id, &emit)?,
                    Command::Set { setting, value } => {
                        set_setting(&cx, &session, &offered, (setting, value), &emit)?;
                    }
                    Command::Cancel => {
                        cx.send_notification(CancelNotification::new(session.clone()))?;
                        permissions.lock().unwrap().cancel()?;
                    }
                    Command::Answer { id, option_id } => {
                        let responder = {
                            let mut permissions = permissions.lock().unwrap();
                            permissions.owners.remove(&id);
                            permissions.waiting.remove(&id)
                        };
                        if let Some(responder) = responder {
                            let choice = SelectedPermissionOutcome::new(option_id);
                            responder.respond(RequestPermissionResponse::new(
                                RequestPermissionOutcome::Selected(choice),
                            ))?;
                        }
                    }
                    Command::Reply { id, reply } => {
                        let responder = {
                            let mut permissions = permissions.lock().unwrap();
                            permissions.owners.remove(&id);
                            permissions.asking.remove(&id)
                        };
                        if let Some(responder) = responder {
                            responder.respond(CreateElicitationResponse::new(reply))?;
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
        SessionUpdate::AgentThoughtChunk(chunk) => match chunk.content {
            ContentBlock::Text(text) => Some(Event::Thought {
                message_id: chunk.message_id.map(|id| id.to_string()),
                text: text.text,
            }),
            _ => None,
        },
        SessionUpdate::AvailableCommandsUpdate(update) => Some(Event::Commands {
            commands: update
                .available_commands
                .into_iter()
                .map(Into::into)
                .collect(),
        }),
        SessionUpdate::ToolCall(call) => Some(Event::Tool {
            tool: ToolCallUpdate::from(call).into(),
        }),
        SessionUpdate::ToolCallUpdate(update) => Some(Event::Tool {
            tool: update.into(),
        }),
        SessionUpdate::CompactionUpdate(update) => Some(Event::Compaction {
            id: update.compaction_id.0.to_string(),
            status: update.status.into(),
            // Null says that nothing was kept.
            summary: whole(update.summary),
            error: match update.error {
                MaybeUndefined::Value(error) => Some(error),
                _ => None,
            },
        }),
        SessionUpdate::CompactionSummaryChunk(chunk) => match chunk.content {
            ContentBlock::Text(text) => Some(Event::CompactionSummary {
                id: chunk.compaction_id.0.to_string(),
                text: text.text,
            }),
            _ => None,
        },
        // A notice must have a title. One without it says nothing.
        SessionUpdate::Notice(notice) if notice.title.trim().is_empty() => None,
        SessionUpdate::Notice(notice) => Some(Event::Notice {
            severity: notice.severity.into(),
            title: notice.title,
            description: notice.description.filter(|text| !text.trim().is_empty()),
        }),
        SessionUpdate::UsageUpdate(usage) => Some(Event::Usage {
            used: usage.used,
            size: usage.size,
            cost: usage.cost.map(|cost| Cost {
                amount: cost.amount,
                currency: cost.currency,
            }),
        }),
        SessionUpdate::Plan(plan) => Some(Event::Plan {
            id: None,
            steps: plan.entries.into_iter().map(Into::into).collect(),
        }),
        SessionUpdate::PlanUpdate(update) => match update.plan {
            PlanUpdateContent::Items(plan) => Some(Event::Plan {
                id: Some(plan.plan_id.0.to_string()),
                steps: plan.entries.into_iter().map(Into::into).collect(),
            }),
            PlanUpdateContent::Markdown(plan) => Some(Event::PlanText {
                id: plan.plan_id.0.to_string(),
                text: plan.content,
                path: plan.path,
            }),
            _ => None,
        },
        SessionUpdate::PlanRemoved(removed) => Some(Event::PlanRemoved {
            id: removed.plan_id.0.to_string(),
        }),
        SessionUpdate::SubagentUpdate(update) => Some(Event::Subagent {
            session: update.session_id.to_string(),
            title: named(update.title),
            description: named(update.description),
            state: match update.state {
                MaybeUndefined::Undefined => None,
                // Taking the state away does not say that the work ended.
                MaybeUndefined::Null => Some(Work::Unknown),
                MaybeUndefined::Value(state) => Some(state.into()),
            },
        }),
        SessionUpdate::SessionMessage(message) => Some(Event::Message {
            id: message.message_id.to_string(),
            from: said(message.sender_session_id),
            to: said(message.recipient_session_id),
            text: whole(message.content),
        }),
        SessionUpdate::SessionMessageChunk(chunk) => match chunk.content {
            ContentBlock::Text(text) => Some(Event::MessagePiece {
                id: chunk.message_id.to_string(),
                text: text.text,
            }),
            _ => None,
        },
        _ => None,
    }
}

/// The text of content that replaces what came before. `None` leaves that
/// as it was, and an empty text takes it away.
fn whole(content: MaybeUndefined<Vec<ContentBlock>>) -> Option<String> {
    match content {
        MaybeUndefined::Undefined => None,
        MaybeUndefined::Null => Some(String::new()),
        MaybeUndefined::Value(blocks) => Some(
            blocks
                .into_iter()
                .filter_map(|block| match block {
                    ContentBlock::Text(text) => Some(text.text),
                    _ => None,
                })
                .collect(),
        ),
    }
}

/// A name that the agent gives, leaves as it was or takes away. An empty
/// one names nothing.
fn named(name: MaybeUndefined<String>) -> Option<Option<String>> {
    match name {
        MaybeUndefined::Undefined => None,
        MaybeUndefined::Null => Some(None),
        MaybeUndefined::Value(name) => Some(Some(name).filter(|name| !name.trim().is_empty())),
    }
}

fn said(session: MaybeUndefined<SessionId>) -> Option<String> {
    match session {
        MaybeUndefined::Value(session) => Some(session.to_string()),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use agent_client_protocol::v1::schema::{
        self, AvailableCommandInput, CompactionSummaryChunk, PermissionOption, UsageUpdate,
    };
    use agent_client_protocol::v1::schema::{
        AgentCapabilities, AvailableCommand, AvailableCommandsUpdate, ContentChunk,
        InitializeResponse, NewSessionResponse, PermissionOptionKind, PromptResponse,
        ResumeSessionResponse, SessionCapabilities, SessionConfigSelectGroup, SessionMode,
        SessionResumeCapabilities, SetSessionConfigOptionResponse, SetSessionModeResponse,
        StopReason, ToolCallUpdateFields, UnstructuredCommandInput,
    };
    use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};

    use super::*;

    /// The options of the test agent: its model, set to `current`.
    fn models(current: &str) -> Vec<SessionConfigOption> {
        let models = vec![
            SessionConfigSelectOption::new("m1", "Model 1"),
            SessionConfigSelectOption::new("m2", "Model 2"),
        ];
        vec![
            SessionConfigOption::select("model", "Model", current.to_owned(), models)
                .category(SessionConfigOptionCategory::Model),
        ]
    }

    /// Starts a session with an agent that asks for permission on every prompt.
    /// It refuses the turn unless the answer is "yes". It can resume session "old".
    /// A new session offers the modes "ask" and "plan", the older way, and
    /// the models "m1" and "m2" among its options.
    fn start(previous: Option<&str>) -> (UnboundedSender<Command>, UnboundedReceiver<Event>) {
        // Whether the agent handed work to its subagent "c1".
        let delegated = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let handed = delegated.clone();
        let agent = Agent
            .v1()
            .on_receive_notification(
                async move |_: CancelNotification, cx: ConnectionTo<Client>| {
                    // The subagent stops with the turn, and says so.
                    if handed.load(std::sync::atomic::Ordering::SeqCst) {
                        cx.send_notification(subagent("c1", "idle", Some("cancelled")))?;
                    }
                    Ok(())
                },
                agent_client_protocol::on_receive_notification!(),
            )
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
                    let modes = vec![
                        SessionMode::new("ask", "Ask"),
                        SessionMode::new("plan", "Plan"),
                    ];
                    let modes = SessionModeState::new("ask", modes);
                    let response = NewSessionResponse::new("s1").modes(modes);
                    responder.respond(response.config_options(models("m1")))
                },
                agent_client_protocol::on_receive_request!(),
            )
            .on_receive_request(
                async |request: SetSessionConfigOptionRequest, responder, _cx| {
                    let value = request.value.as_value_id().map(ToString::to_string);
                    let options = models(&value.unwrap_or_default());
                    responder.respond(SetSessionConfigOptionResponse::new(options))
                },
                agent_client_protocol::on_receive_request!(),
            )
            .on_receive_request(
                async |_: SetSessionModeRequest, responder, _cx| {
                    responder.respond(SetSessionModeResponse::new())
                },
                agent_client_protocol::on_receive_request!(),
            )
            .on_receive_request(
                async move |prompt: PromptRequest, responder, cx: ConnectionTo<Client>| {
                    let asks = |word: &str| {
                        matches!(prompt.prompt.first(), Some(ContentBlock::Text(text)) if text.text == word)
                    };
                    if asks("delegate") {
                        // The subagent says something, and waits for a permission.
                        delegated.store(true, std::sync::atomic::Ordering::SeqCst);
                        cx.send_notification(subagent("c1", "running", None))?;
                        for update in [
                            serde_json::json!({ "sessionUpdate": "agent_message_chunk", "content": { "type": "text", "text": "on it" } }),
                            serde_json::json!({ "sessionUpdate": "usage_update", "used": 1, "size": 2 }),
                        ] {
                            cx.send_notification(note("c1", update))?;
                        }
                        let permission = RequestPermissionRequest::new(
                            "c1",
                            ToolCallUpdate::new("t1", ToolCallUpdateFields::new()),
                            vec![PermissionOption::new(
                                "yes",
                                "Allow",
                                PermissionOptionKind::AllowOnce,
                            )],
                        );
                        return cx.clone().spawn(async move {
                            let answer = cx.send_request(permission).block_task().await?;
                            let allowed =
                                matches!(answer.outcome, RequestPermissionOutcome::Selected(_));
                            let stop = if allowed { "end_turn" } else { "cancelled" };
                            cx.send_notification(subagent("c1", "idle", Some(stop)))?;
                            responder.respond(PromptResponse::new(match allowed {
                                true => StopReason::EndTurn,
                                false => StopReason::Cancelled,
                            }))
                        });
                    }
                    if asks("link") || asks("odd link") || asks("done elsewhere") {
                        // A page to go to: one that Touge opens, or a file.
                        let page = match asks("odd link") {
                            true => "file:///etc/passwd",
                            false => "https://agent.example.com/connect?id=p1",
                        };
                        let question: CreateElicitationRequest = serde_json::from_value(serde_json::json!({
                            "sessionId": prompt.session_id,
                            "mode": "url",
                            "elicitationId": "p1",
                            "url": page,
                            "message": "Authorize access to your repositories.",
                        }))
                        .unwrap();
                        let done = CompleteElicitationNotification::new("p1");
                        let elsewhere = asks("done elsewhere");
                        return cx.clone().spawn(async move {
                            let answer = cx.send_request(question);
                            // Done some other way, before the user answers.
                            if elsewhere {
                                cx.send_notification(done.clone())?;
                            }
                            let answer = answer.block_task().await;
                            let Ok(answer) = answer else {
                                return responder.respond(PromptResponse::new(StopReason::MaxTokens));
                            };
                            responder.respond(PromptResponse::new(match answer.action {
                                // Agreeing to go there carries no values.
                                ElicitationAction::Accept(accept) if accept.content.is_none() => {
                                    // Twice, and one that nobody asked: both are ignored.
                                    cx.send_notification(done.clone())?;
                                    cx.send_notification(done)?;
                                    cx.send_notification(CompleteElicitationNotification::new("p9"))?;
                                    StopReason::EndTurn
                                }
                                ElicitationAction::Decline => StopReason::Refusal,
                                _ => StopReason::Cancelled,
                            }))
                        });
                    }
                    if asks("ask") || asks("ask more") {
                        // A form with one field of each kind, or one that Touge does not know.
                        let odd = serde_json::json!({ "later": { "type": "color" } });
                        let known = serde_json::json!({
                            "name": { "type": "string", "title": "Name", "minLength": 2, "format": "email" },
                            "db": { "type": "string", "oneOf": [{ "const": "pg", "title": "Postgres" }] },
                            "port": { "type": "integer", "minimum": 1, "default": 5432 },
                            "tls": { "type": "boolean" },
                            "tags": { "type": "array", "items": { "type": "string", "enum": ["a", "b"] }, "maxItems": 1 },
                        });
                        let question: CreateElicitationRequest = serde_json::from_value(serde_json::json!({
                            "sessionId": prompt.session_id,
                            "mode": "form",
                            "message": "Which database?",
                            "requestedSchema": {
                                "type": "object",
                                "title": "Database",
                                "properties": if asks("ask") { known } else { odd },
                                "required": ["name"],
                            },
                        }))
                        .unwrap();
                        return cx.clone().spawn(async move {
                            let answer = cx.send_request(question).block_task().await?;
                            responder.respond(PromptResponse::new(match answer.action {
                                ElicitationAction::Accept(accept) => {
                                    let content = serde_json::to_value(accept.content).unwrap();
                                    let expected = serde_json::json!({ "name": "a@b.c", "port": 5432, "tls": true, "tags": ["a"] });
                                    if content == expected { StopReason::EndTurn } else { StopReason::MaxTokens }
                                }
                                ElicitationAction::Decline => StopReason::Refusal,
                                _ => StopReason::Cancelled,
                            }))
                        });
                    }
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

    /// An update of the test agent in `session`.
    fn note(session: &str, update: serde_json::Value) -> SessionNotification {
        let note = serde_json::json!({ "sessionId": session, "update": update });
        serde_json::from_value(note).unwrap()
    }

    /// What the test agent says of its subagent `id`, in its session "s1".
    fn subagent(id: &str, state: &str, stop: Option<&str>) -> SessionNotification {
        let update = serde_json::json!({
            "sessionUpdate": "subagent_update",
            "sessionId": id,
            "title": "Tests",
            "state": { "state": state, "stopReason": stop },
        });
        note("s1", update)
    }

    /// Sends `text` and returns what comes until `last` says so.
    async fn prompt_until(
        commands: &UnboundedSender<Command>,
        events: &mut UnboundedReceiver<Event>,
        text: &str,
        last: impl Fn(&Event) -> bool,
    ) -> Vec<Event> {
        let prompt = Command::Prompt {
            text: text.into(),
            files: Vec::new(),
            images: Vec::new(),
            mode: None,
            settings: Vec::new(),
        };
        commands.send(prompt).unwrap();
        let mut seen = Vec::new();
        loop {
            seen.push(events.recv().await.unwrap());
            if last(seen.last().unwrap()) {
                return seen;
            }
        }
    }

    fn in_child(event: Event) -> Event {
        within(Some("c1".into()), event)
    }

    #[tokio::test]
    async fn tells_what_a_subagent_does_and_asks_apart_from_the_task() {
        let (commands, mut events) = start(None);
        let asks = |event: &Event| matches!(event.inner(), Event::Permission { .. });
        let seen = prompt_until(&commands, &mut events, "delegate", asks).await;

        let told = |state| Event::Subagent {
            session: "c1".into(),
            title: Some(Some("Tests".into())),
            description: None,
            state: Some(state),
        };
        let announced = told(Work::Running);
        let said = in_child(Event::Text {
            message_id: None,
            text: "on it".into(),
        });
        let after = |event: &Event| seen.iter().position(|seen| seen == event).unwrap();
        assert!(after(&announced) < after(&said));
        // The permission is the subagent's, and its usage is not the task's.
        assert!(matches!(seen.last(), Some(Event::Child { session, .. }) if session == "c1"));
        assert!(
            !seen
                .iter()
                .any(|event| event.inner().is_state() && matches!(event, Event::Child { .. }))
        );
        assert!(
            !seen
                .iter()
                .any(|event| matches!(event, Event::Usage { .. }))
        );

        let (id, option_id) = ("t1".into(), "yes".into());
        commands.send(Command::Answer { id, option_id }).unwrap();

        assert_eq!(events.recv().await, Some(told(Work::Done)));
        let reason = StopReason::EndTurn;
        assert_eq!(events.recv().await, Some(Event::TurnEnded { reason }));
    }

    #[tokio::test]
    async fn stopping_the_turn_leaves_what_a_subagent_asks_until_it_stops() {
        let (commands, mut events) = start(None);
        let asks = |event: &Event| matches!(event.inner(), Event::Permission { .. });
        prompt_until(&commands, &mut events, "delegate", asks).await;

        commands.send(Command::Cancel).unwrap();

        // The agent says that the subagent stopped. Only then is its request closed.
        let halted = events.recv().await.unwrap();
        assert!(matches!(
            halted,
            Event::Subagent {
                state: Some(Work::Halted),
                ..
            }
        ));
        assert_eq!(events.recv().await, Some(in_child(Event::Cancelled)));
        let ended = |event: &Event| matches!(event, Event::TurnEnded { .. });
        let mut last = events.recv().await.unwrap();
        while !ended(&last) {
            last = events.recv().await.unwrap();
        }
        let reason = StopReason::Cancelled;
        assert_eq!(last, Event::TurnEnded { reason });
    }

    async fn prompt_until_permission(
        commands: &UnboundedSender<Command>,
        events: &mut UnboundedReceiver<Event>,
    ) -> String {
        let prompt = Command::Prompt {
            text: "hi".into(),
            files: Vec::new(),
            images: Vec::new(),
            mode: None,
            settings: Vec::new(),
        };
        commands.send(prompt).unwrap();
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

    async fn prompt_until_question(
        commands: &UnboundedSender<Command>,
        events: &mut UnboundedReceiver<Event>,
        text: &str,
    ) -> Event {
        let prompt = Command::Prompt {
            text: text.into(),
            files: Vec::new(),
            images: Vec::new(),
            mode: None,
            settings: Vec::new(),
        };
        commands.send(prompt).unwrap();
        loop {
            let event = events.recv().await.unwrap();
            if matches!(event, Event::Question { .. }) {
                return event;
            }
        }
    }

    #[tokio::test]
    async fn asks_the_user_what_the_agent_asks_and_sends_the_answer() {
        use crate::agent::events::{Field, FieldKind, Pick};
        let (commands, mut events) = start(None);
        let Event::Question {
            id,
            message,
            title,
            fields,
            shown,
            ..
        } = prompt_until_question(&commands, &mut events, "ask").await
        else {
            unreachable!()
        };
        assert_eq!(
            (message.as_str(), title.as_deref(), shown),
            ("Which database?", Some("Database"), true)
        );
        // By name, because the protocol's type does not keep the agent's order.
        let names: Vec<_> = fields.iter().map(|field| field.name.as_str()).collect();
        assert_eq!(names, ["db", "name", "port", "tags", "tls"]);
        let postgres = Pick {
            value: "pg".into(),
            title: "Postgres".into(),
            description: None,
        };
        let (options, default) = (vec![postgres], None);
        assert_eq!(fields[0].kind, FieldKind::Choice { options, default });
        let name = Field {
            name: "name".into(),
            title: Some("Name".into()),
            description: None,
            required: true,
            kind: FieldKind::Text {
                min: Some(2),
                max: None,
                format: Some("email"),
                default: None,
            },
        };
        assert_eq!(fields[1], name);
        let (integer, min, max, default) = (true, Some(1.0), None, Some(5432.0));
        let port = FieldKind::Number {
            integer,
            min,
            max,
            default,
        };
        assert_eq!((&fields[2].kind, fields[2].required), (&port, false));

        let values = serde_json::json!({ "name": "a@b.c", "port": 5432, "tls": true, "tags": ["a"], "db": null });
        let values = serde_json::from_value(values).unwrap();
        let reply = Reply::Accept { values };
        commands.send(Command::Reply { id, reply }).unwrap();
        let reason = StopReason::EndTurn;
        assert_eq!(events.recv().await, Some(Event::TurnEnded { reason }));

        // The user may refuse to answer, and stopping the turn answers for them.
        let Event::Question { id, .. } = prompt_until_question(&commands, &mut events, "ask").await
        else {
            unreachable!()
        };
        let reply = Reply::Decline;
        commands.send(Command::Reply { id, reply }).unwrap();
        let reason = StopReason::Refusal;
        assert_eq!(events.recv().await, Some(Event::TurnEnded { reason }));
        prompt_until_question(&commands, &mut events, "ask").await;
        commands.send(Command::Cancel).unwrap();
        let reason = StopReason::Cancelled;
        assert_eq!(events.recv().await, Some(Event::TurnEnded { reason }));
    }

    #[tokio::test]
    async fn asks_the_user_to_go_to_a_page_and_tells_when_it_is_done() {
        let (commands, mut events) = start(None);
        let Event::Question {
            id,
            message,
            fields,
            link,
            shown,
            ..
        } = prompt_until_question(&commands, &mut events, "link").await
        else {
            unreachable!()
        };
        assert_eq!(message, "Authorize access to your repositories.");
        let page = "https://agent.example.com/connect?id=p1";
        assert_eq!(
            (link.as_deref(), shown, fields.len()),
            (Some(page), true, 0)
        );
        let reply = Reply::Open;
        commands
            .send(Command::Reply {
                id: id.clone(),
                reply,
            })
            .unwrap();
        // Said once, although the agent says it twice.
        assert_eq!(events.recv().await, Some(Event::Finished { id }));
        let reason = StopReason::EndTurn;
        assert_eq!(events.recv().await, Some(Event::TurnEnded { reason }));

        // The user may refuse to go, and stopping the turn answers for them.
        let Event::Question { id, .. } =
            prompt_until_question(&commands, &mut events, "link").await
        else {
            unreachable!()
        };
        let reply = Reply::Decline;
        commands.send(Command::Reply { id, reply }).unwrap();
        let reason = StopReason::Refusal;
        assert_eq!(events.recv().await, Some(Event::TurnEnded { reason }));
        prompt_until_question(&commands, &mut events, "link").await;
        commands.send(Command::Cancel).unwrap();
        let reason = StopReason::Cancelled;
        assert_eq!(events.recv().await, Some(Event::TurnEnded { reason }));
    }

    #[tokio::test]
    async fn closes_a_link_that_was_done_before_the_user_answered() {
        let (commands, mut events) = start(None);
        let Event::Question { id, .. } =
            prompt_until_question(&commands, &mut events, "done elsewhere").await
        else {
            unreachable!()
        };
        let (reply, id_) = (Reply::Cancel, id.clone());
        assert_eq!(events.recv().await, Some(Event::Replied { id: id_, reply }));
        assert_eq!(events.recv().await, Some(Event::Finished { id }));
        let reason = StopReason::Cancelled;
        assert_eq!(events.recv().await, Some(Event::TurnEnded { reason }));
    }

    #[tokio::test]
    async fn refuses_a_link_that_is_not_a_page() {
        let (commands, mut events) = start(None);
        let question = prompt_until_question(&commands, &mut events, "odd link").await;
        let Event::Question { shown, link, .. } = question else {
            unreachable!()
        };
        assert_eq!(
            (shown, link.as_deref()),
            (false, Some("file:///etc/passwd"))
        );
        // The agent got an error, and not an answer.
        let reason = StopReason::MaxTokens;
        assert_eq!(events.recv().await, Some(Event::TurnEnded { reason }));
    }

    #[tokio::test]
    async fn closes_a_question_that_it_cannot_show() {
        let (commands, mut events) = start(None);
        let question = prompt_until_question(&commands, &mut events, "ask more").await;
        assert!(
            matches!(question, Event::Question { shown: false, fields, .. } if fields.is_empty())
        );
        let reason = StopReason::Cancelled;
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
        assert!(matches!(events.recv().await, Some(Event::Accepts { .. })));
        assert!(matches!(events.recv().await, Some(Event::Modes { .. })));
        assert!(matches!(events.recv().await, Some(Event::Settings { .. })));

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

    fn current(event: Option<Event>) -> String {
        match event {
            Some(Event::Modes { current, .. }) => current,
            other => panic!("not the session's modes: {other:?}"),
        }
    }

    #[tokio::test]
    async fn tells_the_modes_and_changes_to_one_that_the_agent_offers() {
        let (commands, mut events) = start(None);
        assert!(matches!(events.recv().await, Some(Event::Ready { .. })));
        assert!(matches!(events.recv().await, Some(Event::Accepts { .. })));
        assert_eq!(current(events.recv().await), "ask");
        assert!(matches!(events.recv().await, Some(Event::Settings { .. })));

        // Neither is asked of the agent: it has no such mode, and it is in the other.
        for id in ["fast", "ask"] {
            commands.send(Command::Mode { id: id.into() }).unwrap();
        }
        commands.send(Command::Mode { id: "plan".into() }).unwrap();
        assert_eq!(current(events.recv().await), "plan");
    }

    #[tokio::test]
    async fn a_message_can_change_the_mode_before_it_is_sent() {
        let (commands, mut events) = start(None);
        let prompt = Command::Prompt {
            text: "hi".into(),
            files: Vec::new(),
            images: Vec::new(),
            mode: Some("plan".into()),
            settings: Vec::new(),
        };
        commands.send(prompt).unwrap();
        assert!(matches!(events.recv().await, Some(Event::Ready { .. })));
        assert_eq!(events.recv().await, Some(Event::Accepts { images: false }));
        assert_eq!(current(events.recv().await), "ask");
        assert!(matches!(events.recv().await, Some(Event::Settings { .. })));
        assert_eq!(current(events.recv().await), "plan");
    }

    #[test]
    fn prefers_the_mode_among_the_options_to_the_older_modes() {
        let values = vec![
            SessionConfigSelectOption::new("ask", "Ask"),
            SessionConfigSelectOption::new("code", "Code"),
        ];
        let models = vec![SessionConfigSelectOption::new("m1", "Model 1")];
        let options = vec![
            SessionConfigOption::select("model", "Model", "m1", models)
                .category(SessionConfigOptionCategory::Model),
            SessionConfigOption::select("mode", "Mode", "code", values)
                .category(SessionConfigOptionCategory::Mode),
        ];
        let older = SessionModeState::new("plan", vec![SessionMode::new("plan", "Plan")]);

        let modes = Modes::of(Some(options.clone()), Some(older.clone())).unwrap();
        assert!(matches!(&modes.via, Via::Option(id) if &*id.0 == "mode"));
        assert_eq!(modes.current, "code");
        let ids: Vec<&str> = modes.modes.iter().map(|mode| mode.id.as_str()).collect();
        assert_eq!(ids, ["ask", "code"]);

        // Options that choose no mode leave the older way.
        let modes = Modes::of(Some(options[..1].to_vec()), Some(older)).unwrap();
        assert!(matches!(modes.via, Via::Mode));
        assert_eq!(modes.current, "plan");
        assert!(Modes::of(Some(options[..1].to_vec()), None).is_none());
    }

    #[test]
    fn a_message_links_its_files_after_its_text() {
        let files = [PathBuf::from("/repo/my app/src/café.ts")];
        let image = Picture {
            mime: "image/png".into(),
            data: "aGk=".into(),
        };
        let blocks = blocks("see @src/café.ts".into(), vec![image], &files);
        let [
            ContentBlock::Text(text),
            ContentBlock::Image(image),
            ContentBlock::ResourceLink(link),
        ] = blocks.as_slice()
        else {
            panic!("not a text, an image and a link: {blocks:?}");
        };
        assert_eq!(
            (image.mime_type.as_str(), image.data.as_str()),
            ("image/png", "aGk=")
        );
        assert_eq!(text.text, "see @src/café.ts");
        assert_eq!(link.name, "café.ts");
        assert_eq!(link.uri, "file:///repo/my%20app/src/caf%C3%A9.ts");
        assert_eq!(
            file_uri(Path::new("C:\\repo\\a.ts")),
            "file:///C:/repo/a.ts"
        );
    }

    #[test]
    fn shows_what_the_agent_thinks_and_its_commands() {
        let chunk = ContentChunk::new(ContentBlock::Text(TextContent::new("hm")));
        let thought = translate(SessionUpdate::AgentThoughtChunk(chunk));
        let message_id = None;
        let text = "hm".into();
        assert_eq!(thought, Some(Event::Thought { message_id, text }));

        let input = AvailableCommandInput::Unstructured(UnstructuredCommandInput::new("what"));
        let listed = vec![
            AvailableCommand::new("web", "Search the web").input(input),
            AvailableCommand::new("test", "Run the tests"),
        ];
        let update = AvailableCommandsUpdate::new(listed);
        let Some(Event::Commands { commands }) =
            translate(SessionUpdate::AvailableCommandsUpdate(update))
        else {
            panic!("not the agent's commands");
        };
        assert_eq!(commands[0].name, "web");
        assert_eq!(commands[0].hint.as_deref(), Some("what"));
        assert_eq!(commands[1].hint, None);
    }

    #[test]
    fn tells_that_the_agent_made_its_context_shorter_and_what_it_kept() {
        use crate::agent::events::CompactionStatus as Status;
        let update = |json| SessionUpdate::CompactionUpdate(serde_json::from_value(json).unwrap());
        let id = || "c1".to_owned();

        let started = serde_json::json!({ "compactionId": "c1", "status": "in_progress" });
        let (status, summary, error) = (Status::InProgress, None, None);
        let expected = Event::Compaction {
            id: id(),
            status,
            summary,
            error,
        };
        assert_eq!(translate(update(started)), Some(expected));

        let chunk = CompactionSummaryChunk::new("c1", ContentBlock::Text(TextContent::new("Kept")));
        let text = "Kept".into();
        assert_eq!(
            translate(SessionUpdate::CompactionSummaryChunk(chunk)),
            Some(Event::CompactionSummary { id: id(), text })
        );

        let done = serde_json::json!({
            "compactionId": "c1",
            "status": "completed",
            "summary": [{ "type": "text", "text": "One. " }, { "type": "text", "text": "Two." }],
        });
        let (status, summary, error) = (Status::Completed, Some("One. Two.".into()), None);
        let expected = Event::Compaction {
            id: id(),
            status,
            summary,
            error,
        };
        assert_eq!(translate(update(done)), Some(expected));

        let failed =
            serde_json::json!({ "compactionId": "c1", "status": "_later", "error": "no room" });
        let (status, summary, error) = (Status::Unknown, None, Some("no room".into()));
        let expected = Event::Compaction {
            id: id(),
            status,
            summary,
            error,
        };
        assert_eq!(translate(update(failed)), Some(expected));
    }

    #[test]
    fn tells_the_agents_plans_by_their_ids() {
        let update = |json| {
            translate(SessionUpdate::PlanUpdate(
                serde_json::from_value(json).unwrap(),
            ))
        };
        let entry =
            serde_json::json!({ "content": "Write it", "priority": "high", "status": "pending" });

        let steps =
            serde_json::json!({ "plan": { "type": "items", "planId": "p1", "entries": [entry] } });
        assert!(
            matches!(update(steps), Some(Event::Plan { id: Some(id), steps }) if id == "p1" && steps.len() == 1)
        );

        let text = serde_json::json!({
            "plan": { "type": "markdown", "planId": "p1", "content": "# Plan", "path": "/w/plan.md" },
        });
        let expected = Event::PlanText {
            id: "p1".into(),
            text: "# Plan".into(),
            path: Some("/w/plan.md".into()),
        };
        assert_eq!(update(text), Some(expected));

        let removed = serde_json::from_value(serde_json::json!({ "planId": "p1" })).unwrap();
        let expected = Event::PlanRemoved { id: "p1".into() };
        assert_eq!(
            translate(SessionUpdate::PlanRemoved(removed)),
            Some(expected)
        );

        // An agent that does not name its plans has one.
        let old = serde_json::from_value(serde_json::json!({ "entries": [] })).unwrap();
        assert!(matches!(
            translate(SessionUpdate::Plan(old)),
            Some(Event::Plan { id: None, .. })
        ));
    }

    #[test]
    fn tells_what_the_agent_wants_the_user_to_know() {
        use crate::agent::events::Severity;
        let notice = |json| translate(SessionUpdate::Notice(serde_json::from_value(json).unwrap()));

        let warning = serde_json::json!({
            "severity": "warning",
            "title": "MCP server unavailable",
            "description": "Continuing without it.",
        });
        let expected = Event::Notice {
            severity: Severity::Warning,
            title: "MCP server unavailable".into(),
            description: Some("Continuing without it.".into()),
        };
        assert_eq!(notice(warning), Some(expected));

        let later =
            serde_json::json!({ "severity": "_later", "title": "Hello", "description": null });
        let expected = Event::Notice {
            severity: Severity::Unknown,
            title: "Hello".into(),
            description: None,
        };
        assert_eq!(notice(later), Some(expected));

        let empty = serde_json::json!({ "severity": "error", "title": " " });
        assert_eq!(notice(empty), None);
    }

    #[test]
    fn tells_how_full_the_context_is_and_what_the_session_cost() {
        let update = UsageUpdate::new(53_000, 200_000).cost(schema::Cost::new(0.045, "USD"));
        let cost = Some(Cost {
            amount: 0.045,
            currency: "USD".into(),
        });
        let (used, size) = (53_000, 200_000);
        assert_eq!(
            translate(SessionUpdate::UsageUpdate(update)),
            Some(Event::Usage { used, size, cost })
        );
        let update = UsageUpdate::new(1, 2);
        let (used, size, cost) = (1, 2, None);
        assert_eq!(
            translate(SessionUpdate::UsageUpdate(update)),
            Some(Event::Usage { used, size, cost })
        );
    }

    #[tokio::test]
    async fn an_agent_that_takes_no_images_is_not_sent_one() {
        let (commands, mut events) = start(None);
        let image = Picture {
            mime: "image/png".into(),
            data: "aGk=".into(),
        };
        let prompt = Command::Prompt {
            text: "hi".into(),
            files: Vec::new(),
            images: vec![image],
            mode: None,
            settings: Vec::new(),
        };
        commands.send(prompt).unwrap();
        assert!(matches!(events.recv().await, Some(Event::Ready { .. })));
        assert_eq!(events.recv().await, Some(Event::Accepts { images: false }));
        assert!(matches!(events.recv().await, Some(Event::Modes { .. })));
        assert!(matches!(events.recv().await, Some(Event::Settings { .. })));
        let error = error::Error::ImagesNotAccepted;
        assert_eq!(events.recv().await, Some(Event::TurnFailed { error }));
    }

    fn model(event: Option<Event>) -> String {
        match event {
            Some(Event::Settings { settings }) => settings[0].current.clone(),
            other => panic!("not the agent's settings: {other:?}"),
        }
    }

    #[tokio::test]
    async fn tells_the_settings_and_changes_one_to_a_value_that_the_agent_offers() {
        let (commands, mut events) = start(None);
        assert!(matches!(events.recv().await, Some(Event::Ready { .. })));
        assert!(matches!(events.recv().await, Some(Event::Accepts { .. })));
        assert_eq!(current(events.recv().await), "ask");
        assert_eq!(model(events.recv().await), "m1");

        // None is asked of the agent: no such setting, no such value, no change.
        for (setting, value) in [("speed", "m2"), ("model", "m9"), ("model", "m1")] {
            let (setting, value) = (setting.into(), value.into());
            commands.send(Command::Set { setting, value }).unwrap();
        }
        let (setting, value) = ("model".into(), "m2".into());
        commands.send(Command::Set { setting, value }).unwrap();
        assert_eq!(model(events.recv().await), "m2");
        // The options chose no mode, so the older modes stay.
        assert_eq!(current(events.recv().await), "ask");
    }

    #[tokio::test]
    async fn a_message_can_change_a_setting_before_it_is_sent() {
        let (commands, mut events) = start(None);
        let prompt = Command::Prompt {
            text: "hi".into(),
            files: Vec::new(),
            images: Vec::new(),
            mode: None,
            settings: vec![("model".into(), "m2".into())],
        };
        commands.send(prompt).unwrap();
        assert!(matches!(events.recv().await, Some(Event::Ready { .. })));
        assert!(matches!(events.recv().await, Some(Event::Accepts { .. })));
        assert_eq!(current(events.recv().await), "ask");
        assert_eq!(model(events.recv().await), "m1");
        assert_eq!(model(events.recv().await), "m2");
    }

    #[test]
    fn the_settings_are_the_selects_about_the_model_in_the_agents_order() {
        let levels = vec![SessionConfigSelectOption::new("low", "Low")];
        let fast = vec![SessionConfigSelectGroup::new(
            "quick",
            "Quick",
            vec![SessionConfigSelectOption::new("m1", "Model 1").description("Fast")],
        )];
        let options = vec![
            SessionConfigOption::select("effort", "Effort", "low", levels.clone())
                .category(SessionConfigOptionCategory::ThoughtLevel),
            SessionConfigOption::select("mode", "Mode", "low", levels.clone())
                .category(SessionConfigOptionCategory::Mode),
            SessionConfigOption::select("model", "Model", "m1", fast)
                .category(SessionConfigOptionCategory::Model),
            SessionConfigOption::select("theme", "Theme", "low", levels.clone()),
            SessionConfigOption::select("other", "Other", "low", levels.clone())
                .category(SessionConfigOptionCategory::Other("_mine".into())),
            SessionConfigOption::select("speed", "Speed", "low", levels)
                .category(SessionConfigOptionCategory::Other("speed".into())),
        ];

        let settings = settings_of(&options);
        let ids: Vec<&str> = settings.iter().map(|each| each.id.as_str()).collect();
        assert_eq!(ids, ["effort", "model", "speed"]);
        assert_eq!(settings[0].values[0].group, None);
        let value = &settings[1].values[0];
        assert_eq!(value.group.as_deref(), Some("Quick"));
        assert_eq!(value.description.as_deref(), Some("Fast"));
        assert_eq!(settings[1].current, "m1");
    }
}
