import { EventEmitter } from "node:events";
import { roomsFrom, runningAgents } from "./rooms.js";

const COALESCE_MS = 100;
// herdr-core clears an agent's status whenever the root shell is briefly in the foreground (e.g. as a turn ends) and
// may restore it without an event; for this long a cleared status stays the last one (and "status-cleared" asks the
// owner to re-read the core), so a blink does not make the agent leave and come back
export const STATUS_GRACE_MS = 4000;

/** Holds the latest terminals/docs/machines; derives state; emits "change" at most once per 100 ms. */
export class World extends EventEmitter {
  constructor({ now = Date.now, statusGraceMs = STATUS_GRACE_MS } = {}) {
    super();
    this.now = now; this.statusGraceMs = statusGraceMs;
    this.cleared = new Map();   // address → { status, status_ms, at }: an agent whose status just cleared (see STATUS_GRACE_MS)
    this.graceTimer = null;
    this.terminals = new Map();
    this.docs = {};
    this.docVersions = {};
    this.machines = [];
    this.activity = {};
    this.models = new Map();
    this.turnEnded = new Map(); // see roomsFrom
    this.wasAgent = new Set();  // addresses that had an agent status since this backend started; see roomsFrom
    this.inbox = [];
    this.forwards = {};
    this.weather = null;
    this.mods = [];             // see mods/manager.js
    this.postsVer = {};
    this.timer = null;
  }

  applySnapshot(list) {
    const next = new Map((list ?? []).map((t) => [t.address, t]));
    this.#noteClears(this.terminals, next);
    this.terminals = next;
    this.#dirty();
  }

  /**
   * Periodic re-read (rpc terminal.list): the event stream carries no foreground / cwd changes, and a missed or odd
   * event would otherwise stick until the next restart. Replaces the map like a snapshot, but only marks the world
   * dirty when something the rooms / people depend on differs. Returns true when it changed anything.
   */
  reconcile(list) {
    const sig = (t) => JSON.stringify([t.address, t.state, t.status ?? null, t.labels ?? null, t.foreground?.cwd ?? null, t.foreground?.pid ?? null, t.cwd ?? null, t.title ?? null, t.turn ?? null, t.parent ?? null, t.status_ms ?? null, runningAgents(t)]);
    const next = new Map((list ?? []).filter((t) => t && typeof t.address === "string").map((t) => [t.address, t]));
    let same = next.size === this.terminals.size;
    if (same) for (const [a, t] of next) { const cur = this.terminals.get(a); if (!cur || sig(cur) !== sig(t)) { same = false; break; } }
    if (same) return false;
    this.#noteClears(this.terminals, next);
    this.terminals = next;
    this.#dirty();
    return true;
  }

  applyEvent(e) {
    if (!e || typeof e.terminal !== "string") return;
    const { type, terminal: addr } = e;
    const data = e.data && typeof e.data === "object" ? e.data : {};
    if (type === "created") {
      if (data.address) this.terminals.set(addr, { ...data });
    } else if (type === "removed") {
      this.terminals.delete(addr);
      this.models.delete(addr);
      this.wasAgent.delete(addr);
    } else {
      const cur = this.terminals.get(addr);
      if (!cur) return;
      let next;
      if (type === "labels") {
        // data.labels is the terminal's complete label set after the change; absent keys are removed
        next = { ...cur, labels: { ...(data.labels ?? {}) } };
      } else if (["finished", "lost", "restarted", "keep", "status", "turn", "title", "size"].includes(type)) {
        // `state` is the terminal's life (live / finished / lost), set below from the event type only: a turn event's
        // data.state is the agent's turn state ("done"), and merging it would make the terminal look gone for a moment
        // (its agent leaves, its space loses its folder) until the next re-read
        const { state: _evState, ...rest } = data;
        next = { ...cur, ...rest };
        // status data may be {status: {...}|null} or the bare status object {app, msg, state}
        if (type === "status" && !("status" in data) && ("state" in data || "app" in data)) {
          next = { ...cur, status: { ...data } };
        }
        if (type === "finished") next.state = "finished";
        if (type === "lost") next.state = "lost";
        if (type === "restarted") next.state = "live";
      } else return; // unknown types ignored
      this.#noteClears(new Map([[addr, cur]]), new Map([[addr, next]]));
      this.terminals.set(addr, next);
    }
    if (type === "removed") this.cleared.delete(addr);
    this.#dirty();
  }

