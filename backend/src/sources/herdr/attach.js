// @ts-check
import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { encodeFrame, FrameReader, KIND } from "./frames.js";
import { findHc } from "./client.js";
import { t } from "../../i18n.js";

const rpcError = (message, kind, extra = {}) => Object.assign(new Error(message), { kind, ...extra });
const CLOSE_GRACE_MS = 1000;
const OPEN_TIMEOUT_MS = 10000;

/**
 * One framed `hc connect` carrying one terminal.attach stream.
 * Events: "data"(Buffer), "end"({reason, exit_code?, signal?}) exactly once after a successful open.
 */
export class AttachStream extends EventEmitter {
  constructor({ command = findHc(), args = ["connect"], openTimeoutMs = OPEN_TIMEOUT_MS } = {}) {
    super();
    this.openTimeoutMs = openTimeoutMs;
    this.command = command;
    this.args = args;
    /** @type {any} */
    this.proc = null;
    this.channel = null;
    this.ended = false;
    this.closing = false;
    this.framed = false;
    this.headBuf = Buffer.alloc(0);
    this.reader = new FrameReader();
    /** The open that waits for its answer. @type {any} */
    this.openReq = null;
    this.attachId = 2;
  }

  async open({ address, cols, rows, display }) {
    const proc = spawn(this.command, this.args, { stdio: ["pipe", "pipe", "ignore"] });
    this.proc = proc;
    proc.stdin.on("error", () => {});
    proc.stdout.on("data", (d) => this.#onBytes(d));
    proc.on("error", () => this.#down());
    proc.on("close", () => this.#down()); // "close" fires after stdout is drained; "exit" can beat the last data
    return new Promise((resolve, reject) => {
      this.openReq = { resolve, reject, terminal: address, cols, rows, display };
      // an older core may never answer: give up, kill the child
      this.openTimer = setTimeout(() => this.#fail(rpcError(t("herdr-core 没有及时回应终端连接"), "timeout")), this.openTimeoutMs);
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "hello", params: { generation: 1, framed: true } }) + "\n");
    });
  }

  write(data) {
    this.#send(KIND.DATA, typeof data === "string" ? Buffer.from(data, "utf8") : data);
  }

  resize(cols, rows) {
    const b = Buffer.alloc(4);
    b.writeUInt16LE(cols, 0);
    b.writeUInt16LE(rows, 2);
    this.#send(KIND.RESIZE, b);
  }

  focus(on) {
    this.#send(KIND.FOCUS, Buffer.from([on ? 1 : 0]));
  }

  credit(n) {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n, 0);
    this.#send(KIND.CREDIT, b);
  }

  close() {
    if (this.closing || this.ended) return;
    this.closing = true;
    if (this.channel === null) return this.#kill();
    this.proc?.stdin.write(encodeFrame(this.channel, KIND.CLOSE));
    this.closeTimer = setTimeout(() => this.#finish({ reason: "detached" }), CLOSE_GRACE_MS);
  }

  #send(kind, payload) {
    if (this.ended || this.closing || this.channel === null || !this.proc) return;
    this.proc.stdin.write(encodeFrame(this.channel, kind, payload));
  }

  #kill() {
    clearTimeout(this.closeTimer);
    clearTimeout(this.openTimer);
    const p = this.proc;
    if (p) { try { p.stdin.end(); } catch {} p.kill(); }
  }

  #finish(info) {
    if (this.ended) return;
    this.ended = true;
    this.#kill();
    this.emit("end", info);
  }

  #down() {
    if (this.openReq) {
      const { reject } = this.openReq;
      this.openReq = null;
      this.ended = true;
      this.#kill();
      return reject(rpcError("core connection is down", "down"));
    }
    this.#finish({ reason: this.closing ? "detached" : "down" });
  }

  #onBytes(chunk) {
    if (this.ended) return;
    if (!this.framed) {
      this.headBuf = Buffer.concat([this.headBuf, chunk]);
      const i = this.headBuf.indexOf(10);
      if (i < 0) return;
      let msg;
      try { msg = JSON.parse(this.headBuf.subarray(0, i).toString("utf8")); } catch { return this.#fail(rpcError("bad hello reply", "protocol")); }
      const rest = this.headBuf.subarray(i + 1);
      this.headBuf = Buffer.alloc(0);
      if (msg.error) return this.#fail(this.#toError(msg.error));
      if (msg.result?.framed !== true) return this.#fail(rpcError(t("herdr-core 太旧了，不支持终端抽屉，请更新它"), "unsupported"));
      this.framed = true;
      const { terminal, cols, rows, display } = this.openReq;
      this.proc.stdin.write(encodeFrame(0, KIND.DATA, Buffer.from(JSON.stringify({ jsonrpc: "2.0", id: this.attachId, method: "terminal.attach", params: { terminal, cols, rows, display } }))));
      if (!rest.length) return;
      chunk = rest;
    }
    let frames;
    try { frames = this.reader.push(chunk); } catch { return this.#down(); }
    for (const f of frames) {
      if (this.ended) return;
      this.#onFrame(f);
    }
  }

  #toError(e) {
    return rpcError(e.message || "error", e.data?.kind ?? "error", { code: e.code, data: e.data });
  }

  #fail(err) {
    const req = this.openReq;
    this.openReq = null;
    this.ended = true;
    this.#kill();
    req?.reject(err);
  }

  #onFrame(f) {
    if (f.channel === 0) {
      if (f.kind !== KIND.DATA || !this.openReq) return;
      let msg;
      try { msg = JSON.parse(f.payload.toString("utf8")); } catch { return; }
      if (msg.id !== this.attachId) return;
      if (msg.error) return this.#fail(this.#toError(msg.error));
      if (!Number.isInteger(msg.result?.channel)) return this.#fail(rpcError("bad attach reply", "protocol"));
      const { resolve } = this.openReq;
      this.openReq = null;
      clearTimeout(this.openTimer);
      this.channel = msg.result.channel;
      resolve(msg.result);
      return;
    }
    if (f.channel !== this.channel) return;
    if (f.kind === KIND.DATA) this.emit("data", f.payload);
    else if (f.kind === KIND.CLOSE) {
      if (!f.payload.length) return this.#finish({ reason: this.closing ? "detached" : "down" });
      let info;
      try { info = JSON.parse(f.payload.toString("utf8")); } catch { info = { reason: "down" }; }
      this.#finish(info);
    }
  }
}
