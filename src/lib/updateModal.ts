import {
  downloadAndInstallUpdate,
  openExternalUrl,
  subscribeUpdateProgress,
  type UpdateCheckResult,
} from "./bridge";
import { t } from "./i18n";
import { icons } from "./icons";
import { updateSettings } from "./settings";

export interface UpdateModalOptions {
  info: UpdateCheckResult;
  preview?: boolean;
  onToast?: (msg: string) => void;
}

/**
 * Comic-styled GitHub Auto-Update popup modal.
 * Downloads the unsigned Windows installer or portable binary directly in-app
 * with live progress, verifies its integrity/host, and launches the upgrade.
 */
export function openUpdateModal(options: UpdateModalOptions): void {
  if (document.querySelector(".update-modal-backdrop")) return;
  const { info, preview = false, onToast } = options;

  const backdrop = document.createElement("div");
  backdrop.className = "exit-modal-backdrop update-modal-backdrop";

  const notesHtml = formatReleaseNotes(info.releaseNotes || t("updateNoNotes"));
  const pubDate = info.publishedAt ? info.publishedAt.slice(0, 10) : "";

  backdrop.innerHTML = `
    <div class="exit-modal update-modal" role="dialog" aria-modal="true">
      <div class="update-head">
        <div class="update-head-left">
          ${icons.logo}
          <div>
            <h3>${escapeHtml(t("updateAvailableTitle"))}</h3>
            <div class="update-version-row">
              <span class="update-version-pill">${escapeHtml(t("updateCurrentToNew", { cur: info.currentVersion, next: info.latestVersion }))}</span>
              ${pubDate ? `<span class="update-date">${escapeHtml(pubDate)}</span>` : ""}
              ${preview ? `<span class="update-preview-badge">${escapeHtml(t("updatePreviewTag"))}</span>` : ""}
            </div>
          </div>
        </div>
        <button type="button" class="win-btn" id="updCloseBtn" aria-label="${escapeHtml(t("close"))}">${icons.close}</button>
      </div>

      <div class="update-notes-box">
        <div class="update-notes-label">${escapeHtml(t("updateNotesTitle"))}</div>
        <div class="update-notes-body">${notesHtml}</div>
      </div>

      <div class="update-progress-wrap" id="updProgressWrap">
        <div class="update-progress-text tabular" id="updProgressText"></div>
        <div class="export-progress active"><div class="export-progress-bar" id="updProgressBar"></div></div>
      </div>

      <div class="update-error" id="updError"></div>

      <div class="update-actions">
        <div class="update-actions-left">
          ${!preview ? `<button type="button" class="btn-outline" id="updSkipBtn">${escapeHtml(t("updateSkip"))}</button>` : ""}
          ${info.htmlUrl ? `<button type="button" class="btn-outline" id="updGithubBtn">${escapeHtml(t("updateOpenGithub"))}</button>` : ""}
        </div>
        <div class="update-actions-right">
          <button type="button" class="btn-outline" id="updLaterBtn">${escapeHtml(t("updateLater"))}</button>
          <button type="button" class="btn-primary" id="updInstallBtn">${escapeHtml(t("updateNow"))}</button>
        </div>
      </div>
    </div>
  `;

  const installBtn = backdrop.querySelector<HTMLButtonElement>("#updInstallBtn")!;
  const laterBtn = backdrop.querySelector<HTMLButtonElement>("#updLaterBtn")!;
  const closeBtn = backdrop.querySelector<HTMLButtonElement>("#updCloseBtn")!;
  const skipBtn = backdrop.querySelector<HTMLButtonElement>("#updSkipBtn");
  const githubBtn = backdrop.querySelector<HTMLButtonElement>("#updGithubBtn");
  const progWrap = backdrop.querySelector<HTMLElement>("#updProgressWrap")!;
  const progText = backdrop.querySelector<HTMLElement>("#updProgressText")!;
  const progBar = backdrop.querySelector<HTMLElement>("#updProgressBar")!;
  const errEl = backdrop.querySelector<HTMLElement>("#updError")!;

  let busy = false;
  let unlisten: (() => void) | null = null;

  const dismiss = () => {
    if (busy) return;
    unlisten?.();
    window.removeEventListener("keydown", onKey, true);
    backdrop.remove();
  };

  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      dismiss();
    }
  };

  closeBtn.addEventListener("click", dismiss);
  laterBtn.addEventListener("click", dismiss);
  skipBtn?.addEventListener("click", () => {
    updateSettings({ skippedUpdateVersion: info.latestVersion });
    dismiss();
  });
  githubBtn?.addEventListener("click", () => {
    if (info.htmlUrl) void openExternalUrl(info.htmlUrl);
  });

  installBtn.addEventListener("click", async () => {
    if (busy) return;
    errEl.textContent = "";
    errEl.classList.remove("visible");

    if (preview) {
      busy = true;
      installBtn.disabled = true;
      progWrap.classList.add("visible");
      let pct = 0;
      const timer = window.setInterval(() => {
        pct = Math.min(100, pct + 18);
        progBar.style.width = `${pct}%`;
        progText.textContent = pct < 100 ? t("updateDownloading", { pct }) : t("updateInstalling");
        if (pct >= 100) {
          window.clearInterval(timer);
          window.setTimeout(() => {
            busy = false;
            installBtn.disabled = false;
            onToast?.(t("updateUpToDate", { cur: info.currentVersion }));
            dismiss();
          }, 550);
        }
      }, 180);
      return;
    }

    if (!info.downloadUrl || !info.assetName) {
      errEl.textContent = t("updateNoAsset");
      errEl.classList.add("visible");
      return;
    }

    busy = true;
    installBtn.disabled = true;
    laterBtn.disabled = true;
    progWrap.classList.add("visible");
    progBar.style.width = "4%";
    progText.textContent = t("updateDownloading", { pct: 0 });

    try {
      unlisten = await subscribeUpdateProgress((ev) => {
        const pct = Math.max(0, Math.min(100, Math.round(ev.percent)));
        progBar.style.width = `${pct}%`;
        progText.textContent = pct < 100 ? t("updateDownloading", { pct }) : t("updateInstalling");
      });
      await downloadAndInstallUpdate(info.downloadUrl, info.assetName);
      progBar.style.width = "100%";
      progText.textContent = t("updateInstalling");
    } catch (err) {
      busy = false;
      installBtn.disabled = false;
      laterBtn.disabled = false;
      unlisten?.();
      unlisten = null;
      errEl.textContent = t("updateInstallFailed", { err: String(err) });
      errEl.classList.add("visible");
    }
  });

  window.addEventListener("keydown", onKey, true);
  document.body.appendChild(backdrop);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatReleaseNotes(raw: string): string {
  const lines = raw.replace(/\r\n/g, "\n").split("\n").slice(0, 40);
  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return "";
      if (trimmed.startsWith("### ")) return `<h4>${escapeHtml(trimmed.slice(4))}</h4>`;
      if (trimmed.startsWith("## ")) return `<h4>${escapeHtml(trimmed.slice(3))}</h4>`;
      if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
        return `<div class="upd-bullet">• ${escapeHtml(trimmed.slice(2))}</div>`;
      }
      return `<p>${escapeHtml(trimmed)}</p>`;
    })
    .filter(Boolean)
    .join("");
}
