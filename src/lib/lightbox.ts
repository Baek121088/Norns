import { resolveMediaUrl } from "./bridge";
import { icons } from "./icons";
import type { NodeItem } from "./types";

/**
 * Opens a distraction-free fullscreen lightbox viewer for Image, GIF, Video,
 * and Drawing Note nodes with wheel zoom, pan, flip/grayscale checks,
 * and arrow-key video frame-stepping.
 */
export function openMediaLightbox(node: NodeItem): void {
  const data = node.data;
  if (
    data.kind !== "image" &&
    data.kind !== "gif" &&
    data.kind !== "video" &&
    data.kind !== "drawing"
  ) {
    return;
  }

  const backdrop = document.createElement("div");
  backdrop.className = "lightbox-backdrop";

  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let flipX = data.flipX;
  let grayscale = data.grayscale;

  const titleLabel =
    node.title ||
    (data.kind === "drawing" ? "드로잉 노트" : data.originalName);
  const resText =
    data.kind === "drawing"
      ? `${data.canvasW}×${data.canvasH}`
      : `${data.naturalW}×${data.naturalH}`;

  backdrop.innerHTML = `
    <div class="lightbox-top">
      <div class="lightbox-title">
        <span>${escapeHtml(titleLabel)}</span>
        <span class="lightbox-meta">${resText} / <span id="lbZoomPct">100%</span></span>
      </div>
      <div class="lightbox-actions">
        <button type="button" class="btn-outline" id="lbFlipBtn" title="좌우 반전 (H)">${icons.flipH}<span>좌우 반전</span></button>
        <button type="button" class="btn-outline" id="lbGrayBtn" title="흑백 명도 체크 (G)">${icons.eye}<span>흑백</span></button>
        <button type="button" class="btn-outline" id="lbResetBtn" title="보기 초기화 (R)">${icons.resetView}<span>초기화</span></button>
        <button type="button" class="btn-outline" id="lbCloseBtn" title="닫기 (Esc)">${icons.close}<span>닫기</span></button>
      </div>
    </div>
    <div class="lightbox-stage" id="lbStage">
      <div class="lightbox-media-wrap" id="lbWrap"></div>
    </div>
  `;

  const stage = backdrop.querySelector<HTMLElement>("#lbStage")!;
  const wrap = backdrop.querySelector<HTMLElement>("#lbWrap")!;
  const zoomPctEl = backdrop.querySelector<HTMLElement>("#lbZoomPct")!;
  const flipBtn = backdrop.querySelector<HTMLButtonElement>("#lbFlipBtn")!;
  const grayBtn = backdrop.querySelector<HTMLButtonElement>("#lbGrayBtn")!;

  let mediaEl: HTMLImageElement | HTMLVideoElement;
  let stepVideoFrames: ((delta: number) => void) | null = null;
  let jumpVideoEdge: ((edge: "start" | "end") => void) | null = null;

  if (data.kind === "video") {
    const video = document.createElement("video");
    video.src = resolveMediaUrl(data.assetId);
    video.loop = data.loopEnabled;
    video.muted = data.muted;
    video.playbackRate = data.playbackRate;
    video.playsInline = true;
    wrap.appendChild(video);
    mediaEl = video;

    const bar = document.createElement("div");
    bar.className = "lightbox-video-bar";
    bar.innerHTML = `
      <button type="button" id="lbPlay" title="재생 / 일시정지 (Space)">${icons.play}</button>
      <button type="button" id="lbPrev" title="이전 프레임 (←)">${icons.stepBack}</button>
      <button type="button" id="lbNext" title="다음 프레임 (→)">${icons.stepForward}</button>
      <input type="range" id="lbScrub" min="0" max="1000" value="0" />
      <span class="video-frame-readout" id="lbFrame">F 000 / 000</span>
      <span class="lightbox-video-hint">←/→ 1프레임 | Shift 5프레임</span>
      <button type="button" id="lbSpeed" title="재생 속도">${data.playbackRate}×</button>
      <button type="button" id="lbMute" title="음소거">${data.muted ? icons.volumeMute : icons.volume}</button>
    `;
    backdrop.appendChild(bar);

    const playBtn = bar.querySelector<HTMLButtonElement>("#lbPlay")!;
    const scrub = bar.querySelector<HTMLInputElement>("#lbScrub")!;
    const frameEl = bar.querySelector<HTMLElement>("#lbFrame")!;
    const speedBtn = bar.querySelector<HTMLButtonElement>("#lbSpeed")!;
    const muteBtn = bar.querySelector<HTMLButtonElement>("#lbMute")!;
    const fps = Math.max(1, data.fps || 24);
    const speeds = [0.25, 0.5, 1, 1.5, 2];

    const syncFrame = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : data.durationSec;
      const curF = Math.round(video.currentTime * fps);
      const totF = Math.round(dur * fps);
      frameEl.textContent = `F ${String(curF).padStart(3, "0")} / ${String(totF).padStart(3, "0")}`;
      if (dur > 0) scrub.value = String(Math.round((video.currentTime / dur) * 1000));
    };

    stepVideoFrames = (delta: number) => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : data.durationSec;
      const totalFrames = dur > 0 ? Math.floor(dur * fps) : 0;
      const curFrame = Math.round(video.currentTime * fps);
      const nextFrame = Math.max(0, totalFrames > 0 ? Math.min(totalFrames, curFrame + delta) : curFrame + delta);
      video.pause();
      video.currentTime =
        nextFrame === 0
          ? 0
          : Math.min(dur || (nextFrame + 0.001) / fps, (nextFrame + 0.001) / fps);
      syncFrame();
    };

    jumpVideoEdge = (edge: "start" | "end") => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : data.durationSec;
      video.pause();
      video.currentTime = edge === "start" ? 0 : Math.max(0, dur - 1 / fps);
      syncFrame();
    };

    video.addEventListener("loadedmetadata", syncFrame);
    video.addEventListener("timeupdate", syncFrame);
    video.addEventListener("seeked", syncFrame);
    video.addEventListener("play", () => (playBtn.innerHTML = icons.pause));
    video.addEventListener("pause", () => (playBtn.innerHTML = icons.play));

    playBtn.addEventListener("click", () => {
      if (video.paused) void video.play();
      else video.pause();
    });
    bar.querySelector("#lbPrev")!.addEventListener("click", () => stepVideoFrames?.(-1));
    bar.querySelector("#lbNext")!.addEventListener("click", () => stepVideoFrames?.(1));
    scrub.addEventListener("input", () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        video.pause();
        video.currentTime = (Number(scrub.value) / 1000) * video.duration;
        syncFrame();
      }
    });
    speedBtn.addEventListener("click", () => {
      const next = speeds[(speeds.indexOf(video.playbackRate) + 1) % speeds.length];
      video.playbackRate = next;
      speedBtn.textContent = `${next}×`;
    });
    muteBtn.addEventListener("click", () => {
      video.muted = !video.muted;
      muteBtn.innerHTML = video.muted ? icons.volumeMute : icons.volume;
    });
    void video.play().catch(() => {});
  } else {
    const img = document.createElement("img");
    img.src = resolveMediaUrl(data.assetId);
    img.decoding = "sync";
    img.draggable = false;
    wrap.appendChild(img);
    mediaEl = img;
  }

  const applyTransform = () => {
    wrap.style.transform = `translate(${panX.toFixed(1)}px, ${panY.toFixed(1)}px) scale(${zoom})`;
    mediaEl.style.transform = `scale(${flipX ? -1 : 1}, 1)`;
    mediaEl.style.filter = grayscale ? "grayscale(1)" : "none";
    zoomPctEl.textContent = `${Math.round(zoom * 100)}%`;
    flipBtn.classList.toggle("active", flipX);
    grayBtn.classList.toggle("active", grayscale);
  };
  applyTransform();

  stage.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      zoom = Math.max(0.2, Math.min(8, zoom * Math.exp(-e.deltaY * 0.0014)));
      applyTransform();
    },
    { passive: false },
  );

  stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    let lx = e.clientX;
    let ly = e.clientY;
    stage.classList.add("is-dragging");
    const onMove = (ev: PointerEvent) => {
      panX += ev.clientX - lx;
      panY += ev.clientY - ly;
      lx = ev.clientX;
      ly = ev.clientY;
      applyTransform();
    };
    const onUp = () => {
      stage.classList.remove("is-dragging");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  });

  flipBtn.addEventListener("click", () => {
    flipX = !flipX;
    applyTransform();
  });
  grayBtn.addEventListener("click", () => {
    grayscale = !grayscale;
    applyTransform();
  });
  backdrop.querySelector("#lbResetBtn")!.addEventListener("click", () => {
    zoom = 1;
    panX = 0;
    panY = 0;
    applyTransform();
  });

  const close = () => {
    window.removeEventListener("keydown", onKey, true);
    if (mediaEl instanceof HTMLVideoElement) mediaEl.pause();
    backdrop.remove();
  };

  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowLeft" && stepVideoFrames) {
      e.preventDefault();
      stepVideoFrames(e.shiftKey ? -5 : -1);
    } else if (e.key === "ArrowRight" && stepVideoFrames) {
      e.preventDefault();
      stepVideoFrames(e.shiftKey ? 5 : 1);
    } else if (e.key === "," && stepVideoFrames) {
      e.preventDefault();
      stepVideoFrames(-1);
    } else if (e.key === "." && stepVideoFrames) {
      e.preventDefault();
      stepVideoFrames(1);
    } else if (e.key === "Home" && jumpVideoEdge) {
      e.preventDefault();
      jumpVideoEdge("start");
    } else if (e.key === "End" && jumpVideoEdge) {
      e.preventDefault();
      jumpVideoEdge("end");
    } else if (e.key.toLowerCase() === "h") {
      flipX = !flipX;
      applyTransform();
    } else if (e.key.toLowerCase() === "g") {
      grayscale = !grayscale;
      applyTransform();
    } else if (e.key.toLowerCase() === "r") {
      zoom = 1;
      panX = 0;
      panY = 0;
      applyTransform();
    } else if (e.code === "Space" && mediaEl instanceof HTMLVideoElement) {
      e.preventDefault();
      if (mediaEl.paused) void mediaEl.play();
      else mediaEl.pause();
    }
  };

  backdrop.querySelector("#lbCloseBtn")!.addEventListener("click", close);
  window.addEventListener("keydown", onKey, true);
  document.body.appendChild(backdrop);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
