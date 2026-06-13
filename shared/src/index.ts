export interface ThemeOverrides {
  [key: string]: string;
}

export interface ThemeConfig {
  active: string;
  overrides?: ThemeOverrides;
}

export interface WindowManagerSettings {
  snapToGrid: boolean;
  gridSize: number;
  canvasZoomSpeed: number;
}

export interface KeyboardShortcuts {
  [action: string]: string;
}

export interface Settings {
  theme: ThemeConfig;
  windowManager: WindowManagerSettings;
  shortcuts: KeyboardShortcuts;
}

export interface PanelConfig {
  id: string;
  pluginId: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  aspectRatio?: number;
  isDocked?: boolean;
  dockParentId?: string; // For nested layouts/tiling
  config: Record<string, any>;
  zoom?: number;
}

export interface Layout {
  layoutName: string;
  panels: PanelConfig[];
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  entry: string;
  backendEntry?: string;
  defaultSize: {
    width: number;
    height: number;
  };
  configSchema: Record<string, any>;
}

export interface ThemeManifest {
  name: string;
  description?: string;
  variables: Record<string, string>;
}
