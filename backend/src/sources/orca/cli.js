// @ts-check
// Orca through its own command line: one short process for each question, never a shell.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../../platform/run.js";
import * as shapes from "./shapes.js";
import { OrcaError } from "./shapes.js";

const INTERNAL = fileURLToPath(new URL("./internal.cjs", import.meta.url));
const TIMEOUT_MS = 10000, SEND_MS = 30000, TEXT_MAX = 200 * 1024;
/** Orca does not run, or not any more. */
const STOPPED = new Set(["runtime_unavailable", "runtime_not_running", "runtime_unreachable"]);

export class OrcaCli {
  /** The same question at the same time is asked once. @type {Map<string, Promise<any>>} */
  #asking = new Map();
  /** @type {Set<string>} */ #said = new Set();
  /** @param {{ bin: string, env?: NodeJS.ProcessEnv, log?: (...a: any[]) => void, spawn?: typeof run, timeoutMs?: number, sendMs?: number }} deps */
  constructor({ bin, env = process.env, log = () => {}, spawn = run, timeoutMs = TIMEOUT_MS, sendMs = SEND_MS }) {
    // this computer's own Orca, also when the office was started from a terminal inside Orca
    const { ORCA_ENVIRONMENT, ORCA_PAIRING_CODE, ORCA_PAIRING_ADDRESS, ORCA_CLI_COMMAND, ...own } = env;
    this.bin = bin; this.env = own; this.log = log; this.spawn = spawn; this.timeoutMs = timeoutMs; this.sendMs = sendMs;
  }

  /** @param {string[]} args @param {number} [ms] @returns {Promise<any>} */
  async #call(args, ms = this.timeoutMs) {
    const { code, stdout } = await this.spawn([this.bin, ...args, "--json"], { timeoutS: ms / 1000, env: this.env });
    /** @type {any} */ let a;
    try { a = JSON.parse(stdout); } catch { throw code === null ? new OrcaError("timeout", "orca: no answer in time") : new OrcaError("shape", "orca: the answer is no JSON"); }
    if (a?.ok === true) return a.result;
    const e = a?.error, id = e?.data?.orchestrationRequestId;
    throw new OrcaError(STOPPED.has(e?.code) ? "stopped" : "refused", typeof e === "string" ? e : typeof e?.message === "string" ? e.message : "orca: refused", typeof id === "string" ? id : undefined);
  }
  /** @template T @param {(r: any) => T} shape @param {string[]} args @returns {Promise<T>} */
  #ask(shape, ...args) { return this.#once(args.join("\0"), async () => shape(await this.#call(args))); }
  /** @template T @param {string} key @param {() => Promise<T>} fn @returns {Promise<T>} */
  #once(key, fn) {
    let p = this.#asking.get(key);
    if (!p) { p = fn().finally(() => this.#asking.delete(key)); this.#asking.set(key, p); }
    return p;
  }

  /** Whether Orca runs; asking never starts it. */
  status() { return this.#once("up", async () => shapes.status(await this.#call(["status"]))); }
  bots() { return this.#ask(shapes.bots, "bot", "list"); }
  chats(/** @type {string} */ bot) { return this.#ask(shapes.chats, "bot", "chats", `--bot=${bot}`); }
  agents() { return this.#ask(shapes.agents, "agent", "list"); }
  projects() { return this.#ask(shapes.projects, "project", "list"); }
  /** The repositories the person hid: a project is closed when all of its own are. */
  hidden() { return this.#ask(shapes.hidden, "repo", "list"); }
  async show(/** @type {string} */ repo, /** @type {boolean} */ shown) { await this.#call(["repo", shown ? "unhide" : "hide", `--repo=id:${repo}`]); }
  /** Orca's own window. */
  async app() { await this.#call(["open"], this.sendMs); }
  read(/** @type {string} */ chat, /** @type {number} */ limit) { return this.#ask(shapes.read, "agent", "read", `orca_session_id:${chat}`, `--limit=${limit}`); }
  /** Never asked twice by itself: an error with kind timeout, or with a requestId, means that it may have arrived. again: that request, to
   *  learn what became of it (Orca replays it and never takes it twice). */
  async send(/** @type {string} */ chat, /** @type {string} */ text, /** @type {string} */ again = "") {
    if (Buffer.byteLength(text) > TEXT_MAX || text.includes("\0")) throw new OrcaError("refused", "orca: this text cannot be sent");
    return shapes.sent(await this.#call(["agent", "send", `--id=orca_session_id:${chat}`, `--text=${text}`, ...(again ? [`--retry-request=${again}`] : [])], this.sendMs));
  }
  /** Whether Orca has a window on this computer. */
  window() { return this.#ask((r) => r?.app?.desktopWindowStatus === "available", "status"); }
  /** Show a chat in Orca's own window. */
  async open(/** @type {string} */ chat, /** @type {string} */ bot) { await this.#call(["bot", "chats", "open", chat, `--bot=${bot}`, "--focus"]); }

  /** The bots' projects and groups (internal.cjs). groups null: Orca did not say, and the chats' titles have to do. */
  inner() {
    return this.#once("inner", async () => {
      let r = null;
      try {
        const client = path.join(path.dirname(fs.realpathSync(this.bin)), "..", "app.asar.unpacked", "out", "cli", "runtime", "client.js");
        if (fs.existsSync(client)) r = JSON.parse((await this.spawn([process.execPath, INTERNAL, client], { timeoutS: 15, env: { ...this.env, ELECTRON_RUN_AS_NODE: "1" } })).stdout);
      } catch { /* as if it said nothing */ }
      for (const k of ["projects", "groups"]) if (!Array.isArray(r?.[k])) this.#missing(k);
      return shapes.inner(r);
    });
  }
  #missing(/** @type {string} */ what) { if (this.#said.has(what)) return; this.#said.add(what); this.log(`orca does not say its bots' ${what}`); }
}
