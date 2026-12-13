import { resolveMediaUrl } from "./bridge";
import { icons } from "./icons";
import { openTextPrompt } from "./promptModal";
import { getTheme } from "./theme";
import {
  applyHighlightColor,
  applyRichCommand,
  applyTextColor,
  extractMarkdownTitle,
  handleRichEditorInput,
  handleRichEditorKeydown,
  htmlToMarkdown,
  MEMO_HIGHLIGHT_COLORS,
  MEMO_TEXT_COLORS,
  queryActiveMdStates,
  renderMarkdownHtml,
  toggleChecklistItem,
  type MdCommand,
} from "./markdown";
import type { ResizeHandle } from "./snap";
import type { NodeItem, PortSide } from "./types";

export interface NodeViewCallbacks {
  onMutateNode: (nodeId: string, commitHistory: boolean) => void;
  onStartTextEdit: (nodeId: string) => void;
  onEndTextEdit: () => void;
  onStartPortConnect: (nodeId: string, port: PortSide, e: PointerEvent) => void;
  onStartResize: (nodeId: string, handle: ResizeHandle, e: PointerEvent) => void;
  onOpenDrawingStudio: (nodeId: string) => void;
  onRemoveNode: (nodeId: string) => void;
  onInteractVideo?: (nodeId: string) => void;
}

export const FONT_SIZE_STEPS = [8, 10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 36, 42, 48, 56, 64, 72, 96, 128, 160];

export function stepFontSize(current: number, dir: 1 | -1, max = 160): number {
  if (dir > 0) {
    const next = FONT_SIZE_STEPS.find((v) => v > current);
    return Math.min(max, next ?? current);
  }
  const prev = [...FONT_SIZE_STEPS].reverse().find((v) => v < current);
  return Math.max(8, prev ?? current);
}

/** Places the caret at the screen point (falls back to the end of `root`). */
function placeCaretAtPoint(root: HTMLElement, clientX?: number, clientY?: number): void {
  const sel = window.getSelection();
  if (!sel) return;
  let range: Range | null = null;
  if (clientX !== undefined && clientY !== undefined) {
    const doc = document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    const r = doc.caretRangeFromPoint?.(clientX, clientY) ?? null;
    if (r && root.contains(r.startContainer)) range = r;
  }
  if (!range) {
    range = document.createRange();
    range.selectNodeContents(root);
    range.collapse(false);
  }
  sel.removeAllRanges();
  sel.addRange(range);
}

const PORTS: PortSide[] = ["top", "right", "bottom", "left"];
const HANDLES: ResizeHandle[] = ["nw", "ne", "sw", "se", "n", "e", "s", "w"];

/**
 * Creates a DOM element for a `NodeItem`. Reused across moves/resizes so `<video>`
 * playback and decoded `<img>` bitmaps stay alive at 60fps.
 */
export function createNodeElement(
  node: NodeItem,
  cb: NodeViewCallbacks,
  animateEntrance: boolean,
): HTMLElement {
  const el = document.createElement("div");
  el.className = `node kind-${node.data.kind}`;
  el.dataset.nodeId = node.id;

  const body = document.createElement("div");
  body.className = "node-body";
  el.appendChild(body);

  buildNodeContent(el, body, node, cb);

  // Offset magnetic hover connection ports (sit neatly outside borders so they never block resizing)
  for (const port of PORTS) {
    const p = document.createElement("div");
    p.className = `port ${port}`;
    p.dataset.port = port;
    p.dataset.nodeId = node.id;
    p.title = "드래그하여 노드 연결";
    p.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      cb.onStartPortConnect(node.id, port, e);
    });
    el.appendChild(p);
  }

  // 8-direction resize handles (4 corners + 4 cardinal width/height edges)
  for (const h of HANDLES) {
    const rh = document.createElement("div");
    rh.className = `resize-handle ${h}`;
    rh.dataset.handle = h;
    rh.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      cb.onStartResize(node.id, h, e);
    });
    el.appendChild(rh);
  }

  syncNodeElement(el, node, false);

  if (animateEntrance) {
    el.classList.add("is-entering");
    el.addEventListener(
      "animationend",
      () => el.classList.remove("is-entering"),
      { once: true },
    );
  }
  return el;
}

/**
 * Updates position, size, z-index, layer visibility, blend mode, opacity,
 * selection state, and data-specific visuals without recreating media elements.
 */
