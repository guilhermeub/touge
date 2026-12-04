mod agent;
mod config;
mod error;
mod repo;
mod shell_path;
mod store;

use std::sync::{Arc, Mutex};

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, RunEvent, State};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::oneshot;

use agent::events::AgentEvent;
use agent::{Agent, Command};
use config::AgentConfig;
use error::{Error, Result};
use repo::Repo;
use store::Store;

struct AppState {
    store: Mutex<Store>,
    repo: Mutex<Option<Repo>>,
    agent: tokio::sync::Mutex<Option<Agent>>,
}

/// Lets the user pick a folder. Returns `None` if they cancel.
#[tauri::command]
async fn pick_repository(app: AppHandle, state: State<'_, AppState>) -> Result<Option<Repo>> {
    let (tx, rx) = oneshot::channel();
    app.dialog().file().pick_folder(move |folder| {
        let _ = tx.send(folder);
    });
    let Some(folder) = rx.await.ok().flatten() else {
        return Ok(None);
    };
    let folder = folder.into_path().map_err(|e| Error::Git(e.to_string()))?;
    let repo = Repo::open(&folder)?;
    state.store.lock().unwrap().remember_repo(&repo.path)?;
    *state.repo.lock().unwrap() = Some(repo.clone());
    Ok(Some(repo))
}

/// Opens the repository of the previous launch, if it is still there.
#[tauri::command]
async fn reopen_repository(state: State<'_, AppState>) -> Result<Option<Repo>> {
    let path = state.store.lock().unwrap().last_repo()?;
    let repo = path.and_then(|path| Repo::open(&path).ok());
    *state.repo.lock().unwrap() = repo.clone();
    Ok(repo)
}

/// Starts the agent in the picked repository, replacing any running one.
#[tauri::command]
async fn start_agent(
    app: AppHandle,
    state: State<'_, AppState>,
    events: Channel<AgentEvent>,
) -> Result<()> {
    let mut agent = state.agent.lock().await;
    if let Some(previous) = agent.take() {
        previous.stop().await;
    }
    let repo = state
        .repo
        .lock()
        .unwrap()
        .clone()
        .ok_or(Error::NotARepository)?;
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|e| Error::Config(e.to_string()))?;
    let mut config = AgentConfig::load(&config_dir)?;
    if !config.env.contains_key("PATH")
        && let Some(path) = shell_path::from_login_shell().await
    {
        config.env.insert("PATH".into(), path);
    }
    let emit = Arc::new(move |event| {
        // Fails only when the window is gone.
        let _ = events.send(event);
    });
    *agent = Some(Agent::start(config, &repo.path, emit)?);
    Ok(())
}

#[tauri::command]
async fn send_to_agent(state: State<'_, AppState>, command: Command) -> Result<()> {
    if let Some(agent) = &*state.agent.lock().await {
        agent.send(command);
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let store = Store::open(&dir.join("touge.db")).map_err(|e| format!("{e:?}"))?;
            app.manage(AppState {
                store: Mutex::new(store),
                repo: Mutex::default(),
                agent: Default::default(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pick_repository,
            reopen_repository,
            start_agent,
            send_to_agent
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                tauri::async_runtime::block_on(async {
                    if let Some(agent) = app.state::<AppState>().agent.lock().await.take() {
                        agent.stop().await;
                    }
                });
            }
        });
}
