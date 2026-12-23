// Runs one mod's `main` in its own Node process, the mod platform's security boundary. The process is the app's own
// Node (Electron with ELECTRON_RUN_AS_NODE=1) under Node's permission model: it may read only its folder and the SDK
// file, write only <folder>/data, and may not start processes, workers or native addons. Network stays allowed
// (on a Node that gates it too, with --allow-net). Node 24's model does not gate local sockets or signals, so the SDK's
// guard.mjs is preloaded (--import) to refuse those: a check inside the mod's process, not an OS sandbox.
// It gets a small environment, not the backend's.
//
// The mod talks over stdio, one JSON message per line, { t: "<name>", ...args } both ways (see mod-sdk/office.mjs).
// stdout lines over MAX_LINE are dropped; other stdout that is not a message, and every stderr line, is a "log"
// event with a second argument "mod" (the mod's own output, which the manager rate-limits); the host's own lines
// (exited, crashed, killed, ...) have none.
// A crash restarts it after BACKOFF_MS; CRASH_LIMIT crashes within CRASH_WINDOW_MS mark it "failed" until start()
// is called again. A clean exit (code 0) is just "stopped".
//
// A symlinked mod folder is resolved once to its real path, which is what the permission flags, cwd and main use:
// the permission model checks real paths. The model does follow symlinks that already exist, though, so before each
// start the folder is walked: a symlink that points (or would point, if dangling) outside it, or a data/ that is a
// symlink, refuses the start. The mod cannot make symlinks itself (that needs write access to both ends).

import { EventEmitter } from "node:events";
import * as childProcess from "node:child_process";
import { lstatSync, mkdirSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

// Preloaded into every mod (--import) from the SDK's folder: it blocks local sockets and signals to other processes,
// which Node 24's permission model leaves open (see mod-sdk/guard.mjs).
export const GUARD_FILE = "guard.mjs";
export const BACKOFF_MS = [1000, 2000, 4000, 8000, 10_000];
export const CRASH_LIMIT = 5;
export const CRASH_WINDOW_MS = 60_000;
export const KILL_MS = 2000;
// When the whole backend shuts down (Mods.stopAll): SIGKILL sooner, so it lands before the backend's own exit killer
// (main.js: SHUTDOWN_KILL_MS + 300) ends the backend and leaves a mod that ignores SIGTERM behind.
export const SHUTDOWN_KILL_MS = 1500;
export const MAX_LINE = 256 * 1024;
export const MAX_PENDING = 1024 * 1024;   // bytes queued for a mod that is not reading its stdin, before sends are dropped
const MAX_LOG = 2000;   // characters of one log line kept
const MAX_WALK = 100_000;   // entries checked for symlinks before a folder is refused as too big

// What the mod's environment keeps from the backend's: locale, time zone and proxies; never tokens or NODE_OPTIONS.
const ENV_KEEP = ["PATH", "HOME", "USER", "LANG", "LC_ALL", "LC_CTYPE", "TZ", "SystemRoot",
  "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy"];

const clip = (s) => (s.length > MAX_LOG ? s.slice(0, MAX_LOG) + "…" : s);
// Node 25+ also puts the network under the permission model (--allow-net); Electron 45's Node 24 does not have it
// and would refuse the flag. The mod runs on this same binary (execPath defaults to process.execPath).
export const NET_FLAG = process.allowedNodeEnvironmentFlags.has("--allow-net") ? ["--allow-net"] : [];
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);

const within = (dir, p) => { const r = relative(dir, p); return r === "" || (r !== ".." && !r.startsWith(".." + sep) && !isAbsolute(r)); };

/** Why a real mod folder is unsafe to run (a symlink out of it), or null. Does not follow symlinked folders. */
function unsafeLink(dir) {
  const stack = [dir];
  let seen = 0;
  while (stack.length) {
    const d = stack.pop();
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (++seen > MAX_WALK) return `more than ${MAX_WALK} files to check for links`;
      const p = join(d, e.name);
      if (e.isDirectory()) { stack.push(p); continue; }
      if (!e.isSymbolicLink()) continue;
      const target = resolve(dirname(p), readlinkSync(p));
      let real = target;
      try { real = realpathSync(p); } catch {}   // dangling: judged by where it points
      if (!within(dir, target) || !within(dir, real)) return `${relative(dir, p)} links outside the mod folder`;
    }
  }
  return null;
}