export function syncNodeElement(
  el: HTMLElement,
  node: NodeItem,
  selected: boolean,
): void {
  const xPx = `${node.x.toFixed(1)}px`;
  const yPx = `${node.y.toFixed(1)}px`;
  el.style.setProperty("--nx", xPx);
  el.style.setProperty("--ny", yPx);
  el.style.transform = `translate3d(${xPx}, ${yPx}, 0)`;
  el.style.width = `${Math.max(24, node.w).toFixed(1)}px`;
  el.style.height = `${Math.max(24, node.h).toFixed(1)}px`;
  el.style.zIndex = String(node.z + 100);
  el.style.opacity = String(node.layerOpacity ?? 1);
  el.style.mixBlendMode =
    node.blendMode && node.blendMode !== "normal" ? node.blendMode : "normal";

  el.classList.toggle("selected", selected);
  el.classList.toggle("locked", node.locked);
  el.classList.toggle("is-hidden", node.visible === false);

  const body = el.querySelector<HTMLElement>(".node-body");
  if (!body) return;

  switch (node.data.kind) {
    case "image": {
      const img = body.querySelector<HTMLImageElement>("img.node-media-el");
      if (img) {
        img.style.opacity = String(node.data.opacity);
        img.style.transform = `scale(${node.data.flipX ? -1 : 1}, ${node.data.flipY ? -1 : 1})`;
        img.style.filter = node.data.grayscale ? "grayscale(1)" : "none";
      }
      const cap = body.querySelector<HTMLElement>(".node-caption");
      if (cap) {
        cap.style.display = node.data.showCaption ? "block" : "none";
        cap.textContent = node.title || node.data.originalName;
      }
      break;
    }
    case "gif": {
      const img = body.querySelector<HTMLImageElement>("img.node-media-el");
      const freeze = body.querySelector<HTMLCanvasElement>("canvas.gif-freeze");
      const transform = `scale(${node.data.flipX ? -1 : 1}, ${node.data.flipY ? -1 : 1})`;
      const filter = node.data.grayscale ? "grayscale(1)" : "none";
      if (img) {
        img.style.opacity = String(node.data.opacity);
        img.style.transform = transform;
        img.style.filter = filter;
        img.style.display = node.data.paused ? "none" : "block";
      }
      if (freeze) {
        freeze.style.opacity = String(node.data.opacity);
        freeze.style.transform = transform;
        freeze.style.filter = filter;
        freeze.style.display = node.data.paused ? "block" : "none";
      }
      const btn = body.querySelector<HTMLButtonElement>(".gif-toggle-btn");
      if (btn) btn.textContent = node.data.paused ? "GIF 재생" : "일시정지";
      const cap = body.querySelector<HTMLElement>(".node-caption");
      if (cap) {
        cap.style.display = node.data.showCaption ? "block" : "none";
        cap.textContent = node.title || node.data.originalName;
      }
      break;
    }
    case "video": {
      const video = body.querySelector<HTMLVideoElement>("video.node-media-el");
      if (video) {
        video.style.opacity = String(node.data.opacity);
        video.style.transform = `scale(${node.data.flipX ? -1 : 1}, 1)`;
        video.style.filter = node.data.grayscale ? "grayscale(1)" : "none";
        video.loop = node.data.loopEnabled;
        video.muted = node.data.muted;
        if (Math.abs(video.playbackRate - node.data.playbackRate) > 0.01) {
          video.playbackRate = node.data.playbackRate;
        }
      }
      const loopBtn = body.querySelector<HTMLButtonElement>("[data-vact='loop']");
      if (loopBtn) loopBtn.classList.toggle("active", node.data.loopEnabled);
      const muteBtn = body.querySelector<HTMLButtonElement>("[data-vact='mute']");
      if (muteBtn) muteBtn.innerHTML = node.data.muted ? icons.volumeMute : icons.volume;
      const speedBtn = body.querySelector<HTMLButtonElement>("[data-vact='speed']");
      if (speedBtn) speedBtn.textContent = `${node.data.playbackRate}×`;
      break;
    }
    case "text": {
      el.classList.toggle("is-transparent", node.data.transparentBg);
      body.style.background = node.data.transparentBg ? "transparent" : node.data.fill || "";
      const view = body.querySelector<HTMLElement>(".md-view");
      if (view) {
        view.style.fontSize = `${node.data.fontSize}px`;
        view.style.lineHeight = String(node.data.lineHeight || 1.6);
        view.style.textAlign = node.data.align;
        view.style.color = node.data.color || "";
        if (!el.classList.contains("is-editing")) {
          view.innerHTML = renderMarkdownHtml(node.data.content, false);
        }
      }
      const titleSpan = body.querySelector<HTMLElement>(".memo-header-title");
      if (titleSpan) titleSpan.textContent = node.title || "마크다운 메모";
      break;
    }
    case "textbox": {
      const view = body.querySelector<HTMLElement>(".textbox-view");
      if (view) {
        view.style.fontSize = `${node.data.fontSize}px`;
        view.style.lineHeight = String(node.data.lineHeight || 1.3);
        view.style.textAlign = node.data.align;
        view.style.color = node.data.color || "var(--c-ink)";
        view.style.fontWeight = node.data.bold ? "700" : "400";
        if (!el.classList.contains("is-editing")) {
          view.textContent = node.data.content;
        }
      }
      const sizeReadout = body.querySelector<HTMLElement>(".tb-size-readout");
      if (sizeReadout) sizeReadout.textContent = String(node.data.fontSize);
      body.querySelector(".tb-bold-btn")?.classList.toggle("active", node.data.bold);
      break;
    }
    case "shape": {
      renderShapeSvg(body, node);
      break;
    }
    case "drawing": {
      const img = body.querySelector<HTMLImageElement>("img.node-media-el");
      if (img) {
        const nextSrc = resolveMediaUrl(node.data.assetId);
        if (img.dataset.assetId !== node.data.assetId) {
          img.src = nextSrc;
          img.dataset.assetId = node.data.assetId;
        }
        img.style.opacity = String(node.data.opacity);
        img.style.transform = `scale(${node.data.flipX ? -1 : 1}, ${node.data.flipY ? -1 : 1})`;
        img.style.filter = node.data.grayscale ? "grayscale(1)" : "none";
      }
      const cap = body.querySelector<HTMLElement>(".node-caption");
      if (cap) {
        cap.style.display = node.data.showCaption ? "block" : "none";
        cap.textContent = node.title || "드로잉 노트";
      }
      break;
    }
    case "frame": {
      body.style.borderColor = node.data.accent;
      const header = body.querySelector<HTMLElement>(".frame-header");
      if (header) header.style.borderColor = node.data.accent;
      const labelEl = body.querySelector<HTMLElement>(".frame-label-text");
      if (labelEl) labelEl.textContent = node.data.label || "Scene Frame";
      const dot = body.querySelector<HTMLElement>(".frame-dot");
      if (dot) dot.style.background = node.data.accent;
      const noteEl = body.querySelector<HTMLElement>(".frame-note");
      if (noteEl) noteEl.textContent = node.data.note;
      break;
    }
  }
}

