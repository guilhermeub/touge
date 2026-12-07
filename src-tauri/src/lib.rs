mod agent;
mod attention;
mod base64;
mod branches;
mod commands;
mod config;
mod error;
mod files;
mod images;
mod link;
mod problems;
mod program;
mod repo;
mod review;
mod runner;
mod search;
mod shell_path;
mod ship;
mod store;
mod summary;
mod tasks;
mod terminal;
mod tester;
mod worktree;

use std::path::PathBuf;

use serde_json::Value;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, RunEvent, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;
use tokio::sync::oneshot;

use agent::connect::{self, Status};
use agent::events::Reply;
use attention::Notice;
use commands::Commands;
use config::{AgentConfig, Kind};
use error::{Error, Result};
use files::File;
use images::Picture;
use repo::Repo;
use review::{Comment, Range, Review, Stretch, Undo};
use runner::{RunUpdate, Runner};
use ship::Approval;
use store::Store;
use tasks::{Ask, Recent, Task, Tasks};
use terminal::{TerminalEvent, Terminals};
use tester::{Checker, TestUpdate, Tester};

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

/// The repositories that were opened before, the last one first.
#[tauri::command]
async fn recent_repositories(tasks: State<'_, Tasks>) -> Result<Vec<Recent>> {
    tasks.recent_repos()
}

/// Opens a repository that was opened before.
#[tauri::command]
async fn open_repository(tasks: State<'_, Tasks>, path: PathBuf) -> Result<Repo> {
    shell_path::load().await;
    if !path.is_dir() {
        return Err(Error::NotARepository);
    }
    let repo = Repo::open(&path)?;
    tasks.open_repo(&repo)?;
    Ok(repo)
}

