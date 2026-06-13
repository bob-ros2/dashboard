const fs = require('fs');
const path = require('path');
const { spawn, execSync } = require('child_process');
const yaml = require('js-yaml');

const WORKSPACE_DIR = '/blue/dev/dashboard';
const CONFIG_DIR = path.join(WORKSPACE_DIR, 'config');
const STREAMS_FILE = path.join(CONFIG_DIR, 'streams.yaml');

// In-memory representation of running streams
// Map: streamName -> { cmd, format, process, history, buffer, isStopping, restartTimeout }
const streamsMap = new Map();

// Active WebSocket subscriptions: Set of { ws, instanceId, streamName }
const activeSubscriptions = new Set();

function loadStreamsConfig() {
  try {
    if (!fs.existsSync(CONFIG_DIR)) {
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
    }
    if (!fs.existsSync(STREAMS_FILE)) {
      const defaultStreams = {
        streams: [
          {
            name: "Local Ping",
            cmd: "ping -c 100 127.0.0.1",
            format: "raw"
          },
          {
            name: "YAML Demo",
            cmd: "node config/yaml_stream_demo.js",
            format: "yaml"
          },
          {
            name: "FIFO Demo",
            fifo: "config/demo_pipe",
            format: "raw"
          }
        ]
      };
      fs.writeFileSync(STREAMS_FILE, yaml.dump(defaultStreams), 'utf8');
    }
    const content = fs.readFileSync(STREAMS_FILE, 'utf8');
    const data = yaml.load(content);
    return data && Array.isArray(data.streams) ? data.streams : [];
  } catch (err) {
    console.error("[Markdown Stream] Error loading streams.yaml:", err);
    return [];
  }
}

function saveStreamsConfig(streamsList) {
  try {
    const data = { streams: streamsList };
    fs.writeFileSync(STREAMS_FILE, yaml.dump(data), 'utf8');
  } catch (err) {
    console.error("[Markdown Stream] Error saving streams.yaml:", err);
  }
}

function startStreamProcess(streamInfo) {
  if (streamInfo.process || streamInfo.fifoStream) {
    return;
  }

  streamInfo.history += `\n*Stream started: ${streamInfo.name}*\n\n`;

  // 1. Start FIFO Reader if defined
  if (streamInfo.fifo) {
    const fifoPath = path.isAbsolute(streamInfo.fifo) 
      ? streamInfo.fifo 
      : path.join(WORKSPACE_DIR, streamInfo.fifo);

    // Create FIFO if it does not exist
    if (!fs.existsSync(fifoPath)) {
      try {
        const parentDir = path.dirname(fifoPath);
        if (!fs.existsSync(parentDir)) {
          fs.mkdirSync(parentDir, { recursive: true });
        }
        execSync(`mkfifo "${fifoPath}"`);
        console.log(`[Markdown Stream] Created FIFO pipe at: ${fifoPath}`);
      } catch (err) {
        console.error(`[Markdown Stream] Failed to create FIFO pipe at ${fifoPath}:`, err);
        streamInfo.history += `\n*Failed to create FIFO pipe: ${err.message}*\n\n`;
        broadcastChunk(streamInfo.name, `\n*Failed to create FIFO pipe: ${err.message}*\n\n`);
      }
    }

    const startFifoReader = () => {
      if (streamInfo.isStopping) return;

      try {
        // Open with 'r+' (read-write) to keep it open even when external writers close
        const fifoStream = fs.createReadStream(fifoPath, { flags: 'r+' });
        streamInfo.fifoStream = fifoStream;

        fifoStream.on('data', (data) => {
          handleStreamOutput(streamInfo, data.toString('utf8'));
        });

        fifoStream.on('error', (err) => {
          console.error(`[Markdown Stream] FIFO read error on "${streamInfo.name}":`, err);
        });

        fifoStream.on('end', () => {
          // Re-open if ended
          if (!streamInfo.isStopping) {
            setTimeout(startFifoReader, 500);
          }
        });
      } catch (err) {
        console.error(`[Markdown Stream] Error opening FIFO "${fifoPath}":`, err);
        if (!streamInfo.isStopping) {
          setTimeout(startFifoReader, 2000);
        }
      }
    };

    startFifoReader();
  }

  // 2. Start Command Process if defined
  if (streamInfo.cmd) {
    console.log(`[Markdown Stream] Starting process for stream "${streamInfo.name}": ${streamInfo.cmd}`);
    
    const child = spawn(streamInfo.cmd, {
      shell: true,
      cwd: WORKSPACE_DIR,
      env: { ...process.env, FORCE_COLOR: '1' }
    });

    streamInfo.process = child;

    child.stdout.on('data', (data) => {
      handleStreamOutput(streamInfo, data.toString('utf8'));
    });

    child.stderr.on('data', (data) => {
      const text = data.toString('utf8');
      const formatted = `\n> *[stderr] ${text.trim()}*\n`;
      streamInfo.history += formatted;
      broadcastChunk(streamInfo.name, formatted);
    });

    child.on('close', (code) => {
      console.log(`[Markdown Stream] Stream "${streamInfo.name}" exited with code ${code}`);
      streamInfo.process = null;
      
      // Parse leftover buffer in YAML mode
      if (streamInfo.format === 'yaml' && streamInfo.buffer.trim()) {
        const trimmed = streamInfo.buffer.trim();
        try {
          const parsed = yaml.load(trimmed);
          if (parsed && typeof parsed === 'object' && parsed.data !== undefined) {
            const text = String(parsed.data);
            streamInfo.history += text;
            broadcastChunk(streamInfo.name, text);
          }
        } catch (e) {
          // Regex fallback for last chunk
          const match = trimmed.match(/data:\s*(?:'([^']*)'|"([^"]*)"|(.*))/);
          if (match) {
            const text = match[1] !== undefined ? match[1] : (match[2] !== undefined ? match[2] : (match[3] || ''));
            streamInfo.history += text;
            broadcastChunk(streamInfo.name, text);
          }
        }
        streamInfo.buffer = '';
      }

      const exitMsg = `\n\n*Stream stopped (exit code: ${code})*\n\n`;
      streamInfo.history += exitMsg;
      broadcastChunk(streamInfo.name, exitMsg);

      // Auto-restart if not stopping
      if (!streamInfo.isStopping) {
        streamInfo.restartTimeout = setTimeout(() => {
          if (!streamInfo.isStopping && streamsMap.has(streamInfo.name)) {
            startStreamProcess(streamInfo);
          }
        }, 3000);
      }
    });

    child.on('error', (err) => {
      console.error(`[Markdown Stream] Error running stream "${streamInfo.name}":`, err);
      const errorMsg = `\n\n*Failed to run command: ${err.message}*\n\n`;
      streamInfo.history += errorMsg;
      broadcastChunk(streamInfo.name, errorMsg);
    });
  }
}

