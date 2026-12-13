import { getLocale, LOCALE_OPTIONS, setLocale, t, type I18nKey, type Locale } from "./i18n";
import { icons } from "./icons";
import {
  formatKeyBadge,
  getSettings,
  normalizeEventKey,
  resetShortcuts,
  updateSettings,
  type ShortcutAction,
  type ToolbarDock,
} from "./settings";
import { buildThemePanel } from "./theme";

export type SettingsTab = "general" | "theme" | "dock" | "shortcuts";

export interface SettingsModalOptions {
  initialTab?: SettingsTab;
  appVersion: string;
  onCheckUpdates: () => Promise<void>;
  onPreviewUpdatePopup: () => void;
  onToast: (msg: string) => void;
}

const SHORTCUT_ITEMS: Array<{ action: ShortcutAction; labelKey: I18nKey }> = [
  { action: "select", labelKey: "toolSelect" },
  { action: "lasso", labelKey: "toolLasso" },
  { action: "draw", labelKey: "toolDraw" },
  { action: "eraser", labelKey: "toolEraser" },
  { action: "textbox", labelKey: "toolText" },
  { action: "memo", labelKey: "toolMemo" },
  { action: "shape", labelKey: "toolShape" },
  { action: "frame", labelKey: "toolFrame" },
  { action: "smartSnap", labelKey: "snap" },
  { action: "gridSnap", labelKey: "grid" },
  { action: "layers", labelKey: "layers" },
  { action: "inspector", labelKey: "inspector" },
  { action: "minimap", labelKey: "minimapToggle" },
  { action: "viewerMode", labelKey: "toggleViewerMode" },
  { action: "videoPrevFrame", labelKey: "emptyKeyArrow" },
  { action: "videoNextFrame", labelKey: "emptyKeyArrowDesc" },
  { action: "videoPlayPause", labelKey: "viewer" },
];

/**
 * Tabbed comic-styled Norns Settings modal:
 *  - Language (KO / JA / EN / ZH) & GitHub Auto-Update
 *  - Theme presets & custom colors
 *  - Editing toolbar dock position (North / South / East / West)
 *  - Custom keyboard shortcuts rebinding
 */
