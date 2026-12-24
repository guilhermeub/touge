use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard};

use agent_client_protocol::v1::schema::{StopReason, ToolCallStatus};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::ipc::Channel;
use tokio::sync::oneshot;
use tokio::task::JoinSet;

use crate::agent::events::{Choice, Event, Reply, Tool};
use crate::agent::{Agent, Command};
use crate::attention::{self, Kind, Notice};
use crate::branches::{self, Branch};
use crate::commands::{self, Commands};
use crate::config::AgentConfig;
use crate::error::{Error, Result};
use crate::files;
use crate::images::{self, Images, Picture};
use crate::repo::Repo;
use crate::review::{self, Change, Comment, Range, Review, Stretch, Undo};
use crate::ship::{self, Approval};
use crate::store::Store;
use crate::tester::{self, Test};
use crate::worktree;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Task {
    pub id: i64,
    #[serde(skip)]
    pub repo: String,
    pub title: String,
    pub branch: String,
    #[serde(skip)]
    pub worktree: String,
    pub status: Status,
    /// What the agent is doing, in its own words.
    pub activity: Option<String>,
    pub agent: Option<String>,
    /// The agent's session, which tells its own messages from its subagents'.
    pub session: Option<String>,
    /// Which agent runs the task. Tasks from before there was a choice have none.
    pub kind: Option<String>,
    /// The permissions that the agent waits for, oldest first. Not stored:
    /// filled in when the tasks are shown.
    pub requests: Vec<Request>,
    /// The questions that the agent waits for an answer to. Filled in likewise.
    pub questions: Vec<Asked>,
    /// Whether Touge's last run of the task's tests failed. Filled in likewise.
    pub tests_failed: bool,
    /// Whether the task's folder and branch were deleted after it was
    /// delivered, so that only its conversation is left. Filled in likewise.
    pub gone: bool,
}

/// A question that an agent asked and nobody answered yet.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Asked {
    pub id: String,
    /// In the agent's own words.
    pub message: String,
    /// The page that the agent asks the user to go to, if it asks that.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
    /// The subagent that asks, if one does and not the task's own session.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from: Option<Subagent>,
}

/// A session that the task's agent handed work to.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Subagent {
    pub session: String,
    /// What the agent calls it, if anything.
    pub title: Option<String>,
}

/// A permission that an agent asked for and nobody answered yet.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Request {
    pub id: String,
    /// What the agent wants to do.
    pub tool: Tool,
    pub options: Vec<Choice>,
    /// The subagent that asks, as for a question.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from: Option<Subagent>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Running,
    /// The agent waits for an answer to a permission request.
    Approval,
    /// The turn did not finish: it failed or was interrupted.
    Stopped,
    /// The agent finished its turn.
    Review,
    /// The user approved the result.
    Done,
}

/// A repository that was opened before.
#[derive(Debug, Clone, Serialize)]
pub struct Recent {
    pub path: PathBuf,
    pub name: String,
    /// Whether its folder is still there.
    pub found: bool,
    pub tasks: u32,
    /// How many of its tasks wait for the user.
    pub waiting: u32,
}

/// All tasks and their agents. Clones share the same state.
#[derive(Clone)]
pub struct Tasks(Arc<Mutex<Inner>>);

struct Inner {
    store: Store,
    images: Images,
    repo: Option<Repo>,
    live: HashMap<i64, Live>,
    /// Tasks whose setup command is running. Their agent has not started.
    preparing: HashSet<i64>,
    /// Receives the repository's tasks whenever one of them changes.
    list: Option<Channel<Vec<Task>>>,
    /// The task on screen. Receives its whole conversation, then each new event.
    open: Option<(i64, Channel<Vec<Value>>)>,
    /// Called with the task whenever an agent finishes its turn.
    after_turn: Option<Arc<dyn Fn(i64) + Send + Sync>>,
    /// Tells the screen what is worth interrupting the user for.
    notices: Option<Box<dyn Fn(Notice) + Send>>,
}

/// What the user asks a task's agent.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Ask {
    pub text: String,
    /// The files that the message points the agent to, relative to the task's
    /// folder. The ones that are not there are left out.
    pub files: Vec<String>,
    /// The images that go with the message.
    pub images: Vec<Picture>,
    /// The mode to work in from this message on. `None` keeps the agent's.
    pub mode: Option<String>,
    /// Settings of the agent to change before the message, such as its
    /// model: the id of each and of its new value.
    pub settings: HashMap<String, String>,
}

impl From<String> for Ask {
    fn from(text: String) -> Self {
        Self {
            text,
            ..Default::default()
        }
    }
}

/// A task with a running agent.
struct Live {
    agent: Agent,
    /// What the session offers, as the agent last said it: its commands, its
    /// modes and what a message may carry. One event of each kind, shown to
    /// whoever opens the task while the agent runs.
    offers: Vec<Event>,
    /// Permission requests without an answer.
    waiting: Vec<Request>,
    /// Questions without an answer.
    asking: Vec<Asked>,
    /// What the agent calls each of its subagents, by the session's id.
    subagents: HashMap<String, String>,
    snapshots: Sender<Snapshot>,
    /// The agent finished its turn and is about to describe its changes. The
    /// task is saved as ready for review, so nothing is lost if Touge closes.
    summarizing: bool,
    /// The hunks in the last summary that Touge asked for.
    summarized: Vec<String>,
}

/// Asks for a snapshot of a task's files.
#[derive(Default)]
struct Snapshot {
    /// The tool call that just ended, if any.
    after: Option<String>,
    /// Dropped when the snapshot has been taken.
    _done: Option<oneshot::Sender<()>>,
    /// The turn that starts or ends at this snapshot, if one does.
    turn: Option<Edge>,
}

/// Where a turn starts or ends.
enum Edge {
    /// Holds what the agent was asked.
    Start(String),
    End,
}

impl Tasks {
    /// `images` is the folder for the images that go with messages.
    pub fn new(store: Store, images: PathBuf) -> Result<Self> {
        let interrupted = store.unfinished_tasks()?;
        let mut inner = Inner {
            store,
            images: Images::new(images),
            repo: None,
            live: HashMap::new(),
            preparing: HashSet::new(),
            list: None,
            open: None,
            after_turn: None,
            notices: None,
        };
        for id in interrupted {
            inner.record(id, Event::Interrupted)?;
        }
        Ok(Self(Arc::new(Mutex::new(inner))))
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap()
    }

    pub fn open_repo(&self, repo: &Repo) -> Result<()> {
        let mut inner = self.lock();
        inner.store.remember_repo(&repo.path)?;
        inner.repo = Some(repo.clone());
        Ok(())
    }

    /// The repositories that were opened before, the last one first.
    pub fn recent_repos(&self) -> Result<Vec<Recent>> {
        let recent = self.lock().store.recent_repos()?;
        let named = |(path, tasks, waiting): (PathBuf, u32, u32)| Recent {
            name: path
                .file_name()
                .unwrap_or(path.as_os_str())
                .to_string_lossy()
                .into_owned(),
            found: path.is_dir(),
            path,
            tasks,
            waiting,
        };
        Ok(recent.into_iter().map(named).collect())
    }

