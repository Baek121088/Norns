import { importMediaBlob, resolveMediaUrl } from "./bridge";
import { icons } from "./icons";
import { isLightTheme } from "./theme";
import { makeId, type DrawingLayerMeta, type DrawingNodeData } from "./types";

type BrushKind = "pencil" | "gpen" | "marker" | "airbrush" | "eraser" | "eyedropper";

interface LiveLayer {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

interface HistoryEntry {
  layerId: string;
  before: ImageData;
  after: ImageData;
}

export interface DrawingStudioResult {
  title: string;
  assetId: string;
  canvasW: number;
  canvasH: number;
  paperBg: string;
  layers: DrawingLayerMeta[];
}

const STUDIO_SWATCHES = [
  "#EAECEF", "#FFFFFF", "#9BA1AE", "#525866", "#16171B", "#2C2E36", "#F4EFE6",
  "#5B8DEF", "#3A6BD6", "#E85D5D", "#F2A65A", "#E9D16B", "#5AC88C", "#A882F5",
];

const PAPER_PRESETS = [
  { label: "다크", value: "#1E2028" },
  { label: "스케치북", value: "#F4EFE6" },
  { label: "화이트", value: "#FFFFFF" },
  { label: "투명", value: "transparent" },
];

/**
 * Opens a Procreate / Clip Studio Paint inspired studio drawing modal.
 * Supports pressure-sensitive + velocity-tapered brushes (Pencil, G-Pen, Marker,
 * Airbrush, Eraser, Eyedropper), stroke stabilizer, multi-layer canvas, flip-view,
 * zoom/pan, and saves a crisp flattened PNG + lossless layer PNGs into the Rust vault.
 */
export function openDrawingStudio(options: {
  initialTitle: string;
  existing?: DrawingNodeData;
  onSave: (result: DrawingStudioResult) => void;
}): void {
  const canvasW = options.existing?.canvasW || 1280;
  const canvasH = options.existing?.canvasH || 720;
  let paperBg = options.existing?.paperBg || (isLightTheme() ? "#FFFFFF" : "#1E2028");

  let brush: BrushKind = "gpen";
  let color = paperBg === "#1E2028" ? "#EAECEF" : "#14161D";
  let brushSize = 6;
  let brushOpacity = 1;
  let stabilizer = 4; // 0..10
  let viewZoom = 0.72;
  let viewPanX = 0;
  let viewPanY = 0;
  let viewFlipX = false;
  let spaceDown = false;

  const layers: LiveLayer[] = [];
  let activeLayerId = "";
  const undoStack: HistoryEntry[] = [];
  const redoStack: HistoryEntry[] = [];

  const backdrop = document.createElement("div");
  backdrop.className = "draw-studio-backdrop";
  backdrop.innerHTML = `
    <div class="draw-studio">
      <div class="ds-header">
        <div class="ds-header-left">
          ${icons.sketchNote}
          <input type="text" class="ds-title-input" id="dsTitle" value="${escapeAttr(options.initialTitle || "드로잉 노트")}" aria-label="드로잉 노트 제목" />
        </div>
        <div class="ds-header-center">
          <button type="button" class="btn-outline" id="dsUndo" title="실행 취소 (Ctrl+Z)">${icons.undo}</button>
          <button type="button" class="btn-outline" id="dsRedo" title="다시 실행 (Ctrl+Shift+Z)">${icons.redo}</button>
          <span class="divider"></span>
          <button type="button" class="btn-outline" id="dsFlip" title="좌우 반전 확인 (H)">${icons.flipH}<span>반전</span></button>
          <button type="button" class="btn-outline" id="dsResetView" title="화면 맞추기 (R)">${icons.resetView}<span class="tabular" id="dsZoomPct">72%</span></button>
        </div>
        <div class="ds-header-right">
          <button type="button" class="btn-outline" id="dsCancel">취소</button>
          <button type="button" class="btn-primary" id="dsSave">${icons.check}<span>보드에 반영</span></button>
        </div>
      </div>

      <div class="ds-body">
        <aside class="ds-left-rail" id="dsBrushRail">
          <button type="button" class="ds-brush-btn" data-brush="pencil" title="연필 (1)">${icons.edit}<span>연필</span></button>
          <button type="button" class="ds-brush-btn active" data-brush="gpen" title="G펜 잉크 (2)">${icons.penTool}<span>G펜</span></button>
          <button type="button" class="ds-brush-btn" data-brush="marker" title="마커 (3)">${icons.highlighter}<span>마커</span></button>
          <button type="button" class="ds-brush-btn" data-brush="airbrush" title="에어브러시 (4)">${icons.airbrush}<span>에어</span></button>
          <span style="height:1px;width:36px;background:var(--line-mid);margin:2px 0;"></span>
          <button type="button" class="ds-brush-btn" data-brush="eraser" title="지우개 (E)">${icons.eraser}<span>지우개</span></button>
          <button type="button" class="ds-brush-btn" data-brush="eyedropper" title="스포이드 (I / Alt+클릭)">${icons.eyedropper}<span>스포이드</span></button>
        </aside>

        <div class="ds-canvas-stage" id="dsStage">
          <div class="ds-board-wrap" id="dsBoardWrap">
            <canvas id="dsDisplayCanvas" width="${canvasW}" height="${canvasH}"></canvas>
          </div>
        </div>

        <aside class="ds-right-panel">
          <div class="ds-section">
            <div class="ds-section-head"><span>브러시 설정</span></div>
            <div class="prop-group">
              <div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--c-ink-muted);">
                <span>크기 ([ / ])</span><span class="tabular" id="dsSizeVal">${brushSize}px</span>
              </div>
              <input type="range" id="dsSizeRange" min="1" max="96" step="1" value="${brushSize}" />
            </div>
            <div class="prop-group">
              <div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--c-ink-muted);">
                <span>불투명도</span><span class="tabular" id="dsOpVal">100%</span>
              </div>
              <input type="range" id="dsOpRange" min="5" max="100" step="5" value="100" />
            </div>
            <div class="prop-group">
              <div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--c-ink-muted);">
                <span>손떨림 보정</span><span class="tabular" id="dsStabVal">${stabilizer}</span>
              </div>
              <input type="range" id="dsStabRange" min="0" max="10" step="1" value="${stabilizer}" />
            </div>
          </div>

          <div class="ds-section">
            <div class="ds-section-head"><span>색상 팔레트</span><span class="tabular" id="dsHexLabel">${color}</span></div>
            <div class="ds-color-picker-row">
              <input type="color" class="ds-color-native" id="dsColorInput" value="${color}" />
              <div class="ds-swatch-grid" id="dsSwatches" style="flex:1;"></div>
            </div>
          </div>

          <div class="ds-section">
            <div class="ds-section-head"><span>용지 배경</span></div>
            <div class="prop-row" id="dsPaperRow"></div>
          </div>

          <div class="ds-section" style="flex:1;">
            <div class="ds-section-head">
              <span>스케치 레이어</span>
              <div class="prop-row">
                <button type="button" class="layer-icon-btn" id="dsClearLayer" title="현재 레이어 비우기">${icons.eraser}</button>
                <button type="button" class="layer-icon-btn" id="dsAddLayer" title="새 레이어 추가">${icons.plus}</button>
              </div>
            </div>
            <div class="ds-layer-list" id="dsLayerList"></div>
          </div>
        </aside>
      </div>
    </div>
    <div class="ds-cursor-ring" id="dsCursorRing"></div>
  `;

  document.body.appendChild(backdrop);

  const titleInput = backdrop.querySelector<HTMLInputElement>("#dsTitle")!;
  const stage = backdrop.querySelector<HTMLElement>("#dsStage")!;
  const boardWrap = backdrop.querySelector<HTMLElement>("#dsBoardWrap")!;
  const displayCanvas = backdrop.querySelector<HTMLCanvasElement>("#dsDisplayCanvas")!;
  const displayCtx = displayCanvas.getContext("2d")!;
  const cursorRing = backdrop.querySelector<HTMLElement>("#dsCursorRing")!;

  const undoBtn = backdrop.querySelector<HTMLButtonElement>("#dsUndo")!;
  const redoBtn = backdrop.querySelector<HTMLButtonElement>("#dsRedo")!;
  const flipBtn = backdrop.querySelector<HTMLButtonElement>("#dsFlip")!;
  const zoomPctEl = backdrop.querySelector<HTMLElement>("#dsZoomPct")!;
  const sizeRange = backdrop.querySelector<HTMLInputElement>("#dsSizeRange")!;
  const sizeVal = backdrop.querySelector<HTMLElement>("#dsSizeVal")!;
  const opRange = backdrop.querySelector<HTMLInputElement>("#dsOpRange")!;
  const opVal = backdrop.querySelector<HTMLElement>("#dsOpVal")!;
  const stabRange = backdrop.querySelector<HTMLInputElement>("#dsStabRange")!;
  const stabVal = backdrop.querySelector<HTMLElement>("#dsStabVal")!;
  const colorInput = backdrop.querySelector<HTMLInputElement>("#dsColorInput")!;
  const hexLabel = backdrop.querySelector<HTMLElement>("#dsHexLabel")!;
  const swatchesEl = backdrop.querySelector<HTMLElement>("#dsSwatches")!;
  const paperRow = backdrop.querySelector<HTMLElement>("#dsPaperRow")!;
  const layerListEl = backdrop.querySelector<HTMLElement>("#dsLayerList")!;
  const saveBtn = backdrop.querySelector<HTMLButtonElement>("#dsSave")!;

  // Fit canvas neatly to stage on open
  const fitStage = () => {
    const r = stage.getBoundingClientRect();
    viewZoom = Math.min(
      1,
      Math.max(0.25, Math.min((r.width - 56) / canvasW, (r.height - 56) / canvasH)),
    );
    viewPanX = 0;
    viewPanY = 0;
    applyViewTransform();
  };

  const applyViewTransform = () => {
    boardWrap.style.transform = `translate(${viewPanX.toFixed(1)}px, ${viewPanY.toFixed(1)}px) scale(${
      viewFlipX ? -viewZoom : viewZoom
    }, ${viewZoom})`;
    zoomPctEl.textContent = `${Math.round(viewZoom * 100)}%`;
    flipBtn.classList.toggle("active", viewFlipX);
  };

  // Composite all visible layers + paper onto displayCanvas
  const composite = () => {
    displayCtx.clearRect(0, 0, canvasW, canvasH);
    if (paperBg !== "transparent") {
      displayCtx.fillStyle = paperBg;
      displayCtx.fillRect(0, 0, canvasW, canvasH);
    }
    // Bottom-to-top rendering (layers[0] is top in UI, last is bottom)
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      if (!l.visible) continue;
      displayCtx.save();
      displayCtx.globalAlpha = l.opacity;
      displayCtx.drawImage(l.canvas, 0, 0);
      displayCtx.restore();
    }
  };

