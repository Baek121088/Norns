import type { NodeItem, SnapGuide, SnapSettings } from "./types";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SnapResult {
  x: number;
  y: number;
  guides: SnapGuide[];
}

export interface ResizeSnapResult {
  x: number;
  y: number;
  w: number;
  h: number;
  guides: SnapGuide[];
}

/**
 * Computes magnetic smart alignment snap (node edges & centers) plus optional grid snap
 * for a dragged bounding box. Returns snapped world coordinates and alignment guides.
 */
export function computeMoveSnap(
  moving: Rect,
  others: NodeItem[],
  settings: SnapSettings,
  zoom: number,
  bypass: boolean,
): SnapResult {
  if (bypass) {
    return { x: moving.x, y: moving.y, guides: [] };
  }

  let outX = moving.x;
  let outY = moving.y;
  const guides: SnapGuide[] = [];

  if (settings.smartEnabled && others.length > 0) {
    const threshold = 9 / Math.max(zoom, 0.15);

    const mLeft = moving.x;
    const mCx = moving.x + moving.w / 2;
    const mRight = moving.x + moving.w;
    const mTop = moving.y;
    const mCy = moving.y + moving.h / 2;
    const mBottom = moving.y + moving.h;

    let bestDx = threshold + 1;
    let snapDeltaX = 0;
    let guideX: SnapGuide | null = null;

    let bestDy = threshold + 1;
    let snapDeltaY = 0;
    let guideY: SnapGuide | null = null;

    const myAnchorsX = [mLeft, mCx, mRight];
    const myAnchorsY = [mTop, mCy, mBottom];

    for (const o of others) {
      const oAnchorsX = [o.x, o.x + o.w / 2, o.x + o.w];
      const oAnchorsY = [o.y, o.y + o.h / 2, o.y + o.h];

      for (const mx of myAnchorsX) {
        for (const ox of oAnchorsX) {
          const diff = ox - mx;
          const abs = Math.abs(diff);
          if (abs < bestDx) {
            bestDx = abs;
            snapDeltaX = diff;
            guideX = {
              axis: "x",
              pos: ox,
              start: Math.min(mTop, o.y) - 24,
              end: Math.max(mBottom, o.y + o.h) + 24,
            };
          }
        }
      }

      for (const my of myAnchorsY) {
        for (const oy of oAnchorsY) {
          const diff = oy - my;
          const abs = Math.abs(diff);
          if (abs < bestDy) {
            bestDy = abs;
            snapDeltaY = diff;
            guideY = {
              axis: "y",
              pos: oy,
              start: Math.min(mLeft, o.x) - 24,
              end: Math.max(mRight, o.x + o.w) + 24,
            };
          }
        }
      }
    }

    if (guideX && bestDx <= threshold) {
      outX += snapDeltaX;
      guides.push(guideX);
    } else if (settings.gridEnabled) {
      outX = Math.round(outX / settings.gridSize) * settings.gridSize;
    }

    if (guideY && bestDy <= threshold) {
      outY += snapDeltaY;
      guides.push(guideY);
    } else if (settings.gridEnabled) {
      outY = Math.round(outY / settings.gridSize) * settings.gridSize;
    }

    return { x: outX, y: outY, guides };
  }

  if (settings.gridEnabled) {
    outX = Math.round(outX / settings.gridSize) * settings.gridSize;
    outY = Math.round(outY / settings.gridSize) * settings.gridSize;
  }

  return { x: outX, y: outY, guides };
}

export type ResizeHandle = "nw" | "ne" | "sw" | "se" | "n" | "e" | "s" | "w";

/**
 * Snaps active edges while resizing a node (supports 4 corners + 4 cardinal edges).
 */
export function computeResizeSnap(
  rect: Rect,
  handle: ResizeHandle,
  others: NodeItem[],
  settings: SnapSettings,
  zoom: number,
  bypass: boolean,
): ResizeSnapResult {
  if (bypass) {
    return { ...rect, guides: [] };
  }

  let { x, y, w, h } = rect;
  const guides: SnapGuide[] = [];
  const threshold = 8 / Math.max(zoom, 0.15);

  const movesLeft = handle === "nw" || handle === "sw" || handle === "w";
  const movesRight = handle === "ne" || handle === "se" || handle === "e";
  const movesTop = handle === "nw" || handle === "ne" || handle === "n";
  const movesBottom = handle === "sw" || handle === "se" || handle === "s";
  const movesX = movesLeft || movesRight;
  const movesY = movesTop || movesBottom;

  let snappedX = false;
  let snappedY = false;

  if (settings.smartEnabled && others.length > 0) {
    const activeX = movesLeft ? x : x + w;
    const activeY = movesTop ? y : y + h;

    let bestDx = threshold + 1;
    let targetX = activeX;
    let gX: SnapGuide | null = null;

    let bestDy = threshold + 1;
    let targetY = activeY;
    let gY: SnapGuide | null = null;

    for (const o of others) {
      for (const ox of [o.x, o.x + o.w / 2, o.x + o.w]) {
        const abs = Math.abs(ox - activeX);
        if (abs < bestDx) {
          bestDx = abs;
          targetX = ox;
          gX = {
            axis: "x",
            pos: ox,
            start: Math.min(y, o.y) - 20,
            end: Math.max(y + h, o.y + o.h) + 20,
          };
        }
      }
      for (const oy of [o.y, o.y + o.h / 2, o.y + o.h]) {
        const abs = Math.abs(oy - activeY);
        if (abs < bestDy) {
          bestDy = abs;
          targetY = oy;
          gY = {
            axis: "y",
            pos: oy,
            start: Math.min(x, o.x) - 20,
            end: Math.max(x + w, o.x + o.w) + 20,
          };
        }
      }
    }

    if (movesX && gX && bestDx <= threshold) {
      if (movesLeft) {
        const right = x + w;
        x = Math.min(targetX, right - 40);
        w = right - x;
      } else if (movesRight) {
        w = Math.max(40, targetX - x);
      }
      guides.push(gX);
      snappedX = true;
    }

    if (movesY && gY && bestDy <= threshold) {
      if (movesTop) {
        const bottom = y + h;
        y = Math.min(targetY, bottom - 32);
        h = bottom - y;
      } else if (movesBottom) {
        h = Math.max(32, targetY - y);
      }
      guides.push(gY);
      snappedY = true;
    }
  }

  if (settings.gridEnabled) {
    const g = settings.gridSize;
    if (!snappedX) {
      if (movesLeft) {
        const right = x + w;
        x = Math.min(Math.round(x / g) * g, right - 40);
        w = right - x;
      } else if (movesRight) {
        const right = Math.round((x + w) / g) * g;
        w = Math.max(40, right - x);
      }
    }
    if (!snappedY) {
      if (movesTop) {
        const bottom = y + h;
        y = Math.min(Math.round(y / g) * g, bottom - 32);
        h = bottom - y;
      } else if (movesBottom) {
        const bottom = Math.round((y + h) / g) * g;
        h = Math.max(32, bottom - y);
      }
    }
  }

  return { x, y, w, h, guides };
}
