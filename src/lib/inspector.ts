import { makeColorPicker } from "./colorPicker";
import { icons } from "./icons";
import {
  BLEND_MODES,
  type BlendMode,
  type EdgeItem,
  type NodeItem,
  type ShapeKind,
  type StrokeItem,
} from "./types";

export interface InspectorCallbacks {
  onNodeChanged: (node: NodeItem, pushHistory: boolean) => void;
  onEdgeChanged: (edge: EdgeItem) => void;
  onDeleteSelected: () => void;
  onBringFront: () => void;
  onSendBack: () => void;
  onAlignSelected: (mode: "left" | "centerX" | "top" | "centerY" | "distX" | "distY") => void;
  onDuplicateSelected: () => void;
  onEditMemo: (nodeId: string) => void;
  onOpenDrawingStudio: (nodeId: string) => void;
}

export function renderInspector(
  container: HTMLElement,
  selectedNodes: NodeItem[],
  selectedEdge: EdgeItem | null,
  cb: InspectorCallbacks,
): void {
  container.innerHTML = "";

  if (selectedEdge) {
    renderEdgeInspector(container, selectedEdge, cb);
    return;
  }

  if (selectedNodes.length === 0) {
    container.innerHTML = `<div class="prop-label" style="padding:16px 4px;line-height:1.65;font-weight:400;">노드나 연결선을 선택하면<br/>세부 속성을 조절할 수 있습니다.</div>`;
    return;
  }

  if (selectedNodes.length > 1) {
    renderMultiInspector(container, selectedNodes, cb);
    return;
  }

  const node = selectedNodes[0];

  // Title / Layer Name
  const titleGroup = makeGroup("레이어 이름");
  titleGroup.appendChild(
    makeTextField("", node.title, (val) => {
      node.title = val;
      if (node.data.kind === "frame") node.data.label = val;
      cb.onNodeChanged(node, true);
    }),
  );
  container.appendChild(titleGroup);

  // Transform
  const xformGroup = makeGroup("위치 및 크기");
  const posGrid = document.createElement("div");
  posGrid.className = "prop-grid-2";
  posGrid.append(
    makeNumberField("X", Math.round(node.x), (v) => {
      node.x = v;
      cb.onNodeChanged(node, true);
    }),
    makeNumberField("Y", Math.round(node.y), (v) => {
      node.y = v;
      cb.onNodeChanged(node, true);
    }),
    makeNumberField("W", Math.round(node.w), (v) => {
      node.w = Math.max(24, v);
      cb.onNodeChanged(node, true);
    }),
    makeNumberField("H", Math.round(node.h), (v) => {
      node.h = Math.max(24, v);
      cb.onNodeChanged(node, true);
    }),
  );
  xformGroup.appendChild(posGrid);
  container.appendChild(xformGroup);

  // Layer Blend & Opacity
  const layerGrp = makeGroup("레이어 합성");
  const blendSel = document.createElement("select");
  blendSel.className = "blend-select";
  for (const m of BLEND_MODES) {
    const o = document.createElement("option");
    o.value = m.id;
    o.textContent = m.label;
    blendSel.appendChild(o);
  }
  blendSel.value = node.blendMode || "normal";
  blendSel.addEventListener("change", () => {
    node.blendMode = blendSel.value as BlendMode;
    cb.onNodeChanged(node, true);
  });
  layerGrp.appendChild(blendSel);
  layerGrp.appendChild(
    makeSlider("레이어 불투명도", node.layerOpacity ?? 1, 0.05, 1, 0.05, (v) => {
      node.layerOpacity = v;
      cb.onNodeChanged(node, false);
    }),
  );
  container.appendChild(layerGrp);

  // Kind-specific controls
  if (node.data.kind === "image" || node.data.kind === "gif" || node.data.kind === "drawing") {
    const mediaData = node.data;
    const grp = makeGroup(
      mediaData.kind === "drawing"
        ? "드로잉 노트"
        : mediaData.kind === "gif"
          ? "GIF 레퍼런스"
          : "이미지 레퍼런스",
    );
    if (mediaData.kind === "drawing") {
      grp.appendChild(
        makeActionBtn(`${icons.sketchNote} 드로잉 스튜디오 열기`, () =>
          cb.onOpenDrawingStudio(node.id),
        ),
      );
    }
    grp.appendChild(
      makeCheckbox("좌우 반전 (Flip H)", mediaData.flipX, (v) => {
        mediaData.flipX = v;
        cb.onNodeChanged(node, true);
      }),
    );
    grp.appendChild(
      makeCheckbox("상하 반전 (Flip V)", mediaData.flipY, (v) => {
        mediaData.flipY = v;
        cb.onNodeChanged(node, true);
      }),
    );
    grp.appendChild(
      makeCheckbox("흑백 명도 체크 (Value)", mediaData.grayscale, (v) => {
        mediaData.grayscale = v;
        cb.onNodeChanged(node, true);
      }),
    );
    grp.appendChild(
      makeCheckbox("제목 캡션 표시", mediaData.showCaption, (v) => {
        mediaData.showCaption = v;
        cb.onNodeChanged(node, true);
      }),
    );
    container.appendChild(grp);
  } else if (node.data.kind === "video") {
    const vd = node.data;
    const grp = makeGroup("동영상 레퍼런스");
    grp.appendChild(
      makeNumberField("FPS", Math.round(vd.fps), (v) => {
        vd.fps = Math.max(1, Math.min(240, v));
        cb.onNodeChanged(node, true);
      }),
    );
    grp.appendChild(
      makeCheckbox("좌우 반전 (Flip H)", vd.flipX, (v) => {
        vd.flipX = v;
        cb.onNodeChanged(node, true);
      }),
    );
    grp.appendChild(
      makeCheckbox("흑백 명도 체크", vd.grayscale, (v) => {
        vd.grayscale = v;
        cb.onNodeChanged(node, true);
      }),
    );
    grp.appendChild(
      makeCheckbox("반복 재생", vd.loopEnabled, (v) => {
        vd.loopEnabled = v;
        cb.onNodeChanged(node, true);
      }),
    );
    grp.appendChild(
      makeCheckbox("음소거", vd.muted, (v) => {
        vd.muted = v;
        cb.onNodeChanged(node, true);
      }),
    );
    container.appendChild(grp);
  } else if (node.data.kind === "text") {
    const td = node.data;
    const grp = makeGroup("마크다운 메모 타이포그래피");

    grp.appendChild(
      makeActionBtn(`${icons.edit} 마크다운 편집 열기`, () => cb.onEditMemo(node.id)),
    );

    grp.appendChild(
      makeSlider("글자 크기 (px)", td.fontSize, 8, 72, 1, (v) => {
        td.fontSize = v;
        cb.onNodeChanged(node, false);
      }),
    );

    grp.appendChild(
      makeSlider("줄 간격", td.lineHeight || 1.6, 1.2, 2.2, 0.1, (v) => {
        td.lineHeight = Number(v.toFixed(1));
        cb.onNodeChanged(node, false);
      }, true),
    );

    // Alignment buttons
    const alignRow = document.createElement("div");
    alignRow.className = "prop-row";
    const aligns: Array<{ id: "left" | "center" | "right"; icon: string; title: string }> = [
      { id: "left", icon: icons.alignLeft, title: "왼쪽 정렬" },
      { id: "center", icon: icons.alignCenter, title: "가운데 정렬" },
      { id: "right", icon: icons.alignRight, title: "오른쪽 정렬" },
    ];
    for (const al of aligns) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `btn-outline${td.align === al.id ? " active" : ""}`;
      b.style.flex = "1";
      b.innerHTML = al.icon;
      b.title = al.title;
      b.addEventListener("click", () => {
        td.align = al.id;
        cb.onNodeChanged(node, true);
      });
      alignRow.appendChild(b);
    }
    grp.appendChild(alignRow);

    grp.appendChild(
      makeSwatches("글자 색상", td.color, false, (c) => {
        td.color = c;
        cb.onNodeChanged(node, true);
      }),
    );
    grp.appendChild(
      makeSwatches("카드 배경", td.fill, false, (c) => {
        td.fill = c;
        td.transparentBg = false;
        cb.onNodeChanged(node, true);
      }),
    );
    grp.appendChild(
      makeCheckbox("배경 숨기기 (자유 텍스트)", td.transparentBg, (v) => {
        td.transparentBg = v;
        cb.onNodeChanged(node, true);
      }),
    );
    container.appendChild(grp);
  } else if (node.data.kind === "textbox") {
    const tb = node.data;
    const grp = makeGroup("텍스트 박스");
    grp.appendChild(
      makeActionBtn(`${icons.edit} 텍스트 편집`, () => cb.onEditMemo(node.id)),
    );
    grp.appendChild(
      makeSlider("글자 크기 (px)", tb.fontSize, 8, 160, 1, (v) => {
        tb.fontSize = v;
        cb.onNodeChanged(node, false);
      }),
    );
    grp.appendChild(
      makeSlider("줄 간격", tb.lineHeight || 1.3, 1, 2.2, 0.1, (v) => {
        tb.lineHeight = Number(v.toFixed(1));
        cb.onNodeChanged(node, false);
      }, true),
    );
    const alignRow = document.createElement("div");
    alignRow.className = "prop-row";
    const aligns: Array<{ id: "left" | "center" | "right"; icon: string; title: string }> = [
      { id: "left", icon: icons.alignLeft, title: "왼쪽 정렬" },
      { id: "center", icon: icons.alignCenter, title: "가운데 정렬" },
      { id: "right", icon: icons.alignRight, title: "오른쪽 정렬" },
    ];
    for (const al of aligns) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `btn-outline${tb.align === al.id ? " active" : ""}`;
      b.style.flex = "1";
      b.innerHTML = al.icon;
      b.title = al.title;
      b.addEventListener("click", () => {
        tb.align = al.id;
        alignRow.querySelectorAll(".btn-outline").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        cb.onNodeChanged(node, true);
      });
      alignRow.appendChild(b);
    }
    grp.appendChild(alignRow);
    grp.appendChild(
      makeCheckbox("굵게", tb.bold, (v) => {
        tb.bold = v;
        cb.onNodeChanged(node, true);
      }),
    );
    grp.appendChild(
      makeSwatches("글자 색상", tb.color, false, (c) => {
        tb.color = c;
        cb.onNodeChanged(node, true);
      }),
    );
    container.appendChild(grp);
  } else if (node.data.kind === "shape") {
    const sd = node.data;
    const grp = makeGroup("도형 스타일");

    const kinds: Array<{ id: ShapeKind; label: string }> = [
      { id: "rect", label: "사각" },
      { id: "rounded", label: "둥근" },
      { id: "ellipse", label: "원" },
      { id: "diamond", label: "마름모" },
      { id: "arrow", label: "화살표" },
    ];
    const kindRow = document.createElement("div");
    kindRow.className = "prop-row";
    kindRow.style.flexWrap = "wrap";
    for (const k of kinds) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `btn-outline${sd.shapeKind === k.id ? " active" : ""}`;
      b.textContent = k.label;
      b.addEventListener("click", () => {
        sd.shapeKind = k.id;
        cb.onNodeChanged(node, true);
      });
      kindRow.appendChild(b);
    }
    grp.appendChild(kindRow);

    grp.appendChild(
      makeSwatches("선 색상", sd.stroke, false, (c) => {
        sd.stroke = c;
        cb.onNodeChanged(node, true);
      }),
    );
    grp.appendChild(
      makeSwatches("채우기", sd.fill, true, (c) => {
        sd.fill = c;
        cb.onNodeChanged(node, true);
      }),
    );
    grp.appendChild(
      makeSlider("선 굵기", sd.strokeWidth, 1, 10, 0.5, (v) => {
        sd.strokeWidth = v;
        cb.onNodeChanged(node, false);
      }, true),
    );
    container.appendChild(grp);
  } else if (node.data.kind === "frame") {
    const fd = node.data;
    const grp = makeGroup("씬 / 프레임 설정");
    grp.appendChild(
      makeTextField("메모", fd.note, (v) => {
        fd.note = v;
        cb.onNodeChanged(node, true);
      }),
    );
    grp.appendChild(
      makeSwatches("테두리 색상", fd.accent, false, (c) => {
        fd.accent = c;
        cb.onNodeChanged(node, true);
      }),
    );
    container.appendChild(grp);
  }

  // Layer & Lock actions
  const actGrp = makeGroup("배치 및 잠금");
  actGrp.appendChild(
    makeCheckbox("위치 잠금", node.locked, (v) => {
      node.locked = v;
      cb.onNodeChanged(node, true);
    }),
  );
  const grid = document.createElement("div");
  grid.className = "action-btn-grid";
  grid.append(
    makeActionBtn("맨 앞으로", () => cb.onBringFront()),
    makeActionBtn("맨 뒤로", () => cb.onSendBack()),
    makeActionBtn(`${icons.copy} 복제`, () => cb.onDuplicateSelected()),
    makeActionBtn(`${icons.trash} 삭제`, () => cb.onDeleteSelected()),
  );
  actGrp.appendChild(grid);
  container.appendChild(actGrp);
}

