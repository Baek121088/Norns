import { t } from "./i18n";

/**
 * Comic-styled modal text prompt (replaces native Edge/browser `window.prompt`).
 */
export function openTextPrompt(options: {
  title: string;
  initialValue: string;
  placeholder?: string;
  confirmLabel?: string;
}): Promise<string | null> {
  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "exit-modal-backdrop";

    const modal = document.createElement("div");
    modal.className = "exit-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");

    const heading = document.createElement("h3");
    heading.textContent = options.title;

    const input = document.createElement("input");
    input.type = "text";
    input.className = "comic-prompt-input";
    input.value = options.initialValue;
    if (options.placeholder) input.placeholder = options.placeholder;

    const actions = document.createElement("div");
    actions.className = "exit-modal-actions";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn-outline";
    cancelBtn.textContent = t("cancel");

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "btn-primary";
    okBtn.textContent = options.confirmLabel ?? t("confirm");

    actions.append(cancelBtn, okBtn);
    modal.append(heading, input, actions);
    backdrop.appendChild(modal);

    let done = false;
    const finish = (val: string | null) => {
      if (done) return;
      done = true;
      window.removeEventListener("keydown", onKey, true);
      backdrop.remove();
      resolve(val);
    };

    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        finish(null);
      } else if (e.key === "Enter") {
        e.preventDefault();
        finish(input.value);
      }
    };

    cancelBtn.addEventListener("click", () => finish(null));
    okBtn.addEventListener("click", () => finish(input.value));
    backdrop.addEventListener("pointerdown", (e) => {
      if (e.target === backdrop) finish(null);
    });

    window.addEventListener("keydown", onKey, true);
    document.body.appendChild(backdrop);
    input.focus();
    input.select();
  });
}

/**
 * Comic-styled modal confirmation dialog (replaces native Edge/browser `window.confirm`).
 */
export function openConfirmModal(options: {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "exit-modal-backdrop";

    const modal = document.createElement("div");
    modal.className = "exit-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");

    const heading = document.createElement("h3");
    heading.textContent = options.title;

    const desc = document.createElement("p");
    desc.textContent = options.message;

    const actions = document.createElement("div");
    actions.className = "exit-modal-actions";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn-outline";
    cancelBtn.textContent = options.cancelLabel ?? t("cancel");

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = options.danger ? "btn-danger-subtle" : "btn-primary";
    okBtn.textContent = options.confirmLabel ?? t("confirm");

    actions.append(cancelBtn, okBtn);
    modal.append(heading, desc, actions);
    backdrop.appendChild(modal);

    let done = false;
    const finish = (val: boolean) => {
      if (done) return;
      done = true;
      window.removeEventListener("keydown", onKey, true);
      backdrop.remove();
      resolve(val);
    };

    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      } else if (e.key === "Enter") {
        e.preventDefault();
        finish(true);
      }
    };

    cancelBtn.addEventListener("click", () => finish(false));
    okBtn.addEventListener("click", () => finish(true));
    backdrop.addEventListener("pointerdown", (e) => {
      if (e.target === backdrop) finish(false);
    });

    window.addEventListener("keydown", onKey, true);
    document.body.appendChild(backdrop);
    okBtn.focus();
  });
}