    /// Takes a repository out of the recent ones, and keeps its tasks.
    pub fn forget_repo(&self, path: &Path) -> Result<()> {
        self.lock().store.forget_repo(path)
    }

    pub fn last_repo(&self) -> Result<Option<Repo>> {
        let path = self.lock().store.last_repo()?;
        Ok(path.and_then(|path| Repo::open(&path).ok()))
    }

    /// The commands of the open repository.
    pub fn commands(&self) -> Result<Commands> {
        let inner = self.lock();
        let repo = inner.repo.as_ref().ok_or(Error::NotARepository)?;
        inner.store.commands(&repo.path)
    }

    pub fn set_commands(&self, commands: &Commands) -> Result<()> {
        let inner = self.lock();
        let repo = inner.repo.as_ref().ok_or(Error::NotARepository)?;
        inner.store.set_commands(&repo.path, commands)
    }

    /// The agent that the user picked for the task.
    pub fn kind(&self, id: i64) -> Result<Option<String>> {
        Ok(self.lock().store.task(id)?.kind)
    }

    /// An image that went with a message of the task, by the name that the
    /// conversation has for it.
    pub fn image(&self, id: i64, name: &str) -> Result<Picture> {
        self.lock().images.read(id, name)
    }

    /// The folder of the open repository.
    pub fn repository(&self) -> Result<PathBuf> {
        let repo = self.lock().repo.clone().ok_or(Error::NotARepository)?;
        Ok(repo.path)
    }

    /// The folder with the task's files.
    pub fn worktree(&self, id: i64) -> Result<PathBuf> {
        Ok(self.lock().store.task(id)?.worktree.into())
    }

    /// Where a task's terminal starts, and the repository's variables for it.
    pub fn terminal(&self, id: i64) -> Result<(PathBuf, BTreeMap<String, String>)> {
        let inner = self.lock();
        let task = inner.store.task(id)?;
        let commands = inner.store.commands(task.repo.as_ref())?;
        Ok((task.worktree.into(), commands.env))
    }

    /// Where and how to run a task's tests, and the snapshot of what they test.
    pub async fn test_command(&self, id: i64) -> Result<(PathBuf, Commands, Option<String>)> {
        let (task, commands) = {
            let inner = self.lock();
            let task = inner.store.task(id)?;
            let commands = inner.store.commands(task.repo.as_ref())?;
            (task, commands)
        };
        if commands.test.trim().is_empty() {
            return Err(Error::NoTestCommand);
        }
        self.at_last_change(task, commands).await
    }

    /// Where and how to check the task, and the snapshot that holds its files.
    pub async fn check_command(&self, id: i64) -> Result<(PathBuf, Commands, Option<String>)> {
        let (task, commands) = {
            let inner = self.lock();
            let task = inner.store.task(id)?;
            let commands = inner.store.commands(task.repo.as_ref())?;
            (task, commands)
        };
        if commands.check.trim().is_empty() {
            return Err(Error::NoCheckCommand);
        }
        self.at_last_change(task, commands).await
    }

    async fn at_last_change(
        &self,
        task: Task,
        commands: Commands,
    ) -> Result<(PathBuf, Commands, Option<String>)> {
        let snapshot = self
            .changes(&task)
            .await?
            .pop()
            .map(|change| change.snapshot);
        Ok((task.worktree.into(), commands, snapshot))
    }

    /// Whether the task's repository wants its tests run after each turn.
    pub fn tests_after_turn(&self, id: i64) -> bool {
        let inner = self.lock();
        let commands = inner
            .store
            .task(id)
            .and_then(|task| inner.store.commands(task.repo.as_ref()));
        commands.is_ok_and(|commands| commands.test_after_turn && !commands.test.trim().is_empty())
    }

    pub fn test(&self, id: i64) -> Result<Option<Test>> {
        self.lock().store.test(id)
    }

    /// Keeps the result of the task's tests and shows it with the task.
    pub fn set_test(&self, id: i64, test: &Test) -> Result<()> {
        let inner = self.lock();
        inner.store.set_test(id, test)?;
        inner.show_list()
    }

    /// The last result of the task's check.
    pub fn last_check(&self, id: i64) -> Result<Option<Test>> {
        self.lock().store.check(id)
    }

    pub fn set_check(&self, id: i64, check: &Test) -> Result<()> {
        self.lock().store.set_check(id, check)
    }

    /// Sends what is worth interrupting the user for, from now on.
    pub fn watch_notices(&self, notices: impl Fn(Notice) + Send + 'static) {
        self.lock().notices = Some(Box::new(notices));
    }

    /// Tells the screen about a task, if the task still exists.
    pub fn notify(&self, id: i64, kind: Kind) {
        self.lock().notify(id, kind, None);
    }

    /// Calls `hook` with the task whenever an agent finishes its turn.
    pub fn after_turn(&self, hook: impl Fn(i64) + Send + Sync + 'static) {
        self.lock().after_turn = Some(Arc::new(hook));
    }

    /// Where and how to run a task's app.
    pub fn run_command(&self, id: i64) -> Result<(PathBuf, Commands)> {
        let inner = self.lock();
        let task = inner.store.task(id)?;
        let commands = inner.store.commands(task.repo.as_ref())?;
        if commands.run.trim().is_empty() {
            return Err(Error::NoRunCommand);
        }
        Ok((task.worktree.into(), commands))
    }

    pub fn watch(&self, list: Channel<Vec<Task>>) -> Result<()> {
        let mut inner = self.lock();
        inner.list = Some(list);
        inner.show_list()
    }

    pub fn open(&self, id: i64, events: Channel<Vec<Value>>) -> Result<()> {
        let mut inner = self.lock();
        let _ = events.send(inner.store.events(id)?);
        // Kept apart from the conversation, and true also when no agent runs.
        if let Some(usage) = inner.store.usage(id)? {
            let _ = events.send(vec![usage]);
        }
        if let Some(live) = inner.live.get(&id) {
            let offers = live.offers.iter().flat_map(serde_json::to_value);
            let _ = events.send(offers.collect());
        }
        inner.open = Some((id, events));
        Ok(())
    }