function stopStreamProcess(streamInfo) {
  streamInfo.isStopping = true;
  if (streamInfo.restartTimeout) {
    clearTimeout(streamInfo.restartTimeout);
  }
  if (streamInfo.fifoStream) {
    try {
      streamInfo.fifoStream.destroy();
    } catch (e) {
      console.error(`[Markdown Stream] Error destroying FIFO stream for ${streamInfo.name}:`, e);
    }
    streamInfo.fifoStream = null;
  }
  if (streamInfo.process) {
    try {
      streamInfo.process.kill('SIGTERM');
    } catch (e) {
      console.error(`[Markdown Stream] Error killing process for ${streamInfo.name}:`, e);
    }
    streamInfo.process = null;
  }
}

function handleStreamOutput(streamInfo, dataStr) {
  if (streamInfo.format === 'yaml') {
    streamInfo.buffer += dataStr;
    
    // Split on document separator "---"
    const parts = streamInfo.buffer.split(/(?:^|\r?\n)-{3,}(?:\r?\n|$)/);
    
    // Keep last part (potentially incomplete) in buffer
    streamInfo.buffer = parts.pop() || '';
    
    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      
      try {
        const parsed = yaml.load(trimmed);
        if (parsed && typeof parsed === 'object' && parsed.data !== undefined) {
          const text = String(parsed.data);
          streamInfo.history += text;
          broadcastChunk(streamInfo.name, text);
        }
      } catch (err) {
        // Fallback regex parser to extract string from `data: '...'` or similar
        const match = trimmed.match(/data:\s*(?:'([^']*)'|"([^"]*)"|(.*))/);
        if (match) {
          const text = match[1] !== undefined ? match[1] : (match[2] !== undefined ? match[2] : (match[3] || ''));
          streamInfo.history += text;
          broadcastChunk(streamInfo.name, text);
        } else {
          console.warn(`[Markdown Stream] Failed to parse YAML chunk: "${trimmed}"`, err);
        }
      }
    }
  } else {
    // Raw mode
    streamInfo.history += dataStr;
    broadcastChunk(streamInfo.name, dataStr);
  }
}

function broadcastChunk(streamName, text) {
  for (const sub of activeSubscriptions) {
    if (sub.streamName === streamName) {
      try {
        if (sub.ws.readyState === 1 /* OPEN */) {
          sub.ws.send(JSON.stringify({
            pluginId: "org.bob.markdown-stream",
            type: "markdown-chunk",
            payload: {
              instanceId: sub.instanceId,
              text: text,
              clear: false
            }
          }));
        }
      } catch (e) {
        // Ignore dead sockets, they will be cleaned up on 'close'
      }
    }
  }
}

function broadcastStreamsList() {
  const streamNames = Array.from(streamsMap.keys());
  for (const sub of activeSubscriptions) {
    try {
      if (sub.ws.readyState === 1 /* OPEN */) {
        sub.ws.send(JSON.stringify({
          pluginId: "org.bob.markdown-stream",
          type: "streams-list",
          payload: streamNames
        }));
      }
    } catch (e) {
      // Ignore
    }
  }
}

