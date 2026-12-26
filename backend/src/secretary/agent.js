// @ts-check
// The secretary's one terminal: started in its own folder, found again after the office restarts, started again once
// when its program exits, and `ask`, which gives it a job and hands back a checked result. The rest of the office
// needs only this interface, so another way of running it can take its place here.
import { createHash } from "node:crypto";
import { secretarysIn } from "../model/rooms.js";
import { launchArgv } from "../services/actions.js";
import { t as tr } from "../i18n.js";
import { defaultSoul, fixPrompt, jobText, missingText } from "./texts.js";

export const GONE_MS = 10_000;      // an agent without a status this long has exited; shorter is a blink (see World)
export const SHELL_MS = 30_000;     // never had one and a shell in front: longer than a slow login shell takes to start it
export const AGAIN_MS = 60_000;     // exits again this soon after the restart: no third try
const SETTLE_MS = 3000;             // a turn that looks over but left no good file: this long, in case it goes on
const RESEND_MS = 2000;
const SEND_MS = 90_000;             // the core holds a text back up to 60 s while the person has a draft in the input
const FIXES = 2;
const ENDING_MS = 250, ENDINGS = 40;   // a killed program may take a moment: looked at this often, this many times
// the core typed nothing. Any other failure may have come after the text went in, so that text is not sent again
const REFUSED = new Set(["blocked", "status_mismatch"]);

// the app a status names → the agent type
const TYPES = { "claude-code": "claude", claude: "claude", codex: "codex", antigravity: "antigravity", agy: "antigravity", "kiro-cli": "kiro", kiro: "kiro", opencode: "opencode" };
export const APPS = [...new Set(Object.values(TYPES))];
const SHELLS = /^-?(sh|bash|zsh|fish|dash|ksh|tcsh)$/;

/** Allowed in advance: this folder, but for the files the office writes. Everything else asks, as it does anywhere. */
const CLAUDE_SETTINGS = {
  permissions: {
    allow: ["Edit(/**)"],
    deny: ["Edit(/.claude/**)", "Edit(/AGENTS.md)", "Edit(/CLAUDE.md)", "Read(~/.claude/projects/**)", "Read(~/.codex/sessions/**)", "Read(~/.gemini/**)"],
  },
  autoMemoryEnabled: false,
};

/** The label's value: offices on different config folders keep different secretaries. */
export const secretaryKey = (home) => createHash("sha256").update(home).digest("hex").slice(0, 12);

const over = (t) => !t || t.life === "finished";
const failure = (code, message, detail) => Object.assign(new Error(message), { code, ...(detail ? { detail } : {}) });
const away = (e) => e?.kind === "down" || e?.kind === "timeout";
const atShell = (t) => SHELLS.test(String(t?.foreground?.name ?? "").split("/").pop() ?? "");

export class SecretaryAgent {
  /**
   * lang() → "en" | "zh"; onStatus({ status: "off" | "starting" | "ready" | "failed", error }).
   * freshSince() → ms: a terminal made before it still knows what was cleared then, and is never reused (0: any may be);
   * onStarted(address): this one was started, and nothing was cleared meanwhile; isOurs(address): onStarted told of it since
   * the last clear, so its age does not matter (the clock may have been set back);
   * onEnded(): none of its terminals runs any more and no new one is started yet. If it throws, none is.
   * ensure, restart and stop never reject: they resolve with the status, and what went wrong goes to onStatus.
   * @param {{ terminals: import("../contracts/terminals.d.ts").Terminals, world: import("../model/world.js").World, store: any, lang?: () => string,
   *   now?: () => number, timers?: any, passive?: boolean, onStatus?: (s: { status: string, error: string | null }) => void, freshSince?: () => number,
   *   isOurs?: (address: string) => boolean, onStarted?: (address: string) => void, onEnded?: () => void }} deps
   */
  constructor({ terminals, world, store, lang = () => "en", now = Date.now, timers = globalThis, passive = false, onStatus = () => {}, freshSince = () => 0, isOurs = () => false, onStarted = () => {}, onEnded = () => {} }) {
    this.terminals = terminals; this.world = world; this.store = store; this.lang = lang; this.now = now; this.timers = timers; this.passive = passive;
    this.onStatus = onStatus; this.freshSince = freshSince; this.isOurs = isOurs; this.onStarted = onStarted; this.onEnded = onEnded;
    this.key = secretaryKey(store.home);
    this.status = "off"; this.error = null;
    this.want = null;             // the agent type that should be running
    this.app = null;              // the one in our terminal
    this.renew = false;           // a session that must not be used again is not known to be ended yet
    this.stopAt = null;           // a stop that did not work is tried again then
    this.startAt = null;          // and a start or restart that found the core away, or the old terminal not to be ended
    this.restartedAt = -Infinity; // after an exit
    this.op = 0;                  // the latest stop or restart; older work still queued is void
    this.jobs = 0;                // queued or running; one at a time, so there is never a second terminal
    /** @type {Promise<any>} */
    this.chain = Promise.resolve();
    /** @type {any} */
    this.task = null;             // the ask in progress
    this.timer = null;
    this.closed = false;
    this.holdUntil = 0;           // set again for each terminal (#take)
    this.#take(null);
    world.setSecretaryKey(this.key);
  }

