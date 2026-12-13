/**
 * Lossless whole-board export.
 *
 * Renders every visible item of the board (not just the viewport) into one
 * PNG. Media is decoded again from the original asset files so images keep
 * their native pixels; text / memo / shape / frame cards are rasterized from
 * their live DOM at the export scale; annotations are re-drawn as vectors.
 */
import { resolveMediaUrl } from "./bridge";
import { buildStrokePath, strokeBounds } from "./geometry";
import { getTheme, isLightTheme, type ThemeColors } from "./theme";
import type { BoardDocument, NodeItem } from "./types";

const SVG_NS = "http://www.w3.org/2000/svg";
const XHTML_NS = "http://www.w3.org/1999/xhtml";

/** Chromium canvas limits (per side / total area). */
export const MAX_CANVAS_SIDE = 16384;
export const MAX_CANVAS_AREA = 16384 * 16384;

export type ExportBackground = "theme" | "white" | "transparent";

export interface ExportOptions {
  scale: number;
  background: ExportBackground;
  padding: number;
  themeColors?: ThemeColors;
}

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ExportResult {
  blob: Blob;
  width: number;
  height: number;
  scale: number;
  warnings: string[];
}

export function visibleNodes(doc: BoardDocument): NodeItem[] {
  return doc.nodes.filter((n) => n.visible !== false);
}

/** World-space box that contains every visible node and annotation. */
export function contentBounds(doc: BoardDocument): Bounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of visibleNodes(doc)) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.w);
    maxY = Math.max(maxY, n.y + n.h);
  }
  for (const s of doc.strokes) {
    const b = strokeBounds(s);
    if (b.w === 0 && b.h === 0) continue;
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * Scale at which every image / video / drawing on the board is drawn at (at
 * least) its native resolution — i.e. no media pixels are thrown away.
 */
export function nativeScale(doc: BoardDocument): number {
  let best = 1;
  for (const n of visibleNodes(doc)) {
    const d = n.data;
    let nw = 0;
    let nh = 0;
    if (d.kind === "image" || d.kind === "gif" || d.kind === "video") {
      nw = d.naturalW;
      nh = d.naturalH;
    } else if (d.kind === "drawing") {
      nw = d.canvasW;
      nh = d.canvasH;
    } else {
      continue;
    }
    if (nw <= 0 || nh <= 0 || n.w <= 0 || n.h <= 0) continue;
    // object-fit: contain → the image occupies min(w/nw, h/nh) of its pixels
    const fit = Math.min(n.w / nw, n.h / nh);
    if (fit > 0) best = Math.max(best, 1 / fit);
  }
  return Math.round(best * 100) / 100;
}

/** Largest scale that still fits the browser canvas limits. */
export function maxScaleFor(b: Bounds, padding: number): number {
  const w = b.w + padding * 2;
  const h = b.h + padding * 2;
  const bySide = MAX_CANVAS_SIDE / Math.max(w, h);
  const byArea = Math.sqrt(MAX_CANVAS_AREA / Math.max(1, w * h));
  return Math.max(0.05, Math.floor(Math.min(bySide, byArea) * 100) / 100);
}

export function outputSize(b: Bounds, opts: ExportOptions): { width: number; height: number } {
  return {
    width: Math.max(1, Math.ceil((b.w + opts.padding * 2) * opts.scale)),
    height: Math.max(1, Math.ceil((b.h + opts.padding * 2) * opts.scale)),
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function loadImage(src: string, cors: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (cors) img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`이미지를 불러오지 못했습니다: ${src.slice(0, 80)}`));
    img.src = src;
  });
}

function needsCors(url: string): boolean {
  return !url.startsWith("blob:") && !url.startsWith("data:");
}

function loadVideoFrame(src: string, time: number): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    if (needsCors(src)) v.crossOrigin = "anonymous";
    v.muted = true;
    v.preload = "auto";
    v.playsInline = true;
    const fail = () => reject(new Error("동영상 프레임을 불러오지 못했습니다"));
    v.onerror = fail;
    v.onloadeddata = () => {
      const t = Math.min(Math.max(0, time), Math.max(0, (v.duration || 0) - 0.001));
      if (Math.abs(v.currentTime - t) < 0.0005) {
        resolve(v);
        return;
      }
      v.onseeked = () => resolve(v);
      v.currentTime = t;
    };
    v.src = src;
  });
}

const BLEND_TO_COMPOSITE: Record<string, GlobalCompositeOperation> = {
  normal: "source-over",
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
  darken: "darken",
  lighten: "lighten",
  "soft-light": "soft-light",
};

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

let cachedCss: string | null = null;