    /// Creates a task in the open repository and gives `prompt` to its agent.
    pub fn create(
        &self,
        root: &Path,
        prompt: Ask,
        kind: Option<&str>,
        config: AgentConfig,
    ) -> Result<i64> {
        let repo = self.lock().repo.clone().ok_or(Error::NotARepository)?;
        // Before there is a task to clean up.
        images::check(&prompt.images)?;
        let title = prompt.text.trim().lines().next().unwrap_or_default();
        let (path, branch) = worktree::create(&repo, root, title)?;
        let id = self
            .lock()
            .store
            .add_task(&repo.path, title, &branch, &path, kind)?;
        let Commands { setup, env, .. } = self.lock().store.commands(&repo.path)?;
        if setup.trim().is_empty() {
            self.prompt(id, prompt, config)?;
            return Ok(id);
        }
        let preparing = Event::Preparing {
            command: setup.clone(),
        };
        {
            let mut inner = self.lock();
            inner.preparing.insert(id);
            inner.record(id, preparing)?;
        }
        let tasks = self.clone();
        tokio::spawn(async move {
            let run = tokio::task::spawn_blocking(move || commands::run(&setup, &path, &env));
            let (ok, output) = run.await.unwrap_or_else(|e| (false, e.to_string()));
            // A failed setup is shown, and the agent starts anyway: it can
            // often tell what is missing, and the user's message is not lost.
            let recorded = {
                let mut inner = tasks.lock();
                inner.preparing.remove(&id);
                inner.record(id, Event::Prepared { ok, output })
            };
            let started = recorded.and_then(|()| tasks.prompt(id, prompt, config));
            // The task may have been deleted in the meantime.
            if let Err(e) = started {
                eprintln!("task {id}: {e:?}");
            }
        });
        Ok(id)
    }

    /// Sends a message to the task's agent, which is started if needed.
    pub fn prompt(&self, id: i64, ask: impl Into<Ask>, mut config: AgentConfig) -> Result<()> {
        let Ask {
            text,
            files,
            images,
            mode,
            settings,
        } = ask.into();
        images::check(&images)?;
        let mut inner = self.lock();
        if inner.preparing.contains(&id) {
            return Err(Error::Outdated);
        }
        let task = inner.store.task(id)?;
        let worktree = Path::new(&task.worktree);
        let files: Vec<String> = files
            .into_iter()
            .filter(|file| files::is_file(worktree, file))
            .collect();
        let kept = images.iter().map(|image| inner.images.save(id, image));
        let prompt = Event::Prompt {
            text: text.clone(),
            files: files.clone(),
            images: kept.collect::<Result<_>>()?,
        };
        if !inner.live.contains_key(&id) {
            config
                .env
                .extend(inner.store.commands(task.repo.as_ref())?.env);
            let snapshots = self.take_snapshots(&task);
            let tasks = self.clone();
            let emit = Arc::new(move |event: Event| {
                if event.is_state() {
                    return tasks.lock().offer(id, event);
                }
                let ended = matches!(event, Event::TurnEnded { .. });
                let finished = matches!(
                    event,
                    Event::TurnEnded {
                        reason: StopReason::EndTurn
                    }
                );
                // These belong to the review, not to the conversation.
                let event = match event {
                    Event::Replies { replies, last } => {
                        if let Err(e) = tasks.lock().answer_comments(id, &replies, last) {
                            eprintln!("task {id}: {e:?}");
                        }
                        return;
                    }
                    event => event,
                };
                // The task may have been deleted in the meantime.
                if let Err(e) = tasks.lock().record(id, event) {
                    eprintln!("task {id}: {e:?}");
                }
                let hook = tasks.lock().after_turn.clone();
                if let Some(hook) = hook.filter(|_| finished) {
                    hook(id);
                }
                if ended {
                    let tasks = tasks.clone();
                    tokio::spawn(async move { tasks.summarize(id).await });
                }
            });
            match Agent::start(config, task.worktree.as_ref(), task.session, emit) {
                Ok(agent) => {
                    let live = Live {
                        agent,
                        offers: Vec::new(),
                        waiting: Vec::new(),
                        asking: Vec::new(),
                        subagents: HashMap::new(),
                        snapshots,
                        summarizing: false,
                        summarized: Vec::new(),
                    };
                    inner.live.insert(id, live);
                }
                Err(error) => {
                    inner.record(id, prompt)?;
                    return inner.record(id, Event::Stopped { error });
                }
            }
        }
        inner.record(id, prompt)?;
        // The agent does not see the files change, so it is told what the user
        // took back since it last worked.
        let undone = inner.store.untold_undos(id)?;
        let text = match undone.is_empty() {
            true => text,
            false => format!("{}\n\n{text}", undone_note(&undone)),
        };
        let files = files.iter().map(|file| worktree.join(file)).collect();
        inner.live[&id].agent.send(Command::Prompt {
            text,
            files,
            images,
            mode,
            settings: settings.into_iter().collect(),
        });
        inner.store.tell_undos(id)
    }

    /// Starts a thread that takes the task's snapshots, because git can be slow.
    /// It ends when the sender is dropped.
    fn take_snapshots(&self, task: &Task) -> Sender<Snapshot> {
        let (sender, requests) = channel::<Snapshot>();
        let tasks = self.clone();
        let task = task.clone();
        std::thread::spawn(move || {
            for request in requests {
                let (worktree, branch) = (task.worktree.as_ref(), task.branch.as_str());
                let saved = worktree::snapshot(worktree, branch).and_then(|snapshot| {
                    let store = &tasks.lock().store;
                    if let Some(commit) = &snapshot {
                        store.add_change(task.id, request.after.as_deref(), commit)?;
                    }
                    let Some(edge) = &request.turn else {
                        return Ok(());
                    };
                    let last = match snapshot {
                        Some(commit) => commit,
                        None => worktree::last_snapshot(worktree, branch)?,
                    };
                    match edge {
                        Edge::Start(prompt) => store.start_turn(task.id, prompt, &last),
                        Edge::End => store.end_turn(task.id, &last),
                    }
                });
                if let Err(e) = saved {
                    eprintln!("snapshot of task {}: {e:?}", task.id);
                }
            }
        });
        sender
    }

    /// The task's snapshots, including one of its current files.
    async fn changes(&self, task: &Task) -> Result<Vec<Change>> {
        let live = self
            .lock()
            .live
            .get(&task.id)
            .map(|live| live.snapshots.clone());
        let snapshots = live.unwrap_or_else(|| self.take_snapshots(task));
        let (done, taken) = oneshot::channel();
        let _ = snapshots.send(Snapshot {
            _done: Some(done),
            ..Default::default()
        });
        let _ = taken.await;
        self.lock().store.changes(task.id)
    }

