import { resolveMediaUrl } from "./bridge";
import { icons } from "./icons";
import { BLEND_MODES, type BlendMode, type NodeItem } from "./types";

export interface LayersPanelCallbacks {
  onSelectLayer: (nodeId: string, additive: boolean, focusCamera: boolean) => void;
  onToggleVisible: (nodeId: string) => void;
  onToggleLock: (nodeId: string) => void;
  onRenameLayer: (nodeId: string, nextTitle: string) => void;
  onReorderLayer: (dragId: string, targetId: string, position: "before" | "after") => void;
  onChangeBlendMode: (blend: BlendMode) => void;
  onChangeLayerOpacity: (opacity: number, commit: boolean) => void;
  onStepOrder: (dir: "up" | "down") => void;
  onAddFrameLayer: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
}

export interface LayersPanelElements {
  countEl: HTMLElement;
  blendSelect: HTMLSelectElement;
  opacityRange: HTMLInputElement;
  opacityReadout: HTMLElement;
  listEl: HTMLElement;
  btnUp: HTMLButtonElement;
  btnDown: HTMLButtonElement;
  btnDup: HTMLButtonElement;
  btnDel: HTMLButtonElement;
}

/**
 * Renders the Photoshop-style Layers panel (top-most z-index at top),
 * supporting eye visibility, lock, live thumbnails, inline rename, blend modes,
 * layer opacity, and drag-and-drop Z-order reordering.
 */