function renderMultiInspector(
  container: HTMLElement,
  nodes: NodeItem[],
  cb: InspectorCallbacks,
): void {
  const grp = makeGroup(`${nodes.length}개 레이어 선택됨`);
  const grid = document.createElement("div");
  grid.className = "action-btn-grid";
  grid.append(
    makeActionBtn("왼쪽 정렬", () => cb.onAlignSelected("left")),
    makeActionBtn("가로 중앙", () => cb.onAlignSelected("centerX")),
    makeActionBtn("위쪽 정렬", () => cb.onAlignSelected("top")),
    makeActionBtn("세로 중앙", () => cb.onAlignSelected("centerY")),
    makeActionBtn("가로 균등", () => cb.onAlignSelected("distX")),
    makeActionBtn("세로 균등", () => cb.onAlignSelected("distY")),
    makeActionBtn(`${icons.copy} 복제`, () => cb.onDuplicateSelected()),
    makeActionBtn(`${icons.trash} 삭제`, () => cb.onDeleteSelected()),
  );
  grp.appendChild(grid);
  container.appendChild(grp);
}

function renderEdgeInspector(
  container: HTMLElement,
  edge: EdgeItem,
  cb: InspectorCallbacks,
): void {
  const grp = makeGroup("노드 연결선");
  grp.appendChild(
    makeTextField("라벨", edge.label, (v) => {
      edge.label = v;
      cb.onEdgeChanged(edge);
    }),
  );
  grp.appendChild(
    makeCheckbox("점선 스타일", edge.dashed, (v) => {
      edge.dashed = v;
      cb.onEdgeChanged(edge);
    }),
  );
  grp.appendChild(makeActionBtn(`${icons.unlink} 연결 끊기`, () => cb.onDeleteSelected()));
  container.appendChild(grp);
}