function buildNodeContent(
  el: HTMLElement,
  body: HTMLElement,
  node: NodeItem,
  cb: NodeViewCallbacks,
): void {
  const data = node.data;

  if (data.kind === "image") {
    const img = document.createElement("img");
    img.className = "node-media-el";
    img.src = resolveMediaUrl(data.assetId);
    img.alt = data.originalName;
    img.decoding = "sync";
    img.draggable = false;
    body.appendChild(img);

    const badge = document.createElement("div");
    badge.className = "node-badge";
    badge.textContent = `${data.naturalW}×${data.naturalH}`;
    body.appendChild(badge);

    const cap = document.createElement("div");
    cap.className = "node-caption";
    body.appendChild(cap);
    return;
  }

  if (data.kind === "drawing") {
    const img = document.createElement("img");
    img.className = "node-media-el";
    img.src = resolveMediaUrl(data.assetId);
    img.dataset.assetId = data.assetId;
    img.alt = node.title || "Drawing Note";
    img.decoding = "sync";
    img.draggable = false;
    body.appendChild(img);

    const badge = document.createElement("div");
    badge.className = "node-badge";
    badge.textContent = "스케치 노트 (더블클릭 편집)";
    body.appendChild(badge);

    const cap = document.createElement("div");
    cap.className = "node-caption";
    body.appendChild(cap);

    body.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      if (!node.locked) cb.onOpenDrawingStudio(node.id);
    });
    return;
  }

  if (data.kind === "gif") {
    const img = document.createElement("img");
    img.className = "node-media-el";
    img.src = resolveMediaUrl(data.assetId);
    img.alt = data.originalName;
    img.decoding = "async";
    img.draggable = false;
    body.appendChild(img);

    const freeze = document.createElement("canvas");
    freeze.className = "node-media-el gif-freeze";
    freeze.style.display = "none";
    body.appendChild(freeze);

    const badge = document.createElement("div");
    badge.className = "node-badge always";
    badge.textContent = "GIF";
    body.appendChild(badge);

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "gif-toggle-btn";
    toggle.textContent = "일시정지";
    toggle.addEventListener("pointerdown", (e) => e.stopPropagation());
    toggle.addEventListener("click", (e) => {
      e.stopPropagation();
      if (node.data.kind !== "gif") return;
      if (!node.data.paused && img.naturalWidth > 0) {
        freeze.width = img.naturalWidth;
        freeze.height = img.naturalHeight;
        const ctx = freeze.getContext("2d");
        ctx?.drawImage(img, 0, 0);
      }
      node.data.paused = !node.data.paused;
      syncNodeElement(el, node, el.classList.contains("selected"));
      cb.onMutateNode(node.id, false);
    });
    body.appendChild(toggle);

    const cap = document.createElement("div");
    cap.className = "node-caption";
    body.appendChild(cap);
    return;
  }

  if (data.kind === "video") {
    const video = document.createElement("video");
    video.className = "node-media-el";
    video.src = resolveMediaUrl(data.assetId);
    video.preload = "metadata";
    video.playsInline = true;
    video.loop = data.loopEnabled;
    video.muted = data.muted;
    video.playbackRate = data.playbackRate;
    body.appendChild(video);

    const badge = document.createElement("div");
    badge.className = "node-badge";
    badge.textContent = `VID ${Math.round(data.fps)}fps`;
    body.appendChild(badge);

    const controls = document.createElement("div");
    controls.className = "video-controls";
    controls.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      cb.onInteractVideo?.(node.id);
    });

    const scrubRow = document.createElement("div");
    scrubRow.className = "video-scrub-row";

    const scrub = document.createElement("input");
    scrub.type = "range";
    scrub.className = "video-scrub";
    scrub.min = "0";
    scrub.max = "1000";
    scrub.value = "0";

    const readout = document.createElement("span");
    readout.className = "video-frame-readout";
    readout.textContent = "F 000 / 000";

    scrubRow.append(scrub, readout);

    const btnRow = document.createElement("div");
    btnRow.className = "video-btn-row";

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.title = "재생 / 일시정지";
    playBtn.innerHTML = icons.play;

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.title = "이전 프레임 (←)";
    prevBtn.innerHTML = icons.stepBack;

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.title = "다음 프레임 (→)";
    nextBtn.innerHTML = icons.stepForward;

    const spacer = document.createElement("span");
    spacer.className = "spacer";

    const speedBtn = document.createElement("button");
    speedBtn.type = "button";
    speedBtn.dataset.vact = "speed";
    speedBtn.title = "재생 속도";
    speedBtn.textContent = `${data.playbackRate}×`;

    const loopBtn = document.createElement("button");
    loopBtn.type = "button";
    loopBtn.dataset.vact = "loop";
    loopBtn.title = "반복 재생";
    loopBtn.innerHTML = icons.loop;

    const muteBtn = document.createElement("button");
    muteBtn.type = "button";
    muteBtn.dataset.vact = "mute";
    muteBtn.title = "음소거";
    muteBtn.innerHTML = data.muted ? icons.volumeMute : icons.volume;

    btnRow.append(playBtn, prevBtn, nextBtn, spacer, speedBtn, loopBtn, muteBtn);
    controls.append(scrubRow, btnRow);
    body.appendChild(controls);

    const updateReadout = () => {
      if (node.data.kind !== "video") return;
      const dur =
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : node.data.durationSec;
      const fps = Math.max(1, node.data.fps || 24);
      const curF = Math.round(video.currentTime * fps);
      const totF = Math.round(dur * fps);
      readout.textContent = `F ${String(curF).padStart(3, "0")} / ${String(totF).padStart(3, "0")}`;
      if (dur > 0) scrub.value = String(Math.round((video.currentTime / dur) * 1000));
    };

    let stepFlashTimer = 0;
    const stepByFrames = (delta: number) => {
      if (node.data.kind !== "video") return;
      const fps = Math.max(1, node.data.fps || 24);
      const dur =
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : node.data.durationSec;
      const totalFrames = dur > 0 ? Math.floor(dur * fps) : 0;
      const curFrame = Math.round(video.currentTime * fps);
      const nextFrame = Math.max(
        0,
        totalFrames > 0 ? Math.min(totalFrames, curFrame + delta) : curFrame + delta,
      );
      video.pause();
      video.currentTime =
        nextFrame === 0
          ? 0
          : Math.min(dur || (nextFrame + 0.001) / fps, (nextFrame + 0.001) / fps);
      updateReadout();
      el.classList.add("is-frame-stepping");
      window.clearTimeout(stepFlashTimer);
      stepFlashTimer = window.setTimeout(() => el.classList.remove("is-frame-stepping"), 1100);
    };

    body.addEventListener("norns-step-frame", (ev) => {
      const delta = (ev as CustomEvent<{ delta: number }>).detail?.delta ?? 1;
      stepByFrames(delta);
    });
    body.addEventListener("norns-toggle-video-play", () => {
      if (video.paused) void video.play();
      else video.pause();
    });

    video.addEventListener("loadedmetadata", () => {
      if (node.data.kind === "video" && Number.isFinite(video.duration)) {
        node.data.durationSec = video.duration;
      }
      updateReadout();
    });
    video.addEventListener("timeupdate", updateReadout);
    video.addEventListener("seeked", updateReadout);
    video.addEventListener("play", () => (playBtn.innerHTML = icons.pause));
    video.addEventListener("pause", () => (playBtn.innerHTML = icons.play));

    playBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      cb.onInteractVideo?.(node.id);
      if (video.paused) void video.play();
      else video.pause();
    });
    prevBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      cb.onInteractVideo?.(node.id);
      stepByFrames(-1);
    });
    nextBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      cb.onInteractVideo?.(node.id);
      stepByFrames(1);
    });
    scrub.addEventListener("input", () => {
      const dur = Number.isFinite(video.duration) ? video.duration : 0;
      if (dur > 0) {
        video.pause();
        video.currentTime = (Number(scrub.value) / 1000) * dur;
        updateReadout();
      }
    });
    const SPEEDS = [0.25, 0.5, 1, 1.5, 2];
    speedBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (node.data.kind !== "video") return;
      const idx = SPEEDS.indexOf(node.data.playbackRate);
      node.data.playbackRate = SPEEDS[(idx + 1) % SPEEDS.length];
      video.playbackRate = node.data.playbackRate;
      speedBtn.textContent = `${node.data.playbackRate}×`;
      cb.onMutateNode(node.id, false);
    });
    loopBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (node.data.kind !== "video") return;
      node.data.loopEnabled = !node.data.loopEnabled;
      video.loop = node.data.loopEnabled;
      loopBtn.classList.toggle("active", node.data.loopEnabled);
      cb.onMutateNode(node.id, false);
    });
    muteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (node.data.kind !== "video") return;
      node.data.muted = !node.data.muted;
      video.muted = node.data.muted;
      muteBtn.innerHTML = node.data.muted ? icons.volumeMute : icons.volume;
      cb.onMutateNode(node.id, false);
    });
    return;
  }

  if (data.kind === "text") {
    buildMarkdownMemoNode(el, body, node, cb);
    return;
  }

  if (data.kind === "textbox") {
    buildTextBoxNode(el, body, node, cb);
    return;
  }

  if (data.kind === "shape") {
    renderShapeSvg(body, node);
    body.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      if (node.locked || node.data.kind !== "shape") return;
      const curLabel = node.data.label;
      void openTextPrompt({
        title: "도형 라벨 입력",
        initialValue: curLabel,
        placeholder: "도형 안에 표시할 텍스트",
      }).then((next) => {
        if (next !== null && node.data.kind === "shape") {
          node.data.label = next;
          node.title = next || node.data.shapeKind;
          syncNodeElement(el, node, el.classList.contains("selected"));
          cb.onMutateNode(node.id, true);
        }
      });
    });
    return;
  }

  if (data.kind === "frame") {
    const header = document.createElement("div");
    header.className = "frame-header";
    const dot = document.createElement("span");
    dot.className = "frame-dot";
    const labelText = document.createElement("span");
    labelText.className = "frame-label-text";
    header.append(dot, labelText);

    header.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      if (node.locked || node.data.kind !== "frame") return;
      const curLabel = node.data.label;
      void openTextPrompt({
        title: "씬 프레임 이름",
        initialValue: curLabel,
        placeholder: "예: Scene 01",
      }).then((next) => {
        if (next !== null && next.trim() && node.data.kind === "frame") {
          node.data.label = next.trim();
          node.title = node.data.label;
          syncNodeElement(el, node, el.classList.contains("selected"));
          cb.onMutateNode(node.id, true);
        }
      });
    });

    const note = document.createElement("div");
    note.className = "frame-note";
    body.append(header, note);
  }
}

