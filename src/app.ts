import {
  checkGithubUpdate,
  closeWindow,
  forceCloseWindow,
  getAppVersion,
  importMediaBlob,
  importMediaPaths,
  initBridge,
  isTauriRuntime,
  isWindowMaximized,
  minimizeWindow,
  openBoardDialog,
  openBoardPath,
  pickMediaFiles,
  resetBoardVault,
  saveBoard,
  savePngFile,
  setAlwaysOnTop,
  setWindowOpacity,
  setWindowTitle,
  startWindowDragging,
  subscribeCloseRequested,
  subscribeNativeFileDrop,
  subscribeWindowResized,
  takeLaunchFile,
  toggleMaximizeWindow,
} from "./lib/bridge";
import { makeColorPicker } from "./lib/colorPicker";
import { openDrawingStudio } from "./lib/drawingStudio";
import {
  contentBounds,
  maxScaleFor,
  nativeScale,
  outputSize,
  renderBoardPng,
  type ExportBackground,
} from "./lib/exporter";
import { onLocaleChange, t } from "./lib/i18n";
import {
  buildThemePanel,
  getTheme,
  isLightTheme,
  onThemeChange,
  presetLabel,
  THEME_PRESETS,
  toggleLightDark,
  withAlpha,
  type ThemeColors,
} from "./lib/theme";
import { openConfirmModal, openTextPrompt } from "./lib/promptModal";
import {
  formatKeyBadge,
  getSettings,
  matchesBinding,
  onSettingsChange,
  updateSettings,
  type ToolbarDock,
} from "./lib/settings";
import { openSettingsModal, type SettingsTab } from "./lib/settingsModal";
import { openUpdateModal } from "./lib/updateModal";
import {
  buildBezierEdge,
  buildStrokePath,
  findFrameChildren,
  hitTestStroke,
  strokeBounds,
  strokeHitByLasso,
  strokeIntersectsRect,
  nodeHitByLasso,
  portWorldPos,
  rectsIntersect,
  type Vec2,
} from "./lib/geometry";
import { BoardHistory } from "./lib/history";
import { icons } from "./lib/icons";
import { renderInspector, renderStrokeInspector } from "./lib/inspector";
import {
  populateBlendModeOptions,
  renderLayersPanel,
  type LayersPanelElements,
} from "./lib/layersPanel";
import { openMediaLightbox } from "./lib/lightbox";
import { dragLean, reduced, startMotion } from "./lib/motion";
import { createNodeElement, syncNodeElement } from "./lib/nodeView";
import {
  computeMoveSnap,
  computeResizeSnap,
  type ResizeHandle,
} from "./lib/snap";
import {
  createEmptyDocument,
  makeId,
  normalizeDocument,
  type BlendMode,
  type BoardDocument,
  type DrawSubTool,
  type EdgeItem,
  type ImportedMedia,
  type NodeItem,
  type PortSide,
  type ShapeKind,
  type SnapGuide,
  type StrokeItem,
  type ToolKind,
} from "./lib/types";

const SVG_NS = "http://www.w3.org/2000/svg";

interface ContextMenuItem {
  label?: string;
  icon?: string;
  shortcut?: string;
  active?: boolean;
  danger?: boolean;
  sep?: boolean;
  action?: () => void;
}

export class NornsApp {
  private root: HTMLElement;
  private doc: BoardDocument = createEmptyDocument();
  private history = new BoardHistory();
  private currentFilePath: string | null = null;
  private dirty = false;

  // Tool & editor state
  private activeTool: ToolKind = "select";
  private selectionVariant: "select" | "lasso" = "select";
  private drawSubTool: DrawSubTool = "pen";
  private drawColor: string = getTheme().ink;
  private drawColorCustomized = false;
  private drawWidth = 3;
  private drawOpacity = 1;

  private shapeKind: ShapeKind = "rounded";
  private shapeStroke: string = getTheme().accent;
  private shapeStrokeCustomized = false;
  private shapeFill = "transparent";

  private selectedNodeIds = new Set<string>();
  private selectedStrokeIds = new Set<string>();
  private selectedEdgeId: string | null = null;
  private activeVideoNodeId: string | null = null;
  private hoveredVideoNodeId: string | null = null;
  private editingMemoNodeId: string | null = null;
  private freshTextboxId: string | null = null;
  private textboxFontSize = 24;
  private themeMenuOpen = false;
  private themeMenuEl!: HTMLElement;
  private spacePanning = false;
  private alwaysOnTop = false;
  private viewerMode = false;
  private viewerOpacity = 1;
  private emptyGuideDismissed = false;
  private appVersion = "1.0.0";
  private toolRailSlotEl!: HTMLElement;

  private layersOpen = true;
  private inspectorOpen = false;
  private minimapOpen = true;
  private fileMenuOpen = false;
  private exitPromptOpen = false;
  private latestEdgeId: string | null = null;

  // DOM refs
  private workspaceEl!: HTMLElement;
  private viewportEl!: HTMLElement;
  private gridCanvas!: HTMLCanvasElement;
  private worldEl!: HTMLElement;
  private edgesSvg!: SVGSVGElement;
  private nodesLayer!: HTMLElement;
  private strokesSvg!: SVGSVGElement;
  private guidesSvg!: SVGSVGElement;
  private marqueeEl!: HTMLElement;
  private emptyGuideEl!: HTMLElement;
  private dropVeilEl!: HTMLElement;
  private toastStackEl!: HTMLElement;
  private contextMenuEl!: HTMLElement;

  private titleInput!: HTMLInputElement;
  private dirtyDotEl!: HTMLElement;
  private fileMenuEl!: HTMLElement;
  private toolRailEl!: HTMLElement;
  private selectModeBtn!: HTMLButtonElement;
  private subBarEl!: HTMLElement;
  private pinBtn!: HTMLButtonElement;
  private lightDarkBtn!: HTMLButtonElement;
  private viewerModeBtn!: HTMLButtonElement;
  private winMaxBtn!: HTMLButtonElement;
  private viewerHudEl!: HTMLElement;
  private viewerPinBtn!: HTMLButtonElement;
  private viewerOpacityRange!: HTMLInputElement;
  private viewerOpacityVal!: HTMLElement;
  private smartSnapBtn!: HTMLButtonElement;
  private gridSnapBtn!: HTMLButtonElement;
  private layersToggleBtn!: HTMLButtonElement;
  private inspectorToggleBtn!: HTMLButtonElement;
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private zoomReadoutEl!: HTMLElement;
  private layersPanelEl!: HTMLElement;
  private layersEls!: LayersPanelElements;
  private inspectorPanelEl!: HTMLElement;
  private inspectorBodyEl!: HTMLElement;
  private minimapWrapEl!: HTMLElement;
  private minimapCanvas!: HTMLCanvasElement;

  private nodeDomMap = new Map<string, HTMLElement>();

