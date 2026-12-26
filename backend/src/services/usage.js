// @ts-check
// How much is left of the person's agent subscriptions, for the office to show. Each agent's own program is asked on this
// machine (usage-ask.sh): the limits belong to the account, so what remote machines use is in them. No credentials are read.
import { readFileSync } from "node:fs";
import { READERS, rank } from "./usage-readers.js";

const SCRIPT = readFileSync(new URL("./usage-ask.sh", import.meta.url), "utf8");
const FIRST_MS = 5000, TICK_MS = 60_000, MISSING_MS = 60 * 60_000, DEADLINE_S = 25;
const NOT_INSTALLED = 127;

/** @typedef {{ setTimeout: (fn: () => void, ms: number) => any, clearTimeout: (id: any) => void }} Timers */

export class UsageService {
  /** @type {Map<string, { windows: import("./usage-readers.js").Window[], at: number }>} */ #readings = new Map();
  /** app → when to ask again. @type {Map<string, number>} */ #due = new Map();
  /** @type {any} */ #timer = null;
  #stopped = false;
  #sent = "[]";
  /**
   * exec: Terminals.exec; onChange: the new list (usage-readers.js Entry[]); passive: never ask.
   * @param {{ exec: (machine: null, argv: string[], opts: { timeoutS: number, waitMs: number, line: string }) => Promise<{ code: number | null, stdout: string }>,
   *   onChange: (list: import("./usage-readers.js").Entry[]) => void, now?: () => number, timers?: Timers, passive?: boolean, log?: (...a: any[]) => void }} opts
   */
  constructor({ exec, onChange, now = Date.now, timers = globalThis, passive = false, log = () => {} }) {
    this.exec = exec; this.onChange = onChange; this.now = now; this.timers = timers; this.passive = passive; this.log = log;
  }
  start() { if (!this.passive && !this.#stopped && this.#timer == null) this.#wait(FIRST_MS); }
  stop() { this.#stopped = true; if (this.#timer != null) this.timers.clearTimeout(this.#timer); this.#timer = null; }

  /** @param {number} ms */
  #wait(ms) { this.#timer = this.timers.setTimeout(() => { this.#round(); }, ms); this.#timer?.unref?.(); }
  async #round() {
    for (const r of READERS) {
      if (this.now() < (this.#due.get(r.app) ?? 0)) continue;
      const asked = this.now();
      const code = await this.#ask(r);
      if (this.#stopped) return;
      this.#due.set(r.app, asked + (code === NOT_INSTALLED ? MISSING_MS : r.everyMs));
      this.#publish();
    }
    this.#publish();              // a reset may have passed, or a value grown old
    this.#wait(TICK_MS);
  }
  /** @param {(typeof READERS)[number]} r */
  async #ask(r) {
    /** @type {number | null} */ let code = null;
    /** @type {ReturnType<typeof r.parse>} */ let windows = null;
    try {
      const a = await this.exec(null, ["sh", "-c", SCRIPT, "shinazabu-usage", r.app, String(DEADLINE_S)], { timeoutS: DEADLINE_S + 15, waitMs: (DEADLINE_S + 20) * 1000, line: "usage" });
      code = a.code;
      if (code === 0) windows = r.parse(a.stdout);
    } catch { /* logged below; an error's text could hold what the program printed */ }
    if (windows) this.#readings.set(r.app, { windows, at: this.now() });
    else if (code === NOT_INSTALLED) this.#readings.delete(r.app);
    else this.log(`usage: no answer from ${r.app} (${code ?? "failed"})`);
    return code;
  }
  #publish() {
    const list = rank(this.#readings, this.now());
    // when it was read is no news of its own: only what is shown counts
    const key = JSON.stringify(list.map(({ at, ...e }) => e));
    if (key === this.#sent) return;
    this.#sent = key; this.onChange(list);
  }
}