export function renderLayersPanel(
  els: LayersPanelElements,
  nodes: NodeItem[],
  selectedIds: Set<string>,
  cb: LayersPanelCallbacks,
): void {
  els.countEl.textContent = String(nodes.length);

  // Sync top Blend Mode & Layer Opacity controls with primary selected node
  const selectedList = nodes.filter((n) => selectedIds.has(n.id));
  const primary = selectedList.length > 0 ? selectedList[selectedList.length - 1] : null;

  els.blendSelect.disabled = !primary;
  els.opacityRange.disabled = !primary;
  els.btnUp.disabled = !primary;
  els.btnDown.disabled = !primary;
  els.btnDup.disabled = !primary;
  els.btnDel.disabled = !primary;

  if (primary) {
    els.blendSelect.value = primary.blendMode || "normal";
    const pct = Math.round((primary.layerOpacity ?? 1) * 100);
    els.opacityRange.value = String(pct);
    els.opacityReadout.textContent = `${pct}%`;
  } else {
    els.blendSelect.value = "normal";
    els.opacityRange.value = "100";
    els.opacityReadout.textContent = "—";
  }

  // Keep `.nav-marker` if present (managed by slideMarker)
  const existingMarker = els.listEl.querySelector(".nav-marker");
  els.listEl.innerHTML = "";
  if (existingMarker) els.listEl.appendChild(existingMarker);

  if (nodes.length === 0) {
    const empty = document.createElement("div");
    empty.className = "prop-label";
    empty.style.padding = "18px 10px";
    empty.style.textAlign = "center";
    empty.style.fontWeight = "400";
    empty.innerHTML = "레이어가 비어 있습니다.<br/>이미지, 영상, 메모를 추가해 보세요.";
    els.listEl.appendChild(empty);
    return;
  }

  // Photoshop order: highest Z at top of the list, lowest Z at bottom
  const sorted = [...nodes].sort((a, b) => b.z - a.z);

  let draggingId: string | null = null;

  for (const node of sorted) {
    const row = document.createElement("div");
    row.className = `layer-row${selectedIds.has(node.id) ? " active" : ""}${
      node.visible === false ? " is-hidden-layer" : ""
    }`;
    row.dataset.layerId = node.id;
    row.draggable = true;

    // Visibility Eye toggle
    const eyeBtn = document.createElement("button");
    eyeBtn.type = "button";
    eyeBtn.className = `layer-icon-btn${node.visible === false ? "" : " active"}`;
    eyeBtn.title = node.visible === false ? "레이어 표시" : "레이어 숨기기";
    eyeBtn.innerHTML = node.visible === false ? icons.eyeOff : icons.eye;
    eyeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      cb.onToggleVisible(node.id);
    });

    // Thumbnail preview
    const thumb = document.createElement("div");
    thumb.className = "layer-thumb";
    if (node.data.kind === "image" || node.data.kind === "gif" || node.data.kind === "drawing") {
      const img = document.createElement("img");
      img.src = resolveMediaUrl(node.data.assetId);
      img.alt = "";
      img.loading = "lazy";
      thumb.appendChild(img);
    } else if (node.data.kind === "video") {
      thumb.innerHTML = icons.video;
    } else if (node.data.kind === "text") {
      thumb.innerHTML = icons.memo;
    } else if (node.data.kind === "textbox") {
      thumb.innerHTML = icons.text;
    } else if (node.data.kind === "shape") {
      thumb.innerHTML = icons.shape;
    } else {
      thumb.innerHTML = icons.frame;
    }

    // Name & subtitle (kind + blend/opacity if non-default)
    const meta = document.createElement("div");
    meta.className = "layer-meta";

    const nameEl = document.createElement("div");
    nameEl.className = "layer-name";
    nameEl.textContent = displayName(node);

    const sub = document.createElement("div");
    sub.className = "layer-sub";
    const subParts = [kindLabel(node)];
    if (node.blendMode && node.blendMode !== "normal") {
      subParts.push(node.blendMode);
    }
    const opPct = Math.round((node.layerOpacity ?? 1) * 100);
    if (opPct < 100) {
      subParts.push(`${opPct}%`);
    }
    sub.textContent = subParts.join(" / ");

    meta.append(nameEl, sub);

    // Inline rename on double-click of name
    nameEl.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      const input = document.createElement("input");
      input.type = "text";
      input.className = "layer-name-input";
      input.value = displayName(node);
      nameEl.replaceWith(input);
      input.focus();
      input.select();

      const commit = () => {
        const next = input.value.trim();
        if (next) cb.onRenameLayer(node.id, next);
        else input.replaceWith(nameEl);
      };
      input.addEventListener("keydown", (ev) => {
        ev.stopPropagation();
        if (ev.key === "Enter") input.blur();
        if (ev.key === "Escape") {
          input.value = displayName(node);
          input.blur();
        }
      });
      input.addEventListener("blur", commit, { once: true });
    });

    // Lock toggle
    const lockBtn = document.createElement("button");
    lockBtn.type = "button";
    lockBtn.className = `layer-icon-btn${node.locked ? " active" : ""}`;
    lockBtn.title = node.locked ? "잠금 해제" : "레이어 잠금";
    lockBtn.innerHTML = node.locked ? icons.lock : icons.unlock;
    lockBtn.style.opacity = node.locked ? "1" : "0.45";
    lockBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      cb.onToggleLock(node.id);
    });

    row.append(eyeBtn, thumb, meta, lockBtn);

    // Row click -> select layer (double-click on thumbnail focuses camera!)
    row.addEventListener("click", (e) => {
      cb.onSelectLayer(node.id, e.shiftKey || e.ctrlKey || e.metaKey, false);
    });
    thumb.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      cb.onSelectLayer(node.id, false, true);
    });

    // Drag-and-drop layer Z-reordering
    row.addEventListener("dragstart", (e) => {
      draggingId = node.id;
      e.dataTransfer?.setData("text/plain", node.id);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      row.style.opacity = "0.45";
    });
    row.addEventListener("dragend", () => {
      row.style.opacity = "";
      els.listEl
        .querySelectorAll(".drop-before, .drop-after")
        .forEach((el) => el.classList.remove("drop-before", "drop-after"));
      draggingId = null;
    });
    row.addEventListener("dragover", (e) => {
      e.preventDefault();
      if (!draggingId || draggingId === node.id) return;
      const rect = row.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      row.classList.toggle("drop-before", before);
      row.classList.toggle("drop-after", !before);
    });
    row.addEventListener("dragleave", () => {
      row.classList.remove("drop-before", "drop-after");
    });
    row.addEventListener("drop", (e) => {
      e.preventDefault();
      const srcId = draggingId || e.dataTransfer?.getData("text/plain");
      const before = row.classList.contains("drop-before");
      row.classList.remove("drop-before", "drop-after");
      if (srcId && srcId !== node.id) {
        cb.onReorderLayer(srcId, node.id, before ? "before" : "after");
      }
    });

    els.listEl.appendChild(row);
  }
}

export function populateBlendModeOptions(select: HTMLSelectElement): void {
  select.innerHTML = "";
  for (const m of BLEND_MODES) {
    const opt = document.createElement("option");
    opt.value = m.id;
    opt.textContent = m.label;
    select.appendChild(opt);
  }
}

function displayName(n: NodeItem): string {
  if (n.title) return n.title;
  if (n.data.kind === "frame") return n.data.label || "Scene Frame";
  if (n.data.kind === "text") return "마크다운 메모";
  if (n.data.kind === "textbox") return n.data.content.split(/\r?\n/)[0].slice(0, 30) || "텍스트";
  return kindLabel(n);
}

function kindLabel(n: NodeItem): string {
  switch (n.data.kind) {
    case "image":
      return "이미지";
    case "gif":
      return "GIF";
    case "video":
      return "동영상";
    case "text":
      return "메모";
    case "textbox":
      return "텍스트";
    case "shape":
      return "도형";
    case "frame":
      return "프레임";
    case "drawing":
      return "드로잉 노트";
  }
}
