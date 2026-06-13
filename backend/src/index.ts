import express from "express";
import cors from "cors";
import http from "http";
import { WebSocketServer, WebSocket } from "ws";
import fs from "fs";
import path from "path";
import yaml from "js-yaml";
import { Settings, Layout, PluginManifest, ThemeManifest } from "shared";

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const PORT = process.env.PORT || 5000;
const WORKSPACE_DIR = "/blue/dev/dashboard"; // Core workspace

const CONFIG_DIR = path.join(WORKSPACE_DIR, "config");
const LAYOUTS_DIR = path.join(CONFIG_DIR, "layouts");
const PLUGINS_DIR = path.join(WORKSPACE_DIR, "plugins");
const THEMES_DIR = path.join(WORKSPACE_DIR, "themes");

app.use(cors());
app.use(express.json());

// Initialize file systems and defaults
function ensureDirectoriesExist() {
  const dirs = [CONFIG_DIR, LAYOUTS_DIR, PLUGINS_DIR, THEMES_DIR];
  dirs.forEach((dir) => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  });
}

function initDefaultSettings() {
  const settingsFile = path.join(CONFIG_DIR, "settings.yaml");
  if (!fs.existsSync(settingsFile)) {
    const defaultSettings: Settings = {
      theme: {
        active: "neumorphism",
        overrides: {},
      },
      windowManager: {
        snapToGrid: true,
        gridSize: 10,
        canvasZoomSpeed: 0.1,
      },
      shortcuts: {
        "panel-fullscreen": "alt+f",
        "panel-close": "alt+w",
        "panel-focus-next": "tab",
        "panel-focus-prev": "shift+tab",
        "canvas-zoom-in": "ctrl+equal",
        "canvas-zoom-out": "ctrl+minus",
        "canvas-zoom-reset": "ctrl+0",
        "workspace-save": "ctrl+s",
      },
    };
    fs.writeFileSync(settingsFile, yaml.dump(defaultSettings), "utf8");
  }
}

function initDefaultLayout() {
  const defaultLayoutFile = path.join(LAYOUTS_DIR, "default.yaml");
  if (!fs.existsSync(defaultLayoutFile)) {
    const defaultLayout: Layout = {
      layoutName: "Default Workspace",
      panels: [
        {
          id: "panel-chat",
          pluginId: "org.bob.chat-input",
          title: "Chat Console",
          x: 100,
          y: 100,
          w: 400,
          h: 500,
          isDocked: false,
          config: {},
        },
      ],
    };
    fs.writeFileSync(defaultLayoutFile, yaml.dump(defaultLayout), "utf8");
  }
}

function initDefaultThemes() {
  // 1. Neumorphism
  const neuDir = path.join(THEMES_DIR, "neumorphism");
  if (!fs.existsSync(neuDir)) {
    fs.mkdirSync(neuDir, { recursive: true });
    const neuTheme: ThemeManifest = {
      name: "Neumorphism",
      description: "Soft tactile UI with recessed/extruded depth",
      variables: {
        "theme-bg": "#dfdbd3",
        "theme-text": "#1e293b",
        "theme-panel-bg": "#dfdbd3",
        "theme-panel-border": "none",
        "theme-panel-radius": "4px",
        "theme-panel-shadow": "9px 9px 16px #c6c4bd, -9px -9px 16px #ffffff",
        "theme-accent": "#c2410c",
        "theme-font": "'Outfit', sans-serif",
      },
    };
    fs.writeFileSync(path.join(neuDir, "theme.yaml"), yaml.dump(neuTheme), "utf8");
    fs.writeFileSync(
      path.join(neuDir, "theme.css"),
      `.panel {
  transition: box-shadow 0.2s ease-in-out, transform 0.2s ease-in-out;
}
.panel.focused {
  box-shadow: inset 4px 4px 8px #c6c4bd, inset -4px -4px 8px #ffffff;
}`,
      "utf8"
    );
  }

  // 2. Technolism
  const techDir = path.join(THEMES_DIR, "technolism");
  if (!fs.existsSync(techDir)) {
    fs.mkdirSync(techDir, { recursive: true });
    const techTheme: ThemeManifest = {
      name: "Technolism",
      description: "Raw operator terminal interface",
      variables: {
        "theme-bg": "#0d0e11",
        "theme-text": "#e1e3e6",
        "theme-panel-bg": "#15171c",
        "theme-panel-border": "2px solid #e1e3e6",
        "theme-panel-radius": "0px",
        "theme-panel-shadow": "4px 4px 0px #e1e3e6",
        "theme-accent": "#00ff66",
        "theme-font": "'Courier New', Courier, monospace",
      },
    };
    fs.writeFileSync(path.join(techDir, "theme.yaml"), yaml.dump(techTheme), "utf8");
    fs.writeFileSync(
      path.join(techDir, "theme.css"),
      `.panel.focused {
  border-color: var(--theme-accent) !important;
  box-shadow: 4px 4px 0px var(--theme-accent);
}`,
      "utf8"
    );
  }
}

// Set up server environment
ensureDirectoriesExist();
initDefaultSettings();
initDefaultLayout();
initDefaultThemes();

// API Routes
// 1. Settings Endpoints
app.get("/api/settings", (req, res) => {
  try {
    const settingsFile = path.join(CONFIG_DIR, "settings.yaml");
    const fileContent = fs.readFileSync(settingsFile, "utf8");
    const data = yaml.load(fileContent) as Settings;
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: "Failed to load settings" });
  }
});

app.post("/api/settings", (req, res) => {
  try {
    const settingsFile = path.join(CONFIG_DIR, "settings.yaml");
    fs.writeFileSync(settingsFile, yaml.dump(req.body), "utf8");
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: "Failed to save settings" });
  }
});

