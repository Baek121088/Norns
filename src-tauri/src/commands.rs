use std::path::PathBuf;
use std::sync::Mutex;

use base64::Engine;
use serde::Serialize;
use tauri::State;

use crate::error::NornsError;
use crate::model::{BoardDocument, ImportedMedia, LoadedBoard, SaveSummary};
use crate::storage::{load_norns_file, save_norns_file};
use crate::vault::MediaVault;

/// Shared application state managed by Tauri.
pub struct AppState {
    pub vault: Mutex<MediaVault>,
    pub current_file: Mutex<Option<PathBuf>>,
    pub launch_file: Mutex<Option<PathBuf>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStats {
    pub asset_count: usize,
    pub total_bytes: u64,
    pub current_file: Option<String>,
    pub media_base_url: String,
}

#[tauri::command]
pub fn get_vault_stats(state: State<'_, AppState>) -> Result<VaultStats, NornsError> {
    let vault = state.vault.lock().map_err(|_| NornsError::StateLock)?;
    let current = state
        .current_file
        .lock()
        .map_err(|_| NornsError::StateLock)?
        .as_ref()
        .map(|p| p.to_string_lossy().to_string());

    #[cfg(target_os = "windows")]
    let media_base_url = "http://nornsmedia.localhost/".to_string();
    #[cfg(not(target_os = "windows"))]
    let media_base_url = "nornsmedia://localhost/".to_string();

    Ok(VaultStats {
        asset_count: vault.asset_count(),
        total_bytes: vault.total_bytes(),
        current_file: current,
        media_base_url,
    })
}

#[tauri::command]
pub fn take_launch_file(state: State<'_, AppState>) -> Result<Option<String>, NornsError> {
    let mut launch = state.launch_file.lock().map_err(|_| NornsError::StateLock)?;
    Ok(launch.take().map(|p| p.to_string_lossy().to_string()))
}

#[tauri::command]
pub fn import_media_paths(
    paths: Vec<String>,
    state: State<'_, AppState>,
) -> Result<Vec<ImportedMedia>, NornsError> {
    let mut vault = state.vault.lock().map_err(|_| NornsError::StateLock)?;
    let mut results = Vec::new();
    for raw in paths {
        let path = PathBuf::from(&raw);
        if path.is_file() {
            match vault.ingest_file(&path) {
                Ok(media) => results.push(media),
                Err(NornsError::UnsupportedMedia(_)) => continue,
                Err(err) => return Err(err),
            }
        }
    }
    Ok(results)
}

#[tauri::command]
pub fn import_media_base64(
    data_base64: String,
    filename: String,
    mime: Option<String>,
    state: State<'_, AppState>,
) -> Result<ImportedMedia, NornsError> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_base64.trim())
        .map_err(|e| NornsError::UnsupportedMedia(format!("invalid base64 payload: {e}")))?;

    let mut vault = state.vault.lock().map_err(|_| NornsError::StateLock)?;
    vault.ingest_bytes(&bytes, &filename, mime.as_deref())
}

#[tauri::command]
pub fn pick_media_files(state: State<'_, AppState>) -> Result<Vec<ImportedMedia>, NornsError> {
    let picked = rfd::FileDialog::new()
        .set_title("Import Visual References")
        .add_filter(
            "Visual Media",
            &[
                "png", "jpg", "jpeg", "webp", "gif", "apng", "bmp", "svg", "avif", "tif", "tiff",
                "mp4", "webm", "mov", "m4v", "mkv", "avi", "ogv",
            ],
        )
        .add_filter("Images & GIF", &["png", "jpg", "jpeg", "webp", "gif", "apng", "bmp", "svg"])
        .add_filter("Videos", &["mp4", "webm", "mov", "m4v", "mkv", "avi", "ogv"])
        .pick_files();

    let Some(paths) = picked else {
        return Ok(Vec::new());
    };

    let mut vault = state.vault.lock().map_err(|_| NornsError::StateLock)?;
    let mut imported = Vec::with_capacity(paths.len());
    for path in paths {
        if let Ok(item) = vault.ingest_file(&path) {
            imported.push(item);
        }
    }
    Ok(imported)
}

#[tauri::command]
pub fn save_board(
    document: BoardDocument,
    path: Option<String>,
    save_as: bool,
    state: State<'_, AppState>,
) -> Result<Option<SaveSummary>, NornsError> {
    let existing = state
        .current_file
        .lock()
        .map_err(|_| NornsError::StateLock)?
        .clone();

    let target_path = if let Some(explicit) = path {
        PathBuf::from(explicit)
    } else if !save_as {
        if let Some(prev) = existing {
            prev
        } else {
            match pick_save_dialog(&document.title) {
                Some(chosen) => chosen,
                None => return Ok(None),
            }
        }
    } else {
        match pick_save_dialog(&document.title) {
            Some(chosen) => chosen,
            None => return Ok(None),
        }
    };

    let summary = {
        let vault = state.vault.lock().map_err(|_| NornsError::StateLock)?;
        save_norns_file(&target_path, &document, &vault)?
    };

    if let Ok(mut current) = state.current_file.lock() {
        *current = Some(PathBuf::from(&summary.path));
    }

    Ok(Some(summary))
}