  const createLiveLayer = (name: string, id = makeId("dl"), visible = true, opacity = 1): LiveLayer => {
    const c = document.createElement("canvas");
    c.width = canvasW;
    c.height = canvasH;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    return { id, name, visible, opacity, canvas: c, ctx };
  };

  const getActiveLayer = (): LiveLayer | undefined =>
    layers.find((l) => l.id === activeLayerId) ?? layers[0];

  const syncUndoButtons = () => {
    undoBtn.disabled = undoStack.length === 0;
    redoBtn.disabled = redoStack.length === 0;
  };

  const renderLayerList = () => {
    layerListEl.innerHTML = "";
    for (const l of layers) {
      const row = document.createElement("div");
      row.className = `ds-layer-item${l.id === activeLayerId ? " active" : ""}`;

      const eye = document.createElement("button");
      eye.type = "button";
      eye.className = `layer-icon-btn${l.visible ? " active" : ""}`;
      eye.innerHTML = l.visible ? icons.eye : icons.eyeOff;
      eye.addEventListener("click", (e) => {
        e.stopPropagation();
        l.visible = !l.visible;
        composite();
        renderLayerList();
      });

      const nameEl = document.createElement("span");
      nameEl.className = "ds-layer-name";
      nameEl.textContent = l.name;

      const opBadge = document.createElement("span");
      opBadge.className = "tabular";
      opBadge.style.fontSize = "10.5px";
      opBadge.style.color = "var(--c-ink-dim)";
      opBadge.textContent = `${Math.round(l.opacity * 100)}%`;

      const del = document.createElement("button");
      del.type = "button";
      del.className = "layer-icon-btn";
      del.innerHTML = icons.trash;
      del.disabled = layers.length <= 1;
      del.title = "레이어 삭제";
      del.addEventListener("click", (e) => {
        e.stopPropagation();
        if (layers.length <= 1) return;
        const idx = layers.findIndex((x) => x.id === l.id);
        layers.splice(idx, 1);
        if (activeLayerId === l.id) activeLayerId = layers[0].id;
        composite();
        renderLayerList();
      });

      row.append(eye, nameEl, opBadge, del);
      row.addEventListener("click", () => {
        activeLayerId = l.id;
        renderLayerList();
      });
      layerListEl.appendChild(row);
    }
  };