export function openSettingsModal(options: SettingsModalOptions): void {
  if (document.querySelector(".settings-modal-backdrop")) return;

  let activeTab: SettingsTab = options.initialTab ?? "general";
  let listeningAction: ShortcutAction | null = null;

  const backdrop = document.createElement("div");
  backdrop.className = "exit-modal-backdrop settings-modal-backdrop";

  const modal = document.createElement("div");
  modal.className = "exit-modal settings-modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  backdrop.appendChild(modal);

  const dismiss = () => {
    window.removeEventListener("keydown", onKey, true);
    backdrop.remove();
  };

  const render = () => {
    const settings = getSettings();
    const loc = getLocale();

    const videoLabels: Record<"prev" | "next" | "play", string> =
      loc === "en"
        ? { prev: "Video Prev Frame", next: "Video Next Frame", play: "Video Play / Pause" }
        : loc === "ja"
          ? { prev: "動画 前のフレーム", next: "動画 次のフレーム", play: "動画 再生 / 一時停止" }
          : loc === "zh"
            ? { prev: "视频上一帧", next: "视频下一帧", play: "视频播放 / 暂停" }
            : { prev: "영상 이전 프레임", next: "영상 다음 프레임", play: "영상 재생 / 일시정지" };

    modal.innerHTML = `
      <div class="settings-head">
        <div class="settings-head-left">
          ${icons.settings}
          <h3>${t("settingsTitle")}</h3>
          <span class="settings-ver-badge">v${options.appVersion}</span>
        </div>
        <button type="button" class="win-btn" id="setCloseBtn" aria-label="${t("close")}">${icons.close}</button>
      </div>
      <div class="settings-layout">
        <nav class="settings-nav" role="tablist">
          <button type="button" class="settings-tab${activeTab === "general" ? " active" : ""}" data-tab="general">${t("tabGeneral")}</button>
          <button type="button" class="settings-tab${activeTab === "theme" ? " active" : ""}" data-tab="theme">${t("tabTheme")}</button>
          <button type="button" class="settings-tab${activeTab === "dock" ? " active" : ""}" data-tab="dock">${t("tabDock")}</button>
          <button type="button" class="settings-tab${activeTab === "shortcuts" ? " active" : ""}" data-tab="shortcuts">${t("tabShortcuts")}</button>
        </nav>
        <div class="settings-content" id="settingsContent"></div>
      </div>
    `;

    modal.querySelector("#setCloseBtn")!.addEventListener("click", dismiss);
    modal.querySelectorAll<HTMLButtonElement>(".settings-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        listeningAction = null;
        activeTab = btn.dataset.tab as SettingsTab;
        render();
      });
    });

    const content = modal.querySelector<HTMLElement>("#settingsContent")!;

    if (activeTab === "general") {
      content.innerHTML = `
        <div class="set-section">
          <div class="set-section-title">${t("langSectionTitle")}</div>
          <div class="set-section-desc">${t("langSectionDesc")}</div>
          <div class="lang-grid" id="langGrid"></div>
        </div>
        <div class="set-sep"></div>
        <div class="set-section">
          <div class="set-section-title">${t("updateSectionTitle")}</div>
          <label class="set-field-label">
            <span>${t("updateRepoLabel")}</span>
            <input type="text" class="comic-prompt-input" id="setRepoInput" value="${escapeAttr(settings.githubRepo)}" placeholder="${escapeAttr(t("updateRepoPlaceholder"))}" />
          </label>
          <label class="check-row">
            <span>${t("autoCheckLabel")}</span>
            <input type="checkbox" id="setAutoUpdate" ${settings.autoCheckUpdates ? "checked" : ""} />
          </label>
          <div class="set-btn-row">
            <button type="button" class="btn-primary" id="setCheckNow">${t("checkUpdateNow")}</button>
            <button type="button" class="btn-outline" id="setPreviewUpdate">${t("previewUpdatePopup")}</button>
          </div>
          <div class="set-meta-note">${t("currentVersionLabel")}: v${options.appVersion}</div>
        </div>
      `;

      const langGrid = content.querySelector<HTMLElement>("#langGrid")!;
      for (const opt of LOCALE_OPTIONS) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `lang-card${loc === opt.id ? " active" : ""}`;
        b.innerHTML = `<span class="lang-native">${opt.native}</span><span class="lang-sub">${opt.label}</span>`;
        b.addEventListener("click", () => {
          setLocale(opt.id as Locale);
          render();
        });
        langGrid.appendChild(b);
      }

      const repoInput = content.querySelector<HTMLInputElement>("#setRepoInput")!;
      repoInput.addEventListener("change", () => {
        updateSettings({ githubRepo: repoInput.value.trim(), skippedUpdateVersion: "" });
      });
      const autoChk = content.querySelector<HTMLInputElement>("#setAutoUpdate")!;
      autoChk.addEventListener("change", () => {
        updateSettings({ autoCheckUpdates: autoChk.checked });
      });
      content.querySelector("#setCheckNow")!.addEventListener("click", () => {
        updateSettings({ githubRepo: repoInput.value.trim() });
        void options.onCheckUpdates();
      });
      content.querySelector("#setPreviewUpdate")!.addEventListener("click", () => {
        options.onPreviewUpdatePopup();
      });
      return;
    }

    if (activeTab === "theme") {
      const note = document.createElement("div");
      note.className = "set-meta-note";
      note.textContent = t("themeDefaultNote");
      const panelWrap = document.createElement("div");
      panelWrap.className = "settings-theme-wrap";
      buildThemePanel(panelWrap);
      content.append(panelWrap, note);
      return;
    }

    if (activeTab === "dock") {
      const dock = settings.toolbarDock;
      content.innerHTML = `
        <div class="set-section">
          <div class="set-section-title">${t("dockSectionTitle")}</div>
          <div class="set-section-desc">${t("dockSectionDesc")}</div>
          <div class="dock-compass">
            <button type="button" class="dock-dir-btn north${dock === "north" ? " active" : ""}" data-dock="north">${t("dockNorth")}</button>
            <div class="dock-middle-row">
              <button type="button" class="dock-dir-btn west${dock === "west" ? " active" : ""}" data-dock="west">${t("dockWest")}</button>
              <div class="dock-preview-box dock-${dock}">
                <div class="dock-preview-bar"></div>
                <span>Norns</span>
              </div>
              <button type="button" class="dock-dir-btn east${dock === "east" ? " active" : ""}" data-dock="east">${t("dockEast")}</button>
            </div>
            <button type="button" class="dock-dir-btn south${dock === "south" ? " active" : ""}" data-dock="south">${t("dockSouth")}</button>
          </div>
        </div>
      `;
      content.querySelectorAll<HTMLButtonElement>(".dock-dir-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const next = btn.dataset.dock as ToolbarDock;
          updateSettings({ toolbarDock: next });
          options.onToast(t("toastDockChanged", { dir: btn.textContent ?? next }));
          render();
        });
      });
      return;
    }

    if (activeTab === "shortcuts") {
      content.innerHTML = `
        <div class="set-section">
          <div class="set-section-head-row">
            <div>
              <div class="set-section-title">${t("shortcutsSectionTitle")}</div>
              <div class="set-section-desc">${t("shortcutsSectionDesc")}</div>
            </div>
            <button type="button" class="btn-outline" id="setResetShortcuts">${t("shortcutsReset")}</button>
          </div>
          <div class="shortcuts-list" id="shortcutsList"></div>
        </div>
      `;

      const list = content.querySelector<HTMLElement>("#shortcutsList")!;
      for (const item of SHORTCUT_ITEMS) {
        const row = document.createElement("div");
        row.className = "shortcut-row";
        const label = document.createElement("span");
        label.className = "shortcut-label";
        if (item.action === "videoPrevFrame") label.textContent = videoLabels.prev;
        else if (item.action === "videoNextFrame") label.textContent = videoLabels.next;
        else if (item.action === "videoPlayPause") label.textContent = videoLabels.play;
        else label.textContent = t(item.labelKey);

        const btn = document.createElement("button");
        btn.type = "button";
        const isListening = listeningAction === item.action;
        btn.className = `shortcut-key-btn${isListening ? " listening" : ""}`;
        btn.textContent = isListening
          ? t("shortcutsListening")
          : formatKeyBadge(settings.shortcuts[item.action]);
        btn.addEventListener("click", () => {
          listeningAction = isListening ? null : item.action;
          render();
        });

        row.append(label, btn);
        list.appendChild(row);
      }

      content.querySelector("#setResetShortcuts")!.addEventListener("click", () => {
        listeningAction = null;
        resetShortcuts();
        options.onToast(t("toastShortcutReset"));
        render();
      });
    }
  };

  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (listeningAction) {
      e.preventDefault();
      if (e.key === "Escape") {
        listeningAction = null;
        render();
        return;
      }
      const key = normalizeEventKey(e);
      if (!key) return;
      const cur = getSettings().shortcuts;
      const patch: Partial<Record<ShortcutAction, string>> = { [listeningAction]: key };
      // If another action already used this key, swap cleanly so no duplicate conflict occurs
      for (const [act, bound] of Object.entries(cur) as Array<[ShortcutAction, string]>) {
        if (act !== listeningAction && bound.toLowerCase() === key.toLowerCase()) {
          patch[act] = cur[listeningAction];
        }
      }
      updateSettings({ shortcuts: patch });
      listeningAction = null;
      options.onToast(t("toastShortcutSaved"));
      render();
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      dismiss();
    }
  };

  backdrop.addEventListener("pointerdown", (e) => {
    if (e.target === backdrop) dismiss();
  });

  window.addEventListener("keydown", onKey, true);
  render();
  document.body.appendChild(backdrop);
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