function makeGroup(label: string): HTMLElement {
  const g = document.createElement("div");
  g.className = "prop-group";
  const l = document.createElement("div");
  l.className = "prop-label";
  l.textContent = label;
  g.appendChild(l);
  return g;
}

function makeNumberField(
  prefix: string,
  value: number,
  onChange: (v: number) => void,
): HTMLElement {
  const wrap = document.createElement("label");
  wrap.className = "field";
  const sp = document.createElement("span");
  sp.textContent = prefix;
  const input = document.createElement("input");
  input.type = "number";
  input.value = String(value);
  input.addEventListener("change", () => {
    const num = Number(input.value);
    if (Number.isFinite(num)) onChange(num);
  });
  wrap.append(sp, input);
  return wrap;
}

function makeTextField(
  prefix: string,
  value: string,
  onChange: (v: string) => void,
): HTMLElement {
  const wrap = document.createElement("label");
  wrap.className = "field";
  if (prefix) {
    const sp = document.createElement("span");
    sp.textContent = prefix;
    wrap.appendChild(sp);
  }
  const input = document.createElement("input");
  input.type = "text";
  input.value = value;
  input.placeholder = "입력...";
  input.addEventListener("change", () => onChange(input.value));
  wrap.appendChild(input);
  return wrap;
}