  // Initialize layers (restore existing layer PNGs if editing an existing Drawing Note!)
  const initLayers = async () => {
    if (options.existing && options.existing.layers.length > 0) {
      for (const meta of options.existing.layers) {
        const ll = createLiveLayer(meta.name, meta.id, meta.visible, meta.opacity);
        layers.push(ll);
        if (meta.assetId) {
          await drawUrlOntoCtx(resolveMediaUrl(meta.assetId), ll.ctx, canvasW, canvasH);
        }
      }
      activeLayerId = layers[0].id;
    } else if (options.existing?.assetId) {
      const base = createLiveLayer("선화");
      layers.push(base);
      await drawUrlOntoCtx(resolveMediaUrl(options.existing.assetId), base.ctx, canvasW, canvasH);
      activeLayerId = base.id;
    } else {
      layers.push(createLiveLayer("선화 (Line)"), createLiveLayer("러프 (Rough)"));
      activeLayerId = layers[0].id;
    }
    composite();
    renderLayerList();
    syncUndoButtons();
  };

  // Build swatches
  const setColor = (next: string) => {
    color = next;
    colorInput.value = next.startsWith("#") && next.length === 7 ? next : "#EAECEF";
    hexLabel.textContent = next.toUpperCase();
    swatchesEl.querySelectorAll<HTMLButtonElement>(".ds-swatch").forEach((b) => {
      b.classList.toggle("active", b.dataset.c?.toLowerCase() === next.toLowerCase());
    });
  };

