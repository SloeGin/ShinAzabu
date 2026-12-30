// @ts-check
// What agents ask through the hub (hub/), joined to the office's people. An ask whose person is not here goes straight
// back to the agent's own dialog.
import { EventEmitter } from "node:events";
import { ANSWERED_SHOW_MS } from "../screen/approve.js";

/** @import { Terminal } from "../contracts/terminals.d.ts" */
/** @import { Agents, AgentStatus } from "../contracts/agents.d.ts" */
/** @import { Ask, Answer, AnswerResult } from "../../../hub/src/ask.d.ts" */
/** taken: from the remote, by the person here; blocked: the core has seen the agent wait; quiet: since when it no longer does. @typedef {{ ask: Ask, since: number, blocked?: boolean, quiet?: number | null, left?: boolean, taken?: boolean }} Open */
/** address: whose it is; null while that is looked up, and when it is nobody's here. @typedef {{ address: string | null, open: Open, nobody?: boolean }} Entry */

// AFTER: the dialog may stand in the terminal a moment after the remote has answered.
const AFTER_MS = 3000, QUIET_MS = 2000, DRAWN_WITHIN_MS = 10_000;

/** The source's people. whose: an ask's person, null when it is nobody's here; state: what they do as the source itself tells it.
 * @typedef {{ whose(ask: Ask): Promise<string | null>, state(address: string, ask: Ask): string | undefined }} People */

