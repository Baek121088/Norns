mod commands;
mod error;
mod model;
mod protocol;
mod storage;
mod updater;
mod vault;

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::Manager;

use crate::commands::AppState;
use crate::vault::MediaVault;

/// Initializes and runs the Norns desktop application.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let vault = MediaVault::new().expect("failed to initialize session media vault");

    // Support opening a `.norns` project file passed as a CLI argument (e.g., double-clicking in Explorer).
    let launch_file = std::env::args_os().nth(1).map(PathBuf::from).filter(|p| {
        p.is_file()
            && p.extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("norns"))
    });

    tauri::Builder::default()
        .manage(AppState {
            vault: Mutex::new(vault),
            current_file: Mutex::new(None),
            launch_file: Mutex::new(launch_file),
        })
        .register_uri_scheme_protocol("nornsmedia", |ctx, request| {
            let state = ctx.app_handle().state::<AppState>();
            protocol::handle_media_request(&state.vault, request)
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_vault_stats,
            commands::take_launch_file,
            commands::import_media_paths,
            commands::import_media_base64,
            commands::pick_media_files,
            commands::save_board,
            commands::open_board_dialog,
            commands::open_board_path,
            commands::reset_board,
            commands::export_png,
            commands::set_window_opacity,
            updater::get_app_version,
            updater::check_github_update,
            updater::download_and_install_update,
            updater::open_external_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Norns");
}
