# Dashboard Architecture & Development Plan (Updated)

This document outlines the architecture, plugin SDK design, dynamic theme system, and development phases for a generic, highly customizable React-based dashboard. The system runs as a web application (frontend + backend) and can be packaged as a standalone desktop application (Electron).

---

## 1. System Architecture & Directory Structures

The backend runs a dynamic loading system for both plugins and themes. The workspace structure is organized as follows:

```
dashboard/
├── backend/
│   ├── src/
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── src/
│   ├── package.json
│   └── vite.config.ts
├── shared/
│   └── types.ts
├── plugins/               # Dynamically loaded plugin directory
│   ├── ssh-terminal/
│   │   ├── plugin.yaml    # Plugin manifest
│   │   ├── dist/
│   │   │   └── index.js   # Compiled React component (ESM format)
│   │   └── backend.js     # Backend logic (loaded dynamically by backend)
│   └── video-player/
│       └── ...
└── themes/                # Dynamically loaded theme directory
    ├── neumorphism/
    │   ├── theme.yaml     # Theme configuration (CSS variables mapping)
    │   └── theme.css      # Custom structural styles for Neumorphic depth
    └── technolism/
        └── theme.yaml
```

---

## 2. Core Dashboard & Window Manager Design

The dashboard acts as a **hybrid workspace** where free-floating panels and docked/tiled structures coexist. A user can freely transition any panel between these states.

### 2.1. Floating Canvas Mode
*   **Workspace Navigation**: Panning and zooming of the infinite canvas using standard mouse controls (middle-click drag or spacebar+drag, scroll to zoom).
*   **Drag & Resize**: Pixel-perfect positioning and sizing of individual panels.
*   **Aspect Ratio Lock**: Configurable per panel, maintaining dimensions during resizing (crucial for video player and camera feeds).
*   **Fullscreen Mode**: Maximize any single panel to occupy the entire workspace with a single click or shortcut, preserving the background running state of all other panels.

### 2.2. Docking & Tiling Mode
*   **Edge & Node Docking**: Panels can be dragged to the edges of the screen/viewport (Left, Right, Top, Bottom) or dropped onto docking zones of other panels to snap them into split layouts (horizontal/vertical) or tabbed groupings.
*   **Visual Snap Indicators**: Dragging a panel near a dock zone displays a translucent preview showing where it will dock.
*   **Flexible Splits**: Real-time layout adjustment by dragging boundary dividers between docked elements to resize adjacent panels simultaneously.
*   **Docking Toggle**: Each panel has a header action to undock (instantly converting it back to a floating panel) or dock (attaching it to the grid).
*   **Layout Serialization**: The workspace layout tree (containing absolute coordinates for floating panels, and split/tab tree nodes for docked regions) is fully serialized into a single layout YAML file.


---

## 3. Configuration System (YAML)

All Master configurations, Layouts, and Mappings are stored in YAML format. The backend reads and writes these files using `js-yaml`.

### 3.1. System Settings (`settings.yaml`)
Stores global preferences, theme selections, user overrides, and keyboard shortcuts:
```yaml
theme:
  active: "neumorphism"
  overrides:
    primary-bg: "#e0e0e0"
    primary-text: "#333333"
    accent-color: "#0066cc"

window-manager:
  snap-to-grid: true
  grid-size: 10
  canvas-zoom-speed: 0.1

shortcuts:
  panel-fullscreen: "alt+f"
  panel-close: "alt+w"
  panel-focus-next: "tab"
  panel-focus-prev: "shift+tab"
  canvas-zoom-in: "ctrl+equal"
  canvas-zoom-out: "ctrl+minus"
  canvas-zoom-reset: "ctrl+0"
  workspace-save: "ctrl+s"
```

### 3.2. Workspace Layout (`layouts/default.yaml`)
Defines the arrangement of panels on the canvas:
```yaml
layoutName: "Main Operator Desk"
panels:
  - id: "panel-1"
    pluginId: "org.bob.ssh-terminal"
    title: "Primary SSH Bot Console"
    x: 100
    y: 150
    w: 600
    h: 400
    config:
      host: "192.168.1.50"
      port: 22
      user: "ros"
  - id: "panel-2"
    pluginId: "org.bob.video-player"
    title: "VLM Camera Stream"
    x: 720
    y: 150
    w: 640
    h: 360
    aspectRatio: 1.777
    config:
      streamUrl: "rtsp://192.168.1.120:554/live"
```