/** Splits a byte stream into lines; a line longer than max bytes is skipped (onLong is told once). */
class Lines {
  constructor(max, onLine, onLong) {
    Object.assign(this, { max, onLine, onLong });
    this.parts = []; this.size = 0; this.long = false;
  }

  push(chunk) {
    let start = 0;
    while (start < chunk.length) {
      const nl = chunk.indexOf(10, start);
      const end = nl === -1 ? chunk.length : nl;
      if (!this.long) {
        this.size += end - start;
        if (this.size > this.max) { this.long = true; this.parts = []; }
        else if (end > start) this.parts.push(chunk.subarray(start, end));
      }
      if (nl === -1) break;
      this.#emit();
      start = nl + 1;
    }
  }

  /** The stream ended: a last line without a newline still counts. */
  end() { if (this.size > 0 || this.long) this.#emit(); }

  #emit() {
    const { long, parts } = this;
    this.parts = []; this.size = 0; this.long = false;
    if (long) this.onLong();
    else this.onLine(Buffer.concat(parts).toString("utf8").replace(/\r$/, ""));
  }
}

export class ModHost extends EventEmitter {
  /** netFlags: --allow-net or nothing, for execPath's Node (NET_FLAG is right for this process's own binary). */
  constructor({ mod, sdkPath, execPath = process.execPath, netFlags = NET_FLAG, spawn = childProcess.spawn, now = Date.now, timers = globalThis }) {
    super();
    if (!mod?.main) throw new Error(`mod ${mod?.id} has no main: it has no process`);
    Object.assign(this, { mod, sdkPath, execPath, netFlags, spawn, now, timers });
    this.status = "stopped";
    this.child = null;
    this.crashes = [];          // times of recent crashes
    this.restartTimer = null;
    this.stopping = null;       // { promise, resolve, killTimer } while a stop waits for the process to end
    this.startAfterStop = false;
    this.paths = null;          // real paths, resolved once
    this.stdinFull = false;     // send() is dropping messages until the mod's stdin drains
  }

  /** Starts the process (also re-enables a failed mod). No-op while running. */
  start() {
    if (this.stopping) { this.startAfterStop = true; return; }
    if (this.child) return;
    this.crashes = [];
    this.#clearRestart();
    this.#spawn();
  }

  /** Stops the process: SIGTERM, then SIGKILL after killMs. Resolves once it has ended. */
  stop(killMs = KILL_MS) {
    this.startAfterStop = false;
    this.#clearRestart();
    if (this.stopping) return this.stopping.promise;
    if (!this.child) { this.#setStatus("stopped"); return Promise.resolve(); }
    const child = this.child;
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    this.stopping = { promise, resolve, killTimer: null };
    this.stopping.killTimer = this.timers.setTimeout(() => {
      this.emit("log", `did not stop in ${killMs / 1000} s: killed`);
      try { child.kill("SIGKILL"); } catch {}
    }, killMs);
    try { child.kill("SIGTERM"); } catch {}
    return promise;
  }

  /** Sends one message to the mod; dropped when it is not running. → whether it was written. */
  send(msg) {
    const stdin = this.child?.stdin;
    if (!stdin?.writable || this.stopping) return false;
    if (stdin.writableLength > MAX_PENDING) {
      if (!this.stdinFull) {   // one log line per overflow, until the mod reads again
        this.stdinFull = true;
        this.emit("log", `not reading its stdin: messages dropped (over ${MAX_PENDING / 1024 / 1024} MiB waiting)`);
        stdin.once("drain", () => { this.stdinFull = false; });
      }
      return false;
    }
    stdin.write(JSON.stringify(msg) + "\n");
    return true;
  }

  #resolvePaths() {
    if (this.paths) return this.paths;
    const dir = realpathSync(this.mod.dir);
    const sdk = realpathSync(this.sdkPath);
    const guard = realpathSync(join(dirname(this.sdkPath), GUARD_FILE));
    return (this.paths = { dir, sdk, guard, data: join(dir, "data"), main: join(dir, this.mod.main) });
  }