    /// What the task would change in the repository's current branch.
    /// `range` leaves only a part of it: what changed between two snapshots.
    pub async fn review(&self, id: i64, range: Option<Range>) -> Result<Review> {
        let task = self.lock().store.task(id)?;
        let repo = Repo::open(task.repo.as_ref())?;
        if !Path::new(&task.worktree).exists() {
            // Delivered, and its folder deleted: nothing is left to review.
            return Ok(Review {
                hunks: Vec::new(),
                standing: Vec::new(),
                reviewed: Vec::new(),
                comments: Vec::new(),
                snapshot: None,
                target: repo.branch,
                conflicts: Vec::new(),
                root: task.worktree,
            });
        }
        let changes = self.changes(&task).await?;
        let snapshot = changes.last().map(|change| change.snapshot.clone());
        // A merge that the task has started already has the other side's changes.
        let base = match ship::merging(task.worktree.as_ref()) {
            Some(other) => review::base_of(&repo.path, &other)?,
            None => review::base(&repo.path, &task.branch)?,
        };
        let hunks = match &range {
            Some(range) => {
                let (from, part) = review::part(&repo.path, &changes, range)?;
                review::hunks(&repo.path, &from, part)?
            }
            None => review::hunks(&repo.path, &base, &changes)?,
        };
        let conflicts = match &snapshot {
            Some(snapshot) => ship::conflicts(&repo.path, &base, snapshot)?,
            None => Vec::new(),
        };
        let comments = self.lock().store.comments(id)?;
        let standing = match &snapshot {
            Some(snapshot) => review::standing(&repo.path, snapshot, &comments),
            None => Vec::new(),
        };
        let store = &self.lock().store;
        Ok(Review {
            hunks,
            standing,
            reviewed: store.reviewed(id)?,
            comments,
            snapshot,
            target: repo.branch,
            conflicts,
            root: task.worktree,
        })
    }

    /// The task's history: each turn of the agent, and what changed outside them.
    pub async fn timeline(&self, id: i64) -> Result<Vec<Stretch>> {
        let task = self.lock().store.task(id)?;
        let changes = self.changes(&task).await?;
        let repo = Repo::open(task.repo.as_ref())?;
        let (mut turns, undos, working) = {
            let inner = self.lock();
            let store = &inner.store;
            let mut others = store.undos(id)?;
            others.extend(store.updates(id)?);
            (store.turns(id)?, others, inner.is_working(&task))
        };
        // In the order of the snapshots that they start at. Nothing is taken
        // back while the agent works, so a turn that starts at the same one
        // came first.
        turns.extend(undos);
        let position = |commit: &str| changes.iter().position(|c| c.snapshot == commit);
        turns.sort_by_key(|turn| position(&turn.start).map_or(0, |i| i + 1));
        review::timeline(&repo.path, &changes, &turns, working)
    }

    /// Takes some of the task's changes back from its files. They become what
    /// they were before those changes, and the rest stays. Nothing is touched
    /// if later changes are in the way.
    pub async fn undo(&self, id: i64, undo: Undo) -> Result<()> {
        let task = self.lock().store.task(id)?;
        let idle = |tasks: &Self| {
            let inner = tasks.lock();
            !inner.is_working(&task) && !inner.preparing.contains(&id)
        };
        if !idle(self) {
            return Err(Error::Outdated);
        }
        let changes = self.changes(&task).await?;
        let before = changes.last().ok_or(Error::Outdated)?.snapshot.clone();
        let repo = Repo::open(task.repo.as_ref())?;
        let patch = match &undo {
            Undo::Part(range) => {
                let (from, _) = review::part(&repo.path, &changes, range)?;
                review::patch(&repo.path, &from, &range.to, None)?
            }
            Undo::Hunks { snapshot, hunks } => {
                if *snapshot != before {
                    return Err(Error::Outdated);
                }
                let base = match ship::merging(task.worktree.as_ref()) {
                    Some(other) => review::base_of(&repo.path, &other)?,
                    None => review::base(&repo.path, &task.branch)?,
                };
                review::patch(&repo.path, &base, &before, Some(hunks))?
            }
        };
        if patch.files.is_empty() || !idle(self) {
            return Err(Error::Outdated);
        }
        review::take_back(task.worktree.as_ref(), &patch)?;
        let after = self.changes(&task).await?;
        let after = &after.last().ok_or(Error::Outdated)?.snapshot;
        let files = patch.files.join("\n");
        self.lock().store.add_undo(id, &before, after, &files)
    }

    /// How the branch of each task of the open repository stands next to the
    /// repository's current branch, which is returned too.
    pub async fn branches(&self) -> Result<(Option<String>, Vec<Branch>)> {
        let (repo, tasks) = {
            let inner = self.lock();
            let Some(repo) = &inner.repo else {
                return Ok((None, Vec::new()));
            };
            let tasks = inner.store.tasks(&repo.path)?;
            let mut with_requests = Vec::new();
            for task in tasks {
                let asked = inner.store.has_pull_request(task.id)?;
                with_requests.push((task, asked));
            }
            (repo.path.clone(), with_requests)
        };
        // Git, and the size of whole folders, can be slow.
        let read = tokio::task::spawn_blocking(move || {
            let target = Repo::open(&repo)?.branch;
            let branches = tasks.into_iter().map(|(task, pull_request)| {
                let worktree = Path::new(&task.worktree);
                // A branch that git cannot tell about is shown as one without a folder.
                let state = branches::state(&repo, worktree, &task.branch).unwrap_or_default();
                let delivered = task.status == Status::Done && state.folder.is_some();
                Branch {
                    task: task.id,
                    pull_request,
                    size: delivered.then(|| branches::size(worktree)),
                    ..state
                }
            });
            Ok::<_, Error>((target, branches.collect()))
        });
        read.await.map_err(|e| Error::Git(e.to_string()))?
    }

    /// Brings the repository's current branch into the task, if that needs no
    /// help: nothing is touched when the two changed the same lines, or while
    /// the agent works.
    pub async fn update(&self, id: i64) -> Result<()> {
        let task = self.lock().store.task(id)?;
        let idle = |tasks: &Self| {
            let inner = tasks.lock();
            !inner.is_working(&task) && !inner.preparing.contains(&id)
        };
        let worktree: &Path = task.worktree.as_ref();
        let repo = Repo::open(task.repo.as_ref())?;
        let target = repo.branch.ok_or(Error::Outdated)?;
        if !idle(self) || ship::merging(worktree).is_some() {
            return Err(Error::Outdated);
        }
        // A snapshot of the files as they are, to tell them from what comes.
        self.changes(&task).await?;
        let before = worktree::last_snapshot(worktree, &task.branch)?;
        let base = review::base(&repo.path, &task.branch)?;
        let conflicts = ship::conflicts(&repo.path, &base, &before)?;
        if !conflicts.is_empty() {
            return Err(Error::Conflicts(conflicts.join("\n")));
        }
        if !idle(self) || !ship::update(worktree, &target, &task.title)? {
            return Ok(());
        }
        self.changes(&task).await?;
        let after = worktree::last_snapshot(worktree, &task.branch)?;
        if after != before {
            self.lock().store.add_update(id, &before, &after, &target)?;
        }
        Ok(())
    }

    /// Deletes the folder and the branch of a task that was delivered, and
    /// keeps its conversation. Only if its branch is in the repository's
    /// current branch or has a pull request, so that the work is somewhere else.
    pub async fn clean(&self, id: i64) -> Result<()> {
        let (task, asked) = {
            let inner = self.lock();
            (inner.store.task(id)?, inner.store.has_pull_request(id)?)
        };
        let repo: &Path = task.repo.as_ref();
        let working = self.lock().live.contains_key(&id);
        if task.status != Status::Done
            || working
            || !(asked || branches::merged(repo, &task.branch))
        {
            return Err(Error::Outdated);
        }
        worktree::remove(repo, task.worktree.as_ref(), &task.branch)?;
        self.lock().show_list()
    }

