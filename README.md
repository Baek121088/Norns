# Norns

**Norns** is an open-source, node-based visual reference and animation planning whiteboard built for illustrators, webtoon artists, and 2D/3D animators.

Designed with a crisp comic & webtoon studio aesthetic and powered by **Tauri v2 + Rust + TypeScript**, Norns keeps large collections of high-resolution images, GIFs, and video clips fast on disk instead of bloating RAM—while giving you frame-by-frame video stepping, effortless magnetic node connections, multi-layer sketching, lossless whole-board PNG export, and a PureRef-inspired **Viewer Mode**.

[![Version](https://img.shields.io/badge/version-1.0.0-ff4d5a?style=flat-square)](https://github.com/Baek121088/Norns/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-2563eb?style=flat-square)](./LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-353841?style=flat-square)](https://github.com/Baek121088/Norns/releases)
[![Languages](https://img.shields.io/badge/languages-KO%20%7C%20JA%20%7C%20EN%20%7C%20ZH-ffcc33?style=flat-square)](#-features)

---

## Screenshots

### Webtoon Light Mode (Default Light)
Crisp G-pen ink outlines, hard comic panel shadows, screentone canvas dots, magnetic bezier connections, and Photoshop-style layers.

![Norns Webtoon Light Mode](./docs/screenshots/webtoon-light.png)

### Studio Gray Dark Mode (Default Dark)
Eye-friendly lifted comic slate palette that preserves sharp ink borders and contrast without muddy low-visibility dark surfaces.

![Norns Studio Gray Dark Mode](./docs/screenshots/studio-gray-dark.png)

### Distraction-Free Viewer Mode (`Tab`)
Hide all editing toolbars and panels to keep your references floating over Photoshop, Clip Studio Paint, or Blender—with **Always on Top** and a **native Windows window opacity slider (25%–100%)** in a minimal hover-revealed bar.

![Norns Viewer Mode](./docs/screenshots/viewer-mode.png)

### Dockable Toolbar & Settings (`Ctrl+,`)
Dock the editing toolbar to any side (**North / South / East / West**), switch between **Korean / Japanese / English / Chinese**, customize all keyboard shortcuts, and check for GitHub releases in-app.

![Norns Settings and Dockable Toolbar](./docs/screenshots/settings-dock.png)

---

## Artist & Production Workflow

Norns is structured around a four-stage reference-to-production loop so you can gather visual research, break down animation timing, reference cleanly while drawing, and export shareable boards.

```mermaid
flowchart LR
    A["1. Collect Media\nDrag & Drop / Ctrl+V\nImages, GIFs, Videos"] --> B["2. Disk Media Vault\nSHA-256 Dedup Vault\nHTTP Range Video Stream"]
    B --> C["3. Analyze & Connect\nMagnetic Node Graph\nArrow-Key Frame Stepping\nMarkdown Timing Memos\nMulti-Layer Sketch Studio"]
    C --> D["4. Reference & Ship\nViewer Mode (Always on Top\n+ Native Opacity 25-100%)\nSelf-Contained .norns File\nLossless PNG Export"]
```

### Step-by-Step Guide

1. **Gather Visual References**
   - Drag and drop local files (`PNG`, `JPG`, `WebP`, `BMP`, `SVG`, `AVIF`, `TIFF`, `GIF`, `APNG`, `MP4`, `WebM`, `MOV`, `MKV`, `AVI`, `OGV`) straight onto the board, or paste screenshots with `Ctrl+V`.
   - Norns hashes and stores media inside a disk-backed temporary vault (`nornsmedia://`) so even heavy video clips scrub smoothly without eating browser heap memory.
2. **Organize Scenes & Relationships**
   - Group related cuts inside **Scene Frames (`F`)**—moving a frame automatically moves all nodes inside it.
   - Drag from any node port to connect references with **magnetic port snapping** (64px port snap + 36px node edge snap), double-click a line to label relationships, or click the midpoint `×` button to disconnect.
   - Double-click **Markdown Memos (`N`)** for live WYSIWYG formatting, checklists, and color highlights without raw syntax clutter.
3. **Break Down Animation Timing**
   - Select or hover over any video node (or open it in the fullscreen Lightbox) and press **`←` / `→`** to step **±1 frame** or **`Shift + ←` / `Shift + →`** to step **±5 frames**.
   - Toggle **Flip Horizontal (`H`)** and **Grayscale Value Check (`G`)** to inspect silhouette, composition, and lighting values.
   - Open the built-in **Drawing Studio** (`Drawing Note`) for quick multi-layer draw-overs with Pencil, G-Pen, Marker, Airbrush, and Eyedropper tools.
4. **Float Over Your Drawing App (Viewer Mode)**
   - Press **`Tab`** (or click **Viewer**) to hide all editing chrome.
   - Hover the top-right floating bar to pin Norns **Always on Top**, adjust **real Win32 window opacity (25%–100%)**, and drag the frameless window wherever you need it while drawing.
5. **Save & Export**
   - Save everything—including all referenced images, GIFs, videos, drawings, and layouts—into a single portable **`.norns`** archive (`Ctrl+S`).
   - Export the entire board losslessly as a high-resolution **PNG** (`Ctrl+Shift+E`) with custom scale (`1×`, `2×`, `Native`) and your choice of **Export Theme** (current theme, Webtoon Light, Studio Gray, white, or transparent).

---

## Features

- **Magnetic Node Graph:** Large port hit areas and live magnetic target highlights make wiring references effortless.
- **Comic & Webtoon Themes (Light & Dark):** 8 built-in presets (**Webtoon Light** & **Studio Gray** defaults) + custom 4-color pickers, automatically persisting your last selected theme.
- **Integrated Frameless Titlebar:** Seamless `-`, `□`, `✕` controls pinned on the right edge—never pushed off-screen when resizing narrow windows.
- **4-Direction Dockable Toolbar:** Place the editing rail on the **Top (North)**, **Bottom (South)**, **Left (West)**, or **Right (East)** via Settings or right-clicking the toolbar.
- **Multi-Language Support:** Instant live switching between **한국어 (Korean)**, **日本語 (Japanese)**, **English**, and **中文 (简体)** with zero restart.
- **Customizable Keyboard Shortcuts:** Rebind tool, panel, snap, viewer, and video frame-stepping keys in `Norns → Settings → Shortcuts` (`Ctrl+,`).
- **In-App GitHub Auto-Updater:** Checks [Baek121088/Norns Releases](https://github.com/Baek121088/Norns/releases), displays release notes in a native Norns popup, downloads the update with a live progress bar, and launches the upgrade directly in-app (strict HTTPS GitHub host allowlist + PE/MSI header validation).

---

## Default Keyboard Shortcuts

All tool, panel, viewer, and video keys can be customized in **Norns → Settings → Shortcuts (`Ctrl+,`)**.

| Action | Default Key |
| --- | --- |
| Box Select / Lasso Select | `V` / `Q` (or right-click Select button) |
| Draw / Eraser | `B` / `E` |
| Text Box / Markdown Memo | `T` / `N` |
| Shape / Scene Frame | `R` / `F` |
| Smart Snap / Grid Snap | `S` / `G` |
| Toggle Layers / Inspector / Minimap | `L` / `I` / `M` |
| Toggle Viewer Mode | `Tab` |
| Video Step ±1 Frame / ±5 Frames | `←` `→` (or `,` `.`) / `Shift + ←` `→` |
| Video Play / Pause | `K` (`Space` in Viewer Mode & Lightbox) |
| Pan Canvas | Right-click drag, Middle drag, or `Space + drag` |
| Fit Board / Reset Zoom 100% | `Shift+1` / `Ctrl+0` |
| Save / Save As / Open / New | `Ctrl+S` / `Ctrl+Shift+S` / `Ctrl+O` / `Ctrl+N` |
| Lossless PNG Export | `Ctrl+Shift+E` |
| Settings | `Ctrl+,` |

---

## Installation (Windows)

Download the latest release from [GitHub Releases](https://github.com/Baek121088/Norns/releases):

- **Installer (Recommended):** `Norns_1.0.0_x64-setup.exe` (NSIS) or `Norns_1.0.0_x64_en-US.msi`
- **Portable:** `Norns.exe` (runs directly on Windows 10/11 with zero extra DLLs required)

> **Note:** Official releases are currently **unsigned** open-source builds. If Windows SmartScreen displays a prompt on first launch, click **More info → Run anyway**. Optional `ffmpeg`/`ffprobe` in `PATH` enables automatic `MKV`/`AVI` remuxing and precise FPS detection, but Norns runs cleanly without it.

---

## Building from Source

### Prerequisites

- **Node.js** 20+ and **npm**
- **Rust** stable toolchain (`rustup` / `cargo`)
- **Windows:** Microsoft Edge WebView2 Runtime (built into Windows 10/11) and Visual Studio C++ Build Tools

### Development

```bash
git clone https://github.com/Baek121088/Norns.git
cd Norns
npm install
npm run tauri dev
```

### Production Release Build

```bash
npm run tauri build
```

Release executables and installers are generated under `src-tauri/target/release/` and `src-tauri/target/release/bundle/`.

### Automated GitHub Releases

Pushing a version tag (e.g., `git tag v1.0.1 && git push origin v1.0.1`) triggers [`.github/workflows/release.yml`](./.github/workflows/release.yml), which builds unsigned Windows artifacts (`Norns.exe`, NSIS setup, MSI installer, and `SHA256SUMS.txt`) and publishes them automatically so existing users receive the in-app update notification.

### Running Tests

```bash
npm run build
cd src-tauri && cargo test
```

---

## Architecture & Security

- **Desktop Runtime:** [Tauri v2](https://v2.tauri.app/) (Rust) + Vanilla TypeScript + Vite
- **Media Streaming:** Custom `nornsmedia://` URI protocol with HTTP `206 Partial Content` range chunking, `X-Content-Type-Options: nosniff`, and strict CSP headers
- **Archive Safety:** `.norns` zip archives enforce bounded reads (zip-bomb protection) and strict path-component validation (zip-slip protection)
- **Updater Safety:** Strictly restricted to HTTPS URLs on official GitHub release hosts with PE/MSI binary header verification

---

## License

Released under the [MIT License](./LICENSE).