/**
 * Live WYSIWYG Markdown Memo Card:
 * Bold, Italic, Headings, Lists, Checklists, Quotes, and Code apply visually
 * on the spot with zero raw `**text**` syntax clutter.
 */
function buildMarkdownMemoNode(
  el: HTMLElement,
  body: HTMLElement,
  node: NodeItem,
  cb: NodeViewCallbacks,
): void {
  const headerStrip = document.createElement("div");
  headerStrip.className = "memo-header-strip";

  const titleSpan = document.createElement("span");
  titleSpan.className = "memo-header-title";
  titleSpan.textContent = node.title || "마크다운 메모";

  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.className = "memo-edit-btn";
  editBtn.innerHTML = `${icons.edit}<span>편집</span>`;
  editBtn.addEventListener("pointerdown", (e) => e.stopPropagation());

  headerStrip.append(titleSpan, editBtn);

  // WYSIWYG Formatting Toolbar
  const toolbar = document.createElement("div");
  toolbar.className = "md-toolbar";
  toolbar.addEventListener("pointerdown", (e) => {
    // Keep text selection alive when clicking toolbar buttons!
    e.preventDefault();
    e.stopPropagation();
  });

  const mdButtons: Array<{ cmd?: MdCommand; sep?: boolean; icon?: string; title?: string }> = [
    { cmd: "h1", icon: icons.h1, title: "제목 1" },
    { cmd: "h2", icon: icons.h2, title: "제목 2" },
    { cmd: "h3", icon: icons.h3, title: "제목 3" },
    { sep: true },
    { cmd: "bold", icon: icons.bold, title: "굵게 (Ctrl+B)" },
    { cmd: "italic", icon: icons.italic, title: "기울임 (Ctrl+I)" },
    { cmd: "strike", icon: icons.strike, title: "취소선" },
    { cmd: "code", icon: icons.code, title: "인라인 코드" },
    { sep: true },
    { cmd: "ul", icon: icons.bulletList, title: "글머리 목록" },
    { cmd: "ol", icon: icons.orderedList, title: "번호 목록" },
    { cmd: "check", icon: icons.checkList, title: "체크리스트" },
    { cmd: "quote", icon: icons.quote, title: "인용구" },
    { cmd: "hr", icon: icons.minus, title: "구분선" },
  ];

  const cmdBtnMap = new Map<MdCommand, HTMLButtonElement>();
  const view = document.createElement("div");
  view.className = "md-view";
  view.spellcheck = false;

  const syncToolbarStates = () => {
    if (!el.classList.contains("is-editing")) return;
    const active = queryActiveMdStates(view);
    for (const [cmd, btn] of cmdBtnMap) {
      btn.classList.toggle("active", active.has(cmd));
    }
  };

  for (const spec of mdButtons) {
    if (spec.sep) {
      const sep = document.createElement("span");
      sep.className = "md-sep";
      toolbar.appendChild(sep);
      continue;
    }
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = spec.icon ?? "";
    b.title = spec.title ?? "";
    if (spec.cmd) {
      const cmd = spec.cmd;
      cmdBtnMap.set(cmd, b);
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!el.classList.contains("is-editing")) return;
        closeColorPopovers();
        applyRichCommand(view, cmd);
        syncToolbarStates();
      });
    }
    toolbar.appendChild(b);
  }

  // Text Color & Highlighter popovers inside toolbar
  const colorSep = document.createElement("span");
  colorSep.className = "md-sep";
  toolbar.appendChild(colorSep);

  const textColorWrap = document.createElement("div");
  textColorWrap.className = "md-color-wrap";
  const textColorBtn = document.createElement("button");
  textColorBtn.type = "button";
  textColorBtn.innerHTML = icons.textColor;
  textColorBtn.title = "글자 색상";
  const textColorPop = document.createElement("div");
  textColorPop.className = "md-color-popover";
  for (const c of MEMO_TEXT_COLORS) {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = `md-color-dot${!c.value ? " clear-dot" : ""}`;
    if (c.value) dot.style.background = c.value;
    dot.title = c.label;
    dot.addEventListener("click", (e) => {
      e.stopPropagation();
      applyTextColor(view, c.value);
      textColorPop.classList.remove("open");
    });
    textColorPop.appendChild(dot);
  }
  textColorBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    hlPop.classList.remove("open");
    textColorPop.classList.toggle("open");
  });
  textColorWrap.append(textColorBtn, textColorPop);

  const hlWrap = document.createElement("div");
  hlWrap.className = "md-color-wrap";
  const hlBtn = document.createElement("button");
  hlBtn.type = "button";
  hlBtn.innerHTML = icons.highlighter;
  hlBtn.title = "형광펜";
  const hlPop = document.createElement("div");
  hlPop.className = "md-color-popover";
  for (const h of MEMO_HIGHLIGHT_COLORS) {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = `md-color-dot${!h.value ? " clear-dot" : ""}`;
    if (h.value) dot.style.background = h.value;
    dot.title = h.label;
    dot.addEventListener("click", (e) => {
      e.stopPropagation();
      applyHighlightColor(view, h.value);
      hlPop.classList.remove("open");
    });
    hlPop.appendChild(dot);
  }
  hlBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    textColorPop.classList.remove("open");
    hlPop.classList.toggle("open");
  });
  hlWrap.append(hlBtn, hlPop);

  const closeColorPopovers = () => {
    textColorPop.classList.remove("open");
    hlPop.classList.remove("open");
  };

  toolbar.append(textColorWrap, hlWrap);

  // Font size stepper (whole memo)
  const sizeSep = document.createElement("span");
  sizeSep.className = "md-sep";
  const sizeDown = document.createElement("button");
  sizeDown.type = "button";
  sizeDown.innerHTML = icons.fontSmaller;
  sizeDown.title = "글자 작게";
  const sizeReadout = document.createElement("span");
  sizeReadout.className = "md-size-readout tabular";
  sizeReadout.title = "글자 크기 (px)";
  const sizeUp = document.createElement("button");
  sizeUp.type = "button";
  sizeUp.innerHTML = icons.fontLarger;
  sizeUp.title = "글자 크게";
  const bumpSize = (dir: 1 | -1) => {
    if (node.data.kind !== "text") return;
    node.data.fontSize = stepFontSize(node.data.fontSize, dir, 72);
    view.style.fontSize = `${node.data.fontSize}px`;
    sizeReadout.textContent = String(node.data.fontSize);
    cb.onMutateNode(node.id, false);
  };
  sizeDown.addEventListener("click", (e) => {
    e.stopPropagation();
    bumpSize(-1);
  });
  sizeUp.addEventListener("click", (e) => {
    e.stopPropagation();
    bumpSize(1);
  });
  toolbar.append(sizeSep, sizeDown, sizeReadout, sizeUp);

  const doneBtn = document.createElement("button");
  doneBtn.type = "button";
  doneBtn.className = "md-done-btn";
  doneBtn.innerHTML = `${icons.check}<span>완료</span>`;
  toolbar.appendChild(doneBtn);

  // Checklist interaction (works both in view mode and live WYSIWYG edit mode!)
  view.addEventListener("pointerdown", (e) => {
    const target = e.target as HTMLElement;
    if (el.classList.contains("is-editing")) {
      e.stopPropagation();
      return;
    }
    if (target.tagName === "INPUT" && (target as HTMLInputElement).type === "checkbox") {
      e.stopPropagation();
    }
  });
  view.addEventListener("wheel", (e) => {
    if (el.classList.contains("is-editing")) e.stopPropagation();
  });
  view.addEventListener("change", (e) => {
    const target = e.target as HTMLInputElement;
    if (target.type !== "checkbox") return;
    if (el.classList.contains("is-editing")) {
      target.closest("li")?.classList.toggle("checked", target.checked);
      return;
    }
    if (target.dataset.checkIdx === undefined || node.data.kind !== "text") return;
    const idx = Number(target.dataset.checkIdx);
    node.data.content = toggleChecklistItem(node.data.content, idx);
    syncNodeElement(el, node, el.classList.contains("selected"));
    cb.onMutateNode(node.id, true);
  });

  view.addEventListener("input", () => {
    if (!el.classList.contains("is-editing")) return;
    handleRichEditorInput(view);
    syncToolbarStates();
  });
  view.addEventListener("keyup", syncToolbarStates);
  view.addEventListener("mouseup", syncToolbarStates);

  view.addEventListener("keydown", (ev) => {
    if (!el.classList.contains("is-editing")) return;
    ev.stopPropagation();
    if (ev.key === "Escape" || (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey))) {
      finishEdit();
      return;
    }
    if (handleRichEditorKeydown(view, ev)) {
      syncToolbarStates();
    }
  });

  const finishEdit = () => {
    if (!el.classList.contains("is-editing")) return;
    if (node.data.kind === "text") {
      const md = htmlToMarkdown(view);
      node.data.content = md;
      node.title = extractMarkdownTitle(md);
    }
    view.contentEditable = "false";
    view.classList.remove("is-live-edit");
    el.classList.remove("is-editing");
    window.getSelection()?.removeAllRanges();
    syncNodeElement(el, node, el.classList.contains("selected"));
    cb.onEndTextEdit();
    cb.onMutateNode(node.id, true);
  };

  const enterEdit = (clientX?: number, clientY?: number) => {
    if (node.locked || node.data.kind !== "text") return;
    if (el.classList.contains("is-editing")) return;

    el.classList.add("is-editing");
    cb.onStartTextEdit(node.id);
    sizeReadout.textContent = String(node.data.fontSize);
    view.innerHTML = renderMarkdownHtml(node.data.content, true);
    view.contentEditable = "true";
    view.classList.add("is-live-edit");
    view.focus({ preventScroll: true });

    // Collapsed caret at the clicked point (or the end) — never a full selection.
    placeCaretAtPoint(view, clientX, clientY);
    syncToolbarStates();
  };

  doneBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    finishEdit();
  });

  editBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (el.classList.contains("is-editing")) finishEdit();
    else enterEdit();
  });

  view.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    window.getSelection()?.removeAllRanges();
    enterEdit(e.clientX, e.clientY);
  });

  body.addEventListener("norns-edit-memo", () => enterEdit());
  body.addEventListener("norns-finish-memo", () => finishEdit());

  body.append(headerStrip, toolbar, view);
}

