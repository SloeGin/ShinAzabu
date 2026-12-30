// @ts-check
// Asks Orca what its bots do and holds the last answers. Orca's status comes first, and again after anything went wrong: while
// Orca does not run nothing else is asked, since another command could start it.
import { Board } from "../../model/board.js";
import { t } from "../../i18n.js";
import { sceneOf } from "./bots.js";
import { OrcaError } from "./shapes.js";

/** @import { OrcaCli } from "./cli.js" */
/** @import { Agent, Bot, Chat, Group, Project } from "./shapes.js" */

/** @type {import("../../contracts/source.d.ts").SourceInfo} */
export const ORCA = Object.freeze({ id: "orca", can: Object.freeze({ hire: false, terminal: false, rooms: false, ports: false, machines: false, files: false, rename: false, stop: false, secretary: false, reveal: true, groups: true, projects: true }) });
const PACE = { agents: 2000, lists: 5000, inner: 10000, find: 10000 };
const TOGETHER = 4;   // chats are asked bot by bot

export class BotWorld extends Board {
  /** @type {Bot[]} */ #bots = [];
  /** @type {Map<string, Chat[]>} */ #chats = new Map();
  /** @type {Agent[]} */ #agents = [];
  /** @type {Project[]} */ #projects = [];
  /** @type {Set<string>} */ #hidden = new Set();
  /** @type {{ projects: Map<string, string>, groups: Group[] | null }} */ #inner = { projects: new Map(), groups: null };
  /** bot → what it does and since when. @type {Map<string, { key: string, since: number }>} */ #began = new Map();
  /** @type {any} */ #timer = null;
  /** #sure: Orca answered; #check: something went wrong since, so its status is asked before anything else. */
  #sure = false; #check = false; #whole = false; #stopped = false; #last = "";
  #due = { lists: 0, inner: 0 };
  /** @type {Set<string>} */ #said = new Set();
  #landed = () => {};

