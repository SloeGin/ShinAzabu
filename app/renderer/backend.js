// WebSocket client for the Node backend. No DOM; WebSocket is injectable for tests.
const BACKOFF_MIN = 1000, BACKOFF_MAX = 10000;

/** How many times the usual limit: herdr holds a message back while the person has a draft in that terminal (the backend gives up after 90 s). */
const SLOW = { orca_start: 2, send: 4, orca_link: 3, orca_unlink: 3, group_new: 3, group_join: 3, group_leave: 3, group_close: 3, group_send: 3, group_replies: 3, group_room: 2, project_close: 3, project_open: 3, orca_open: 2 };

export class Backend {
  constructor({ WebSocketImpl, getBackend, timeoutMs = 30000 } = {}) {
    this.WS = WebSocketImpl ?? globalThis.WebSocket;
    this.getBackend = getBackend;
    this.timeoutMs = timeoutMs;
    this._l = new Map();
    this._pending = new Map();
    this._nextId = 1;
    this._ws = null;
    this._gen = 0;
    this._retry = null;
    this._delay = BACKOFF_MIN;
    this.status = "disconnected";
  }
  on(ev, f) { if (!this._l.has(ev)) this._l.set(ev, new Set()); this._l.get(ev).add(f); }
  off(ev, f) { this._l.get(ev)?.delete(f); }
  _emit(ev, arg) { for (const f of [...(this._l.get(ev) ?? [])]) f(arg); }
  _setStatus(s) { if (this.status !== s) { this.status = s; this._emit("status", s); } }

  connect() {
    const gen = ++this._gen;
    clearTimeout(this._retry);
    this._teardown();
    this._setStatus("connecting");
    Promise.resolve().then(() => this.getBackend()).then((info) => {
      if (gen !== this._gen) return;
      const ws = new this.WS(`ws://127.0.0.1:${info.port}`);
      this._ws = ws;
      ws.onopen = () => { if (gen === this._gen) ws.send(JSON.stringify({ type: "auth", token: info.token })); };
      ws.onmessage = (e) => { if (gen === this._gen) this._onMessage(e.data); };
      ws.onerror = () => {};
      ws.onclose = () => { if (gen === this._gen) this._onClose(); };
    }).catch(() => { if (gen === this._gen) this._onClose(); });
  }
  reconnect() { this._delay = BACKOFF_MIN; this.connect(); }

  _teardown() {
    const ws = this._ws; this._ws = null;
    if (ws) { ws.onclose = null; ws.onmessage = null; try { ws.close(); } catch {} }
    this._failPending("closed");
  }
  _failPending(why) {
    for (const [, p] of this._pending) { clearTimeout(p.timer); p.reject(new Error(why)); }
    this._pending.clear();
  }
  _onClose() {
    this._ws = null;
    this._failPending("connection closed");
    this._setStatus("disconnected");
    const gen = this._gen;
    this._retry = setTimeout(() => { if (gen === this._gen) this.connect(); }, this._delay);
    this._retry?.unref?.();
    this._delay = Math.min(this._delay * 2, BACKOFF_MAX);
  }
  _onMessage(data) {
    let m; try { m = JSON.parse(data); } catch { return; }
    switch (m?.type) {
      case "hello": this._delay = BACKOFF_MIN; this._setStatus("connected"); break;
      case "world": this._emit("world", m.state); break;
      case "patch": this._emit("patch", m.ops); break;
      case "toast": this._emit("toast", m); break;
      case "term": this._emit("term", m); break;
      case "term_end": this._emit("term_end", m); break;
      case "mod_event": this._emit("mod_event", m); break;   // a mod's one-shot area trigger { id, event }
      case "mod_panel": this._emit("mod_panel", m); break;   // a mod's message to its open panel { id, msg }
      case "result": {
        const p = this._pending.get(m.id);
        if (!p) return;
        this._pending.delete(m.id); clearTimeout(p.timer);
        if (m.ok) p.resolve(m.value); else p.reject(new Error(m.error ?? "error"));
        break;
      }
    }
  }
  request(op, args = {}) {
    const ws = this._ws;
    if (!ws || ws.readyState !== 1 || this.status !== "connected") return Promise.reject(new Error("not connected"));
    const id = this._nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this._pending.delete(id); reject(new Error(`timeout: ${op}`)); }, this.timeoutMs * (SLOW[op] ?? 1));
      timer?.unref?.();
      this._pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ type: "req", id, op, args }));
    });
  }
}