  for (const c of STUDIO_SWATCHES) {
    const sw = document.createElement("button");
    sw.type = "button";
    sw.className = "ds-swatch";
    sw.dataset.c = c;
    sw.style.background = c;
    sw.title = c;
    sw.addEventListener("click", () => {
      if (brush === "eraser" || brush === "eyedropper") setBrush("gpen");
      setColor(c);
    });
    swatchesEl.appendChild(sw);
  }
  setColor(color);

  // Build paper presets
  const renderPaperBtns = () => {
    paperRow.innerHTML = "";
    for (const p of PAPER_PRESETS) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `btn-outline${paperBg === p.value ? " active" : ""}`;
      b.style.flex = "1";
      b.textContent = p.label;
      b.addEventListener("click", () => {
        paperBg = p.value;
        renderPaperBtns();
        composite();
      });
      paperRow.appendChild(b);
    }
  };
  renderPaperBtns();

  const setBrush = (next: BrushKind) => {
    brush = next;
    backdrop.querySelectorAll<HTMLButtonElement>(".ds-brush-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.brush === next);
    });
    stage.style.cursor = next === "eyedropper" ? "crosshair" : "none";
  };
  setBrush("gpen");

  backdrop.querySelector("#dsBrushRail")!.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".ds-brush-btn");
    if (btn?.dataset.brush) setBrush(btn.dataset.brush as BrushKind);
  });

  sizeRange.addEventListener("input", () => {
    brushSize = Number(sizeRange.value);
    sizeVal.textContent = `${brushSize}px`;
  });
  opRange.addEventListener("input", () => {
    brushOpacity = Number(opRange.value) / 100;
    opVal.textContent = `${Math.round(brushOpacity * 100)}%`;
  });
  stabRange.addEventListener("input", () => {
    stabilizer = Number(stabRange.value);
    stabVal.textContent = String(stabilizer);
  });
  colorInput.addEventListener("input", () => setColor(colorInput.value));

  backdrop.querySelector("#dsAddLayer")!.addEventListener("click", () => {
    const nl = createLiveLayer(`레이어 ${layers.length + 1}`);
    layers.unshift(nl);
    activeLayerId = nl.id;
    renderLayerList();
  });

  backdrop.querySelector("#dsClearLayer")!.addEventListener("click", () => {
    const l = getActiveLayer();
    if (!l) return;
    const before = l.ctx.getImageData(0, 0, canvasW, canvasH);
    l.ctx.clearRect(0, 0, canvasW, canvasH);
    const after = l.ctx.getImageData(0, 0, canvasW, canvasH);
    pushHistory(l.id, before, after);
    composite();
  });

  const pushHistory = (layerId: string, before: ImageData, after: ImageData) => {
    undoStack.push({ layerId, before, after });
    if (undoStack.length > 35) undoStack.shift();
    redoStack.length = 0;
    syncUndoButtons();
  };

  const doUndo = () => {
    const entry = undoStack.pop();
    if (!entry) return;
    const l = layers.find((x) => x.id === entry.layerId);
    if (l) {
      l.ctx.putImageData(entry.before, 0, 0);
      redoStack.push(entry);
      composite();
    }
    syncUndoButtons();
  };

  const doRedo = () => {
    const entry = redoStack.pop();
    if (!entry) return;
    const l = layers.find((x) => x.id === entry.layerId);
    if (l) {
      l.ctx.putImageData(entry.after, 0, 0);
      undoStack.push(entry);
      composite();
    }
    syncUndoButtons();
  };

  undoBtn.addEventListener("click", doUndo);
  redoBtn.addEventListener("click", doRedo);
  flipBtn.addEventListener("click", () => {
    viewFlipX = !viewFlipX;
    applyViewTransform();
  });
  backdrop.querySelector("#dsResetView")!.addEventListener("click", fitStage);

  // =========================================================================
  // Pro Brush Painting Engine (Stabilizer + Pressure + Velocity Taper + Grain)
  // =========================================================================

  const clientToCanvas = (clientX: number, clientY: number): { x: number; y: number } => {
    const r = displayCanvas.getBoundingClientRect();
    let nx = (clientX - r.left) / r.width;
    const ny = (clientY - r.top) / r.height;
    if (viewFlipX) nx = 1 - nx;
    return { x: nx * canvasW, y: ny * canvasH };
  };

  const sampleColorAt = (x: number, y: number) => {
    const px = Math.max(0, Math.min(canvasW - 1, Math.round(x)));
    const py = Math.max(0, Math.min(canvasH - 1, Math.round(y)));
    const data = displayCtx.getImageData(px, py, 1, 1).data;
    if (data[3] > 0) {
      const hex =
        "#" +
        [data[0], data[1], data[2]]
          .map((n) => n.toString(16).padStart(2, "0"))
          .join("");
      setColor(hex);
    }
  };

  const stampDab = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    pressure: number,
    velocity: number,
  ) => {
    const p = Math.max(0.15, Math.min(1, pressure > 0 && pressure !== 0.5 ? pressure : 0.72));
    // Slight velocity thinning on G-Pen for authentic animation ink feel
    const velFactor = brush === "gpen" ? Math.max(0.55, 1.08 - velocity * 0.16) : 1;
    const radius = Math.max(0.6, (brushSize * 0.5) * (0.45 + p * 0.65) * velFactor);

    ctx.save();
    if (brush === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.globalAlpha = brushOpacity;
      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1, brushSize * 0.55), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (brush === "airbrush") {
      const r = Math.max(4, brushSize * 1.35);
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, hexToRgba(color, brushOpacity * 0.16 * p));
      grad.addColorStop(0.5, hexToRgba(color, brushOpacity * 0.07 * p));
      grad.addColorStop(1, hexToRgba(color, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (brush === "pencil") {
      // Graphite tooth: scatter tiny soft organic grains inside radius
      ctx.fillStyle = color;
      const grains = Math.max(4, Math.min(22, Math.round(radius * 2.4)));
      ctx.globalAlpha = brushOpacity * (0.18 + p * 0.28);
      for (let i = 0; i < grains; i++) {
        const ang = Math.random() * Math.PI * 2;
        const dist = Math.sqrt(Math.random()) * radius;
        const gx = x + Math.cos(ang) * dist;
        const gy = y + Math.sin(ang) * dist;
        const gr = Math.max(0.6, radius * 0.28 * Math.random());
        ctx.fillRect(gx, gy, gr, gr);
      }
      ctx.restore();
      return;
    }

    if (brush === "marker") {
      ctx.fillStyle = color;
      ctx.globalAlpha = brushOpacity * 0.14;
      ctx.translate(x, y);
      ctx.rotate(-0.45);
      ctx.fillRect(-radius * 1.15, -radius * 0.48, radius * 2.3, radius * 0.96);
      ctx.restore();
      return;
    }

    // Default: crisp G-Pen Ink
    ctx.fillStyle = color;
    ctx.globalAlpha = brushOpacity;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  stage.addEventListener("pointerenter", () => {
    if (brush !== "eyedropper") cursorRing.style.display = "block";
  });
  stage.addEventListener("pointerleave", () => {
    cursorRing.style.display = "none";
  });
  stage.addEventListener("pointermove", (e) => {
    if (brush === "eyedropper" || spaceDown) {
      cursorRing.style.display = "none";
      return;
    }
    const d = Math.max(4, brushSize * viewZoom * (brush === "airbrush" ? 2.2 : 1));
    cursorRing.style.display = "block";
    cursorRing.style.left = `${e.clientX}px`;
    cursorRing.style.top = `${e.clientY}px`;
    cursorRing.style.width = `${d}px`;
    cursorRing.style.height = `${d}px`;
  });

  stage.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      viewZoom = Math.max(0.18, Math.min(6, viewZoom * Math.exp(-e.deltaY * 0.0014)));
      applyViewTransform();
    },
    { passive: false },
  );

  stage.addEventListener("contextmenu", (e) => e.preventDefault());

  stage.addEventListener("pointerdown", (e) => {
    // Pan with Space, Middle click, or Right click
    if (e.button === 1 || e.button === 2 || spaceDown) {
      e.preventDefault();
      stage.classList.add("is-panning");
      let lx = e.clientX;
      let ly = e.clientY;
      const onMove = (ev: PointerEvent) => {
        viewPanX += ev.clientX - lx;
        viewPanY += ev.clientY - ly;
        lx = ev.clientX;
        ly = ev.clientY;
        applyViewTransform();
      };
      const onUp = () => {
        stage.classList.remove("is-panning");
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      return;
    }

    if (e.button !== 0) return;

    const pt = clientToCanvas(e.clientX, e.clientY);

    // Eyedropper (`I` tool or Alt+click)
    if (brush === "eyedropper" || e.altKey) {
      sampleColorAt(pt.x, pt.y);
      if (brush === "eyedropper") setBrush("gpen");
      return;
    }

    const layer = getActiveLayer();
    if (!layer || !layer.visible) return;

    const beforeSnap = layer.ctx.getImageData(0, 0, canvasW, canvasH);
    let smoothX = pt.x;
    let smoothY = pt.y;
    let lastX = pt.x;
    let lastY = pt.y;
    let lastTime = performance.now();
    const startPt = { ...pt };

    // Straight-line assist if Shift is held
    const straightLine = e.shiftKey;
    if (!straightLine) {
      stampDab(layer.ctx, pt.x, pt.y, e.pressure, 0);
      composite();
    }

    const spacing = brush === "airbrush" ? Math.max(2, brushSize * 0.25) : Math.max(0.8, brushSize * 0.16);
    const smoothAlpha = stabilizer === 0 ? 1 : Math.max(0.14, 1 - stabilizer * 0.082);

    const drawSegment = (x0: number, y0: number, x1: number, y1: number, pr: number, vel: number) => {
      const dist = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.max(1, Math.ceil(dist / spacing));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        stampDab(layer.ctx, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, pr, vel);
      }
    };

    const onMove = (ev: PointerEvent) => {
      const cur = clientToCanvas(ev.clientX, ev.clientY);
      const now = performance.now();
      const dt = Math.max(4, now - lastTime);
      lastTime = now;

      if (straightLine) {
        layer.ctx.putImageData(beforeSnap, 0, 0);
        drawSegment(startPt.x, startPt.y, cur.x, cur.y, ev.pressure, 0.4);
        composite();
        return;
      }

      smoothX += (cur.x - smoothX) * smoothAlpha;
      smoothY += (cur.y - smoothY) * smoothAlpha;
      const dist = Math.hypot(smoothX - lastX, smoothY - lastY);
      if (dist < 0.5) return;

      const vel = dist / dt;
      drawSegment(lastX, lastY, smoothX, smoothY, ev.pressure, vel);
      lastX = smoothX;
      lastY = smoothY;
      composite();
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const afterSnap = layer.ctx.getImageData(0, 0, canvasW, canvasH);
      pushHistory(layer.id, beforeSnap, afterSnap);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  });

  // Keyboard shortcuts scoped to Drawing Studio
  const onKeyDown = (e: KeyboardEvent) => {
    if (document.activeElement === titleInput) {
      e.stopPropagation();
      if (e.key === "Enter") titleInput.blur();
      return;
    }
    e.stopPropagation();
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) doRedo();
      else doUndo();
      return;
    }
    if (mod && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void commitAndClose();
      return;
    }
    if (e.code === "Space") {
      e.preventDefault();
      spaceDown = true;
      stage.style.cursor = "grab";
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    if (e.key === "[") {
      brushSize = Math.max(1, brushSize - (brushSize > 16 ? 4 : 1));
      sizeRange.value = String(brushSize);
      sizeVal.textContent = `${brushSize}px`;
      return;
    }
    if (e.key === "]") {
      brushSize = Math.min(96, brushSize + (brushSize >= 16 ? 4 : 1));
      sizeRange.value = String(brushSize);
      sizeVal.textContent = `${brushSize}px`;
      return;
    }
    switch (e.key.toLowerCase()) {
      case "1": setBrush("pencil"); break;
      case "2": setBrush("gpen"); break;
      case "3": setBrush("marker"); break;
      case "4": setBrush("airbrush"); break;
      case "e": setBrush("eraser"); break;
      case "i": setBrush("eyedropper"); break;
      case "h":
        viewFlipX = !viewFlipX;
        applyViewTransform();
        break;
      case "r": fitStage(); break;
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (e.code === "Space") {
      spaceDown = false;
      stage.style.cursor = brush === "eyedropper" ? "crosshair" : "none";
    }
  };

  const close = () => {
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("keyup", onKeyUp, true);
    backdrop.remove();
  };

  const commitAndClose = async () => {
    saveBtn.disabled = true;
    saveBtn.textContent = "저장 중...";
    try {
      composite();
      const flatBlob = await canvasToPngBlob(displayCanvas);
      const flatMedia = await importMediaBlob(flatBlob, `sketch_${Date.now()}.png`);

      const savedLayers: DrawingLayerMeta[] = [];
      for (const l of layers) {
        const layerBlob = await canvasToPngBlob(l.canvas);
        const layerMedia = await importMediaBlob(layerBlob, `sketch_layer_${l.id}.png`);
        savedLayers.push({
          id: l.id,
          name: l.name,
          visible: l.visible,
          opacity: l.opacity,
          assetId: layerMedia.assetId,
        });
      }

      options.onSave({
        title: titleInput.value.trim() || "드로잉 노트",
        assetId: flatMedia.assetId,
        canvasW,
        canvasH,
        paperBg,
        layers: savedLayers,
      });
      close();
    } catch {
      saveBtn.disabled = false;
      saveBtn.innerHTML = `${icons.check}<span>보드에 반영</span>`;
    }
  };

  backdrop.querySelector("#dsCancel")!.addEventListener("click", close);
  saveBtn.addEventListener("click", () => void commitAndClose());

  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);

  requestAnimationFrame(() => {
    fitStage();
    void initLayers();
  });
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("PNG export failed"));
    }, "image/png");
  });
}

function drawUrlOntoCtx(
  url: string,
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      ctx.drawImage(img, 0, 0, w, h);
      resolve();
    };
    img.onerror = () => resolve();
    img.src = url;
  });
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return `rgba(234,236,239,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
