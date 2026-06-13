import React, { useEffect, useRef, useState } from "react";
import * as Lucide from "lucide-react";
import { Terminal } from "xterm";
import { FitAddon } from "xterm-addon-fit";
import "xterm/css/xterm.css";

interface BuiltinProps {
  instanceId: string;
  config: Record<string, any>;
  updateConfig: (config: Record<string, any>) => void;
  isFocused: boolean;
  isFullscreen: boolean;
  sendMessageToBackend: (type: string, payload: any) => void;
  registerBackendListener: (type: string, callback: (payload: any) => void) => () => void;
}

// 1. Chat Input Widget
export const ChatInputWidget: React.FC<BuiltinProps> = ({ config, sendMessageToBackend, registerBackendListener }) => {
  const [messages, setMessages] = useState<Array<{ sender: string; text: string; time: string }>>([
    { sender: "System", text: "Welcome to Operator Chat Console. Type below to converse.", time: new Date().toLocaleTimeString() }
  ]);
  const [input, setInput] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Listen for replies from backend (e.g. LLM outputs or system updates)
    const unsubscribe = registerBackendListener("chat-reply", (payload: any) => {
      setMessages((prev) => [...prev, { sender: payload.sender || "System", text: payload.text, time: new Date().toLocaleTimeString() }]);
    });
    return unsubscribe;
  }, [registerBackendListener]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSend = () => {
    if (!input.trim()) return;
    const userMsg = { sender: "You", text: input, time: new Date().toLocaleTimeString() };
    setMessages((prev) => [...prev, userMsg]);
    sendMessageToBackend("chat-message", { text: input });
    setInput("");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", padding: "12px", gap: "8px" }}>
      <div 
        ref={listRef} 
        style={{ 
          flex: 1, 
          overflowY: "auto", 
          display: "flex", 
          flexDirection: "column", 
          gap: "8px",
          paddingRight: "4px"
        }}
      >
        {messages.map((msg, idx) => (
          <div 
            key={idx} 
            style={{
              alignSelf: msg.sender === "You" ? "flex-end" : "flex-start",
              maxWidth: "85%",
              padding: "8px 12px",
              borderRadius: "12px",
              background: msg.sender === "You" ? "var(--accent-color)" : "rgba(255,255,255,0.06)",
              color: msg.sender === "You" ? "#fff" : "var(--text-color)",
              border: msg.sender !== "You" ? "1px solid rgba(255,255,255,0.08)" : "none",
              fontSize: "0.9rem",
              lineHeight: "1.3"
            }}
          >
            <div style={{ fontSize: "0.75rem", opacity: 0.6, marginBottom: "4px" }}>
              {msg.sender} • {msg.time}
            </div>
            <div>{msg.text}</div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: "8px" }}>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleSend()}
          placeholder={config.placeholder || "Type a message..."}
          style={{
            flex: 1,
            padding: "10px 14px",
            borderRadius: "8px",
            border: "1px solid rgba(255,255,255,0.12)",
            background: "rgba(0,0,0,0.15)",
            color: "var(--text-color)",
            fontFamily: "inherit",
            outline: "none"
          }}
        />
        <button
          onClick={handleSend}
          style={{
            padding: "10px 16px",
            borderRadius: "8px",
            border: "none",
            background: "var(--accent-color)",
            color: "#fff",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center"
          }}
        >
          <Lucide.Send size={16} />
        </button>
      </div>
    </div>
  );
};

