mod error;
mod repo;

use std::sync::Mutex;

use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::oneshot;

use error::{Error, Result};
use repo::Repo;

#[derive(Default)]
struct AppState {
    repo: Mutex<Option<Repo>>,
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
    *state.repo.lock().unwrap() = Some(repo.clone());
    Ok(Some(repo))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![pick_repository])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
