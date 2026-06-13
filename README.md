# Markdown Stream Widget Configuration Guide

The **Markdown Stream Widget** allows you to read the standard output (`stdout`) of any running shell process and stream it in real time to your dashboard panels.

You can configure stream sources dynamically at runtime without restarting the backend, either by editing the YAML configuration file directly or by interacting with the backend APIs.

---

## Stream Management Overview

Stream sources are configured in the `config/streams.yaml` file. The backend automatically watches this file for changes, spawning new processes, updating existing ones, or stopping removed ones dynamically.

### Configuration Location
* **File path:** `config/streams.yaml` (inside `/blue/dev/dashboard/`)
* **API Endpoints:**
  * `GET /api/markdown-stream/streams` — List all streams.
  * `POST /api/markdown-stream/streams` — Add or update a stream source (Payload: `{ name, cmd, format }`).
  * `DELETE /api/markdown-stream/streams/:name` — Remove a stream source.

---

## 1. Connecting a Raw Stream

A **Raw Stream** forwards the process's standard output directly to the Markdown Stream panel as-is. This is useful for logs, output monitors, standard command tools (like `ping` or `tail`), or any pre-formatted markdown output.

### Configuration Example
To connect a raw stream, set the `format` option to `"raw"` in your configuration:

```yaml
streams:
  - name: "System Ping Status"
    cmd: "ping -c 100 127.0.0.1"
    format: "raw"
```

* **How it works:** Every line printed to `stdout` by the process is piped straight to the widget.
* **Rendering:** If your command outputs markdown elements (e.g., `**bold**`, `- list item`, `# header`), they will render dynamically in real time.

---

## 2. Connecting a YAML Stream

A **YAML Stream** processes structured, multi-document YAML outputs. This is particularly useful for LLM outputs, agents, or APIs that output token-by-token content wrapped in JSON/YAML metadata.

The parser reads independent YAML documents separated by `---` and extracts the content of the `data:` key.

### Handling Quotes and Whitespace
Crucially, the parser evaluates string values. If the output includes quotes for escaping, they are automatically stripped by the YAML parser so only the actual string content is passed through:
* `data: ' Anthrop'` -> streams ` Anthrop`
* `data: ' **'` -> streams ` **`
* `data: versteckten Schutz` -> streams `versteckten Schutz`

### Configuration Example
Set the `format` option to `"yaml"` in your configuration:

```yaml
streams:
  - name: "AI Agent Output"
    cmd: "node config/yaml_stream_demo.js"
    format: "yaml"
```

### Format of the Process Output
Your spawned command/process should print YAML documents separated by the standard YAML separator `---` on a new line. For example:

```yaml
data: -Forschern macht
---
data: ' Anthrop'
---
data: ic die
---
data: ' **'
---
data: versteckten Schutz
---
data: mechanismen** von
---
data: ' Claude'
---
data: ' F'
---
```

---

## 3. Connecting a FIFO Pipe Stream

You can configure the widget to read directly from a **Named Pipe (FIFO)**. 

### Key Behaviors
* **Automatic Creation:** If the FIFO pipe does not exist at the specified path, the backend will automatically create it using `mkfifo` before opening the stream.
* **Resilient / Persistent:** The stream opens the pipe in read-write (`r+`) mode. This keeps the reader open even when external writers close their connection, preventing the backend process from crashing or collapsing. When no one is writing, the stream sits quietly waiting for data.
* **Optional Command:** You can specify `fifo` alongside `cmd`. If both are provided, the backend will spawn the command (which might write to the FIFO or standard output) and also listen to the FIFO.

### Configuration Example
To connect a FIFO stream, add the `fifo` key to the stream configuration:

```yaml
streams:
  - name: "My FIFO Stream"
    fifo: "config/my_pipe"
    format: "raw"
```

You can write data to this FIFO pipe from any terminal or process, and it will render in the Markdown Stream panel in real time:
```bash
echo "Hello from the terminal!" > config/my_pipe
```

---

## Complete `config/streams.yaml` Example

Here is a complete, ready-to-use configuration file defining all stream types:

```yaml
streams:
  - name: "Local Ping"
    cmd: "ping -c 100 127.0.0.1"
    format: "raw"
  - name: "YAML Demo"
    cmd: "node config/yaml_stream_demo.js"
    format: "yaml"
  - name: "FIFO Demo"
    fifo: "config/demo_pipe"
    format: "raw"
```

---

## How to Test the Setup

1. **Verify the Demo Script**: The monorepo comes with a demo script at `config/yaml_stream_demo.js` that outputs structured YAML document chunks.
2. **Open the Dashboard**: Spawn a new **Markdown Stream** widget from the widget spawn menu.
3. **Select Stream Source**: Hover your mouse over the Markdown Stream panel. A dropdown selector will appear at the top-right. Select either `"Local Ping"`, `"YAML Demo"`, or `"FIFO Demo"`.
4. **See it in Action**: 
   * Selecting **Local Ping** will stream the ping stdout line by line.
   * Selecting **YAML Demo** will stream the parsed text.
   * Selecting **FIFO Demo** will create a named pipe at `config/demo_pipe`. Run `echo "Hello **World**" > config/demo_pipe` in your shell, and see it render immediately.