function makeCheckbox(
  label: string,
  checked: boolean,
  onChange: (v: boolean) => void,
): HTMLElement {
  const row = document.createElement("label");
  row.className = "check-row";
  const sp = document.createElement("span");
  sp.textContent = label;
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked;
  input.addEventListener("change", () => onChange(input.checked));
  row.append(sp, input);
  return row;
}

function makeSlider(
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  onChange: (v: number) => void,
  rawDecimal = false,
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.style.display = "flex";
  wrap.style.flexDirection = "column";
  wrap.style.gap = "2px";

  const fmt = (v: number) =>
    rawDecimal ? v.toFixed(1) : step < 1 ? `${Math.round(v * 100)}%` : String(Math.round(v));

  const head = document.createElement("div");
  head.style.display = "flex";
  head.style.justifyContent = "space-between";
  head.style.fontSize = "11.5px";
  head.style.color = "var(--c-ink-muted)";

  const name = document.createElement("span");
  name.textContent = label;
  const valEl = document.createElement("span");
  valEl.className = "tabular";
  valEl.textContent = fmt(value);

  head.append(name, valEl);

  const range = document.createElement("input");
  range.type = "range";
  range.min = String(min);
  range.max = String(max);
  range.step = String(step);
  range.value = String(value);
  range.addEventListener("input", () => {
    const num = Number(range.value);
    valEl.textContent = fmt(num);
    onChange(num);
  });

  wrap.append(head, range);
  return wrap;
}