  setDoc(machine, value, version) {
    this.docs[machine || ""] = value;
    this.docVersions[machine || ""] = version;
    this.#dirty();
  }
  setMachines(list) { this.machines = list ?? []; this.#dirty(); }
  setActivity(address, text) {
    if (text == null) delete this.activity[address]; else this.activity[address] = text;
    this.#dirty();
  }
  setModel(address, info) {
    const pane = this.terminals.get(address);
    if (!pane || !info?.model) return;
    const { model, effort } = info;
    const previous = this.models.get(address);
    const next = { model, effort, app: pane.status?.app, pid: pane.foreground?.pid };
    if (previous?.model === model && previous.effort === effort && previous.app === next.app && previous.pid === next.pid) return;
    this.models.set(address, next);
    this.#dirty();
  }
  /** at: when the turn ended (ms, 0 when unknown); null: it has not. */
  setTurnEnded(address, at) {
    if (at === (this.turnEnded.get(address) ?? null)) return;
    if (at != null) this.turnEnded.set(address, at); else this.turnEnded.delete(address);
    this.#dirty();
  }
  setInbox(entries) { this.inbox = entries ?? []; this.#dirty(); }
  setForwards(state) { this.forwards = state ?? {}; this.#dirty(); }
  setPostsVersion(address, v) { this.postsVer[address] = v; this.#dirty(); }
  setWeather(w) { this.weather = w ?? null; this.#dirty(); }
  setMods(list) { this.mods = list ?? []; this.#dirty(); }

  get() {
    const { rooms, people, shells } = roomsFrom({ docs: this.docs, terminals: this.#terminalsSeen(), machines: this.machines, turnEnded: this.turnEnded, wasAgent: this.wasAgent });
    for (const p of people) {
      p.activity = this.activity[p.address] ?? null;
      p.posts = this.postsVer[p.address] ?? 0;
      const pane = this.terminals.get(p.address), cached = this.models.get(p.address);
      const info = cached?.app === p.app && cached?.pid === pane?.foreground?.pid ? cached : null;
      const model = pane?.status?.model ?? info?.model;
      if (model) p.model = model;
      if (info?.model === model && info?.effort) p.effort = info.effort;
    }
    return {
      rooms, people, shells,
      machines: this.machines, inbox: this.inbox, forwards: this.forwards, weather: this.weather, mods: this.mods,
      docVersions: { ...this.docVersions },
    };
  }

  /** Remember agents whose status went from an object to none (live terminals only); a status coming back forgets it. */
  #noteClears(before, after) {
    for (const [a, cached] of this.models) {
      const pane = after.get(a);
      if (!before.has(a) && !after.has(a)) continue;
      if (!pane || pane.state !== "live" || pane.foreground?.pid !== cached.pid || (pane.status?.app && pane.status.app !== cached.app)) this.models.delete(a);
    }
    const isStatus = (t) => !!t?.status && typeof t.status === "object";
    for (const [a, t] of after) {
      if (isStatus(t)) this.wasAgent.add(a);
      const previous = before.get(a);
      if (previous?.status?.app === "codex" && (t?.status?.state !== "working" || previous.turn !== t.turn)) {
        delete this.activity[a];
      }
      if (isStatus(t) || t?.state !== "live") { this.cleared.delete(a); continue; }
      if (isStatus(previous) && !this.cleared.has(a)) {
        this.cleared.set(a, { status: previous.status, status_ms: previous.status_ms ?? null, at: this.now() });
        this.emit("status-cleared", a);
        this.#graceLater();
      }
    }
  }
  /** The terminals as the rooms see them: a status cleared less than the grace ago is still the last one. */
  #terminalsSeen() {
    const t = this.now();
    return [...this.terminals.values()].map((x) => {
      const c = this.cleared.get(x.address);
      if (!c) return x;
      if (t - c.at >= this.statusGraceMs) { this.cleared.delete(x.address); return x; }
      return { ...x, status: c.status, status_ms: c.status_ms };
    });
  }
  #graceLater() {
    if (this.graceTimer) return;
    this.graceTimer = setTimeout(() => { this.graceTimer = null; this.#dirty(); if (this.cleared.size) this.#graceLater(); }, this.statusGraceMs + 50);
    this.graceTimer.unref?.();
  }

  #dirty() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.emit("change", this.get());
    }, COALESCE_MS);
    this.timer.unref?.();
  }
}
