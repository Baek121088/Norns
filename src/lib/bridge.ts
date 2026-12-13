import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  BoardDocument,
  ImportedMedia,
  LoadedBoard,
  SaveSummary,
  VaultStats,
} from "./types";

export const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

let mediaBaseUrl = "http://nornsmedia.localhost/";
const browserBlobMap = new Map<string, string>();

export function resolveMediaUrl(assetId: string): string {
  const blobUrl = browserBlobMap.get(assetId);
  if (blobUrl) return blobUrl;
  return `${mediaBaseUrl}${encodeURIComponent(assetId)}`;
}

export async function initBridge(): Promise<VaultStats> {
  if (!isTauriRuntime()) {
    return {
      assetCount: 0,
      totalBytes: 0,
      currentFile: null,
      mediaBaseUrl: "",
    };
  }
  const stats = await invoke<VaultStats>("get_vault_stats");
  mediaBaseUrl = stats.mediaBaseUrl;
  return stats;
}

export async function takeLaunchFile(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>("take_launch_file");
}

export async function setWindowTitle(title: string): Promise<void> {
  document.title = title;
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().setTitle(title);
  } catch {
    // Non-fatal
  }
}

export async function setAlwaysOnTop(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) return enabled;
  try {
    await getCurrentWindow().setAlwaysOnTop(enabled);
    return enabled;
  } catch {
    return false;
  }
}

export async function subscribeCloseRequested(
  handler: () => Promise<boolean>,
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  return getCurrentWindow().onCloseRequested(async (event) => {
    const allowClose = await handler();
    if (!allowClose) {
      event.preventDefault();
    }
  });
}

export async function forceCloseWindow(): Promise<void> {
  if (!isTauriRuntime()) {
    window.close();
    return;
  }
  await getCurrentWindow().destroy();
}

export async function closeWindow(): Promise<void> {
  if (!isTauriRuntime()) {
    window.close();
    return;
  }
  await getCurrentWindow().close();
}

export async function minimizeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().minimize();
  } catch {
    // Non-fatal
  }
}

export async function toggleMaximizeWindow(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    const win = getCurrentWindow();
    await win.toggleMaximize();
    return await win.isMaximized();
  } catch {
    return false;
  }
}

export async function isWindowMaximized(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    return await getCurrentWindow().isMaximized();
  } catch {
    return false;
  }
}

export async function startWindowDragging(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().startDragging();
  } catch {
    // Non-fatal
  }
}

export async function subscribeWindowResized(
  handler: (maximized: boolean) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const win = getCurrentWindow();
  return win.onResized(async () => {
    try {
      handler(await win.isMaximized());
    } catch {
      // Non-fatal
    }
  });
}

export async function setWindowOpacity(opacity: number): Promise<number> {
  const clamped = Math.max(0.2, Math.min(1, opacity));
  if (!isTauriRuntime()) {
    document.documentElement.style.opacity = String(clamped);
    return clamped;
  }
  try {
    return await invoke<number>("set_window_opacity", { opacity: clamped });
  } catch {
    return clamped;
  }
}

export async function pickMediaFiles(): Promise<ImportedMedia[]> {
  if (isTauriRuntime()) {
    return invoke<ImportedMedia[]>("pick_media_files");
  }
  // Browser preview fallback using hidden file input
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = "image/*,video/*";
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      const imported: ImportedMedia[] = [];
      for (const file of files) {
        imported.push(await importBrowserFile(file));
      }
      resolve(imported);
    };
    input.click();
  });
}

export async function importMediaPaths(paths: string[]): Promise<ImportedMedia[]> {
  if (!isTauriRuntime()) return [];
  return invoke<ImportedMedia[]>("import_media_paths", { paths });
}

export async function importMediaBlob(
  blob: Blob,
  filename: string,
): Promise<ImportedMedia> {
  if (!isTauriRuntime()) {
    return importBrowserFile(new File([blob], filename, { type: blob.type }));
  }
  const base64 = await blobToBase64(blob);
  return invoke<ImportedMedia>("import_media_base64", {
    dataBase64: base64,
    filename,
    mime: blob.type || null,
  });
}