  /**
   * @param {{ find: () => string | null, connect: (bin: string) => OrcaCli, seen: import("./seen.js").Seen, log?: (...a: any[]) => void, pace?: typeof PACE }} deps
   */
  constructor({ find, connect, seen, log = () => {}, pace = PACE }) {
    super({ source: ORCA });
    this.find = find; this.connect = connect; this.seen = seen; this.log = log; this.pace = pace;
    /** @type {OrcaCli | null} */ this.cli = null;
    /** The first whole scene, or why there is none. @type {Promise<void>} */
    this.ready = new Promise((r) => { this.#landed = r; });
    /** What the bots ask through the hub. @type {import("../../services/hub-asks.js").HubAsks | null} */
    this.hub = null;
    this.starting = false;   // the person has just started it (see serve.js)
  }

  start() { this.#round(); }
  stop() { this.#stopped = true; clearTimeout(this.#timer); }
  /** Ask now, not at the next turn. */
  soon() { if (this.#stopped) return; this.#due = { lists: 0, inner: 0 }; if (this.#timer) { clearTimeout(this.#timer); this.#round(); } }

  async #round() {
    this.#timer = null;
    try { await this.#ask(); } catch (e) { this.#failed("orca", e); }
    if (this.#stopped) return;
    this.#publish();
    this.#timer = setTimeout(() => this.#round(), this.cli ? this.pace.agents : this.pace.find);
    this.#timer.unref?.();
  }

  async #ask() {
    if (!this.cli) {
      const bin = this.find();
      if (!bin) { this.setStatus({ state: "missing", text: t("没有找到 Orca") }); this.#landed(); return; }
      this.cli = this.connect(bin);
    }
    if (!this.#sure || this.#check) {
      let up = false;
      try { up = await this.cli.status() === "ready"; } catch (e) { this.#failed("status", e); }
      if (!up) {
        this.#sure = false;
        this.setStatus(this.starting ? { state: "starting", text: t("Orca 正在启动") } : this.#whole ? { state: "away", text: t("Orca 没有回应，显示的是之前的内容") } : { state: "stopped", text: t("Orca 没有运行") });
        this.#landed();
        return;
      }
      this.#sure = true; this.#check = false; this.starting = false;
    }
    const cli = this.cli, now = Date.now(), jobs = [this.#get("agents", () => cli.agents(), (l) => { this.#agents = l; })];
    if (now >= this.#due.lists) { this.#due.lists = now + this.pace.lists; jobs.push(this.#get("projects", () => cli.projects(), (l) => { this.#projects = l; }), this.#get("hidden", () => cli.hidden(), (s) => { this.#hidden = s; }), this.#lists(cli)); }
    if (now >= this.#due.inner) { this.#due.inner = now + this.pace.inner; jobs.push(this.#get("inner", () => cli.inner(), (x) => { this.#inner = { projects: x.projects, groups: x.groups ?? this.#inner.groups }; })); }
    await Promise.all(jobs);
    if (!this.#sure) return;   // something failed: its status is asked at the next turn
    if (!this.#whole) { this.#whole = true; if (this.seen.isNew) { this.seen.isNew = false; for (const p of this.scene().people) this.seen.mark(p.address, p.turn); } }
    this.setStatus(null);
    this.#publish();
    this.#landed();
  }
  async #lists(/** @type {OrcaCli} */ cli) {
    let ok = false;
    await this.#get("bots", () => cli.bots(), (l) => { this.#bots = l; ok = true; });
    if (!ok) return;
    const ids = this.#bots.map((b) => b.id), here = new Set(ids);
    for (const id of this.#chats.keys()) if (!here.has(id)) { this.#chats.delete(id); this.#began.delete(id); this.hub?.gone(id); }
    await Promise.all(Array.from({ length: TOGETHER }, async () => { for (let id; (id = ids.shift());) { const bot = id; await this.#get("chats", () => cli.chats(bot), (l) => { this.#chats.set(bot, l); }); } }));
  }
  /** One question; a failure keeps the last answer. @template T @param {string} what @param {() => Promise<T>} ask @param {(x: T) => void} take */
  async #get(what, ask, take) {
    try { take(await ask()); this.#said.delete(what); } catch (e) { this.#failed(what, e); }
  }
  /** @param {string} what @param {any} e */
  #failed(what, e) {
    this.#check = true;
    if (!(e instanceof OrcaError) || e.kind === "stopped" || e.kind === "timeout") this.#sure = false;
    if (e?.kind === "stopped" || this.#said.has(what)) return;
    this.#said.add(what);
    this.log(`orca ${what} failed:`, e instanceof OrcaError ? e.kind : e?.message ?? e);   // never Orca's words: they can hold a bot's
  }

  #publish() { const s = JSON.stringify(this.scene()); if (s !== this.#last) { this.#last = s; this.changed(); } }

  /** @param {Map<string, number>} [asking] */
  #scene(asking) { return sceneOf({ bots: this.#bots, chats: this.#chats, agents: this.#agents, projects: this.#projects, hidden: this.#hidden, projectOf: this.#inner.projects, groups: this.#inner.groups, seen: this.seen.all(), asking }); }
  /** What a bot does as Orca itself tells it, in one of its chats or in all. @param {string} address @param {string | null} [chat] */
  state(address, chat) { const p = this.#scene().people.find((x) => x.address === address); return chat ? p?.chats.find((c) => c.id === chat)?.state : p?.state; }
  /** @param {any} room @returns {string[]} */
  reposOf(room) { return this.#projects.find((p) => `orca:${p.id}` === room)?.repos ?? []; }
  /** Whether Orca can be asked something now. While it does not run only its status is: another command could start it. */
  async reachable() {
    if (!this.cli || this.#stopped) return false;
    if (this.#sure && !this.#check) return true;
    try { return await this.cli.status() === "ready"; } catch { return false; }
  }
  /** Whose chat this is; one that began a moment ago is looked for. @param {string | null | undefined} chat @returns {Promise<string | null>} */
  async whose(chat) {
    if (!chat) return null;
    const of = () => this.#bots.find((b) => this.#chats.get(b.id)?.some((c) => c.id === chat && !c.closed))?.id ?? null, known = of();
    if (known || !this.cli || !this.#sure) return known;
    await this.#lists(this.cli);
    this.#publish();
    return of();
  }
  /** Something about it changed that Orca does not tell. */
  retell() { this.#publish(); }
  /** @returns {Map<string, number>} */
  #asking() {
    const hub = this.hub, found = new Map();
    if (hub) for (const { id } of this.#bots) for (const o of [...hub.of(id), hub.away(id), hub.inTerminal.get(id)]) if (o?.ask.origin.chat && !found.has(o.ask.origin.chat)) found.set(o.ask.origin.chat, o.since);
    return found;
  }

  /** @returns {import("../../contracts/source.d.ts").Scene & { people: ReturnType<typeof sceneOf>["people"] }} */
  scene() {
    const asking = this.#asking(), s = this.#scene(asking);
    for (const p of s.people) {
      const key = `${p.state}|${p.focus}`, b = this.#began.get(p.address);
      if (p.state === "done" || (p.focus && asking.has(p.focus)) || b?.key !== key) this.#began.set(p.address, { key, since: p.since }); else p.since = b.since;
      /** @type {any} */ (p).posts = this.postsVer[p.address] ?? 0;
    }
    return { ...s, shells: [], secretary: null, machines: [], forwards: {}, docVersions: {} };
  }
  /** The person has looked at this bot. @param {string} address */
  look(address) { const p = this.scene().people.find((x) => x.address === address); if (p && this.seen.mark(address, p.turn)) this.#publish(); }
}