---

## 4. Dynamic Themes & Visual Styling (No Glassmorphism)

Glassmorphism is excluded. Instead, we implement a CSS Custom Property architecture that allows changing colors and structural styles via dynamic YAML files. 

### Theme Architecture
The React application reads the active theme's `theme.yaml` and updates CSS Custom Properties on the `:root` element.

```css
/* Core Styling Hook Map */
:root {
  --bg-color: var(--theme-bg);
  --text-color: var(--theme-text);
  --panel-bg: var(--theme-panel-bg);
  --panel-border: var(--theme-panel-border);
  --panel-shadow: var(--theme-panel-shadow);
  --panel-radius: var(--theme-panel-radius);
  --font-family: var(--theme-font);
  --accent-color: var(--theme-accent);
}
```

### Theme 1: Neumorphism (Soft UI)
Focuses on soft, light/dark shadows acting on a unified background color. Elements look molded from the canvas.

```yaml
# themes/neumorphism/theme.yaml
name: "Neumorphism"
description: "Soft tactile UI with recessed/extruded depth"
variables:
  theme-bg: "#e0e0e0"
  theme-text: "#2c2c2c"
  theme-panel-bg: "#e0e0e0"
  theme-panel-border: "none"
  theme-panel-radius: "20px"
  # Dual shadows: light-top-left, dark-bottom-right
  theme-panel-shadow: "9px 9px 16px #bebebe, -9px -9px 16px #ffffff"
  theme-accent: "#2f5c96"
  theme-font: "'Outfit', sans-serif"
```
```css
/* themes/neumorphism/theme.css */
.panel {
  transition: box-shadow 0.2s ease-in-out;
}
.panel.focused {
  /* Inset shadow makes focused elements feel pushed in */
  box-shadow: inset 4px 4px 8px #bebebe, inset -4px -4px 8px #ffffff;
}
```

### Theme 2: Technolism / Neo-Technolism
Focuses on raw utility. Bold outlines, stark typography, zero soft shadows, high contrast colors.

```yaml
# themes/technolism/theme.yaml
name: "Technolism"
description: "Raw operator terminal interface"
variables:
  theme-bg: "#0d0e11"
  theme-text: "#e1e3e6"
  theme-panel-bg: "#15171c"
  theme-panel-border: "2px solid #e1e3e6"
  theme-panel-radius: "0px"
  theme-panel-shadow: "4px 4px 0px #e1e3e6"
  theme-accent: "#00ff66"
  theme-font: "'Courier New', Courier, monospace"
```
```css
/* themes/technolism/theme.css */
.panel.focused {
  border-color: var(--theme-accent) !important;
  box-shadow: 4px 4px 0px var(--theme-accent);
}
```

---

## 5. Keyboard Shortcuts System

Shortcuts are registered in a frontend manager using the custom key mapping specified in `settings.yaml`. 
*   **Engine**: Custom keyboard event listeners mapped in a `KeyboardShortcutContext` using key string matches (e.g. `alt+f` to trigger fullscreen).
*   **Window Scope**: Focus tracking determines which panel receives panel-level commands (like close or fullscreen).
*   **Default Shortcuts**:
    *   `Alt + N`: Spawn selection modal for new panels.
    *   `Alt + W` (or mapped code): Close active/focused panel.
    *   `Alt + F`: Fullscreen active panel.
    *   `Tab` / `Shift+Tab`: Cycle focus through open panels.
    *   `Ctrl + +` / `Ctrl + -` / `Ctrl + 0`: Zoom and reset the canvas view.

---

## 6. Dynamic Plugin Loading Directory

To allow plugins to be added to the dashboard dynamically by putting them in the `/plugins` directory:

```
plugins/
└── org.bob.ssh-terminal/
    ├── plugin.yaml
    └── dist/
        └── index.js
```

### 6.1. Plugin Manifest (`plugin.yaml`)
```yaml
id: "org.bob.ssh-terminal"
name: "SSH Terminal"
version: "1.0.0"
entry: "dist/index.js"
backendEntry: "backend.js" # Optional
defaultSize:
  width: 600
  height: 400
configSchema:
  host: { type: "string", default: "localhost" }
  port: { type: "number", default: 22 }
```