    /// Lines of a file that the diff leaves out, as the reviewed snapshot has them.
    pub async fn context(
        &self,
        id: i64,
        snapshot: &str,
        file: &str,
        from: u32,
        to: u32,
    ) -> Result<review::Context> {
        let task = self.lock().store.task(id)?;
        let changes = self.changes(&task).await?;
        // Only what the review is about, not whatever else the repository has.
        if !changes.iter().any(|change| change.snapshot == snapshot) {
            return Err(Error::Outdated);
        }
        let repo = Repo::open(task.repo.as_ref())?;
        review::context(&repo.path, snapshot, file, from, to)
    }

    /// Fails unless the task is still what the user approved.
    async fn check(&self, id: i64, approval: &Approval) -> Result<(Task, Repo)> {
        let task = self.lock().store.task(id)?;
        let changes = self.changes(&task).await?;
        let repo = Repo::open(task.repo.as_ref())?;
        if self.lock().is_working(&task)
            || changes.last().map(|change| &change.snapshot) != Some(&approval.snapshot)
            || repo.branch.as_ref() != Some(&approval.target)
        {
            return Err(Error::Outdated);
        }
        Ok((task, repo))
    }

    /// Commits the task and merges it into the repository's current branch.
    pub async fn approve(&self, id: i64, approval: Approval) -> Result<()> {
        let (task, repo) = self.check(id, &approval).await?;
        let Approval {
            target, message, ..
        } = approval;
        let merge = format!("Merge branch '{}' into {target}", task.branch);
        // The agent may have committed everything itself.
        let message = match ship::commit(task.worktree.as_ref(), &message)? {
            true => merge,
            false => message,
        };
        ship::merge(&repo.path, &task.branch, &message)?;
        self.lock().record(id, Event::Merged { branch: target })
    }

    /// Commits the task, sends its branch to the remote and opens a pull request
    /// into the repository's current branch, unless it has one.
    pub async fn open_pull_request(&self, id: i64, approval: Approval) -> Result<()> {
        let (task, repo) = self.check(id, &approval).await?;
        let Approval {
            target, message, ..
        } = approval;
        // The network can be slow.
        let sent = tokio::task::spawn_blocking(move || {
            ship::check_github(&repo.path)?;
            ship::commit(task.worktree.as_ref(), &message)?;
            ship::push(&repo.path, &task.branch)?;
            ship::pull_request(&repo.path, &task.branch, &target, &message)
        });
        let url = sent.await.map_err(|e| Error::GitHub(e.to_string()))??;
        self.lock().record(id, Event::PullRequest { url })
    }

    pub async fn show_pull_request(&self, id: i64) -> Result<()> {
        let task = self.lock().store.task(id)?;
        let shown = tokio::task::spawn_blocking(move || {
            ship::show_pull_request(task.repo.as_ref(), &task.branch)
        });
        shown.await.map_err(|e| Error::GitHub(e.to_string()))?
    }

    /// Brings the repository's current branch into the task and asks the agent,
    /// with `prompt`, to resolve the conflicts.
    pub fn resolve(&self, id: i64, prompt: String, config: AgentConfig) -> Result<()> {
        let task = self.lock().store.task(id)?;
        if self.lock().is_working(&task) {
            return Err(Error::Outdated);
        }
        let target = Repo::open(task.repo.as_ref())?
            .branch
            .ok_or(Error::Outdated)?;
        ship::bring(task.worktree.as_ref(), &target, &task.title)?;
        self.prompt(id, prompt, config)
    }

    /// Asks the agent to describe its changes, if there are new ones.
    async fn summarize(&self, id: i64) {
        let summarizing = |live: &Live| live.summarizing;
        if !self.lock().live.get(&id).is_some_and(summarizing) {
            return;
        }
        let review = self.review(id, None).await;
        let mut inner = self.lock();
        // The comments that the agent was sent in this turn. It is asked once
        // what it did about each, whether it answers or not.
        let comments = inner.store.waiting_comments(id).unwrap_or_default();
        for comment in &comments {
            let _ = inner.store.ask_comment(comment.id);
        }
        let Some(live) = inner.live.get_mut(&id) else {
            return;
        };
        let mut hunks = review.map(|review| review.hunks).unwrap_or_default();
        let ids: Vec<_> = hunks.iter().map(|hunk| hunk.id.clone()).collect();
        // What it described already is not asked again.
        if ids == live.summarized {
            hunks.clear();
        }
        if hunks.is_empty() && comments.is_empty() {
            live.summarizing = false;
            let _ = inner.show_list();
        } else {
            if !hunks.is_empty() {
                live.summarized = ids;
            }
            live.agent.send(Command::Summarize { hunks, comments });
        }
    }

    pub fn set_reviewed(&self, id: i64, hunks: &[String], reviewed: bool) -> Result<()> {
        let store = &self.lock().store;
        hunks
            .iter()
            .try_for_each(|hunk| store.set_reviewed(id, hunk, reviewed))
    }

    pub fn add_comment(&self, id: i64, comment: &Comment) -> Result<i64> {
        self.lock().store.add_comment(id, comment)
    }

    /// Records that the agent was sent these comments with the last request.
    pub fn send_comments(&self, comments: &[i64]) -> Result<()> {
        let store = &self.lock().store;
        comments.iter().try_for_each(|id| store.send_comment(*id))
    }

    /// Adds what the user says under a comment, to send with the next request.
    /// Returns its id.
    pub fn reply_to_comment(&self, comment: i64, text: &str) -> Result<i64> {
        self.lock().store.add_reply(comment, false, text)
    }

    pub fn resolve_comment(&self, comment: i64, resolved: bool) -> Result<()> {
        self.lock().store.resolve_comment(comment, resolved)
    }

    pub fn delete_comments(&self, comments: &[i64]) -> Result<()> {
        let store = &self.lock().store;
        comments.iter().try_for_each(|id| store.delete_comment(*id))
    }

    pub fn cancel(&self, id: i64) -> Result<()> {
        let mut inner = self.lock();
        if let Some(live) = inner.live.get(&id) {
            live.agent.send(Command::Cancel);
            inner.record(id, Event::Cancelled)?;
        }
        Ok(())
    }

    pub fn answer(&self, id: i64, request: String, option_id: String) -> Result<()> {
        let mut inner = self.lock();
        if let Some(live) = inner.live.get(&id) {
            let from = live.waiting.iter().find(|waits| waits.id == request);
            let child = from.and_then(|waits| waits.from.clone());
            live.agent.send(Command::Answer {
                id: request.clone(),
                option_id,
            });
            inner.record(id, within(child, Event::Answered { id: request }))?;
        }
        Ok(())
    }

