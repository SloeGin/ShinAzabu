// The floor plans, one per machine: which floor shows, stable seats (prev), closed spaces while their people walk out, pages. No DOM: it runs
// in the page for the office's own themes, and beside the scene in the frame of an imported one, whose code lays out the floor.
import { plan as planFloorLayout, machineList, floorWorld, planInputsKey, terminalMembers } from "./layout.js";
import { takeOver, RETIRE } from "./seating.js";

// a machine missing from one world (a backend restart, a blip in machine.list) keeps its plan, seat memory and — if it
// is the shown floor — the floor itself for this long; only then is it dropped
export const MISSING_GRACE_MS = 15000;
/** A closed space stays (sign: "Open Space") while its people walk out; at most this long. */
export const CLOSED_HOLD_MS = 90000;
export const OPEN_SPACE = "Open Space";

/**
 * What the rest of the office needs of a plan, as plain data of its own: { machine, center, page, pages, seats: { address: { pos } },
 * zones: { id: { rect, color } }, groups?: { id: { rect } }, modSlots: { near, meeting: { plot } } } | null.
 */
export function digestOf(p, machine) {
  if (!p) return null;
  const rect = (r) => ({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 }), each = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));
  return {
    machine, center: { x: p.center.x, z: p.center.z }, page: p.page, pages: p.pages,
    seats: each(p.seats, (s) => ({ pos: [s.pos[0], s.pos[1]] })), zones: each(p.zones, (z) => ({ rect: rect(z.rect), color: z.color })),
    ...(Object.keys(p.groups ?? {}).length ? { groups: each(p.groups, (g) => ({ rect: rect(g.rect) })) } : {}),
    modSlots: { near: { plot: rect(p.modSlots.near.plot) }, meeting: { plot: rect(p.modSlots.meeting.plot) } },
  };
}

export class FloorPlans {
  /**
   * theme; office: createOffice() API; minFloor?: { w, d }; selection?: () => address | null (re-selected after every plan apply: a rebuild
   * drops the highlight); grace?: ms a missing machine is kept; now?: clock. onChange(fn): fn() after every world or shown floor.
   */
  constructor({ theme, office, minFloor = null, selection = null, grace = MISSING_GRACE_MS, now = () => Date.now() }) {
    this.theme = theme; this.office = office; this.minFloor = minFloor; this.selection = selection; this.grace = grace; this.now = now;
    this.world = {}; this.plans = new Map(); this.pages = new Map(); this.inputs = new Map(); this.replans = 0; this.current = null; this.first = true;
    this.missing = new Map(); this.graceTimer = null;
    this.held = false;            // a floor switch is under way: the scene waits for show()
    this.changed = () => {};
    this.lastRooms = new Map();   // machine → Map(id → room) of the last world
    this.ghosts = new Map();      // machine → Map(id → { room, since }): closed spaces whose people are still walking out
    this.ghostTimer = null;
    this.forgotten = new Map();   // address → when it was dismissed on purpose: its desk is not kept for it (plan opts.forget)
  }
  onChange(fn) { this.changed = fn; }
  digest() { return digestOf(this.plan, this.current); }
  /** Show a machine's floor now. */
  show(machine, opts = {}) { this.current = machine ?? null; this._apply(opts); this.changed(); }
  hold(on) { this.held = on; }
  /** The next world is of other people altogether: no seats, closed spaces or floors of the last one. */
  anew() {
    for (const m of [this.plans, this.pages, this.inputs, this.missing, this.lastRooms, this.ghosts, this.forgotten]) m.clear();
    clearTimeout(this.graceTimer); clearInterval(this.ghostTimer); this.graceTimer = this.ghostTimer = null; this.current = null;
  }
  /** Past the cap a floor has pages (layout.js): the next one, round and round. */
  turnPage() { const p = this.plan; if (!p) return; this.pages.set(this.current, (p.page + 1) % p.pages); this.setWorld(this.world); }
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
      const key = planInputsKey(rooms, people, { page, minFloor: this.minFloor, groups: fw.groups });
      if (this.plans.has(m) && this.inputs.get(m) === key) continue;
      const prev = takeOver(this.plans.get(m) ?? null, takeovers);
      this.plans.set(m, planFloorLayout(rooms, people, prev, { theme: this.theme, minFloor: this.minFloor, page, groups: fw.groups, now: Date.now(), forget: this._forgotten() }));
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
    if (!this.held && !held) this._apply({ reframe: this.first });
    // while a closed space waits for its people to leave, look again every second (the world may not change meanwhile)
    if (this.ghosts.size && !this.ghostTimer) this.ghostTimer = setInterval(() => this.setWorld(this.world), 1000);
    if (!this.ghosts.size && this.ghostTimer) { clearInterval(this.ghostTimer); this.ghostTimer = null; }
    this.first = false;
    this.changed();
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
}