/// Takes a repository out of the recent ones. Its tasks are kept.
#[tauri::command]
async fn forget_repository(tasks: State<'_, Tasks>, path: PathBuf) -> Result<()> {
    tasks.forget_repo(&path)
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

/// The agents that a task can use.
#[tauri::command]
async fn agents(app: AppHandle) -> Result<Vec<Kind>> {
    AgentConfig::kinds(&config_dir(&app)?)
}

/// Starts an agent to see whether it is ready to work. With `method`, logs in
/// that way first.
#[tauri::command]
async fn check_agent(app: AppHandle, agent: String, method: Option<String>) -> Result<Status> {
    connect::check(agent_config(&app, Some(&agent)).await?, method).await
}

#[tauri::command]
async fn create_task(
    app: AppHandle,
    tasks: State<'_, Tasks>,
    ask: Ask,
    agent: Option<String>,
) -> Result<i64> {
    let config = agent_config(&app, agent.as_deref()).await?;
    let home = app
        .path()
        .home_dir()
        .map_err(|e| Error::Config(e.to_string()))?;
    tasks.create(&home.join(WORKTREES), ask, agent.as_deref(), config)
}

#[tauri::command]
async fn prompt_task(app: AppHandle, tasks: State<'_, Tasks>, id: i64, ask: Ask) -> Result<()> {
    let config = agent_config(&app, tasks.kind(id)?.as_deref()).await?;
    tasks.prompt(id, ask, config)
}

/// Asks a task's running agent to change one of its settings, such as its model.
#[tauri::command]
async fn set_task_setting(
    tasks: State<'_, Tasks>,
    id: i64,
    setting: String,
    value: String,
) -> Result<()> {
    tasks.set_setting(id, setting, value);
    Ok(())
}

/// An image that went with a message of a task.
#[tauri::command]
async fn task_image(tasks: State<'_, Tasks>, id: i64, name: String) -> Result<Picture> {
    tasks.image(id, &name)
}

/// Asks a task's running agent to work in another of its modes.
#[tauri::command]
async fn set_task_mode(tasks: State<'_, Tasks>, id: i64, mode: String) -> Result<()> {
    tasks.set_mode(id, mode);
    Ok(())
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

/// Answers a question of a task's agent.
#[tauri::command]
async fn reply_task(
    tasks: State<'_, Tasks>,
    id: i64,
    question: String,
    reply: Reply,
) -> Result<()> {
    // Agreeing to a question's link is what opens it, and nothing else does.
    // Only a question that asks for a page is answered that way.
    if reply == Reply::Open {
        let Some(page) = tasks.link(id, &question) else {
            return Ok(());
        };
        link::open(&page)?;
    }
    tasks.reply(id, question, reply)
}

/// Returns what a task would change in the repository's current branch.
#[tauri::command]
async fn review_task(tasks: State<'_, Tasks>, id: i64, range: Option<Range>) -> Result<Review> {
    tasks.review(id, range).await
}

/// Returns the turns of a task's agent, and what changed outside them.
#[tauri::command]
async fn task_timeline(tasks: State<'_, Tasks>, id: i64) -> Result<Vec<Stretch>> {
    tasks.timeline(id).await
}

/// Takes some of a task's changes back from its files.
#[tauri::command]
async fn undo_changes(tasks: State<'_, Tasks>, id: i64, undo: Undo) -> Result<()> {
    tasks.undo(id, undo).await
}

/// Returns lines of a file that the diff does not show, around one of its hunks.
#[tauri::command]
async fn diff_context(
    tasks: State<'_, Tasks>,
    id: i64,
    snapshot: String,
    file: String,
    from: u32,
    to: u32,
) -> Result<review::Context> {
    tasks.context(id, &snapshot, &file, from, to).await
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

/// Records that the agent was sent these comments.
#[tauri::command]
async fn send_comments(tasks: State<'_, Tasks>, comments: Vec<i64>) -> Result<()> {
    tasks.send_comments(&comments)
}

/// Adds what the user says under a comment and returns its id.
#[tauri::command]
async fn reply_to_comment(tasks: State<'_, Tasks>, comment: i64, text: String) -> Result<i64> {
    tasks.reply_to_comment(comment, &text)
}

/// Says whether the user is done with a comment.
#[tauri::command]
async fn resolve_comment(tasks: State<'_, Tasks>, comment: i64, resolved: bool) -> Result<()> {
    tasks.resolve_comment(comment, resolved)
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
    let config = agent_config(&app, tasks.kind(id)?.as_deref()).await?;
    tasks.resolve(id, prompt, config)
}

/// The files of the open repository, which a new task starts with.
#[tauri::command]
async fn list_repository_files(tasks: State<'_, Tasks>) -> Result<Vec<String>> {
    files::list(&tasks.repository()?)
}

/// The files of a task, without the ones that git ignores.
#[tauri::command]
async fn list_files(tasks: State<'_, Tasks>, id: i64) -> Result<Vec<String>> {
    files::list(&tasks.worktree(id)?)
}

#[tauri::command]
async fn read_file(tasks: State<'_, Tasks>, id: i64, path: String) -> Result<File> {
    files::read(&tasks.worktree(id)?, &path)
}

/// Creates an empty file in a task, and the folders it is in.
#[tauri::command]
async fn create_file(tasks: State<'_, Tasks>, id: i64, path: String) -> Result<()> {
    files::create(&tasks.worktree(id)?, &path)
}

#[tauri::command]
async fn rename_file(tasks: State<'_, Tasks>, id: i64, from: String, to: String) -> Result<()> {
    files::rename(&tasks.worktree(id)?, &from, &to)
}

#[tauri::command]
async fn delete_file(tasks: State<'_, Tasks>, id: i64, path: String) -> Result<()> {
    files::delete(&tasks.worktree(id)?, &path)
}

/// Finds text in the files of a task.
#[tauri::command]
async fn search_files(
    tasks: State<'_, Tasks>,
    id: i64,
    query: search::Query,
) -> Result<search::Found> {
    search::search(&tasks.worktree(id)?, &query)
}

/// Saves a file of a task. `version` is the one that was read.
#[tauri::command]
async fn write_file(
    tasks: State<'_, Tasks>,
    id: i64,
    path: String,
    text: String,
    version: String,
) -> Result<String> {
    files::write(&tasks.worktree(id)?, &path, &text, &version)
}

/// Starts the user's shell in a task's worktree and sends what it prints.
#[tauri::command]
async fn open_terminal(
    tasks: State<'_, Tasks>,
    terminals: State<'_, Terminals>,
    id: i64,
    events: Channel<TerminalEvent>,
    cols: u16,
    rows: u16,
) -> Result<()> {
    let (worktree, env) = tasks.terminal(id)?;
    shell_path::load().await;
    terminals.open(id, &worktree, &env, (cols, rows), move |event| {
        let _ = events.send(event);
    })
}

#[tauri::command]
async fn write_terminal(terminals: State<'_, Terminals>, id: i64, data: String) -> Result<()> {
    terminals.write(id, &data)
}

#[tauri::command]
async fn resize_terminal(
    terminals: State<'_, Terminals>,
    id: i64,
    cols: u16,
    rows: u16,
) -> Result<()> {
    terminals.resize(id, (cols, rows))
}

#[tauri::command]
async fn close_terminal(terminals: State<'_, Terminals>, id: i64) -> Result<()> {
    terminals.close(id);
    Ok(())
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

/// Sends what is worth interrupting the user for, from now on.
#[tauri::command]
async fn watch_notices(tasks: State<'_, Tasks>, notices: Channel<Notice>) -> Result<()> {
    tasks.watch_notices(move |notice| {
        // Fails only when the window is gone.
        let _ = notices.send(notice);
    });
    Ok(())
}

/// Shows a notification about a task, unless the user is looking at Touge.
/// Returns whether it was shown. The text comes from the screen, which has
/// the language.
#[tauri::command]
async fn notify(app: AppHandle, task: i64, title: String, body: String) -> Result<bool> {
    let focused = app
        .get_webview_window(WINDOW)
        .is_some_and(|window| window.is_focused().unwrap_or(false));
    if focused {
        return Ok(false);
    }
    let notification = app.notification().builder();
    // One notification per task: its id says which task a click is about.
    let shown = notification.id(task as i32).title(title).body(body).show();
    shown.map_err(|e| Error::Notification(e.to_string()))?;
    Ok(true)
}

/// Sends a task's tests, now and whenever they change.
#[tauri::command]
async fn watch_tests(
    tasks: State<'_, Tasks>,
    tester: State<'_, Tester>,
    id: i64,
    events: Channel<TestUpdate>,
) -> Result<()> {
    tester.watch(id, tasks.test(id)?, move |update| {
        // Fails only when the window is gone.
        let _ = events.send(update);
    });
    Ok(())
}

/// Runs the repository's test command in a task's worktree.
#[tauri::command]
async fn test_task(tasks: State<'_, Tasks>, tester: State<'_, Tester>, id: i64) -> Result<()> {
    run_tests(&tasks, &tester, id, false).await
}

#[tauri::command]
async fn stop_tests(tester: State<'_, Tester>, id: i64) -> Result<()> {
    tester.stop(id).await;
    Ok(())
}

/// `unasked` is whether Touge starts them by itself, after an agent's turn.
async fn run_tests(tasks: &Tasks, tester: &Tester, id: i64, unasked: bool) -> Result<()> {
    let (worktree, commands, snapshot) = tasks.test_command(id).await?;
    shell_path::load().await;
    let tasks = tasks.clone();
    let save = move |test: &tester::Test| {
        // The task may have been deleted in the meantime.
        if let Err(e) = tasks.set_test(id, test) {
            eprintln!("tests of task {id}: {e:?}");
        }
        if unasked && test.status == tester::Status::Failed {
            tasks.notify(id, attention::Kind::TestsFailed);
        }
    };
    tester
        .start(id, commands.test, &worktree, &commands.env, snapshot, save)
        .await
}

/// The repository's current branch, and how each task's branch stands next to it.
#[derive(serde::Serialize)]
struct Branches {
    target: Option<String>,
    branches: Vec<branches::Branch>,
}

#[tauri::command]
async fn list_branches(tasks: State<'_, Tasks>) -> Result<Branches> {
    let (target, branches) = tasks.branches().await?;
    Ok(Branches { target, branches })
}

/// Brings the repository's current branch into a task.
#[tauri::command]
async fn update_task(tasks: State<'_, Tasks>, id: i64) -> Result<()> {
    tasks.update(id).await
}

/// Deletes the folder and branch of a delivered task, and keeps the rest.
#[tauri::command]
async fn clean_task(
    tasks: State<'_, Tasks>,
    runner: State<'_, Runner>,
    terminals: State<'_, Terminals>,
    tester: State<'_, Tester>,
    checker: State<'_, Checker>,
    id: i64,
) -> Result<()> {
    terminals.close(id);
    tester.stop(id).await;
    checker.0.stop(id).await;
    if runner.running() == Some(id) {
        runner.stop().await;
    }
    tasks.clean(id).await
}

/// The programs that Touge needs and did not find on this computer.
#[tauri::command]
async fn missing_tools() -> Result<Vec<&'static str>> {
    shell_path::load().await;
    Ok(program::missing())
}

/// Shows a task's folder in the system's file manager.
#[tauri::command]
async fn reveal_task(tasks: State<'_, Tasks>, id: i64) -> Result<()> {
    let folder = tasks.worktree(id)?;
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else if cfg!(windows) {
        "explorer"
    } else {
        "xdg-open"
    };
    let shown = std::process::Command::new(opener).arg(&folder).spawn();
    shown.map(drop).map_err(|e| Error::File(e.to_string()))
}

/// Sends a task's check, now and whenever it changes.
#[tauri::command]
async fn watch_checks(
    tasks: State<'_, Tasks>,
    checker: State<'_, Checker>,
    id: i64,
    events: Channel<TestUpdate>,
) -> Result<()> {
    checker.0.watch(id, tasks.last_check(id)?, move |update| {
        // Fails only when the window is gone.
        let _ = events.send(update);
    });
    Ok(())
}

/// Runs the repository's check command in a task's worktree.
#[tauri::command]
async fn check_task(tasks: State<'_, Tasks>, checker: State<'_, Checker>, id: i64) -> Result<()> {
    let (worktree, commands, snapshot) = tasks.check_command(id).await?;
    shell_path::load().await;
    let tasks = tasks.inner().clone();
    let save = move |check: &tester::Test| {
        // The task may have been deleted in the meantime.
        if let Err(e) = tasks.set_check(id, check) {
            eprintln!("check of task {id}: {e:?}");
        }
    };
    let checker = &checker.0;
    checker
        .start(id, commands.check, &worktree, &commands.env, snapshot, save)
        .await
}

#[tauri::command]
async fn stop_checks(checker: State<'_, Checker>, id: i64) -> Result<()> {
    checker.0.stop(id).await;
    Ok(())
}

#[tauri::command]
async fn delete_task(
    tasks: State<'_, Tasks>,
    runner: State<'_, Runner>,
    terminals: State<'_, Terminals>,
    tester: State<'_, Tester>,
    checker: State<'_, Checker>,
    id: i64,
) -> Result<()> {
    terminals.close(id);
    tester.forget(id).await;
    checker.0.forget(id).await;
    if runner.running() == Some(id) {
        runner.stop().await;
    }
    tasks.delete(id).await
}

fn config_dir(app: &AppHandle) -> Result<PathBuf> {
    app.path()
        .app_config_dir()
        .map_err(|e| Error::Config(e.to_string()))
}

/// How to start the agent `kind`, with the tools that the user's shell finds.
async fn agent_config(app: &AppHandle, kind: Option<&str>) -> Result<AgentConfig> {
    let mut config = AgentConfig::load(&config_dir(app)?, kind)?;
    if let Some(path) = shell_path::load().await {
        config
            .env
            .entry("PATH".into())
            .or_insert_with(|| path.into());
    }
    Ok(config)
}

/// The label of the only window.
const WINDOW: &str = "main";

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
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let images = dir.join("images");
            let tasks =
                Store::open(&dir.join("touge.db")).and_then(|store| Tasks::new(store, images));
            let tasks = tasks.map_err(|e| format!("{e:?}"))?;
            let tester = Tester::default();
            let (all, tests) = (tasks.clone(), tester.clone());
            tasks.after_turn(move |id| {
                if !all.tests_after_turn(id) {
                    return;
                }
                let (all, tests) = (all.clone(), tests.clone());
                tauri::async_runtime::spawn(async move {
                    if let Err(e) = run_tests(&all, &tests, id, true).await {
                        eprintln!("tests of task {id}: {e:?}");
                    }
                });
            });
            // A click on a notification shows Touge and opens the task.
            let (clicked, handle) = (tasks.clone(), app.handle().clone());
            let opened = app.notification().on_action(move |action| {
                if let Some(window) = handle.get_webview_window(WINDOW) {
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }
                if let Some(notification) = action.notification() {
                    clicked.notify(notification.id().into(), attention::Kind::Open);
                }
            });
            opened.map_err(|e| e.to_string())?;
            app.manage(tasks);
            app.manage(tester);
            app.manage(Checker::default());
            app.manage(Runner::default());
            app.manage(Terminals::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pick_repository,
            reopen_repository,
            recent_repositories,
            open_repository,
            forget_repository,
            repository_commands,
            set_repository_commands,
            watch_tasks,
            agents,
            check_agent,
            open_task,
            create_task,
            prompt_task,
            set_task_mode,
            set_task_setting,
            task_image,
            list_repository_files,
            cancel_task,
            answer_task,
            reply_task,
            review_task,
            task_timeline,
            undo_changes,
            diff_context,
            list_files,
            read_file,
            write_file,
            search_files,
            create_file,
            rename_file,
            delete_file,
            set_reviewed,
            add_comment,
            delete_comments,
            send_comments,
            reply_to_comment,
            resolve_comment,
            approve_task,
            resolve_task,
            open_pull_request,
            show_pull_request,
            watch_run,
            run_task,
            stop_run,
            watch_notices,
            notify,
            watch_tests,
            test_task,
            stop_tests,
            watch_checks,
            check_task,
            stop_checks,
            list_branches,
            update_task,
            clean_task,
            reveal_task,
            missing_tools,
            open_terminal,
            write_terminal,
            resize_terminal,
            close_terminal,
            delete_task
        ])
        .build(context)
        .expect("error while building tauri application")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<Terminals>().close_all();
                tauri::async_runtime::block_on(app.state::<Tester>().stop_all());
                tauri::async_runtime::block_on(app.state::<Checker>().0.stop_all());
                tauri::async_runtime::block_on(app.state::<Runner>().stop());
                tauri::async_runtime::block_on(app.state::<Tasks>().stop_all());
            }
        });
}