    /// The page that a question of the task's agent asks the user to go to,
    /// if the question still waits and asks that.
    pub fn link(&self, id: i64, question: &str) -> Option<String> {
        let inner = self.lock();
        let asking = &inner.live.get(&id)?.asking;
        let asked = asking.iter().find(|asked| asked.id == question)?;
        asked.link.clone()
    }

    /// Answers a question of the task's agent.
    pub fn reply(&self, id: i64, question: String, reply: Reply) -> Result<()> {
        let mut inner = self.lock();
        if let Some(live) = inner.live.get(&id) {
            let Some(asked) = live.asking.iter().find(|asked| asked.id == question) else {
                return Ok(());
            };
            let child = asked.from.clone();
            let (id_, reply_) = (question.clone(), reply.clone());
            live.agent.send(Command::Reply {
                id: id_,
                reply: reply_,
            });
            let id_ = question;
            inner.record(id, within(child, Event::Replied { id: id_, reply }))?;
        }
        Ok(())
    }

    /// Asks the task's agent to work in another of its modes. Does nothing
    /// when the agent is not running: a mode lasts as long as its session.
    pub fn set_mode(&self, id: i64, mode: String) {
        if let Some(live) = self.lock().live.get(&id) {
            live.agent.send(Command::Mode { id: mode });
        }
    }

    /// Asks the task's agent to change one of its settings, such as its
    /// model. Does nothing when the agent is not running, like a mode.
    pub fn set_setting(&self, id: i64, setting: String, value: String) {
        if let Some(live) = self.lock().live.get(&id) {
            live.agent.send(Command::Set { setting, value });
        }
    }

    /// Deletes a task with its worktree and branch.
    pub async fn delete(&self, id: i64) -> Result<()> {
        let live = self.lock().live.remove(&id);
        if let Some(live) = live {
            live.agent.stop().await;
            // Still right if the task stays because git fails below.
            self.lock().record(id, Event::Interrupted)?;
        }
        let task = self.lock().store.task(id)?;
        worktree::remove(task.repo.as_ref(), task.worktree.as_ref(), &task.branch)?;
        let inner = self.lock();
        inner.store.delete_task(id)?;
        inner.images.delete(id);
        inner.show_list()
    }

    /// Stops every agent and waits until their processes are gone.
    pub async fn stop_all(&self) {
        let live = std::mem::take(&mut self.lock().live);
        let mut stopping = JoinSet::new();
        for live in live.into_values() {
            stopping.spawn(live.agent.stop());
        }
        while stopping.join_next().await.is_some() {}
    }
}

/// Says that `event` happened in the subagent's session, if in one.
fn within(child: Option<Subagent>, event: Event) -> Event {
    match child {
        Some(child) => Event::Child {
            session: child.session,
            event: Box::new(event),
        },
        None => event,
    }
}

/// Tells the agent which files the user took changes back from.
fn undone_note(undone: &[String]) -> String {
    let mut files: Vec<&str> = undone.iter().flat_map(|files| files.lines()).collect();
    files.sort_unstable();
    files.dedup();
    format!(
        "[Note from Touge: since your last turn, the user undid some of the changes in these \
         files. Read them again before you edit them, and do not restore what was undone unless \
         asked.\n{}]",
        files.join("\n")
    )
}

impl Inner {
    /// Keeps what the agent says that it did about comments of the review.
    /// With `last`, nothing else is expected from the agent after the turn.
    fn answer_comments(&mut self, id: i64, replies: &[(i64, String)], last: bool) -> Result<()> {
        for (comment, text) in replies {
            self.store.add_reply(*comment, true, text)?;
        }
        if last && let Some(live) = self.live.get_mut(&id) {
            live.summarizing = false;
        }
        self.show_list()
    }

    fn is_working(&self, task: &Task) -> bool {
        matches!(task.status, Status::Running | Status::Approval)
            || self.live.get(&task.id).is_some_and(|live| live.summarizing)
    }

    fn show_list(&self) -> Result<()> {
        if let (Some(list), Some(repo)) = (&self.list, &self.repo) {
            let mut tasks = self.store.tasks(&repo.path)?;
            for task in &mut tasks {
                if let Some(live) = self.live.get(&task.id) {
                    task.requests = live.waiting.clone();
                    task.questions = live.asking.clone();
                    if live.summarizing {
                        task.status = Status::Running;
                        task.activity = None;
                    }
                }
                task.gone = !Path::new(&task.worktree).exists();
                let test = self.store.test(task.id)?;
                task.tests_failed = test.is_some_and(|test| test.status == tester::Status::Failed);
            }
            // Fails only when the window is gone.
            let _ = list.send(tasks);
        }
        Ok(())
    }

    /// Keeps what a task's session offers and shows it. Nothing is saved but
    /// the usage: the rest is only true while the agent runs.
    fn offer(&mut self, id: i64, event: Event) {
        if matches!(event, Event::Usage { .. }) {
            // Losing it only leaves an older number on the screen.
            let _ = self.store.set_usage(id, &event);
        }
        if let (Some((open, events)), Ok(shown)) = (&self.open, serde_json::to_value(&event))
            && *open == id
        {
            let _ = events.send(vec![shown]);
        }
        if let Some(live) = self.live.get_mut(&id) {
            let kind = std::mem::discriminant(&event);
            live.offers
                .retain(|old| std::mem::discriminant(old) != kind);
            live.offers.push(event);
        }
    }

    /// Saves what happened in a task and shows it.
    fn record(&mut self, id: i64, event: Event) -> Result<()> {
        let saved = self.store.add_event(id, &event)?;
        if let Some((open, events)) = &self.open
            && *open == id
        {
            let _ = events.send(vec![saved]);
        }

        if let Some(live) = self.live.get(&id) {
            // Fails only if the thread has panicked. A subagent's tool call
            // changes the same files as the task's own.
            match event.inner() {
                Event::Tool { tool }
                    if matches!(
                        tool.status,
                        Some(ToolCallStatus::Completed | ToolCallStatus::Failed)
                    ) =>
                {
                    let _ = live.snapshots.send(Snapshot {
                        after: Some(tool.id.clone()),
                        ..Default::default()
                    });
                }
                // Catches what the user or a late process changed, and marks
                // where the turn starts and ends.
                Event::Prompt { text, .. } => {
                    let _ = live.snapshots.send(Snapshot {
                        turn: Some(Edge::Start(text.clone())),
                        ..Default::default()
                    });
                }
                Event::TurnEnded { .. } | Event::TurnFailed { .. } | Event::Stopped { .. } => {
                    let _ = live.snapshots.send(Snapshot {
                        turn: Some(Edge::End),
                        ..Default::default()
                    });
                }
                _ => {}
            }
        }

        let before = self.store.task(id)?;
        let mut task = before.clone();
        // These change what the list shows without changing the stored task.
        let shown = matches!(
            event.inner(),
            Event::Summary { .. }
                | Event::Permission { .. }
                | Event::Answered { .. }
                | Event::Question { .. }
                | Event::Replied { .. }
                | Event::Cancelled
        );
        let notice = attention::kind(before.status, &event);
        self.apply(&mut task, None, event);
        if task != before {
            self.store.update_task(&task)?;
        }
        if task != before || shown {
            self.show_list()?;
        }
        if let Some((kind, detail)) = notice {
            self.notify(id, kind, detail);
        }
        Ok(())
    }