function makeSwatches(
  label: string,
  current: string,
  allowTransparent: boolean,
  onPick: (color: string) => void,
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.style.display = "flex";
  wrap.style.alignItems = "center";
  wrap.style.justifyContent = "space-between";
  wrap.style.flexWrap = "wrap";
  wrap.style.gap = "6px";

  const sp = document.createElement("span");
  sp.style.fontSize = "11.5px";
  sp.style.color = "var(--c-ink-muted)";
  sp.textContent = label;

  const row = makeColorPicker({
    current,
    allowTransparent,
    onPick: (c, commit) => {
      if (commit) onPick(c);
    },
  });

  wrap.append(sp, row);
  return wrap;
}

function makeActionBtn(html: string, onClick: () => void): HTMLElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn-outline";
  b.innerHTML = html;
  b.addEventListener("click", onClick);
  return b;
}

export interface StrokeInspectorCallbacks {
  /** Called before a change; snapshot history when `pushHistory` is true. */
  onBeforeChange: (pushHistory: boolean) => void;
  onChanged: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
}

/** Properties for selected hand-drawn annotations (pen / marker / line / arrow strokes). */
export function renderStrokeInspector(
  container: HTMLElement,
  strokes: StrokeItem[],
  cb: StrokeInspectorCallbacks,
): void {
  container.innerHTML = "";
  if (strokes.length === 0) return;
  const first = strokes[0];
  const grp = makeGroup(strokes.length === 1 ? "그린 주석" : `그린 주석 ${strokes.length}개`);

  // Slider drags snapshot once per gesture; discrete picks snapshot every time.
  let gestureOpen = false;
  const apply = (mutate: () => void, continuous: boolean) => {
    cb.onBeforeChange(!gestureOpen);
    gestureOpen = continuous;
    mutate();
    cb.onChanged();
  };
  // A slider's "change" fires on release and bubbles here: next drag is a new undo step.
  grp.addEventListener("change", () => {
    gestureOpen = false;
  });

  grp.appendChild(
    makeSwatches("색상", first.color, false, (c) => {
      apply(() => strokes.forEach((st) => (st.color = c)), false);
    }),
  );
  grp.appendChild(
    makeSlider("굵기", first.width, 1, 40, 1, (v) => {
      apply(() => strokes.forEach((st) => (st.width = v)), true);
    }),
  );
  grp.appendChild(
    makeSlider("불투명도", first.opacity, 0.05, 1, 0.05, (v) => {
      apply(() => strokes.forEach((st) => (st.opacity = v)), true);
    }),
  );
  const grid = document.createElement("div");
  grid.className = "action-btn-grid";
  grid.append(
    makeActionBtn(`${icons.copy} 복제`, () => cb.onDuplicate()),
    makeActionBtn(`${icons.trash} 삭제`, () => cb.onDelete()),
  );
  grp.appendChild(grid);
  container.appendChild(grp);
}
