// @ts-check
// Orca without a window (`orca serve`), for this computer only. It is started when the person asks for it and at no other
// time, and ended with the office. An Orca that was there already is used as it is and never ended.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { run } from "../../platform/run.js";
import { replaceFile } from "../../platform/replace-file.js";
import { t } from "../../i18n.js";

const ARGS = ["serve", "--bind", "127.0.0.1", "--no-pairing"], KEPT = 2000, LINE_MAX = 200;
const pause = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
const alive = (/** @type {number} */ pid) => { try { process.kill(pid, 0); return true; } catch (e) { return /** @type {any} */ (e)?.code === "EPERM"; } };
/** When a process began, as the system writes it; "" when there is none. With its number this names one process for good. */
export async function startedAt(/** @type {number} */ pid) {
  return (await run(["ps", "-o", "lstart=", "-p", String(pid)], { timeoutS: 5, env: { PATH: process.env.PATH, LC_ALL: "C" } })).stdout.trim();
}
const lastLine = (/** @type {string} */ s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").split(/[\r\n]+/).map((l) => l.replace(/[\x00-\x1f\x7f]/g, "").trim()).filter(Boolean).at(-1)?.slice(0, LINE_MAX) ?? "";

export class Serve {
  /** @type {import("node:child_process").ChildProcess | null} */ #child = null;
  /** @type {Promise<{ ok: boolean, error?: string }> | null} */ #starting = null;
  /** @type {Promise<void> | null} */ #sweeping = null;
  #ending = false;
  /**
   * file: where the process is noted, for the next backend if this one dies. up(): whether Orca answers; it throws when that is not known.
   * @param {{ file: string, env: NodeJS.ProcessEnv, up: () => Promise<boolean>, log?: (...a: any[]) => void, waitMs?: number, killMs?: number, pollMs?: number }} deps
   */
  constructor({ file, env, up, log = () => {}, waitMs = 30000, killMs = 5000, pollMs = 500 }) {
    // as in cli.js: this computer's own Orca; and Orca is an Electron app, which must not come up as plain Node
    const { ORCA_ENVIRONMENT, ORCA_PAIRING_CODE, ORCA_PAIRING_ADDRESS, ORCA_CLI_COMMAND, ELECTRON_RUN_AS_NODE, ...own } = env;
    this.file = file; this.env = own; this.up = up; this.log = log; this.waitMs = waitMs; this.killMs = killMs; this.pollMs = pollMs;
  }
  /** Whether the Orca that runs was started here. */
  get mine() { return this.#child !== null; }

  /** The person asked for it. @param {string} bin @returns {Promise<{ ok: boolean, error?: string }>} */
  start(bin) { return this.#starting ??= this.#start(bin).finally(() => { this.#starting = null; }); }
  async #start(/** @type {string} */ bin) {
    await this.#sweeping;
    if (this.#child) return { ok: true };
    try { if (await this.up()) return { ok: true }; } catch { return { ok: false, error: t("Orca 没有回应") }; }
    if (this.#ending) return { ok: false, error: "" };
    let said = "", failed = false;
    const child = spawn(bin, ARGS, { env: this.env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    const gone = new Promise((r) => { child.once("error", () => { failed = true; r(null); }); child.once("exit", r); });
    for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { said = (said + d).slice(-KEPT); });
    const closed = new Promise((r) => child.once("close", r));   // its last words come after its end
    let over = false; this.#child = child;
    gone.then(() => { over = true; if (this.#child === child) { this.#child = null; this.#forget(); } });
    this.log("orca is started without a window");
    if (child.pid) this.#note(child.pid, await startedAt(child.pid), () => over);
    let late = false, /** @type {any} */ timer = null;
    const enough = Promise.race([gone, new Promise((r) => { timer = setTimeout(() => { late = true; r(null); }, this.waitMs); })]).then(() => false);
    while (!over && !late && !this.#ending) {
      if (await Promise.race([this.up().catch(() => false), enough])) { clearTimeout(timer); return { ok: true }; }
      await Promise.race([pause(this.pollMs), enough]);
    }
    clearTimeout(timer);
    if (this.#ending) { await gone; return { ok: false, error: "" }; }
    if (over) await Promise.race([closed, pause(500)]); else await this.#end(child, gone);
    this.log("orca did not come up");
    const line = failed ? "" : lastLine(said);
    return { ok: false, error: line ? t("Orca 没有启动：{m}", { m: line }) : t("Orca 没有启动") };
  }

  /** The office closes or takes another source. */
  async stop() {
    this.#ending = true;
    const child = this.#child;
    if (child) await this.#end(child, new Promise((r) => child.once("exit", r)));
  }
  /** Asks it to end; one that does not listen is killed, with all it started. @param {import("node:child_process").ChildProcess} child @param {Promise<any>} gone */
  async #end(child, gone) {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
    child.kill("SIGTERM");
    const late = setTimeout(() => { try { process.kill(-(/** @type {number} */ (child.pid)), "SIGKILL"); } catch { /* gone */ } }, this.killMs);
    await gone; clearTimeout(late);
  }

  /** @param {number} pid @param {string} started @param {() => boolean} over */
  #note(pid, started, over) {
    if (!started || over()) return;
    try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); replaceFile(this.file, JSON.stringify({ pid, started, by: process.pid })); fs.chmodSync(this.file, 0o600); }
    catch (e) { this.log("orca-serve.json failed:", /** @type {any} */ (e)?.code ?? e); }
  }
  #forget() { fs.rmSync(this.file, { force: true }); }

  /** Ends what a backend that died has left behind: that very process, and only while no office has it. */
  sweep() { return this.#sweeping ??= this.#sweep().catch((e) => { this.log("orca sweep failed:", e?.message ?? e); }); }
  async #sweep() {
    let left; try { left = fs.readFileSync(this.file, "utf8"); } catch { return; }
    /** @type {any} */ let n = null; try { n = JSON.parse(left); } catch { /* as if nothing were there */ }
    const whole = Number.isInteger(n?.pid) && n.pid > 1 && Number.isInteger(n.by) && n.by > 1 && typeof n.started === "string" && n.started !== "";
    if (whole && n.by !== process.pid && alive(n.by)) return;
    const same = async () => whole && await startedAt(n.pid) === n.started;
    if (await same()) {
      this.log("ending the orca of an office that died");
      try { process.kill(n.pid, "SIGTERM"); } catch { /* gone */ }
      for (const end = Date.now() + this.killMs; Date.now() < end && alive(n.pid);) await pause(50);
      if (alive(n.pid) && await same()) { try { process.kill(-n.pid, "SIGKILL"); } catch { /* gone */ } }
    }
    this.#forget();
  }
}
