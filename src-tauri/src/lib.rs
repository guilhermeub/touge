mod agent;
mod commands;
mod config;
mod error;
mod repo;
mod review;
mod runner;
mod shell_path;
mod ship;
mod store;
mod summary;
mod tasks;
mod worktree;

use serde_json::Value;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, RunEvent, State};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::oneshot;

use commands::Commands;
use config::AgentConfig;
use error::{Error, Result};
use repo::Repo;
use review::{Comment, Review};
use runner::{RunUpdate, Runner};
use ship::Approval;
use store::Store;
use tasks::{Task, Tasks};

/// Lets the user pick a folder. Returns `None` if they cancel.
#[tauri::command]
async fn pick_repository(app: AppHandle, tasks: State<'_, Tasks>) -> Result<Option<Repo>> {
    let (tx, rx) = oneshot::channel();
    app.dialog().file().pick_folder(move |folder| {
        let _ = tx.send(folder);
    });
    let Some(folder) = rx.await.ok().flatten() else {
        return Ok(None);
    };
    let folder = folder.into_path().map_err(|e| Error::Git(e.to_string()))?;
    let repo = Repo::open(&folder)?;
    tasks.open_repo(&repo)?;
    Ok(Some(repo))
}

/// Opens the repository of the previous launch, if it is still there.
#[tauri::command]
async fn reopen_repository(tasks: State<'_, Tasks>) -> Result<Option<Repo>> {
    let repo = tasks.last_repo()?;
    if let Some(repo) = &repo {
        tasks.open_repo(repo)?;
    }
    Ok(repo)
}

/// The commands of the open repository.
#[tauri::command]
async fn repository_commands(tasks: State<'_, Tasks>) -> Result<Commands> {
    tasks.commands()
}

#[tauri::command]
async fn set_repository_commands(tasks: State<'_, Tasks>, commands: Commands) -> Result<()> {
    tasks.set_commands(&commands)
}

/// Sends the open repository's tasks now and whenever one of them changes.
#[tauri::command]
async fn watch_tasks(tasks: State<'_, Tasks>, list: Channel<Vec<Task>>) -> Result<()> {
    tasks.watch(list)
}

/// Sends a task's conversation so far, then each new event.
#[tauri::command]
async fn open_task(tasks: State<'_, Tasks>, id: i64, events: Channel<Vec<Value>>) -> Result<()> {
    tasks.open(id, events)
}

#[tauri::command]
async fn create_task(app: AppHandle, tasks: State<'_, Tasks>, prompt: String) -> Result<i64> {
    let config = agent_config(&app).await?;
    let home = app
        .path()
        .home_dir()
        .map_err(|e| Error::Config(e.to_string()))?;
    tasks.create(&home.join(WORKTREES), prompt, config)
}

#[tauri::command]
async fn prompt_task(
    app: AppHandle,
    tasks: State<'_, Tasks>,
    id: i64,
    prompt: String,
) -> Result<()> {
    tasks.prompt(id, prompt, agent_config(&app).await?)
}

#[tauri::command]
async fn cancel_task(tasks: State<'_, Tasks>, id: i64) -> Result<()> {
    tasks.cancel(id)
}

/// Answers a permission request of a task's agent.
#[tauri::command]
async fn answer_task(
    tasks: State<'_, Tasks>,
    id: i64,
    request: String,
    option: String,
) -> Result<()> {
    tasks.answer(id, request, option)
}

/// Returns what a task would change in the repository's current branch.
#[tauri::command]
async fn review_task(tasks: State<'_, Tasks>, id: i64) -> Result<Review> {
    tasks.review(id).await
}

#[tauri::command]
async fn set_reviewed(
    tasks: State<'_, Tasks>,
    id: i64,
    hunks: Vec<String>,
    reviewed: bool,
) -> Result<()> {
    tasks.set_reviewed(id, &hunks, reviewed)
}

/// Saves a comment for later and returns its id.
#[tauri::command]
async fn add_comment(tasks: State<'_, Tasks>, id: i64, comment: Comment) -> Result<i64> {
    tasks.add_comment(id, &comment)
}

