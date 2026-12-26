// @ts-check
// herdr's terminals as last heard, kept up to date from its events and from full lists. No connections, no timers.
import { runningAgents, toTerminal } from "./records.js";

/** @import { Terminal } from "../../contracts/terminals.d.ts" */

const isStatus = (/** @type {any} */ t) => !!t?.status && typeof t.status === "object";
/** Everything the office reads of a terminal: when it is the same, a list brought nothing new. */
const sig = (/** @type {any} */ t) => JSON.stringify([t.address, t.state, t.status ?? null, t.labels ?? null, t.foreground?.cwd ?? null, t.foreground?.pid ?? null, t.cwd ?? null, t.title ?? null, t.turn ?? null, t.parent ?? null, t.status_ms ?? null, runningAgents(t)]);
const byAddress = (/** @type {any[]} */ list) => new Map((list ?? []).filter((t) => t && typeof t.address === "string").map((t) => [t.address, t]));

export class HerdrFeed {
  /** @type {Map<string, any>} */
  raw = new Map();

  /** onCleared(address): a live agent's status went away; herdr may give it back without an event. @param {{ onCleared?: (address: string) => void }} [opts] */
  constructor({ onCleared = () => {} } = {}) { this.onCleared = onCleared; }

  /** @param {any[]} list */
  snapshot(list) { this.#replace(byAddress(list)); }

  /**
   * A periodic re-read: the event stream carries no foreground / cwd changes, and a missed or odd event would otherwise
   * stick until the next restart. → whether it changed anything.
   * @param {any[]} list
   */
  reconcile(list) {
    const next = byAddress(list);
    if (next.size === this.raw.size && [...next].every(([a, t]) => this.raw.has(a) && sig(this.raw.get(a)) === sig(t))) return false;
    this.#replace(next);
    return true;
  }

  /** → what the event did to its terminal (null when it is gone), or null for an event that says nothing. @param {any} e @returns {{ address: string, terminal: Terminal | null } | null} */
  event(e) {
    if (!e || typeof e.terminal !== "string") return null;
    const { type, terminal: address } = e, cur = this.raw.get(address);
    const data = e.data && typeof e.data === "object" ? e.data : {};
    if (type === "removed") { this.raw.delete(address); return { address, terminal: null }; }
    let next;
    if (type === "created") {
      if (!data.address) return null;
      next = { ...data };
    } else if (!cur) return null;
    // data.labels is the terminal's complete label set after the change; absent keys are removed
    else if (type === "labels") next = { ...cur, labels: { ...(data.labels ?? {}) } };
    else if (["finished", "lost", "restarted", "keep", "status", "turn", "title", "size"].includes(type)) {
      // `state` is the terminal's life (live / finished / lost), set below from the event type only: a turn event's
      // data.state is the agent's turn state ("done"), and merging it would make the terminal look gone for a moment
      // (its agent leaves, its space loses its folder) until the next re-read
      const { state: _evState, ...rest } = data;
      next = { ...cur, ...rest };
      // status data may be {status: {...}|null} or the bare status object {app, msg, state}
      if (type === "status" && !("status" in data) && ("state" in data || "app" in data)) next = { ...cur, status: { ...data } };
      if (type === "finished") next.state = "finished";
      if (type === "lost") next.state = "lost";
      if (type === "restarted") next.state = "live";
    } else return null;
    this.raw.set(address, next);
    this.#cleared(address, cur, next);
    return { address, terminal: toTerminal({ ...next, address }) };
  }

  /** @returns {Terminal[]} */
  list() { return [...this.raw.values()].map(toTerminal); }

  /** @param {Map<string, any>} next */
  #replace(next) {
    const before = this.raw;
    this.raw = next;
    for (const [a, t] of next) this.#cleared(a, before.get(a), t);
  }
  /** @param {string} address @param {any} before @param {any} after */
  #cleared(address, before, after) { if (isStatus(before) && !isStatus(after) && after.state === "live") this.onCleared(address); }
}
