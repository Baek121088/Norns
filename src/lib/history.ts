import type { BoardDocument, EdgeItem, NodeItem, StrokeItem } from "./types";

interface Snapshot {
  nodes: NodeItem[];
  edges: EdgeItem[];
  strokes: StrokeItem[];
  nextZ: number;
}

const MAX_HISTORY = 60;

export class BoardHistory {
  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  push(doc: BoardDocument): void {
    this.undoStack.push(cloneSnapshot(doc));
    if (this.undoStack.length > MAX_HISTORY) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  /** Drops the most recent undo snapshot (used when a pending change is cancelled). */
  discardLast(): void {
    this.undoStack.pop();
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(doc: BoardDocument): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(cloneSnapshot(doc));
    applySnapshot(doc, prev);
    return true;
  }

  redo(doc: BoardDocument): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(cloneSnapshot(doc));
    applySnapshot(doc, next);
    return true;
  }
}

function cloneSnapshot(doc: BoardDocument): Snapshot {
  return structuredClone({
    nodes: doc.nodes,
    edges: doc.edges,
    strokes: doc.strokes,
    nextZ: doc.nextZ,
  });
}

function applySnapshot(doc: BoardDocument, snap: Snapshot): void {
  doc.nodes = structuredClone(snap.nodes);
  doc.edges = structuredClone(snap.edges);
  doc.strokes = structuredClone(snap.strokes);
  doc.nextZ = snap.nextZ;
}