  #spawn() {
    let p;
    try {
      p = this.#resolvePaths();
      const why = unsafeLink(p.dir);
      if (why) throw new Error(why);
      const data = lstatSync(p.data, { throwIfNoEntry: false });   // checked first: the backend itself is not sandboxed
      if (data && !data.isDirectory()) throw new Error("data must be a folder, not a link or a file");
      if (!data) mkdirSync(p.data);
    } catch (e) {
      this.emit("log", `could not start: ${e.message}`);
      this.#setStatus("failed");
      return;
    }
    const env = { ELECTRON_RUN_AS_NODE: "1", SHINAZABU_SDK: p.sdk, SHINAZABU_MOD_DATA: p.data };
    for (const k of ENV_KEEP) if (process.env[k] !== undefined && !(k in env)) env[k] = process.env[k];
    const args = ["--permission", `--allow-fs-read=${p.dir}`, `--allow-fs-read=${p.sdk}`, `--allow-fs-read=${p.guard}`,
      `--allow-fs-write=${p.data}`, ...this.netFlags, `--import=${pathToFileURL(p.guard).href}`, p.main];
    let child;
    try {
      child = this.spawn(this.execPath, args, { cwd: p.dir, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    } catch (e) {
      this.emit("log", `could not start: ${e.message}`);
      this.#crashed();
      return;
    }
    this.child = child;
    this.stdinFull = false;
    const out = new Lines(MAX_LINE, (line) => this.#line(line), () => this.emit("log", `dropped a message over ${MAX_LINE / 1024} KiB`, "mod"));
    const err = new Lines(MAX_LINE, (line) => this.emit("log", clip(line), "mod"), () => this.emit("log", `(a stderr line over ${MAX_LINE / 1024} KiB)`, "mod"));
    child.stdout.on("data", (b) => out.push(b));
    child.stderr.on("data", (b) => err.push(b));
    child.stdin.on("error", () => {});   // EPIPE when it has just died: the exit is handled below
    let ended = false;
    const end = (how) => {
      if (ended) return;
      ended = true;
      out.end(); err.end();
      this.#ended(child, how);
    };
    child.on("error", (e) => {
      this.emit("log", `process error: ${e.message}`);
      if (child.pid === undefined) end({ error: e });   // never started; otherwise "close" follows
    });
    child.on("close", (code, signal) => end({ code, signal }));
    this.#setStatus("running");
  }

  #line(line) {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { this.emit("log", clip(line), "mod"); return; }
    if (!isObj(msg) || typeof msg.t !== "string") { this.emit("log", clip(line), "mod"); return; }
    this.emit("message", msg);
  }

  #ended(child, { code, signal, error }) {
    if (this.child !== child) return;
    this.child = null;
    if (this.stopping) {
      const { resolve, killTimer } = this.stopping;
      this.timers.clearTimeout(killTimer);
      this.stopping = null;
      this.#setStatus("stopped");
      resolve();
      if (this.startAfterStop) { this.startAfterStop = false; this.start(); }
      return;
    }
    if (!error && code === 0) { this.emit("log", "exited"); this.#setStatus("stopped"); return; }
    if (!error) this.emit("log", `crashed (${signal ? `signal ${signal}` : `exit code ${code}`})`);
    this.#crashed();
  }

  #crashed() {
    const t = this.now();
    this.crashes = [...this.crashes.filter((at) => t - at < CRASH_WINDOW_MS), t];
    if (this.crashes.length >= CRASH_LIMIT) {
      this.emit("log", `crashed ${CRASH_LIMIT} times in ${CRASH_WINDOW_MS / 1000} s: not restarted`);
      this.#setStatus("failed");
      return;
    }
    this.#setStatus("stopped");
    const delay = BACKOFF_MS[Math.min(this.crashes.length, BACKOFF_MS.length) - 1];
    this.restartTimer = this.timers.setTimeout(() => { this.restartTimer = null; this.#spawn(); }, delay);
    this.restartTimer?.unref?.();
  }

  #clearRestart() {
    if (this.restartTimer == null) return;
    this.timers.clearTimeout(this.restartTimer);
    this.restartTimer = null;
  }

  #setStatus(s) {
    if (this.status === s) return;
    this.status = s;
    this.emit("status", s);
  }
}
