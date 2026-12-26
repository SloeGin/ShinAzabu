// Which view each agent's drawer shows, chat or terminal: the last one used, kept in localStorage (most recent last,
// the oldest dropped past `max`, like the terminal widths). An agent with none takes the Settings default. The secretary
// (under the fixed address SECRETARY) has "standup" too, where theirs starts: the other tab of their panel's front.
// Which tab the front was on is kept beside it, for turning back from the terminal.

import { SECRETARY } from "../secretary.js";

export const VIEWS_KEY = "shinazabu.agentViews";   // { address: "chat" | "terminal" }
const TAB = `${SECRETARY}#tab`;
const VIEWS = new Set(["chat", "terminal"]);
const known = (address, v) => (VIEWS.has(v) && !(v === "terminal" && address === TAB)) || (v === "standup" && (address === SECRETARY || address === TAB));

/** A Storage stand-in kept in a Map: remembers like localStorage, but only for this page (the welcome world keeps nothing). */
export function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}

export class AgentViews {
  constructor({ storage = globalThis.localStorage, max = 100 } = {}) {
    this.storage = storage; this.max = max;
    this.mem = new Map();   // the views when storage does not work
  }
  /** → "chat" | "terminal" | null (never chosen); the secretary also "standup". */
  get(address) {
    const all = this._all();
    const v = all ? all[address] : this.mem.get(address);
    return known(address, v) ? v : null;
  }
  /** The view to open `address` in: its own, else the default (chat unless it is "terminal"). */
  viewFor(address, fallback) { return this.get(address) ?? (address === SECRETARY ? "standup" : fallback === "terminal" ? "terminal" : "chat"); }
  /** The tab the front of the secretary's panel was on last. */
  tab() { return this.get(TAB) ?? "standup"; }
  set(address, view) {
    if (address == null || !known(address, view)) return;
    if (address === SECRETARY && view !== "terminal") this.set(TAB, view);
    this.mem.delete(address); this.mem.set(address, view);
    const all = this._all();
    if (!all) return;
    delete all[address]; all[address] = view;
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - this.max))) delete all[k];
    try { this.storage?.setItem(VIEWS_KEY, JSON.stringify(all)); } catch { /* full / blocked */ }
  }
  /** Forget an agent that is gone for good (dismissed, or its space closed). */
  forget(address) {
    this.mem.delete(address);
    const all = this._all();
    if (!all || !(address in all)) return;
    delete all[address];
    try { this.storage?.setItem(VIEWS_KEY, JSON.stringify(all)); } catch { /* full / blocked */ }
  }
  /** The stored views ({} when none or unreadable), or null when storage does not work (mem then). */
  _all() {
    let raw;
    try { raw = this.storage?.getItem(VIEWS_KEY); } catch { return null; }
    try { const v = JSON.parse(raw ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
  }
}