/**
 * Free-floating text box: plain text placed directly on the canvas
 * (no card, no header). Separate from the Markdown memo card.
 */
function buildTextBoxNode(
  el: HTMLElement,
  body: HTMLElement,
  node: NodeItem,
  cb: NodeViewCallbacks,
): void {
  const view = document.createElement("div");
  view.className = "textbox-view";
  view.spellcheck = false;
  view.dataset.placeholder = "텍스트 입력";

  // Floating mini toolbar shown while editing
  const bar = document.createElement("div");
  bar.className = "tb-toolbar";
  bar.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest("input")) {
      e.stopPropagation();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  });

  const mkBtn = (html: string, title: string, onClick: () => void, cls = "") => {
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = html;
    b.title = title;
    if (cls) b.className = cls;
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      onClick();
    });
    return b;
  };

  const readout = document.createElement("span");
  readout.className = "tb-size-readout tabular";
  const bump = (dir: 1 | -1) => {
    if (node.data.kind !== "textbox") return;
    node.data.fontSize = stepFontSize(node.data.fontSize, dir);
    syncNodeElement(el, node, el.classList.contains("selected"));
    fitToContent();
    cb.onMutateNode(node.id, false);
  };
  const boldBtn = mkBtn(icons.bold, "굵게", () => {
    if (node.data.kind !== "textbox") return;
    node.data.bold = !node.data.bold;
    syncNodeElement(el, node, el.classList.contains("selected"));
    fitToContent();
    cb.onMutateNode(node.id, false);
  }, "tb-bold-btn");

  const colorWrap = document.createElement("label");
  colorWrap.className = "tb-color";
  colorWrap.title = "글자 색상";
  const colorInput = document.createElement("input");
  colorInput.type = "color";
  const colorDot = document.createElement("span");
  colorDot.className = "tb-color-dot";
  colorInput.addEventListener("input", () => {
    if (node.data.kind !== "textbox") return;
    node.data.color = colorInput.value;
    colorDot.style.background = colorInput.value;
    view.style.color = colorInput.value;
    cb.onMutateNode(node.id, false);
  });
  colorWrap.append(colorInput, colorDot);

  const doneBtn = mkBtn(icons.check, "완료 (Esc)", () => finishEdit(), "tb-done-btn");

  bar.append(
    mkBtn(icons.fontSmaller, "글자 작게", () => bump(-1)),
    readout,
    mkBtn(icons.fontLarger, "글자 크게", () => bump(1)),
    boldBtn,
    colorWrap,
    doneBtn,
  );

  const fitToContent = () => {
    // Grow the box so the text never gets clipped.
    const needH = Math.ceil(view.scrollHeight) + 4;
    const needW = Math.ceil(view.scrollWidth) + 4;
    let changed = false;
    if (needH > node.h + 0.5) {
      node.h = needH;
      changed = true;
    }
    if (needW > node.w + 0.5) {
      node.w = needW;
      changed = true;
    }
    if (changed) {
      el.style.width = `${node.w}px`;
      el.style.height = `${node.h}px`;
    }
  };

  view.addEventListener("pointerdown", (e) => {
    if (el.classList.contains("is-editing")) e.stopPropagation();
  });
  view.addEventListener("wheel", (e) => {
    if (el.classList.contains("is-editing")) e.stopPropagation();
  });
  view.addEventListener("input", () => {
    if (!el.classList.contains("is-editing")) return;
    fitToContent();
  });
  view.addEventListener("paste", (e) => {
    if (!el.classList.contains("is-editing")) return;
    // Plain text only
    e.preventDefault();
    e.stopPropagation();
    const text = e.clipboardData?.getData("text/plain") ?? "";
    document.execCommand("insertText", false, text);
  });
  view.addEventListener("keydown", (ev) => {
    if (!el.classList.contains("is-editing")) return;
    ev.stopPropagation();
    if (ev.key === "Escape" || (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey))) {
      ev.preventDefault();
      finishEdit();
    }
  });

  const finishEdit = () => {
    if (!el.classList.contains("is-editing")) return;
    const text = (view.innerText ?? "").replace(/\u200B/g, "").replace(/\n$/, "");
    view.contentEditable = "false";
    el.classList.remove("is-editing");
    window.getSelection()?.removeAllRanges();
    if (node.data.kind !== "textbox") {
      cb.onEndTextEdit();
      return;
    }
    if (!text.trim()) {
      cb.onRemoveNode(node.id);
      cb.onEndTextEdit();
      return;
    }
    cb.onEndTextEdit();
    node.data.content = text;
    node.title = text.split("\n")[0].slice(0, 40);
    syncNodeElement(el, node, el.classList.contains("selected"));
    fitToContent();
    cb.onMutateNode(node.id, false);
  };

  const enterEdit = (clientX?: number, clientY?: number) => {
    if (node.locked || node.data.kind !== "textbox") return;
    if (el.classList.contains("is-editing")) return;
    el.classList.add("is-editing");
    cb.onStartTextEdit(node.id);
    readout.textContent = String(node.data.fontSize);
    colorInput.value = /^#[0-9a-f]{6}$/i.test(node.data.color) ? node.data.color : getTheme().ink;
    colorDot.style.background = node.data.color || "var(--c-ink)";
    try {
      view.contentEditable = "plaintext-only";
    } catch {
      view.contentEditable = "true";
    }
    if (view.contentEditable !== "plaintext-only") view.contentEditable = "true";
    view.focus({ preventScroll: true });
    placeCaretAtPoint(view, clientX, clientY);
  };

  view.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    window.getSelection()?.removeAllRanges();
    enterEdit(e.clientX, e.clientY);
  });

  body.addEventListener("norns-edit-memo", () => enterEdit());
  body.addEventListener("norns-finish-memo", () => finishEdit());

  body.append(bar, view);
}