#[tauri::command]
pub fn open_board_dialog(state: State<'_, AppState>) -> Result<Option<LoadedBoard>, NornsError> {
    let picked = rfd::FileDialog::new()
        .set_title("Open Norns Board")
        .add_filter("Norns Board (*.norns)", &["norns"])
        .pick_file();

    let Some(path) = picked else {
        return Ok(None);
    };

    load_board_from_path_inner(path, &state).map(Some)
}

#[tauri::command]
pub fn open_board_path(
    path: String,
    state: State<'_, AppState>,
) -> Result<LoadedBoard, NornsError> {
    load_board_from_path_inner(PathBuf::from(path), &state)
}

#[tauri::command]
pub fn reset_board(state: State<'_, AppState>) -> Result<(), NornsError> {
    let mut vault = state.vault.lock().map_err(|_| NornsError::StateLock)?;
    vault.clear()?;
    if let Ok(mut current) = state.current_file.lock() {
        *current = None;
    }
    Ok(())
}

fn load_board_from_path_inner(
    path: PathBuf,
    state: &State<'_, AppState>,
) -> Result<LoadedBoard, NornsError> {
    let (document, asset_count) = {
        let mut vault = state.vault.lock().map_err(|_| NornsError::StateLock)?;
        load_norns_file(&path, &mut vault)?
    };

    if let Ok(mut current) = state.current_file.lock() {
        *current = Some(path.clone());
    }

    Ok(LoadedBoard {
        path: path.to_string_lossy().to_string(),
        document,
        asset_count,
    })
}

fn pick_save_dialog(title: &str) -> Option<PathBuf> {
    let sanitized: String = title
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == ' ' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let default_name = if sanitized.trim().is_empty() {
        "untitled.norns".to_string()
    } else {
        format!("{}.norns", sanitized.trim())
    };

    rfd::FileDialog::new()
        .set_title("Save Norns Board")
        .set_file_name(&default_name)
        .add_filter("Norns Board (*.norns)", &["norns"])
        .save_file()
}

/// Decodes a `encodeURIComponent`-style string (header values must be ASCII).
fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(v) = u8::from_str_radix(&input[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Saves a rendered board PNG. The PNG bytes arrive as the raw IPC body
/// (no base64 round-trip), the suggested file name in the `x-file-name` header.
/// Returns the saved path, or `None` if the user cancelled the dialog.
#[tauri::command]
pub fn export_png(request: tauri::ipc::Request<'_>) -> Result<Option<String>, NornsError> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(NornsError::UnsupportedMedia("expected raw PNG bytes".into()));
    };
    if bytes.len() < 8 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" {
        return Err(NornsError::UnsupportedMedia("payload is not a PNG image".into()));
    }
    let suggested = request
        .headers()
        .get("x-file-name")
        .and_then(|v| v.to_str().ok())
        .map(percent_decode)
        .unwrap_or_else(|| "board.png".to_string());
    let sanitized: String = suggested
        .chars()
        .map(|c| if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') { '_' } else { c })
        .collect();

    let Some(mut path) = rfd::FileDialog::new()
        .set_title("PNG로 내보내기")
        .set_file_name(&sanitized)
        .add_filter("PNG Image (*.png)", &["png"])
        .save_file()
    else {
        return Ok(None);
    };
    if path.extension().map(|e| !e.eq_ignore_ascii_case("png")).unwrap_or(true) {
        path.set_extension("png");
    }
    std::fs::write(&path, bytes)?;
    Ok(Some(path.display().to_string()))
}

#[cfg(target_os = "windows")]
#[link(name = "user32")]
extern "system" {
    fn GetWindowLongW(hwnd: *mut std::ffi::c_void, index: i32) -> i32;
    fn SetWindowLongW(hwnd: *mut std::ffi::c_void, index: i32, new_long: i32) -> i32;
    fn SetLayeredWindowAttributes(
        hwnd: *mut std::ffi::c_void,
        cr_key: u32,
        b_alpha: u8,
        dw_flags: u32,
    ) -> i32;
}

/// Adjusts the top-level window opacity (0.2..=1.0) using native Win32 layered window alpha.
#[tauri::command]
pub fn set_window_opacity(
    window: tauri::WebviewWindow,
    opacity: f64,
) -> Result<f64, NornsError> {
    let clamped = opacity.clamp(0.2, 1.0);
    #[cfg(target_os = "windows")]
    {
        const GWL_EXSTYLE: i32 = -20;
        const WS_EX_LAYERED: i32 = 0x0008_0000;
        const LWA_ALPHA: u32 = 0x0000_0002;

        if let Ok(hwnd) = window.hwnd() {
            let raw = hwnd.0 as *mut std::ffi::c_void;
            let alpha = (clamped * 255.0).round() as u8;
            unsafe {
                let ex_style = GetWindowLongW(raw, GWL_EXSTYLE);
                if alpha < 255 {
                    if (ex_style & WS_EX_LAYERED) == 0 {
                        SetWindowLongW(raw, GWL_EXSTYLE, ex_style | WS_EX_LAYERED);
                    }
                    SetLayeredWindowAttributes(raw, 0, alpha, LWA_ALPHA);
                } else if (ex_style & WS_EX_LAYERED) != 0 {
                    SetLayeredWindowAttributes(raw, 0, 255, LWA_ALPHA);
                    SetWindowLongW(raw, GWL_EXSTYLE, ex_style & !WS_EX_LAYERED);
                }
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = window;
    }
    Ok(clamped)
}
