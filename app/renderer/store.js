// World state holder. Pure (no DOM). Patches use backend/src/ws/diff.js applyPatch, shared verbatim with the backend.
import { applyPatch } from "../../backend/src/ws/diff.js";

export class Store {
  constructor() { this.state = {}; this._l = new Map(); }
  on(ev, f) { if (!this._l.has(ev)) this._l.set(ev, new Set()); this._l.get(ev).add(f); }
  off(ev, f) { this._l.get(ev)?.delete(f); }
  _emit(ev, arg) { for (const f of [...(this._l.get(ev) ?? [])]) f(arg); }
  setWorld(state) { this.state = state ?? {}; this._emit("change", null); }
  apply(ops) {
    if (!ops || !ops.length) return;
    this.state = applyPatch(this.state, ops);
    this._emit("change", ops.map((o) => o.path));
  }
}
