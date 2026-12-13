import { getLocale, t } from "./i18n";

/**
 * Webtoon / Comic Studio theming system.
 * Fresh-install defaults: Webtoon Light (light) & Studio Gray (dark).
 * Always persists the user's last selected theme across sessions.
 */

export interface ThemeColors {
  bg: string;
  surface: string;
  accent: string;
  ink: string;
}

export interface ThemePreset {
  id: string;
  labels: { ko: string; en: string; ja: string; zh: string };
  mode: "dark" | "light";
  colors: ThemeColors;
}

export const THEME_PRESETS: ThemePreset[] = [
  // Light — Crisp Webtoon / Comic Paper palettes (Default Light: Webtoon Light)
  {
    id: "webtoon-light",
    labels: { ko: "웹툰 라이트", en: "Webtoon Light", ja: "ウェブトゥーン白", zh: "漫画浅色" },
    mode: "light",
    colors: { bg: "#EDF0F5", surface: "#FFFFFF", accent: "#FF4D5A", ink: "#14161D" },
  },
  {
    id: "manga-blue",
    labels: { ko: "망가 블루", en: "Manga Blue", ja: "マンガブルー", zh: "漫画蓝" },
    mode: "light",
    colors: { bg: "#E9F0FA", surface: "#FFFFFF", accent: "#2563EB", ink: "#121826" },
  },
  {
    id: "comic-pop",
    labels: { ko: "코믹 옐로우", en: "Comic Yellow", ja: "コミック黄", zh: "漫画黄" },
    mode: "light",
    colors: { bg: "#F2F1EA", surface: "#FFFFFF", accent: "#F59E0B", ink: "#181612" },
  },
  {
    id: "studio-mint",
    labels: { ko: "원고지 그린", en: "Paper Green", ja: "原稿グリーン", zh: "原稿绿" },
    mode: "light",
    colors: { bg: "#EBF3EE", surface: "#FFFFFF", accent: "#10B981", ink: "#131D17" },
  },

  // Dark — Lifted Comic Slate & Gray palettes (Default Dark: Studio Gray)
  {
    id: "studio-gray",
    labels: { ko: "스튜디오 그레이", en: "Studio Gray", ja: "スタジオグレー", zh: "工作室灰" },
    mode: "dark",
    colors: { bg: "#353841", surface: "#454954", accent: "#FF5A67", ink: "#F8F9FB" },
  },
  {
    id: "night-comic",
    labels: { ko: "나이트 코믹", en: "Night Comic", ja: "ナイトコミック", zh: "暗夜漫画" },
    mode: "dark",
    colors: { bg: "#2B2E38", surface: "#393D4A", accent: "#FFCC33", ink: "#F5F7FA" },
  },
  {
    id: "ink-cyan",
    labels: { ko: "잉크 시안", en: "Ink Cyan", ja: "インクシアン", zh: "墨水青" },
    mode: "dark",
    colors: { bg: "#262D3B", surface: "#333D50", accent: "#38BDF8", ink: "#F2F7FC" },
  },
  {
    id: "neon-emerald",
    labels: { ko: "스튜디오 다크", en: "Studio Mint", ja: "スタジオダーク", zh: "工作室绿" },
    mode: "dark",
    colors: { bg: "#26312E", surface: "#33423E", accent: "#34D399", ink: "#EFF8F4" },
  },
];

export function presetLabel(p: ThemePreset): string {
  return p.labels[getLocale()] ?? p.labels.ko;
}

export const DEFAULT_LIGHT_THEME: ThemeColors = { ...THEME_PRESETS[0].colors }; // Webtoon Light
export const DEFAULT_DARK_THEME: ThemeColors = { ...THEME_PRESETS[4].colors }; // Studio Gray

function pickInitialDefaultTheme(): ThemeColors {
  if (typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches) {
    return { ...DEFAULT_DARK_THEME };
  }
  return { ...DEFAULT_LIGHT_THEME };
}

export const DEFAULT_THEME: ThemeColors = pickInitialDefaultTheme();

