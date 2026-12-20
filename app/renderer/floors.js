// F4 · One office floor per machine. Keeps a layout.js plan per machine (prev → stable seats), shows the selected
// machine's floor in the office scene, and draws the floor tabs (local first, then machines by name). Switching
// floors plays a short elevator-style fade (0.22 s out → rebuild → 0.32 s in). DOM text via textContent only.

import { plan as planFloorLayout, machineList, floorWorld, planInputsKey, terminalMembers, RETIRE } from "./layout.js";
import { t } from "./i18n.js";

const FADE_OUT = 220, FADE_IN = 320;
// a machine missing from one world (a backend restart, a blip in machine.list) keeps its plan, seat memory and — if it
// is the shown floor — the floor itself for this long; only then is it dropped
export const MISSING_GRACE_MS = 15000;
/** A closed space stays (sign: "Open Space") while its people walk out; at most this long. */
export const CLOSED_HOLD_MS = 90000;
export const OPEN_SPACE = "Open Space";

/** The previous plan with each Open Space's spot handed to the new space taking it over ([[newId, ghostId]…]). */
export function takeOver(prev, pairs) {
  if (!prev || !pairs?.length) return prev;
  const zones = { ...prev.zones };
  let order = [...(prev.order ?? [])];
  for (const [nid, gid] of pairs) {
    const z = prev.zones?.[gid];
    if (!z) continue;
    zones[nid] = { ...z, id: nid }; delete zones[gid];
    order = order.map((x) => (x === gid ? nid : x));
  }
  return { ...prev, zones, order };
}

