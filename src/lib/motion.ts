// Squash & stretch + follow-through motion helpers (framework-free; Svelte
// action included). From Audio Studio's ui/src/lib/motion.ts.
//  - squash & stretch: a moving thing stretches along its path and squashes when it lands
//  - follow-through: it overshoots its target a little and settles back
// Everything is off when the system asks for reduced motion.

export const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export interface Box { x: number; y: number; w: number; h: number }

/** Move `el` (absolutely positioned at 0,0 of its parent) onto `to`, stretching along the move. */
export function glide(el: HTMLElement, from: Box | null, to: Box, axis: "x" | "y", duration = 460) {
  el.style.width = `${to.w}px`;
  el.style.height = `${to.h}px`;
  const end = `translate(${to.x}px, ${to.y}px)`;
  if (!from || reduced() || (from.x === to.x && from.y === to.y)) {
    el.style.transform = end;
    return;
  }
  const dist = axis === "x" ? to.x - from.x : to.y - from.y;
  const dir = Math.sign(dist);
  const k = Math.min(Math.abs(dist) / (axis === "x" ? to.w : to.h), 3);
  const stretch = 1 + 0.18 * Math.min(k, 1.5); // longer trip = more stretch (capped)
  const thin = 1 / Math.sqrt(stretch); // keep the volume
  const over = dir * Math.min(6, 2 + Math.abs(dist) * 0.03); // follow-through distance (px)
  const at = (b: Box, d = 0) => (axis === "x" ? `translate(${b.x + d}px, ${b.y}px)` : `translate(${b.x}px, ${b.y + d}px)`);
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, w: to.w, h: to.h };
  const s = (a: number, b: number) => (axis === "x" ? `scale(${a}, ${b})` : `scale(${b}, ${a})`);
  el.style.transform = end;
  el.animate(
    [
      { transform: `${at(from)} ${s(1, 1)}` },
      { transform: `${at(mid)} ${s(stretch, thin)}`, offset: 0.4 }, // stretch mid-flight
      { transform: `${at(to, over)} ${s(0.9, 1.08)}`, offset: 0.72 }, // overshoot + squash on landing
      { transform: `${at(to, -over * 0.25)} ${s(1.02, 0.98)}`, offset: 0.88 }, // settle back
      { transform: `${end} ${s(1, 1)}` },
    ],
    { duration, easing: "cubic-bezier(0.3, 0.7, 0.4, 1)" },
  );
}

export function boxOf(el: HTMLElement, parent: HTMLElement): Box {
  const r = el.getBoundingClientRect();
  const p = parent.getBoundingClientRect();
  return { x: r.left - p.left - parent.clientLeft + parent.scrollLeft, y: r.top - p.top - parent.clientTop + parent.scrollTop, w: r.width, h: r.height };
}

/** Give a `.seg` group (buttons, the selected one has class `on`) a sliding thumb. */
export function attachSeg(group: HTMLElement, onClass = "on") {
  if (group.dataset.thumb) return;
  group.dataset.thumb = "1";
  const thumb = document.createElement("span");
  thumb.className = "seg-thumb";
  thumb.setAttribute("aria-hidden", "true");
  group.prepend(thumb);
  let last: Box | null = null;
  let lastOn: Element | null = null;
  // Only touch the class when it really changes: even a no-op classList.add is a
  // mutation, and this runs from a MutationObserver (infinite loop otherwise).
  const mark = (want: boolean) => {
    if (group.classList.contains("has-thumb") !== want) group.classList.toggle("has-thumb", want);
  };
  const place = (instant = false) => {
    const on = group.querySelector<HTMLElement>(`:scope > button.${onClass}`);
    mark(!!on);
    thumb.style.opacity = on ? "1" : "0";
    if (!on) {
      last = lastOn = null;
      return;
    }
    // Note: `offsetParent` is ALWAYS `null` for `position: fixed` elements (e.g. docked tool rail)!
    // Check actual rendered rect instead so fixed-position segmented controls track smoothly.
    const gr = group.getBoundingClientRect();
    if (gr.width === 0 && gr.height === 0) return;
    const b = boxOf(on, group);
    const moved = !instant && lastOn !== on;
    if (!moved && last && last.x === b.x && last.y === b.y && last.w === b.w && last.h === b.h) return;
    const axis = group.classList.contains("is-vertical") ? "y" : "x";
    glide(thumb, moved ? last : null, b, axis);
    last = b;
    lastOn = on;
  };
  new MutationObserver((ms) => {
    const selfClassChanged = ms.some((m) => m.target === group && m.attributeName === "class");
    if (selfClassChanged) {
      last = null;
      requestAnimationFrame(() => place(true));
      return;
    }
    if (ms.some((m) => m.target !== group && m.target !== thumb)) place(); // ignore our own changes
  }).observe(group, { subtree: true, attributes: true, attributeFilter: ["class"], childList: true });
  new ResizeObserver(() => {
    last = null;
    place(true);
  }).observe(group);
  group.addEventListener("norns-seg-relayout", () => {
    last = null;
    requestAnimationFrame(() => place(true));
  });
  place(true);
}