  /** Runs `app`: reuses its live terminal, or starts one. Another type's, and any second one, is ended. */
  ensure(app) {
    if (this.passive || this.closed) return Promise.resolve(this.status);
    if (this.want !== app) this.#gone();
    this.want = app; this.stopAt = this.startAt = null;
    if (this.status !== "ready" || app !== this.app) this.#set("starting");
    return this.#starting();
  }
  #starting(renew = false) {
    return this.#queue(this.op, async () => {
      const type = this.want;
      let ended = false;
      try {
        if (renew) this.renew = true;   // a start that was still running has just reset it
        const kept = await this.#clear(this.renew ? null : type);
        ended = true;
        if (kept) { this.#files(type); this.#take(kept.address); this.app = type; return; }
        this.restartedAt = -Infinity;
        await this.#start(type);
      } catch (/** @type {any} */ e) {
        // the core away is no failure, and a session that must go does not stay because its end failed: tried again
        const last = this.jobs === 1;   // else what was asked for since then decides
        if (last && (!ended || away(e))) this.startAt = this.now() + GONE_MS;
        if (!away(e)) throw e;
        if (last && this.status !== "ready") this.#set("starting", e.message);
      }
    });
  }

  /** Ends the terminal; the files stay. One that could not be ended is tried again until it is, or ensure wants it back. */
  stop() {
    if (this.passive || this.closed) return Promise.resolve(this.status);
    this.want = null; this.stopAt = this.startAt = null;
    this.#gone();
    this.op++;
    return this.#stopping();
  }
  #stopping() {
    return this.#queue(this.op, async () => {
      if (this.want) return;   // the ensure after it decides what stays
      try { await this.#clear(null); } catch (/** @type {any} */ e) { if (!this.want) this.stopAt = this.now() + GONE_MS; throw e; }
      this.#set("off");
    });
  }

  /** A new session: the old one still has in its context what was cleared. */
  restart(app = this.want) {
    if (this.passive || this.closed) return Promise.resolve(this.status);
    this.want = app; this.renew = true; this.stopAt = this.startAt = null;
    this.#gone();
    this.#set("starting");
    this.op++;
    return this.#starting(true);
  }

  /** The office quits: no more timers or calls. The terminal keeps running, as other agents do. */
  close() { this.closed = true; this.#gone(); this.timers.clearTimeout(this.timer); }

  /** Call with every new world state. */
  observe(state) { this.#refresh(state?.secretary?.person ?? null); }

  /**
   * Sends `text` once the agent is free, and resolves with what check() accepts when its turn is over. A wrong or missing
   * file is sent back at most twice; `file` (relative to the agent's folder) names it there. limitMs is for all of it,
   * without the time the agent waits for an approval. One at a time.
   * Rejects with err.code "timeout" | "gone" | "invalid"; err.detail is the last error, if any.
   */
  async ask(text, { check, file = null, limitMs = 300_000 }) {
    if (this.passive || this.closed || !this.want || this.status === "failed") throw this.#goneError();
    if (this.task) throw new Error("the secretary already has a task");
    return new Promise((resolve, reject) => {
      this.task = { text, check, file, limitMs, resolve, reject, phase: "wait", spent: 0, at: this.now(), blocked: false, sendAt: 0, sent: false, turn: 0, worked: false, overAt: null, fixes: 0, error: null };
      this.#refresh();
    });
  }

  // ---- the terminal ----

  #set(status, error = null) {
    if (status === this.status && error === this.error) return;
    this.status = status; this.error = error;
    this.onStatus({ status, error });
  }

  #queue(op, fn) {
    this.jobs++;
    this.chain = this.chain.then(async () => {
      if (!this.closed && op === this.op) await fn();   // a later stop or restart does all that is still needed
    }).catch((e) => {
      if (this.jobs > 1) return;   // what was asked for since then decides, also for a task given since then
      this.#gone(); this.#set("failed", e?.message ?? String(e));
    }).then(() => {
      this.jobs--;
      this.#refresh();
      return this.status;
    });
    return this.chain;
  }

  #take(address) {
    if (address != null && address === this.address) return;
    this.address = address;
    this.seen = false;       // was in the world
    this.had = false;        // had an agent's status
    this.quietAt = null;     // since when there is no sign of the agent
    this.confirming = false;
    this.holdUntil = 0;      // an exit that could not be handled is looked at again then
  }

  async #list() {
    const list = await this.terminals.list({ all: true });
    this.world.knowSecretarys(list);
    return list;
  }

  /** What is this secretary's in the core: its terminals and all they started → [{ x, root }], root: the terminal of the
   *  secretary it belongs to. Local only: on another machine the same key is that machine's office's. */
  async #mine() {
    const list = await this.#list(), of = secretarysIn(list, this.world.secretarys);
    return list.map((x) => ({ x, of: of(x) })).filter((m) => m.of?.key === this.key).map(({ x, of: s }) => ({ x, root: /** @type {{ address: string }} */ (s).address }));
  }

  /** Ends every terminal of this secretary but one that runs `app` (null: all of them) → that one. anyAge: see freshSince. */
  async #clear(app, { anyAge = false } = {}) {
    // asked of the core, not the world: right after a start or a reconnect the world may not have them yet
    const mine = await this.#mine();
    // a name this office does not know (a newer version's) says nothing: then by what it was started with
    const status = (x) => this.world.agents.status(x);
    const type = (x) => { const name = status(x)?.app ?? ""; return Object.hasOwn(TYPES, name) ? TYPES[name] : null; };
    const since = this.freshSince(), fresh = (x) => anyAge || !since || this.isOurs(x.address) || x.createdAt > since;   // no age known: not fresh
    const runs = (x) => x.life === "live" && fresh(x) && (type(x) ? type(x) === app : JSON.stringify(x.argv) === JSON.stringify(launchArgv(app)));
    const fit = app == null ? [] : mine.filter((m) => m.x.address === m.root && runs(m.x)).map((m) => m.x);
    const kept = fit.find((x) => x.address === this.address) ?? fit.find(status) ?? fit[0] ?? null;
    await this.#end(mine.filter((m) => m.root !== kept?.address));
    if (!kept) { this.#take(null); this.app = null; this.onEnded(); }
    this.renew = false;
    return kept;
  }

  /**
   * Ends terminals of this secretary and everything started from them. The core ends children with their parent unless
   * they were started to outlive it; those are ended here, because without the secretary they would work for nobody.
   * Nothing is removed before all have ended, and the secretary's own terminals last: they tell whose the rest is.
   */
  async #end(doomed) {
    if (!doomed.length) return;
    const roots = new Set(doomed.map((m) => m.root)), asked = new Set();
    // a task it was given; one still waiting to be sent is for the next terminal
    if (roots.has(this.address) && this.task?.sent) this.#gone();
    for (let i = 0; ; i++) {
      const live = doomed.filter((m) => m.x.life !== "finished").sort((a, b) => Number(b.x.address === b.root) - Number(a.x.address === a.root));
      const failed = new Map();
      for (const { x } of live) {
        if (asked.has(x.address)) continue;
        asked.add(x.address);
        await this.terminals.end(x.address).catch((e) => failed.set(x.address, e));   // the core may have been first
      }
      if (!live.length) break;
      doomed = (await this.#mine()).filter((m) => roots.has(m.root));
      const left = doomed.filter((m) => m.x.life === "live");
      const bad = left.find((m) => failed.has(m.x.address));
      if (bad) throw failed.get(bad.x.address);
      if (!left.length) break;
      if (i >= ENDINGS) throw new Error(tr("秘书的终端没有结束"));
      if (left.every((m) => asked.has(m.x.address))) await new Promise((r) => { this.timers.setTimeout(r, ENDING_MS); });
    }
    for (const own of [false, true]) {
      for (const { x, root } of doomed) if ((x.address === root) === own) await this.terminals.remove(x.address).catch(() => {});
    }
  }

  #files(app) {
    this.store.ensure({ soul: defaultSoul(this.lang()) });
    for (const name of ["AGENTS.md", "CLAUDE.md"]) this.store.writeHome(name, jobText(this.lang()));
    if (app === "claude") this.store.writeHome(".claude/settings.json", `${JSON.stringify(CLAUDE_SETTINGS, null, 2)}\n`);
  }

  async #start(app) {
    if (!APPS.includes(app)) throw new Error(tr("不支持的 agent 类型：{app}", { app: String(app) }));   // would run a shell
    this.#files(app);
    this.#set("starting");
    const { op } = this;
    let address;
    try {
      ({ address } = await this.terminals.run({ argv: launchArgv(app), cwd: this.store.home, marks: { secretary: this.key }, keep: true }));
    } catch (/** @type {any} */ e) {
      // no answer in time does not mean it did not start. All others were ended before, so it can only be the new one
      address = (await this.#clear(app, { anyAge: true }).catch(() => null))?.address;
      if (!address) throw e;
    }
    if (!address) throw new Error(tr("秘书的终端没有启动"));
    this.#take(address);
    this.app = app;
    if (op === this.op) this.onStarted(address);
  }

  /** Whether the program is still there → ms until it has to be looked at again. */
  #look() {
    if (!this.address || !this.want || this.renew || this.jobs) return Infinity;
    const x = this.world.terminals.get(this.address), now = this.now();
    if (x) this.seen = true;
    if (now < this.holdUntil) return this.holdUntil - now;
    if (over(x) && this.seen) { this.#exited(this.quietAt ?? now); return Infinity; }
    if (x?.life === "live" && this.world.statusOf(this.address)) { this.had = true; this.quietAt = null; this.#set("ready"); return Infinity; }
    // nothing yet is no exit: it may be at a first-run question, which only the person can answer
    if (x?.life === "live" && !this.had && !atShell(x)) { this.quietAt = null; return Infinity; }
    this.quietAt ??= now;
    if (this.confirming) return Infinity;
    const left = this.quietAt + this.#patience(x) - now;
    if (left > 0) return left;
    this.#confirm(this.address);
    return Infinity;
  }

  #patience(x) { return x?.life === "live" && !this.had ? SHELL_MS : GONE_MS; }

  /** The world can lag behind the core, which is asked before a terminal is given up. */
  async #confirm(address) {
    this.confirming = true;
    let x, asked = true;
    try { x = (await this.#list()).find((y) => y.address === address); } catch { asked = false; }
    if (this.closed || this.address !== address) return;
    this.confirming = false;
    const alive = x?.life === "live" && (this.world.agents.status(x) || (!this.had && !atShell(x)));
    if (asked && !alive && !this.jobs) { this.#exited(this.quietAt ?? this.now()); return; }
    this.quietAt = this.now();
    this.#refresh();
  }

  #exited(at) {
    const address = this.address, again = at - this.restartedAt < AGAIN_MS;
    this.#gone();
    if (!again) this.#set("starting");
    this.#queue(this.op, async () => {
      if (this.address !== address) return;
      const type = this.want;
      const why = again ? await this.#lastLine(address) : "";
      try { await this.#clear(null); } catch (/** @type {any} */ e) {
        if (!away(e)) this.#set("failed", e?.message ?? String(e));   // the core away is no failure yet
        this.quietAt ??= at;
        this.holdUntil = this.now() + GONE_MS;
        return;
      }
      if (again) throw new Error(why ? tr("秘书的程序又退出了：{why}", { why }) : tr("秘书的程序又退出了"));
      this.restartedAt = this.now();
      await this.#start(type);
    });
  }

  async #lastLine(address) {
    const text = await this.terminals.read(address, 20).catch(() => "");
    return text.split("\n").map((s) => s.trim()).filter(Boolean).at(-1)?.slice(0, 200) ?? "";
  }

  // ---- ask ----

  #goneError() { return failure("gone", tr("秘书不在")); }
  #gone() { this.#settle((k) => k.reject(this.#goneError())); }
  #settle(end) { const k = this.task; this.task = null; if (k) end(k); }

  /** Looks at the terminal and the task, and comes back when either is due. */
  #refresh(person = this.world.get().secretary?.person ?? null) {
    if (this.passive || this.closed) return;
    this.timers.clearTimeout(this.timer);
    this.timer = null;
    const look = Math.min(this.#look(), this.#due("stopAt", () => this.#stopping()), this.#due("startAt", () => this.#starting()));
    const wait = Math.min(look, this.#step(person?.address === this.address && !this.jobs && !this.renew ? person : null));
    if (this.closed || wait === Infinity) return;
    this.timer = this.timers.setTimeout(() => { this.timer = null; this.#refresh(); }, Math.max(0, wait));
    this.timer?.unref?.();
  }

  /** What did not work is done again at this[at] → ms until then. */
  #due(at, again) {
    if (this[at] == null || this.jobs) return Infinity;
    const left = this[at] - this.now();
    if (left > 0) return left;
    this[at] = null;
    again();
    return Infinity;
  }

  /** person: null while there is no agent to talk to → ms until the task has to be looked at again. */
  #step(person) {
    const k = this.task;
    if (!k) return Infinity;
    const now = this.now(), free = !!person && person.state !== "working" && person.state !== "blocked";
    if (!k.blocked) k.spent += now - k.at;
    k.at = now;
    k.blocked = person?.state === "blocked";
    let wait = Infinity;
    if (k.phase !== "wait" && person?.state === "working") k.worked = true;
    if (k.phase === "turn") {
      // the counter tells a turn that was never seen working (Codex goes from done to done)
      if (!free || !(k.worked || person.turn > k.turn)) k.overAt = null;
      else {
        let r;
        try { r = k.check(); } catch (/** @type {any} */ e) { r = { error: e?.message ?? String(e) }; }
        if (r && "value" in r) { this.#settle(() => k.resolve(r.value)); return Infinity; }
        k.overAt ??= now;
        wait = k.overAt + SETTLE_MS - now;
        if (wait <= 0) {
          k.error = r?.error ?? missingText(this.lang());
          if (k.fixes >= FIXES) { this.#settle(() => k.reject(failure("invalid", tr("秘书写的文件不能用：{why}", { why: k.error }), k.error))); return Infinity; }
          k.fixes++;
          Object.assign(k, { phase: "wait", text: fixPrompt(this.lang(), k.file, k.error), sendAt: 0 });
          wait = Infinity;
        }
      }
    }
    const left = k.limitMs - k.spent;
    if (left <= 0) { this.#settle(() => k.reject(failure("timeout", tr("秘书没有及时完成"), k.error))); return Infinity; }
    // the status itself, not the one the world keeps a while: after an exit the text would go to the shell and run there
    if (k.phase === "wait" && free && this.world.statusOf(this.address)) {
      if (now >= k.sendAt) this.#send(k, person.turn);
      else wait = k.sendAt - now;
    }
    return Math.min(wait, k.blocked ? Infinity : left);
  }

  async #send(k, turn) {
    const address = this.address;
    Object.assign(k, { phase: "sending", sent: true, worked: false, overAt: null, turn });
    try {
      const r = await this.terminals.send(address, k.text, { timeoutMs: SEND_MS });
      if (Number.isFinite(r?.turn)) k.turn = r.turn;   // the turn when the text went in
      k.phase = "turn";
    } catch (/** @type {any} */ e) {
      if (e?.kind === "finished" || e?.kind === "not_found") {   // the world does not know yet
        if (this.task === k) this.#gone();
        if (this.address === address && !this.confirming) this.#confirm(address);
        return;
      }
      if (e?.unsent || REFUSED.has(e?.kind)) Object.assign(k, { phase: "wait", sent: k.fixes > 0, sendAt: this.now() + RESEND_MS });
      else k.phase = "turn";   // it may have arrived
      k.error = e?.message ?? String(e);
    }
    if (this.task === k) this.#refresh();
  }
}