export class Floors {
  /**
   * office: createOffice() API; host: element for the tab bar; opts: { minFloor?: {w, d}, machine?: name,
   * selection?: () => address | null (re-selected after every plan apply: a rebuild drops the highlight),
   * grace?: ms a missing machine is kept, now?: clock }
   */
  constructor({ office, host, fade, minFloor = null, machine, selection = null, grace = MISSING_GRACE_MS, now = () => Date.now(), onAdd = null, localLabel = null } = {}) {
    this.localLabel = localLabel; this.office = office; this.host = host; this.fadeEl = fade; this.minFloor = minFloor; this.onAdd = onAdd;
    this.selection = selection; this.grace = grace; this.now = now; this.missing = new Map(); this.graceTimer = null;
    this.world = {}; this.plans = new Map(); this.pages = new Map(); this.inputs = new Map(); this.tabSig = null; this.replans = 0; this.current = null; this.switching = false; this.first = true;
    this.want = machine === undefined ? undefined : machine;
    this.lastRooms = new Map();   // machine → Map(id → room) of the last world
    this.ghosts = new Map();      // machine → Map(id → { room, since }): closed spaces whose people are still walking out
    this.ghostTimer = null;
    this.forgotten = new Map();   // address → when it was dismissed on purpose: its desk is not kept for it (plan opts.forget)
  }
  /** An agent / office terminal dismissed from Manage: drop the desk kept for it and replan (the pod may shrink). */
  forget(address) {
    this.forgotten.set(String(address), this.now());
    this.inputs.clear();
    this.setWorld(this.world);
  }
  /**
   * The shown floor's closed spaces: a room gone from the world while somebody of it is still on the floor (walking out
   * to the elevator) is kept, renamed "Open Space"; once nobody of it is left (or after CLOSED_HOLD_MS) it goes.
   */
  _ghostRooms(m, rooms) {
    const now = this.now(), ids = new Set(rooms.map((r) => r.id));
    const last = this.lastRooms.get(m), g = this.ghosts.get(m) ?? new Map();
    const inZone = (id) => this.office?.people?.inZone?.(id) ?? 0;
    if (last && m === this.current) for (const [id, r] of last) if (!ids.has(id) && !g.has(id) && inZone(id) > 0) g.set(id, { room: { ...r, name: OPEN_SPACE, closed: true }, since: now });
    for (const [id, x] of g) if (ids.has(id) || m !== this.current || now - x.since > CLOSED_HOLD_MS || (now - x.since > 1000 && inZone(id) === 0)) g.delete(id);
    // a new space moves into an Open Space's desks (the oldest closed one first) instead of taking new floor
    const takeovers = [];
    if (last && g.size) for (const r of rooms) {
      if (last.has(r.id) || !g.size) continue;
      const [gid] = [...g.entries()].sort((a, b) => a[1].since - b[1].since)[0];
      takeovers.push([r.id, gid]); g.delete(gid);
    }
    this.lastRooms.set(m, new Map(rooms.map((r) => [r.id, r])));
    if (g.size) this.ghosts.set(m, g); else this.ghosts.delete(m);
    return { rooms: g.size ? [...rooms, ...[...g.values()].map((x) => x.room)] : rooms, takeovers };
  }
  /**
   * Plan every machine whose layout inputs changed (stable seats need prev even while a floor is not shown; a patch
   * that only changes states replans nothing), then apply the current floor (zones skip unchanged states).
   */
  setWorld(world) {
    this.world = world ?? {};
    const names = machineList(this.world);
    for (const m of names) {
      const fw = floorWorld(this.world, m), people = [...fw.people, ...terminalMembers(fw.terminals)], { rooms, takeovers } = this._ghostRooms(m, fw.rooms);
      const page = this.pages.get(m) ?? 0;
      const key = planInputsKey(rooms, people, { page, minFloor: this.minFloor });
      if (this.plans.has(m) && this.inputs.get(m) === key) continue;
      const prev = takeOver(this.plans.get(m) ?? null, takeovers);
      this.plans.set(m, planFloorLayout(rooms, people, prev, { minFloor: this.minFloor, page, now: Date.now(), forget: this._forgotten() }));
      this.inputs.set(m, key); this.replans++;
    }
    const t = this.now();
    for (const m of names) this.missing.delete(m);
    let wait = Infinity;
    for (const k of [...this.plans.keys()]) {
      if (names.includes(k)) continue;
      if (!this.missing.has(k)) this.missing.set(k, t);
      const left = this.missing.get(k) + this.grace - t;
      if (left > 0) { wait = Math.min(wait, left); continue; }
      this.plans.delete(k); this.inputs.delete(k); this.missing.delete(k);
    }
    // the shown machine briefly missing: stay on its floor and leave the scene as it is (nobody walks out)
    const held = !names.includes(this.current) && this.plans.has(this.current);
    if (!names.includes(this.current) && !held) this.current = null;
    clearTimeout(this.graceTimer); this.graceTimer = null;
    if (wait < Infinity) this.graceTimer = setTimeout(() => this.setWorld(this.world), wait + 20);
    if (!this.switching && !held) this._apply({ reframe: this.first });
    // while a closed space waits for its people to leave, look again every second (the world may not change meanwhile)
    if (this.ghosts.size && !this.ghostTimer) this.ghostTimer = setInterval(() => this.setWorld(this.world), 1000);
    if (!this.ghosts.size && this.ghostTimer) { clearInterval(this.ghostTimer); this.ghostTimer = null; }
    this.first = false;
    this.renderTabs();
    if (this.want !== undefined && names.includes(this.want) && this.want !== this.current) { const w = this.want; this.want = undefined; this.switchTo(w); }
  }
  /** Addresses dismissed in the last RETIRE.ttlMs (afterwards the seat memory has expired anyway). */
  _forgotten() {
    const t = this.now();
    for (const [a, at] of this.forgotten) if (t - at > RETIRE.ttlMs) this.forgotten.delete(a);
    return [...this.forgotten.keys()];
  }
  get plan() { return this.plans.get(this.current) ?? null; }
  _apply({ force = false, reframe = false, reset = false } = {}) {
    const p = this.plans.get(this.current);
    if (!p || !this.office) return;
    // desk members: agents plus office terminals (a desk with no chair); tab counts and titles stay agents only
    const fw = floorWorld(this.world, this.current);
    this.office.applyPlan(p, [...fw.people, ...terminalMembers(fw.terminals)], { force, reframe, reset });
    // a floor switch / resize removes and re-adds people, which clears the highlight: put the open person's back
    const a = this.selection?.();
    const ppl = this.office.people;
    if (a != null && ppl && ppl.selected !== a) ppl.select(a);
  }
  /** Show another machine's floor with the transition. */
  switchTo(machine) {
    const m = machine ?? null;
    if (m === this.current || this.switching) return false;
    this.switching = true;
    const label = this.fadeEl?.querySelector(".floor-label");
    if (label) label.textContent = `▲ ${m ?? this.localLabel ?? t("本机")}`;
    this.fadeEl?.classList.add("on");
    setTimeout(() => {
      this.current = m;
      try { this._apply({ force: true, reframe: true, reset: true }); } catch (e) { console.error("floor switch failed:", e); }
      this.renderTabs();
      this.fadeEl?.classList.remove("on");
      setTimeout(() => { this.switching = false; this._apply(); }, FADE_IN);
    }, FADE_OUT);
    return true;
  }
  renderTabs() {
    const host = this.host;
    if (!host) return;
    const names = machineList(this.world);
    // rebuild the bar only when what it shows changes: a patch landing between mousedown and mouseup must not
    // replace the button under the pointer (the click would be lost)
    const p0 = this.plans.get(this.current);
    const sig = JSON.stringify([this.current, p0?.page ?? 0, p0?.pages ?? 1, names.map((m) => {
      const { rooms, people } = floorWorld(this.world, m);
      const cls = people.some((p) => p.state === "blocked") ? "b" : people.some((p) => p.state === "done") ? "d" : people.length ? "w" : "q";
      return [m, rooms.length, people.length, cls];
    })]);
    if (sig === this.tabSig) return false;
    this.tabSig = sig;
    const frag = document.createDocumentFragment();
    for (const m of names) {
      const { rooms, people } = floorWorld(this.world, m);
      if (m !== null && !rooms.length && !people.length) continue;
      const b = document.createElement("button");
      b.className = "floor-tab" + (m === this.current ? " on" : "");
      const blocked = people.some((p) => p.state === "blocked"), done = people.some((p) => p.state === "done");
      const dot = document.createElement("span");
      dot.className = "dot " + (blocked ? "blocked" : done ? "done" : people.length ? "busy" : "quiet");
      const name = document.createElement("span"); name.className = "name"; name.textContent = m ?? this.localLabel ?? t("本机");
      const n = document.createElement("span"); n.className = "count"; n.textContent = `${rooms.length} · ${people.length}`;
      b.append(dot, name, n);
      b.title = `${m ?? this.localLabel ?? t("本机")}: ${rooms.length} spaces, ${people.length} agents`;
      b.addEventListener("click", () => this.switchTo(m));
      frag.append(b);
    }
    // past the cap the floor paginates (layout.js): a pager cycles the pages of the shown floor
    const p = this.plans.get(this.current);
    if (p && p.pages > 1) {
      const b = document.createElement("button");
      b.className = "floor-tab pager"; b.textContent = `${p.page + 1} / ${p.pages} ▸`;
      b.addEventListener("click", () => { this.pages.set(this.current, (p.page + 1) % p.pages); this.setWorld(this.world); });
      frag.append(b);
    }
    // ＋ at the end of the tabs: add a machine (a new floor)
    if (this.onAdd) {
      const b = document.createElement("button");
      b.className = "floor-tab add"; b.textContent = "＋";
      b.title = t("添加一台远程机器：每台机器是一层楼"); b.setAttribute("aria-label", t("新楼层"));
      b.addEventListener("click", () => this.onAdd());
      frag.append(b);
    }
    host.replaceChildren(frag);
    return true;
  }
}