// 2. Video Player Widget
export const VideoPlayerWidget: React.FC<BuiltinProps> = ({ config, updateConfig }) => {
  const [url, setUrl] = useState(config.streamUrl || "");
  const [isEditing, setIsEditing] = useState(!config.streamUrl);

  const saveUrl = () => {
    updateConfig({ streamUrl: url });
    setIsEditing(false);
  };

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", background: "#000" }}>
      {isEditing ? (
        <div style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "10px", justifyContent: "center", height: "100%" }}>
          <div style={{ fontSize: "0.85rem", opacity: 0.8 }}>Enter Stream or File URL:</div>
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="rtsp://..., http://..., mp4..."
            style={{
              padding: "10px",
              borderRadius: "6px",
              border: "1px solid rgba(255,255,255,0.15)",
              background: "#222",
              color: "#fff"
            }}
          />
          <button 
            onClick={saveUrl}
            style={{ padding: "10px", borderRadius: "6px", border: "none", background: "var(--accent-color)", color: "#fff", cursor: "pointer" }}
          >
            Apply Video Source
          </button>
        </div>
      ) : (
        <div style={{ position: "relative", flex: 1, width: "100%", height: "100%" }}>
          <video
            src={url}
            controls
            autoPlay
            muted
            style={{ width: "100%", height: "100%", objectFit: "contain" }}
          />
          <button
            onClick={() => setIsEditing(true)}
            style={{
              position: "absolute",
              top: "10px",
              right: "10px",
              background: "rgba(0,0,0,0.6)",
              border: "1px solid rgba(255,255,255,0.2)",
              borderRadius: "4px",
              padding: "4px 8px",
              color: "#fff",
              fontSize: "0.75rem",
              cursor: "pointer"
            }}
          >
            Change Source
          </button>
        </div>
      )}
    </div>
  );
};

// 3. Image Viewer Widget (Zoom & Pan)
export const ImageViewerWidget: React.FC<BuiltinProps> = ({ config, updateConfig }) => {
  const [url, setUrl] = useState(config.imageUrl || "");
  const [isEditing, setIsEditing] = useState(!config.imageUrl);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);

  const saveUrl = () => {
    updateConfig({ imageUrl: url });
    setIsEditing(false);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const zoomFactor = 1.1;
    if (e.deltaY < 0) {
      setZoom((prev) => Math.min(prev * zoomFactor, 10));
    } else {
      setZoom((prev) => Math.max(prev / zoomFactor, 0.5));
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return; // Left click only
    setIsDragging(true);
    dragStart.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    setPan({
      x: e.clientX - dragStart.current.x,
      y: e.clientY - dragStart.current.y
    });
  };

  const handleMouseUpOrLeave = () => {
    setIsDragging(false);
  };

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", background: "rgba(0,0,0,0.2)" }}>
      {isEditing ? (
        <div style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "10px", justifyContent: "center", height: "100%" }}>
          <div style={{ fontSize: "0.85rem", opacity: 0.8 }}>Enter Image URL:</div>
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/image.png"
            style={{
              padding: "10px",
              borderRadius: "6px",
              border: "1px solid rgba(255,255,255,0.15)",
              background: "#222",
              color: "#fff"
            }}
          />
          <button 
            onClick={saveUrl}
            style={{ padding: "10px", borderRadius: "6px", border: "none", background: "var(--accent-color)", color: "#fff", cursor: "pointer" }}
          >
            Load Image
          </button>
        </div>
      ) : (
        <div 
          ref={containerRef}
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUpOrLeave}
          onMouseLeave={handleMouseUpOrLeave}
          style={{ 
            flex: 1, 
            overflow: "hidden", 
            position: "relative", 
            cursor: isDragging ? "grabbing" : "grab",
            display: "flex",
            alignItems: "center",
            justifyContent: "center"
          }}
        >
          <img
            src={url}
            draggable={false}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              maxHeight: "100%",
              maxWidth: "100%",
              objectFit: "contain",
              pointerEvents: "none",
              transition: isDragging ? "none" : "transform 0.1s ease-out"
            }}
          />
          <div style={{ position: "absolute", top: "10px", left: "10px", display: "flex", gap: "6px" }}>
            <button
              onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}
              style={{
                background: "rgba(0,0,0,0.6)",
                border: "1px solid rgba(255,255,255,0.2)",
                borderRadius: "4px",
                padding: "4px 8px",
                color: "#fff",
                fontSize: "0.75rem",
                cursor: "pointer"
              }}
            >
              Reset View
            </button>
            <button
              onClick={() => setIsEditing(true)}
              style={{
                background: "rgba(0,0,0,0.6)",
                border: "1px solid rgba(255,255,255,0.2)",
                borderRadius: "4px",
                padding: "4px 8px",
                color: "#fff",
                fontSize: "0.75rem",
                cursor: "pointer"
              }}
            >
              Change URL
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