/** Events: "change" (address), "called" (address): the remote did not answer, so this person is to be answered here. */
export class HubAsks extends EventEmitter {
  /** @param {{ client: import("../../../hub/src/client.js").HubClient, people: People, now?: () => number }} deps */
  constructor({ client, people, now = Date.now }) {
    super();
    this.client = client; this.people = people; this.now = now;
    /** By the ask's id. @type {Map<string, Entry>} */
    this.asks = new Map();
    /** Questions given back to the terminal, whose dialog stands there now. @type {Map<string, Open>} */
    this.inTerminal = new Map();
    /** @type {Map<string, number>} */
    this.answeredAt = new Map();
    client.on("asks", (list) => this.#take(list));
    client.on("closed", (id, end, by) => {
      const x = this.asks.get(id);
      if (!x?.address) return;
      if (end === "released") { this.#toTerminal(x); if (x.open.ask.at === "remote" && !x.open.left) this.emit("called", x.address); }
      if (end === "answered" && by === "remote") this.answeredAt.set(x.address, this.now() - ANSWERED_SHOW_MS + AFTER_MS);
    });
  }

  /** This person is not here any more. @param {string} address */
  gone(address) { this.inTerminal.delete(address); }

  /** @param {string} address @returns {Open[]} */
  #all(address) { return [...this.asks.values()].filter((x) => x.address === address).map((x) => x.open); }
  /** To be answered here. @param {string} address */
  of(address) { return this.#all(address).filter((o) => o.ask.at !== "remote"); }
  /** What the remote is asked. @param {string} address @returns {Open | undefined} */
  away(address) { return this.#all(address).find((o) => o.ask.at === "remote"); }
  /** Asked here, at the remote or in the terminal, or just answered: the screen need not be read. @param {string} address */
  covers(address) { return this.#all(address).length > 0 || this.inTerminal.has(address) || this.now() - (this.answeredAt.get(address) ?? -Infinity) < ANSWERED_SHOW_MS; }
  /**
   * On every tick. An ask held here usually ends with its hook; should
   * that stay behind, the core saw the agent wait and then go on: it was answered in the terminal. Not so a question:
   * its dialog shows only once it is let go.
   * @param {string} address */
  seen(address) {
    const over = (/** @type {Open} */ o) => {
      const core = this.people.state(address, o.ask);
      if (core === "blocked") { o.blocked = true; o.quiet = null; return false; }
      if (!core || !o.blocked) return false;
      o.quiet ??= this.now();
      return this.now() - o.quiet >= QUIET_MS;
    };
    for (const o of this.#all(address)) if (o.ask.kind !== "question" && !o.left && over(o)) { o.left = true; this.client.release(o.ask.id); }
    const q = this.inTerminal.get(address);
    if (q && (over(q) || (!q.blocked && this.now() - q.since > DRAWN_WITHIN_MS))) { this.inTerminal.delete(address); this.emit("change", address); }
  }

  /** The window shows these. @param {any} ids */
  shown(ids) { for (const id of Array.isArray(ids) ? ids : []) if (this.asks.get(id)?.address) this.client.confirm(id); }
  /** @param {{ address: string, id: string, answer: Answer }} a @returns {Promise<AnswerResult>} */
  async answer({ address, id, answer }) {
    if (!address || this.asks.get(id)?.address !== address) return { ok: false, reason: "gone" };
    const r = await this.client.answer(id, answer);
    if (r.ok) { this.answeredAt.set(address, this.now()); this.emit("change", address); }
    return r;
  }
  /** Back to the agent's own dialog. @param {{ address: string, id: string }} a */
  release({ address, id }) {
    const x = this.asks.get(id);
    if (!address || x?.address !== address) return;
    this.#toTerminal(x);
    this.client.release(id);
  }
  /** Its dialog has options of any kind, which are not read from the screen: what was asked is kept to be shown. @param {{ address: string | null, open: Open }} x */
  #toTerminal({ address, open: { ask } }) { if (address && ask.kind === "question" && !ask.later) this.inTerminal.set(address, { ask, since: this.now() }); }
  /** What the remote is asked shall be answered here. @param {{ address: string }} a */
  here({ address }) { const x = this.away(address); if (x) { x.taken = true; this.client.take(x.ask.id); } }

  /** @param {Ask[]} list */
  #take(list) {
    const ids = new Set(list.map((a) => a.id));
    for (const [id, x] of [...this.asks]) if (!ids.has(id)) {
      this.asks.delete(id);
      if (this.now() >= x.open.ask.until) this.#toTerminal(x);   // its time here ran out
      if (x.address) this.emit("change", x.address);
    }
    for (const ask of list) {
      const known = this.asks.get(ask.id);
      if (known) {   // it may have moved
        if (known.open.ask.at !== ask.at) {
          const { open } = known, calls = ask.at === "office" && !open.taken;
          open.ask = ask; open.taken = false;
          if (known.address) { this.emit("change", known.address); if (calls) this.emit("called", known.address); } else if (known.nobody) this.#notOurs(ask);
        }
        continue;
      }
      /** @type {Entry} */
      const entry = { address: null, open: { ask, since: this.now() } };
      this.asks.set(ask.id, entry);
      this.people.whose(ask).then((address) => {
        if (this.asks.get(ask.id) !== entry) return;
        if (!address) { entry.nobody = true; this.#notOurs(entry.open.ask); return; }
        entry.address = address; this.inTerminal.delete(address); this.answeredAt.delete(address);
        this.emit("change", address);
      });
    }
  }
  /** Nobody here is asked. The remote may still answer it; if not, the agent's own dialog. @param {Ask} ask */
  #notOurs(ask) { if (ask.at !== "remote") this.client.release(ask.id); }
}

/** The agents as the screen shows them, except that who has an open ask, here, at the remote or in the terminal, is blocked. */
export class HubAgents extends EventEmitter {
  /** @param {{ inner: Agents, hub: HubAsks }} deps */
  constructor({ inner, hub }) {
    super();
    this.inner = inner; this.hub = hub;
    for (const from of [inner, hub]) from.on("change", (/** @type {string} */ a) => this.emit("change", a));
  }
  /** @param {Terminal} terminal @returns {AgentStatus | null} */
  status(terminal) {
    const s = this.inner.status(terminal), open = this.hub.of(terminal.address)[0] ?? this.hub.away(terminal.address) ?? this.hub.inTerminal.get(terminal.address);
    return s && open ? { ...s, state: "blocked", since: open.since } : s;
  }
  /** @param {string} address @param {{ app: string | null }} opts */
  readAsk(address, opts) { return this.inner.readAsk(address, opts); }
  /** @param {string} address @param {string} key */
  answer(address, key) { return this.inner.answer(address, key); }
}
