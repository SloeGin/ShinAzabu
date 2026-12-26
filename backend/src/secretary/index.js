// The secretary as the office sees it: joins the backup, the agent and the standup, and holds the ops, which spaces
// may be read, clearing, and what is published in the world. Settings are in config.json under `secretary`:
// { enabled, app, enabledAt, spaces: { "<roomId>": { allowedAt, clocks? } }, enabledClocks?, freshSince, terminal, again }.
//
// clocks, enabledClocks: { "<machine>": ms }, see #clocks.
//
// Taking something from the secretary (a sealed space, a cleared soul, memory or backup) has to hold though the agent
// still knows it: freshSince is saved, and no session from before it is used again (`terminal` is the one started since);
// and because the old agent can write until it has ended, `again` says what is to be cleared a second time then:
// { soul: true, memory: true, records: those before this rec, work: [ids of the standups that must go] }. It is saved
// before anything is deleted, so an office that dies in between finishes it at the next start.
//
// The ops do all of their own work before they first wait, so two at the same time run one after the other, and a seal
// never waits for a slow core; the agent has a queue of its own for its terminal.
import fs from "node:fs";
import path from "node:path";
import { t as tr, lang } from "../i18n.js";
import { Recorder } from "./recorder.js";
import { APPS, SecretaryAgent, secretaryKey } from "./agent.js";
import { Standup } from "./standup.js";
import { Store } from "./store.js";
import { defaultSoul } from "./texts.js";

const PRUNE_MS = 6 * 3600_000;
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const machineOf = (id) => { const i = id.indexOf("/"); return i < 0 ? "" : id.slice(0, i); };