function safeSvgColor(c: string): string {
  const s = (c || "").trim();
  if (s === "transparent" || s === "none") return s;
  if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
  if (/^rgba?\([0-9.,\s%]+\)$/.test(s)) return s;
  return "#5B8DEF";
}

function renderShapeSvg(body: HTMLElement, node: NodeItem): void {
  if (node.data.kind !== "shape") return;
  const { shapeKind, strokeWidth, opacity, label } = node.data;
  const fill = safeSvgColor(node.data.fill);
  const stroke = safeSvgColor(node.data.stroke);
  const w = Math.max(24, node.w);
  const h = Math.max(24, node.h);
  const pad = strokeWidth;

  let geom = "";
  switch (shapeKind) {
    case "rect":
      geom = `<rect x="${pad}" y="${pad}" width="${Math.max(2, w - pad * 2)}" height="${Math.max(2, h - pad * 2)}" rx="2" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"/>`;
      break;
    case "rounded":
      geom = `<rect x="${pad}" y="${pad}" width="${Math.max(2, w - pad * 2)}" height="${Math.max(2, h - pad * 2)}" rx="16" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"/>`;
      break;
    case "ellipse":
      geom = `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${Math.max(2, w / 2 - pad)}" ry="${Math.max(2, h / 2 - pad)}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"/>`;
      break;
    case "diamond":
      geom = `<polygon points="${w / 2},${pad} ${w - pad},${h / 2} ${w / 2},${h - pad} ${pad},${h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="round"/>`;
      break;
    case "arrow": {
      const yMid = h / 2;
      const head = Math.min(w * 0.35, h * 0.45, 28);
      geom = `<path d="M ${pad + 4} ${yMid} L ${w - pad - 4} ${yMid} M ${w - pad - 4 - head} ${yMid - head * 0.65} L ${w - pad - 4} ${yMid} L ${w - pad - 4 - head} ${yMid + head * 0.65}" fill="none" stroke="${stroke}" stroke-width="${Math.max(2, strokeWidth)}" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
    }
  }

  body.innerHTML = `<svg class="shape-svg" viewBox="0 0 ${w} ${h}" style="opacity:${opacity}">${geom}</svg>${
    label ? `<div class="shape-label">${escapeHtml(label)}</div>` : ""
  }`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
