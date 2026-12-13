import type { NodeItem, PortSide, StrokeItem, StrokePoint } from "./types";

export interface Vec2 {
  x: number;
  y: number;
}

export function portWorldPos(node: NodeItem, port: PortSide): Vec2 {
  switch (port) {
    case "top":
      return { x: node.x + node.w / 2, y: node.y };
    case "right":
      return { x: node.x + node.w, y: node.y + node.h / 2 };
    case "bottom":
      return { x: node.x + node.w / 2, y: node.y + node.h };
    case "left":
      return { x: node.x, y: node.y + node.h / 2 };
  }
}

export function portTangent(port: PortSide): Vec2 {
  switch (port) {
    case "top":
      return { x: 0, y: -1 };
    case "right":
      return { x: 1, y: 0 };
    case "bottom":
      return { x: 0, y: 1 };
    case "left":
      return { x: -1, y: 0 };
  }
}

export function buildBezierEdge(
  p1: Vec2,
  port1: PortSide,
  p2: Vec2,
  port2: PortSide,
): { d: string; mid: Vec2; angle: number } {
  const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const handle = Math.max(42, Math.min(200, dist * 0.42));
  const t1 = portTangent(port1);
  const t2 = portTangent(port2);

  const c1x = p1.x + t1.x * handle;
  const c1y = p1.y + t1.y * handle;
  const c2x = p2.x + t2.x * handle;
  const c2y = p2.y + t2.y * handle;

  // Cubic Bezier midpoint at t = 0.5
  const midX = 0.125 * p1.x + 0.375 * c1x + 0.375 * c2x + 0.125 * p2.x;
  const midY = 0.125 * p1.y + 0.375 * c1y + 0.375 * c2y + 0.125 * p2.y;

  // Tangent at t = 1 for clean arrowhead orientation
  const angle = Math.atan2(p2.y - c2y, p2.x - c2x);

  return {
    d: `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`,
    mid: { x: midX, y: midY },
    angle,
  };
}

/** Smooth SVG path using midpoint quadratic smoothing for natural drawing strokes. */
export function buildStrokePath(stroke: StrokeItem): string {
  const pts = stroke.points;
  if (pts.length === 0) return "";
  if (pts.length === 1) {
    const p = pts[0];
    return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)} l 0.1 0.1`;
  }
  if (stroke.tool === "line" || stroke.tool === "arrow") {
    const a = pts[0];
    const b = pts[pts.length - 1];
    let d = `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    if (stroke.tool === "arrow") {
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const headLen = Math.max(10, stroke.width * 3.4);
      const x1 = b.x - headLen * Math.cos(ang - 0.45);
      const y1 = b.y - headLen * Math.sin(ang - 0.45);
      const x2 = b.x - headLen * Math.cos(ang + 0.45);
      const y2 = b.y - headLen * Math.sin(ang + 0.45);
      d += ` M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    }
    return d;
  }

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const xc = (pts[i].x + pts[i + 1].x) / 2;
    const yc = (pts[i].y + pts[i + 1].y) / 2;
    d += ` Q ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)}, ${xc.toFixed(1)} ${yc.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

/** Point-to-segment distance check used by the vector eraser tool. */
export function hitTestStroke(
  stroke: StrokeItem,
  wx: number,
  wy: number,
  radius: number,
): boolean {
  const pts = stroke.points;
  const tol = radius + stroke.width * 0.6;
  const tolSq = tol * tol;

  if (pts.length === 0) return false;
  if (pts.length === 1) {
    const dx = pts[0].x - wx;
    const dy = pts[0].y - wy;
    return dx * dx + dy * dy <= tolSq;
  }

  for (let i = 0; i < pts.length - 1; i++) {
    if (distToSegmentSq(wx, wy, pts[i], pts[i + 1]) <= tolSq) {
      return true;
    }
  }
  return false;
}

function distToSegmentSq(
  px: number,
  py: number,
  a: StrokePoint,
  b: StrokePoint,
): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const wx = px - a.x;
  const wy = py - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 0.0001) {
    return wx * wx + wy * wy;
  }
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  const cx = a.x + t * vx;
  const cy = a.y + t * vy;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

/** Returns IDs of non-frame nodes whose center falls inside a Frame node. */
export function findFrameChildren(
  frame: NodeItem,
  allNodes: NodeItem[],
): string[] {
  const ids: string[] = [];
  for (const n of allNodes) {
    if (n.id === frame.id || n.data.kind === "frame" || n.locked) continue;
    const cx = n.x + n.w / 2;
    const cy = n.y + n.h / 2;
    if (
      cx >= frame.x &&
      cx <= frame.x + frame.w &&
      cy >= frame.y &&
      cy <= frame.y + frame.h
    ) {
      ids.push(n.id);
    }
  }
  return ids;
}

export function rectsIntersect(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

/** Ray-casting point-in-polygon test for freehand Lasso selection. */
export function pointInPolygon(x: number, y: number, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > y !== yj > y &&
      x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Returns true if a node's center or any of its 4 corners/midpoints fall inside the lasso polygon. */
export function nodeHitByLasso(node: NodeItem, poly: Vec2[]): boolean {
  if (poly.length < 3) return false;
  const cx = node.x + node.w / 2;
  const cy = node.y + node.h / 2;
  const probes: Vec2[] = [
    { x: cx, y: cy },
    { x: node.x, y: node.y },
    { x: node.x + node.w, y: node.y },
    { x: node.x, y: node.y + node.h },
    { x: node.x + node.w, y: node.y + node.h },
    { x: cx, y: node.y },
    { x: cx, y: node.y + node.h },
    { x: node.x, y: cy },
    { x: node.x + node.w, y: cy },
  ];
  for (const p of probes) {
    if (pointInPolygon(p.x, p.y, poly)) return true;
  }
  // Also check if any lasso vertex sits inside the node rectangle (small lasso inside large frame/image)
  for (const v of poly) {
    if (
      v.x >= node.x &&
      v.x <= node.x + node.w &&
      v.y >= node.y &&
      v.y <= node.y + node.h
    ) {
      return true;
    }
  }
  return false;
}

/** World-space bounding box of a stroke, padded by half its width. */
export function strokeBounds(stroke: StrokeItem): { x: number; y: number; w: number; h: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of stroke.points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 0, h: 0 };
  let pad = stroke.width / 2;
  if (stroke.tool === "arrow") pad += Math.max(10, stroke.width * 3.4);
  return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
}

/** Samples points along every segment of a stroke (so straight lines are covered too). */
function sampleStroke(stroke: StrokeItem, step: number): Vec2[] {
  const pts = stroke.points;
  if (pts.length <= 1) return pts.map((p) => ({ x: p.x, y: p.y }));
  const out: Vec2[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  const last = pts[pts.length - 1];
  out.push({ x: last.x, y: last.y });
  return out;
}

/** True if any part of the stroke lies inside the rectangle (marquee selection). */
export function strokeIntersectsRect(
  stroke: StrokeItem,
  x: number,
  y: number,
  w: number,
  h: number,
): boolean {
  const b = strokeBounds(stroke);
  if (!rectsIntersect(x, y, w, h, b.x, b.y, b.w, b.h)) return false;
  for (const p of sampleStroke(stroke, 6)) {
    if (p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h) return true;
  }
  return false;
}

/** True if any part of the stroke lies inside the lasso polygon. */
export function strokeHitByLasso(stroke: StrokeItem, poly: Vec2[]): boolean {
  if (poly.length < 3) return false;
  for (const p of sampleStroke(stroke, 8)) {
    if (pointInPolygon(p.x, p.y, poly)) return true;
  }
  return false;
}
