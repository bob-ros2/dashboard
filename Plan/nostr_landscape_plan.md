# Implementation Plan: Nostr Landscape Plugin (Updated)

This document outlines the design and implementation plan for the **Nostr Landscape** plugin. The plugin will be built as a dynamically loaded extension in the `/blue/dev/dashboard/plugins/org.bob.nostr-landscape/` directory.

All user-facing text, popups, and details will be in **English**.

---

## 1. Architectural Overview

The plugin consists of three main components:
1. **Manifest (`plugin.yaml`)**: Registers the plugin with the dashboard.
2. **Frontend Widget (`dist/index.js`)**: Renders a vector SVG world map, handles interactive zoom/pan, converts lat/lng to SVG space, shows short-form hover cards, and spawns detailed relay panels on double-click.
3. **Backend Module (`dist/backend.js`)**: Exposes an API endpoint `/api/nostr-landscape/markers` that reads and parses the `/blue/dev/dashboard/config/relay_index.yaml` file.

To support spawning a detailed HTML viewer panel on double-click, we will extend the main dashboard application (`App.tsx`) to listen for a global custom event (`dashboard:spawn-panel`) which can launch any widget with a custom title and config.

```mermaid
graph TD
    subgraph Frontend
        Widget["dist/index.js"]
        Map["SVG World Map"]
        Zoom["Pan & Zoom Logic"]
        HoverCard["Hover: Quick Info Tooltip"]
        DblClick["Double-Click Action"]
    end

    subgraph Dashboard Shell [App.tsx]
        Listener["spawn-panel Event Listener"]
        NewPanel["HTML View Panel (org.bob.html-view)"]
    end

    subgraph Backend
        BPlugin["dist/backend.js"]
        API["/api/nostr-landscape/markers"]
    end

    subgraph Config
        YAML["config/relay_index.yaml"]
    end

    Widget -->|Fetches markers| API
    API -->|Reads| YAML
    BPlugin -->|Registers API| API
    DblClick -->|Dispatches CustomEvent| Listener
    Listener -->|Spawns| NewPanel
```

---

## 2. File Specifications & Extensions

### 2.1. Plugin Manifest (`plugins/org.bob.nostr-landscape/plugin.yaml`)
```yaml
id: "org.bob.nostr-landscape"
name: "Nostr Landscape"
version: "1.0.0"
entry: "dist/index.js"
backendEntry: "dist/backend.js"
defaultSize:
  width: 850
  height: 550
configSchema:
  configPath: { type: "string", default: "config/relay_index.yaml" }
```

### 2.2. Backend Marker Service (`plugins/org.bob.nostr-landscape/dist/backend.js`)
- Exposes route: `/api/nostr-landscape/markers`.
- Reads and parses: `/blue/dev/dashboard/config/relay_index.yaml`.
- Returns the list of markers containing all metadata fields.

### 2.3. Frontend App.tsx Extension (Global Spawn Listener)
We will add a clean hook inside `App.tsx` to handle dynamic panel spawning from plugins:
```typescript
useEffect(() => {
  const handleSpawn = (e: Event) => {
    const customEvent = e as CustomEvent;
    const { pluginId, title, config } = customEvent.detail;
    
    const plugin = availablePlugins.find((p) => p.id === pluginId);
    const defaultSizes = { "org.bob.html-view": { width: 500, height: 600 } };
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
}, [panels, pan, zoom, availablePlugins]);
```

---

## 3. Data Schema & UI Interaction Design

### 3.1. YAML Configuration Schema (based on `relay_index.yaml`)
```yaml
markers:
  - id: nos-lol
    name: nos.lol
    lat: 50.5372
    lng: 12.3725
    url: wss://nos.lol
    status: online
    operator: Hetzner Online GmbH
    country: DE
    flag: 🇩🇪
    city: Falkenstein
    trust_level: trusted
    software: strfry 1.1.0-4-ge53d8de
    description: Bester Kandidat. strfry, NIP-40 Expiration, kein Auth/Payment, sofort abrufbar.
    nip11:
      name: nos.lol
      supported_nips: [1, 2, 4, 9, 11, 28, 40, 45, 70, 77]
      limitations:
        max_message_length: 131072
        max_subscriptions: 20
        max_limit: 500
        auth_required: false
        payment_required: false
    events:
      stored: true
      retrievable: true
      retention: retained
    connection:
      latency_ms: 0.2
```

### 3.2. Mouse Hover: Quick Info Popup
Hovering over a relay pin displays a lightweight absolute-positioned overlay containing:
- **Header**: `[Flag] Name` (e.g. `🇩🇪 nos.lol`)
- **Sub-info**: `City, Country` (e.g. `Falkenstein, DE`)
- **Connection**: `Latency: 0.2 ms`
- **Status Badge**: `Status: online` (Green badge) or `offline` (Red badge)
- **Trust Level**: `Trust: trusted` (Highlighted styled badge)

### 3.3. Double-Click: Spawning Detailed HTML View
Double-clicking a pin triggers:
```javascript
window.dispatchEvent(new CustomEvent("dashboard:spawn-panel", {
  detail: {
    pluginId: "org.bob.html-view",
    title: `Relay: ${relay.name}`,
    config: {
      html: generateRelayDetailHtml(relay)
    }
  }
}));
```

The generated HTML inside `org.bob.html-view` will feature a high-fidelity dashboard card design matched to the dashboard's aesthetics:
- **Title Block**: Big name header with active connection URL and country details.
- **Section 1: Operator & Infrastructure**: Info cards for Operator name, Software signature, and Description.
- **Section 2: NIPs & Protocols**: Badges representing each supported NIP (e.g., `NIP-01`, `NIP-11`, `NIP-40`).
- **Section 3: Limitations & Connection**: Grid list displaying limits (message length, subscriptions, payment/auth requirements, latency stats).
- **Section 4: Event Policy**: Visual checkboxes showing if events are `stored`, `retrievable`, and what the `retention` policy is.

---

## 4. Coordinate Translation Fit

We will use the calibrated Robinson/Miller Cylindrical Projection equations configured for the `world-map.svg` view bounds (`viewBox="30.767 241.591 784.077 458.627"`):

$$x = \text{lng} \times 2.447 + 396.63$$
$$y = 514.8 - 133.1 \times \left( \frac{5}{4} \ln \left( \tan \left( \frac{\pi}{4} + 0.4 \times \text{lat}_{\text{rad}} \right) \right) \right)$$

---

## 5. Implementation Phases

1. **Phase 1: Dashboard Spawner Extension**
   - Add the `"dashboard:spawn-panel"` listener in `App.tsx`.
2. **Phase 2: Backend Plugin Service**
   - Implement the `backend.js` service to parse `/blue/dev/dashboard/config/relay_index.yaml`.
3. **Phase 3: Frontend Plugin Shell & Map**
   - Write the main plugin ESM file using `React.createElement` to render the SVG world map with zoom and pan transforms.
4. **Phase 4: Hover Tooltip Overlay**
   - Add hover state logic and render the quick info card.
5. **Phase 5: Double-Click Detail Panel Generator**
   - Write the HTML template string generator function.
   - Attach the double-click event listener to the pins to fire the custom event.