const STORAGE_KEY = "norns.comicTheme.v4";
const LAST_LIGHT_KEY = "norns.lastLightTheme.v4";
const LAST_DARK_KEY = "norns.lastDarkTheme.v4";

let current: ThemeColors = { ...DEFAULT_THEME };
const listeners = new Set<(t: ThemeColors) => void>();

function parseHex(hex: string): [number, number, number] {
  let h = hex.trim().replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** `rgba()` string for canvas drawing, which can't resolve CSS variables. */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function isHex(v: unknown): v is string {
  return typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
}

function loadStoredColors(key: string, fallback: ThemeColors): ThemeColors {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const obj = JSON.parse(raw) as Partial<ThemeColors>;
      if (isHex(obj.bg) && isHex(obj.surface) && isHex(obj.accent) && isHex(obj.ink)) {
        return { bg: obj.bg, surface: obj.surface, accent: obj.accent, ink: obj.ink };
      }
    }
  } catch {
    /* ignore */
  }
  return { ...fallback };
}

export function getTheme(): ThemeColors {
  return { ...current };
}

export function isLightTheme(tColors: ThemeColors = current): boolean {
  return luminance(tColors.bg) > 0.4;
}

export function applyTheme(next: ThemeColors, persist = true): void {
  current = { ...next };
  const root = document.documentElement;
  root.style.setProperty("--c-bg", next.bg);
  root.style.setProperty("--c-surface", next.surface);
  root.style.setProperty("--c-accent", next.accent);
  root.style.setProperty("--c-ink", next.ink);

  root.style.setProperty("--on-accent", luminance(next.accent) > 0.36 ? "#14161D" : "#FFFFFF");

  const light = isLightTheme(next);
  root.style.setProperty("color-scheme", light ? "light" : "dark");
  root.classList.toggle("theme-light", light);
  root.classList.toggle("theme-dark", !light);

  if (persist) {
    try {
      const serialized = JSON.stringify(next);
      localStorage.setItem(STORAGE_KEY, serialized);
      localStorage.setItem(light ? LAST_LIGHT_KEY : LAST_DARK_KEY, serialized);
    } catch {
      /* storage unavailable */
    }
  }
  for (const fn of listeners) fn(getTheme());
}

/** Switches instantly between saved Light (default: Webtoon Light) and Dark (default: Studio Gray). */
export function toggleLightDark(): boolean {
  const goLight = !isLightTheme(current);
  const target = goLight
    ? loadStoredColors(LAST_LIGHT_KEY, DEFAULT_LIGHT_THEME)
    : loadStoredColors(LAST_DARK_KEY, DEFAULT_DARK_THEME);
  applyTheme(target, true);
  return goLight;
}

export function loadSavedTheme(): void {
  const saved = loadStoredColors(STORAGE_KEY, pickInitialDefaultTheme());
  applyTheme(saved, false);
}

