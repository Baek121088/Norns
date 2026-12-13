import { DRAW_SWATCHES } from "./types";

const RECENT_KEY = "norns.recentColors";
const RECENT_MAX = 6;

function loadRecent(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(arr) ? arr.filter((c): c is string => typeof c === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function rememberColor(color: string): void {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return;
  const presets = (DRAW_SWATCHES as readonly string[]).map((c) => c.toLowerCase());
  if (presets.includes(color.toLowerCase())) return;
  const next = [color, ...loadRecent().filter((c) => c.toLowerCase() !== color.toLowerCase())].slice(
    0,
    RECENT_MAX,
  );
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
}

/** Normalizes any CSS hex color to `#rrggbb` for `<input type="color">`. */
export function toHex6(color: string, fallback = "#5b8def"): string {
  if (/^#[0-9a-f]{6}$/i.test(color)) return color.toLowerCase();
  const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color);
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toLowerCase();
  return fallback;
}

export interface ColorPickerOptions {
  current: string;
  allowTransparent?: boolean;
  /** Called on every pick. `commit` is false while the native picker is being dragged. */
  onPick: (color: string, commit: boolean) => void;
  title?: string;
}

/**
 * Swatch row with presets, recently used custom colors and a "custom color"
 * button that opens the system color picker, so any color can be chosen.
 */
export function makeColorPicker(opts: ColorPickerOptions): HTMLElement {
  const row = document.createElement("div");
  row.className = "swatch-row color-picker-row";

  const markActive = (btn: HTMLElement | null) => {
    row.querySelectorAll(".swatch").forEach((x) => x.classList.remove("active"));
    btn?.classList.add("active");
  };

  const cur = opts.current.toLowerCase();
  let matched = false;

  const addSwatch = (c: string, extraClass = "") => {
    const b = document.createElement("button");
    b.type = "button";
    const isActive = cur === c.toLowerCase();
    if (isActive) matched = true;
    b.className = `swatch${c === "transparent" ? " none-fill" : ""}${extraClass}${isActive ? " active" : ""}`;
    if (c !== "transparent") b.style.background = c;
    b.title = c === "transparent" ? "없음" : c;
    b.addEventListener("click", () => {
      markActive(b);
      customInput.value = c === "transparent" ? customInput.value : toHex6(c);
      opts.onPick(c, true);
    });
    row.appendChild(b);
  };

  if (opts.allowTransparent) addSwatch("transparent");
  for (const c of DRAW_SWATCHES) addSwatch(c);

  const recent = loadRecent();
  if (recent.length > 0) {
    const sep = document.createElement("span");
    sep.className = "swatch-sep";
    row.appendChild(sep);
    for (const c of recent) addSwatch(c, " recent");
  }

  // Custom color button (system picker)
  const customWrap = document.createElement("label");
  customWrap.className = "swatch custom-swatch";
  customWrap.title = opts.title ?? "사용자 지정 색상";
  const customInput = document.createElement("input");
  customInput.type = "color";
  customInput.value = toHex6(opts.current);
  const customDot = document.createElement("span");
  customDot.className = "custom-swatch-dot";
  if (!matched && opts.current !== "transparent") {
    customWrap.classList.add("active");
    customDot.style.background = opts.current;
  }
  customInput.addEventListener("input", () => {
    customDot.style.background = customInput.value;
    markActive(customWrap);
    opts.onPick(customInput.value, false);
  });
  customInput.addEventListener("change", () => {
    rememberColor(customInput.value);
    opts.onPick(customInput.value, true);
  });
  customWrap.append(customInput, customDot);
  row.appendChild(customWrap);

  return row;
}