/** All app CSS as text, so cloned DOM looks identical inside the SVG snapshot. */
function collectCss(): string {
  if (cachedCss !== null) return cachedCss;
  const parts: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) parts.push(rule.cssText);
    } catch {
      /* cross-origin sheet: skip */
    }
  }
  parts.push("*, *::before, *::after { animation: none !important; transition: none !important; }");
  cachedCss = parts.join("\n");
  return cachedCss;
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/** Inline style for the snapshot root: chosen export theme variables + theme class. */
function themeRootAttrs(override?: ThemeColors): string {
  if (!override) {
    const root = document.documentElement;
    const cls = root.classList.contains("theme-light") ? ` class="theme-light"` : "";
    return `${cls} style="${escapeAttr(root.style.cssText)}"`;
  }
  const light = isLightTheme(override);
  const cls = light ? ` class="theme-light"` : ` class="theme-dark"`;
  const onAccent = isLightTheme({ ...override, bg: override.accent }) ? "#14161D" : "#FFFFFF";
  const css = `--c-bg:${override.bg};--c-surface:${override.surface};--c-accent:${override.accent};--c-ink:${override.ink};--on-accent:${onAccent};`;
  return `${cls} style="${escapeAttr(css)}"`;
}

function svgToImage(svg: string): Promise<HTMLImageElement> {
  return loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, false);
}

/** Clean copy of a node's DOM without selection chrome / editing toolbars. */
function cloneNodeForSnapshot(el: HTMLElement): HTMLElement {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".port, .resize-handle, .tb-toolbar, .md-toolbar, .memo-edit-btn, .gif-toggle-btn, .video-controls").forEach((x) => x.remove());
  clone.classList.remove("selected", "is-editing", "is-entering", "is-hidden");
  clone.style.transform = "none";
  clone.style.position = "relative";
  clone.style.left = "0";
  clone.style.top = "0";
  clone.style.opacity = "1";
  clone.style.mixBlendMode = "normal";
  clone.style.boxShadow = "none";
  // Live form state (checkbox ticks) → attributes so they survive serialization
  const srcInputs = el.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
  clone.querySelectorAll<HTMLInputElement>("input[type=checkbox]").forEach((inp, i) => {
    if (srcInputs[i]?.checked) inp.setAttribute("checked", "checked");
    else inp.removeAttribute("checked");
  });
  clone.querySelectorAll<HTMLElement>("[contenteditable]").forEach((x) => x.removeAttribute("contenteditable"));
  return clone;
}

/** Rasterizes a DOM-rendered node (memo, text, shape, frame) at `scale`. */
async function rasterizeDomNode(
  el: HTMLElement,
  node: NodeItem,
  scale: number,
  themeOverride?: ThemeColors,
): Promise<HTMLImageElement> {
  const w = Math.max(1, node.w);
  const h = Math.max(1, node.h);
  // Text boxes / frame tabs can draw slightly outside their box
  const bleed = node.data.kind === "frame" ? 40 : 8;
  const clone = cloneNodeForSnapshot(el);
  clone.style.margin = `${bleed}px`;
  const html = new XMLSerializer().serializeToString(clone);
  const fw = w + bleed * 2;
  const fh = h + bleed * 2;
  const svg =
    `<svg xmlns="${SVG_NS}" width="${Math.ceil(fw * scale)}" height="${Math.ceil(fh * scale)}" viewBox="0 0 ${fw} ${fh}"${themeRootAttrs(themeOverride)}>` +
    `<style>${collectCss().replace(/<\/style/gi, "<\\/style")}</style>` +
    `<foreignObject x="0" y="0" width="${fw}" height="${fh}">` +
    `<div xmlns="${XHTML_NS}" style="width:${fw}px;height:${fh}px;font-family:var(--font-ui);font-size:13px;line-height:1.45;color:var(--c-ink);-webkit-font-smoothing:antialiased;">${html}</div>` +
    `</foreignObject></svg>`;
  return svgToImage(svg);
}

async function rasterizeEdges(
  edgesSvg: SVGSVGElement,
  b: Bounds,
  scale: number,
  themeOverride?: ThemeColors,
): Promise<HTMLImageElement | null> {
  const clone = edgesSvg.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll(".edge-hit, .edge-cut-btn").forEach((x) => x.remove());
  clone.querySelectorAll(".selected, .draw-in").forEach((x) => x.classList.remove("selected", "draw-in"));
  if (!clone.querySelector("path")) return null;
  const inner = new XMLSerializer().serializeToString(clone);
  const svg =
    `<svg xmlns="${SVG_NS}" width="${Math.ceil(b.w * scale)}" height="${Math.ceil(b.h * scale)}" viewBox="${b.x} ${b.y} ${b.w} ${b.h}"${themeRootAttrs(themeOverride)}>` +
    `<style>${collectCss().replace(/<\/style/gi, "<\\/style")}</style>` +
    `<g class="export-edges">${inner}</g></svg>`;
  return svgToImage(svg);
}