export class Secretary {
  /**
   * conversations: Conversations; getConfig() → the live config; saveConfig(next): writes it, and
   * takes over next.secretary once that worked; openPath(path): with the system's app; notify: as notifier().notify.
   * passive: nothing is written, started or asked; the world still shows what the config says.
   */
  constructor({ configDir, terminals, world, conversations, getConfig, saveConfig, openPath, notify, passive = false, log = () => {}, now = Date.now, timers = globalThis }) {
    Object.assign(this, { world, getConfig, saveConfig, openPath, notify, passive, log, now, timers });
    this.store = new Store({ dir: path.join(configDir, "secretary"), now, log });
    this.home = this.store.home;
    this.faults = new Map();   // what went wrong in here, by part, until that part works again
    this.standup = null;       // made when the secretary is first on: it reads, and may repair, its state file
    this.agent = null;
    this.recorder = null;
    this.started = false;
    this.timer = null;
    this.closed = false;
    this.watching = new Set();       // the clients whose Standup view the person is looking at now
    this.gone = new WeakMap();       // client → whether its connection has closed
    if (passive) world.setSecretaryKey(secretaryKey(this.home));
    else {
      const config = () => ({ secretary: this.#cfg() }), getWorld = () => world.get();
      const kept = (fn) => { try { return fn(); } catch (e) { this.#fault("backup", e); throw e; } };
      this.agent = new SecretaryAgent({
        terminals, world, store: this.store, lang, now, timers, onStatus: () => this.#publish(),
        // while something is still to be cleared a second time, no terminal there is may stay
        freshSince: () => (this.#pending() ? Infinity : this.#cfg().freshSince), isOurs: (a) => !this.#pending() && a === this.#raw().terminal,
        onStarted: (a) => this.#try("config", () => { if (this.#cfg().freshSince) this.#save({ terminal: a }); }),
        onEnded: () => { if (this.#pending()) { this.#finish(); this.#save({ again: undefined }); } },
      });
      this.recorder = new Recorder({
        store: { records: () => kept(() => this.store.records()), append: (r) => this.#append(r, kept), readPlaces: () => this.store.readPlaces(), writePlaces: (p) => this.#try("places", () => this.store.writePlaces(p), true) },
        terminals: () => world.terminals, ready: () => this.started,
        getConfig: config, getWorld, history: (address, n) => conversations.history(address, n), log, now,
      });
      // left by an office that died: before anything is read or started. Again when the old agent has ended
      if (this.#pending()) this.#try("cleanup", () => this.#finish());
    }
    this.ops = {
      secretary_set: this.#op((a) => this.#set(a)),
      secretary_space: this.#op((a) => this.#space(a)),
      secretary_clear: this.#op((a) => this.#clear(a)),
      secretary_open: this.#op((a) => this.#open(a)),
      secretary_standup: this.#op((a) => this.#standupOp(a)),
      secretary_watch: this.#op((a, client) => this.#watch(a, client)),
    };
    this.#publish();
  }

  /** Call once the core's first state is there. */
  async start() {
    if (this.passive || this.closed) return;
    this.started = true;
    const { enabled, app, enabledAt } = this.#cfg();
    if (enabled) this.#try("standup", () => this.#standup());
    this.#tidy();
    this.observe(this.world.get());
    this.timer = this.timers.setInterval(() => this.#tidy(), PRUNE_MS);
    this.timer?.unref?.();
    if (enabled) await this.agent.ensure(app);
    else if (enabledAt || this.#pending()) await this.agent.stop();   // the office quit before the terminal could be ended
  }

  /** The office quits. The agent's terminal keeps running, as others do. */
  stop() {
    this.closed = true;
    this.timers.clearInterval(this.timer);
    this.agent?.close();
    this.standup?.close();
  }

  /** From Posts: a finished turn, an ask or a prompt. */
  onRecord(event) {
    if (this.passive || this.closed) return;
    try { this.recorder.event(event); } catch (e) { this.#fault("backup", e); }
  }

  /** Call with every new world state, also while the secretary is off: the recorder follows who moves where. */
  observe(state) {
    if (this.closed) return;
    if (this.passive) { this.#publish(state); return; }
    this.recorder.observe(state).catch((e) => this.#fault("backup", e));
    this.#try("agent", () => this.agent.observe(state));
  }

  #append(r, kept) {
    const out = kept(() => {
      // the clock may have been set back since the space was allowed: a record must not look older than that
      this.store.reach(Number(this.#cfg().spaces[r.room]?.allowedAt) || 0);
      return this.store.append(r);
    });
    this.#works("backup");
    return out;
  }

  // ---- config and what is published ----

  #raw() { const s = this.getConfig()?.secretary; return isObj(s) ? s : {}; }
  /** The settings with only what makes sense: the file can have been edited by hand. */
  #cfg() {
    const s = this.#raw(), app = APPS.includes(s.app) ? s.app : null;
    return { enabled: s.enabled === true && app != null, app, enabledAt: Number(s.enabledAt) || 0, spaces: isObj(s.spaces) ? s.spaces : {}, enabledClocks: isObj(s.enabledClocks) ? s.enabledClocks : {}, freshSince: Number(s.freshSince) || 0, again: isObj(s.again) ? s.again : {} };
  }

  /** hold: it counts for as long as the office runs even if it could not be saved (what is taken away stays away). */
  #save(patch, { hold = false } = {}) {
    const secretary = Object.fromEntries(Object.entries({ ...this.#raw(), ...patch }).filter(([, v]) => v !== undefined));
    try { this.saveConfig({ ...this.getConfig(), secretary }); } catch (e) {
      if (hold) this.getConfig().secretary = secretary;
      throw e;
    }
  }

  #publish(state = null) {
    const { enabled, app, spaces } = this.#cfg();
    const info = {
      enabled, app, spaces: Object.fromEntries(Object.entries(spaces).map(([id, s]) => [id, Number(s?.allowedAt) || 0])),
      status: this.agent?.status ?? (enabled && state?.secretary?.person ? "ready" : "off"),
      error: this.agent?.error ?? [...this.faults.values()][0] ?? null,
      standup: enabled ? this.standup?.view ?? null : null,
    };
    const sig = JSON.stringify(info);
    if (sig === this.published) return;   // or every world state would make the next one
    this.published = sig;
    this.world.setSecretary(info);
  }

  /** Logged and shown, never thrown at the office. */
  #fault(part, e) {
    const why = e?.message ?? String(e);
    if (this.faults.get(part) === why) return;
    this.log(`secretary: ${part} failed:`, why);
    this.faults.set(part, why);
    this.#publish();
  }
  #works(part) { if (this.faults.delete(part)) this.#publish(); }
  #try(part, fn, rethrow = false) { try { fn(); this.#works(part); } catch (e) { this.#fault(part, e); if (rethrow) throw e; } }

  /** Every step is done, whatever becomes of the others → the first error or null. */
  #each(...steps) {
    let first = null;
    for (const step of steps) try { step(); } catch (e) { first ??= e; }
    return first;
  }

  // ---- ops ----

  #op(fn) {
    return async (args, client) => {
      if (this.passive) throw new Error(tr("只读模式（--shot / --perf），不执行操作"));
      try {
        await fn(isObj(args) ? args : {}, client);
        this.#works("op");
        return null;
      } catch (e) {
        if (e?.syscall) this.#fault("op", e);   // the machine's fault, not a wrong click
        throw e;
      } finally { this.#publish(); }
    };
  }
  #needOn() { if (!this.#cfg().enabled) throw new Error(tr("秘书没有打开")); }
  #needFolder() { if (!fs.existsSync(this.store.dir)) throw new Error(tr("还没有秘书的文件夹")); }

  #standup() {
    return this.standup ??= new Standup({
      store: this.store, agent: this.agent, getConfig: () => ({ secretary: this.#cfg() }), getWorld: () => this.world.get(), lang, now: this.now,
      onChange: () => this.#publish(), notify: (n) => { if (!this.watching.size) this.notify(n); },   // no news to who is looking at it
    });
  }
  /** Gives up a standup in progress; a finished report stays. */
  #giveUp() { if (this.standup?.activeId) this.standup.reset(); }

  async #set({ enabled, app }) {
    const was = this.#cfg(), type = app === undefined ? was.app : app, on = enabled === undefined ? was.enabled : enabled;
    if (typeof on !== "boolean") throw new Error("enabled must be true or false");
    if (app !== undefined && !APPS.includes(app)) throw new Error(tr("不支持的 agent 类型：{app}", { app: String(app) }));
    if (on && !type) throw new Error(tr("先选择 agent 类型"));
    if (on) {
      this.#save({ enabled: true, app: type, ...(was.enabled ? {} : { enabledAt: this.#mark(), enabledClocks: this.#clocks() }) });
      this.#try("standup", () => this.#standup());
      this.#publish();
      await this.agent.ensure(type);
      return;
    }
    const e = this.#each(() => this.#save({ enabled: false, app: type }, { hold: was.enabled }), () => this.#giveUp());
    this.#publish();
    if (was.enabled) await this.agent.stop();
    if (e) throw e;
  }

  async #space({ roomId, allowed }) {
    this.#needOn();
    const { spaces, again } = this.#cfg(), has = typeof roomId === "string" && Object.hasOwn(spaces, roomId);
    if (typeof allowed !== "boolean") throw new Error("allowed must be true or false");
    // one that was closed since can still be sealed
    if (!(has && !allowed) && !this.world.get().rooms.some((r) => r.id === roomId)) throw new Error(tr("未知房间 {id}", { id: String(roomId) }));
    if (has === allowed) return;
    if (allowed) {
      this.#save({ spaces: { ...spaces, [roomId]: this.#entry(roomId, this.#mark()) } });
      return;
    }
    const left = Object.fromEntries(Object.entries(spaces).filter(([id]) => id !== roomId)), work = this.#leftovers();
    await this.#renew(
      () => this.#save({ spaces: left, ...this.#fresh(), again: { ...again, work } }, { hold: true }),
      () => this.#forget(roomId),
      () => this.#giveUp(),
      () => this.store.clearWork(),
    );
  }

  /** Takes the space's items out of what the next standup starts from. */
  #forget(roomId) {
    const s = this.store.readState(), others = (list) => (Array.isArray(list) ? list.filter((x) => x.room !== roomId) : []);
    const next = { ...s, last: s.last && { ...s.last, carriedIn: others(s.last.carriedIn) }, open: others(s.open), dropped: others(s.dropped) };
    if (JSON.stringify(next) !== JSON.stringify(s)) this.store.writeState(next);
  }

  async #clear({ what }) {
    if (!["soul", "memory", "records"].includes(what)) throw new Error("what must be soul, memory or records");
    this.#needFolder();
    const { again, spaces } = this.#cfg();
    if (what !== "records") {
      await this.#renew(
        () => this.#save({ ...this.#fresh(), again: { ...again, [what]: true } }, { hold: true }),
        () => (what === "soul" ? this.store.resetSoul(defaultSoul(lang())) : this.store.clearMemory()),
      );
      return;
    }
    // enabledAt: or the backfill reads the deleted turns from the transcripts again. allowedAt: what cannot be deleted is
    // not used either
    const mark = this.#mark(), work = this.#leftovers();
    await this.#renew(
      () => this.#save({
        ...this.#fresh(), enabledAt: mark, enabledClocks: this.#clocks(), again: { ...again, records: mark, work },
        spaces: Object.fromEntries(Object.keys(spaces).map((id) => [id, this.#entry(id, mark)])),
      }, { hold: true }),
      () => this.store.clearRecords({ before: mark }),
      () => this.standup?.reset(),
    );
  }

  /** The time of a change of access: later than every record there is and every turn that has ended, also when the clock
   *  was set back since; no two are the same, or what was sealed between them would pass. (While it is ahead of the
   *  clock, the recorder and Store.next see to what comes after it.) */
  #mark() {
    let next = 0;
    try { next = this.store.next(); } catch (e) { this.#fault("backup", e); }
    const here = this.world.get().people.filter((p) => !machineOf(p.address));   // others go by their machine's clock
    const mark = Math.max(this.now(), next, ...here.map((p) => (Number(p.since) || 0) + 1));
    try { this.store.reach(mark); } catch { /* told above */ }
    return mark;
  }

  /**
   * For each other machine with agents (in this space): the time of their latest change of status, by that machine's own
   * clock, which can be ahead of this one. Their turns up to then were over before this change of access. → undefined
   * when there are none.
   */
  #clocks(roomId = null) {
    const out = {};
    for (const p of this.world.get().people) {
      const machine = machineOf(p.address);
      if (machine && (roomId == null || p.room === roomId) && p.since) out[machine] = Math.max(out[machine] ?? 0, Number(p.since) || 0);
    }
    return Object.keys(out).length ? out : undefined;
  }
  #entry(roomId, allowedAt) { const clocks = this.#clocks(roomId); return { allowedAt, ...(clocks ? { clocks } : {}) }; }

  /** No terminal there is now may be used again; while `again` is set none at all is, whatever its age says. */
  #fresh() { return { freshSince: this.now(), terminal: undefined }; }

  /** The standups the old agent may still be writing for. */
  #leftovers() {
    const ids = [...(this.#cfg().again.work ?? [])], id = this.standup?.activeId;
    if (id) ids.push(id);
    try { ids.push(...this.store.unfinished()); } catch (e) { this.#fault("cleanup", e); }
    return [...new Set(ids)];
  }

  /** Takes something away, and ends the agent that still knows it. */
  async #renew(...steps) {
    const e = this.#each(...steps), { enabled, app } = this.#cfg();
    this.#publish();
    // off: a terminal whose end failed may still be there
    await (enabled ? this.agent.restart(app) : this.agent.stop());
    if (e) throw e;
  }

  #pending() { return Object.keys(this.#cfg().again).length > 0; }

  /** Clears what `again` says; it stays there until the old agent has ended, because that one can write until then. If it
   *  fails no new one starts. */
  #finish() {
    const { again } = this.#cfg(), gone = Array.isArray(again.work) ? again.work : [], id = this.standup?.activeId ?? null;
    const keep = gone.includes(id) ? null : id;   // one begun since then
    if (again.soul) this.store.resetSoul(defaultSoul(lang()));
    if (again.memory) this.store.clearMemory();
    if (again.records) this.store.clearRecords({ before: Number(again.records) || 0, keep });
    if (again.work) this.store.clearWork({ keep, gone });
  }

  async #open({ what }) {
    if (what !== "folder" && what !== "soul") throw new Error("what must be folder or soul");
    this.#needFolder();
    if (what === "soul") this.store.ensure({ soul: defaultSoul(lang()) });   // the agent or the person may have removed it
    await this.openPath(what === "soul" ? path.join(this.home, "soul.md") : this.store.dir);
  }

  #standupOp({ do: what, ids, itemId }) {
    this.#needOn();
    const s = this.#standup();
    switch (what) {
      case "prepare": return s.prepare();
      case "report": return s.report(ids);
      case "drop": return s.drop(itemId);
      case "retry": return s.retry();
      case "seen": return s.seen();
      default: throw new Error("do must be prepare, report, drop, retry or seen");
    }
  }

  /** The person began or stopped looking at the Standup view in this client's window. A connection that closes counts as
   *  stopped, also for a message of its that is handled after that: or notifications would stay off. */
  #watch({ on }, client) {
    if (typeof on !== "boolean") throw new Error("on must be true or false");
    if (!this.gone.has(client)) {
      this.gone.set(client, false);
      client.onClose(() => { this.gone.set(client, true); this.watching.delete(client); });
    }
    if (on && !this.gone.get(client)) this.watching.add(client); else this.watching.delete(client);
  }

  // ---- keeping house ----

  #tidy() {
    if (this.closed) return;
    this.#try("cleanup", () => {
      const state = this.store.readState();
      this.store.prune({ cutoff: state.last?.cutoff ?? null, keep: this.standup?.activeId ?? null });
      this.#dropClosed(state);
    });
  }

  /** A closed space stays allowed while there is something of it to list: records or unfinished items. */
  #dropClosed(state) {
    const { spaces } = this.#cfg(), rooms = new Set(this.world.get().rooms.map((r) => r.id));
    // a machine whose spaces are not known (offline since the office started) says nothing about them
    const closed = Object.keys(spaces).filter((id) => !rooms.has(id) && this.world.roomsListed(machineOf(id)));
    if (!closed.length) return;
    const used = new Set([...this.store.records(), ...state.open].map((x) => x.room)), gone = closed.filter((id) => !used.has(id));
    if (!gone.length) return;
    this.#save({ spaces: Object.fromEntries(Object.entries(spaces).filter(([id]) => !gone.includes(id))) });
    this.#publish();
  }
}