  // Active pointer overlays
  private activeGuides: SnapGuide[] = [];
  private draftLasso: Vec2[] | null = null;
  private draftEdge: {
    fromNode: string;
    fromPort: PortSide;
    toX: number;
    toY: number;
    snapNodeId: string | null;
    snapPort: PortSide | null;
  } | null = null;
  private draftStroke: StrokeItem | null = null;
  private draftBox: {
    kind: "shape" | "frame";
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null = null;

  private cameraAnimFrame = 0;

  constructor(root: HTMLElement) {
    this.root = root;
    this.buildShell();
    this.bindEvents();
    this.applyToolbarDock(getSettings().toolbarDock);
    this.applyLocaleAndShortcuts();
    startMotion(this.root, ".seg");
    this.renderAll();
    void this.bootstrap();
  }

  private async bootstrap(): Promise<void> {
    try {
      await initBridge();
      this.appVersion = await getAppVersion();
      await subscribeNativeFileDrop({
        onEnter: () => this.dropVeilEl.classList.add("active"),
        onLeave: () => this.dropVeilEl.classList.remove("active"),
        onDrop: (paths, cx, cy) => {
          void this.handleDroppedPaths(paths, cx, cy);
        },
      });
      const launchPath = await takeLaunchFile();
      if (launchPath) {
        await this.loadFromPath(launchPath);
      }
      await subscribeCloseRequested(async () => {
        if (!this.dirty) return true;
        this.openUnsavedExitModal();
        return false;
      });
      this.syncWindowMaximized(await isWindowMaximized());
      await subscribeWindowResized((maximized) => {
        this.syncWindowMaximized(maximized);
      });
      const s = getSettings();
      if (s.autoCheckUpdates && s.githubRepo) {
        window.setTimeout(() => void this.checkForUpdates(true), 2200);
      }
    } catch (err) {
      this.toast(`초기화 오류: ${String(err)}`);
    }
    this.updateWindowChrome();
  }

  // =========================================================================
  // UI Shell Construction
  // =========================================================================

  private buildShell(): void {
    this.root.innerHTML = `
      <div class="workspace" id="workspace">
        <div class="viewport tool-select" id="viewport">
          <canvas class="grid-canvas" id="gridCanvas"></canvas>
          <div class="world" id="world">
            <svg class="edges-layer" id="edgesSvg"></svg>
            <div class="nodes-layer" id="nodesLayer"></div>
            <svg class="strokes-layer" id="strokesSvg"></svg>
            <svg class="guides-layer" id="guidesSvg"></svg>
          </div>
          <div class="marquee" id="marquee"></div>
        </div>

        <div class="empty-guide" id="emptyGuide">
          <div class="empty-guide-top">
            ${icons.logo}
            <h2 id="emptyGuideTitle">Norns 레퍼런스 보드</h2>
          </div>
          <p id="emptyGuideDesc">이미지, GIF, 동영상을 화면에 끌어다 놓거나 Ctrl+V로 붙여넣어 컷과 동작 레퍼런스를 정리하세요.</p>
          <div class="empty-keys" id="emptyGuideKeys"></div>
          <div class="empty-dismiss-hint" id="emptyDismissHint">아무 곳이나 클릭하면 이 안내가 닫힙니다</div>
        </div>

        <header class="top-bar" id="topBar" data-tauri-drag-region>
          <div class="top-main" data-tauri-drag-region>
            <div class="top-left">
              <button type="button" class="brand-btn" id="fileMenuBtn" title="파일 메뉴">
                ${icons.logo}
                <span>Norns</span>
                ${icons.chevronDown}
              </button>
              <span class="divider"></span>
              <input type="text" class="board-title-input" id="boardTitle" value="Untitled Board" aria-label="보드 이름" />
              <span class="dirty-dot" id="dirtyDot" title="저장되지 않은 변경사항"></span>
              <button type="button" id="quickSaveBtn" title="저장 (Ctrl+S)">${icons.save}<span>저장</span></button>
            </div>

            <div class="top-drag-spacer" data-tauri-drag-region></div>

            <div id="toolRailSlot" style="display:contents">
              <nav class="tool-rail seg" id="toolRail" aria-label="도구 모음">
                <button type="button" id="selectModeBtn" data-tool="select" class="on has-subtool" title="선택 (V)">${icons.select}<span>선택</span><span class="kbd-hint">V</span></button>
                <button type="button" data-tool="draw" title="그리기 (B)">${icons.draw}<span>그리기</span><span class="kbd-hint">B</span></button>
                <button type="button" data-tool="eraser" title="지우개 (E)">${icons.eraser}<span>지우개</span><span class="kbd-hint">E</span></button>
                <button type="button" data-tool="textbox" title="텍스트 박스 (T)">${icons.text}<span>텍스트</span><span class="kbd-hint">T</span></button>
                <button type="button" data-tool="text" title="마크다운 메모 (N)">${icons.memo}<span>메모</span><span class="kbd-hint">N</span></button>
                <button type="button" data-tool="shape" title="도형 (R)">${icons.shape}<span>도형</span><span class="kbd-hint">R</span></button>
                <button type="button" data-tool="frame" title="씬 프레임 (F)">${icons.frame}<span>프레임</span><span class="kbd-hint">F</span></button>
              </nav>
            </div>

            <div class="top-drag-spacer" data-tauri-drag-region></div>

            <div class="top-right-tools">
              <button type="button" class="toggle-chip on" id="smartSnapBtn" title="자석 정렬 스냅 (S)">${icons.snap}<span>스냅</span></button>
              <button type="button" class="toggle-chip" id="gridSnapBtn" title="그리드 스냅 (G)">${icons.grid}<span>그리드</span></button>
              <span class="divider"></span>
              <button type="button" class="toggle-chip on" id="layersToggleBtn" title="레이어 패널 (L)">${icons.layers}<span>레이어</span></button>
              <button type="button" class="toggle-chip" id="inspectorToggleBtn" title="속성 패널 (I)">${icons.inspector}<span>속성</span></button>
              <button type="button" class="viewer-enter-btn" id="viewerModeBtn" title="편집 메뉴 숨기고 이미지만 보기 (Tab)">${icons.viewerMode}<span>뷰어</span></button>
              <span class="divider"></span>
              <button type="button" class="pin-pill" id="pinBtn" title="화면 맨위에 표시 (Always on Top)">${icons.pin}</button>
              <button type="button" class="toggle-chip" id="lightDarkBtn" title="라이트 / 다크 모드 전환">${isLightTheme() ? icons.moon : icons.sun}</button>
              <button type="button" class="toggle-chip" id="themeBtn" title="코믹 테마 색상">${icons.textColor}</button>
            </div>
          </div>

          <div class="win-controls" aria-label="창 제어">
            <button type="button" class="win-btn" id="winMinBtn" title="최소화" aria-label="최소화">${icons.winMin}</button>
            <button type="button" class="win-btn" id="winMaxBtn" title="최대화" aria-label="최대화">${icons.winMax}</button>
            <button type="button" class="win-btn win-btn-close" id="winCloseBtn" title="닫기" aria-label="닫기">${icons.winClose}</button>
          </div>
        </header>

        <div class="viewer-hud" id="viewerHud" aria-label="뷰어 모드 도구">
          <div class="viewer-drag-grip" id="viewerDragGrip" data-tauri-drag-region title="드래그하여 창 이동">
            ${icons.grip}
            <span id="viewerGripLabel">뷰어</span>
          </div>
          <button type="button" class="pin-pill" id="viewerPinBtn" title="화면 맨위에 표시">${icons.pin}<span>맨위</span></button>
          <label class="viewer-opacity-wrap" title="창 투명도 조절">
            ${icons.opacityIcon}
            <input type="range" id="viewerOpacityRange" min="25" max="100" step="1" value="100" aria-label="창 투명도" />
            <span class="viewer-opacity-val tabular" id="viewerOpacityVal">100%</span>
          </label>
          <button type="button" id="viewerFitBtn" title="전체 보기 (Shift+1)">${icons.fit}</button>
          <button type="button" class="viewer-exit-btn" id="viewerExitBtn" title="편집 모드로 복귀 (Tab)">${icons.exitViewer}<span id="viewerExitLabel">편집</span></button>
          <button type="button" class="win-btn" id="viewerMinBtn" title="최소화" aria-label="최소화">${icons.winMin}</button>
          <button type="button" class="win-btn win-btn-close" id="viewerCloseBtn" title="닫기" aria-label="닫기">${icons.winClose}</button>
        </div>

        <div class="sub-bar" id="subBar"></div>

        <div class="file-menu" id="fileMenu" role="menu">
          <button type="button" data-fcmd="new"><span class="menu-left">${icons.filePlus}<span data-i18n="newBoard">새 보드</span></span><span class="shortcut">Ctrl+N</span></button>
          <button type="button" data-fcmd="open"><span class="menu-left">${icons.folder}<span data-i18n="openBoard">.norns 열기</span></span><span class="shortcut">Ctrl+O</span></button>
          <button type="button" data-fcmd="save"><span class="menu-left">${icons.save}<span data-i18n="save">저장</span></span><span class="shortcut">Ctrl+S</span></button>
          <button type="button" data-fcmd="saveAs"><span class="menu-left">${icons.save}<span data-i18n="saveAs">다른 이름으로 저장</span></span><span class="shortcut">Ctrl+Shift+S</span></button>
          <div class="menu-sep"></div>
          <button type="button" data-fcmd="exportPng"><span class="menu-left">${icons.exportImage}<span data-i18n="exportPng">PNG로 내보내기 (무손실)</span></span><span class="shortcut">Ctrl+Shift+E</span></button>
          <div class="menu-sep"></div>
          <button type="button" data-fcmd="import"><span class="menu-left">${icons.media}<span data-i18n="importMedia">미디어 불러오기</span></span><span class="shortcut">Ctrl+I</span></button>
          <button type="button" data-fcmd="toggleViewerMode"><span class="menu-left">${icons.viewerMode}<span data-i18n="toggleViewerMode">뷰어 모드 전환</span></span><span class="shortcut" id="fmViewerKey">Tab</span></button>
          <button type="button" data-fcmd="toggleGridVis"><span class="menu-left">${icons.grid}<span data-i18n="toggleGridVis">배경 스크린톤 점 표시</span></span></button>
          <button type="button" data-fcmd="toggleAlwaysOnTop"><span class="menu-left">${icons.pin}<span data-i18n="alwaysOnTop">화면 맨위에 표시</span></span></button>
          <div class="menu-sep"></div>
          <button type="button" data-fcmd="settings"><span class="menu-left">${icons.settings}<span data-i18n="settings">설정</span></span><span class="shortcut">Ctrl+,</span></button>
          <button type="button" data-fcmd="checkUpdates"><span class="menu-left">${icons.resetView}<span data-i18n="checkUpdates">업데이트 확인</span></span></button>
        </div>

        <div class="context-menu" id="contextMenu" role="menu"></div>
        <div class="theme-menu" id="themeMenu"></div>

        <aside class="layers-panel open" id="layersPanel">
          <div class="panel-head">
            <div class="panel-head-left">
              ${icons.layers}
              <span>레이어</span>
              <span class="layer-count-pill" id="layerCountPill">0</span>
            </div>
            <button type="button" id="closeLayersBtn" aria-label="레이어 패널 닫기">${icons.close}</button>
          </div>
          <div class="layers-controls-bar">
            <select class="blend-select" id="layerBlendSelect" aria-label="블렌드 모드"></select>
            <div class="layer-opacity-box" title="레이어 불투명도">
              <input type="range" id="layerOpacityRange" min="5" max="100" step="5" value="100" />
              <span class="tabular" id="layerOpacityReadout">100%</span>
            </div>
          </div>
          <div class="layers-list" id="layersList"></div>
          <div class="layers-footer">
            <div class="layers-footer-group">
              <button type="button" id="layerUpBtn" title="레이어 위로">${icons.arrowUp}</button>
              <button type="button" id="layerDownBtn" title="레이어 아래로">${icons.arrowDown}</button>
            </div>
            <div class="layers-footer-group">
              <button type="button" id="layerAddFrameBtn" title="새 씬 프레임 레이어 추가">${icons.frame}</button>
              <button type="button" id="layerDupBtn" title="선택 레이어 복제">${icons.copy}</button>
              <button type="button" id="layerDelBtn" title="선택 레이어 삭제">${icons.trash}</button>
            </div>
          </div>
        </aside>

        <aside class="inspector-panel" id="inspectorPanel">
          <div class="panel-head">
            <div class="panel-head-left">
              ${icons.inspector}
              <span>속성</span>
            </div>
            <button type="button" id="closeInspectorBtn" aria-label="속성 닫기">${icons.close}</button>
          </div>
          <div class="inspector-body" id="inspectorBody"></div>
        </aside>

        <div class="bottom-left">
          <div class="island">
            <button type="button" class="primary-add-btn" id="addMediaBtn">${icons.media}<span>미디어 추가</span></button>
            <button type="button" id="addDrawingNoteBtn" title="전문 드로잉 노트 새로 만들기">${icons.sketchNote}<span>드로잉 노트</span></button>
            <span class="divider"></span>
            <button type="button" id="undoBtn" title="실행 취소 (Ctrl+Z)">${icons.undo}</button>
            <button type="button" id="redoBtn" title="다시 실행 (Ctrl+Shift+Z)">${icons.redo}</button>
          </div>
        </div>

        <div class="bottom-right">
          <div class="minimap-wrap open" id="minimapWrap" title="클릭하여 캔버스 이동">
            <canvas class="minimap-canvas" id="minimapCanvas"></canvas>
          </div>
          <div class="island">
            <button type="button" id="zoomOutBtn" title="축소">${icons.minus}</button>
            <button type="button" class="zoom-readout" id="zoomResetBtn" title="100%로 초기화">100%</button>
            <button type="button" id="zoomInBtn" title="확대">${icons.plus}</button>
            <span class="divider"></span>
            <button type="button" id="fitBtn" title="전체 보기 (Shift+1)">${icons.fit}</button>
            <button type="button" class="toggle-chip on" id="minimapToggleBtn" title="미니맵 토글 (M)">${icons.map}</button>
          </div>
        </div>

        <div class="drop-veil" id="dropVeil">
          <div class="drop-veil-card">여기에 놓아 이미지, GIF, 동영상 또는 .norns 파일을 불러오세요</div>
        </div>

        <div class="toast-stack" id="toastStack"></div>
      </div>
    `;

    this.workspaceEl = this.q("#workspace");
    this.viewportEl = this.q("#viewport");
    this.gridCanvas = this.q("#gridCanvas");
    this.worldEl = this.q("#world");
    this.edgesSvg = this.q("#edgesSvg");
    this.nodesLayer = this.q("#nodesLayer");
    this.strokesSvg = this.q("#strokesSvg");
    this.guidesSvg = this.q("#guidesSvg");
    this.marqueeEl = this.q("#marquee");
    this.emptyGuideEl = this.q("#emptyGuide");
    this.dropVeilEl = this.q("#dropVeil");
    this.toastStackEl = this.q("#toastStack");
    this.contextMenuEl = this.q("#contextMenu");
    this.themeMenuEl = this.q("#themeMenu");

    this.titleInput = this.q("#boardTitle");
    this.dirtyDotEl = this.q("#dirtyDot");
    this.fileMenuEl = this.q("#fileMenu");
    this.toolRailSlotEl = this.q("#toolRailSlot");
    this.toolRailEl = this.q("#toolRail");
    this.selectModeBtn = this.q("#selectModeBtn");
    this.subBarEl = this.q("#subBar");
    this.pinBtn = this.q("#pinBtn");
    this.lightDarkBtn = this.q("#lightDarkBtn");
    this.viewerModeBtn = this.q("#viewerModeBtn");
    this.winMaxBtn = this.q("#winMaxBtn");
    this.viewerHudEl = this.q("#viewerHud");
    this.viewerPinBtn = this.q("#viewerPinBtn");
    this.viewerOpacityRange = this.q("#viewerOpacityRange");
    this.viewerOpacityVal = this.q("#viewerOpacityVal");
    this.smartSnapBtn = this.q("#smartSnapBtn");
    this.gridSnapBtn = this.q("#gridSnapBtn");
    this.layersToggleBtn = this.q("#layersToggleBtn");
    this.inspectorToggleBtn = this.q("#inspectorToggleBtn");
    this.undoBtn = this.q("#undoBtn");
    this.redoBtn = this.q("#redoBtn");
    this.zoomReadoutEl = this.q("#zoomResetBtn");

    this.layersPanelEl = this.q("#layersPanel");
    this.layersEls = {
      countEl: this.q("#layerCountPill"),
      blendSelect: this.q("#layerBlendSelect"),
      opacityRange: this.q("#layerOpacityRange"),
      opacityReadout: this.q("#layerOpacityReadout"),
      listEl: this.q("#layersList"),
      btnUp: this.q("#layerUpBtn"),
      btnDown: this.q("#layerDownBtn"),
      btnDup: this.q("#layerDupBtn"),
      btnDel: this.q("#layerDelBtn"),
    };
    populateBlendModeOptions(this.layersEls.blendSelect);

    this.inspectorPanelEl = this.q("#inspectorPanel");
    this.inspectorBodyEl = this.q("#inspectorBody");
    this.minimapWrapEl = this.q("#minimapWrap");
    this.minimapCanvas = this.q("#minimapCanvas");
  }

  private q<T extends Element>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) throw new Error(`Missing element: ${selector}`);
    return el;
  }

  // =========================================================================
  // Event Binding
  // =========================================================================

  private bindEvents(): void {
    // Top file menu
    this.q<HTMLButtonElement>("#fileMenuBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      this.closeContextMenu();
      this.setThemeMenu(false);
      this.setFileMenu(!this.fileMenuOpen);
    });
    this.fileMenuEl.addEventListener("click", (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-fcmd]");
      if (!btn) return;
      const cmd = btn.dataset.fcmd;
      this.setFileMenu(false);
      if (cmd === "new") void this.cmdNewBoard();
      else if (cmd === "open") void this.cmdOpenBoard();
      else if (cmd === "save") void this.cmdSaveBoard(false);
      else if (cmd === "saveAs") void this.cmdSaveBoard(true);
      else if (cmd === "import") void this.cmdPickMedia();
      else if (cmd === "exportPng") this.openExportModal();
      else if (cmd === "toggleViewerMode") void this.setViewerMode(!this.viewerMode);
      else if (cmd === "toggleGridVis") {
        this.doc.snap.showGrid = !this.doc.snap.showGrid;
        this.drawGrid();
        this.markDirty();
      } else if (cmd === "toggleAlwaysOnTop") {
        void this.toggleAlwaysOnTop();
      } else if (cmd === "settings") {
        this.openSettings("general");
      } else if (cmd === "checkUpdates") {
        void this.checkForUpdates(false);
      }
    });

    // Global dismiss for menus + dismiss initial empty guide on first click anywhere
    window.addEventListener("pointerdown", (e) => {
      const target = e.target as Node;
      if (!this.emptyGuideDismissed) {
        this.emptyGuideDismissed = true;
        this.updateEmptyState();
      }
      if (this.fileMenuOpen && !this.fileMenuEl.contains(target)) {
        this.setFileMenu(false);
      }
      if (this.contextMenuEl.classList.contains("open") && !this.contextMenuEl.contains(target)) {
        this.closeContextMenu();
      }
      const themeBtn = this.q<HTMLButtonElement>("#themeBtn");
      if (this.themeMenuOpen && !this.themeMenuEl.contains(target) && !themeBtn.contains(target)) {
        this.setThemeMenu(false);
      }
    });

    // Suppress native Microsoft Edge browser context menu everywhere except editable text fields
    window.addEventListener("contextmenu", (e) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest('input[type="text"], textarea, [contenteditable="true"], [contenteditable="plaintext-only"]')) {
        return;
      }
      e.preventDefault();
    });

    // Subscribe to locale and settings changes for instant live updates
    onLocaleChange(() => {
      this.applyLocaleAndShortcuts();
      this.renderSubBar();
      this.renderLayers();
      this.refreshInspector();
    });
    onSettingsChange((s) => {
      this.applyToolbarDock(s.toolbarDock);
      this.applyLocaleAndShortcuts();
    });

    // Interface color theme & Light/Dark quick switch
    this.lightDarkBtn.addEventListener("click", () => {
      const nowLight = toggleLightDark();
      this.toast(nowLight ? t("toastLightMode") : t("toastDarkMode"));
    });
    this.q<HTMLButtonElement>("#themeBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      this.setFileMenu(false);
      this.closeContextMenu();
      this.setThemeMenu(!this.themeMenuOpen);
    });
    onThemeChange((t) => {
      if (!this.drawColorCustomized) this.drawColor = t.ink;
      if (!this.shapeStrokeCustomized) this.shapeStroke = t.accent;
      this.lightDarkBtn.innerHTML = isLightTheme(t) ? icons.moon : icons.sun;
      this.drawGrid();
      this.drawMinimap();
      this.renderGuides();
      this.renderEdges();
      this.renderSubBar();
    });

    // Integrated Window Controls (-, □, X) & drag/double-click maximize
    this.q("#winMinBtn").addEventListener("click", () => void minimizeWindow());
    this.winMaxBtn.addEventListener("click", async () => {
      this.syncWindowMaximized(await toggleMaximizeWindow());
    });
    this.q("#winCloseBtn").addEventListener("click", () => void closeWindow());

    const topBarEl = this.q<HTMLElement>("#topBar");
    topBarEl.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement;
      if (target.closest("button, input, select, textarea, nav, .win-controls")) return;
      if (e.detail === 2) {
        void toggleMaximizeWindow().then((m) => this.syncWindowMaximized(m));
      } else {
        void startWindowDragging();
      }
    });

    // Viewer Mode button & minimal Viewer HUD controls
    this.viewerModeBtn.addEventListener("click", () => void this.setViewerMode(true));
    this.q("#viewerExitBtn").addEventListener("click", () => void this.setViewerMode(false));
    this.viewerPinBtn.addEventListener("click", () => void this.toggleAlwaysOnTop());
    this.q("#viewerFitBtn").addEventListener("click", () => this.fitToContent());
    this.q("#viewerMinBtn").addEventListener("click", () => void minimizeWindow());
    this.q("#viewerCloseBtn").addEventListener("click", () => void closeWindow());

    this.q<HTMLElement>("#viewerDragGrip").addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      if (e.detail === 2) {
        void toggleMaximizeWindow().then((m) => this.syncWindowMaximized(m));
      } else {
        void startWindowDragging();
      }
    });

    this.viewerOpacityRange.addEventListener("pointerdown", () => {
      this.viewerHudEl.classList.add("is-adjusting");
    });
    const finishOpacityAdjust = () => this.viewerHudEl.classList.remove("is-adjusting");
    window.addEventListener("pointerup", finishOpacityAdjust);
    this.viewerOpacityRange.addEventListener("input", () => {
      const pct = Number(this.viewerOpacityRange.value);
      this.viewerOpacity = Math.max(0.25, Math.min(1, pct / 100));
      this.viewerOpacityVal.textContent = `${pct}%`;
      void setWindowOpacity(this.viewerOpacity);
    });

    // Title input
    this.titleInput.addEventListener("change", () => {
      const clean = this.titleInput.value.trim() || "Untitled Board";
      this.doc.title = clean;
      this.titleInput.value = clean;
      this.markDirty();
      this.updateWindowChrome();
    });
    this.titleInput.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") this.titleInput.blur();
    });

    this.q("#quickSaveBtn").addEventListener("click", () => void this.cmdSaveBoard(false));

    // Tool rail click
    this.toolRailEl.addEventListener("click", (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-tool]");
      if (!btn) return;
      if (btn === this.selectModeBtn) {
        this.setTool(this.selectionVariant);
      } else {
        this.setTool(btn.dataset.tool as ToolKind);
      }
    });

    // Right-click on merged Select / Lasso button -> Photoshop-style sub-tool menu!
    this.selectModeBtn.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const s = getSettings().shortcuts;
      const rect = this.selectModeBtn.getBoundingClientRect();
      this.openContextMenu(rect.left, rect.bottom + 6, [
        {
          label: t("rectSelect"),
          icon: icons.select,
          shortcut: formatKeyBadge(s.select),
          active: this.selectionVariant === "select",
          action: () => this.setTool("select"),
        },
        {
          label: t("lassoSelect"),
          icon: icons.lasso,
          shortcut: formatKeyBadge(s.lasso),
          active: this.selectionVariant === "lasso",
          action: () => this.setTool("lasso"),
        },
      ]);
    });

    // Right-click anywhere else on tool rail -> quick dock N/S/W/E menu!
    this.toolRailEl.addEventListener("contextmenu", (e) => {
      if ((e.target as HTMLElement).closest("#selectModeBtn")) return;
      e.preventDefault();
      e.stopPropagation();
      const curDock = getSettings().toolbarDock;
      const pick = (d: ToolbarDock, lbl: string) => {
        updateSettings({ toolbarDock: d });
        this.toast(t("toastDockChanged", { dir: lbl }));
      };
      this.openContextMenu(e.clientX, e.clientY, [
        { label: t("dockTop"), active: curDock === "north", action: () => pick("north", t("dockNorth")) },
        { label: t("dockBottom"), active: curDock === "south", action: () => pick("south", t("dockSouth")) },
        { label: t("dockLeft"), active: curDock === "west", action: () => pick("west", t("dockWest")) },
        { label: t("dockRight"), active: curDock === "east", action: () => pick("east", t("dockEast")) },
      ]);
    });

    // Pin (Always on Top) & Snap & Panels
    this.pinBtn.addEventListener("click", () => void this.toggleAlwaysOnTop());
    this.smartSnapBtn.addEventListener("click", () => {
      this.doc.snap.smartEnabled = !this.doc.snap.smartEnabled;
      this.syncChromeControls();
      this.toast(this.doc.snap.smartEnabled ? "자석 정렬 스냅 켜짐" : "자석 정렬 스냅 꺼짐");
    });
    this.gridSnapBtn.addEventListener("click", () => {
      this.doc.snap.gridEnabled = !this.doc.snap.gridEnabled;
      this.syncChromeControls();
      this.toast(
        this.doc.snap.gridEnabled
          ? `그리드 스냅 켜짐 (${this.doc.snap.gridSize}px)`
          : "그리드 스냅 꺼짐",
      );
    });
    this.layersToggleBtn.addEventListener("click", () => this.toggleLayers());
    this.q("#closeLayersBtn").addEventListener("click", () => this.toggleLayers(false));
    this.inspectorToggleBtn.addEventListener("click", () => this.toggleInspector());
    this.q("#closeInspectorBtn").addEventListener("click", () => this.toggleInspector(false));

    // Layers Panel controls
    this.layersEls.blendSelect.addEventListener("change", () => {
      this.applyBlendModeToSelected(this.layersEls.blendSelect.value as BlendMode);
    });
    this.layersEls.opacityRange.addEventListener("input", () => {
      const val = Number(this.layersEls.opacityRange.value) / 100;
      this.layersEls.opacityReadout.textContent = `${Math.round(val * 100)}%`;
      this.applyLayerOpacityToSelected(val, false);
    });
    this.layersEls.opacityRange.addEventListener("change", () => {
      const val = Number(this.layersEls.opacityRange.value) / 100;
      this.applyLayerOpacityToSelected(val, true);
    });
    this.layersEls.btnUp.addEventListener("click", () => this.stepSelectedLayerOrder("up"));
    this.layersEls.btnDown.addEventListener("click", () => this.stepSelectedLayerOrder("down"));
    this.q("#layerAddFrameBtn").addEventListener("click", () => this.createFrameAtViewportCenter());
    this.layersEls.btnDup.addEventListener("click", () => this.duplicateSelected());
    this.layersEls.btnDel.addEventListener("click", () => this.deleteSelected());

    // Bottom actions
    this.q("#addMediaBtn").addEventListener("click", () => void this.cmdPickMedia());
    this.q("#addDrawingNoteBtn").addEventListener("click", () => {
      const center = this.screenToWorld(window.innerWidth / 2, window.innerHeight / 2);
      this.openNewDrawingNoteAt(center.x, center.y);
    });
    this.undoBtn.addEventListener("click", () => this.cmdUndo());
    this.redoBtn.addEventListener("click", () => this.cmdRedo());
    this.q("#zoomOutBtn").addEventListener("click", () => this.zoomBy(1 / 1.2));
    this.q("#zoomInBtn").addEventListener("click", () => this.zoomBy(1.2));
    this.q("#zoomResetBtn").addEventListener("click", () =>
      this.animateCameraTo(this.doc.camera.x, this.doc.camera.y, 1),
    );
    this.q("#fitBtn").addEventListener("click", () => this.fitToContent());
    this.q("#minimapToggleBtn").addEventListener("click", () => {
      this.minimapOpen = !this.minimapOpen;
      this.minimapWrapEl.classList.toggle("open", this.minimapOpen);
      this.q("#minimapToggleBtn").classList.toggle("on", this.minimapOpen);
      if (this.minimapOpen) this.drawMinimap();
    });

    this.minimapWrapEl.addEventListener("pointerdown", (e) => this.handleMinimapPointer(e));

    // Viewport interactions
    this.viewportEl.addEventListener("pointerdown", (e) => this.onViewportPointerDown(e));
    this.viewportEl.addEventListener("wheel", (e) => this.onViewportWheel(e), { passive: false });
    this.viewportEl.addEventListener("contextmenu", (e) => e.preventDefault());
    this.viewportEl.addEventListener("pointermove", (e) => {
      const vidNode = (e.target as HTMLElement | null)?.closest<HTMLElement>(".node.kind-video");
      this.hoveredVideoNodeId = vidNode?.dataset.nodeId ?? null;
    });
    this.viewportEl.addEventListener("dblclick", (e) => {
      if (!this.viewerMode) return;
      const nodeEl = (e.target as HTMLElement | null)?.closest<HTMLElement>(".node");
      if (!nodeEl?.dataset.nodeId) return;
      const node = this.doc.nodes.find((n) => n.id === nodeEl.dataset.nodeId);
      if (
        node &&
        (node.data.kind === "image" ||
          node.data.kind === "gif" ||
          node.data.kind === "video" ||
          node.data.kind === "drawing")
      ) {
        openMediaLightbox(node);
      }
    });

    // Browser HTML5 drag/drop fallback
    window.addEventListener("dragover", (e) => {
      if (e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        this.dropVeilEl.classList.add("active");
      }
    });
    window.addEventListener("dragleave", (e) => {
      if (e.relatedTarget === null) this.dropVeilEl.classList.remove("active");
    });
    window.addEventListener("drop", (e) => {
      e.preventDefault();
      this.dropVeilEl.classList.remove("active");
      if ("__TAURI_INTERNALS__" in window) return;
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length > 0) {
        void this.handleBrowserDroppedFiles(files, e.clientX, e.clientY);
      }
    });

    // Clipboard image paste
    window.addEventListener("paste", (e) => {
      if (this.isTypingInInput()) return;
      const items = Array.from(e.clipboardData?.items ?? []);
      const mediaItems = items.filter(
        (it) => it.kind === "file" && (it.type.startsWith("image/") || it.type.startsWith("video/")),
      );
      if (mediaItems.length > 0) {
        e.preventDefault();
        void this.handlePastedMedia(mediaItems);
      }
    });

    window.addEventListener("keydown", (e) => this.onKeyDown(e));
    window.addEventListener("keyup", (e) => this.onKeyUp(e));
    // Only use beforeunload in browser preview; Tauri handles unsaved exit via our comic modal (no Edge popup!)
    if (!isTauriRuntime()) {
      window.addEventListener("beforeunload", (e) => {
        if (this.dirty) {
          e.preventDefault();
          e.returnValue = "";
        }
      });
    }
    window.addEventListener("resize", () => {
      this.drawGrid();
      this.drawMinimap();
    });
  }

  // =========================================================================
  // Context Menu, Always-on-Top, Window Chrome & Viewer Mode
  // =========================================================================

  private syncWindowMaximized(maximized: boolean): void {
    this.workspaceEl.classList.toggle("is-maximized", maximized);
    this.winMaxBtn.innerHTML = maximized ? icons.winRestore : icons.winMax;
    this.winMaxBtn.title = maximized ? t("restore") : t("maximize");
  }

  private applyToolbarDock(dock: ToolbarDock): void {
    this.workspaceEl.classList.remove("dock-north", "dock-south", "dock-west", "dock-east");
    this.workspaceEl.classList.add(`dock-${dock}`);
    const vertical = dock === "west" || dock === "east";
    this.toolRailEl.classList.toggle("is-vertical", vertical);
    if (dock === "north") {
      if (this.toolRailEl.parentElement !== this.toolRailSlotEl) {
        this.toolRailSlotEl.appendChild(this.toolRailEl);
      }
    } else if (this.toolRailEl.parentElement !== this.workspaceEl) {
      this.workspaceEl.appendChild(this.toolRailEl);
    }
    this.toolRailEl.dispatchEvent(new Event("norns-seg-relayout"));
  }

  private applyLocaleAndShortcuts(): void {
    const s = getSettings().shortcuts;
    const setBtn = (selector: string, icon: string, label: string, key?: string, title?: string) => {
      const btn = this.root.querySelector<HTMLElement>(selector);
      if (!btn) return;
      btn.innerHTML = `${icon}<span>${label}</span>${key ? `<span class="kbd-hint">${key}</span>` : ""}`;
      if (title) btn.title = title;
    };

    // File menu & Top bar labels
    this.q<HTMLElement>("#fileMenuBtn").title = t("fileMenu");
    this.titleInput.setAttribute("aria-label", t("boardName"));
    this.dirtyDotEl.title = t("unsavedChanges");
    setBtn("#quickSaveBtn", icons.save, t("save"), undefined, `${t("save")} (Ctrl+S)`);

    // Tool rail with live custom shortcuts
    const selIsLasso = this.selectionVariant === "lasso";
    setBtn(
      "#selectModeBtn",
      selIsLasso ? icons.lasso : icons.select,
      selIsLasso ? t("toolLasso") : t("toolSelect"),
      formatKeyBadge(selIsLasso ? s.lasso : s.select),
      `${t("toolSelect")} (${formatKeyBadge(s.select)}) / ${t("toolLasso")} (${formatKeyBadge(s.lasso)})`,
    );
    setBtn('#toolRail button[data-tool="draw"]', icons.draw, t("toolDraw"), formatKeyBadge(s.draw), `${t("toolDraw")} (${formatKeyBadge(s.draw)})`);
    setBtn('#toolRail button[data-tool="eraser"]', icons.eraser, t("toolEraser"), formatKeyBadge(s.eraser), `${t("toolEraser")} (${formatKeyBadge(s.eraser)})`);
    setBtn('#toolRail button[data-tool="textbox"]', icons.text, t("toolText"), formatKeyBadge(s.textbox), `${t("toolText")} (${formatKeyBadge(s.textbox)})`);
    setBtn('#toolRail button[data-tool="text"]', icons.memo, t("toolMemo"), formatKeyBadge(s.memo), `${t("toolMemo")} (${formatKeyBadge(s.memo)})`);
    setBtn('#toolRail button[data-tool="shape"]', icons.shape, t("toolShape"), formatKeyBadge(s.shape), `${t("toolShape")} (${formatKeyBadge(s.shape)})`);
    setBtn('#toolRail button[data-tool="frame"]', icons.frame, t("toolFrame"), formatKeyBadge(s.frame), `${t("toolFrame")} (${formatKeyBadge(s.frame)})`);

    // Right top-bar buttons
    setBtn("#smartSnapBtn", icons.snap, t("snap"), undefined, `${t("snap")} (${formatKeyBadge(s.smartSnap)})`);
    setBtn("#gridSnapBtn", icons.grid, t("grid"), undefined, `${t("grid")} (${formatKeyBadge(s.gridSnap)})`);
    setBtn("#layersToggleBtn", icons.layers, t("layers"), undefined, `${t("layers")} (${formatKeyBadge(s.layers)})`);
    setBtn("#inspectorToggleBtn", icons.inspector, t("inspector"), undefined, `${t("inspector")} (${formatKeyBadge(s.inspector)})`);
    setBtn("#viewerModeBtn", icons.viewerMode, t("viewer"), undefined, `${t("toggleViewerMode")} (${formatKeyBadge(s.viewerMode)})`);
    this.lightDarkBtn.title = t("themeToggle");
    this.q<HTMLElement>("#themeBtn").title = t("tabTheme");
    this.q<HTMLElement>("#winMinBtn").title = t("minimize");
    this.q<HTMLElement>("#winCloseBtn").title = t("close");

    // Viewer HUD labels
    this.q<HTMLElement>("#viewerGripLabel").textContent = t("viewerLabel");
    this.q<HTMLElement>("#viewerDragGrip").title = t("viewerDragTitle");
    this.q<HTMLElement>("#viewerExitLabel").textContent = t("editMode");
    this.q<HTMLElement>("#viewerExitBtn").title = `${t("exitViewerTitle")} (${formatKeyBadge(s.viewerMode)})`;
    this.q<HTMLElement>("#viewerFitBtn").title = `${t("fitContent")} (Shift+1)`;
    this.q<HTMLElement>("#viewerMinBtn").title = t("minimize");
    this.q<HTMLElement>("#viewerCloseBtn").title = t("close");
    this.syncAlwaysOnTopUI();

    // File menu localized labels
    this.fileMenuEl.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
      const k = el.dataset.i18n as Parameters<typeof t>[0];
      el.textContent = t(k);
    });
    const fmViewerKey = this.root.querySelector<HTMLElement>("#fmViewerKey");
    if (fmViewerKey) fmViewerKey.textContent = formatKeyBadge(s.viewerMode);

    // Panels & Bottom HUD
    const layersHeadSpan = this.layersPanelEl.querySelector<HTMLElement>(".panel-head-left > span");
    if (layersHeadSpan) layersHeadSpan.textContent = t("layers");
    const inspHeadSpan = this.inspectorPanelEl.querySelector<HTMLElement>(".panel-head-left > span");
    if (inspHeadSpan) inspHeadSpan.textContent = t("inspector");
    setBtn("#addMediaBtn", icons.media, t("addMedia"));
    setBtn("#addDrawingNoteBtn", icons.sketchNote, t("addDrawingNote"));
    this.undoBtn.title = `${t("undo")} (Ctrl+Z)`;
    this.redoBtn.title = `${t("redo")} (Ctrl+Shift+Z)`;
    this.q<HTMLElement>("#zoomOutBtn").title = t("zoomOut");
    this.q<HTMLElement>("#zoomInBtn").title = t("zoomIn");
    this.q<HTMLElement>("#zoomResetBtn").title = t("zoomReset");
    this.q<HTMLElement>("#fitBtn").title = `${t("fitContent")} (Shift+1)`;
    this.q<HTMLElement>("#minimapToggleBtn").title = `${t("minimapToggle")} (${formatKeyBadge(s.minimap)})`;
    this.minimapWrapEl.title = t("minimapClickHint");
    this.dropVeilEl.querySelector(".drop-veil-card")!.textContent = t("dropVeilText");

    // Empty guide
    this.q<HTMLElement>("#emptyGuideTitle").textContent = t("emptyTitle");
    this.q<HTMLElement>("#emptyGuideDesc").textContent = t("emptyDesc");
    this.q<HTMLElement>("#emptyDismissHint").textContent = t("emptyKeyDismiss");
    this.q<HTMLElement>("#emptyGuideKeys").innerHTML = `
      <span><b>${t("emptyKeyDrag")}</b> ${t("emptyKeyDragDesc")}</span>
      <span><b>${t("emptyKeyRight")}</b> ${t("emptyKeyRightDesc")}</span>
      <span><b>${formatKeyBadge(s.videoPrevFrame)} / ${formatKeyBadge(s.videoNextFrame)}</b> ${t("emptyKeyArrowDesc")}</span>
      <span><b>${formatKeyBadge(s.viewerMode)}</b> ${t("emptyKeyTabDesc")}</span>
      <span><b>${formatKeyBadge(s.textbox)} / ${formatKeyBadge(s.memo)}</b> ${t("emptyKeyTNDesc")}</span>
      <span><b>Ctrl+,</b> ${t("settings")}</span>
    `;
  }

  private openSettings(initialTab: SettingsTab = "general"): void {
    this.setFileMenu(false);
    this.setThemeMenu(false);
    this.closeContextMenu();
    openSettingsModal({
      initialTab,
      appVersion: this.appVersion,
      onCheckUpdates: () => this.checkForUpdates(false),
      onPreviewUpdatePopup: () => this.openPreviewUpdateModal(),
      onToast: (m) => this.toast(m),
    });
  }

  private openPreviewUpdateModal(): void {
    openUpdateModal({
      preview: true,
      info: {
        hasUpdate: true,
        currentVersion: this.appVersion,
        latestVersion: "1.1.0",
        releaseName: "Norns v1.1.0",
        releaseNotes: [
          "### What's New",
          "- Faster multi-video frame scrubbing and smoother magnetic port snapping",
          "- Improved Webtoon Light & Studio Gray comic contrast",
          "- Added 4-direction dockable toolbar & custom shortcut presets",
        ].join("\n"),
        htmlUrl: getSettings().githubRepo
          ? `https://github.com/${getSettings().githubRepo}/releases`
          : "https://github.com",
        publishedAt: new Date().toISOString(),
        downloadUrl: null,
        assetName: "Norns_1.1.0_x64-setup.exe",
      },
      onToast: (m) => this.toast(m),
    });
  }

  private async checkForUpdates(silent: boolean): Promise<void> {
    const s = getSettings();
    if (!s.githubRepo) {
      if (!silent) this.toast(t("updateNoRepo"));
      return;
    }
    try {
      const info = await checkGithubUpdate(s.githubRepo);
      if (info.hasUpdate) {
        if (silent && info.latestVersion === s.skippedUpdateVersion) return;
        openUpdateModal({ info, onToast: (m) => this.toast(m) });
      } else if (!silent) {
        this.toast(t("updateUpToDate", { cur: info.currentVersion }));
      }
    } catch (err) {
      if (!silent) this.toast(t("updateCheckFailed", { err: String(err) }));
    }
  }

  private async setViewerMode(enabled: boolean): Promise<void> {
    if (this.viewerMode === enabled) return;
    this.viewerMode = enabled;
    this.finishActiveMemoEditIfOutside(null);
    this.setFileMenu(false);
    this.setThemeMenu(false);
    this.closeContextMenu();
    this.workspaceEl.classList.toggle("is-viewer-mode", enabled);

    if (enabled) {
      const pct = Math.round(this.viewerOpacity * 100);
      this.viewerOpacityRange.value = String(pct);
      this.viewerOpacityVal.textContent = `${pct}%`;
      this.syncAlwaysOnTopUI();
      await setWindowOpacity(this.viewerOpacity);
      this.toast("뷰어 모드 (Tab 키로 편집 모드 복귀)");
    } else {
      await setWindowOpacity(1);
    }
    this.drawGrid();
    this.drawMinimap();
  }

  private syncAlwaysOnTopUI(): void {
    this.pinBtn.classList.toggle("on", this.alwaysOnTop);
    this.pinBtn.innerHTML = icons.pin;
    this.pinBtn.title = this.alwaysOnTop ? t("alwaysOnTopOff") : t("alwaysOnTop");
    this.viewerPinBtn.classList.toggle("on", this.alwaysOnTop);
    this.viewerPinBtn.innerHTML = this.alwaysOnTop
      ? `${icons.pin}<span>${t("pinned")}</span>`
      : `${icons.pin}<span>${t("topPin")}</span>`;
  }

  private async toggleAlwaysOnTop(): Promise<void> {
    this.alwaysOnTop = await setAlwaysOnTop(!this.alwaysOnTop);
    this.syncAlwaysOnTopUI();
    this.toast(
      this.alwaysOnTop
        ? "화면 맨위에 고정되었습니다"
        : "화면 맨위 고정이 해제되었습니다",
    );
  }

  private openContextMenu(clientX: number, clientY: number, items: ContextMenuItem[]): void {
    this.setFileMenu(false);
    this.contextMenuEl.innerHTML = "";

    for (const item of items) {
      if (item.sep) {
        const sep = document.createElement("div");
        sep.className = "cm-sep";
        this.contextMenuEl.appendChild(sep);
        continue;
      }
      const btn = document.createElement("button");
      btn.type = "button";
      if (item.active) btn.classList.add("active-item");
      if (item.danger) btn.classList.add("danger");
      btn.innerHTML = `<span class="cm-left">${item.icon ?? ""}<span>${item.label ?? ""}</span></span>${
        item.shortcut ? `<span class="cm-key">${item.shortcut}</span>` : ""
      }`;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.closeContextMenu();
        item.action?.();
      });
      this.contextMenuEl.appendChild(btn);
    }

    this.contextMenuEl.classList.add("open");
    // Clamp position safely within window viewport
    const r = this.contextMenuEl.getBoundingClientRect();
    const x = Math.min(clientX, window.innerWidth - r.width - 10);
    const y = Math.min(clientY, window.innerHeight - r.height - 10);
    this.contextMenuEl.style.left = `${Math.max(8, x)}px`;
    this.contextMenuEl.style.top = `${Math.max(8, y)}px`;
  }

  private closeContextMenu(): void {
    this.contextMenuEl.classList.remove("open");
  }

  private openNodeContextMenu(node: NodeItem, clientX: number, clientY: number): void {
    if (!this.selectedNodeIds.has(node.id)) {
      this.clearSelection();
      this.selectedNodeIds.add(node.id);
      this.selectedEdgeId = null;
      this.syncSelectionUI();
    }

    const items: ContextMenuItem[] = [];

    if (node.data.kind === "text" || node.data.kind === "textbox") {
      items.push({
        label: node.data.kind === "text" ? "메모 편집" : "텍스트 편집",
        icon: icons.edit,
        action: () => this.openMemoEditor(node.id),
      });
    }

    if (
      node.data.kind === "image" ||
      node.data.kind === "gif" ||
      node.data.kind === "video" ||
      node.data.kind === "drawing"
    ) {
      items.push({
        label: "전체화면으로 보기",
        icon: icons.fullscreen,
        action: () => openMediaLightbox(node),
      });
    }

    if (node.data.kind === "drawing") {
      items.push({
        label: "드로잉 스튜디오에서 편집",
        icon: icons.sketchNote,
        action: () => this.openExistingDrawingStudio(node.id),
      });
    }

    items.push(
      {
        label: "복제",
        icon: icons.copy,
        shortcut: "Ctrl+D",
        action: () => this.duplicateSelected(),
      },
      { sep: true },
      {
        label: "맨 앞으로 보내기",
        icon: icons.bringFront,
        action: () => this.shiftZOrder("front"),
      },
      {
        label: "맨 뒤로 보내기",
        icon: icons.sendBack,
        action: () => this.shiftZOrder("back"),
      },
    );

    if (
      node.data.kind === "image" ||
      node.data.kind === "gif" ||
      node.data.kind === "video" ||
      node.data.kind === "drawing"
    ) {
      items.push(
        { sep: true },
        {
          label: "좌우 반전 (Flip H)",
          icon: icons.flipH,
          active: node.data.flipX,
          action: () => {
            if (
              node.data.kind === "image" ||
              node.data.kind === "gif" ||
              node.data.kind === "video" ||
              node.data.kind === "drawing"
            ) {
              this.history.push(this.doc);
              node.data.flipX = !node.data.flipX;
              const dom = this.nodeDomMap.get(node.id);
              if (dom) syncNodeElement(dom, node, true);
              this.markDirty();
              this.refreshInspector();
            }
          },
        },
        {
          label: "흑백 명도 체크",
          icon: icons.eye,
          active: node.data.grayscale,
          action: () => {
            if (
              node.data.kind === "image" ||
              node.data.kind === "gif" ||
              node.data.kind === "video" ||
              node.data.kind === "drawing"
            ) {
              this.history.push(this.doc);
              node.data.grayscale = !node.data.grayscale;
              const dom = this.nodeDomMap.get(node.id);
              if (dom) syncNodeElement(dom, node, true);
              this.markDirty();
              this.refreshInspector();
            }
          },
        },
      );
    }

    const connectedEdges = this.doc.edges.filter(
      (e) => e.fromNode === node.id || e.toNode === node.id,
    );
    if (connectedEdges.length > 0) {
      items.push({
        label: `연결선 모두 끊기 (${connectedEdges.length})`,
        icon: icons.unlink,
        action: () => {
          this.history.push(this.doc);
          this.doc.edges = this.doc.edges.filter(
            (e) => e.fromNode !== node.id && e.toNode !== node.id,
          );
          this.markDirty();
          this.renderEdges();
          this.toast("연결선을 모두 끊었습니다.");
        },
      });
    }

    items.push(
      { sep: true },
      {
        label: node.locked ? "위치 잠금 해제" : "위치 잠금",
        icon: node.locked ? icons.unlock : icons.lock,
        action: () => {
          this.history.push(this.doc);
          node.locked = !node.locked;
          const dom = this.nodeDomMap.get(node.id);
          if (dom) syncNodeElement(dom, node, true);
          this.markDirty();
          this.renderLayers();
          this.refreshInspector();
        },
      },
      {
        label: "레이어 숨기기",
        icon: icons.eyeOff,
        action: () => {
          this.history.push(this.doc);
          node.visible = false;
          this.selectedNodeIds.delete(node.id);
          const dom = this.nodeDomMap.get(node.id);
          if (dom) syncNodeElement(dom, node, false);
          this.markDirty();
          this.renderEdges();
          this.renderLayers();
          this.refreshInspector();
          this.drawMinimap();
        },
      },
      { sep: true },
      {
        label: this.alwaysOnTop ? "화면 맨위 고정 해제" : "화면 맨위에 표시",
        icon: this.alwaysOnTop ? icons.pinOff : icons.pin,
        active: this.alwaysOnTop,
        action: () => void this.toggleAlwaysOnTop(),
      },
      { sep: true },
      {
        label: "삭제",
        icon: icons.trash,
        shortcut: "Del",
        danger: true,
        action: () => this.deleteSelected(),
      },
    );

    this.openContextMenu(clientX, clientY, items);
  }

  private openCanvasContextMenu(clientX: number, clientY: number): void {
    const pt = this.screenToWorld(clientX, clientY);
    this.openContextMenu(clientX, clientY, [
      {
        label: "미디어 불러오기...",
        icon: icons.media,
        shortcut: "Ctrl+I",
        action: () => void this.cmdPickMedia(),
      },
      {
        label: "여기에 텍스트 추가",
        icon: icons.text,
        shortcut: "T",
        action: () => this.createTextBoxAt(pt.x, pt.y),
      },
      {
        label: "여기에 마크다운 메모 추가",
        icon: icons.memo,
        shortcut: "N",
        action: () => this.createTextNodeAt(pt.x, pt.y),
      },
      {
        label: "여기에 드로잉 노트 만들기",
        icon: icons.sketchNote,
        action: () => this.openNewDrawingNoteAt(pt.x, pt.y),
      },
      {
        label: "여기에 씬 프레임 추가",
        icon: icons.frame,
        action: () => this.createFrameAt(pt.x - 260, pt.y - 160),
      },
      {
        label: "여기에 도형 추가",
        icon: icons.shape,
        action: () => this.createShapeAt(pt.x - 90, pt.y - 60),
      },
      { sep: true },
      {
        label: "전체 보기 (Fit)",
        icon: icons.fit,
        shortcut: "Shift+1",
        action: () => this.fitToContent(),
      },
      {
        label: "100% 확대 초기화",
        shortcut: "Ctrl+0",
        action: () => this.animateCameraTo(this.doc.camera.x, this.doc.camera.y, 1),
      },
      { sep: true },
      {
        label: this.viewerMode ? "편집 모드로 복귀" : "뷰어 모드로 보기",
        icon: this.viewerMode ? icons.exitViewer : icons.viewerMode,
        shortcut: "Tab",
        active: this.viewerMode,
        action: () => void this.setViewerMode(!this.viewerMode),
      },
      {
        label: this.alwaysOnTop ? "화면 맨위 고정 해제" : "화면 맨위에 표시",
        icon: this.alwaysOnTop ? icons.pinOff : icons.pin,
        active: this.alwaysOnTop,
        action: () => void this.toggleAlwaysOnTop(),
      },
    ]);
  }

  private openViewerContextMenu(clientX: number, clientY: number): void {
    this.openContextMenu(clientX, clientY, [
      {
        label: "편집 모드로 복귀",
        icon: icons.exitViewer,
        shortcut: "Tab",
        action: () => void this.setViewerMode(false),
      },
      { sep: true },
      {
        label: "전체 보기 (Fit)",
        icon: icons.fit,
        shortcut: "Shift+1",
        action: () => this.fitToContent(),
      },
      {
        label: "100% 확대 초기화",
        shortcut: "Ctrl+0",
        action: () => this.animateCameraTo(this.doc.camera.x, this.doc.camera.y, 1),
      },
      { sep: true },
      {
        label: this.alwaysOnTop ? "화면 맨위 고정 해제" : "화면 맨위에 표시",
        icon: this.alwaysOnTop ? icons.pinOff : icons.pin,
        active: this.alwaysOnTop,
        action: () => void this.toggleAlwaysOnTop(),
      },
      {
        label: "창 투명도 100%로 복원",
        icon: icons.opacityIcon,
        action: () => {
          this.viewerOpacity = 1;
          this.viewerOpacityRange.value = "100";
          this.viewerOpacityVal.textContent = "100%";
          void setWindowOpacity(1);
        },
      },
    ]);
  }

  private openEdgeContextMenu(edge: EdgeItem, clientX: number, clientY: number): void {
    this.clearSelection();
    this.selectedEdgeId = edge.id;
    this.syncSelectionUI();

    this.openContextMenu(clientX, clientY, [
      {
        label: "라벨 편집",
        icon: icons.edit,
        action: () => {
          void openTextPrompt({
            title: "연결선 라벨",
            initialValue: edge.label,
            placeholder: "연결선 위에 표시할 텍스트",
          }).then((next) => {
            if (next !== null) {
              this.history.push(this.doc);
              edge.label = next.trim();
              this.markDirty();
              this.renderEdges();
              this.refreshInspector();
            }
          });
        },
      },
      {
        label: edge.dashed ? "실선으로 변경" : "점선으로 변경",
        action: () => {
          this.history.push(this.doc);
          edge.dashed = !edge.dashed;
          this.markDirty();
          this.renderEdges();
          this.refreshInspector();
        },
      },
      { sep: true },
      {
        label: "연결 끊기",
        icon: icons.unlink,
        danger: true,
        action: () => this.deleteEdgeById(edge.id),
      },
    ]);
  }

  // =========================================================================
  // Coordinate Helpers & Camera
  // =========================================================================

  private screenToWorld(clientX: number, clientY: number): Vec2 {
    const r = this.viewportEl.getBoundingClientRect();
    return {
      x: (clientX - r.left - this.doc.camera.x) / this.doc.camera.zoom,
      y: (clientY - r.top - this.doc.camera.y) / this.doc.camera.zoom,
    };
  }

  private applyCameraTransform(): void {
    const { x, y, zoom } = this.doc.camera;
    // Use 2D translate+scale (without will-change / translate3d caching) so zoomed images stay immediately sharp
    this.worldEl.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${zoom})`;
    this.zoomReadoutEl.textContent = `${Math.round(zoom * 100)}%`;
    this.drawGrid();
    this.drawMinimap();
  }

  private zoomBy(factor: number, anchorX?: number, anchorY?: number): void {
    const r = this.viewportEl.getBoundingClientRect();
    const sx = anchorX !== undefined ? anchorX - r.left : r.width / 2;
    const sy = anchorY !== undefined ? anchorY - r.top : r.height / 2;

    const oldZoom = this.doc.camera.zoom;
    const newZoom = Math.max(0.08, Math.min(6, oldZoom * factor));
    const ratio = newZoom / oldZoom;

    this.doc.camera.x = sx - (sx - this.doc.camera.x) * ratio;
    this.doc.camera.y = sy - (sy - this.doc.camera.y) * ratio;
    this.doc.camera.zoom = newZoom;
    this.applyCameraTransform();
  }

  private animateCameraTo(targetX: number, targetY: number, targetZoom: number): void {
    cancelAnimationFrame(this.cameraAnimFrame);
    if (reduced()) {
      this.doc.camera.x = targetX;
      this.doc.camera.y = targetY;
      this.doc.camera.zoom = targetZoom;
      this.applyCameraTransform();
      return;
    }

    const startX = this.doc.camera.x;
    const startY = this.doc.camera.y;
    const startZoom = this.doc.camera.zoom;
    const t0 = performance.now();
    const duration = 300;

    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const ease = 1 - Math.pow(1 - p, 3);
      this.doc.camera.x = startX + (targetX - startX) * ease;
      this.doc.camera.y = startY + (targetY - startY) * ease;
      this.doc.camera.zoom = startZoom + (targetZoom - startZoom) * ease;
      this.applyCameraTransform();
      if (p < 1) this.cameraAnimFrame = requestAnimationFrame(step);
    };
    this.cameraAnimFrame = requestAnimationFrame(step);
  }

  private fitToContent(): void {
    const r = this.viewportEl.getBoundingClientRect();
    const visibleNodes = this.doc.nodes.filter((n) => n.visible !== false);
    if (visibleNodes.length === 0 && this.doc.strokes.length === 0) {
      this.animateCameraTo(r.width / 2, r.height / 2, 1);
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const n of visibleNodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.w);
      maxY = Math.max(maxY, n.y + n.h);
    }
    for (const s of this.doc.strokes) {
      for (const p of s.points) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
    }

    const pad = 100;
    const bw = Math.max(120, maxX - minX);
    const bh = Math.max(120, maxY - minY);
    const zoom = Math.max(
      0.1,
      Math.min(1.5, Math.min((r.width - pad * 2) / bw, (r.height - pad * 2) / bh)),
    );
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    this.animateCameraTo(r.width / 2 - cx * zoom, r.height / 2 - cy * zoom, zoom);
  }

  private focusNode(node: NodeItem): void {
    const r = this.viewportEl.getBoundingClientRect();
    const pad = 140;
    const fitZoom = Math.min(
      1.35,
      Math.max(0.35, Math.min((r.width - pad * 2) / node.w, (r.height - pad * 2) / node.h)),
    );
    const cx = node.x + node.w / 2;
    const cy = node.y + node.h / 2;
    this.animateCameraTo(r.width / 2 - cx * fitZoom, r.height / 2 - cy * fitZoom, fitZoom);
  }

  // =========================================================================
  // Pointer State Machine
  // =========================================================================

  private clearSelection(): void {
    this.selectedNodeIds.clear();
    this.selectedStrokeIds.clear();
  }

  /** Topmost drawn annotation under a world point (used by the select tool). */
  private hitStrokeAt(wx: number, wy: number): StrokeItem | null {
    const radius = 5 / Math.max(0.1, this.doc.camera.zoom);
    for (let i = this.doc.strokes.length - 1; i >= 0; i--) {
      const s = this.doc.strokes[i];
      if (hitTestStroke(s, wx, wy, radius)) return s;
    }
    return null;
  }

  private finishActiveMemoEditIfOutside(target: EventTarget | null): void {
    if (!this.editingMemoNodeId) return;
    const activeDom = this.nodeDomMap.get(this.editingMemoNodeId);
    if (activeDom && target instanceof Node && activeDom.contains(target)) {
      return;
    }
    const body = activeDom?.querySelector<HTMLElement>(".node-body");
    body?.dispatchEvent(new CustomEvent("norns-finish-memo"));
  }

  private onViewportWheel(e: WheelEvent): void {
    e.preventDefault();
    if (e.ctrlKey || !e.shiftKey) {
      const factor = Math.exp(-e.deltaY * 0.0014);
      this.zoomBy(factor, e.clientX, e.clientY);
    } else {
      this.doc.camera.x -= e.deltaX;
      this.doc.camera.y -= e.deltaY;
      this.applyCameraTransform();
    }
  }

  private onViewportPointerDown(e: PointerEvent): void {
    const wasEditing = this.editingMemoNodeId !== null;
    this.finishActiveMemoEditIfOutside(e.target);
    if (this.editingMemoNodeId) return;
    // A click that only ends text editing shouldn't also create a new text box / memo.
    if (wasEditing && e.button === 0 && (this.activeTool === "textbox" || this.activeTool === "text")) {
      return;
    }

    // Right-click: tap opens context menu, drag (>5px) pans canvas smoothly!
    if (e.button === 2) {
      e.preventDefault();
      this.handleRightClickOrPan(e);
      return;
    }

    // Middle-click or Space+drag -> immediate Pan
    if (e.button === 1 || this.spacePanning) {
      e.preventDefault();
      this.startPan(e);
      return;
    }

    if (e.button !== 0) return;

    // Viewer Mode: pure image/video inspection — left-drag pans smoothly, clicking a video selects it for arrow-key stepping
    if (this.viewerMode) {
      const vidEl = (e.target as HTMLElement | null)?.closest<HTMLElement>(".node.kind-video");
      if (vidEl?.dataset.nodeId) {
        this.activeVideoNodeId = vidEl.dataset.nodeId;
        this.clearSelection();
        this.selectedNodeIds.add(vidEl.dataset.nodeId);
        this.syncSelectionUI();
      }
      this.startPan(e);
      return;
    }

    const worldPt = this.screenToWorld(e.clientX, e.clientY);

    if (this.activeTool === "lasso") {
      this.startLassoSelection(e, worldPt);
      return;
    }
    if (this.activeTool === "draw") {
      this.startDrawingStroke(e, worldPt);
      return;
    }
    if (this.activeTool === "eraser") {
      this.startErasing(e, worldPt);
      return;
    }
    if (this.activeTool === "text") {
      this.createTextNodeAt(worldPt.x, worldPt.y);
      return;
    }
    if (this.activeTool === "textbox") {
      // Clicking an existing text box with the text tool edits it instead of making a new one.
      const hitEl = (e.target as HTMLElement).closest<HTMLElement>(".node.kind-textbox");
      const hitId = hitEl?.dataset.nodeId;
      if (hitId) {
        this.clearSelection();
        this.selectedNodeIds.add(hitId);
        this.syncSelectionUI();
        this.openMemoEditor(hitId);
        return;
      }
      e.preventDefault();
      this.createTextBoxAt(worldPt.x, worldPt.y);
      return;
    }
    if (this.activeTool === "shape" || this.activeTool === "frame") {
      this.startCreatingBox(e, this.activeTool, worldPt);
      return;
    }

    // Drawn annotations sit above nodes, so they get first pick.
    const hitStroke = this.hitStrokeAt(worldPt.x, worldPt.y);
    if (hitStroke) {
      this.selectedEdgeId = null;
      if (e.shiftKey) {
        if (this.selectedStrokeIds.has(hitStroke.id)) this.selectedStrokeIds.delete(hitStroke.id);
        else this.selectedStrokeIds.add(hitStroke.id);
        this.syncSelectionUI();
        return;
      }
      if (!this.selectedStrokeIds.has(hitStroke.id)) {
        this.clearSelection();
        this.selectedStrokeIds.add(hitStroke.id);
        this.syncSelectionUI();
      }
      this.startDraggingSelected(e, null);
      return;
    }

    const nodeEl = (e.target as HTMLElement).closest<HTMLElement>(".node");
    if (nodeEl) {
      const nodeId = nodeEl.dataset.nodeId;
      if (!nodeId) return;
      const node = this.doc.nodes.find((n) => n.id === nodeId);
      if (!node || node.visible === false) return;
      if (node.data.kind === "video") {
        this.activeVideoNodeId = node.id;
      }

      this.selectedEdgeId = null;
      if (e.shiftKey) {
        if (this.selectedNodeIds.has(nodeId)) this.selectedNodeIds.delete(nodeId);
        else this.selectedNodeIds.add(nodeId);
        this.syncSelectionUI();
        return;
      }

      if (!this.selectedNodeIds.has(nodeId)) {
        this.clearSelection();
        this.selectedNodeIds.add(nodeId);
        this.syncSelectionUI();
      }

      if (!node.locked) {
        this.startDraggingSelected(e, node);
      }
      return;
    }

    if (!e.shiftKey) {
      this.clearSelection();
      this.selectedEdgeId = null;
      this.syncSelectionUI();
    }
    this.startMarquee(e);
  }

  private handleRightClickOrPan(startEvent: PointerEvent): void {
    const sx = startEvent.clientX;
    const sy = startEvent.clientY;
    let lx = sx;
    let ly = sy;
    let dragged = false;

    const onMove = (ev: PointerEvent) => {
      if (!dragged && Math.hypot(ev.clientX - sx, ev.clientY - sy) >= 5) {
        dragged = true;
        this.viewportEl.classList.add("is-panning");
      }
      if (dragged) {
        this.doc.camera.x += ev.clientX - lx;
        this.doc.camera.y += ev.clientY - ly;
        lx = ev.clientX;
        ly = ev.clientY;
        this.applyCameraTransform();
      }
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      this.viewportEl.classList.remove("is-panning");

      if (!dragged) {
        if (this.viewerMode) {
          this.openViewerContextMenu(ev.clientX, ev.clientY);
          return;
        }
        const target = startEvent.target as HTMLElement | null;
        const nodeEl = target?.closest<HTMLElement>(".node");
        if (nodeEl?.dataset.nodeId) {
          const node = this.doc.nodes.find((n) => n.id === nodeEl.dataset.nodeId);
          if (node) {
            this.openNodeContextMenu(node, ev.clientX, ev.clientY);
            return;
          }
        }
        this.openCanvasContextMenu(ev.clientX, ev.clientY);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  private startPan(startEvent: PointerEvent): void {
    this.viewportEl.classList.add("is-panning");
    let lx = startEvent.clientX;
    let ly = startEvent.clientY;

    const onMove = (ev: PointerEvent) => {
      this.doc.camera.x += ev.clientX - lx;
      this.doc.camera.y += ev.clientY - ly;
      lx = ev.clientX;
      ly = ev.clientY;
      this.applyCameraTransform();
    };
    const onUp = () => {
      this.viewportEl.classList.remove("is-panning");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  private startLassoSelection(startEvent: PointerEvent, startPt: Vec2): void {
    const additive = startEvent.shiftKey;
    if (!additive) {
      this.clearSelection();
      this.selectedEdgeId = null;
    }
    this.draftLasso = [startPt];
    this.renderGuides();

    const onMove = (ev: PointerEvent) => {
      const w = this.screenToWorld(ev.clientX, ev.clientY);
      if (!this.draftLasso) return;
      const last = this.draftLasso[this.draftLasso.length - 1];
      if (Math.hypot(w.x - last.x, w.y - last.y) >= 4 / this.doc.camera.zoom) {
        this.draftLasso.push(w);
        this.renderGuides();
      }
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const poly = this.draftLasso;
      this.draftLasso = null;
      this.renderGuides();

      if (poly && poly.length >= 3) {
        let hitCount = 0;
        for (const n of this.doc.nodes) {
          if (n.visible === false) continue;
          if (nodeHitByLasso(n, poly)) {
            this.selectedNodeIds.add(n.id);
            hitCount++;
          }
        }
        for (const st of this.doc.strokes) {
          if (strokeHitByLasso(st, poly)) {
            this.selectedStrokeIds.add(st.id);
            hitCount++;
          }
        }
        this.syncSelectionUI();
        if (hitCount > 0) {
          this.toast(`올가미로 ${hitCount}개 항목 선택됨`);
        }
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  private startDraggingSelected(startEvent: PointerEvent, primaryNode: NodeItem | null): void {
    const movingIds = new Set<string>(this.selectedNodeIds);
    for (const id of Array.from(movingIds)) {
      const n = this.doc.nodes.find((item) => item.id === id);
      if (n && n.data.kind === "frame") {
        for (const childId of findFrameChildren(n, this.doc.nodes)) {
          const child = this.doc.nodes.find((c) => c.id === childId);
          if (child && child.visible !== false) movingIds.add(childId);
        }
      }
    }

    const movingNodes = this.doc.nodes.filter(
      (n) => movingIds.has(n.id) && !n.locked && n.visible !== false,
    );
    const movingStrokes = this.doc.strokes.filter((st) => this.selectedStrokeIds.has(st.id));
    if (movingNodes.length === 0 && movingStrokes.length === 0) return;
    const strokeStartPoints = new Map(
      movingStrokes.map((st) => [st.id, st.points.map((p) => ({ ...p }))]),
    );

    const otherNodes = this.doc.nodes.filter(
      (n) => !movingIds.has(n.id) && n.visible !== false,
    );
    const startPositions = new Map(movingNodes.map((n) => [n.id, { x: n.x, y: n.y }]));
    const startWorld = this.screenToWorld(startEvent.clientX, startEvent.clientY);

    let bx = Infinity;
    let by = Infinity;
    let bx2 = -Infinity;
    let by2 = -Infinity;
    for (const n of movingNodes) {
      bx = Math.min(bx, n.x);
      by = Math.min(by, n.y);
      bx2 = Math.max(bx2, n.x + n.w);
      by2 = Math.max(by2, n.y + n.h);
    }
    for (const st of movingStrokes) {
      const b = strokeBounds(st);
      bx = Math.min(bx, b.x);
      by = Math.min(by, b.y);
      bx2 = Math.max(bx2, b.x + b.w);
      by2 = Math.max(by2, b.y + b.h);
    }
    const bw = bx2 - bx;
    const bh = by2 - by;

    let leanHandle: ReturnType<typeof dragLean> | null = null;
    const canLean =
      primaryNode !== null &&
      movingNodes.length === 1 &&
      movingStrokes.length === 0 &&
      primaryNode.data.kind !== "frame";

    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const curWorld = this.screenToWorld(ev.clientX, ev.clientY);
      const rawDx = curWorld.x - startWorld.x;
      const rawDy = curWorld.y - startWorld.y;

      if (!moved && Math.hypot(rawDx, rawDy) < 3 / this.doc.camera.zoom) return;
      if (!moved) {
        this.history.push(this.doc);
        moved = true;
        if (canLean && primaryNode) {
          const domBody = this.nodeDomMap
            .get(primaryNode.id)
            ?.querySelector<HTMLElement>(".node-body");
          if (domBody) {
            leanHandle = dragLean(domBody);
            leanHandle.start(ev);
          }
        }
      }

      const snap = computeMoveSnap(
        { x: bx + rawDx, y: by + rawDy, w: bw, h: bh },
        otherNodes,
        this.doc.snap,
        this.doc.camera.zoom,
        ev.altKey,
      );

      const finalDx = snap.x - bx;
      const finalDy = snap.y - by;

      for (const n of movingNodes) {
        const orig = startPositions.get(n.id);
        if (!orig) continue;
        n.x = orig.x + finalDx;
        n.y = orig.y + finalDy;
        const dom = this.nodeDomMap.get(n.id);
        if (dom) syncNodeElement(dom, n, this.selectedNodeIds.has(n.id));
      }
      for (const st of movingStrokes) {
        const orig = strokeStartPoints.get(st.id);
        if (!orig) continue;
        st.points = orig.map((p) => ({ x: p.x + finalDx, y: p.y + finalDy, p: p.p }));
      }
      if (movingStrokes.length > 0) this.renderStrokes();

      leanHandle?.move(ev);
      this.activeGuides = snap.guides;
      this.renderGuides();
      this.renderEdges();
      this.drawMinimap();
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (moved) {
        leanHandle?.drop();
        this.markDirty();
        this.refreshInspector();
      }
      this.activeGuides = [];
      this.renderGuides();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  private startResize(
    nodeId: string,
    handle: ResizeHandle,
    startEvent: PointerEvent,
  ): void {
    const node = this.doc.nodes.find((n) => n.id === nodeId);
    if (!node || node.locked) return;

    this.history.push(this.doc);
    const startWorld = this.screenToWorld(startEvent.clientX, startEvent.clientY);
    const orig = { x: node.x, y: node.y, w: node.w, h: node.h };
    const aspect = orig.w / Math.max(1, orig.h);
    const isMedia =
      node.data.kind === "image" ||
      node.data.kind === "gif" ||
      node.data.kind === "video" ||
      node.data.kind === "drawing";
    const isCorner =
      handle === "nw" || handle === "ne" || handle === "sw" || handle === "se";
    const others = this.doc.nodes.filter((n) => n.id !== nodeId && n.visible !== false);

    const onMove = (ev: PointerEvent) => {
      const cur = this.screenToWorld(ev.clientX, ev.clientY);
      const dx = cur.x - startWorld.x;
      const dy = cur.y - startWorld.y;

      let nx = orig.x;
      let ny = orig.y;
      let nw = orig.w;
      let nh = orig.h;

      if (handle === "e" || handle === "ne" || handle === "se") {
        nw = Math.max(48, orig.w + dx);
      }
      if (handle === "w" || handle === "nw" || handle === "sw") {
        nw = Math.max(48, orig.w - dx);
        nx = orig.x + (orig.w - nw);
      }
      if (handle === "s" || handle === "sw" || handle === "se") {
        nh = Math.max(36, orig.h + dy);
      }
      if (handle === "n" || handle === "nw" || handle === "ne") {
        nh = Math.max(36, orig.h - dy);
        ny = orig.y + (orig.h - nh);
      }

      // Corner handles lock aspect on media by default (Shift overrides);
      // Cardinal edge handles (n/s/e/w) ALWAYS allow independent width / height resizing!
      const lockAspect = isCorner && (isMedia ? !ev.shiftKey : ev.shiftKey);
      if (lockAspect) {
        const nextH = Math.max(36, nw / aspect);
        if (handle === "nw" || handle === "ne") {
          ny = orig.y + orig.h - nextH;
        }
        nh = nextH;
      }

      const snapped = computeResizeSnap(
        { x: nx, y: ny, w: nw, h: nh },
        handle,
        others,
        this.doc.snap,
        this.doc.camera.zoom,
        ev.altKey || lockAspect,
      );

      node.x = snapped.x;
      node.y = snapped.y;
      node.w = snapped.w;
      node.h = snapped.h;
      this.activeGuides = snapped.guides;

      const dom = this.nodeDomMap.get(node.id);
      if (dom) syncNodeElement(dom, node, true);
      this.renderGuides();
      this.renderEdges();
      this.drawMinimap();
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      this.activeGuides = [];
      this.renderGuides();
      this.markDirty();
      this.refreshInspector();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  private startMarquee(startEvent: PointerEvent): void {
    const vr = this.viewportEl.getBoundingClientRect();
    const sx = startEvent.clientX - vr.left;
    const sy = startEvent.clientY - vr.top;
    const startWorld = this.screenToWorld(startEvent.clientX, startEvent.clientY);

    this.marqueeEl.style.display = "block";
    this.marqueeEl.style.left = `${sx}px`;
    this.marqueeEl.style.top = `${sy}px`;
    this.marqueeEl.style.width = "0px";
    this.marqueeEl.style.height = "0px";

    const onMove = (ev: PointerEvent) => {
      const cx = ev.clientX - vr.left;
      const cy = ev.clientY - vr.top;
      this.marqueeEl.style.left = `${Math.min(sx, cx)}px`;
      this.marqueeEl.style.top = `${Math.min(sy, cy)}px`;
      this.marqueeEl.style.width = `${Math.abs(cx - sx)}px`;
      this.marqueeEl.style.height = `${Math.abs(cy - sy)}px`;

      const curWorld = this.screenToWorld(ev.clientX, ev.clientY);
      const wx = Math.min(startWorld.x, curWorld.x);
      const wy = Math.min(startWorld.y, curWorld.y);
      const ww = Math.abs(curWorld.x - startWorld.x);
      const wh = Math.abs(curWorld.y - startWorld.y);

      if (!ev.shiftKey) this.clearSelection();
      for (const n of this.doc.nodes) {
        if (n.visible === false) continue;
        if (rectsIntersect(wx, wy, ww, wh, n.x, n.y, n.w, n.h)) {
          this.selectedNodeIds.add(n.id);
        }
      }
      for (const st of this.doc.strokes) {
        if (strokeIntersectsRect(st, wx, wy, ww, wh)) {
          this.selectedStrokeIds.add(st.id);
        }
      }
      this.syncSelectionUI();
    };

    const onUp = () => {
      this.marqueeEl.style.display = "none";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  private clearConnectSnapHighlights(): void {
    this.nodesLayer
      .querySelectorAll(".node.is-connect-target")
      .forEach((el) => el.classList.remove("is-connect-target"));
    this.nodesLayer
      .querySelectorAll(".port.is-snap-target")
      .forEach((el) => el.classList.remove("is-snap-target"));
  }

  private applyConnectSnapHighlight(nodeId: string | null, port: PortSide | null): void {
    this.clearConnectSnapHighlights();
    if (!nodeId || !port) return;
    const nodeEl = this.nodeDomMap.get(nodeId);
    if (!nodeEl) return;
    nodeEl.classList.add("is-connect-target");
    const portEl = nodeEl.querySelector<HTMLElement>(`.port.${port}`);
    portEl?.classList.add("is-snap-target");
  }

  /**
   * Generous magnetic target finder for node connections:
   * 1) Snaps to any visible port within ~64 screen px.
   * 2) Otherwise snaps to any visible node whose body (expanded by ~36 screen px)
   *    contains the cursor, choosing its nearest port automatically.
   */
  private findBestPortSnap(
    fromNodeId: string,
    clientX: number,
    clientY: number,
  ): { nodeId: string; port: PortSide; worldPos: Vec2 } | null {
    const worldPt = this.screenToWorld(clientX, clientY);
    const zoom = Math.max(0.15, this.doc.camera.zoom);
    const portRadiusWorld = 64 / zoom;
    const nodePadWorld = 36 / zoom;
    const sides: PortSide[] = ["top", "right", "bottom", "left"];

    let bestPortHit: { nodeId: string; port: PortSide; worldPos: Vec2; dist: number } | null = null;

    for (const n of this.doc.nodes) {
      if (n.id === fromNodeId || n.visible === false) continue;
      for (const s of sides) {
        const p = portWorldPos(n, s);
        const d = Math.hypot(p.x - worldPt.x, p.y - worldPt.y);
        if (d <= portRadiusWorld && (!bestPortHit || d < bestPortHit.dist)) {
          bestPortHit = { nodeId: n.id, port: s, worldPos: p, dist: d };
        }
      }
    }
    if (bestPortHit) {
      return {
        nodeId: bestPortHit.nodeId,
        port: bestPortHit.port,
        worldPos: bestPortHit.worldPos,
      };
    }

    // Fallback: cursor inside or near a node's padded bounds (topmost non-frame first)
    const candidates = this.doc.nodes
      .filter(
        (n) =>
          n.id !== fromNodeId &&
          n.visible !== false &&
          worldPt.x >= n.x - nodePadWorld &&
          worldPt.x <= n.x + n.w + nodePadWorld &&
          worldPt.y >= n.y - nodePadWorld &&
          worldPt.y <= n.y + n.h + nodePadWorld,
      )
      .sort((a, b) => {
        const aFrame = a.data.kind === "frame" ? 1 : 0;
        const bFrame = b.data.kind === "frame" ? 1 : 0;
        if (aFrame !== bFrame) return aFrame - bFrame;
        return b.z - a.z;
      });

    if (candidates.length > 0) {
      const target = candidates[0];
      const port = this.closestPort(target, worldPt);
      return {
        nodeId: target.id,
        port,
        worldPos: portWorldPos(target, port),
      };
    }

    return null;
  }

  private startPortConnection(
    fromNodeId: string,
    fromPort: PortSide,
    startEvent: PointerEvent,
  ): void {
    const startW = this.screenToWorld(startEvent.clientX, startEvent.clientY);
    this.workspaceEl.classList.add("is-connecting");
    this.draftEdge = {
      fromNode: fromNodeId,
      fromPort,
      toX: startW.x,
      toY: startW.y,
      snapNodeId: null,
      snapPort: null,
    };
    this.renderEdges();

    const onMove = (ev: PointerEvent) => {
      if (!this.draftEdge) return;
      const snap = this.findBestPortSnap(fromNodeId, ev.clientX, ev.clientY);
      if (snap) {
        this.draftEdge.toX = snap.worldPos.x;
        this.draftEdge.toY = snap.worldPos.y;
        this.draftEdge.snapNodeId = snap.nodeId;
        this.draftEdge.snapPort = snap.port;
        this.applyConnectSnapHighlight(snap.nodeId, snap.port);
      } else {
        const w = this.screenToWorld(ev.clientX, ev.clientY);
        this.draftEdge.toX = w.x;
        this.draftEdge.toY = w.y;
        this.draftEdge.snapNodeId = null;
        this.draftEdge.snapPort = null;
        this.clearConnectSnapHighlights();
      }
      this.renderEdges();
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      this.workspaceEl.classList.remove("is-connecting");
      this.clearConnectSnapHighlights();

      const snap =
        (this.draftEdge?.snapNodeId && this.draftEdge.snapPort
          ? { nodeId: this.draftEdge.snapNodeId, port: this.draftEdge.snapPort }
          : null) ?? this.findBestPortSnap(fromNodeId, ev.clientX, ev.clientY);

      if (snap && snap.nodeId !== fromNodeId) {
        const dup = this.doc.edges.some(
          (e) =>
            (e.fromNode === fromNodeId &&
              e.fromPort === fromPort &&
              e.toNode === snap.nodeId &&
              e.toPort === snap.port) ||
            (e.fromNode === snap.nodeId &&
              e.fromPort === snap.port &&
              e.toNode === fromNodeId &&
              e.toPort === fromPort),
        );
        if (!dup) {
          this.history.push(this.doc);
          const edge: EdgeItem = {
            id: makeId("edge"),
            fromNode: fromNodeId,
            fromPort,
            toNode: snap.nodeId,
            toPort: snap.port,
            label: "",
            dashed: false,
            arrow: false,
          };
          this.doc.edges.push(edge);
          this.latestEdgeId = edge.id;
          this.clearSelection();
          this.selectedEdgeId = edge.id;
          this.markDirty();
          this.syncSelectionUI();
        }
      }

      this.draftEdge = null;
      this.renderEdges();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  private closestPort(node: NodeItem, pt: Vec2): PortSide {
    const sides: PortSide[] = ["top", "right", "bottom", "left"];
    let best: PortSide = "right";
    let bestDist = Infinity;
    for (const s of sides) {
      const p = portWorldPos(node, s);
      const d = Math.hypot(p.x - pt.x, p.y - pt.y);
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    return best;
  }

  private startDrawingStroke(startEvent: PointerEvent, startPt: Vec2): void {
    const stroke: StrokeItem = {
      id: makeId("str"),
      tool: this.drawSubTool,
      color: this.drawColor,
      width:
        this.drawSubTool === "highlighter"
          ? Math.max(12, this.drawWidth * 4)
          : this.drawWidth,
      opacity: this.drawSubTool === "highlighter" ? 0.34 : this.drawOpacity,
      points: [{ x: startPt.x, y: startPt.y, p: startEvent.pressure || 0.5 }],
    };
    this.draftStroke = stroke;
    this.renderStrokes();

    const onMove = (ev: PointerEvent) => {
      const w = this.screenToWorld(ev.clientX, ev.clientY);
      const pts = stroke.points;
      const last = pts[pts.length - 1];
      if (stroke.tool === "line" || stroke.tool === "arrow") {
        let tx = w.x;
        let ty = w.y;
        if (ev.shiftKey) {
          const ang =
            Math.round(Math.atan2(ty - pts[0].y, tx - pts[0].x) / (Math.PI / 4)) *
            (Math.PI / 4);
          const dist = Math.hypot(tx - pts[0].x, ty - pts[0].y);
          tx = pts[0].x + Math.cos(ang) * dist;
          ty = pts[0].y + Math.sin(ang) * dist;
        }
        if (pts.length === 1) pts.push({ x: tx, y: ty, p: 0.5 });
        else pts[1] = { x: tx, y: ty, p: 0.5 };
      } else if (Math.hypot(w.x - last.x, w.y - last.y) >= 2.2 / this.doc.camera.zoom) {
        pts.push({ x: w.x, y: w.y, p: ev.pressure || 0.5 });
      }
      this.renderStrokes();
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (this.draftStroke && this.draftStroke.points.length > 0) {
        this.history.push(this.doc);
        this.doc.strokes.push(this.draftStroke);
        this.markDirty();
      }
      this.draftStroke = null;
      this.renderStrokes();
      this.updateEmptyState();
      this.drawMinimap();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  private startErasing(_startEvent: PointerEvent, startPt: Vec2): void {
    let erasedAny = false;
    const radius = 14 / this.doc.camera.zoom;

    const sweep = (pt: Vec2) => {
      const before = this.doc.strokes.length;
      const remaining = this.doc.strokes.filter(
        (s) => !hitTestStroke(s, pt.x, pt.y, radius),
      );
      if (remaining.length !== before) {
        if (!erasedAny) {
          this.history.push(this.doc);
          erasedAny = true;
        }
        this.doc.strokes = remaining;
        this.renderStrokes();
      }
    };

    sweep(startPt);

    const onMove = (ev: PointerEvent) => sweep(this.screenToWorld(ev.clientX, ev.clientY));
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (erasedAny) {
        this.markDirty();
        this.updateEmptyState();
        this.drawMinimap();
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  private createTextNodeAt(wx: number, wy: number): void {
    this.history.push(this.doc);
    const x = this.doc.snap.gridEnabled
      ? Math.round(wx / this.doc.snap.gridSize) * this.doc.snap.gridSize
      : wx;
    const y = this.doc.snap.gridEnabled
      ? Math.round(wy / this.doc.snap.gridSize) * this.doc.snap.gridSize
      : wy;

    const node: NodeItem = {
      id: makeId("txt"),
      x,
      y,
      w: 330,
      h: 210,
      z: this.doc.nextZ++,
      locked: false,
      visible: true,
      blendMode: "normal",
      layerOpacity: 1,
      title: "마크다운 메모",
      data: {
        kind: "text",
        content: "",
        fontSize: 14,
        lineHeight: 1.6,
        align: "left",
        // Empty = follow the interface theme colors
        color: "",
        fill: "",
        transparentBg: false,
      },
    };
    this.doc.nodes.push(node);
    this.clearSelection();
    this.selectedNodeIds.add(node.id);
    this.setTool("select");
    this.markDirty();
    this.renderNodes(new Set([node.id]));
    this.syncSelectionUI();
    this.openMemoEditor(node.id);
  }

  private createTextBoxAt(wx: number, wy: number): void {
    this.history.push(this.doc);
    const fontSize = this.textboxFontSize;
    const node: NodeItem = {
      id: makeId("tbx"),
      x: Math.round(wx),
      y: Math.round(wy - fontSize * 0.75),
      w: Math.max(160, fontSize * 8),
      h: Math.round(fontSize * 1.3 + 12),
      z: this.doc.nextZ++,
      locked: false,
      visible: true,
      blendMode: "normal",
      layerOpacity: 1,
      title: "텍스트",
      data: {
        kind: "textbox",
        content: "",
        fontSize,
        lineHeight: 1.3,
        align: "left",
        color: "",
        bold: false,
      },
    };
    this.doc.nodes.push(node);
    this.freshTextboxId = node.id;
    this.clearSelection();
    this.selectedNodeIds.add(node.id);
    this.markDirty();
    this.renderNodes(new Set([node.id]));
    this.syncSelectionUI();
    this.updateEmptyState();
    // Defer focus so the creating pointer event doesn't steal it.
    window.requestAnimationFrame(() => this.openMemoEditor(node.id));
  }

  private createFrameAt(x: number, y: number, w = 560, h = 360): void {
    this.history.push(this.doc);
    const frameCount = this.doc.nodes.filter((n) => n.data.kind === "frame").length + 1;
    const minZ = Math.min(0, ...this.doc.nodes.map((n) => n.z));
    const node: NodeItem = {
      id: makeId("frm"),
      x: Math.round(x),
      y: Math.round(y),
      w,
      h,
      z: minZ - 1,
      locked: false,
      visible: true,
      blendMode: "normal",
      layerOpacity: 1,
      title: `Scene ${String(frameCount).padStart(2, "0")}`,
      data: {
        kind: "frame",
        label: `Scene ${String(frameCount).padStart(2, "0")}`,
        note: "24fps",
        accent: getTheme().accent,
      },
    };
    this.doc.nodes.push(node);
    this.clearSelection();
    this.selectedNodeIds.add(node.id);
    this.markDirty();
    this.renderNodes(new Set([node.id]));
    this.syncSelectionUI();
  }

  private createShapeAt(x: number, y: number, w = 180, h = 120): void {
    this.history.push(this.doc);
    const node: NodeItem = {
      id: makeId("shp"),
      x: Math.round(x),
      y: Math.round(y),
      w,
      h,
      z: this.doc.nextZ++,
      locked: false,
      visible: true,
      blendMode: "normal",
      layerOpacity: 1,
      title: this.shapeKind,
      data: {
        kind: "shape",
        shapeKind: this.shapeKind,
        fill: this.shapeFill,
        stroke: this.shapeStroke,
        strokeWidth: 2,
        opacity: 1,
        label: "",
      },
    };
    this.doc.nodes.push(node);
    this.clearSelection();
    this.selectedNodeIds.add(node.id);
    this.markDirty();
    this.renderNodes(new Set([node.id]));
    this.syncSelectionUI();
  }

  private openMemoEditor(nodeId: string): void {
    const body = this.nodeDomMap.get(nodeId)?.querySelector<HTMLElement>(".node-body");
    body?.dispatchEvent(new CustomEvent("norns-edit-memo"));
  }

  private openNewDrawingNoteAt(worldX: number, worldY: number): void {
    const count = this.doc.nodes.filter((n) => n.data.kind === "drawing").length + 1;
    openDrawingStudio({
      initialTitle: `드로잉 노트 ${String(count).padStart(2, "0")}`,
      onSave: (res) => {
        this.history.push(this.doc);
        const w = 440;
        const h = Math.round(w * (res.canvasH / Math.max(1, res.canvasW)));
        const node: NodeItem = {
          id: makeId("drw"),
          x: Math.round(worldX - w / 2),
          y: Math.round(worldY - h / 2),
          w,
          h,
          z: this.doc.nextZ++,
          locked: false,
          visible: true,
          blendMode: "normal",
          layerOpacity: 1,
          title: res.title,
          data: {
            kind: "drawing",
            assetId: res.assetId,
            canvasW: res.canvasW,
            canvasH: res.canvasH,
            paperBg: res.paperBg,
            layers: res.layers,
            opacity: 1,
            flipX: false,
            flipY: false,
            grayscale: false,
            showCaption: false,
          },
        };
        this.doc.nodes.push(node);
        this.clearSelection();
        this.selectedNodeIds.add(node.id);
        this.markDirty();
        this.renderNodes(new Set([node.id]));
        this.syncSelectionUI();
        this.toast(`드로잉 노트 '${res.title}'을 보드에 추가했습니다.`);
      },
    });
  }

  private openExistingDrawingStudio(nodeId: string): void {
    const node = this.doc.nodes.find((n) => n.id === nodeId);
    if (!node || node.data.kind !== "drawing") return;

    openDrawingStudio({
      initialTitle: node.title || "드로잉 노트",
      existing: node.data,
      onSave: (res) => {
        if (node.data.kind !== "drawing") return;
        this.history.push(this.doc);
        node.title = res.title;
        node.data.assetId = res.assetId;
        node.data.canvasW = res.canvasW;
        node.data.canvasH = res.canvasH;
        node.data.paperBg = res.paperBg;
        node.data.layers = res.layers;
        const dom = this.nodeDomMap.get(node.id);
        if (dom) syncNodeElement(dom, node, this.selectedNodeIds.has(node.id));
        this.markDirty();
        this.renderLayers();
        this.refreshInspector();
        this.toast(`드로잉 노트 '${res.title}'이 업데이트되었습니다.`);
      },
    });
  }

  private exportModalOpen = false;

  /** Whole-board lossless PNG export dialog (with custom Export Theme selector). */
  private openExportModal(): void {
    if (this.exportModalOpen) return;
    const bounds = contentBounds(this.doc);
    if (!bounds) {
      this.toast(t("noExportContent"));
      return;
    }
    this.finishActiveMemoEditIfOutside(null);
    this.exportModalOpen = true;

    const native = nativeScale(this.doc);
    let scaleKey: "1" | "2" | "native" = "native";
    let scale = Math.max(1, native);
    let background: ExportBackground = "theme";
    let exportThemeId = "";
    let padding = 48;

    const themeOptionsHtml = [
      `<option value="">${t("exportThemeCurrent")}</option>`,
      ...THEME_PRESETS.map((p) => `<option value="${p.id}">${presetLabel(p)}</option>`),
    ].join("");

    const backdrop = document.createElement("div");
    backdrop.className = "exit-modal-backdrop";
    backdrop.innerHTML = `
      <div class="exit-modal export-modal" role="dialog" aria-modal="true">
        <h3>${t("exportTitle")}</h3>
        <p>${t("exportDesc")}</p>
        <div class="export-row">
          <span class="export-label">${t("exportScale")}</span>
          <div class="compact-seg seg export-scale-seg">
            <button type="button" data-scale="1">1×</button>
            <button type="button" data-scale="2">2×</button>
            <button type="button" data-scale="native">${t("exportNative", { n: native })}</button>
          </div>
        </div>
        <div class="export-row">
          <span class="export-label">${t("exportBg")}</span>
          <div class="compact-seg seg export-bg-seg">
            <button type="button" data-bg="theme">${t("exportBgTheme")}</button>
            <button type="button" data-bg="white">${t("exportBgWhite")}</button>
            <button type="button" data-bg="transparent">${t("exportBgTransparent")}</button>
          </div>
        </div>
        <div class="export-row">
          <span class="export-label">${t("exportTheme")}</span>
          <select class="export-theme-select" id="exportThemeSelect">${themeOptionsHtml}</select>
        </div>
        <div class="export-row">
          <span class="export-label">${t("exportPad")}</span>
          <label class="inline-slider"><input type="range" min="0" max="200" step="8" value="${padding}" id="exportPad" /><span class="tabular" id="exportPadVal">${padding}px</span></label>
        </div>
        <div class="export-size tabular" id="exportSize"></div>
        <div class="export-progress" id="exportProgress"><div class="export-progress-bar"></div></div>
        <div class="exit-modal-actions">
          <button type="button" class="btn-outline" id="exportCancel">${t("cancel")}</button>
          <button type="button" class="btn-primary" id="exportGo">${icons.exportImage}<span>${t("exportBtn")}</span></button>
        </div>
      </div>
    `;
    const sizeEl = backdrop.querySelector<HTMLElement>("#exportSize")!;
    const progEl = backdrop.querySelector<HTMLElement>("#exportProgress")!;
    const progBar = progEl.querySelector<HTMLElement>(".export-progress-bar")!;
    const goBtn = backdrop.querySelector<HTMLButtonElement>("#exportGo")!;
    const themeSelect = backdrop.querySelector<HTMLSelectElement>("#exportThemeSelect")!;

    themeSelect.addEventListener("change", () => {
      exportThemeId = themeSelect.value;
    });

    const refresh = () => {
      const capped = Math.min(scale, maxScaleFor(bounds, padding));
      const { width, height } = outputSize(bounds, { scale: capped, background, padding });
      const mp = (width * height) / 1e6;
      sizeEl.textContent = `${width.toLocaleString()} × ${height.toLocaleString()} px (${mp.toFixed(1)} MP)${
        capped < scale ? ` — max ${capped}×` : ""
      }`;
      backdrop.querySelectorAll<HTMLButtonElement>(".export-scale-seg button").forEach((b) => {
        b.classList.toggle("on", b.dataset.scale === scaleKey);
      });
      backdrop.querySelectorAll<HTMLButtonElement>(".export-bg-seg button").forEach((b) => {
        b.classList.toggle("on", b.dataset.bg === background);
      });
    };

    backdrop.querySelectorAll<HTMLButtonElement>(".export-scale-seg button").forEach((b) => {
      b.addEventListener("click", () => {
        scaleKey = b.dataset.scale as "1" | "2" | "native";
        scale = scaleKey === "native" ? Math.max(1, native) : Number(scaleKey);
        refresh();
      });
    });
    backdrop.querySelectorAll<HTMLButtonElement>(".export-bg-seg button").forEach((b) => {
      b.addEventListener("click", () => {
        background = b.dataset.bg as ExportBackground;
        refresh();
      });
    });
    const padInput = backdrop.querySelector<HTMLInputElement>("#exportPad")!;
    padInput.addEventListener("input", () => {
      padding = Number(padInput.value);
      backdrop.querySelector("#exportPadVal")!.textContent = `${padding}px`;
      refresh();
    });

    let busy = false;
    const dismiss = () => {
      if (busy) return;
      this.exportModalOpen = false;
      window.removeEventListener("keydown", onModalKey, true);
      backdrop.remove();
    };
    const onModalKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        dismiss();
      }
    };
    backdrop.querySelector("#exportCancel")!.addEventListener("click", dismiss);
    window.addEventListener("keydown", onModalKey, true);

    goBtn.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      goBtn.disabled = true;
      progEl.classList.add("active");
      progBar.style.width = "0%";
      try {
        const chosenPreset = exportThemeId
          ? THEME_PRESETS.find((p) => p.id === exportThemeId)
          : undefined;
        const themeColors: ThemeColors | undefined = chosenPreset?.colors;
        const result = await renderBoardPng(
          this.doc,
          this.nodeDomMap,
          this.edgesSvg,
          { scale, background, padding, themeColors },
          (done, total) => {
            progBar.style.width = `${Math.round((done / total) * 100)}%`;
          },
        );
        const name = `${(this.doc.title || "board").trim() || "board"}.png`;
        const saved = await savePngFile(result.blob, name);
        for (const w of result.warnings) this.toast(w);
        if (saved) {
          this.toast(t("toastPngSaved", { w: result.width, h: result.height }));
          busy = false;
          dismiss();
          return;
        }
      } catch (err) {
        this.toast(`Export error: ${String(err)}`);
      }
      busy = false;
      goBtn.disabled = false;
      progEl.classList.remove("active");
    });

    refresh();
    document.body.appendChild(backdrop);
    goBtn.focus();
  }

  private openUnsavedExitModal(): void {
    if (this.exitPromptOpen) return;
    this.exitPromptOpen = true;

    const backdrop = document.createElement("div");
    backdrop.className = "exit-modal-backdrop";
    backdrop.innerHTML = `
      <div class="exit-modal" role="dialog" aria-modal="true">
        <h3>${t("unsavedTitle")}</h3>
        <p>${t("unsavedDesc")}</p>
        <div class="exit-modal-actions">
          <button type="button" class="btn-outline" id="exitCancel">${t("cancel")}</button>
          <button type="button" class="btn-danger-subtle" id="exitDiscard">${t("dontSave")}</button>
          <button type="button" class="btn-primary" id="exitSave">${icons.save}<span>${t("saveAndExit")}</span></button>
        </div>
      </div>
    `;

    const dismiss = () => {
      this.exitPromptOpen = false;
      backdrop.remove();
    };

    backdrop.querySelector("#exitCancel")!.addEventListener("click", dismiss);
    backdrop.querySelector("#exitDiscard")!.addEventListener("click", () => {
      this.dirty = false;
      dismiss();
      void forceCloseWindow();
    });
    backdrop.querySelector("#exitSave")!.addEventListener("click", async () => {
      const saved = await this.cmdSaveBoard(false);
      if (saved) {
        dismiss();
        await forceCloseWindow();
      }
    });

    document.body.appendChild(backdrop);
  }

  private startCreatingBox(
    _startEvent: PointerEvent,
    kind: "shape" | "frame",
    startPt: Vec2,
  ): void {
    this.draftBox = {
      kind,
      startX: startPt.x,
      startY: startPt.y,
      curX: startPt.x,
      curY: startPt.y,
    };

    const onMove = (ev: PointerEvent) => {
      const cur = this.screenToWorld(ev.clientX, ev.clientY);
      if (this.draftBox) {
        this.draftBox.curX = cur.x;
        this.draftBox.curY = cur.y;
        this.renderGuides();
      }
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const box = this.draftBox;
      this.draftBox = null;
      this.renderGuides();
      if (!box) return;

      let x = Math.min(box.startX, box.curX);
      let y = Math.min(box.startY, box.curY);
      let w = Math.abs(box.curX - box.startX);
      let h = Math.abs(box.curY - box.startY);

      if (w < 24 && h < 24) {
        w = kind === "frame" ? 560 : 180;
        h = kind === "frame" ? 360 : 120;
      }

      if (this.doc.snap.gridEnabled) {
        const g = this.doc.snap.gridSize;
        x = Math.round(x / g) * g;
        y = Math.round(y / g) * g;
        w = Math.max(g, Math.round(w / g) * g);
        h = Math.max(g, Math.round(h / g) * g);
      }

      if (kind === "frame") this.createFrameAt(x, y, w, h);
      else this.createShapeAt(x, y, w, h);
      this.setTool("select");
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  private createFrameAtViewportCenter(): void {
    const center = this.screenToWorld(window.innerWidth / 2, window.innerHeight / 2);
    this.createFrameAt(center.x - 280, center.y - 180);
  }

  // =========================================================================
  // Layer Operations
  // =========================================================================

  private reorderLayer(
    dragId: string,
    targetId: string,
    position: "before" | "after",
  ): void {
    const sorted = [...this.doc.nodes].sort((a, b) => b.z - a.z);
    const dragIdx = sorted.findIndex((n) => n.id === dragId);
    if (dragIdx === -1) return;

    this.history.push(this.doc);
    const [dragged] = sorted.splice(dragIdx, 1);
    const targetIdx = sorted.findIndex((n) => n.id === targetId);
    if (targetIdx === -1) return;

    const insertIdx = position === "before" ? targetIdx : targetIdx + 1;
    sorted.splice(insertIdx, 0, dragged);

    const count = sorted.length;
    sorted.forEach((n, idx) => {
      n.z = count - idx;
      const dom = this.nodeDomMap.get(n.id);
      if (dom) syncNodeElement(dom, n, this.selectedNodeIds.has(n.id));
    });
    this.doc.nextZ = count + 1;

    this.markDirty();
    this.renderLayers();
    this.drawMinimap();
  }

  private stepSelectedLayerOrder(dir: "up" | "down"): void {
    if (this.selectedNodeIds.size === 0) return;
    const sorted = [...this.doc.nodes].sort((a, b) => b.z - a.z);
    const primaryId = Array.from(this.selectedNodeIds)[0];
    const idx = sorted.findIndex((n) => n.id === primaryId);
    if (idx === -1) return;

    const nextIdx = dir === "up" ? idx - 1 : idx + 1;
    if (nextIdx < 0 || nextIdx >= sorted.length) return;

    this.reorderLayer(primaryId, sorted[nextIdx].id, dir === "up" ? "before" : "after");
  }

  private applyBlendModeToSelected(blend: BlendMode): void {
    if (this.selectedNodeIds.size === 0) return;
    this.history.push(this.doc);
    for (const id of this.selectedNodeIds) {
      const n = this.doc.nodes.find((item) => item.id === id);
      if (!n) continue;
      n.blendMode = blend;
      const dom = this.nodeDomMap.get(n.id);
      if (dom) syncNodeElement(dom, n, true);
    }
    this.markDirty();
    this.renderLayers();
    this.refreshInspector();
  }

  private applyLayerOpacityToSelected(opacity: number, commit: boolean): void {
    if (this.selectedNodeIds.size === 0) return;
    if (commit) this.history.push(this.doc);
    for (const id of this.selectedNodeIds) {
      const n = this.doc.nodes.find((item) => item.id === id);
      if (!n) continue;
      n.layerOpacity = opacity;
      const dom = this.nodeDomMap.get(n.id);
      if (dom) syncNodeElement(dom, n, true);
    }
    this.markDirty();
    if (commit) {
      this.renderLayers();
      this.refreshInspector();
    }
  }

  // =========================================================================
  // Media Import & .norns Storage
  // =========================================================================

  private async cmdPickMedia(): Promise<void> {
    try {
      const items = await pickMediaFiles();
      if (items.length > 0) {
        const center = this.screenToWorld(window.innerWidth / 2, window.innerHeight / 2);
        this.spawnMediaNodes(items, center.x, center.y);
      }
    } catch (err) {
      this.toast(`불러오기 실패: ${String(err)}`);
    }
  }

  private async handleDroppedPaths(
    paths: string[],
    clientX: number,
    clientY: number,
  ): Promise<void> {
    if (paths.length === 0) return;

    const projectFile = paths.find((p) => p.toLowerCase().endsWith(".norns"));
    if (projectFile) {
      await this.loadFromPath(projectFile);
      return;
    }

    try {
      const imported = await importMediaPaths(paths);
      if (imported.length === 0) {
        this.toast("지원하지 않는 파일 형식입니다.");
        return;
      }
      const pt = this.screenToWorld(clientX, clientY);
      this.spawnMediaNodes(imported, pt.x, pt.y);
    } catch (err) {
      this.toast(`미디어 추가 오류: ${String(err)}`);
    }
  }

  private async handleBrowserDroppedFiles(
    files: File[],
    clientX: number,
    clientY: number,
  ): Promise<void> {
    const imported: ImportedMedia[] = [];
    for (const file of files) {
      imported.push(await importMediaBlob(file, file.name));
    }
    const pt = this.screenToWorld(clientX, clientY);
    this.spawnMediaNodes(imported, pt.x, pt.y);
  }

  private async handlePastedMedia(items: DataTransferItem[]): Promise<void> {
    const imported: ImportedMedia[] = [];
    for (const item of items) {
      const file = item.getAsFile();
      if (!file) continue;
      const name = file.name || `clipboard_${Date.now()}.png`;
      try {
        imported.push(await importMediaBlob(file, name));
      } catch {
        // skip
      }
    }
    if (imported.length > 0) {
      const center = this.screenToWorld(window.innerWidth / 2, window.innerHeight / 2);
      this.spawnMediaNodes(imported, center.x, center.y);
    }
  }

  private spawnMediaNodes(
    items: ImportedMedia[],
    worldCenterX: number,
    worldCenterY: number,
  ): void {
    this.history.push(this.doc);
    const cols = Math.ceil(Math.sqrt(items.length));
    const cellW = 340;
    const gap = 28;
    const startX = worldCenterX - (cols * cellW + (cols - 1) * gap) / 2;
    let cursorX = startX;
    let cursorY = worldCenterY - 120;
    let rowMaxH = 0;

    const addedIds = new Set<string>();
    this.clearSelection();

    items.forEach((m, idx) => {
      const aspect = Math.max(
        0.25,
        Math.min(4, (m.naturalW || 480) / Math.max(1, m.naturalH || 320)),
      );
      const w = Math.min(
        420,
        Math.max(220, m.naturalW > 0 ? Math.min(m.naturalW, 340) : 320),
      );
      const h = Math.max(120, Math.round(w / aspect));

      if (idx > 0 && idx % cols === 0) {
        cursorX = startX;
        cursorY += rowMaxH + gap;
        rowMaxH = 0;
      }

      const id = makeId("med");
      const base = {
        id,
        x: Math.round(cursorX),
        y: Math.round(cursorY),
        w,
        h,
        z: this.doc.nextZ++,
        locked: false,
        visible: true,
        blendMode: "normal" as BlendMode,
        layerOpacity: 1,
        title: m.originalName.replace(/\.[^.]+$/, ""),
      };

      const node: NodeItem =
        m.kind === "video"
          ? {
              ...base,
              data: {
                kind: "video",
                assetId: m.assetId,
                originalName: m.originalName,
                mime: m.mime,
                naturalW: m.naturalW,
                naturalH: m.naturalH,
                durationSec: m.durationSec,
                fps: m.fps || 24,
                playbackRate: 1,
                loopEnabled: true,
                muted: true,
                opacity: 1,
                flipX: false,
                grayscale: false,
              },
            }
          : m.kind === "gif"
            ? {
                ...base,
                data: {
                  kind: "gif",
                  assetId: m.assetId,
                  originalName: m.originalName,
                  mime: m.mime,
                  naturalW: m.naturalW,
                  naturalH: m.naturalH,
                  opacity: 1,
                  flipX: false,
                  flipY: false,
                  grayscale: false,
                  paused: false,
                  showCaption: false,
                },
              }
            : {
                ...base,
                data: {
                  kind: "image",
                  assetId: m.assetId,
                  originalName: m.originalName,
                  mime: m.mime,
                  naturalW: m.naturalW,
                  naturalH: m.naturalH,
                  opacity: 1,
                  flipX: false,
                  flipY: false,
                  grayscale: false,
                  showCaption: false,
                },
              };

      this.doc.nodes.push(node);
      this.selectedNodeIds.add(id);
      addedIds.add(id);

      cursorX += w + gap;
      rowMaxH = Math.max(rowMaxH, h);
    });

    this.markDirty();
    this.renderNodes(addedIds);
    this.syncSelectionUI();
    this.toast(`${items.length}개 시각 자료를 레이어로 추가했습니다.`);
  }

  private async cmdSaveBoard(saveAs: boolean): Promise<boolean> {
    try {
      const summary = await saveBoard(this.doc, saveAs);
      if (!summary) return false;
      this.currentFilePath = summary.path;
      this.dirty = false;
      this.updateWindowChrome();
      const kb = (summary.byteSize / 1024).toFixed(1);
      const name = summary.path.split(/[\\/]/).pop() ?? summary.path;
      this.toast(`저장 완료: ${name} (${kb} KB)`);
      return true;
    } catch (err) {
      this.toast(`저장 실패: ${String(err)}`);
      return false;
    }
  }

  private async cmdOpenBoard(): Promise<void> {
    try {
      const loaded = await openBoardDialog();
      if (!loaded) return;
      this.applyLoadedBoard(loaded.path, loaded.document, loaded.assetCount);
    } catch (err) {
      this.toast(`열기 실패: ${String(err)}`);
    }
  }

  private async loadFromPath(path: string): Promise<void> {
    try {
      const loaded = await openBoardPath(path);
      if (!loaded) return;
      this.applyLoadedBoard(loaded.path, loaded.document, loaded.assetCount);
    } catch (err) {
      this.toast(`.norns 파일 열기 실패: ${String(err)}`);
    }
  }

  private applyLoadedBoard(path: string, doc: BoardDocument, assetCount: number): void {
    this.doc = normalizeDocument(doc);
    this.currentFilePath = path;
    this.dirty = false;
    this.history.clear();
    this.clearSelection();
    this.selectedEdgeId = null;
    this.editingMemoNodeId = null;
    this.clearNodeDomCache();
    this.renderAll();
    this.updateWindowChrome();
    const name = path.split(/[\\/]/).pop() ?? path;
    this.toast(`불러옴: ${name} (미디어 ${assetCount}개)`);
  }

  private async cmdNewBoard(): Promise<void> {
    if (this.dirty) {
      const ok = await openConfirmModal({
        title: t("newBoardConfirmTitle"),
        message: t("newBoardConfirmDesc"),
        confirmLabel: t("newBoardConfirmOk"),
        danger: true,
      });
      if (!ok) return;
    }
    await resetBoardVault();
    this.doc = createEmptyDocument();
    this.currentFilePath = null;
    this.dirty = false;
    this.emptyGuideDismissed = false;
    this.history.clear();
    this.clearSelection();
    this.selectedEdgeId = null;
    this.editingMemoNodeId = null;
    this.clearNodeDomCache();
    this.renderAll();
    this.updateWindowChrome();
    this.toast(t("toastNewBoard"));
  }

  // =========================================================================
  // Editing Actions
  // =========================================================================

  private cmdUndo(): void {
    if (!this.history.undo(this.doc)) return;
    this.clearSelection();
    this.selectedEdgeId = null;
    this.editingMemoNodeId = null;
    this.clearNodeDomCache();
    this.markDirty();
    this.renderAll();
  }

  private cmdRedo(): void {
    if (!this.history.redo(this.doc)) return;
    this.clearSelection();
    this.selectedEdgeId = null;
    this.editingMemoNodeId = null;
    this.clearNodeDomCache();
    this.markDirty();
    this.renderAll();
  }

  private deleteEdgeById(edgeId: string): void {
    this.history.push(this.doc);
    this.doc.edges = this.doc.edges.filter((e) => e.id !== edgeId);
    if (this.selectedEdgeId === edgeId) this.selectedEdgeId = null;
    this.markDirty();
    this.renderEdges();
    this.syncSelectionUI();
    this.toast("노드 연결을 끊었습니다.");
  }

  private deleteSelected(): void {
    if (this.selectedEdgeId) {
      this.deleteEdgeById(this.selectedEdgeId);
      return;
    }

    if (this.selectedNodeIds.size === 0 && this.selectedStrokeIds.size === 0) return;
    const toRemove = new Set(
      this.doc.nodes
        .filter((n) => this.selectedNodeIds.has(n.id) && !n.locked)
        .map((n) => n.id),
    );
    const strokesToRemove = new Set(this.selectedStrokeIds);
    if (toRemove.size === 0 && strokesToRemove.size === 0) return;

    this.history.push(this.doc);
    if (strokesToRemove.size > 0) {
      this.doc.strokes = this.doc.strokes.filter((st) => !strokesToRemove.has(st.id));
      this.selectedStrokeIds.clear();
      this.renderStrokes();
    }
    this.doc.nodes = this.doc.nodes.filter((n) => !toRemove.has(n.id));
    this.doc.edges = this.doc.edges.filter(
      (e) => !toRemove.has(e.fromNode) && !toRemove.has(e.toNode),
    );
    for (const id of toRemove) {
      this.nodeDomMap.get(id)?.remove();
      this.nodeDomMap.delete(id);
      this.selectedNodeIds.delete(id);
    }

    this.markDirty();
    this.renderEdges();
    this.syncSelectionUI();
    this.updateEmptyState();
    this.drawMinimap();
  }

  private duplicateSelected(): void {
    if (this.selectedNodeIds.size === 0 && this.selectedStrokeIds.size === 0) return;
    this.history.push(this.doc);
    const added = new Set<string>();
    const nextSelection = new Set<string>();

    const nextStrokeSelection = new Set<string>();
    for (const st of this.doc.strokes.filter((x) => this.selectedStrokeIds.has(x.id))) {
      const copy: StrokeItem = structuredClone(st);
      copy.id = makeId("stk");
      copy.points = copy.points.map((p) => ({ x: p.x + 28, y: p.y + 28, p: p.p }));
      this.doc.strokes.push(copy);
      nextStrokeSelection.add(copy.id);
    }
    this.selectedStrokeIds = nextStrokeSelection;

    for (const id of this.selectedNodeIds) {
      const orig = this.doc.nodes.find((n) => n.id === id);
      if (!orig) continue;
      const copy: NodeItem = structuredClone(orig);
      copy.id = makeId("dup");
      copy.x += 28;
      copy.y += 28;
      copy.z = this.doc.nextZ++;
      copy.locked = false;
      this.doc.nodes.push(copy);
      added.add(copy.id);
      nextSelection.add(copy.id);
    }

    this.selectedNodeIds = nextSelection;
    this.markDirty();
    this.renderNodes(added);
    this.renderStrokes();
    this.syncSelectionUI();
  }

  private shiftZOrder(direction: "front" | "back"): void {
    if (this.selectedNodeIds.size === 0) return;
    this.history.push(this.doc);
    for (const id of this.selectedNodeIds) {
      const n = this.doc.nodes.find((item) => item.id === id);
      if (!n) continue;
      if (direction === "front") {
        n.z = this.doc.nextZ++;
      } else {
        const minZ = Math.min(0, ...this.doc.nodes.map((item) => item.z));
        n.z = minZ - 1;
      }
      const dom = this.nodeDomMap.get(n.id);
      if (dom) syncNodeElement(dom, n, true);
    }
    this.markDirty();
    this.renderLayers();
  }

  private alignSelected(
    mode: "left" | "centerX" | "top" | "centerY" | "distX" | "distY",
  ): void {
    const list = this.doc.nodes.filter((n) => this.selectedNodeIds.has(n.id) && !n.locked);
    if (list.length < 2) return;
    this.history.push(this.doc);

    if (mode === "left") {
      const target = Math.min(...list.map((n) => n.x));
      list.forEach((n) => (n.x = target));
    } else if (mode === "centerX") {
      const avg = list.reduce((s, n) => s + n.x + n.w / 2, 0) / list.length;
      list.forEach((n) => (n.x = avg - n.w / 2));
    } else if (mode === "top") {
      const target = Math.min(...list.map((n) => n.y));
      list.forEach((n) => (n.y = target));
    } else if (mode === "centerY") {
      const avg = list.reduce((s, n) => s + n.y + n.h / 2, 0) / list.length;
      list.forEach((n) => (n.y = avg - n.h / 2));
    } else if (mode === "distX" && list.length >= 3) {
      const sorted = [...list].sort((a, b) => a.x - b.x);
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const span = last.x + last.w - first.x;
      const sumW = sorted.reduce((s, n) => s + n.w, 0);
      const gap = (span - sumW) / (sorted.length - 1);
      let cursor = first.x;
      for (const n of sorted) {
        n.x = cursor;
        cursor += n.w + gap;
      }
    } else if (mode === "distY" && list.length >= 3) {
      const sorted = [...list].sort((a, b) => a.y - b.y);
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const span = last.y + last.h - first.y;
      const sumH = sorted.reduce((s, n) => s + n.h, 0);
      const gap = (span - sumH) / (sorted.length - 1);
      let cursor = first.y;
      for (const n of sorted) {
        n.y = cursor;
        cursor += n.h + gap;
      }
    }

    for (const n of list) {
      const dom = this.nodeDomMap.get(n.id);
      if (dom) syncNodeElement(dom, n, true);
    }
    this.markDirty();
    this.renderEdges();
    this.drawMinimap();
  }

  // =========================================================================
  // Rendering
  // =========================================================================

  private renderAll(): void {
    this.titleInput.value = this.doc.title;
    this.applyCameraTransform();
    this.renderNodes();
    this.renderEdges();
    this.renderStrokes();
    this.renderGuides();
    this.syncChromeControls();
    this.syncSelectionUI();
    this.updateEmptyState();
    this.renderSubBar();
  }

  private clearNodeDomCache(): void {
    this.nodesLayer.innerHTML = "";
    this.nodeDomMap.clear();
  }

  private renderNodes(newlyAdded?: Set<string>): void {
    const alive = new Set(this.doc.nodes.map((n) => n.id));
    for (const [id, el] of this.nodeDomMap) {
      if (!alive.has(id)) {
        el.remove();
        this.nodeDomMap.delete(id);
      }
    }

    const cb = {
      onMutateNode: (nodeId: string, commitHistory: boolean) => {
        if (commitHistory) this.history.push(this.doc);
        const node = this.doc.nodes.find((n) => n.id === nodeId);
        if (node) {
          const el = this.nodeDomMap.get(nodeId);
          if (el) syncNodeElement(el, node, this.selectedNodeIds.has(nodeId));
        }
        this.markDirty();
        this.renderLayers();
        this.drawMinimap();
      },
      onStartTextEdit: (nodeId: string) => {
        this.editingMemoNodeId = nodeId;
        const n = this.doc.nodes.find((item) => item.id === nodeId);
        // Snapshot before editing an existing text box so the edit can be undone.
        if (n && n.data.kind === "textbox" && nodeId !== this.freshTextboxId) {
          this.history.push(this.doc);
        }
      },
      onEndTextEdit: () => {
        this.editingMemoNodeId = null;
        this.freshTextboxId = null;
        this.syncChromeControls();
      },
      onStartPortConnect: (nodeId: string, port: PortSide, e: PointerEvent) => {
        this.startPortConnection(nodeId, port, e);
      },
      onStartResize: (nodeId: string, handle: ResizeHandle, e: PointerEvent) => {
        this.startResize(nodeId, handle, e);
      },
      onOpenDrawingStudio: (nodeId: string) => {
        this.openExistingDrawingStudio(nodeId);
      },
      onInteractVideo: (nodeId: string) => {
        this.activeVideoNodeId = nodeId;
      },
      onRemoveNode: (nodeId: string) => {
        // Empty text box after editing -> remove it. A brand-new empty box leaves no undo entry.
        if (nodeId === this.freshTextboxId) this.history.discardLast();
        this.doc.nodes = this.doc.nodes.filter((n) => n.id !== nodeId);
        this.doc.edges = this.doc.edges.filter(
          (e) => e.fromNode !== nodeId && e.toNode !== nodeId,
        );
        this.nodeDomMap.get(nodeId)?.remove();
        this.nodeDomMap.delete(nodeId);
        this.selectedNodeIds.delete(nodeId);
        this.markDirty();
        this.renderEdges();
        this.syncSelectionUI();
        this.updateEmptyState();
      },
    };

    for (const node of this.doc.nodes) {
      let el = this.nodeDomMap.get(node.id);
      if (!el) {
        el = createNodeElement(node, cb, newlyAdded?.has(node.id) ?? false);
        this.nodesLayer.appendChild(el);
        this.nodeDomMap.set(node.id, el);
      }
      syncNodeElement(el, node, this.selectedNodeIds.has(node.id));
    }

    this.updateEmptyState();
    this.renderLayers();
    this.drawMinimap();
  }

  /**
   * Renders smooth Bezier node connection curves with circular dots at BOTH ends
   * (no arrowheads) and a clickable `×` cut button on hover/selection.
   */
  private renderEdges(): void {
    this.edgesSvg.innerHTML = "";
    const byId = new Map(this.doc.nodes.map((n) => [n.id, n]));

    for (const edge of this.doc.edges) {
      const a = byId.get(edge.fromNode);
      const b = byId.get(edge.toNode);
      if (!a || !b || a.visible === false || b.visible === false) continue;

      const p1 = portWorldPos(a, edge.fromPort);
      const p2 = portWorldPos(b, edge.toPort);
      const { d, mid } = buildBezierEdge(p1, edge.fromPort, p2, edge.toPort);
      const isSelected = this.selectedEdgeId === edge.id;

      const g = document.createElementNS(SVG_NS, "g");
      g.setAttribute("class", `edge-group${isSelected ? " selected" : ""}`);

      const hit = document.createElementNS(SVG_NS, "path");
      hit.setAttribute("class", "edge-hit");
      hit.setAttribute("d", d);
      hit.addEventListener("pointerdown", (e) => {
        if (e.button === 2) {
          e.preventDefault();
          e.stopPropagation();
          this.openEdgeContextMenu(edge, e.clientX, e.clientY);
          return;
        }
        if (e.button !== 0) return;
        e.stopPropagation();
        this.clearSelection();
        this.selectedEdgeId = edge.id;
        this.syncSelectionUI();
        this.renderEdges();
      });
      hit.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        void openTextPrompt({
          title: "연결선 라벨",
          initialValue: edge.label,
          placeholder: "연결선 위에 표시할 텍스트",
        }).then((next) => {
          if (next !== null) {
            this.history.push(this.doc);
            edge.label = next.trim();
            this.markDirty();
            this.renderEdges();
            this.refreshInspector();
          }
        });
      });

      const outline = document.createElementNS(SVG_NS, "path");
      outline.setAttribute("class", "edge-outline");
      outline.setAttribute("d", d);
      if (edge.dashed) {
        outline.setAttribute("stroke-dasharray", "7 5");
      }

      const vis = document.createElementNS(SVG_NS, "path");
      const shouldDrawIn = this.latestEdgeId === edge.id;
      vis.setAttribute("class", `edge-path${shouldDrawIn ? " draw-in" : ""}`);
      if (shouldDrawIn) {
        vis.setAttribute("pathLength", "1");
        this.latestEdgeId = null;
      }
      vis.setAttribute("d", d);
      if (edge.dashed && !shouldDrawIn) {
        vis.setAttribute("stroke-dasharray", "7 5");
      }

      // Circular endpoint dots at BOTH ends of the connection line
      const dotA = document.createElementNS(SVG_NS, "circle");
      dotA.setAttribute("class", "edge-dot");
      dotA.setAttribute("cx", p1.x.toFixed(1));
      dotA.setAttribute("cy", p1.y.toFixed(1));
      dotA.setAttribute("r", "5.2");

      const dotB = document.createElementNS(SVG_NS, "circle");
      dotB.setAttribute("class", "edge-dot");
      dotB.setAttribute("cx", p2.x.toFixed(1));
      dotB.setAttribute("cy", p2.y.toFixed(1));
      dotB.setAttribute("r", "5.2");

      g.append(hit, outline, vis, dotA, dotB);

      // Optional label pill
      if (edge.label) {
        const textW = Math.max(44, edge.label.length * 8 + 18);
        const bg = document.createElementNS(SVG_NS, "rect");
        bg.setAttribute("class", "edge-label-bg");
        bg.setAttribute("x", String(mid.x - textW / 2));
        bg.setAttribute("y", String(mid.y - 11));
        bg.setAttribute("width", String(textW));
        bg.setAttribute("height", "22");
        bg.setAttribute("rx", "5");

        const txt = document.createElementNS(SVG_NS, "text");
        txt.setAttribute("class", "edge-label-text");
        txt.setAttribute("x", String(mid.x));
        txt.setAttribute("y", String(mid.y));
        txt.textContent = edge.label;

        g.append(bg, txt);
      }

      // Clickable X disconnect button on hover / selection
      const cutX = mid.x;
      const cutY = edge.label ? mid.y - 24 : mid.y;
      const cutGroup = document.createElementNS(SVG_NS, "g");
      cutGroup.setAttribute("class", "edge-cut-btn");
      cutGroup.setAttribute("transform", `translate(${cutX.toFixed(1)}, ${cutY.toFixed(1)})`);

      const cutCircle = document.createElementNS(SVG_NS, "circle");
      cutCircle.setAttribute("class", "edge-cut-circle");
      cutCircle.setAttribute("r", "9.5");

      const cutLine1 = document.createElementNS(SVG_NS, "line");
      cutLine1.setAttribute("class", "edge-cut-x");
      cutLine1.setAttribute("x1", "-3.2");
      cutLine1.setAttribute("y1", "-3.2");
      cutLine1.setAttribute("x2", "3.2");
      cutLine1.setAttribute("y2", "3.2");

      const cutLine2 = document.createElementNS(SVG_NS, "line");
      cutLine2.setAttribute("class", "edge-cut-x");
      cutLine2.setAttribute("x1", "3.2");
      cutLine2.setAttribute("y1", "-3.2");
      cutLine2.setAttribute("x2", "-3.2");
      cutLine2.setAttribute("y2", "3.2");

      const titleTag = document.createElementNS(SVG_NS, "title");
      titleTag.textContent = "클릭하여 연결 끊기";

      cutGroup.append(titleTag, cutCircle, cutLine1, cutLine2);
      cutGroup.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        e.preventDefault();
        this.deleteEdgeById(edge.id);
      });

      g.appendChild(cutGroup);
      this.edgesSvg.appendChild(g);
    }

    // Live magnetic connection preview with circular dots on both ends
    if (this.draftEdge) {
      const a = byId.get(this.draftEdge.fromNode);
      if (a) {
        const p1 = portWorldPos(a, this.draftEdge.fromPort);
        const p2 = { x: this.draftEdge.toX, y: this.draftEdge.toY };
        const targetPort: PortSide =
          this.draftEdge.snapPort ??
          (this.draftEdge.fromPort === "left"
            ? "right"
            : this.draftEdge.fromPort === "right"
              ? "left"
              : this.draftEdge.fromPort === "top"
                ? "bottom"
                : "top");
        const snapped = this.draftEdge.snapNodeId !== null;
        const { d } = buildBezierEdge(p1, this.draftEdge.fromPort, p2, targetPort);

        const preview = document.createElementNS(SVG_NS, "path");
        preview.setAttribute("d", d);
        preview.setAttribute("fill", "none");
        preview.setAttribute("stroke", getTheme().accent);
        preview.setAttribute("stroke-width", snapped ? "3.2" : "2.4");
        preview.setAttribute("stroke-linecap", "round");
        if (!snapped) {
          preview.setAttribute("stroke-dasharray", "7 5");
        }

        const d1 = document.createElementNS(SVG_NS, "circle");
        d1.setAttribute("class", "edge-dot");
        d1.setAttribute("cx", p1.x.toFixed(1));
        d1.setAttribute("cy", p1.y.toFixed(1));
        d1.setAttribute("r", "5.2");

        const d2 = document.createElementNS(SVG_NS, "circle");
        d2.setAttribute("class", "edge-dot");
        d2.setAttribute("cx", p2.x.toFixed(1));
        d2.setAttribute("cy", p2.y.toFixed(1));
        d2.setAttribute("r", snapped ? "6.6" : "5");

        this.edgesSvg.append(preview, d1, d2);
      }
    }
  }

  private renderStrokes(): void {
    this.strokesSvg.innerHTML = "";
    const all = this.draftStroke
      ? [...this.doc.strokes, this.draftStroke]
      : this.doc.strokes;

    // Drop selection ids for strokes that no longer exist (undo, erase, load...)
    if (this.selectedStrokeIds.size > 0) {
      const alive = new Set(this.doc.strokes.map((st) => st.id));
      for (const id of Array.from(this.selectedStrokeIds)) {
        if (!alive.has(id)) this.selectedStrokeIds.delete(id);
      }
    }
    const invZoom = 1 / Math.max(0.1, this.doc.camera.zoom);
    const accent = getTheme().accent;

    for (const s of all) {
      const d = buildStrokePath(s);
      if (!d) continue;
      if (this.selectedStrokeIds.has(s.id)) {
        const glow = document.createElementNS(SVG_NS, "path");
        glow.setAttribute("d", d);
        glow.setAttribute("fill", "none");
        glow.setAttribute("stroke", accent);
        glow.setAttribute("stroke-width", String(s.width + 6 * invZoom));
        glow.setAttribute("stroke-opacity", "0.35");
        glow.setAttribute("stroke-linecap", "round");
        glow.setAttribute("stroke-linejoin", "round");
        this.strokesSvg.appendChild(glow);
        const b = strokeBounds(s);
        const box = document.createElementNS(SVG_NS, "rect");
        box.setAttribute("x", String(b.x - 4 * invZoom));
        box.setAttribute("y", String(b.y - 4 * invZoom));
        box.setAttribute("width", String(b.w + 8 * invZoom));
        box.setAttribute("height", String(b.h + 8 * invZoom));
        box.setAttribute("fill", "none");
        box.setAttribute("stroke", accent);
        box.setAttribute("stroke-width", String(1.2 * invZoom));
        box.setAttribute("stroke-dasharray", `${4 * invZoom} ${3 * invZoom}`);
        this.strokesSvg.appendChild(box);
      }
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", d);
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", s.color);
      path.setAttribute("stroke-width", String(s.width));
      path.setAttribute("stroke-opacity", String(s.opacity));
      path.setAttribute("stroke-linecap", "round");
      path.setAttribute("stroke-linejoin", "round");
      this.strokesSvg.appendChild(path);
    }
  }

  private renderGuides(): void {
    this.guidesSvg.innerHTML = "";
    const invZoom = 1 / Math.max(0.15, this.doc.camera.zoom);

    for (const g of this.activeGuides) {
      const line = document.createElementNS(SVG_NS, "line");
      if (g.axis === "x") {
        line.setAttribute("x1", String(g.pos));
        line.setAttribute("x2", String(g.pos));
        line.setAttribute("y1", String(g.start));
        line.setAttribute("y2", String(g.end));
      } else {
        line.setAttribute("y1", String(g.pos));
        line.setAttribute("y2", String(g.pos));
        line.setAttribute("x1", String(g.start));
        line.setAttribute("x2", String(g.end));
      }
      line.setAttribute("stroke", getTheme().accent);
      line.setAttribute("stroke-opacity", "0.9");
      line.setAttribute("stroke-width", String(1.25 * invZoom));
      line.setAttribute("stroke-dasharray", `${4 * invZoom} ${3 * invZoom}`);
      this.guidesSvg.appendChild(line);
    }

    if (this.draftBox) {
      const x = Math.min(this.draftBox.startX, this.draftBox.curX);
      const y = Math.min(this.draftBox.startY, this.draftBox.curY);
      const w = Math.abs(this.draftBox.curX - this.draftBox.startX);
      const h = Math.abs(this.draftBox.curY - this.draftBox.startY);
      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", String(x));
      rect.setAttribute("y", String(y));
      rect.setAttribute("width", String(w));
      rect.setAttribute("height", String(h));
      rect.setAttribute("fill", withAlpha(getTheme().accent, 0.1));
      rect.setAttribute("stroke", getTheme().accent);
      rect.setAttribute("stroke-width", String(1.5 * invZoom));
      this.guidesSvg.appendChild(rect);
    }

    if (this.draftLasso && this.draftLasso.length > 1) {
      const pts = this.draftLasso.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
      const poly = document.createElementNS(SVG_NS, "polygon");
      poly.setAttribute("points", pts);
      poly.setAttribute("fill", withAlpha(getTheme().accent, 0.14));
      poly.setAttribute("stroke", getTheme().accent);
      poly.setAttribute("stroke-width", String(1.6 * invZoom));
      poly.setAttribute("stroke-linejoin", "round");
      poly.setAttribute("stroke-dasharray", `${6 * invZoom} ${4 * invZoom}`);
      this.guidesSvg.appendChild(poly);
    }
  }

  private drawGrid(): void {
    const r = this.viewportEl.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const cw = Math.max(1, Math.floor(r.width * dpr));
    const ch = Math.max(1, Math.floor(r.height * dpr));

    if (this.gridCanvas.width !== cw || this.gridCanvas.height !== ch) {
      this.gridCanvas.width = cw;
      this.gridCanvas.height = ch;
    }

    const ctx = this.gridCanvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);

    if (!this.doc.snap.showGrid) return;

    const zoom = this.doc.camera.zoom;
    let step = this.doc.snap.gridSize * zoom;
    while (step < 16) step *= 2;
    while (step > 96) step /= 2;

    const offsetX = ((this.doc.camera.x % step) + step) % step;
    const offsetY = ((this.doc.camera.y % step) + step) % step;

    const alpha = Math.min(0.22, Math.max(0.08, (step - 12) / 110));
    ctx.fillStyle = withAlpha(getTheme().ink, Number(alpha.toFixed(3)));

    // Webtoon / Manga screentone halftone dot grid
    const dotR = step > 30 ? 1.25 : 0.95;
    ctx.beginPath();
    for (let x = offsetX; x < r.width; x += step) {
      for (let y = offsetY; y < r.height; y += step) {
        ctx.moveTo(x + dotR, y);
        ctx.arc(x, y, dotR, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }

  private drawMinimap(): void {
    if (!this.minimapOpen) return;
    const r = this.minimapWrapEl.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const mw = Math.max(1, Math.floor(r.width * dpr));
    const mh = Math.max(1, Math.floor(r.height * dpr));
    if (this.minimapCanvas.width !== mw || this.minimapCanvas.height !== mh) {
      this.minimapCanvas.width = mw;
      this.minimapCanvas.height = mh;
    }

    const ctx = this.minimapCanvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);

    const vr = this.viewportEl.getBoundingClientRect();
    const viewLeft = -this.doc.camera.x / this.doc.camera.zoom;
    const viewTop = -this.doc.camera.y / this.doc.camera.zoom;
    const viewW = vr.width / this.doc.camera.zoom;
    const viewH = vr.height / this.doc.camera.zoom;

    let minX = viewLeft;
    let minY = viewTop;
    let maxX = viewLeft + viewW;
    let maxY = viewTop + viewH;

    const visibleNodes = this.doc.nodes.filter((n) => n.visible !== false);
    for (const n of visibleNodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.w);
      maxY = Math.max(maxY, n.y + n.h);
    }

    const pad = 160;
    minX -= pad;
    minY -= pad;
    maxX += pad;
    maxY += pad;

    const spanX = Math.max(400, maxX - minX);
    const spanY = Math.max(300, maxY - minY);
    const scale = Math.min((r.width - 12) / spanX, (r.height - 12) / spanY);
    const ox = (r.width - spanX * scale) / 2 - minX * scale;
    const oy = (r.height - spanY * scale) / 2 - minY * scale;

    this.minimapCanvas.dataset.scale = String(scale);
    this.minimapCanvas.dataset.ox = String(ox);
    this.minimapCanvas.dataset.oy = String(oy);

    for (const n of visibleNodes) {
      const nx = n.x * scale + ox;
      const ny = n.y * scale + oy;
      const nw = Math.max(3, n.w * scale);
      const nh = Math.max(2, n.h * scale);
      if (n.data.kind === "frame") {
        ctx.strokeStyle = withAlpha(getTheme().accent, 0.58);
        ctx.lineWidth = 1;
        ctx.strokeRect(nx, ny, nw, nh);
      } else {
        ctx.fillStyle = this.selectedNodeIds.has(n.id)
          ? getTheme().accent
          : withAlpha(getTheme().ink, 0.32);
        ctx.fillRect(nx, ny, nw, nh);
      }
    }

    ctx.strokeStyle = getTheme().ink;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(
      viewLeft * scale + ox,
      viewTop * scale + oy,
      viewW * scale,
      viewH * scale,
    );
  }

  private handleMinimapPointer(e: PointerEvent): void {
    const panTo = (ev: PointerEvent) => {
      const r = this.minimapCanvas.getBoundingClientRect();
      const scale = Number(this.minimapCanvas.dataset.scale || 0.1);
      const ox = Number(this.minimapCanvas.dataset.ox || 0);
      const oy = Number(this.minimapCanvas.dataset.oy || 0);
      const wx = (ev.clientX - r.left - ox) / scale;
      const wy = (ev.clientY - r.top - oy) / scale;
      const vr = this.viewportEl.getBoundingClientRect();
      this.doc.camera.x = vr.width / 2 - wx * this.doc.camera.zoom;
      this.doc.camera.y = vr.height / 2 - wy * this.doc.camera.zoom;
      this.applyCameraTransform();
    };
    panTo(e);
    const onMove = (ev: PointerEvent) => panTo(ev);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  // =========================================================================
  // Chrome, Contextual Sub-Bar, Layers Panel & Inspector
  // =========================================================================

  private setTool(tool: ToolKind): void {
    this.activeTool = tool;
    if (tool === "select" || tool === "lasso") {
      this.selectionVariant = tool;
      this.selectModeBtn.dataset.tool = tool;
      const sc = getSettings().shortcuts;
      this.selectModeBtn.innerHTML =
        tool === "select"
          ? `${icons.select}<span>${t("toolSelect")}</span><span class="kbd-hint">${formatKeyBadge(sc.select)}</span>`
          : `${icons.lasso}<span>${t("toolLasso")}</span><span class="kbd-hint">${formatKeyBadge(sc.lasso)}</span>`;
    }

    this.viewportEl.className = `viewport tool-${tool}${this.spacePanning ? " is-space-pan" : ""}`;
    this.toolRailEl.querySelectorAll<HTMLButtonElement>("button[data-tool]").forEach((b) => {
      const isSelectSlot = b === this.selectModeBtn;
      const on = isSelectSlot
        ? tool === "select" || tool === "lasso"
        : b.dataset.tool === tool;
      b.classList.toggle("on", on);
    });
    this.renderSubBar();
  }

  private renderSubBar(): void {
    if (this.activeTool === "draw") {
      this.subBarEl.innerHTML = "";
      this.subBarEl.classList.add("visible");

      const seg = document.createElement("div");
      seg.className = "compact-seg seg";
      const subTools: Array<{ id: DrawSubTool; label: string }> = [
        { id: "pen", label: "펜" },
        { id: "highlighter", label: "마커" },
        { id: "line", label: "직선" },
        { id: "arrow", label: "화살표" },
      ];
      for (const t of subTools) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = t.label;
        b.classList.toggle("on", this.drawSubTool === t.id);
        b.addEventListener("click", () => {
          this.drawSubTool = t.id;
          seg.querySelectorAll("button").forEach((x) => x.classList.remove("on"));
          b.classList.add("on");
        });
        seg.appendChild(b);
      }

      const sep1 = document.createElement("span");
      sep1.className = "divider";

      const swatches = makeColorPicker({
        current: this.drawColor,
        title: "펜 색상 직접 선택",
        onPick: (c) => {
          this.drawColor = c;
          this.drawColorCustomized = true;
        },
      });

      const sep2 = document.createElement("span");
      sep2.className = "divider";

      const widthWrap = document.createElement("label");
      widthWrap.className = "inline-slider";
      widthWrap.innerHTML = `<span>굵기</span><input type="range" min="1" max="16" step="1" value="${this.drawWidth}" /><span class="tabular">${this.drawWidth}px</span>`;
      const widthInput = widthWrap.querySelector("input")!;
      const widthReadout = widthWrap.querySelector(".tabular")!;
      widthInput.addEventListener("input", () => {
        this.drawWidth = Number(widthInput.value);
        widthReadout.textContent = `${this.drawWidth}px`;
      });

      this.subBarEl.append(seg, sep1, swatches, sep2, widthWrap);
      return;
    }

    if (this.activeTool === "shape") {
      this.subBarEl.innerHTML = "";
      this.subBarEl.classList.add("visible");

      const seg = document.createElement("div");
      seg.className = "compact-seg seg";
      const shapes: Array<{ id: ShapeKind; icon: string; title: string }> = [
        { id: "rect", icon: icons.rect, title: "사각형" },
        { id: "rounded", icon: icons.rounded, title: "둥근 사각형" },
        { id: "ellipse", icon: icons.ellipse, title: "원" },
        { id: "diamond", icon: icons.diamond, title: "마름모" },
        { id: "arrow", icon: icons.arrowShape, title: "화살표" },
      ];
      for (const sh of shapes) {
        const b = document.createElement("button");
        b.type = "button";
        b.innerHTML = sh.icon;
        b.title = sh.title;
        b.classList.toggle("on", this.shapeKind === sh.id);
        b.addEventListener("click", () => {
          this.shapeKind = sh.id;
          seg.querySelectorAll("button").forEach((x) => x.classList.remove("on"));
          b.classList.add("on");
        });
        seg.appendChild(b);
      }

      const sep = document.createElement("span");
      sep.className = "divider";

      const strokeLabel = document.createElement("span");
      strokeLabel.className = "sub-bar-label";
      strokeLabel.textContent = "선";
      const strokeSwatches = makeColorPicker({
        current: this.shapeStroke,
        title: "선 색상 직접 선택",
        onPick: (c) => {
          this.shapeStroke = c;
          this.shapeStrokeCustomized = true;
        },
      });
      const sep2 = document.createElement("span");
      sep2.className = "divider";
      const fillLabel = document.createElement("span");
      fillLabel.className = "sub-bar-label";
      fillLabel.textContent = "채우기";
      const fillSwatches = makeColorPicker({
        current: this.shapeFill,
        allowTransparent: true,
        title: "채우기 색상 직접 선택",
        onPick: (c) => {
          this.shapeFill = c;
        },
      });

      this.subBarEl.append(seg, sep, strokeLabel, strokeSwatches, sep2, fillLabel, fillSwatches);
      return;
    }

    this.subBarEl.classList.remove("visible");
    this.subBarEl.innerHTML = "";
  }

  private syncChromeControls(): void {
    this.smartSnapBtn.classList.toggle("on", this.doc.snap.smartEnabled);
    this.gridSnapBtn.classList.toggle("on", this.doc.snap.gridEnabled);
    this.undoBtn.disabled = !this.history.canUndo();
    this.redoBtn.disabled = !this.history.canRedo();
    this.dirtyDotEl.classList.toggle("visible", this.dirty);
  }

  private syncSelectionUI(): void {
    for (const node of this.doc.nodes) {
      const el = this.nodeDomMap.get(node.id);
      if (el) el.classList.toggle("selected", this.selectedNodeIds.has(node.id));
    }
    this.renderStrokes();
    this.renderEdges();
    this.renderLayers();
    this.refreshInspector();
    this.drawMinimap();
  }

  private renderLayers(): void {
    renderLayersPanel(this.layersEls, this.doc.nodes, this.selectedNodeIds, {
      onSelectLayer: (nodeId, additive, focusCamera) => {
        this.selectedEdgeId = null;
        if (additive) {
          if (this.selectedNodeIds.has(nodeId)) this.selectedNodeIds.delete(nodeId);
          else this.selectedNodeIds.add(nodeId);
        } else {
          this.clearSelection();
          this.selectedNodeIds.add(nodeId);
        }
        this.syncSelectionUI();
        if (focusCamera) {
          const n = this.doc.nodes.find((item) => item.id === nodeId);
          if (n) this.focusNode(n);
        }
      },
      onToggleVisible: (nodeId) => {
        const n = this.doc.nodes.find((item) => item.id === nodeId);
        if (!n) return;
        this.history.push(this.doc);
        n.visible = n.visible === false;
        if (!n.visible) this.selectedNodeIds.delete(nodeId);
        const dom = this.nodeDomMap.get(nodeId);
        if (dom) syncNodeElement(dom, n, this.selectedNodeIds.has(nodeId));
        this.markDirty();
        this.renderEdges();
        this.renderLayers();
        this.refreshInspector();
        this.drawMinimap();
      },
      onToggleLock: (nodeId) => {
        const n = this.doc.nodes.find((item) => item.id === nodeId);
        if (!n) return;
        this.history.push(this.doc);
        n.locked = !n.locked;
        const dom = this.nodeDomMap.get(nodeId);
        if (dom) syncNodeElement(dom, n, this.selectedNodeIds.has(nodeId));
        this.markDirty();
        this.renderLayers();
        this.refreshInspector();
      },
      onRenameLayer: (nodeId, nextTitle) => {
        const n = this.doc.nodes.find((item) => item.id === nodeId);
        if (!n) return;
        this.history.push(this.doc);
        n.title = nextTitle;
        if (n.data.kind === "frame") n.data.label = nextTitle;
        const dom = this.nodeDomMap.get(nodeId);
        if (dom) syncNodeElement(dom, n, this.selectedNodeIds.has(nodeId));
        this.markDirty();
        this.renderLayers();
        this.refreshInspector();
      },
      onReorderLayer: (dragId, targetId, position) => {
        this.reorderLayer(dragId, targetId, position);
      },
      onChangeBlendMode: (blend) => this.applyBlendModeToSelected(blend),
      onChangeLayerOpacity: (op, commit) => this.applyLayerOpacityToSelected(op, commit),
      onStepOrder: (dir) => this.stepSelectedLayerOrder(dir),
      onAddFrameLayer: () => this.createFrameAtViewportCenter(),
      onDuplicateSelected: () => this.duplicateSelected(),
      onDeleteSelected: () => this.deleteSelected(),
    });
  }

  private refreshInspector(): void {
    const selectedNodes = this.doc.nodes.filter((n) => this.selectedNodeIds.has(n.id));
    if (selectedNodes.length === 0 && !this.selectedEdgeId && this.selectedStrokeIds.size > 0) {
      const strokes = this.doc.strokes.filter((st) => this.selectedStrokeIds.has(st.id));
      renderStrokeInspector(this.inspectorBodyEl, strokes, {
        onBeforeChange: (pushHistory) => {
          if (pushHistory) this.history.push(this.doc);
        },
        onChanged: () => {
          this.markDirty();
          this.renderStrokes();
        },
        onDelete: () => this.deleteSelected(),
        onDuplicate: () => this.duplicateSelected(),
      });
      return;
    }
    const selectedEdge =
      this.selectedEdgeId
        ? this.doc.edges.find((e) => e.id === this.selectedEdgeId) ?? null
        : null;

    renderInspector(this.inspectorBodyEl, selectedNodes, selectedEdge, {
      onNodeChanged: (node, pushHistory) => {
        if (pushHistory) this.history.push(this.doc);
        const dom = this.nodeDomMap.get(node.id);
        if (dom) syncNodeElement(dom, node, true);
        this.markDirty();
        this.renderEdges();
        this.renderLayers();
        this.drawMinimap();
      },
      onEdgeChanged: () => {
        this.history.push(this.doc);
        this.markDirty();
        this.renderEdges();
      },
      onDeleteSelected: () => this.deleteSelected(),
      onBringFront: () => this.shiftZOrder("front"),
      onSendBack: () => this.shiftZOrder("back"),
      onAlignSelected: (m) => this.alignSelected(m),
      onDuplicateSelected: () => this.duplicateSelected(),
      onEditMemo: (nodeId) => this.openMemoEditor(nodeId),
      onOpenDrawingStudio: (nodeId) => this.openExistingDrawingStudio(nodeId),
    });
  }

  private toggleLayers(force?: boolean): void {
    this.layersOpen = force !== undefined ? force : !this.layersOpen;
    this.layersPanelEl.classList.toggle("open", this.layersOpen);
    this.layersToggleBtn.classList.toggle("on", this.layersOpen);
    if (this.layersOpen) this.renderLayers();
  }

  private toggleInspector(force?: boolean): void {
    this.inspectorOpen = force !== undefined ? force : !this.inspectorOpen;
    this.inspectorPanelEl.classList.toggle("open", this.inspectorOpen);
    this.inspectorToggleBtn.classList.toggle("on", this.inspectorOpen);
    if (this.inspectorOpen) this.refreshInspector();
  }

  private setThemeMenu(open: boolean): void {
    this.themeMenuOpen = open;
    if (open) {
      buildThemePanel(this.themeMenuEl);
      const r = this.q<HTMLButtonElement>("#themeBtn").getBoundingClientRect();
      this.themeMenuEl.style.top = `${Math.round(r.bottom + 8)}px`;
      this.themeMenuEl.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
    }
    this.themeMenuEl.classList.toggle("open", open);
    this.q<HTMLButtonElement>("#themeBtn").classList.toggle("on", open);
  }

  private setFileMenu(open: boolean): void {
    this.fileMenuOpen = open;
    this.fileMenuEl.classList.toggle("open", open);
  }

  private updateEmptyState(): void {
    const isEmpty =
      !this.emptyGuideDismissed && this.doc.nodes.length === 0 && this.doc.strokes.length === 0;
    this.emptyGuideEl.classList.toggle("hidden", !isEmpty);
  }

  private markDirty(): void {
    this.dirty = true;
    this.syncChromeControls();
    this.updateWindowChrome();
  }

  private updateWindowChrome(): void {
    const fileLabel = this.currentFilePath
      ? this.currentFilePath.split(/[\\/]/).pop()
      : `${this.doc.title}.norns`;
    const star = this.dirty ? " *" : "";
    void setWindowTitle(`Norns | ${fileLabel}${star}`);
  }

  private toast(message: string): void {
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = message;
    this.toastStackEl.appendChild(el);
    window.setTimeout(() => {
      el.style.transition = "opacity 0.2s ease, transform 0.2s ease";
      el.style.opacity = "0";
      el.style.transform = "translateY(5px)";
      window.setTimeout(() => el.remove(), 220);
    }, 2400);
  }

  // =========================================================================
  // Keyboard Shortcuts
  // =========================================================================

  private isTypingInInput(): boolean {
    if (this.editingMemoNodeId) return true;
    const tag = document.activeElement?.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  }

  private isModalOverlayOpen(): boolean {
    return Boolean(
      document.querySelector(".lightbox-backdrop, .draw-studio-backdrop, .exit-modal-backdrop"),
    );
  }

  private resolveTargetVideoNodeId(): string | null {
    const isLiveVideo = (id: string | null) => {
      if (!id) return false;
      const n = this.doc.nodes.find((item) => item.id === id);
      return !!n && n.visible !== false && n.data.kind === "video";
    };

    for (const id of this.selectedNodeIds) {
      if (isLiveVideo(id)) return id;
    }
    if (isLiveVideo(this.hoveredVideoNodeId)) return this.hoveredVideoNodeId;
    if (isLiveVideo(this.activeVideoNodeId)) return this.activeVideoNodeId;

    const visibleVideos = this.doc.nodes.filter(
      (n) => n.visible !== false && n.data.kind === "video",
    );
    if (visibleVideos.length === 1) return visibleVideos[0].id;
    return null;
  }

  private stepVideoNodeFrame(nodeId: string, delta: number): void {
    const body = this.nodeDomMap.get(nodeId)?.querySelector<HTMLElement>(".node-body");
    if (!body) return;
    this.activeVideoNodeId = nodeId;
    body.dispatchEvent(new CustomEvent("norns-step-frame", { detail: { delta } }));
  }

  private toggleVideoNodePlay(nodeId: string): void {
    const body = this.nodeDomMap.get(nodeId)?.querySelector<HTMLElement>(".node-body");
    if (!body) return;
    this.activeVideoNodeId = nodeId;
    body.dispatchEvent(new CustomEvent("norns-toggle-video-play"));
  }

  private onKeyDown(e: KeyboardEvent): void {
    // Suppress Microsoft Edge browser popups / browser shortcuts (Caret Browsing F7, Print Ctrl+P, Find Ctrl+F, Reload F5/Ctrl+R, View Source Ctrl+U, etc.)
    const mod = e.ctrlKey || e.metaKey;
    const keyLower = e.key.toLowerCase();
    if (
      e.key === "F3" ||
      e.key === "F5" ||
      e.key === "F7" ||
      (mod && ["r", "p", "f", "g", "u", "j", "h"].includes(keyLower))
    ) {
      e.preventDefault();
      return;
    }

    if (this.isModalOverlayOpen()) return;

    if (mod && e.key === ",") {
      e.preventDefault();
      this.openSettings("general");
      return;
    }

    if (mod && keyLower === "s") {
      e.preventDefault();
      void this.cmdSaveBoard(e.shiftKey);
      return;
    }
    if (mod && keyLower === "o") {
      e.preventDefault();
      void this.cmdOpenBoard();
      return;
    }
    if (mod && keyLower === "n") {
      e.preventDefault();
      void this.cmdNewBoard();
      return;
    }
    if (mod && e.shiftKey && keyLower === "e") {
      e.preventDefault();
      this.openExportModal();
      return;
    }
    if (mod && keyLower === "i") {
      e.preventDefault();
      void this.cmdPickMedia();
      return;
    }

    if (this.isTypingInInput()) return;

    const sc = getSettings().shortcuts;

    // Viewer Mode toggle (default Tab)
    if (!mod && !e.altKey && matchesBinding(e, sc.viewerMode)) {
      e.preventDefault();
      void this.setViewerMode(!this.viewerMode);
      return;
    }

    // Video frame stepping (customizable + ',' / '.' fallback)
    if (
      !mod &&
      !e.altKey &&
      (matchesBinding(e, sc.videoPrevFrame) ||
        matchesBinding(e, sc.videoNextFrame) ||
        e.key === "," ||
        e.key === ".")
    ) {
      const vidId = this.resolveTargetVideoNodeId();
      if (vidId) {
        e.preventDefault();
        const isPrev = matchesBinding(e, sc.videoPrevFrame) || e.key === ",";
        const mult = e.shiftKey ? 5 : 1;
        this.stepVideoNodeFrame(vidId, (isPrev ? -1 : 1) * mult);
        return;
      }
    }

    if (!mod && !e.altKey && matchesBinding(e, sc.videoPlayPause)) {
      const vidId = this.resolveTargetVideoNodeId();
      if (vidId) {
        e.preventDefault();
        this.toggleVideoNodePlay(vidId);
        return;
      }
    }

    if (mod && (e.key === "=" || e.key === "+")) {
      e.preventDefault();
      this.zoomBy(1.2);
      return;
    }
    if (mod && e.key === "-") {
      e.preventDefault();
      this.zoomBy(1 / 1.2);
      return;
    }
    if (mod && e.key === "0") {
      e.preventDefault();
      this.animateCameraTo(this.doc.camera.x, this.doc.camera.y, 1);
      return;
    }
    if (e.shiftKey && e.key === "!") {
      this.fitToContent();
      return;
    }

    if (this.viewerMode) {
      if (e.key === "Escape") {
        e.preventDefault();
        void this.setViewerMode(false);
        return;
      }
      if (e.code === "Space") {
        const vidId = this.resolveTargetVideoNodeId();
        if (vidId) {
          e.preventDefault();
          this.toggleVideoNodePlay(vidId);
          return;
        }
      }
      return;
    }

    if (mod && keyLower === "z") {
      e.preventDefault();
      if (e.shiftKey) this.cmdRedo();
      else this.cmdUndo();
      return;
    }
    if (mod && keyLower === "y") {
      e.preventDefault();
      this.cmdRedo();
      return;
    }
    if (mod && keyLower === "d") {
      e.preventDefault();
      this.duplicateSelected();
      return;
    }
    if (mod && keyLower === "a") {
      e.preventDefault();
      this.selectedNodeIds = new Set(
        this.doc.nodes.filter((n) => n.visible !== false).map((n) => n.id),
      );
      this.selectedStrokeIds = new Set(this.doc.strokes.map((st) => st.id));
      this.syncSelectionUI();
      return;
    }

    if (e.code === "Space" && !this.spacePanning) {
      e.preventDefault();
      this.spacePanning = true;
      this.viewportEl.classList.add("is-space-pan");
      return;
    }

    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      this.deleteSelected();
      return;
    }

    if (e.key === "Escape") {
      this.closeContextMenu();
      this.setFileMenu(false);
      this.setThemeMenu(false);
      this.clearSelection();
      this.selectedEdgeId = null;
      this.setTool("select");
      this.syncSelectionUI();
      return;
    }

    if (mod || e.altKey) return;

    if (matchesBinding(e, sc.select)) {
      this.setTool("select");
    } else if (matchesBinding(e, sc.lasso)) {
      this.setTool("lasso");
    } else if (matchesBinding(e, sc.draw)) {
      this.setTool("draw");
    } else if (matchesBinding(e, sc.eraser)) {
      this.setTool("eraser");
    } else if (matchesBinding(e, sc.textbox)) {
      this.setTool("textbox");
    } else if (matchesBinding(e, sc.memo)) {
      this.setTool("text");
    } else if (matchesBinding(e, sc.shape)) {
      this.setTool("shape");
    } else if (matchesBinding(e, sc.frame)) {
      this.setTool("frame");
    } else if (matchesBinding(e, sc.smartSnap)) {
      this.doc.snap.smartEnabled = !this.doc.snap.smartEnabled;
      this.syncChromeControls();
      this.toast(this.doc.snap.smartEnabled ? t("toastSnapOn") : t("toastSnapOff"));
    } else if (matchesBinding(e, sc.gridSnap)) {
      this.doc.snap.gridEnabled = !this.doc.snap.gridEnabled;
      this.syncChromeControls();
      this.toast(
        this.doc.snap.gridEnabled
          ? t("toastGridOn", { size: this.doc.snap.gridSize })
          : t("toastGridOff"),
      );
    } else if (matchesBinding(e, sc.layers)) {
      this.toggleLayers();
    } else if (matchesBinding(e, sc.inspector)) {
      this.toggleInspector();
    } else if (matchesBinding(e, sc.minimap)) {
      this.q<HTMLButtonElement>("#minimapToggleBtn").click();
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    if (e.code === "Space" && this.spacePanning) {
      this.spacePanning = false;
      this.viewportEl.classList.remove("is-space-pan");
    }
  }
}