// 4. HTML Viewer Widget
export const HtmlViewerWidget: React.FC<BuiltinProps> = ({ config, updateConfig }) => {
  const [htmlContent, setHtmlContent] = useState(config.html || "");
  const [isEditing, setIsEditing] = useState(!config.html);

  const saveHtml = () => {
    updateConfig({ html: htmlContent });
    setIsEditing(false);
  };

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", background: "var(--panel-bg)" }}>
      {isEditing ? (
        <div style={{ padding: "12px", display: "flex", flexDirection: "column", gap: "10px", height: "100%" }}>
          <div style={{ fontSize: "0.85rem", opacity: 0.8 }}>Paste HTML markup:</div>
          <textarea
            value={htmlContent}
            onChange={(e) => setHtmlContent(e.target.value)}
            placeholder="<h1>Hello World</h1><p>Static Markup</p>"
            style={{
              flex: 1,
              padding: "10px",
              borderRadius: "6px",
              border: "1px solid rgba(255,255,255,0.15)",
              background: "rgba(0,0,0,0.2)",
              color: "var(--text-color)",
              fontFamily: "monospace",
              resize: "none"
            }}
          />
          <button 
            onClick={saveHtml}
            style={{ padding: "10px", borderRadius: "6px", border: "none", background: "var(--accent-color)", color: "#fff", cursor: "pointer" }}
          >
            Render HTML
          </button>
        </div>
      ) : (
        <div style={{ position: "relative", flex: 1, width: "100%", height: "100%" }}>
          <iframe
            srcDoc={htmlContent}
            sandbox="allow-scripts"
            style={{ width: "100%", height: "100%", border: "none", background: "#fff", borderRadius: "inherit" }}
          />
          <button
            onClick={() => setIsEditing(true)}
            style={{
              position: "absolute",
              top: "10px",
              right: "10px",
              background: "rgba(0,0,0,0.6)",
              border: "1px solid rgba(255,255,255,0.2)",
              borderRadius: "4px",
              padding: "4px 8px",
              color: "#fff",
              fontSize: "0.75rem",
              cursor: "pointer"
            }}
          >
            Edit HTML
          </button>
        </div>
      )}
    </div>
  );
};

