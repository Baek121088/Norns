/**
 * User preferences store: toolbar dock position (N/S/E/W),
 * customizable keyboard shortcuts, and GitHub auto-updater configuration.
 */

export type ToolbarDock = "north" | "south" | "east" | "west";

export type ShortcutAction =
  | "select"
  | "lasso"
  | "draw"
  | "eraser"
  | "textbox"
  | "memo"
  | "shape"
  | "frame"
  | "smartSnap"
  | "gridSnap"
  | "layers"
  | "inspector"
  | "minimap"
  | "viewerMode"
  | "videoPrevFrame"
  | "videoNextFrame"
  | "videoPlayPause";

export const DEFAULT_SHORTCUTS: Record<ShortcutAction, string> = {
  select: "v",
  lasso: "q",
  draw: "b",
  eraser: "e",
  textbox: "t",
  memo: "n",
  shape: "r",
  frame: "f",
  smartSnap: "s",
  gridSnap: "g",
  layers: "l",
  inspector: "i",
  minimap: "m",
  viewerMode: "Tab",
  videoPrevFrame: "ArrowLeft",
  videoNextFrame: "ArrowRight",
  videoPlayPause: "k",
};

/**
 * Default GitHub repository ("owner/repo") checked by the in-app auto-updater.
 * Users can change this anytime in Norns -> Settings -> General & Language.
 */
export const DEFAULT_GITHUB_REPO = "Baek121088/Norns";

export interface AppSettings {
  toolbarDock: ToolbarDock;
  githubRepo: string;
  autoCheckUpdates: boolean;
  skippedUpdateVersion: string;
  shortcuts: Record<ShortcutAction, string>;
}

const STORAGE_KEY = "norns.settings.v1";

const DEFAULT_SETTINGS: AppSettings = {
  toolbarDock: "north",
  githubRepo: DEFAULT_GITHUB_REPO,
  autoCheckUpdates: true,
  skippedUpdateVersion: "",
  shortcuts: { ...DEFAULT_SHORTCUTS },
};

let current: AppSettings = loadInitialSettings();
const listeners = new Set<(s: AppSettings) => void>();

function loadInitialSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      const dock: ToolbarDock =
        parsed.toolbarDock === "south" ||
        parsed.toolbarDock === "east" ||
        parsed.toolbarDock === "west"
          ? parsed.toolbarDock
          : "north";
      const shortcuts: Record<ShortcutAction, string> = { ...DEFAULT_SHORTCUTS };
      if (parsed.shortcuts && typeof parsed.shortcuts === "object") {
        for (const k of Object.keys(DEFAULT_SHORTCUTS) as ShortcutAction[]) {
          const v = parsed.shortcuts[k];
          if (typeof v === "string" && v.trim()) {
            shortcuts[k] = v;
          }
        }
      }
      return {
        toolbarDock: dock,
        githubRepo: typeof parsed.githubRepo === "string" ? parsed.githubRepo.trim() : DEFAULT_GITHUB_REPO,
        autoCheckUpdates: parsed.autoCheckUpdates !== false,
        skippedUpdateVersion: typeof parsed.skippedUpdateVersion === "string" ? parsed.skippedUpdateVersion : "",
        shortcuts,
      };
    }
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_SETTINGS, shortcuts: { ...DEFAULT_SHORTCUTS } };
}

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    /* ignore */
  }
}

export function getSettings(): AppSettings {
  return { ...current, shortcuts: { ...current.shortcuts } };
}

export function updateSettings(patch: Partial<Omit<AppSettings, "shortcuts">> & { shortcuts?: Partial<Record<ShortcutAction, string>> }): AppSettings {
  current = {
    ...current,
    ...patch,
    shortcuts: patch.shortcuts ? { ...current.shortcuts, ...patch.shortcuts } : current.shortcuts,
  };
  persist();
  const snap = getSettings();
  for (const fn of listeners) fn(snap);
  return snap;
}

export function resetShortcuts(): AppSettings {
  return updateSettings({ shortcuts: { ...DEFAULT_SHORTCUTS } });
}

export function onSettingsChange(fn: (s: AppSettings) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Formats a stored shortcut key into a crisp badge label for buttons/tooltips. */
export function formatKeyBadge(key: string): string {
  switch (key) {
    case "ArrowLeft":
      return "←";
    case "ArrowRight":
      return "→";
    case "ArrowUp":
      return "↑";
    case "ArrowDown":
      return "↓";
    case " ":
      return "Space";
    case "Tab":
      return "Tab";
    default:
      return key.length === 1 ? key.toUpperCase() : key;
  }
}

/** Normalizes a KeyboardEvent key into our storable shortcut key string. */
export function normalizeEventKey(e: KeyboardEvent): string | null {
  if (e.key === "Control" || e.key === "Shift" || e.key === "Alt" || e.key === "Meta") {
    return null;
  }
  if (e.key === "Escape") return null;
  if (e.key.length === 1) return e.key.toLowerCase();
  return e.key;
}

export function matchesBinding(e: KeyboardEvent, binding: string): boolean {
  if (!binding) return false;
  if (binding.length === 1) {
    return e.key.toLowerCase() === binding.toLowerCase();
  }
  return e.key === binding;
}