function syncStreams() {
  const configuredStreams = loadStreamsConfig();
  const configuredNames = new Set(configuredStreams.map(s => s.name));

  // 1. Remove deleted streams
  for (const [name, streamInfo] of streamsMap.entries()) {
    if (!configuredNames.has(name)) {
      stopStreamProcess(streamInfo);
      streamsMap.delete(name);
    }
  }

  // 2. Add or update streams
  for (const conf of configuredStreams) {
    const { name, cmd, format, fifo } = conf;
    const existing = streamsMap.get(name);

    if (!existing) {
      const streamInfo = {
        name,
        cmd,
        format,
        fifo,
        process: null,
        fifoStream: null,
        history: '',
        buffer: '',
        isStopping: false
      };
      streamsMap.set(name, streamInfo);
      startStreamProcess(streamInfo);
    } else if (existing.cmd !== cmd || existing.format !== format || existing.fifo !== fifo) {
      stopStreamProcess(existing);
      existing.cmd = cmd;
      existing.format = format;
      existing.fifo = fifo;
      existing.history = '';
      existing.buffer = '';
      existing.isStopping = false;
      startStreamProcess(existing);
    }
  }

  broadcastStreamsList();
}

// Watch config file
let initialized = false;
function init() {
  if (initialized) return;
  initialized = true;

  loadStreamsConfig();
  syncStreams();

  fs.watchFile(STREAMS_FILE, { interval: 1000 }, (curr, prev) => {
    if (curr.mtime !== prev.mtime) {
      console.log("[Markdown Stream] Config file changed. Syncing streams...");
      syncStreams();
    }
  });

  process.on('exit', () => {
    for (const streamInfo of streamsMap.values()) {
      stopStreamProcess(streamInfo);
    }
  });
}

// Run init
init();

module.exports = {
  registerRoutes(app) {
    app.get('/api/markdown-stream/streams', (req, res) => {
      try {
        const streams = loadStreamsConfig();
        res.json(streams);
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    });

    app.post('/api/markdown-stream/streams', (req, res) => {
      try {
        const { name, cmd, format, fifo } = req.body;
        if (!name || (!cmd && !fifo)) {
          return res.status(400).json({ error: "Missing name or at least one of cmd/fifo" });
        }

        const streams = loadStreamsConfig();
        const existingIdx = streams.findIndex(s => s.name === name);

        const newStream = { name, format: format || 'raw' };
        if (cmd) newStream.cmd = cmd;
        if (fifo) newStream.fifo = fifo;

        if (existingIdx >= 0) {
          streams[existingIdx] = newStream;
        } else {
          streams.push(newStream);
        }

        saveStreamsConfig(streams);
        syncStreams();
        res.json({ success: true, streams });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    });

    app.delete('/api/markdown-stream/streams/:name', (req, res) => {
      try {
        const name = req.params.name;
        const streams = loadStreamsConfig();
        const filtered = streams.filter(s => s.name !== name);
        saveStreamsConfig(filtered);
        syncStreams();
        res.json({ success: true, streams: filtered });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    });
  },

  registerWebSocket(ws, message) {
    const { type, payload } = message;

    if (type === 'subscribe') {
      const { instanceId, streamName } = payload;
      
      // Clear any existing subscriptions for this instanceId on this socket
      for (const sub of activeSubscriptions) {
        if (sub.ws === ws && sub.instanceId === instanceId) {
          activeSubscriptions.delete(sub);
        }
      }

      // Add subscription
      const sub = { ws, instanceId, streamName };
      activeSubscriptions.add(sub);

      // Send current history immediately
      const streamInfo = streamsMap.get(streamName);
      const historyText = streamInfo ? streamInfo.history : `*No history for stream: ${streamName}*`;
      
      ws.send(JSON.stringify({
        pluginId: "org.bob.markdown-stream",
        type: "markdown-chunk",
        payload: {
          instanceId: instanceId,
          text: historyText,
          clear: true
        }
      }));

      // Send current list of streams to client
      ws.send(JSON.stringify({
        pluginId: "org.bob.markdown-stream",
        type: "streams-list",
        payload: Array.from(streamsMap.keys())
      }));
    }

    if (type === 'unsubscribe') {
      const { instanceId } = payload;
      for (const sub of activeSubscriptions) {
        if (sub.ws === ws && sub.instanceId === instanceId) {
          activeSubscriptions.delete(sub);
        }
      }
    }

    if (type === 'request-streams-list') {
      ws.send(JSON.stringify({
        pluginId: "org.bob.markdown-stream",
        type: "streams-list",
        payload: Array.from(streamsMap.keys())
      }));
    }

    // Bind close listener once per socket to remove subscriptions
    if (!ws._markdownStreamHasCloseListener) {
      ws._markdownStreamHasCloseListener = true;
      ws.on('close', () => {
        for (const sub of activeSubscriptions) {
          if (sub.ws === ws) {
            activeSubscriptions.delete(sub);
          }
        }
      });
    }
  }
};