// 5. Web Browser Widget (Safe Iframe with proxy fallback note)
export const WebBrowserWidget: React.FC<BuiltinProps> = ({ config, updateConfig }) => {
  const [url, setUrl] = useState(config.browserUrl || "https://en.wikipedia.org");
  const [inputUrl, setInputUrl] = useState(url);

  const navigate = (e: React.FormEvent) => {
    e.preventDefault();
    let target = inputUrl.trim();
    if (!/^https?:\/\//i.test(target)) {
      target = "https://" + target;
    }
    setUrl(target);
    setInputUrl(target);
    updateConfig({ browserUrl: target });
  };

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", background: "var(--panel-bg)" }}>
      <form onSubmit={navigate} style={{ display: "flex", padding: "6px", gap: "6px", background: "rgba(0,0,0,0.15)", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
        <input
          type="text"
          value={inputUrl}
          onChange={(e) => setInputUrl(e.target.value)}
          style={{
            flex: 1,
            padding: "6px 10px",
            borderRadius: "4px",
            border: "1px solid rgba(255,255,255,0.12)",
            background: "rgba(0,0,0,0.25)",
            color: "var(--text-color)",
            fontSize: "0.85rem"
          }}
        />
        <button type="submit" style={{ padding: "6px 12px", border: "none", borderRadius: "4px", background: "var(--accent-color)", color: "#fff", fontSize: "0.85rem", cursor: "pointer" }}>
          Go
        </button>
      </form>
      <div style={{ flex: 1, position: "relative" }}>
        <iframe
          src={url}
          style={{ width: "100%", height: "100%", border: "none", background: "#fff" }}
        />
        <div style={{
          position: "absolute",
          bottom: 0,
          left: 0,
          right: 0,
          background: "rgba(0,0,0,0.7)",
          padding: "6px",
          fontSize: "0.75rem",
          color: "#aaa",
          textAlign: "center",
          borderTop: "1px solid rgba(255,255,255,0.1)"
        }}>
          Note: Some websites block iframe embedding due to CORS/X-Frame policies. In standalone mode, Electron Webviews avoid this.
        </div>
      </div>
    </div>
  );
};

// 6. Markdown Stream Widget
export const MarkdownStreamWidget: React.FC<BuiltinProps> = ({
  instanceId,
  config,
  updateConfig,
  sendMessageToBackend,
  registerBackendListener
}) => {
  const [content, setContent] = useState(config.initialContent || "# Ready for Stream\nWaiting for text chunks to stream in...");
  const [availableStreams, setAvailableStreams] = useState<string[]>([]);
  const [hovered, setHovered] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Helper to fetch list of streams from REST API
  const fetchStreamsList = async () => {
    try {
      const res = await fetch("/api/markdown-stream/streams");
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          const names = data.map((s: any) => s.name);
          setAvailableStreams(names);
        }
      }
    } catch (err) {
      console.error("[Markdown Stream] Error fetching streams:", err);
    }
  };

  // Initial fetch and subscribe
  useEffect(() => {
    fetchStreamsList();
  }, []);

  // Sync WebSocket subscription when selected stream or instanceId changes
  useEffect(() => {
    if (config.streamName) {
      sendMessageToBackend("subscribe", { instanceId, streamName: config.streamName });
    } else {
      sendMessageToBackend("request-streams-list", {});
    }

    return () => {
      sendMessageToBackend("unsubscribe", { instanceId });
    };
  }, [config.streamName, instanceId]);

  // If no stream is selected, auto-select the first one when available
  useEffect(() => {
    if (!config.streamName && availableStreams.length > 0) {
      updateConfig({ streamName: availableStreams[0] });
    }
  }, [availableStreams, config.streamName]);

  // Listen for chunks targetted at this instance
  useEffect(() => {
    const unsubscribe = registerBackendListener("markdown-chunk", (payload: any) => {
      if (payload.instanceId !== instanceId) return;

      if (payload.clear) {
        setContent(payload.text || "");
      } else {
        setContent((prev: string) => prev + (payload.text || ""));
      }
    });
    return unsubscribe;
  }, [registerBackendListener, instanceId]);

  // Listen for updated streams list broadcast from backend
  useEffect(() => {
    const unsubscribe = registerBackendListener("streams-list", (payload: any) => {
      if (Array.isArray(payload)) {
        setAvailableStreams(payload);
      }
    });
    return unsubscribe;
  }, [registerBackendListener]);

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [content]);

  // Simple custom Markdown rendering function
  const renderMarkdown = (text: string) => {
    const lines = text.split("\n");
    let inList = false;
    let listItems: string[] = [];

    const elements: React.ReactNode[] = [];

    const parseInline = (lineText: string, key: string) => {
      // Bold **bold**
      let parts: React.ReactNode[] = [];
      const boldRegex = /\*\*(.*?)\*\*/g;
      let lastIndex = 0;
      let match;

      while ((match = boldRegex.exec(lineText)) !== null) {
        if (match.index > lastIndex) {
          parts.push(lineText.substring(lastIndex, match.index));
        }
        parts.push(<strong key={`b-${key}-${match.index}`} style={{ fontWeight: "bold", color: "var(--accent-color)" }}>{match[1]}</strong>);
        lastIndex = boldRegex.lastIndex;
      }
      if (lastIndex < lineText.length) {
        parts.push(lineText.substring(lastIndex));
      }
      return parts.length > 0 ? parts : lineText;
    };

    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      
      // Handle list items aggregation
      if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
        inList = true;
        listItems.push(trimmed.slice(2));
        return;
      } else if (inList) {
        // Render current list
        elements.push(
          <ul key={`ul-${idx}`} style={{ paddingLeft: "20px", margin: "8px 0", listStyleType: "disc" }}>
            {listItems.map((item, lidx) => (
              <li key={`li-${idx}-${lidx}`} style={{ marginBottom: "4px" }}>
                {parseInline(item, `li-${idx}-${lidx}`)}
              </li>
            ))}
          </ul>
        );
        listItems = [];
        inList = false;
      }

      if (trimmed.startsWith("# ")) {
        elements.push(<h1 key={idx} style={{ fontSize: "1.45rem", fontWeight: "bold", margin: "16px 0 8px 0", borderBottom: "1px solid rgba(255,255,255,0.1)", paddingBottom: "4px" }}>{parseInline(trimmed.slice(2), `h1-${idx}`)}</h1>);
      } else if (trimmed.startsWith("## ")) {
        elements.push(<h2 key={idx} style={{ fontSize: "1.25rem", fontWeight: "bold", margin: "12px 0 6px 0" }}>{parseInline(trimmed.slice(3), `h2-${idx}`)}</h2>);
      } else if (trimmed.startsWith("### ")) {
        elements.push(<h3 key={idx} style={{ fontSize: "1.1rem", fontWeight: "bold", margin: "10px 0 4px 0" }}>{parseInline(trimmed.slice(4), `h3-${idx}`)}</h3>);
      } else if (trimmed.startsWith("> ")) {
        elements.push(<blockquote key={idx} style={{ borderLeft: "4px solid var(--accent-color)", paddingLeft: "12px", color: "#888", margin: "8px 0", fontStyle: "italic" }}>{parseInline(trimmed.slice(2), `q-${idx}`)}</blockquote>);
      } else if (trimmed.startsWith("```")) {
        // Simple code block opening/closing
        elements.push(<pre key={idx} style={{ background: "rgba(0,0,0,0.3)", padding: "10px", borderRadius: "6px", fontFamily: "monospace", fontSize: "0.85rem", overflowX: "auto", margin: "10px 0" }}><code>{trimmed.endsWith("```") && trimmed.length > 3 ? trimmed.slice(3, -3) : trimmed.slice(3)}</code></pre>);
      } else if (trimmed === "") {
        elements.push(<div key={idx} style={{ height: "8px" }} />);
      } else {
        elements.push(<p key={idx} style={{ margin: "6px 0", lineHeight: "1.4", fontSize: "0.9rem" }}>{parseInline(line, `p-${idx}`)}</p>);
      }
    });

    return elements;
  };

  return (
    <div 
      onMouseEnter={() => {
        setHovered(true);
        fetchStreamsList();
      }}
      onMouseLeave={() => setHovered(false)}
      style={{ height: "100%", position: "relative", background: "var(--panel-bg)" }}
    >
      {/* Stream Selection Dropdown */}
      {hovered && (
        <div style={{
          position: "absolute",
          top: "10px",
          right: "10px",
          zIndex: 20,
          background: "rgba(0, 0, 0, 0.75)",
          backdropFilter: "blur(6px)",
          border: "1px solid rgba(255, 255, 255, 0.15)",
          borderRadius: "6px",
          padding: "6px 10px",
          display: "flex",
          alignItems: "center",
          gap: "8px",
          boxShadow: "0 4px 12px rgba(0, 0, 0, 0.3)"
        }}>
          <span style={{ fontSize: "0.75rem", color: "#ccc", fontWeight: "600" }}>Source:</span>
          <select
            value={config.streamName || ""}
            onChange={(e) => {
              const selected = e.target.value;
              updateConfig({ streamName: selected });
            }}
            style={{
              background: "#1e1e1e",
              color: "#fff",
              border: "1px solid rgba(255, 255, 255, 0.2)",
              borderRadius: "4px",
              padding: "4px 8px",
              fontSize: "0.8rem",
              outline: "none",
              cursor: "pointer"
            }}
          >
            <option value="" disabled>-- Select Stream --</option>
            {availableStreams.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </div>
      )}

      {/* Main Markdown Content Area */}
      <div 
        ref={containerRef} 
        className="markdown-stream-content"
        style={{ 
          height: "100%", 
          padding: "14px", 
          overflowY: "auto", 
          fontFamily: "var(--font-family)", 
          paddingTop: hovered ? "50px" : "14px",
          transition: "padding-top 0.2s ease-in-out"
        }}
      >
        {renderMarkdown(content)}
      </div>
    </div>
  );
};

