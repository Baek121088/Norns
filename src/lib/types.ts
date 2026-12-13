export const PALETTE = {
  bg: "#16171B",
  surface: "#22242A",
  accent: "#5B8DEF",
  ink: "#EAECEF",
  muted: "#9BA1AE",
} as const;

export const DRAW_SWATCHES = [
  "#EAECEF",
  "#9BA1AE",
  "#22242A",
  "#16171B",
  "#EF5B5B",
  "#F2994A",
  "#F2C94C",
  "#6FCF97",
  "#5B8DEF",
  "#9B6BEF",
  "#EF6BB4",
] as const;

export type ToolKind =
  | "select"
  | "lasso"
  | "draw"
  | "eraser"
  | "text"
  | "textbox"
  | "shape"
  | "frame";

export type BlendMode =
  | "normal"
  | "multiply"
  | "screen"
  | "overlay"
  | "darken"
  | "lighten"
  | "soft-light";

export const BLEND_MODES: Array<{ id: BlendMode; label: string }> = [
  { id: "normal", label: "표준 (Normal)" },
  { id: "multiply", label: "곱하기 (Multiply)" },
  { id: "screen", label: "스크린 (Screen)" },
  { id: "overlay", label: "오버레이 (Overlay)" },
  { id: "darken", label: "어둡게 (Darken)" },
  { id: "lighten", label: "밝게 (Lighten)" },
  { id: "soft-light", label: "소프트 라이트" },
];

export type DrawSubTool = "pen" | "highlighter" | "line" | "arrow";
export type ShapeKind = "rect" | "rounded" | "ellipse" | "diamond" | "arrow";
export type PortSide = "top" | "right" | "bottom" | "left";

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

export interface SnapSettings {
  gridEnabled: boolean;
  smartEnabled: boolean;
  showGrid: boolean;
  gridSize: number;
}

export interface ImageNodeData {
  kind: "image";
  assetId: string;
  originalName: string;
  mime: string;
  naturalW: number;
  naturalH: number;
  opacity: number;
  flipX: boolean;
  flipY: boolean;
  grayscale: boolean;
  showCaption: boolean;
}

export interface GifNodeData {
  kind: "gif";
  assetId: string;
  originalName: string;
  mime: string;
  naturalW: number;
  naturalH: number;
  opacity: number;
  flipX: boolean;
  flipY: boolean;
  grayscale: boolean;
  paused: boolean;
  showCaption: boolean;
}

export interface VideoNodeData {
  kind: "video";
  assetId: string;
  originalName: string;
  mime: string;
  naturalW: number;
  naturalH: number;
  durationSec: number;
  fps: number;
  playbackRate: number;
  loopEnabled: boolean;
  muted: boolean;
  opacity: number;
  flipX: boolean;
  grayscale: boolean;
}

export interface TextNodeData {
  kind: "text";
  content: string;
  fontSize: number;
  lineHeight: number;
  align: "left" | "center" | "right";
  color: string;
  fill: string;
  transparentBg: boolean;
}

export interface TextBoxNodeData {
  kind: "textbox";
  content: string;
  fontSize: number;
  lineHeight: number;
  align: "left" | "center" | "right";
  color: string;
  bold: boolean;
}

export interface ShapeNodeData {
  kind: "shape";
  shapeKind: ShapeKind;
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
  label: string;
}

export interface FrameNodeData {
  kind: "frame";
  label: string;
  note: string;
  accent: string;
}

export interface DrawingLayerMeta {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  assetId: string;
}

export interface DrawingNodeData {
  kind: "drawing";
  assetId: string;
  canvasW: number;
  canvasH: number;
  paperBg: string;
  layers: DrawingLayerMeta[];
  opacity: number;
  flipX: boolean;
  flipY: boolean;
  grayscale: boolean;
  showCaption: boolean;
}

export type NodeData =
  | ImageNodeData
  | GifNodeData
  | VideoNodeData
  | TextNodeData
  | TextBoxNodeData
  | ShapeNodeData
  | FrameNodeData
  | DrawingNodeData;

export interface NodeItem {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  locked: boolean;
  visible: boolean;
  blendMode: BlendMode;
  layerOpacity: number;
  title: string;
  data: NodeData;
}

export interface EdgeItem {
  id: string;
  fromNode: string;
  fromPort: PortSide;
  toNode: string;
  toPort: PortSide;
  label: string;
  dashed: boolean;
  arrow: boolean;
}

export interface StrokePoint {
  x: number;
  y: number;
  p: number;
}

export interface StrokeItem {
  id: string;
  tool: DrawSubTool;
  color: string;
  width: number;
  opacity: number;
  points: StrokePoint[];
}

export interface BoardDocument {
  title: string;
  camera: CameraState;
  snap: SnapSettings;
  nodes: NodeItem[];
  edges: EdgeItem[];
  strokes: StrokeItem[];
  nextZ: number;
}

export interface ImportedMedia {
  assetId: string;
  kind: "image" | "gif" | "video";
  originalName: string;
  mime: string;
  naturalW: number;
  naturalH: number;
  durationSec: number;
  fps: number;
  byteSize: number;
}

export interface SaveSummary {
  path: string;
  assetCount: number;
  byteSize: number;
}

export interface LoadedBoard {
  path: string;
  document: BoardDocument;
  assetCount: number;
}

export interface VaultStats {
  assetCount: number;
  totalBytes: number;
  currentFile: string | null;
  mediaBaseUrl: string;
}

export interface SnapGuide {
  axis: "x" | "y";
  pos: number;
  start: number;
  end: number;
}

export function createEmptyDocument(): BoardDocument {
  return {
    title: "Untitled Board",
    camera: { x: 0, y: 0, zoom: 1 },
    snap: {
      gridEnabled: false,
      smartEnabled: true,
      showGrid: true,
      gridSize: 32,
    },
    nodes: [],
    edges: [],
    strokes: [],
    nextZ: 1,
  };
}

/** Normalizes older `.norns` documents so layer defaults are always populated. */
export function normalizeDocument(doc: BoardDocument): BoardDocument {
  for (const n of doc.nodes) {
    if (n.visible === undefined) n.visible = true;
    if (!n.blendMode) n.blendMode = "normal";
    if (n.layerOpacity === undefined) n.layerOpacity = 1;
    if (n.data.kind === "text" && !n.data.lineHeight) {
      n.data.lineHeight = 1.6;
    }
  }
  return doc;
}

export function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
}
