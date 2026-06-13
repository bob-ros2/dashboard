import React, { useEffect, useRef, useState } from "react";
import * as Lucide from "lucide-react";
import type { Settings, PanelConfig, PluginManifest } from "shared";
import { getBuiltinComponent } from "./components/builtins";

// Zoom Wrapper for Panels
interface PanelZoomWrapperProps {
  zoom: number;
  onWheel: (e: React.WheelEvent) => void;
  children: React.ReactNode;
}

const PanelZoomWrapper: React.FC<PanelZoomWrapperProps> = ({ zoom, onWheel, children }) => {
  return (
    <div 
      onWheel={onWheel}
      style={{ 
        width: "100%", 
        height: "100%", 
        position: "relative", 
        overflow: "hidden" 
      }}
    >
      <div
        style={{
          width: `${100 / zoom}%`,
          height: `${100 / zoom}%`,
          transform: `scale(${zoom})`,
          transformOrigin: "top left",
          position: "absolute",
          top: 0,
          left: 0
        }}
      >
        {children}
      </div>
    </div>
  );
};

// Initialize global window hooks for plugins
(window as any).React = React;
(window as any).Lucide = Lucide;

export default function App() {
  // Config state
  const [settings, setSettings] = useState<Settings | null>(null);
  const [layouts, setLayouts] = useState<string[]>([]);
  const [activeLayoutName, setActiveLayoutName] = useState("default");
  const [panels, setPanels] = useState<PanelConfig[]>([]);
  const [availablePlugins, setAvailablePlugins] = useState<PluginManifest[]>([]);
  const [themes, setThemes] = useState<any[]>([]);

  // Canvas Transform State
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [isPanning, setIsPanning] = useState(false);
  const panStart = useRef({ x: 0, y: 0 });

  // Sidebar sizing
  const [leftWidth, setLeftWidth] = useState(320);
  const [rightWidth, setRightWidth] = useState(320);
  const [topHeight, setTopHeight] = useState(240);
  const [bottomHeight, setBottomHeight] = useState(240);

  // Active side-panel tab states
  const [activeLeftTab, setActiveLeftTab] = useState<string | null>(null);
  const [activeRightTab, setActiveRightTab] = useState<string | null>(null);
  const [activeTopTab, setActiveTopTab] = useState<string | null>(null);
  const [activeBottomTab, setActiveBottomTab] = useState<string | null>(null);

  // Focus & UI States
  const [focusedPanelId, setFocusedPanelId] = useState<string | null>(null);
  const [fullscreenPanelId, setFullscreenPanelId] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isAddPanelOpen, setIsAddPanelOpen] = useState(false);
  
  // Dragging & Resizing Canvas panels
  const [draggedPanelId, setDraggedPanelId] = useState<string | null>(null);
  const [resizingPanelId, setResizingPanelId] = useState<string | null>(null);
  const [snapIndicator, setSnapIndicator] = useState<'left' | 'right' | 'top' | 'bottom' | null>(null);
  const [outerDock, setOuterDock] = useState<"vertical" | "horizontal">("horizontal");
  const dragOffset = useRef({ x: 0, y: 0 });
  const resizeStart = useRef({ w: 0, h: 0, x: 0, y: 0, px: 0, py: 0, direction: "" });
  const longPressTimer = useRef<number | null>(null);
  const mouseDownPos = useRef<{ x: number, y: number } | null>(null);

  // Refs for tracking DOM elements
  const workspaceRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);

  // Dynamic Plugin registry (loaded ESM bundles)
  const [externalPlugins, setExternalPlugins] = useState<Record<string, React.FC<any>>>({});

  // Shared WebSocket connection for plugin communications
  const sharedSocketRef = useRef<WebSocket | null>(null);
  const listenersMapRef = useRef<Map<string, Set<(payload: any) => void>>>(new Map());

  useEffect(() => {
    return () => {
      if (sharedSocketRef.current) {
        sharedSocketRef.current.close();
      }
    };
  }, []);

  // 1. Initial Data Fetching
  const loadInitialData = async () => {
    try {
      const settingsRes = await fetch("/api/settings");
      const settingsData = await settingsRes.json();
      setSettings(settingsData);

      const layoutsRes = await fetch("/api/layouts");
      const layoutsData = await layoutsRes.json();
      setLayouts(layoutsData);

      const pluginsRes = await fetch("/api/plugins");
      const pluginsData = await pluginsRes.json();
      setAvailablePlugins(pluginsData);

      const themesRes = await fetch("/api/themes");
      const themesData = await themesRes.json();
      setThemes(themesData);

      // Load active layout
      const activeName = "default";
      setActiveLayoutName(activeName);
      const layoutRes = await fetch(`/api/layouts/${activeName}`);
      const layoutData = await layoutRes.json();
      setPanels(layoutData.panels || []);

      // Load theme CSS assets
      applyTheme(settingsData.theme.active, themesData, settingsData.theme.overrides);
    } catch (err) {
      console.error("Failed to bootstrap application:", err);
    }
  };

  useEffect(() => {
    loadInitialData();
  }, []);

  useEffect(() => {
    const hasVertical = panels.some((p) => p.isDocked && (p.dockParentId === "left" || p.dockParentId === "right"));
    const hasHorizontal = panels.some((p) => p.isDocked && (p.dockParentId === "top" || p.dockParentId === "bottom"));

    if (hasVertical && !hasHorizontal) {
      setOuterDock("vertical");
    } else if (hasHorizontal && !hasVertical) {
      setOuterDock("horizontal");
    } else if (!hasVertical && !hasHorizontal) {
      setOuterDock("horizontal");
    }
  }, [panels]);

  useEffect(() => {
    const handleSpawn = (e: Event) => {
      const customEvent = e as CustomEvent;
      const { pluginId, title, config } = customEvent.detail;
      
      const plugin = availablePlugins.find((p) => p.id === pluginId);
      const defaultSizes: Record<string, { width: number; height: number }> = { 
        "org.bob.html-view": { width: 500, height: 600 } 
      };
      const width = plugin?.defaultSize.width || defaultSizes[pluginId]?.width || 400;
      const height = plugin?.defaultSize.height || defaultSizes[pluginId]?.height || 400;

      const newPanel = {
        id: `panel-${Date.now()}`,
        pluginId,
        title: title || plugin?.name || "New Panel",
        x: -pan.x + window.innerWidth / 2 - width / 2,
        y: -pan.y + window.innerHeight / 2 - height / 2,
        w: width,
        h: height,
        isDocked: false,
        config: config || {},
      };
      setPanels((prev) => [...prev, newPanel]);
    };

    window.addEventListener("dashboard:spawn-panel", handleSpawn);
    return () => window.removeEventListener("dashboard:spawn-panel", handleSpawn);
  }, [pan, availablePlugins]);

  // 2. Theme CSS Injection
  const applyTheme = (themeId: string, themePool: any[], overrides?: Record<string, string>) => {
    const theme = themePool.find((t) => t.id === themeId);
    if (!theme) return;

    // Apply main CSS file
    let link = document.getElementById("theme-css") as HTMLLinkElement;
    if (!link) {
      link = document.createElement("link");
      link.id = "theme-css";
      link.rel = "stylesheet";
      document.head.appendChild(link);
    }
    link.href = theme.cssUrl;

    // Inject variable custom properties
    const variables = { ...theme.variables, ...(overrides || {}) };
    Object.entries(variables).forEach(([name, value]) => {
      let cssName = name;
      if (name.startsWith("theme-")) {
        const prop = name.slice(6);
        if (prop === "bg") cssName = "bg-color";
        else if (prop === "text") cssName = "text-color";
        else if (prop === "accent") cssName = "accent-color";
        else if (prop === "font") cssName = "font-family";
        else cssName = `panel-${prop}`;
      }
      document.documentElement.style.setProperty(`--${cssName}`, value as string);
    });
  };

  // 3. Dynamic Plugin ESM Loader
  const getPluginComponent = (pluginId: string): React.FC<any> | null => {
    // 1. Check loaded dynamic external plugins first
    if (externalPlugins[pluginId]) {
      return externalPlugins[pluginId];
    }
    // 2. Trigger dynamic fetch in background if not already loaded and manifest exists
    const manifest = availablePlugins.find((p) => p.id === pluginId);
    if (manifest && !externalPlugins[pluginId]) {
      loadPluginBundle(manifest);
    }
    // 3. Fallback immediately to builtin compiled react components
    return getBuiltinComponent(pluginId);
  };

  const loadPluginBundle = async (manifest: PluginManifest) => {
    try {
      const url = `/api/static-plugins/${manifest.id}/${manifest.entry}`;
      const module = await import(/* @vite-ignore */ url);
      if (module.default) {
        setExternalPlugins((prev) => ({ ...prev, [manifest.id]: module.default }));
      }
    } catch (err) {
      console.warn(`Could not load ESM plugin bundle for ${manifest.id}. Using builtin fallback.`);
    }
  };

  // 4. Keyboard Shortcuts Trigger
  const triggerShortcutAction = (action: string) => {
    switch (action) {
      case "panel-fullscreen":
        if (focusedPanelId) {
          setFullscreenPanelId((prev) => (prev ? null : focusedPanelId));
        }
        break;
      case "panel-close":
        if (focusedPanelId) {
          closePanel(focusedPanelId);
        }
        break;
      case "panel-focus-next":
        cycleFocus(true);
        break;
      case "panel-focus-prev":
        cycleFocus(false);
        break;
      case "canvas-zoom-in":
        zoomIn();
        break;
      case "canvas-zoom-out":
        zoomOut();
        break;
      case "canvas-zoom-reset":
        resetView();
        break;
      case "workspace-save":
        saveCurrentLayout();
        break;
      default:
        break;
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!settings) return;
      
      const keys: string[] = [];
      if (e.ctrlKey) keys.push("ctrl");
      if (e.altKey) keys.push("alt");
      if (e.shiftKey) keys.push("shift");
      
      if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
      
      let keyName = e.key.toLowerCase();
      if (keyName === " ") keyName = "space";
      if (keyName === "=") keyName = "equal";
      
      keys.push(keyName);
      const pressedCombo = keys.join("+");

      const matchedAction = Object.entries(settings.shortcuts).find(
        ([_, combo]) => combo.toLowerCase() === pressedCombo
      );

      if (matchedAction) {
        e.preventDefault();
        triggerShortcutAction(matchedAction[0]);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [settings, focusedPanelId, panels, zoom, pan]);

  // Shortcut Helpers
  const cycleFocus = (forward: boolean) => {
    if (panels.length === 0) return;
    const activePanels = panels.filter(p => !p.isDocked);
    if (activePanels.length === 0) return;
    
    const currentIndex = activePanels.findIndex((p) => p.id === focusedPanelId);
    let nextIndex = 0;
    if (forward) {
      nextIndex = currentIndex === -1 || currentIndex === activePanels.length - 1 ? 0 : currentIndex + 1;
    } else {
      nextIndex = currentIndex === -1 || currentIndex === 0 ? activePanels.length - 1 : currentIndex - 1;
    }
    setFocusedPanelId(activePanels[nextIndex].id);
  };

  const zoomIn = () => setZoom((z) => Math.min(z + 0.1, 3));
  const zoomOut = () => setZoom((z) => Math.max(z - 0.1, 0.3));
  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const changePanelZoom = (panelId: string, direction: number) => {
    setPanels((prev) =>
      prev.map((p) => {
        if (p.id === panelId) {
          const currentZoom = p.zoom || 1.0;
          const zoomSpeed = 0.1;
          const nextZoom = Math.min(Math.max(currentZoom + direction * zoomSpeed, 0.3), 3.0);
          return { ...p, zoom: parseFloat(nextZoom.toFixed(2)) };
        }
        return p;
      })
    );
  };

  const resetPanelZoom = (panelId: string) => {
    setPanels((prev) =>
      prev.map((p) => {
        if (p.id === panelId) {
          return { ...p, zoom: 1.0 };
        }
        return p;
      })
    );
  };

  const handlePanelContentWheel = (panelId: string, e: React.WheelEvent) => {
    if (e.ctrlKey) {
      e.preventDefault();
      e.stopPropagation();
      const direction = e.deltaY < 0 ? 1 : -1;
      changePanelZoom(panelId, direction);
    }
  };

  // 5. Canvas Drag & Mouse Navigation (Panning)
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    // Middle mouse click or spacebar holds trigger panning
    if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
      e.preventDefault();
      setIsPanning(true);
      panStart.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent) => {
    if (isPanning) {
      setPan({
        x: e.clientX - panStart.current.x,
        y: e.clientY - panStart.current.y,
      });
    }
  };

  const handleCanvasMouseUp = () => {
    setIsPanning(false);
  };

  const handleCanvasWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey) {
      // Zoom
      e.preventDefault();
      const zoomFactor = settings?.windowManager.canvasZoomSpeed || 0.1;
      const direction = e.deltaY < 0 ? 1 : -1;
      setZoom((z) => Math.min(Math.max(z + direction * zoomFactor, 0.3), 3));
    }
  };

  const clearLongPressTimer = () => {
    if (longPressTimer.current) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handlePanelMouseDown = (panelId: string, e: React.MouseEvent) => {
    const panel = panels.find((p) => p.id === panelId);
    if (!panel || panel.isDocked) return;

    const target = e.target as HTMLElement;
    if (
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "BUTTON" ||
      target.tagName === "SELECT" ||
      target.tagName === "OPTION" ||
      target.closest(".panel-control-btn") ||
      target.closest("button")
    ) {
      return;
    }

    setFocusedPanelId(panelId);
    const clientX = e.clientX;
    const clientY = e.clientY;
    mouseDownPos.current = { x: clientX, y: clientY };

    if (longPressTimer.current) {
      window.clearTimeout(longPressTimer.current);
    }

    longPressTimer.current = window.setTimeout(() => {
      setDraggedPanelId(panelId);
      dragOffset.current = {
        x: clientX / zoom - panel.x,
        y: clientY / zoom - panel.y,
      };
      longPressTimer.current = null;
    }, 500);
  };

  // 6. Panel Dragging (Accounting for Zoom scale!)
  const startPanelDrag = (panelId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setFocusedPanelId(panelId);
    
    const panel = panels.find((p) => p.id === panelId);
    if (!panel || panel.isDocked) return;

    setDraggedPanelId(panelId);
    // Divide client offset by zoom factor so drag speed matches mouse speed
    dragOffset.current = {
      x: e.clientX / zoom - panel.x,
      y: e.clientY / zoom - panel.y,
    };
  };

  const handleGlobalMouseMove = (e: MouseEvent) => {
    if (longPressTimer.current && mouseDownPos.current) {
      const dist = Math.hypot(e.clientX - mouseDownPos.current.x, e.clientY - mouseDownPos.current.y);
      if (dist > 5) {
        clearLongPressTimer();
      }
    }

    if (draggedPanelId || resizingPanelId) {
      if (e.buttons === 0) {
        handleGlobalMouseUp();
        return;
      }
    }

    if (draggedPanelId) {
      // Snapping guide logic (edges of the viewport + docked windows)
      const mouseX = e.clientX;
      const mouseY = e.clientY;

      const screenW = window.innerWidth;
      const screenH = window.innerHeight;
      const headerHeight = 50;

      const leftActive = panels.some((p) => p.isDocked && p.dockParentId === "left");
      const rightActive = panels.some((p) => p.isDocked && p.dockParentId === "right");
      const topActive = panels.some((p) => p.isDocked && p.dockParentId === "top");
      const bottomActive = panels.some((p) => p.isDocked && p.dockParentId === "bottom");

      // Margins for snapping:
      // When a dock side is active, we check a narrow band (+/- 5px) around its inner border.
      // When a dock side is not active, we check the outer edge of the workspace (0, screenW, headerHeight, screenH).
      const SNAP_MARGIN = 5;

      const borderLeft = leftActive ? leftWidth : 0;
      const borderRight = rightActive ? screenW - rightWidth : screenW;
      const borderTop = topActive ? headerHeight + topHeight : headerHeight;
      const borderBottom = bottomActive ? screenH - bottomHeight : screenH;

      const distLeft = Math.abs(mouseX - borderLeft);
      const distRight = Math.abs(mouseX - borderRight);
      const distTop = Math.abs(mouseY - borderTop);
      const distBottom = Math.abs(mouseY - borderBottom);

      let sector: "left" | "right" | "top" | "bottom" | null = null;
      if (outerDock === "vertical") {
        if (distLeft <= SNAP_MARGIN) {
          sector = "left";
        } else if (distRight <= SNAP_MARGIN) {
          sector = "right";
        } else {
          if (distTop <= SNAP_MARGIN) {
            sector = "top";
          } else if (distBottom <= SNAP_MARGIN) {
            sector = "bottom";
          }
        }
      } else {
        if (distTop <= SNAP_MARGIN) {
          sector = "top";
        } else if (distBottom <= SNAP_MARGIN) {
          sector = "bottom";
        } else {
          if (distLeft <= SNAP_MARGIN) {
            sector = "left";
          } else if (distRight <= SNAP_MARGIN) {
            sector = "right";
          }
        }
      }

      setSnapIndicator(sector);

      // Normal movement updates
      setPanels((prev) =>
        prev.map((p) => {
          if (p.id === draggedPanelId) {
            let nextX = e.clientX / zoom - dragOffset.current.x;
            let nextY = e.clientY / zoom - dragOffset.current.y;
            
            // Snap to grid if active
            if (settings?.windowManager.snapToGrid) {
              const g = settings.windowManager.gridSize;
              nextX = Math.round(nextX / g) * g;
              nextY = Math.round(nextY / g) * g;
            }

            return { ...p, x: nextX, y: nextY };
          }
          return p;
        })
      );
    }

    if (resizingPanelId) {
      // Resize panel
      const panel = panels.find((p) => p.id === resizingPanelId);
      if (!panel) return;

      const deltaX = (e.clientX - resizeStart.current.x) / zoom;
      const deltaY = (e.clientY - resizeStart.current.y) / zoom;

      const { w, h, px, py, direction } = resizeStart.current;

      let nextW = w;
      let nextH = h;
      let nextX = panel.x;
      let nextY = panel.y;

      if (direction.includes("e")) {
        nextW = Math.max(w + deltaX, 150);
      } else if (direction.includes("w")) {
        nextW = Math.max(w - deltaX, 150);
        nextX = px + (w - nextW);
      }

      if (direction.includes("s")) {
        nextH = Math.max(h + deltaY, 100);
      } else if (direction.includes("n")) {
        nextH = Math.max(h - deltaY, 100);
        nextY = py + (h - nextH);
      }

      if (panel.aspectRatio) {
        if (direction.includes("e") || direction.includes("w")) {
          nextH = nextW / panel.aspectRatio;
          if (direction.includes("n")) {
            nextY = py + (h - nextH);
          }
        } else {
          nextW = nextH * panel.aspectRatio;
          if (direction.includes("w")) {
            nextX = px + (w - nextW);
          }
        }
      }

      setPanels((prev) =>
        prev.map((p) => {
          if (p.id === resizingPanelId) {
            return { ...p, w: nextW, h: nextH, x: nextX, y: nextY };
          }
          return p;
        })
      );
    }
  };

  const handleGlobalMouseUp = () => {
    clearLongPressTimer();
    if (draggedPanelId && snapIndicator) {
      // Dock panel directly!
      dockPanel(draggedPanelId, snapIndicator);
    }
    setSnapIndicator(null);
    setDraggedPanelId(null);
    setResizingPanelId(null);
  };

  useEffect(() => {
    window.addEventListener("mousemove", handleGlobalMouseMove);
    window.addEventListener("mouseup", handleGlobalMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleGlobalMouseMove);
      window.removeEventListener("mouseup", handleGlobalMouseUp);
    };
  }, [draggedPanelId, resizingPanelId, snapIndicator, zoom, panels, settings, leftWidth, rightWidth, topHeight, bottomHeight, outerDock]);

  // 7. Panel Resizing
  const startPanelResize = (panelId: string, direction: string, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const panel = panels.find((p) => p.id === panelId);
    if (!panel) return;

    setResizingPanelId(panelId);
    resizeStart.current = {
      w: panel.w,
      h: panel.h,
      x: e.clientX,
      y: e.clientY,
      px: panel.x,
      py: panel.y,
      direction: direction,
    };
  };

  // 8. Docking & Undocking Actions
  const dockPanel = (panelId: string, sector: "left" | "right" | "top" | "bottom") => {
    setPanels((prev) =>
      prev.map((p) => {
        if (p.id === panelId) {
          return { ...p, isDocked: true, dockParentId: sector };
        }
        return p;
      })
    );
    // Select docked tab
    if (sector === "left") setActiveLeftTab(panelId);
    if (sector === "right") setActiveRightTab(panelId);
    if (sector === "top") setActiveTopTab(panelId);
    if (sector === "bottom") setActiveBottomTab(panelId);
    
    if (fullscreenPanelId === panelId) setFullscreenPanelId(null);
  };

  const undockPanel = (panelId: string) => {
    setPanels((prev) =>
      prev.map((p) => {
        if (p.id === panelId) {
          // Put back on canvas center at default coordinates
          return {
            ...p,
            isDocked: false,
            dockParentId: undefined,
            x: -pan.x + window.innerWidth / 2 - p.w / 2,
            y: -pan.y + window.innerHeight / 2 - p.h / 2,
          };
        }
        return p;
      })
    );
    
    // Clear tab selects
    setPanels((prev) => {
      const lefts = prev.filter(p => p.isDocked && p.dockParentId === "left" && p.id !== panelId);
      if (lefts.length > 0) setActiveLeftTab(lefts[0].id);
      else setActiveLeftTab(null);

      const rights = prev.filter(p => p.isDocked && p.dockParentId === "right" && p.id !== panelId);
      if (rights.length > 0) setActiveRightTab(rights[0].id);
      else setActiveRightTab(null);

      const tops = prev.filter(p => p.isDocked && p.dockParentId === "top" && p.id !== panelId);
      if (tops.length > 0) setActiveTopTab(tops[0].id);
      else setActiveTopTab(null);

      const bottoms = prev.filter(p => p.isDocked && p.dockParentId === "bottom" && p.id !== panelId);
      if (bottoms.length > 0) setActiveBottomTab(bottoms[0].id);
      else setActiveBottomTab(null);

      return prev;
    });
  };

  const closePanel = (panelId: string) => {
    setPanels((prev) => prev.filter((p) => p.id !== panelId));
    if (focusedPanelId === panelId) setFocusedPanelId(null);
    if (fullscreenPanelId === panelId) setFullscreenPanelId(null);
  };

  const spawnPanel = (pluginId: string) => {
    const plugin = availablePlugins.find((p) => p.id === pluginId);
    
    const defaultSizes: Record<string, { width: number; height: number; name: string }> = {
      "org.bob.chat-input": { width: 400, height: 500, name: "Chat Console" },
      "org.bob.ssh-terminal": { width: 600, height: 400, name: "SSH Terminal" },
      "org.bob.video-player": { width: 640, height: 360, name: "Video Player" },
      "org.bob.image-viewer": { width: 500, height: 400, name: "Image Viewer" },
      "org.bob.markdown-stream": { width: 500, height: 500, name: "Markdown Stream" },
      "org.bob.html-view": { width: 500, height: 400, name: "HTML Viewer" },
      "org.bob.web-browser": { width: 800, height: 600, name: "Web Browser" },
    };

    const name = plugin?.name || defaultSizes[pluginId]?.name || "Unknown Widget";
    const width = plugin?.defaultSize.width || defaultSizes[pluginId]?.width || 400;
    const height = plugin?.defaultSize.height || defaultSizes[pluginId]?.height || 300;

    const newPanel: PanelConfig = {
      id: `panel-${Date.now()}`,
      pluginId: pluginId,
      title: `${name} #${panels.length + 1}`,
      x: -pan.x + window.innerWidth / 2 - width / 2,
      y: -pan.y + window.innerHeight / 2 - height / 2,
      w: width,
      h: height,
      isDocked: false,
      config: {},
    };

    setPanels((prev) => [...prev, newPanel]);
    setIsAddPanelOpen(false);
  };

  const saveCurrentLayout = async () => {
    try {
      const response = await fetch(`/api/layouts/${activeLayoutName}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layoutName: activeLayoutName, panels }),
      });
      if (response.ok) {
        alert("Layout saved successfully!");
      }
    } catch (err) {
      alert("Failed to save layout.");
    }
  };

  const getWebSocketHost = () => {
    const isDev = window.location.port === "5173";
    return isDev ? `${window.location.hostname}:5000` : window.location.host;
  };

  const getSharedSocket = (): WebSocket => {
    if (sharedSocketRef.current && 
        (sharedSocketRef.current.readyState === WebSocket.OPEN || 
         sharedSocketRef.current.readyState === WebSocket.CONNECTING)) {
      return sharedSocketRef.current;
    }

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const host = getWebSocketHost();
    const ws = new WebSocket(`${protocol}//${host}`);

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.pluginId && msg.type) {
          const key = `${msg.pluginId}:${msg.type}`;
          const callbacks = listenersMapRef.current.get(key);
          if (callbacks) {
            callbacks.forEach((cb) => {
              try {
                cb(msg.payload);
              } catch (e) {
                console.error("Error in plugin listener callback:", e);
              }
            });
          }
        }
      } catch (e) {
        // Ignore parsing errors for non-JSON or other formats
      }
    };

    ws.onclose = () => {
      sharedSocketRef.current = null;
      // Reconnect if we still have active listeners
      if (listenersMapRef.current.size > 0) {
        setTimeout(() => {
          if (listenersMapRef.current.size > 0) {
            getSharedSocket();
          }
        }, 3000);
      }
    };

    ws.onerror = () => {
      ws.close();
      sharedSocketRef.current = null;
    };

    sharedSocketRef.current = ws;
    return ws;
  };

  // 9. Send messaging callback API hook (SDK connection)
  const sendPluginMessage = (pluginId: string, type: string, payload: any) => {
    const ws = getSharedSocket();
    const msg = JSON.stringify({ pluginId, type, payload });
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(msg);
    } else {
      const handleOpen = () => {
        ws.send(msg);
        ws.removeEventListener("open", handleOpen);
      };
      ws.addEventListener("open", handleOpen);
    }
  };

  const registerPluginListener = (pluginId: string, type: string, callback: (payload: any) => void) => {
    getSharedSocket();

    const key = `${pluginId}:${type}`;
    if (!listenersMapRef.current.has(key)) {
      listenersMapRef.current.set(key, new Set());
    }
    listenersMapRef.current.get(key)!.add(callback);

    return () => {
      const callbacks = listenersMapRef.current.get(key);
      if (callbacks) {
        callbacks.delete(callback);
        if (callbacks.size === 0) {
          listenersMapRef.current.delete(key);
        }
      }
    };
  };

  // Split panels lists
  const leftDockedPanels = panels.filter((p) => p.isDocked && p.dockParentId === "left");
  const rightDockedPanels = panels.filter((p) => p.isDocked && p.dockParentId === "right");
  const topDockedPanels = panels.filter((p) => p.isDocked && p.dockParentId === "top");
  const bottomDockedPanels = panels.filter((p) => p.isDocked && p.dockParentId === "bottom");
  const floatingPanels = panels.filter((p) => !p.isDocked);

  // Set default tabs if empty but panels exist
  useEffect(() => {
    if (leftDockedPanels.length > 0 && !activeLeftTab) setActiveLeftTab(leftDockedPanels[0].id);
    if (rightDockedPanels.length > 0 && !activeRightTab) setActiveRightTab(rightDockedPanels[0].id);
    if (topDockedPanels.length > 0 && !activeTopTab) setActiveTopTab(topDockedPanels[0].id);
    if (bottomDockedPanels.length > 0 && !activeBottomTab) setActiveBottomTab(bottomDockedPanels[0].id);
  }, [panels]);

  // Define layout elements for reuse based on outerDock priority
  const leftDock = leftDockedPanels.length > 0 && (
    <div style={{ width: `${leftWidth}px`, borderRight: "1px solid rgba(255,255,255,0.08)", position: "relative", display: "flex", flexDirection: "column", zIndex: 2 }}>
      <div style={{ display: "flex", background: "rgba(0,0,0,0.15)", borderBottom: "1px solid rgba(255,255,255,0.05)", overflowX: "auto" }}>
        {leftDockedPanels.map((p) => (
          <button
            key={p.id}
            onClick={() => setActiveLeftTab(p.id)}
            style={{
              padding: "8px 12px",
              border: "none",
              background: activeLeftTab === p.id ? "var(--panel-bg)" : "transparent",
              color: activeLeftTab === p.id ? "var(--accent-color)" : "var(--text-color)",
              cursor: "pointer",
              fontSize: "0.8rem",
              whiteSpace: "nowrap",
              borderRight: "1px solid rgba(255,255,255,0.05)"
            }}
          >
            {p.title}
          </button>
        ))}
      </div>
      <div style={{ flex: 1, position: "relative", background: "var(--panel-bg)", minWidth: 0, minHeight: 0, overflow: "hidden" }}>
        {leftDockedPanels.map((p) => {
          const PluginComp = getPluginComponent(p.pluginId);
          return (
            <div key={p.id} className="docked-panel" style={{ display: activeLeftTab === p.id ? "block" : "none", height: "100%", position: "relative" }}>
              <div className="docked-panel-controls" style={{ position: "absolute", top: "6px", right: "6px", zIndex: 10, display: "flex", gap: "6px" }}>
                <button onClick={() => changePanelZoom(p.id, 1)} title="Zoom In" className="panel-control-btn"><Lucide.ZoomIn size={14} /></button>
                <button onClick={() => changePanelZoom(p.id, -1)} title="Zoom Out" className="panel-control-btn"><Lucide.ZoomOut size={14} /></button>
                <button onClick={() => resetPanelZoom(p.id)} title="Reset Zoom" className="panel-control-btn"><Lucide.RotateCcw size={14} /></button>
                <button onClick={() => undockPanel(p.id)} title="Undock window" className="panel-control-btn"><Lucide.Maximize2 size={14} /></button>
                <button onClick={() => closePanel(p.id)} title="Close" className="panel-control-btn"><Lucide.X size={14} /></button>
              </div>
              {PluginComp && (
                <PanelZoomWrapper zoom={p.zoom || 1.0} onWheel={(e) => handlePanelContentWheel(p.id, e)}>
                  <PluginComp
                    instanceId={p.id}
                    config={p.config}
                    updateConfig={(nc: any) => setPanels(prev => prev.map(pa => pa.id === p.id ? { ...pa, title: nc.title !== undefined ? nc.title : (nc.streamName !== undefined ? nc.streamName : pa.title), config: { ...pa.config, ...nc } } : pa))}
                    isFocused={focusedPanelId === p.id}
                    isFullscreen={false}
                    sendMessageToBackend={(t: string, pl: any) => sendPluginMessage(p.pluginId, t, pl)}
                    registerBackendListener={(t: string, cb: any) => registerPluginListener(p.pluginId, t, cb)}
                  />
                </PanelZoomWrapper>
              )}
            </div>
          );
        })}
      </div>
      {/* Vertical Resize handle */}
      <div 
        onMouseDown={(e) => {
          const startW = leftWidth;
          const startX = e.clientX;
          const doDrag = (ev: MouseEvent) => setLeftWidth(Math.max(150, startW + (ev.clientX - startX)));
          const stopDrag = () => {
            window.removeEventListener("mousemove", doDrag);
            window.removeEventListener("mouseup", stopDrag);
          };
          window.addEventListener("mousemove", doDrag);
          window.addEventListener("mouseup", stopDrag);
        }}
        style={{ width: "4px", cursor: "col-resize", position: "absolute", right: "-2px", top: 0, bottom: 0, zIndex: 5 }} 
      />
    </div>
  );

  const rightDock = rightDockedPanels.length > 0 && (
    <div style={{ width: `${rightWidth}px`, borderLeft: "1px solid rgba(255,255,255,0.08)", position: "relative", display: "flex", flexDirection: "column", zIndex: 2 }}>
      <div style={{ display: "flex", background: "rgba(0,0,0,0.15)", borderBottom: "1px solid rgba(255,255,255,0.05)", overflowX: "auto" }}>
        {rightDockedPanels.map((p) => (
          <button
            key={p.id}
            onClick={() => setActiveRightTab(p.id)}
            style={{
              padding: "8px 12px",
              border: "none",
              background: activeRightTab === p.id ? "var(--panel-bg)" : "transparent",
              color: activeRightTab === p.id ? "var(--accent-color)" : "var(--text-color)",
              cursor: "pointer",
              fontSize: "0.8rem",
              whiteSpace: "nowrap",
              borderRight: "1px solid rgba(255,255,255,0.05)"
            }}
          >
            {p.title}
          </button>
        ))}
      </div>
      <div style={{ flex: 1, position: "relative", background: "var(--panel-bg)", minWidth: 0, minHeight: 0, overflow: "hidden" }}>
        {rightDockedPanels.map((p) => {
          const PluginComp = getPluginComponent(p.pluginId);
          return (
            <div key={p.id} className="docked-panel" style={{ display: activeRightTab === p.id ? "block" : "none", height: "100%", position: "relative" }}>
              <div className="docked-panel-controls" style={{ position: "absolute", top: "6px", right: "6px", zIndex: 10, display: "flex", gap: "6px" }}>
                <button onClick={() => changePanelZoom(p.id, 1)} title="Zoom In" className="panel-control-btn"><Lucide.ZoomIn size={14} /></button>
                <button onClick={() => changePanelZoom(p.id, -1)} title="Zoom Out" className="panel-control-btn"><Lucide.ZoomOut size={14} /></button>
                <button onClick={() => resetPanelZoom(p.id)} title="Reset Zoom" className="panel-control-btn"><Lucide.RotateCcw size={14} /></button>
                <button onClick={() => undockPanel(p.id)} title="Undock window" className="panel-control-btn"><Lucide.Maximize2 size={14} /></button>
                <button onClick={() => closePanel(p.id)} title="Close" className="panel-control-btn"><Lucide.X size={14} /></button>
              </div>
              {PluginComp && (
                <PanelZoomWrapper zoom={p.zoom || 1.0} onWheel={(e) => handlePanelContentWheel(p.id, e)}>
                  <PluginComp
                    instanceId={p.id}
                    config={p.config}
                    updateConfig={(nc: any) => setPanels(prev => prev.map(pa => pa.id === p.id ? { ...pa, title: nc.title !== undefined ? nc.title : (nc.streamName !== undefined ? nc.streamName : pa.title), config: { ...pa.config, ...nc } } : pa))}
                    isFocused={focusedPanelId === p.id}
                    isFullscreen={false}
                    sendMessageToBackend={(t: string, pl: any) => sendPluginMessage(p.pluginId, t, pl)}
                    registerBackendListener={(t: string, cb: any) => registerPluginListener(p.pluginId, t, cb)}
                  />
                </PanelZoomWrapper>
              )}
            </div>
          );
        })}
      </div>
      {/* Vertical Resize handle */}
      <div 
        onMouseDown={(e) => {
          const startW = rightWidth;
          const startX = e.clientX;
          const doDrag = (ev: MouseEvent) => setRightWidth(Math.max(150, startW - (ev.clientX - startX)));
          const stopDrag = () => {
            window.removeEventListener("mousemove", doDrag);
            window.removeEventListener("mouseup", stopDrag);
          };
          window.addEventListener("mousemove", doDrag);
          window.addEventListener("mouseup", stopDrag);
        }}
        style={{ width: "4px", cursor: "col-resize", position: "absolute", left: "-2px", top: 0, bottom: 0, zIndex: 5 }} 
      />
    </div>
  );

  const topDock = topDockedPanels.length > 0 && (
    <div style={{ height: `${topHeight}px`, borderBottom: "1px solid rgba(255,255,255,0.08)", position: "relative", display: "flex", flexDirection: "column", zIndex: 2 }}>
      <div style={{ display: "flex", background: "rgba(0,0,0,0.15)", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
        {topDockedPanels.map((p) => (
          <button
            key={p.id}
            onClick={() => setActiveTopTab(p.id)}
            style={{
              padding: "8px 16px",
              border: "none",
              background: activeTopTab === p.id ? "var(--panel-bg)" : "transparent",
              color: activeTopTab === p.id ? "var(--accent-color)" : "var(--text-color)",
              cursor: "pointer",
              fontSize: "0.85rem",
              borderRight: "1px solid rgba(255,255,255,0.05)"
            }}
          >
            {p.title}
          </button>
        ))}
      </div>
      <div style={{ flex: 1, position: "relative", background: "var(--panel-bg)", minWidth: 0, minHeight: 0, overflow: "hidden" }}>
        {topDockedPanels.map((p) => {
          const PluginComp = getPluginComponent(p.pluginId);
          return (
            <div key={p.id} className="docked-panel" style={{ display: activeTopTab === p.id ? "block" : "none", height: "100%", position: "relative" }}>
              <div className="docked-panel-controls" style={{ position: "absolute", top: "6px", right: "6px", zIndex: 10, display: "flex", gap: "6px" }}>
                <button onClick={() => changePanelZoom(p.id, 1)} title="Zoom In" className="panel-control-btn"><Lucide.ZoomIn size={14} /></button>
                <button onClick={() => changePanelZoom(p.id, -1)} title="Zoom Out" className="panel-control-btn"><Lucide.ZoomOut size={14} /></button>
                <button onClick={() => resetPanelZoom(p.id)} title="Reset Zoom" className="panel-control-btn"><Lucide.RotateCcw size={14} /></button>
                <button onClick={() => undockPanel(p.id)} title="Undock window" className="panel-control-btn"><Lucide.Maximize2 size={14} /></button>
                <button onClick={() => closePanel(p.id)} title="Close" className="panel-control-btn"><Lucide.X size={14} /></button>
              </div>
              {PluginComp && (
                <PanelZoomWrapper zoom={p.zoom || 1.0} onWheel={(e) => handlePanelContentWheel(p.id, e)}>
                  <PluginComp
                    instanceId={p.id}
                    config={p.config}
                    updateConfig={(nc: any) => setPanels(prev => prev.map(pa => pa.id === p.id ? { ...pa, title: nc.title !== undefined ? nc.title : (nc.streamName !== undefined ? nc.streamName : pa.title), config: { ...pa.config, ...nc } } : pa))}
                    isFocused={focusedPanelId === p.id}
                    isFullscreen={false}
                    sendMessageToBackend={(t: string, pl: any) => sendPluginMessage(p.pluginId, t, pl)}
                    registerBackendListener={(t: string, cb: any) => registerPluginListener(p.pluginId, t, cb)}
                  />
                </PanelZoomWrapper>
              )}
            </div>
          );
        })}
      </div>
      {/* Horizontal Resize handle */}
      <div 
        onMouseDown={(e) => {
          const startH = topHeight;
          const startY = e.clientY;
          const doDrag = (ev: MouseEvent) => setTopHeight(Math.max(100, startH + (ev.clientY - startY)));
          const stopDrag = () => {
            window.removeEventListener("mousemove", doDrag);
            window.removeEventListener("mouseup", stopDrag);
          };
          window.addEventListener("mousemove", doDrag);
          window.addEventListener("mouseup", stopDrag);
        }}
        style={{ height: "4px", cursor: "row-resize", position: "absolute", bottom: "-2px", left: 0, right: 0, zIndex: 5 }} 
      />
    </div>
  );

  const bottomDock = bottomDockedPanels.length > 0 && (
    <div style={{ height: `${bottomHeight}px`, borderTop: "1px solid rgba(255,255,255,0.08)", position: "relative", display: "flex", flexDirection: "column", zIndex: 2 }}>
      <div style={{ display: "flex", background: "rgba(0,0,0,0.15)", borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
        {bottomDockedPanels.map((p) => (
          <button
            key={p.id}
            onClick={() => setActiveBottomTab(p.id)}
            style={{
              padding: "8px 16px",
              border: "none",
              background: activeBottomTab === p.id ? "var(--panel-bg)" : "transparent",
              color: activeBottomTab === p.id ? "var(--accent-color)" : "var(--text-color)",
              cursor: "pointer",
              fontSize: "0.85rem",
              borderRight: "1px solid rgba(255,255,255,0.05)"
            }}
          >
            {p.title}
          </button>
        ))}
      </div>
      <div style={{ flex: 1, position: "relative", background: "var(--panel-bg)", minWidth: 0, minHeight: 0, overflow: "hidden" }}>
        {bottomDockedPanels.map((p) => {
          const PluginComp = getPluginComponent(p.pluginId);
          return (
            <div key={p.id} className="docked-panel" style={{ display: activeBottomTab === p.id ? "block" : "none", height: "100%", position: "relative" }}>
              <div className="docked-panel-controls" style={{ position: "absolute", top: "6px", right: "6px", zIndex: 10, display: "flex", gap: "6px" }}>
                <button onClick={() => changePanelZoom(p.id, 1)} title="Zoom In" className="panel-control-btn"><Lucide.ZoomIn size={14} /></button>
                <button onClick={() => changePanelZoom(p.id, -1)} title="Zoom Out" className="panel-control-btn"><Lucide.ZoomOut size={14} /></button>
                <button onClick={() => resetPanelZoom(p.id)} title="Reset Zoom" className="panel-control-btn"><Lucide.RotateCcw size={14} /></button>
                <button onClick={() => undockPanel(p.id)} title="Undock window" className="panel-control-btn"><Lucide.Maximize2 size={14} /></button>
                <button onClick={() => closePanel(p.id)} title="Close" className="panel-control-btn"><Lucide.X size={14} /></button>
              </div>
              {PluginComp && (
                <PanelZoomWrapper zoom={p.zoom || 1.0} onWheel={(e) => handlePanelContentWheel(p.id, e)}>
                  <PluginComp
                    instanceId={p.id}
                    config={p.config}
                    updateConfig={(nc: any) => setPanels(prev => prev.map(pa => pa.id === p.id ? { ...pa, title: nc.title !== undefined ? nc.title : (nc.streamName !== undefined ? nc.streamName : pa.title), config: { ...pa.config, ...nc } } : pa))}
                    isFocused={focusedPanelId === p.id}
                    isFullscreen={false}
                    sendMessageToBackend={(t: string, pl: any) => sendPluginMessage(p.pluginId, t, pl)}
                    registerBackendListener={(t: string, cb: any) => registerPluginListener(p.pluginId, t, cb)}
                  />
                </PanelZoomWrapper>
              )}
            </div>
          );
        })}
      </div>
      {/* Horizontal Resize handle */}
      <div 
        onMouseDown={(e) => {
          const startH = bottomHeight;
          const startY = e.clientY;
          const doDrag = (ev: MouseEvent) => setBottomHeight(Math.max(100, startH - (ev.clientY - startY)));
          const stopDrag = () => {
            window.removeEventListener("mousemove", doDrag);
            window.removeEventListener("mouseup", stopDrag);
          };
          window.addEventListener("mousemove", doDrag);
          window.addEventListener("mouseup", stopDrag);
        }}
        style={{ height: "4px", cursor: "row-resize", position: "absolute", top: "-2px", left: 0, right: 0, zIndex: 5 }} 
      />
    </div>
  );

  const renderCanvas = () => {
    return (
      <div
        ref={workspaceRef}
        onMouseDown={handleCanvasMouseDown}
        onMouseMove={handleCanvasMouseMove}
        onMouseUp={handleCanvasMouseUp}
        onMouseLeave={handleCanvasMouseUp}
        onWheel={handleCanvasWheel}
        style={{
          flex: 1,
          position: "relative",
          overflow: "visible",
          cursor: isPanning ? "grabbing" : "default",
          backgroundImage: "radial-gradient(rgba(255,255,255,0.06) 1.2px, transparent 1.2px)",
          backgroundSize: "20px 20px"
        }}
      >
        <div
          ref={canvasRef}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: "0 0",
            pointerEvents: isPanning ? "none" : "auto",
            transition: isPanning ? "none" : "transform 0.08s ease-out",
            zIndex: 3
          }}
        >
          {floatingPanels.map((p) => {
            const PluginComponent = getPluginComponent(p.pluginId);
            const isFocused = focusedPanelId === p.id;
            
            return (
              <div
                key={p.id}
                onClick={(e) => { e.stopPropagation(); setFocusedPanelId(p.id); }}
                style={{
                  position: "absolute",
                  left: `${p.x}px`,
                  top: `${p.y}px`,
                  width: `${p.w}px`,
                  height: `${p.h}px`,
                  zIndex: isFocused ? 5 : 2
                }}
              >
                {/* Resize Handles (8 directions) */}
                <div onMouseDown={(e) => startPanelResize(p.id, "n", e)} style={{ position: "absolute", top: "-5px", left: "5px", right: "5px", height: "10px", cursor: "n-resize", zIndex: 15 }} />
                <div onMouseDown={(e) => startPanelResize(p.id, "s", e)} style={{ position: "absolute", bottom: "-5px", left: "5px", right: "5px", height: "10px", cursor: "s-resize", zIndex: 15 }} />
                <div onMouseDown={(e) => startPanelResize(p.id, "w", e)} style={{ position: "absolute", left: "-5px", top: "5px", bottom: "5px", width: "10px", cursor: "w-resize", zIndex: 15 }} />
                <div onMouseDown={(e) => startPanelResize(p.id, "e", e)} style={{ position: "absolute", right: "-5px", top: "5px", bottom: "5px", width: "10px", cursor: "e-resize", zIndex: 15 }} />
                <div onMouseDown={(e) => startPanelResize(p.id, "nw", e)} style={{ position: "absolute", top: "-5px", left: "-5px", width: "10px", height: "10px", cursor: "nw-resize", zIndex: 16 }} />
                <div onMouseDown={(e) => startPanelResize(p.id, "ne", e)} style={{ position: "absolute", top: "-5px", right: "-5px", width: "10px", height: "10px", cursor: "ne-resize", zIndex: 16 }} />
                <div onMouseDown={(e) => startPanelResize(p.id, "sw", e)} style={{ position: "absolute", bottom: "-5px", left: "-5px", width: "10px", height: "10px", cursor: "sw-resize", zIndex: 16 }} />
                <div onMouseDown={(e) => startPanelResize(p.id, "se", e)} style={{ position: "absolute", bottom: "-5px", right: "-5px", width: "10px", height: "10px", cursor: "se-resize", zIndex: 16 }} />

                {/* Actual Panel Container */}
                <div
                  className={`panel ${isFocused ? "focused" : ""}`}
                  onMouseDown={(e) => handlePanelMouseDown(p.id, e)}
                  style={{
                    width: "100%",
                    height: "100%",
                    background: "var(--panel-bg)",
                    border: isFocused ? "2px solid var(--accent-color)" : "var(--panel-border)",
                    boxShadow: varShadow(isFocused),
                    borderRadius: "var(--panel-radius)",
                    display: "flex",
                    flexDirection: "column",
                    overflow: "hidden",
                    position: "relative"
                  }}
                >
                  {/* Panel Titlebar Header */}
                  <div
                    onMouseDown={(e) => startPanelDrag(p.id, e)}
                    onDoubleClick={() => setFullscreenPanelId(p.id)}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      height: "36px",
                      padding: "0 10px",
                      background: "rgba(0,0,0,0.15)",
                      borderBottom: "1px solid rgba(255,255,255,0.05)",
                      cursor: "move"
                    }}
                  >
                    <span style={{ fontSize: "0.8rem", fontWeight: "600", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {p.title}
                    </span>
                    <div style={{ display: "flex", gap: "6px" }} onMouseDown={(e) => e.stopPropagation()}>
                      <button onClick={() => changePanelZoom(p.id, 1)} title="Zoom In" className="panel-control-btn"><Lucide.ZoomIn size={14} /></button>
                      <button onClick={() => changePanelZoom(p.id, -1)} title="Zoom Out" className="panel-control-btn"><Lucide.ZoomOut size={14} /></button>
                      <button onClick={() => resetPanelZoom(p.id)} title="Reset Zoom" className="panel-control-btn"><Lucide.RotateCcw size={14} /></button>
                      <button onClick={() => dockPanel(p.id, "left")} title="Dock Left" className="panel-control-btn"><Lucide.PanelLeft size={14} /></button>
                      <button onClick={() => dockPanel(p.id, "right")} title="Dock Right" className="panel-control-btn"><Lucide.PanelRight size={14} /></button>
                      <button onClick={() => dockPanel(p.id, "top")} title="Dock Top" className="panel-control-btn"><Lucide.PanelTop size={14} /></button>
                      <button onClick={() => dockPanel(p.id, "bottom")} title="Dock Bottom" className="panel-control-btn"><Lucide.PanelBottom size={14} /></button>
                      <button onClick={() => setFullscreenPanelId(p.id)} title="Fullscreen" className="panel-control-btn"><Lucide.Expand size={14} /></button>
                      <button onClick={() => closePanel(p.id)} title="Close" className="panel-control-btn"><Lucide.X size={14} /></button>
                    </div>
                  </div>

                  {/* Panel Inner Component Canvas */}
                  <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
                    {PluginComponent ? (
                      <PanelZoomWrapper zoom={p.zoom || 1.0} onWheel={(e) => handlePanelContentWheel(p.id, e)}>
                        <PluginComponent
                          instanceId={p.id}
                          config={p.config}
                          updateConfig={(nc: any) => setPanels(prev => prev.map(pa => pa.id === p.id ? { ...pa, title: nc.title !== undefined ? nc.title : (nc.streamName !== undefined ? nc.streamName : pa.title), config: { ...pa.config, ...nc } } : pa))}
                          isFocused={isFocused}
                          isFullscreen={false}
                          sendMessageToBackend={(t: string, pl: any) => sendPluginMessage(p.pluginId, t, pl)}
                          registerBackendListener={(t: string, cb: any) => registerPluginListener(p.pluginId, t, cb)}
                        />
                      </PanelZoomWrapper>
                    ) : (
                      <div style={{ padding: "20px", fontSize: "0.85rem", opacity: 0.5 }}>Loading Plugin...</div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div 
      style={{ 
        display: "flex", 
        flexDirection: "column", 
        width: "100vw", 
        height: "100vh", 
        overflow: "hidden", 
        fontFamily: "var(--font-family)", 
        background: "var(--bg-color)", 
        color: "var(--text-color)"
      }}
    >
      {/* 1. Header Navigation Bar */}
      <header 
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          height: "50px",
          padding: "0 16px",
          background: "rgba(0,0,0,0.2)",
          borderBottom: "1px solid rgba(255,255,255,0.08)",
          zIndex: 10
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <Lucide.LayoutDashboard size={20} style={{ color: "var(--accent-color)" }} />
          <h1 style={{ fontSize: "1.1rem", fontWeight: "700", letterSpacing: "1px" }}>OPERATOR DESK</h1>
        </div>
        
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <select 
            value={activeLayoutName}
            onChange={async (e) => {
              const name = e.target.value;
              setActiveLayoutName(name);
              const layoutRes = await fetch(`/api/layouts/${name}`);
              const layoutData = await layoutRes.json();
              setPanels(layoutData.panels || []);
            }}
            style={{
              padding: "6px 10px",
              borderRadius: "6px",
              background: "rgba(255,255,255,0.06)",
              color: "var(--text-color)",
              border: "1px solid rgba(255,255,255,0.1)",
              fontSize: "0.85rem",
              outline: "none"
            }}
          >
            {layouts.map(l => <option key={l} value={l}>{l}</option>)}
          </select>
          
          <button 
            onClick={() => setIsAddPanelOpen(true)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              padding: "6px 12px",
              background: "var(--accent-color)",
              border: "none",
              borderRadius: "6px",
              color: "#fff",
              fontSize: "0.85rem",
              fontWeight: "600",
              cursor: "pointer"
            }}
          >
            <Lucide.Plus size={16} /> Add Panel
          </button>
          
          <button 
            onClick={saveCurrentLayout}
            title="Save Layout"
            style={{
              padding: "6px 8px",
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.1)",
              borderRadius: "6px",
              color: "var(--text-color)",
              cursor: "pointer"
            }}
          >
            <Lucide.Save size={16} />
          </button>

          <button 
            onClick={() => setIsSettingsOpen(true)}
            title="Workspace Settings"
            style={{
              padding: "6px 8px",
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.1)",
              borderRadius: "6px",
              color: "var(--text-color)",
              cursor: "pointer"
            }}
          >
            <Lucide.Settings size={16} />
          </button>
        </div>
      </header>

      {/* 2. Workspace Viewport Grid */}
      <div 
        style={{ 
          flex: 1, 
          display: "flex", 
          flexDirection: outerDock === "vertical" ? "row" : "column", 
          overflow: "hidden", 
          position: "relative" 
        }}
      >
        {outerDock === "vertical" ? (
          <>
            {leftDock}
            <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "visible", position: "relative", zIndex: 3 }}>
              {topDock}
              {renderCanvas()}
              {bottomDock}
            </div>
            {rightDock}
          </>
        ) : (
          <>
            {topDock}
            <div style={{ flex: 1, display: "flex", flexDirection: "row", overflow: "visible", position: "relative", zIndex: 3 }}>
              {leftDock}
              {renderCanvas()}
              {rightDock}
            </div>
            {bottomDock}
          </>
        )}

        {/* Visual Dock Snap Indicators */}
        {snapIndicator === "left" && <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${leftWidth}px`, background: "rgba(59, 130, 246, 0.2)", borderRight: "2px dashed var(--accent-color)", zIndex: 8 }} />}
        {snapIndicator === "right" && <div style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: `${rightWidth}px`, background: "rgba(59, 130, 246, 0.2)", borderLeft: "2px dashed var(--accent-color)", zIndex: 8 }} />}
        {snapIndicator === "top" && <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: `${topHeight}px`, background: "rgba(59, 130, 246, 0.2)", borderBottom: "2px dashed var(--accent-color)", zIndex: 8 }} />}
        {snapIndicator === "bottom" && <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: `${bottomHeight}px`, background: "rgba(59, 130, 246, 0.2)", borderTop: "2px dashed var(--accent-color)", zIndex: 8 }} />}
      </div>

      {/* 3. FULLSCREEN MODAL VIEW */}
      {fullscreenPanelId && (() => {
        const p = panels.find((pa) => pa.id === fullscreenPanelId);
        if (!p) return null;
        const PluginComponent = getPluginComponent(p.pluginId);
        return (
          <div 
            style={{ 
              position: "fixed", 
              top: 0, 
              left: 0, 
              width: "100vw", 
              height: "100vh", 
              background: "var(--bg-color)", 
              zIndex: 100, 
              display: "flex", 
              flexDirection: "column" 
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", height: "45px", padding: "0 15px", background: "rgba(0,0,0,0.2)", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
              <span style={{ fontSize: "0.9rem", fontWeight: "600" }}>{p.title} (FULLSCREEN)</span>
              <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                <button onClick={() => changePanelZoom(p.id, 1)} title="Zoom In" style={{ border: "none", background: "transparent", color: "var(--text-color)", cursor: "pointer" }}><Lucide.ZoomIn size={15} /></button>
                <button onClick={() => changePanelZoom(p.id, -1)} title="Zoom Out" style={{ border: "none", background: "transparent", color: "var(--text-color)", cursor: "pointer" }}><Lucide.ZoomOut size={15} /></button>
                <button onClick={() => resetPanelZoom(p.id)} title="Reset Zoom" style={{ border: "none", background: "transparent", color: "var(--text-color)", cursor: "pointer" }}><Lucide.RotateCcw size={15} /></button>
                <button 
                  onClick={() => setFullscreenPanelId(null)}
                  style={{ border: "none", background: "transparent", color: "var(--text-color)", cursor: "pointer" }}
                >
                  <Lucide.Minimize size={18} />
                </button>
              </div>
            </div>
            <div style={{ flex: 1, position: "relative" }}>
              {PluginComponent && (
                <PanelZoomWrapper zoom={p.zoom || 1.0} onWheel={(e) => handlePanelContentWheel(p.id, e)}>
                  <PluginComponent
                    instanceId={p.id}
                    config={p.config}
                    updateConfig={(nc: any) => setPanels(prev => prev.map(pa => pa.id === p.id ? { ...pa, title: nc.title !== undefined ? nc.title : (nc.streamName !== undefined ? nc.streamName : pa.title), config: { ...pa.config, ...nc } } : pa))}
                    isFocused={true}
                    isFullscreen={true}
                    sendMessageToBackend={(t: string, pl: any) => sendPluginMessage(p.pluginId, t, pl)}
                    registerBackendListener={(t: string, cb: any) => registerPluginListener(p.pluginId, t, cb)}
                  />
                </PanelZoomWrapper>
              )}
            </div>
          </div>
        );
      })()}

      {/* 4. SETTINGS MODAL DIALOG */}
      {isSettingsOpen && settings && (
        <div style={{ position: "fixed", top: 0, left: 0, width: "100vw", height: "100vh", background: "rgba(0,0,0,0.6)", zIndex: 120, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ width: "500px", background: "var(--panel-bg)", border: "var(--panel-border)", borderRadius: "var(--panel-radius)", padding: "20px", display: "flex", flexDirection: "column", gap: "16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ fontSize: "1.1rem", fontWeight: "700" }}>Workspace Settings</h3>
              <button onClick={() => setIsSettingsOpen(false)} style={{ background: "transparent", border: "none", color: "var(--text-color)", cursor: "pointer" }}><Lucide.X size={18} /></button>
            </div>
            
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <label style={{ fontSize: "0.85rem", opacity: 0.8 }}>Active Theme</label>
                <select
                  value={settings.theme.active}
                  onChange={(e) => {
                    const newTheme = e.target.value;
                    const updated = { ...settings, theme: { ...settings.theme, active: newTheme } };
                    setSettings(updated);
                    applyTheme(newTheme, themes, settings.theme.overrides);
                    fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(updated) });
                  }}
                  style={{ padding: "8px", borderRadius: "4px", background: "rgba(0,0,0,0.2)", border: "1px solid rgba(255,255,255,0.15)", color: "var(--text-color)" }}
                >
                  {themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>

              <div style={{ display: "flex", gap: "20px", marginTop: "8px" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.85rem", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={settings.windowManager.snapToGrid}
                    onChange={(e) => {
                      const updated = { ...settings, windowManager: { ...settings.windowManager, snapToGrid: e.target.checked } };
                      setSettings(updated);
                      fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(updated) });
                    }}
                  />
                  Snap to Grid
                </label>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <label style={{ fontSize: "0.85rem", opacity: 0.8 }}>Grid Size:</label>
                  <input
                    type="number"
                    value={settings.windowManager.gridSize}
                    onChange={(e) => {
                      const updated = { ...settings, windowManager: { ...settings.windowManager, gridSize: parseInt(e.target.value) || 10 } };
                      setSettings(updated);
                      fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(updated) });
                    }}
                    style={{ width: "60px", padding: "4px", background: "rgba(0,0,0,0.2)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: "4px", color: "var(--text-color)", textAlign: "center" }}
                  />
                </div>
              </div>

              <div style={{ marginTop: "12px", borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: "12px" }}>
                <h4 style={{ fontSize: "0.9rem", fontWeight: "600", marginBottom: "8px" }}>Keyboard Mappings (Read-only view)</h4>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", maxHeight: "150px", overflowY: "auto", fontSize: "0.8rem" }}>
                  {Object.entries(settings.shortcuts).map(([action, combo]) => (
                    <React.Fragment key={action}>
                      <span style={{ opacity: 0.7 }}>{action}</span>
                      <kbd style={{ background: "rgba(255,255,255,0.1)", padding: "2px 6px", borderRadius: "4px", textAlign: "center", width: "fit-content" }}>{combo}</kbd>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5. ADD PANEL WIDGET DIALOG */}
      {isAddPanelOpen && (
        <div style={{ position: "fixed", top: 0, left: 0, width: "100vw", height: "100vh", background: "rgba(0,0,0,0.6)", zIndex: 120, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ width: "400px", background: "var(--panel-bg)", border: "var(--panel-border)", borderRadius: "var(--panel-radius)", padding: "20px", display: "flex", flexDirection: "column", gap: "16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ fontSize: "1.1rem", fontWeight: "700" }}>Spawn Widget Panel</h3>
              <button onClick={() => setIsAddPanelOpen(false)} style={{ background: "transparent", border: "none", color: "var(--text-color)", cursor: "pointer" }}><Lucide.X size={18} /></button>
            </div>
            
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxHeight: "400px", overflowY: "auto" }}>
              {/* Load builtins fallbacks + registered plugins */}
              {(() => {
                const builtins = [
                  { id: "org.bob.chat-input", name: "Chat Console" },
                  { id: "org.bob.ssh-terminal", name: "SSH Terminal" },
                  { id: "org.bob.video-player", name: "Video Player" },
                  { id: "org.bob.image-viewer", name: "Image Viewer" },
                  { id: "org.bob.markdown-stream", name: "Markdown Stream" },
                  { id: "org.bob.html-view", name: "HTML Viewer" },
                  { id: "org.bob.web-browser", name: "Web Browser" }
                ];
                const dynamics = availablePlugins.filter(p => !builtins.some(b => b.id === p.id));
                const allPlugins = [...builtins, ...dynamics];

                return allPlugins.map((plugin) => (
                  <button
                    key={plugin.id}
                    onClick={() => spawnPanel(plugin.id)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "12px",
                      padding: "12px",
                      background: "rgba(255,255,255,0.04)",
                      border: "1px solid rgba(255,255,255,0.08)",
                      borderRadius: "6px",
                      color: "var(--text-color)",
                      textAlign: "left",
                      cursor: "pointer"
                    }}
                  >
                    <Lucide.PlusCircle size={18} style={{ color: "var(--accent-color)" }} />
                    <div>
                      <div style={{ fontWeight: "600", fontSize: "0.9rem" }}>{plugin.name}</div>
                      <div style={{ fontSize: "0.75rem", opacity: 0.5 }}>{plugin.id}</div>
                    </div>
                  </button>
                ));
              })()}
            </div>
          </div>
        </div>
      )}

      {/* 6. DRAG / RESIZE INTERCEPT OVERLAY */}
      {(draggedPanelId || resizingPanelId) && (
        <div 
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 99999,
            cursor: resizingPanelId ? `${resizeStart.current.direction}-resize` : "move",
            background: "transparent",
            userSelect: "none"
          }}
        />
      )}
    </div>
  );

  // Helper function to handle shadow changes between theme types
  function varShadow(focused: boolean) {
    if (focused) {
      return "0 10px 15px -3px rgba(0, 0, 0, 0.3), 0 4px 6px -4px rgba(0, 0, 0, 0.3)";
    }
    return "var(--panel-shadow)";
  }
}