function drawContain(
  ctx: CanvasRenderingContext2D,
  src: CanvasImageSource,
  natW: number,
  natH: number,
  node: NodeItem,
  flipX: boolean,
  flipY: boolean,
): void {
  const fit = Math.min(node.w / natW, node.h / natH);
  const dw = natW * fit;
  const dh = natH * fit;
  const dx = node.x + (node.w - dw) / 2;
  const dy = node.y + (node.h - dh) / 2;
  ctx.save();
  ctx.translate(dx + dw / 2, dy + dh / 2);
  ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  ctx.drawImage(src, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export async function renderBoardPng(
  doc: BoardDocument,
  nodeDomMap: Map<string, HTMLElement>,
  edgesSvg: SVGSVGElement,
  opts: ExportOptions,
  onProgress?: (done: number, total: number) => void,
): Promise<ExportResult> {
  const content = contentBounds(doc);
  if (!content) throw new Error("내보낼 내용이 없습니다.");
  const warnings: string[] = [];

  let scale = opts.scale;
  const maxScale = maxScaleFor(content, opts.padding);
  if (scale > maxScale) {
    warnings.push(`캔버스 최대 크기 제한으로 배율을 ${scale}× → ${maxScale}× 로 낮췄습니다.`);
    scale = maxScale;
  }

  const b: Bounds = {
    x: content.x - opts.padding,
    y: content.y - opts.padding,
    w: content.w + opts.padding * 2,
    h: content.h + opts.padding * 2,
  };
  const width = Math.max(1, Math.ceil(b.w * scale));
  const height = Math.max(1, Math.ceil(b.h * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) throw new Error("캔버스를 만들 수 없습니다 (메모리 부족).");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const theme = opts.themeColors ?? getTheme();
  if (opts.background !== "transparent") {
    ctx.fillStyle = opts.background === "white" ? "#FFFFFF" : theme.bg;
    ctx.fillRect(0, 0, width, height);
  }

  // World → output pixel transform
  ctx.setTransform(scale, 0, 0, scale, -b.x * scale, -b.y * scale);

  const nodes = visibleNodes(doc).sort((a, c) => a.z - c.z);
  const total = nodes.length + 2;
  let done = 0;
  const tick = () => onProgress?.(++done, total);

  // 1) Connection lines (they sit underneath the nodes on screen)
  try {
    const edgesImg = await rasterizeEdges(edgesSvg, b, scale, opts.themeColors);
    if (edgesImg) ctx.drawImage(edgesImg, b.x, b.y, b.w, b.h);
  } catch (err) {
    warnings.push(`연결선 렌더링 실패: ${String(err)}`);
  }
  tick();

  // 2) Nodes in z-order
  for (const node of nodes) {
    const d = node.data;
    ctx.save();
    ctx.globalAlpha = node.layerOpacity ?? 1;
    ctx.globalCompositeOperation = BLEND_TO_COMPOSITE[node.blendMode || "normal"] ?? "source-over";
    try {
      if (d.kind === "image" || d.kind === "gif" || d.kind === "drawing" || d.kind === "video") {
        // Card background + rounded clip, like on screen
        roundRectPath(ctx, node.x, node.y, node.w, node.h, 6);
        ctx.save();
        ctx.clip();
        if (d.kind !== "drawing") {
          ctx.fillStyle = theme.bg;
          ctx.fillRect(node.x, node.y, node.w, node.h);
        }
        ctx.globalAlpha *= d.opacity ?? 1;
        if (d.grayscale) ctx.filter = "grayscale(1)";
        const url = resolveMediaUrl(d.assetId);
        if (d.kind === "video") {
          const live = nodeDomMap.get(node.id)?.querySelector<HTMLVideoElement>("video");
          const frame = await loadVideoFrame(url, live?.currentTime ?? 0);
          drawContain(ctx, frame, frame.videoWidth || d.naturalW, frame.videoHeight || d.naturalH, node, d.flipX, false);
          frame.removeAttribute("src");
          frame.load();
        } else {
          const img = await loadImage(url, needsCors(url));
          const natW = img.naturalWidth || (d.kind === "drawing" ? d.canvasW : d.naturalW);
          const natH = img.naturalHeight || (d.kind === "drawing" ? d.canvasH : d.naturalH);
          drawContain(ctx, img, natW, natH, node, d.flipX, d.flipY);
        }
        ctx.restore();
      } else {
        const el = nodeDomMap.get(node.id);
        if (el) {
          const img = await rasterizeDomNode(el, node, scale, opts.themeColors);
          const bleed = d.kind === "frame" ? 40 : 8;
          ctx.drawImage(img, node.x - bleed, node.y - bleed, node.w + bleed * 2, node.h + bleed * 2);
        }
      }
    } catch (err) {
      warnings.push(`'${node.title || d.kind}' 렌더링 실패: ${String(err)}`);
    }
    ctx.restore();
    tick();
  }

  // 3) Hand-drawn annotations as true vectors
  for (const s of doc.strokes) {
    const path = buildStrokePath(s);
    if (!path) continue;
    ctx.save();
    ctx.globalAlpha = s.opacity;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke(new Path2D(path));
    ctx.restore();
  }
  tick();

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const blob = await new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((bl) => (bl ? resolve(bl) : reject(new Error("PNG 인코딩 실패 (이미지가 너무 큽니다)"))), "image/png");
    } catch (err) {
      reject(err);
    }
  });
  // Free the bitmap early
  canvas.width = 0;
  canvas.height = 0;
  return { blob, width, height, scale, warnings };
}