// 2. Layouts Endpoints
app.get("/api/layouts", (req, res) => {
  try {
    const files = fs.readdirSync(LAYOUTS_DIR);
    const layouts = files
      .filter((file) => file.endsWith(".yaml") || file.endsWith(".yml"))
      .map((file) => path.parse(file).name);
    res.json(layouts);
  } catch (error) {
    res.status(500).json({ error: "Failed to list layouts" });
  }
});

app.get("/api/layouts/:name", (req, res) => {
  try {
    const layoutPath = path.join(LAYOUTS_DIR, `${req.params.name}.yaml`);
    if (!fs.existsSync(layoutPath)) {
      return res.status(404).json({ error: "Layout not found" });
    }
    const fileContent = fs.readFileSync(layoutPath, "utf8");
    const data = yaml.load(fileContent) as Layout;
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: "Failed to load layout" });
  }
});

app.post("/api/layouts/:name", (req, res) => {
  try {
    const layoutPath = path.join(LAYOUTS_DIR, `${req.params.name}.yaml`);
    fs.writeFileSync(layoutPath, yaml.dump(req.body), "utf8");
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: "Failed to save layout" });
  }
});

// 3. Dynamic Themes scanning
app.get("/api/themes", (req, res) => {
  try {
    const themeDirs = fs.readdirSync(THEMES_DIR);
    const themes: Array<{ id: string; name: string; description?: string; variables: Record<string, string>; cssUrl: string }> = [];

    themeDirs.forEach((themeId) => {
      const themePath = path.join(THEMES_DIR, themeId);
      const manifestPath = path.join(themePath, "theme.yaml");
      if (fs.existsSync(manifestPath)) {
        const manifest = yaml.load(fs.readFileSync(manifestPath, "utf8")) as ThemeManifest;
        themes.push({
          id: themeId,
          name: manifest.name,
          description: manifest.description,
          variables: manifest.variables,
          cssUrl: `/api/static-themes/${themeId}/theme.css`,
        });
      }
    });

    res.json(themes);
  } catch (error) {
    res.status(500).json({ error: "Failed to list themes" });
  }
});

// 4. Dynamic Plugins scanning
app.get("/api/plugins", (req, res) => {
  try {
    const pluginDirs = fs.readdirSync(PLUGINS_DIR);
    const plugins: PluginManifest[] = [];

    pluginDirs.forEach((pluginId) => {
      const manifestPath = path.join(PLUGINS_DIR, pluginId, "plugin.yaml");
      if (fs.existsSync(manifestPath)) {
        const manifest = yaml.load(fs.readFileSync(manifestPath, "utf8")) as PluginManifest;
        plugins.push(manifest);
      }
    });

    res.json(plugins);
  } catch (error) {
    res.status(500).json({ error: "Failed to list plugins" });
  }
});

// Static routes to serve dynamic plugins and themes files
app.use("/api/static-plugins", express.static(PLUGINS_DIR));
app.use("/api/static-themes", express.static(THEMES_DIR));

// Serve production static frontend if available
const FRONTEND_DIST_DIR = path.join(WORKSPACE_DIR, "frontend", "dist");
if (fs.existsSync(FRONTEND_DIST_DIR)) {
  app.use(express.static(FRONTEND_DIST_DIR));
  app.get(/^(?!\/api).*$/, (req, res) => {
    res.sendFile(path.join(FRONTEND_DIST_DIR, "index.html"));
  });
}

// Dynamic Backend Plugin Loading
const loadedBackendPlugins = new Map<string, any>();

function loadBackendPlugins() {
  try {
    const pluginDirs = fs.readdirSync(PLUGINS_DIR);
    pluginDirs.forEach((pluginId) => {
      const manifestPath = path.join(PLUGINS_DIR, pluginId, "plugin.yaml");
      if (fs.existsSync(manifestPath)) {
        const manifest = yaml.load(fs.readFileSync(manifestPath, "utf8")) as PluginManifest;
        if (manifest.backendEntry) {
          const backendPath = path.join(PLUGINS_DIR, pluginId, manifest.backendEntry);
          if (fs.existsSync(backendPath)) {
            try {
              // Dynamic import of the plugin backend module
              import(backendPath).then((module) => {
                if (module.default && typeof module.default.registerRoutes === "function") {
                  module.default.registerRoutes(app);
                  loadedBackendPlugins.set(pluginId, module.default);
                  console.log(`Loaded backend plugin: ${pluginId}`);
                }
              });
            } catch (err) {
              console.error(`Failed to load backend plugin logic for ${pluginId}:`, err);
            }
          }
        }
      }
    });
  } catch (error) {
    console.error("Failed scanning backend plugins:", error);
  }
}

// Run backend plugins loading after Express app registers its core API
loadBackendPlugins();

// WebSocket Handler
wss.on("connection", (ws: WebSocket) => {
  console.log("Client connected via WebSocket");

  ws.on("message", (rawMessage: string) => {
    try {
      const message = JSON.parse(rawMessage);
      const { pluginId, type, payload } = message;

      // Check if there is a matching loaded plugin backend module that implements WebSocket handling
      if (pluginId && loadedBackendPlugins.has(pluginId)) {
        const plugin = loadedBackendPlugins.get(pluginId);
        if (typeof plugin.registerWebSocket === "function") {
          plugin.registerWebSocket(ws, { type, payload });
        }
      } else {
        // Echo test or default handler
        ws.send(JSON.stringify({ type: "pong", payload: "System OK" }));
      }
    } catch (err) {
      console.error("Failed processing ws message:", err);
    }
  });

  ws.on("close", () => {
    console.log("Client disconnected WebSocket");
  });
});

server.listen(PORT, () => {
  console.log(`Backend server running on http://localhost:${PORT}`);
});