export function onThemeChange(fn: (t: ThemeColors) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Builds the contents of the comic theme picker (used in both quick popover & Settings modal). */
export function buildThemePanel(container: HTMLElement): void {
  container.innerHTML = "";
  const loc = getLocale();
  const fieldLabels: Record<keyof ThemeColors, string> =
    loc === "en"
      ? { bg: "Canvas", surface: "Panel", accent: "Accent", ink: "Ink" }
      : loc === "ja"
        ? { bg: "背景", surface: "パネル", accent: "アクセント", ink: "文字" }
        : loc === "zh"
          ? { bg: "画布", surface: "面板", accent: "强调色", ink: "文字" }
          : { bg: "원고 배경", surface: "컷 패널", accent: "포인트 색", ink: "잉크 글자" };

  const head = document.createElement("div");
  head.className = "theme-panel-head";
  const titleSpan = document.createElement("span");
  titleSpan.textContent = t("tabTheme");
  head.appendChild(titleSpan);

  const modeSeg = document.createElement("div");
  modeSeg.className = "theme-mode-switch";
  const lightBtn = document.createElement("button");
  lightBtn.type = "button";
  lightBtn.textContent = loc === "en" ? "Light" : loc === "ja" ? "ライト" : loc === "zh" ? "浅色" : "라이트";
  const darkBtn = document.createElement("button");
  darkBtn.type = "button";
  darkBtn.textContent = loc === "en" ? "Dark" : loc === "ja" ? "ダーク" : loc === "zh" ? "深色" : "다크";
  modeSeg.append(lightBtn, darkBtn);
  head.appendChild(modeSeg);
  container.appendChild(head);

  const grid = document.createElement("div");
  grid.className = "theme-preset-grid";
  container.appendChild(grid);

  const custom = document.createElement("div");
  custom.className = "theme-custom";
  container.appendChild(custom);

  const inputs = new Map<keyof ThemeColors, HTMLInputElement>();

  const syncActive = () => {
    const cur = getTheme();
    const light = isLightTheme(cur);
    lightBtn.classList.toggle("active", light);
    darkBtn.classList.toggle("active", !light);

    grid.querySelectorAll<HTMLButtonElement>(".theme-preset").forEach((b) => {
      const p = THEME_PRESETS.find((x) => x.id === b.dataset.id);
      const same =
        !!p &&
        (Object.keys(p.colors) as Array<keyof ThemeColors>).every(
          (k) => p.colors[k].toLowerCase() === cur[k].toLowerCase(),
        );
      b.classList.toggle("active", same);
    });
    for (const [k, input] of inputs) input.value = cur[k].toLowerCase();
  };

  lightBtn.addEventListener("click", () => {
    if (!isLightTheme()) {
      toggleLightDark();
      syncActive();
    }
  });
  darkBtn.addEventListener("click", () => {
    if (isLightTheme()) {
      toggleLightDark();
      syncActive();
    }
  });

  for (const p of THEME_PRESETS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "theme-preset";
    b.dataset.id = p.id;
    const lbl = presetLabel(p);
    b.title = lbl;
    b.innerHTML = `
      <span class="theme-preview" style="background:${p.colors.bg};border-color:${p.colors.ink}">
        <span style="background:${p.colors.surface};border:1.5px solid ${p.colors.ink}"></span>
        <span style="background:${p.colors.accent};border:1.5px solid ${p.colors.ink}"></span>
        <span style="background:${p.colors.ink}"></span>
      </span>
      <span class="theme-preset-label">${lbl}</span>`;
    b.addEventListener("click", () => {
      applyTheme(p.colors);
      syncActive();
    });
    grid.appendChild(b);
  }

  const customHead = document.createElement("div");
  customHead.className = "theme-sub-head";
  customHead.textContent =
    loc === "en" ? "Custom Colors" : loc === "ja" ? "カスタム配色" : loc === "zh" ? "自定义颜色" : "잉크 색상 직접 조정";
  custom.appendChild(customHead);

  const row = document.createElement("div");
  row.className = "theme-field-row";
  custom.appendChild(row);
  for (const key of ["bg", "surface", "accent", "ink"] as Array<keyof ThemeColors>) {
    const lab = document.createElement("label");
    lab.className = "theme-field";
    const input = document.createElement("input");
    input.type = "color";
    input.value = current[key].toLowerCase();
    input.addEventListener("input", () => {
      applyTheme({ ...getTheme(), [key]: input.value }, false);
      syncActive();
    });
    input.addEventListener("change", () => {
      applyTheme({ ...getTheme(), [key]: input.value });
      syncActive();
    });
    const sp = document.createElement("span");
    sp.textContent = fieldLabels[key];
    lab.append(input, sp);
    row.appendChild(lab);
    inputs.set(key, input);
  }

  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "btn-outline theme-reset";
  reset.textContent =
    loc === "en"
      ? "Reset Current Mode Default"
      : loc === "ja"
        ? "現在のモードを初期化"
        : loc === "zh"
          ? "恢复当前模式默认"
          : "현재 모드 기본값으로 복원";
  reset.addEventListener("click", () => {
    applyTheme(isLightTheme() ? DEFAULT_LIGHT_THEME : DEFAULT_DARK_THEME);
    syncActive();
  });
  custom.appendChild(reset);

  syncActive();
}