/** Watch the document and enhance every `.seg` as it appears. Call once on app mount. */
export function startMotion(root: HTMLElement = document.body, selector = ".seg") {
  const scan = (n: ParentNode) => n.querySelectorAll<HTMLElement>(selector).forEach((g) => attachSeg(g));
  scan(root);
  new MutationObserver((ms) => {
    for (const m of ms) for (const n of m.addedNodes) if (n instanceof HTMLElement) {
      if (n.matches(selector)) attachSeg(n);
      scan(n);
    }
  }).observe(root, { childList: true, subtree: true });
}

/** Sliding marker for the selected item of a vertical list (Svelte action; or call it and keep the returned handle). */
export function slideMarker(list: HTMLElement, selector: string) {
  const marker = document.createElement("span");
  marker.className = "nav-marker";
  marker.setAttribute("aria-hidden", "true");
  list.prepend(marker);
  let last: Box | null = null;
  const place = () => {
    const on = list.querySelector<HTMLElement>(selector);
    if (!on) return;
    const b = boxOf(on, list);
    glide(marker, last, b, "y");
    last = b;
  };
  const mo = new MutationObserver((ms) => {
    if (ms.some((m) => m.target !== marker)) place();
  });
  mo.observe(list, { subtree: true, attributes: true, attributeFilter: ["class"] });
  const ro = new ResizeObserver(() => {
    last = null;
    place();
  });
  ro.observe(list);
  place();
  return {
    update(sel: string) {
      selector = sel;
      place();
    },
    destroy() {
      mo.disconnect();
      ro.disconnect();
      marker.remove();
    },
  };
}

/**
 * Drag lean: while dragging, an element leans and stretches subtly with its speed;
 * call `lean.move(e)` from pointermove and `lean.drop()` on release (adds a gentle landing settle).
 */
export function dragLean(el: HTMLElement) {
  let lx = 0;
  let t = 0;
  return {
    start(e: PointerEvent) {
      lx = e.clientX;
      t = performance.now();
      el.style.transformOrigin = "50% 50%";
    },
    move(e: PointerEvent) {
      if (reduced()) return;
      const now = performance.now();
      const v = (e.clientX - lx) / Math.max(10, now - t); // px per ms
      lx = e.clientX;
      t = now;
      // Restrained studio motion: max ±1.35deg tilt and max 1.014x stretch
      const rot = Math.max(-1.35, Math.min(1.35, v * 1.1));
      const sx = 1 + Math.min(0.014, Math.abs(v) * 0.012);
      el.style.transition = "transform 0.24s cubic-bezier(0.34, 1.4, 0.64, 1)";
      el.style.transform = `rotate(${rot.toFixed(2)}deg) scale(${sx.toFixed(4)}, ${(2 - sx).toFixed(4)})`;
    },
    drop() {
      el.style.transform = "";
      if (reduced()) return;
      el.animate(
        [
          { transform: "scale(1.012, 0.988)" },
          { transform: "scale(0.996, 1.004)", offset: 0.48 },
          { transform: "none" },
        ],
        { duration: 240, easing: "cubic-bezier(0.22, 0.8, 0.3, 1)" },
      );
    },
  };
}