#[tauri::command]
async fn delete_comments(tasks: State<'_, Tasks>, comments: Vec<i64>) -> Result<()> {
    tasks.delete_comments(&comments)
}

/// Commits a task and merges it into the repository's current branch.
#[tauri::command]
async fn approve_task(tasks: State<'_, Tasks>, id: i64, approval: Approval) -> Result<()> {
    tasks.approve(id, approval).await
}

/// Commits a task, sends its branch to GitHub and opens a pull request there.
#[tauri::command]
async fn open_pull_request(tasks: State<'_, Tasks>, id: i64, approval: Approval) -> Result<()> {
    tasks.open_pull_request(id, approval).await
}

/// Shows a task's pull request in the browser.
#[tauri::command]
async fn show_pull_request(tasks: State<'_, Tasks>, id: i64) -> Result<()> {
    tasks.show_pull_request(id).await
}

/// Brings the repository's current branch into a task and asks its agent to
/// resolve the conflicts.
#[tauri::command]
async fn resolve_task(
    app: AppHandle,
    tasks: State<'_, Tasks>,
    id: i64,
    prompt: String,
) -> Result<()> {
    tasks.resolve(id, prompt, agent_config(&app).await?)
}

/// Sends what the run command is doing, now and whenever it changes.
#[tauri::command]
async fn watch_run(runner: State<'_, Runner>, events: Channel<RunUpdate>) -> Result<()> {
    runner.watch(events);
    Ok(())
}

/// Starts the repository's run command in a task's worktree. Stops the one that
/// is running, because apps in development tend to use a fixed port.
#[tauri::command]
async fn run_task(tasks: State<'_, Tasks>, runner: State<'_, Runner>, id: i64) -> Result<()> {
    let (worktree, commands) = tasks.run_command(id)?;
    runner
        .start(id, commands.run, &worktree, &commands.env)
        .await
}

#[tauri::command]
async fn stop_run(runner: State<'_, Runner>) -> Result<()> {
    runner.stop().await;
    Ok(())
}

#[tauri::command]
async fn delete_task(tasks: State<'_, Tasks>, runner: State<'_, Runner>, id: i64) -> Result<()> {
    if runner.running() == Some(id) {
        runner.stop().await;
    }
    tasks.delete(id).await
}

async fn agent_config(app: &AppHandle) -> Result<AgentConfig> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| Error::Config(e.to_string()))?;
    let mut config = AgentConfig::load(&dir)?;
    if let Some(path) = shell_path::load().await {
        config
            .env
            .entry("PATH".into())
            .or_insert_with(|| path.into());
    }
    Ok(config)
}

/// Where the worktrees go, inside the home folder.
const WORKTREES: &str = if cfg!(debug_assertions) {
    ".touge/dev-worktrees"
} else {
    ".touge/worktrees"
};

/// Keeps a development build away from the data of the installed app, so that
/// Touge can be used to work on Touge.
fn separate_development(config: &mut tauri::Config) {
    config.identifier.push_str(".dev");
    for window in &mut config.app.windows {
        window.title.push_str(" (dev)");
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut context = tauri::generate_context!();
    if cfg!(debug_assertions) {
        separate_development(context.config_mut());
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let tasks = Store::open(&dir.join("touge.db")).and_then(Tasks::new);
            app.manage(tasks.map_err(|e| format!("{e:?}"))?);
            app.manage(Runner::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pick_repository,
            reopen_repository,
            repository_commands,
            set_repository_commands,
            watch_tasks,
            open_task,
            create_task,
            prompt_task,
            cancel_task,
            answer_task,
            review_task,
            set_reviewed,
            add_comment,
            delete_comments,
            approve_task,
            resolve_task,
            open_pull_request,
            show_pull_request,
            watch_run,
            run_task,
            stop_run,
            delete_task
        ])
        .build(context)
        .expect("error while building tauri application")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                tauri::async_runtime::block_on(app.state::<Runner>().stop());
                tauri::async_runtime::block_on(app.state::<Tasks>().stop_all());
            }
        });
}
