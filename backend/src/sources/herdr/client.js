// @ts-check
import { EventEmitter } from "node:events";
import { spawn, execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Locate `hc`: SHINAZABU_HC, else PATH, else well-known install dirs. */
export function findHc(env = process.env) {
  if (env.SHINAZABU_HC) return env.SHINAZABU_HC;
  const dirs = (env.PATH || "").split(path.delimiter).filter(Boolean);
  dirs.push(path.join(os.homedir(), ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin");
  for (const d of dirs) {
    const p = path.join(d, "hc");
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch {}
  }
  return "hc";
}

const rpcError = (message, kind, extra = {}) => Object.assign(new Error(message), { kind, ...extra });

export class CoreClient extends EventEmitter {
  constructor({ command = findHc(), args = ["connect"], startCommand = null } = {}) {
    super();
    this.startCommand = startCommand; // {command, args}; default: `<hc> server start`
    this.established = false; // true once a connection finished hello (and resubscribe)
    this.command = command;
    this.args = args;
    this.proc = null;
    this.nextId = 1;
    this.pending = new Map();
    this.subscribeParams = null;
    this.stopped = false;
    this.backoff = 500;
    this.buf = "";
  }

  /** Connect, send hello, resolve with its result. */
  async start() {
    this.stopped = false;
    let lastErr;
    for (let i = 0; i < 2; i++) {
      try { return await this.#established(await this.#connect()); } catch (e) { lastErr = e; }
    }
    // hello failed twice: ask hc to start the core once, then reconnect.
    const sc = this.startCommand ?? { command: this.command, args: ["server", "start"] };
    await new Promise((/** @type {(v?: any) => void} */ r) => execFile(sc.command, sc.args, { timeout: 15000 }, () => r()));
    try { return await this.#established(await this.#connect()); } catch (e) { throw e || lastErr; }
  }

  #established(result) {
    this.established = true;
    return result;
  }

  stop() {
    this.stopped = true;
    this.established = false;
    clearTimeout(this.retryTimer);
    const p = this.proc;
    this.proc = null;
    if (p) { p.removeAllListeners(); p.kill(); }
    this.#rejectAll(rpcError("client stopped", "down"));
  }

  call(method, params = {}, { timeoutMs = 15000 } = {}) {
    return this.#send(method, params, timeoutMs);
  }

  /** Subscribe; the result is emitted as "snapshot". Re-sent after reconnect. */
  async subscribe(params = {}) {
    this.subscribeParams = params;
    const r = await this.call("events.subscribe", params);
    this.emit("snapshot", r?.terminals ?? []);
    return r;
  }

  #send(method, params, timeoutMs) {
    return new Promise((resolve, reject) => {
      if (!this.proc) return reject(rpcError("core connection is down", "down", { unsent: true }));   // unsent: never written
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(rpcError(`${method} timed out`, "timeout"));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }

  #rejectAll(err) {
    for (const [id, p] of this.pending) { clearTimeout(p.timer); p.reject(err); }
    this.pending.clear();
  }

  async #connect() {
    const proc = spawn(this.command, this.args, { stdio: ["pipe", "pipe", "ignore"] });
    this.proc = proc;
    this.buf = "";
    const exited = new Promise((_, rej) => {
      proc.on("error", (e) => rej(rpcError(e.message, "spawn")));
      proc.on("exit", () => rej(rpcError("hc exited", "down")));
    });
    exited.catch(() => {});
    proc.stdin.on("error", () => {});
    proc.stdout.on("data", (d) => this.#onData(d));
    proc.on("exit", () => this.#onExit(proc));
    proc.on("error", () => this.#onExit(proc));
    try {
      return await Promise.race([this.#send("hello", { generation: 1 }, 10000), exited]);
    } catch (e) {
      if (this.proc === proc) { this.proc = null; proc.removeAllListeners(); proc.kill(); }
      throw e;
    }
  }

  #onData(chunk) {
    this.buf += chunk.toString("utf8");
    let i;
    while ((i = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      this.#onMessage(msg);
    }
  }

  #onMessage(msg) {
    if (msg.id === undefined || msg.id === null) {
      const params = msg.params;
      if (msg.method === "event") this.emit("event", params, msg.method);
      else if (msg.method === "heartbeat") this.emit("heartbeat", params);
      else if (msg.method === "missed") this.emit("missed", params);
      return;
    }
    const p = this.pending.get(msg.id);
    if (!p) return;
    this.pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.error) {
      p.reject(rpcError(msg.error.message || "error", msg.error.data?.kind ?? "error", { code: msg.error.code, data: msg.error.data }));
    } else p.resolve(msg.result);
  }

  #onExit(proc) {
    if (this.proc !== proc) return; // superseded or stopped
    this.proc = null;
    this.#rejectAll(rpcError("core connection lost", "down"));   // written: it may have arrived
    // A connect attempt in progress (start() or a reconnect) handles its own failure.
    if (this.stopped || !this.established) return;
    this.established = false;
    this.emit("down");
    this.#scheduleReconnect();
  }

  #scheduleReconnect() {
    if (this.stopped) return;
    const delay = this.backoff;
    this.backoff = Math.min(this.backoff * 2, 5000);
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(async () => {
      if (this.stopped) return;
      try {
        await this.#connect();
        if (this.subscribeParams) await this.subscribe(this.subscribeParams);
        this.established = true;
        this.backoff = 500;
        this.emit("up");
      } catch {
        const p = this.proc;
        this.proc = null;
        if (p) { p.removeAllListeners(); p.on("error", () => {}); p.kill(); }
        this.#scheduleReconnect();
      }
    }, delay);
  }
}
