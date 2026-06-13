const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');

// Keep track of active SSH connections mapped by their WebSocket client
const activeSessions = new WeakMap();

module.exports = {
  registerRoutes(app) {
    // No HTTP REST routes needed for terminal connection
  },
  registerWebSocket(ws, message) {
    const { type, payload } = message;

    if (type === 'init') {
      const { host, port, user, cols, rows } = payload;
      const conn = new Client();

      // Register connection immediately to prevent leaks if client disconnects during handshake
      activeSessions.set(ws, { conn });

      ws.send(JSON.stringify({
        pluginId: "org.bob.ssh-terminal",
        type: "data",
        payload: "\r\n\x1b[33mConnecting to SSH host...\x1b[0m\r\n"
      }));

      conn.on('ready', () => {
        ws.send(JSON.stringify({
          pluginId: "org.bob.ssh-terminal",
          type: "data",
          payload: "\x1b[32mSSH Authentication successful. Opening shell...\x1b[0m\r\n"
        }));

        conn.shell({ term: 'xterm-256color', cols: cols || 80, rows: rows || 24 }, (err, stream) => {
          if (err) {
            ws.send(JSON.stringify({
              pluginId: "org.bob.ssh-terminal",
              type: "data",
              payload: `\r\n\x1b[31mShell error: ${err.message}\x1b[0m\r\n`
            }));
            conn.end();
            activeSessions.delete(ws);
            return;
          }

          // Update active session with the shell stream
          const session = activeSessions.get(ws);
          if (session) {
            session.stream = stream;
          }

          // Forward remote SSH output to the WebSocket client (xterm.js)
          stream.on('data', (data) => {
            ws.send(JSON.stringify({
              pluginId: "org.bob.ssh-terminal",
              type: "data",
              payload: data.toString('utf-8')
            }));
          });

          stream.on('close', () => {
            conn.end();
            activeSessions.delete(ws);
            ws.send(JSON.stringify({
              pluginId: "org.bob.ssh-terminal",
              type: "data",
              payload: "\r\n\x1b[31mSSH session closed by remote host.\x1b[0m\r\n"
            }));
          });
        });
      }).on('error', (err) => {
        ws.send(JSON.stringify({
          pluginId: "org.bob.ssh-terminal",
          type: "data",
          payload: `\r\n\x1b[31mSSH Connection failed: ${err.message}\x1b[0m\r\n`
        }));
        conn.end();
        activeSessions.delete(ws);
      });

      // Prepare SSH Authentication
      const authConfig = {
        host: host || 'localhost',
        port: port || 22,
        username: user || 'ros',
        readyTimeout: 20000
      };

      // Search for SSH private keys in common locations
      const homeDir = process.env.HOME || '/home/ros';
      const keyPaths = [
        path.join(homeDir, '.ssh', 'id_rsa'),
        path.join(homeDir, '.ssh', 'id_ed25519'),
        path.join(homeDir, '.ssh', 'id_ecdsa'),
        path.join(homeDir, '.ssh', 'id_dsa')
      ];

      let keyLoaded = false;
      for (const kp of keyPaths) {
        if (fs.existsSync(kp)) {
          try {
            authConfig.privateKey = fs.readFileSync(kp);
            keyLoaded = true;
            break;
          } catch (e) {
            // Ignore single read errors
          }
        }
      }

      if (!keyLoaded) {
        // Fallback or warning if no key was found
        ws.send(JSON.stringify({
          pluginId: "org.bob.ssh-terminal",
          type: "data",
          payload: "\x1b[33mWarning: No local SSH keys found in ~/.ssh/. Attempting agent auth or passwordless connection...\x1b[0m\r\n"
        }));
      }

      conn.connect(authConfig);

      // Clean up connection if client disconnects
      ws.on('close', () => {
        const session = activeSessions.get(ws);
        if (session) {
          try {
            session.conn.end();
          } catch (e) {}
          activeSessions.delete(ws);
        }
      });
    }

    if (type === 'data') {
      const session = activeSessions.get(ws);
      if (session && session.stream) {
        session.stream.write(payload);
      }
    }

    if (type === 'resize') {
      const session = activeSessions.get(ws);
      if (session && session.stream) {
        try {
          session.stream.resize(payload.cols, payload.rows);
        } catch (e) {
          // Ignore resize errors during connection termination
        }
      }
    }
  }
};
