// @ts-check
import { EventEmitter } from "node:events";
import { roomsFrom, secretarysIn } from "./rooms.js";

const COALESCE_MS = 100;
// a core (herdr) can clear an agent's status whenever the root shell is briefly in the foreground (e.g. as a turn ends) and
// may restore it without an event; for this long a cleared status stays the last one, so a blink does not make the agent leave and come back
export const STATUS_GRACE_MS = 4000;

/** Everyone who is an agent: the people, and the secretary while it has a terminal. For looking one up by address. */
export const agentsIn = (state) => [...(state?.people ?? []), ...(state?.secretary?.person ? [state.secretary.person] : [])];

/** @import { Agents, AgentStatus } from "../contracts/agents.d.ts" */
/** @import { Machine, RoomRecord, Terminal } from "../contracts/terminals.d.ts" */

/** Holds the latest terminals, room records and machines; derives state; emits "change" at most once per 100 ms. */
export class World extends EventEmitter {
  /** @param {{ agents: Agents, now?: () => number, statusGraceMs?: number }} deps */
  constructor({ agents, now = Date.now, statusGraceMs = STATUS_GRACE_MS }) {
    super();
    this.agents = agents;
    this.now = now; this.statusGraceMs = statusGraceMs;
    this.cleared = new Map();   // address → { status, at }: an agent whose status just cleared (see STATUS_GRACE_MS)
    this.graceTimer = null;
    /** @type {Map<string, Terminal>} */
    this.terminals = new Map();
    /** address → what its agent was last known to do. @type {Map<string, AgentStatus | null>} */
    this.statuses = new Map();
    /** By machine, "" for this one; null: it answered without a list. @type {Record<string, RoomRecord[] | null>} */
    this.records = {};
    /** @type {Record<string, number>} */
    this.docVersions = {};
    /** @type {Machine[]} */
    this.machines = [];
    this.activity = {};
    this.models = new Map();
    this.turnEnded = new Map(); // see roomsFrom
    this.plans = new Map();     // address → the turn whose plan waits for the person; see roomsFrom
    this.wasAgent = new Set();  // addresses that had an agent status since this backend started; see roomsFrom
    this.inbox = [];
    this.forwards = {};
    this.weather = null;
    this.usage = [];
    this.mods = [];             // see mods/manager.js
    this.postsVer = {};
    this.secretaryKey = null;   // see roomsFrom
    this.secretarys = new Map();   // address → the secretary it belongs to (see secretarysIn), kept when it is removed
    this.secretary = { enabled: false, app: null, spaces: {}, status: "off", error: null, standup: null };
    this.timer = null;
    agents.on("change", (address) => { const x = this.terminals.get(address); if (x) this.#put([x], this.terminals); });
  }

  /** All of them, as the core has them now. @param {Terminal[]} list */
  setTerminals(list) {
    const old = this.terminals;
    this.terminals = new Map(list.map((x) => [x.address, x]));
    for (const a of old.keys()) if (!this.terminals.has(a)) { this.statuses.delete(a); this.models.delete(a); }
    this.#put(list, old);
  }
  /** One changed, or is gone (null). @param {string} address @param {Terminal | null} terminal */
  setTerminal(address, terminal) {
    if (terminal) {
      const old = new Map(this.terminals);
      this.terminals.set(address, terminal);
      this.#put([terminal], old);
      return;
    }
    for (const m of [this.terminals, this.statuses, this.models, this.wasAgent, this.plans, this.cleared]) m.delete(address);
    this.knowSecretarys();
    this.#dirty();
  }
  /** What the agent in it does, as told now (without the grace); null when none is known. @param {string | null} address */
  statusOf(address) { return this.statuses.get(address ?? "") ?? null; }
  /** The number of its last turn: the core's own count, else its agent's. @param {string} address */
  turnOf(address) { return this.terminals.get(address)?.turn || this.statusOf(address)?.turn || 0; }

  /** Remember which terminals are a secretary's; the core's own list can be newer than what is here. */
  knowSecretarys(/** @type {Iterable<Terminal>} */ list = this.terminals.values()) {
    const all = [...list], of = secretarysIn(all, this.secretarys);
    for (const { address, s } of all.map((x) => ({ address: x.address, s: of(x) }))) if (s) this.secretarys.set(address, s); else this.secretarys.delete(address);
  }

  /** records null: the machine answered, but has no list of rooms. @param {string | null} machine @param {RoomRecord[] | null} records @param {number} version */
  setRooms(machine, records, version) {
    this.records[machine || ""] = records;
    this.docVersions[machine || ""] = version;
    this.#dirty();
  }
  /** Whether a machine has answered about its rooms. @param {string | null} machine */
  roomsArrived(machine) { return (machine || "") in this.records; }
  /** Whether it has said which rooms it has. @param {string | null} machine */
  roomsListed(machine) { return !!this.records[machine || ""]; }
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
    const next = { model, effort, app: this.statusOf(address)?.app, pid: pane.foreground?.pid };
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
  /** Whether the plan of the agent's current turn waits for the person's go-ahead. */
  setPlanWaiting(address, on) {
    const turn = on ? this.turnOf(address) : null;
    if (turn === (this.plans.get(address) ?? null)) return;
    if (on) this.plans.set(address, turn); else this.plans.delete(address);
    this.#dirty();
  }
  setInbox(entries) { this.inbox = entries ?? []; this.#dirty(); }
  setForwards(state) { this.forwards = state ?? {}; this.#dirty(); }
  setPostsVersion(address, v) { this.postsVer[address] = v; this.#dirty(); }
  setWeather(w) { this.weather = w ?? null; this.#dirty(); }
  setUsage(list) { this.usage = list ?? []; this.#dirty(); }
  setMods(list) { this.mods = list ?? []; this.#dirty(); }
  setSecretaryKey(key) { this.secretaryKey = key; this.#dirty(); }
  /** What is published about the secretary, but for `person`: that always comes from the terminals. A copy, so that
   *  a caller editing its object later does not change a state already sent (the diff would miss it). */
  setSecretary(info) {
    const { person, ...rest } = info;
    this.secretary = structuredClone(rest);
    this.#dirty();
  }

  get() {
    const { rooms, people, shells, secretary } = roomsFrom({ records: this.records, terminals: [...this.terminals.values()], statuses: this.#statusesSeen(), machines: this.machines, turnEnded: this.turnEnded, plans: this.plans, wasAgent: this.wasAgent, secretaryKey: this.secretaryKey, secretarys: this.secretarys });
    for (const p of secretary ? [...people, secretary] : people) {
      p.activity = this.activity[p.address] ?? null;
      p.posts = this.postsVer[p.address] ?? 0;
      const pane = this.terminals.get(p.address), cached = this.models.get(p.address);
      const info = cached?.app === p.app && cached?.pid === pane?.foreground?.pid ? cached : null;
      const model = this.statusOf(p.address)?.model ?? info?.model;
      if (model) p.model = model;
      if (info?.model === model && info?.effort) p.effort = info.effort;
    }
    return {
      rooms, people, shells, secretary: { ...this.secretary, person: secretary },
      machines: this.machines, inbox: this.inbox, forwards: this.forwards, weather: this.weather, usage: this.usage, mods: this.mods,
      docVersions: { ...this.docVersions },
    };
  }

  /**
   * Asks for the status of these terminals (already in the map) and notes what changed: an agent whose status went away
   * while its terminal lives on keeps it for the grace; one coming back forgets that.
   * @param {Iterable<Terminal>} list @param {Map<string, Terminal>} old the terminals before
   */
  #put(list, old) {
    for (const x of list) {
      const a = x.address, before = this.statuses.get(a) ?? null, after = this.agents.status(x), model = this.models.get(a);
      const turn = old.get(a)?.turn || before?.turn;
      this.statuses.set(a, after);
      if (model && (x.life !== "live" || x.foreground?.pid !== model.pid || (after?.app && after.app !== model.app))) this.models.delete(a);
      if (after) this.wasAgent.add(a);
      if (before?.app === "codex" && (after?.state !== "working" || turn !== (x.turn || after.turn))) delete this.activity[a];
      if (after || x.life !== "live") this.cleared.delete(a);
      else if (before && !this.cleared.has(a)) { this.cleared.set(a, { status: before, at: this.now() }); this.#graceLater(); }
    }
    this.knowSecretarys();
    this.#dirty();
  }
  /** The statuses as the rooms see them: one cleared less than the grace ago is still the last one. */
  #statusesSeen() {
    const now = this.now(), seen = new Map(this.statuses);
    for (const [a, c] of this.cleared) if (now - c.at >= this.statusGraceMs) this.cleared.delete(a); else if (this.terminals.has(a)) seen.set(a, c.status);
    return seen;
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