interface TerminalSession {
  term: Terminal;
  ws: WebSocket;
  fitAddon: FitAddon;
  configKey: string;
  cleanupTimeout?: any;
}

const activeTerminalSessions: Record<string, TerminalSession> = {};

// 7. SSH Terminal Widget (Connecting to node-pty backend via dynamic plugin or socket routing)
export const SshTerminalWidget: React.FC<BuiltinProps> = ({ instanceId, config, isFocused }) => {
  const terminalRef = useRef<HTMLDivElement>(null);
  const xtermRef = useRef<Terminal | null>(null);

  useEffect(() => {
    const host = config.host || "localhost";
    const port = config.port || 22;
    const user = config.user || "ros";
    const configKey = `${host}:${port}:${user}`;

    let session: TerminalSession | undefined = activeTerminalSessions[instanceId];

    if (session && session.configKey !== configKey) {
      if (session.cleanupTimeout) {
        clearTimeout(session.cleanupTimeout);
      }
      session.term.dispose();
      session.ws.close();
      delete activeTerminalSessions[instanceId];
      session = undefined;
    }

    if (session) {
      if (session.cleanupTimeout) {
        clearTimeout(session.cleanupTimeout);
        session.cleanupTimeout = undefined;
      }
    } else {
      // Instantiate new session
      const term = new Terminal({
        cursorBlink: true,
        fontSize: 13,
        fontFamily: "Courier New, monospace",
        theme: {
          background: "#0d0e11",
          foreground: "#e1e3e6",
          cursor: "#00ff66"
        }
      });
      const fitAddon = new FitAddon();
      term.loadAddon(fitAddon);

      term.writeln("\x1b[33mConnecting to SSH PTY backend socket...\x1b[0m");

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const isDev = window.location.port === "5173";
      const wsHost = isDev ? `${window.location.hostname}:5000` : window.location.host;
      const ws = new WebSocket(`${protocol}//${wsHost}`);

      ws.onopen = () => {
        term.writeln("\x1b[32mWebSocket session established.\x1b[0m");
        ws.send(JSON.stringify({
          pluginId: "org.bob.ssh-terminal",
          type: "init",
          payload: {
            instanceId,
            host,
            port,
            user,
            cols: term.cols,
            rows: term.rows
          }
        }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.pluginId === "org.bob.ssh-terminal" && msg.type === "data") {
            term.write(msg.payload);
          }
        } catch {
          term.write(event.data);
        }
      };

      ws.onclose = () => {
        term.writeln("\n\x1b[31mSocket connection closed.\x1b[0m");
      };

      term.onData((data) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            pluginId: "org.bob.ssh-terminal",
            type: "data",
            payload: data
          }));
        }
      });

      session = {
        term,
        ws,
        fitAddon,
        configKey
      };
      activeTerminalSessions[instanceId] = session;
    }

    const { term, ws, fitAddon } = session;
    xtermRef.current = term;

    const container = terminalRef.current;

    // Adjust mouse event coordinates to account for any CSS scaling/zoom
    const handleMouseEvent = (e: any) => {
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const offsetWidth = container.offsetWidth || 1;
      const offsetHeight = container.offsetHeight || 1;
      const scaleX = rect.width / offsetWidth;
      const scaleY = rect.height / offsetHeight;

      if (Math.abs(scaleX - 1) < 0.01 && Math.abs(scaleY - 1) < 0.01) return;

      const adjustedClientX = rect.left + (e.clientX - rect.left) / scaleX;
      const adjustedClientY = rect.top + (e.clientY - rect.top) / scaleY;

      Object.defineProperty(e, 'clientX', { get: () => adjustedClientX, configurable: true });
      Object.defineProperty(e, 'clientY', { get: () => adjustedClientY, configurable: true });
      Object.defineProperty(e, 'x', { get: () => adjustedClientX, configurable: true });
      Object.defineProperty(e, 'y', { get: () => adjustedClientY, configurable: true });

      const adjustedPageX = adjustedClientX + window.scrollX;
      const adjustedPageY = adjustedClientY + window.scrollY;
      Object.defineProperty(e, 'pageX', { get: () => adjustedPageX, configurable: true });
      Object.defineProperty(e, 'pageY', { get: () => adjustedPageY, configurable: true });
    };

    const mouseEventNames = [
      'mousedown', 'mousemove', 'mouseup', 
      'click', 'dblclick', 'contextmenu', 
      'wheel', 'pointerdown', 'pointermove', 'pointerup'
    ];

    if (container) {
      mouseEventNames.forEach(name => {
        container.addEventListener(name, handleMouseEvent as EventListener, true);
      });

      if (term.element) {
        // If the terminal has already been opened, move its existing DOM element to the new container.
        // This avoids calling term.open() multiple times which causes rendering/binding issues in xterm.js.
        container.appendChild(term.element);
      } else {
        term.open(container);
      }

      setTimeout(() => {
        try {
          if (container.clientWidth > 0 || container.clientHeight > 0) {
            fitAddon.fit();
            term.refresh(0, term.rows - 1);
          }
        } catch (e) {}
      }, 50);
    }

    const resizeObserver = new ResizeObserver(() => {
      try {
        if (container && (container.clientWidth > 0 || container.clientHeight > 0)) {
          fitAddon.fit();
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              pluginId: "org.bob.ssh-terminal",
              type: "resize",
              payload: { cols: term.cols, rows: term.rows }
            }));
          }
        }
      } catch (err) {
        // Ignore resize edge issues
      }
    });

    if (container) {
      resizeObserver.observe(container);
    }

    return () => {
      if (container) {
        mouseEventNames.forEach(name => {
          container.removeEventListener(name, handleMouseEvent as EventListener, true);
        });
        resizeObserver.disconnect();
      }
      
      const currentSession = activeTerminalSessions[instanceId];
      if (currentSession) {
        currentSession.cleanupTimeout = setTimeout(() => {
          const targetSession = activeTerminalSessions[instanceId];
          if (targetSession && targetSession.cleanupTimeout === currentSession.cleanupTimeout) {
            targetSession.term.dispose();
            targetSession.ws.close();
            delete activeTerminalSessions[instanceId];
          }
        }, 1500);
      }
    };
  }, [instanceId, config]);

  useEffect(() => {
    if (isFocused && xtermRef.current) {
      xtermRef.current.focus();
    }
  }, [isFocused]);

  return (
    <div style={{ width: "100%", height: "100%", background: "#0d0e11", padding: "4px", overflow: "hidden" }}>
      <div ref={terminalRef} style={{ width: "100%", height: "100%" }} />
    </div>
  );
};

// Fallback component mapper
export const getBuiltinComponent = (pluginId: string): React.FC<BuiltinProps> | null => {
  switch (pluginId) {
    case "org.bob.chat-input":
      return ChatInputWidget;
    case "org.bob.video-player":
      return VideoPlayerWidget;
    case "org.bob.image-viewer":
      return ImageViewerWidget;
    case "org.bob.html-view":
      return HtmlViewerWidget;
    case "org.bob.web-browser":
      return WebBrowserWidget;
    case "org.bob.markdown-stream":
      return MarkdownStreamWidget;
    case "org.bob.ssh-terminal":
      return SshTerminalWidget;
    default:
      return null;
  }
};