### 6.2. Loading Mechanism
1.  **Backend Dynamic Scanning**: At boot, the Node.js backend scans the `/plugins` and `/themes` directories, parses the YAML manifests, and builds lists of available extensions.
2.  **Plugin Backend Hooking**: If a plugin defines a `backendEntry` (e.g., `backend.js`), the backend dynamically `require()`s or `import()`s it and binds its Express routes and WebSocket handlers.
3.  **Frontend Dynamic Injection**:
    *   The backend exposes a static files directory mapping `/plugins/*` to the host directory.
    *   The React app calls a backend endpoint `/api/plugins` to get active manifests.
    *   For each panel instance, the frontend dynamically imports the ES module using standard JavaScript:
        ```typescript
        const module = await import(`/api/static-plugins/${manifest.id}/${manifest.entry}`);
        const PluginComponent = module.default;
        ```

---

## 7. Settings Interface

A dedicated UI modal or overlay provides:
1.  **General Tab**: Save configuration options, snap-to-grid resolution, and layout management (create, delete, export).
2.  **Theme Tab**: Select active theme from the `/themes` pool, change individual override colors (text, background, accent) using a color picker.
3.  **Shortcuts Tab**: Input field where users click and press keys to map window-manager commands.
4.  **Plugins Tab**: View status of all dynamically loaded plugins.

---

## 8. Implementation Roadmap & Milestones (Status: Production Ready)
1.  **Milestone 1: Project Skeleton & Configuration (YAML Engine) - [COMPLETE]**
    *   Monorepo initialization (`/backend`, `/frontend`, `/shared`).
    *   Backend setup with Express/WS, `js-yaml` reader/writer, and configuration persistence.
    *   Theme scanning engine (reads `/themes/*/theme.yaml` and parses to frontend).
2.  **Milestone 2: Canvas & UI Themes (Neumorphism vs Technolism) - [COMPLETE]**
    *   Vite React frontend with an infinite canvas (pan/zoom/reset).
    *   CSS Variables integration mapping the two distinct visual styles (tactile soft-shadow Neumorphism vs high-contrast terminal-like Technolism).
    *   Hybrid layout: draggable/resizable panels, edge docking/snapping system (Left, Right, Top, Bottom), and fullscreen toggles.
3.  **Milestone 3: Shortcuts & Settings Panel - [COMPLETE]**
    *   Settings UI panel modal with Theme selection, color overrides, grid snapping preferences, and keyboard mappings.
    *   Shortcuts engine in React listening to keyboard overrides for browser-safe combinations.
4.  **Milestone 4: Dynamic Plugin Directory - [COMPLETE]**
    *   Express static server for dynamic plugin JS scripts.
    *   Frontend ESM loader implementation loading external components dynamically.
    *   Creation of first core plugin: **Chat Input** and built-in widget fallbacks.
5.  **Milestone 5: Heavy Plugins & Backend Hooks - [COMPLETE]**
    *   **SSH Terminal**: PTY shell forwarding over WebSockets (with built-in fit-addon).
    *   **Browser**: CORS-safe Web Browser viewer widget.
    *   **System Status Plugin**: First external directory plugin (`org.bob.system-status`) complete with ES module UI widget and backend WebSocket subscription stats broadcaster.
6.  **Milestone 6: Standalone Packaging - [NEXT]**
    *   Electron main script spawning Node.js child processes.

---

## 9. Technical Decisions & Specifications

Based on project alignment, the following technical specifications are locked in:
1.  **Plugin Builds**: Plugins are **pre-compiled** using a bundler (Vite or esbuild) into a single, clean ES module (`dist/index.js`). This eliminates runtime dependencies and build processes in production environments (e.g., Docker containers).
2.  **Keyboard Shortcuts**: Shortcut mappings are restricted to **browser-safe combinations** (such as `Alt + key` or `Ctrl + Alt + key`). This ensures uniform cross-platform behavior between standard web browsers and the Electron desktop shell, avoiding collision with native OS or browser-default keybinds.
3.  **Storage & Configuration**: Configurations (`settings.yaml` and layout files) are stored in a dedicated, root-level `/config` directory. This simplifies volume mounting in containerized Docker/Synology environments.