    fn notify(&self, id: i64, kind: Kind, detail: Option<String>) {
        if let (Some(notices), Ok(task)) = (&self.notices, self.store.task(id)) {
            let (task, title) = (id, task.title);
            notices(Notice {
                task,
                title,
                kind,
                detail,
            });
        }
    }

    /// Updates the task's state after `event`. `child` is the subagent's
    /// session that the event happened in, if in one.
    fn apply(&mut self, task: &mut Task, child: Option<String>, event: Event) {
        let live = self.live.get(&task.id);
        let from = child.clone().map(|session| Subagent {
            title: live.and_then(|live| live.subagents.get(&session).cloned()),
            session,
        });
        match event {
            Event::Ready { agent, session, .. } => {
                task.agent = agent;
                task.session = Some(session);
            }
            Event::Preparing { command } => {
                task.status = Status::Running;
                task.activity = Some(command);
            }
            Event::Prepared { .. } => {}
            Event::Prompt { .. } => {
                task.status = Status::Running;
                task.activity = None;
            }
            Event::Text { .. }
            | Event::Thought { .. }
            | Event::Plan { .. }
            | Event::PlanText { .. }
            | Event::PlanRemoved { .. }
            | Event::Compaction { .. }
            | Event::CompactionSummary { .. }
            | Event::Message { .. }
            | Event::MessagePiece { .. }
            // Whatever it says, a notice does not stop the agent's work.
            | Event::Notice { .. } => {}
            Event::Subagent { session, title, .. } => {
                if let (Some(live), Some(title)) = (self.live.get_mut(&task.id), title) {
                    match title {
                        Some(title) => live.subagents.insert(session, title),
                        None => live.subagents.remove(&session),
                    };
                }
            }
            // What a subagent says and does is the agent's to follow. Only
            // what it waits for from the user changes the task.
            Event::Child { session, event } => {
                if matches!(
                    *event,
                    Event::Permission { .. }
                        | Event::Answered { .. }
                        | Event::Question { .. }
                        | Event::Replied { .. }
                        | Event::Subagent { .. }
                        | Event::Cancelled
                ) {
                    self.apply(task, Some(session), *event);
                }
            }
            // Never get here: they are not part of the conversation.
            Event::Commands { .. }
            | Event::Modes { .. }
            | Event::Settings { .. }
            | Event::Usage { .. }
            | Event::Accepts { .. } => {}
            Event::Tool { tool } => task.activity = tool.title.or(task.activity.take()),
            Event::Permission { id, tool, options } => {
                task.status = Status::Approval;
                task.activity = tool.title.clone().or(task.activity.take());
                if let Some(live) = self.live.get_mut(&task.id) {
                    live.waiting.push(Request {
                        id,
                        tool,
                        options,
                        from,
                    });
                }
            }
            // Already answered for the user.
            Event::Question { shown: false, .. } => {}
            // The question was answered when the user went to its page.
            Event::Finished { .. } => {}
            Event::Question {
                id, message, link, ..
            } => {
                task.status = Status::Approval;
                if let Some(live) = self.live.get_mut(&task.id) {
                    live.asking.push(Asked {
                        id,
                        message,
                        link,
                        from,
                    });
                }
            }
            Event::Replied { id, .. } => {
                if let Some(live) = self.live.get_mut(&task.id) {
                    live.asking.retain(|asked| asked.id != id);
                    if live.waiting.is_empty() && live.asking.is_empty() {
                        task.status = Status::Running;
                    }
                }
            }
            Event::Answered { id } => {
                if let Some(live) = self.live.get_mut(&task.id) {
                    live.waiting.retain(|request| request.id != id);
                    if live.waiting.is_empty() && live.asking.is_empty() {
                        task.status = Status::Running;
                    }
                }
            }
            Event::Cancelled => {
                if let Some(live) = self.live.get_mut(&task.id) {
                    // Stopping the turn leaves what the subagents wait for,
                    // until each of them stops.
                    let closed = |from: &Option<Subagent>| {
                        from.as_ref().map(|from| &from.session) == child.as_ref()
                    };
                    live.waiting.retain(|request| !closed(&request.from));
                    live.asking.retain(|asked| !closed(&asked.from));
                    let free = live.waiting.is_empty() && live.asking.is_empty();
                    let resumes = match child {
                        Some(_) => free && task.status == Status::Approval,
                        None => !live.summarizing,
                    };
                    if resumes {
                        task.status = Status::Running;
                    }
                }
            }
            Event::Summary { .. } => {
                if let Some(live) = self.live.get_mut(&task.id) {
                    live.summarizing = false;
                }
            }
            // Kept with the comments before it gets here.
            Event::Replies { .. } => {}
            Event::Merged { .. } | Event::PullRequest { .. } => task.status = Status::Done,
            Event::TurnEnded { reason } => {
                if let Some(live) = self.live.get_mut(&task.id) {
                    live.summarizing = reason == StopReason::EndTurn;
                }
                task.status = match reason {
                    StopReason::EndTurn => Status::Review,
                    _ => Status::Stopped,
                };
            }
            Event::TurnFailed { .. } | Event::Interrupted => task.status = Status::Stopped,
            Event::Stopped { .. } => {
                task.status = Status::Stopped;
                self.live.remove(&task.id);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use tempfile::TempDir;

    use super::*;
    use crate::repo::git;

    /// Touge with a repository open, in folders of its own.
    struct App {
        tasks: Tasks,
        repo: TempDir,
        root: TempDir,
        data: TempDir,
    }

    impl App {
        fn new() -> Self {
            let (repo, data) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
            let opened = worktree::tests::repo(repo.path());
            for (name, value) in [("user.name", "t"), ("user.email", "t@t")] {
                git(repo.path(), &["config", name, value]).unwrap();
            }
            let tasks = Self::start(&data);
            tasks.open_repo(&opened).unwrap();
            let root = tempfile::tempdir().unwrap();
            Self {
                tasks,
                repo,
                root,
                data,
            }
        }

        fn start(data: &TempDir) -> Tasks {
            let store = Store::open(&data.path().join("touge.db")).unwrap();
            Tasks::new(store, data.path().join("images")).unwrap()
        }

        /// A task whose agent runs `command`. Returns its id and its folder.
        fn task(&self, command: &str, args: &[&str]) -> (i64, PathBuf) {
            let config = AgentConfig {
                command: command.into(),
                args: args.iter().map(|&arg| arg.into()).collect(),
                env: BTreeMap::new(),
            };
            let ask = String::from("Change a").into();
            let id = self.tasks.create(self.root.path(), ask, None, config);
            let id = id.unwrap();
            (id, self.tasks.worktree(id).unwrap())
        }

        /// A task whose agent could not start, so that only the test changes its files.
        fn idle_task(&self) -> (i64, PathBuf) {
            self.task("touge-no-such-agent", &[])
        }

        fn status(&self, id: i64) -> Status {
            self.tasks.lock().store.task(id).unwrap().status
        }

        fn read(&self) -> String {
            fs::read_to_string(self.repo.path().join("a.txt")).unwrap()
        }
    }

    fn approval(review: &Review) -> Approval {
        Approval {
            snapshot: review.snapshot.clone().unwrap(),
            target: review.target.clone().unwrap(),
            message: "Change a".into(),
        }
    }

    #[tokio::test]
    async fn keeps_the_message_of_a_task_whose_agent_does_not_start() {
        let app = App::new();
        let (id, _) = app.idle_task();

        assert_eq!(app.status(id), Status::Stopped);
        let events = app.tasks.lock().store.events(id).unwrap();
        let types: Vec<_> = events.iter().map(|event| &event["type"]).collect();
        assert_eq!(types, ["prompt", "stopped"]);
        assert_eq!(events[0]["text"], "Change a");
    }

    #[tokio::test]
    async fn merges_only_what_the_user_reviewed() {
        let app = App::new();
        let (id, folder) = app.idle_task();
        fs::write(folder.join("a.txt"), "reviewed\n").unwrap();
        let review = app.tasks.review(id, None).await.unwrap();
        assert_eq!(review.hunks.len(), 1);

        // The files change after the user read them.
        fs::write(folder.join("a.txt"), "not reviewed\n").unwrap();
        let approved = app.tasks.approve(id, approval(&review)).await;
        assert_eq!(approved, Err(Error::Outdated));
        assert_eq!(app.read(), "a\n");

        // Now they are read again, and the user is on another branch.
        let review = app.tasks.review(id, None).await.unwrap();
        git(app.repo.path(), &["checkout", "-b", "other"]).unwrap();
        let approved = app.tasks.approve(id, approval(&review)).await;
        assert_eq!(approved, Err(Error::Outdated));
        git(app.repo.path(), &["checkout", "main"]).unwrap();
        assert_eq!(app.read(), "a\n");

        app.tasks.approve(id, approval(&review)).await.unwrap();
        assert_eq!(app.read(), "not reviewed\n");
        assert_eq!(app.status(id), Status::Done);
    }

    #[tokio::test]
    async fn cleans_a_task_only_after_it_is_delivered() {
        let app = App::new();
        let (id, folder) = app.idle_task();
        fs::write(folder.join("a.txt"), "task\n").unwrap();
        assert_eq!(app.tasks.clean(id).await, Err(Error::Outdated));
        assert!(folder.exists());

        let review = app.tasks.review(id, None).await.unwrap();
        app.tasks.approve(id, approval(&review)).await.unwrap();
        app.tasks.clean(id).await.unwrap();

        assert!(!folder.exists());
        // The conversation stays, and there is nothing left to review.
        assert!(!app.tasks.lock().store.events(id).unwrap().is_empty());
        assert!(app.tasks.review(id, None).await.unwrap().hunks.is_empty());
        assert_eq!(app.read(), "task\n");
    }

    #[tokio::test]
    async fn takes_back_one_change_and_remembers_to_tell_the_agent() {
        let app = App::new();
        let (id, folder) = app.idle_task();
        fs::write(folder.join("a.txt"), "task\n").unwrap();
        fs::write(folder.join("b.txt"), "b\n").unwrap();
        let review = app.tasks.review(id, None).await.unwrap();
        let of_a = review.hunks.iter().filter(|hunk| hunk.file == "a.txt");
        let hunks: Vec<_> = of_a.map(|hunk| hunk.id.clone()).collect();
        let undo = |snapshot: &str| Undo::Hunks {
            snapshot: snapshot.into(),
            hunks: hunks.clone(),
        };

        let old = app.tasks.undo(id, undo("an older snapshot")).await;
        assert_eq!(old, Err(Error::Outdated));
        let snapshot = review.snapshot.unwrap();
        app.tasks.undo(id, undo(&snapshot)).await.unwrap();

        assert_eq!(fs::read_to_string(folder.join("a.txt")).unwrap(), "a\n");
        assert!(folder.join("b.txt").exists());
        let untold = app.tasks.lock().store.untold_undos(id).unwrap();
        assert_eq!(untold, ["a.txt"]);
        assert!(undone_note(&untold).contains("\na.txt]"));
    }

    #[tokio::test]
    async fn deletes_a_task_with_its_folder_and_branch() {
        let app = App::new();
        let (id, folder) = app.idle_task();
        fs::write(folder.join("new.txt"), "").unwrap();

        app.tasks.delete(id).await.unwrap();

        assert!(!folder.exists());
        assert!(app.tasks.lock().store.task(id).is_err());
        let branches = git(app.repo.path(), &["branch", "--format=%(refname:short)"]);
        assert_eq!(branches.unwrap(), "main");
    }

    #[tokio::test]
    async fn stops_the_tasks_that_were_working_when_touge_closed() {
        let app = App::new();
        let (id, _) = app.idle_task();
        {
            let inner = app.tasks.lock();
            let mut task = inner.store.task(id).unwrap();
            task.status = Status::Approval;
            inner.store.update_task(&task).unwrap();
        }

        let restarted = App::start(&app.data);
        let task = restarted.lock().store.task(id).unwrap();
        assert_eq!(task.status, Status::Stopped);
    }

    /// The agent is a program that says nothing, and the test speaks for it.
    #[cfg(unix)]
    #[tokio::test]
    async fn waits_until_every_request_is_answered() {
        let app = App::new();
        let (id, _) = app.task("sleep", &["30"]);
        let permission = |request: &str| Event::Permission {
            id: request.into(),
            tool: Tool::titled(request, "Edit a.txt"),
            options: Vec::new(),
        };
        let child = Some(Subagent {
            session: "child".into(),
            title: None,
        });
        let record = |event| app.tasks.lock().record(id, event).unwrap();
        assert_eq!(app.status(id), Status::Running);

        record(permission("own"));
        record(within(child, permission("subagent's")));
        assert_eq!(app.status(id), Status::Approval);

        app.tasks.answer(id, "own".into(), "allow".into()).unwrap();
        assert_eq!(app.status(id), Status::Approval);
        let answered = app.tasks.answer(id, "subagent's".into(), "allow".into());
        answered.unwrap();
        assert_eq!(app.status(id), Status::Running);

        // The files cannot be delivered while the agent works on them.
        let review = app.tasks.review(id, None).await.unwrap();
        assert!(review.snapshot.is_none());
        record(Event::TurnEnded {
            reason: StopReason::EndTurn,
        });
        assert_eq!(app.status(id), Status::Review);
        app.tasks.stop_all().await;
    }
}