export async function saveBoard(
  document: BoardDocument,
  saveAs = false,
): Promise<SaveSummary | null> {
  if (isTauriRuntime()) {
    return invoke<SaveSummary | null>("save_board", {
      document,
      path: null,
      saveAs,
    });
  }
  // Browser fallback downloads JSON as .norns
  const blob = new Blob([JSON.stringify(document, null, 2)], {
    type: "application/octet-stream",
  });
  const a = window.document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${document.title || "untitled"}.norns`;
  a.click();
  URL.revokeObjectURL(a.href);
  return { path: a.download, assetCount: 0, byteSize: blob.size };
}

export async function openBoardDialog(): Promise<LoadedBoard | null> {
  if (!isTauriRuntime()) return null;
  return invoke<LoadedBoard | null>("open_board_dialog");
}

export async function openBoardPath(path: string): Promise<LoadedBoard | null> {
  if (!isTauriRuntime()) return null;
  return invoke<LoadedBoard>("open_board_path", { path });
}

export async function resetBoardVault(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("reset_board");
}

export interface NativeDropCallbacks {
  onEnter: () => void;
  onLeave: () => void;
  onDrop: (paths: string[], clientX: number, clientY: number) => void;
}

export async function subscribeNativeFileDrop(
  cb: NativeDropCallbacks,
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisten = await getCurrentWebview().onDragDropEvent((event) => {
    const payload = event.payload;
    if (payload.type === "enter" || payload.type === "over") {
      cb.onEnter();
    } else if (payload.type === "leave") {
      cb.onLeave();
    } else if (payload.type === "drop") {
      cb.onLeave();
      const dpr = window.devicePixelRatio || 1;
      const x = payload.position ? payload.position.x / dpr : window.innerWidth / 2;
      const y = payload.position ? payload.position.y / dpr : window.innerHeight / 2;
      cb.onDrop(payload.paths, x, y);
    }
  });
  return unlisten;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result ?? "");
      const idx = res.indexOf(",");
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function importBrowserFile(file: File): Promise<ImportedMedia> {
  const id = `local_${Math.random().toString(36).slice(2, 10)}_${file.name}`;
  const url = URL.createObjectURL(file);
  browserBlobMap.set(id, url);
  const lower = file.name.toLowerCase();
  const kind: ImportedMedia["kind"] = file.type.startsWith("video/")
    ? "video"
    : lower.endsWith(".gif") || file.type === "image/gif"
      ? "gif"
      : "image";
  return {
    assetId: id,
    kind,
    originalName: file.name,
    mime: file.type || "application/octet-stream",
    naturalW: 480,
    naturalH: 320,
    durationSec: 0,
    fps: 24,
    byteSize: file.size,
  };
}

/**
 * Saves PNG bytes through a native "Save As" dialog. Returns the saved path,
 * or null if cancelled. In a plain browser it downloads the file instead.
 */
export async function savePngFile(blob: Blob, suggestedName: string): Promise<string | null> {
  if (isTauriRuntime()) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return invoke<string | null>("export_png", bytes, {
      headers: { "x-file-name": encodeURIComponent(suggestedName) },
    });
  }
  const a = window.document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = suggestedName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return suggestedName;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseName: string;
  releaseNotes: string;
  htmlUrl: string;
  publishedAt: string;
  downloadUrl: string | null;
  assetName: string | null;
}

export interface UpdateProgressEvent {
  downloaded: number;
  total: number;
  percent: number;
}

export async function getAppVersion(): Promise<string> {
  if (!isTauriRuntime()) return "1.0.0";
  try {
    return await invoke<string>("get_app_version");
  } catch {
    return "1.0.0";
  }
}

export async function checkGithubUpdate(repo: string): Promise<UpdateCheckResult> {
  if (!isTauriRuntime()) {
    throw new Error("Auto-update requires the desktop app.");
  }
  return invoke<UpdateCheckResult>("check_github_update", { repo });
}

export async function downloadAndInstallUpdate(
  downloadUrl: string,
  assetName: string,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("download_and_install_update", { downloadUrl, assetName });
}

export async function subscribeUpdateProgress(
  handler: (ev: UpdateProgressEvent) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  return listen<UpdateProgressEvent>("update-download-progress", (e) => handler(e.payload));
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("open_external_url", { url });
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
