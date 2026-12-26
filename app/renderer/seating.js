// @ts-check
// Who sits where, as slot numbers (pure: no geometry, no THREE, no DOM): the order of the spaces, how many desks each needs,
// which slot everybody has, and the memory of people and spaces that left recently, so a brief absence (a partial world after
// a reconnect, a closed and reopened space) does not move them. Where a slot is on the floor is the theme's: it gets the
// needs, and `own`, its record of where it last put the space, which is only carried here.

/** @typedef {import("./contracts/theme.d.ts").Plan} Plan */
/** @typedef {import("./contracts/theme.d.ts").SpaceNeed} SpaceNeed */
/** @typedef {import("./contracts/theme.d.ts").SlotRules} SlotRules */

/** Desk count and slot of each member of a space. members sorted; prevDesks, prevSeats: the last plan's; rules: the theme's slots.
 * @param {string} roomId @param {any} members @param {any} prevDesks @param {Record<string, any> | null | undefined} prevSeats
 * @param {SlotRules} rules @param {Record<string, any> | null} [retiredSeats] */
export function assignSeats(roomId, members, prevDesks, prevSeats, { max, step, distance }, retiredSeats = null) {
  const slots = new Map(), taken = new Set();
  // live seats from the last plan first, then seats remembered for people who briefly disappeared (retired)
  for (const src of [prevSeats, retiredSeats]) for (const p of members) {
    if (slots.has(p.address)) continue;
    const ps = src?.[p.address];
    if (ps && ps.zone === roomId && Number.isInteger(ps.slot) && ps.slot >= 0 && !taken.has(ps.slot)) { slots.set(p.address, ps.slot); taken.add(ps.slot); }
  }
  // desks of people who are only briefly away (retired, same room) stay reserved for them while a free one exists
  const inRoom0 = new Set(members.map((p) => p.address));
  const reserved = new Set();
  for (const [a, rs] of Object.entries(retiredSeats ?? {})) if (!inRoom0.has(a) && rs.zone === roomId && Number.isInteger(rs.slot) && !taken.has(rs.slot)) reserved.add(rs.slot);
  // the count follows how many sit here (plus reserved desks), not the highest slot in use: when the front empties,
  // the people at the back move up (below) instead of holding the pod at its old size
  let desks = Math.max(step, step * Math.ceil((members.length + reserved.size) / step));
  if (Number.isInteger(prevDesks) && prevDesks > desks && prevDesks - desks <= step) desks = prevDesks;       // hysteresis: never shrink by one step
  desks = Math.max(step, Math.min(desks, step * Math.floor(max / step)));
  for (const [a, s] of [...slots]) if (s >= desks) { slots.delete(a); taken.delete(s); }
  for (const s of [...reserved]) if (s >= desks) reserved.delete(s);
  const inRoom = new Set(members.map((p) => p.address));
  const queue = members.filter((p) => !slots.has(p.address));
  const overflow = [];
  while (queue.length) {
    // parents before their children (a child waits while its parent is still unseated in this room)
    let i = queue.findIndex((p) => !(p.parent && inRoom.has(p.parent) && queue.some((q) => q.address === p.parent)));
    if (i < 0) i = 0;
    const p = queue.splice(i, 1)[0];
    let free = [];
    for (let s = 0; s < desks; s++) if (!taken.has(s) && !reserved.has(s)) free.push(s);
    if (!free.length) for (let s = 0; s < desks; s++) if (!taken.has(s)) free.push(s);
    if (!free.length) { overflow.push(p.address); continue; }
    const ps = p.parent != null ? slots.get(p.parent) : undefined;
    const s = ps != null ? free.sort((a, b) => distance(ps, a) - distance(ps, b) || a - b)[0] : free[0];
    slots.set(p.address, s); taken.add(s);
  }
  return { desks, slots, overflow };
}

/**
 * One machine's spaces and people → who sits at which slot.
 * prev: the last plan; one of another theme gives its slots, but no places. forget: addresses dismissed on purpose, whose
 * desks are not kept. now: the clock (without it nothing expires).
 * @param {any[]} rooms @param {any[]} people @param {Plan | null} prev
 * @param {{ theme: string, slots: SlotRules, now?: number, forget?: Iterable<string> }} opts
 * @returns {{ order: string[], byId: Map<string, any>, needs: SpaceNeed[], away: SpaceNeed[], slotsOf: Map<string, Map<string, number>>, overflow: string[], gen: number, dealt: Plan["dealt"], retired: Plan["retired"] }}
 */
export function seat(rooms, people, prev, { theme, slots, now, forget: forgotten }) {
  const gen = (prev?.gen ?? 0) + 1;
  const ours = prev?.theme === theme;
  // spaces in placement order: prev order first (still present), then new ones in input order
  const seen = new Set(), list = [];
  for (const r of rooms ?? []) if (r && r.id != null && !seen.has(String(r.id))) { seen.add(String(r.id)); list.push(r); }
  const byId = new Map(list.map((r) => [String(r.id), r]));
  /** @type {string[]} */
  const order = [];
  for (const id of prev?.order ?? []) if (byId.has(id) && !order.includes(id)) order.push(id);
  for (const r of list) if (!order.includes(String(r.id))) order.push(String(r.id));

  // members per space: sorted by address (determinism)
  const members = new Map(order.map((id) => [id, /** @type {any[]} */ ([])]));
  for (const p of people ?? []) if (p && p.address != null) members.get(String(p.room))?.push(p);
  for (const m of members.values()) m.sort((a, b) => (String(a.address) < String(b.address) ? -1 : String(a.address) > String(b.address) ? 1 : 0));

  // the memory: spaces and seats that left recently
  const fresh = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => !(Number.isFinite(now) && (v.t == null || /** @type {number} */ (now) - v.t > RETIRE.ttlMs))));
  const forget = new Set([...(forgotten ?? [])].map(String));
  const ret = { rooms: ours ? fresh(prev?.retired?.rooms) : {}, seats: Object.fromEntries(Object.entries(fresh(prev?.retired?.seats)).filter(([a]) => !forget.has(a))) };
  // who and what was where in the last plan, on every page (prev.zones and prev.seats are only the page that was shown)
  const last = dealtIn(prev), zonesBefore = ours ? last.rooms : {};
  const before = (id) => zonesBefore[id] ?? ret.rooms[id] ?? null;
  // seats of people away right now: remembered ones plus those who left since the last plan
  const here = new Set((people ?? []).filter((p) => p && p.address != null).map((p) => String(p.address)));
  const awaySeats = { ...ret.seats };
  for (const [a, st] of Object.entries(last.seats)) if (!here.has(a) && !forget.has(a)) awaySeats[a] = st;

  const slotsOf = new Map(), overflow = [], needs = [];
  for (const id of order) {
    const a = assignSeats(id, members.get(id), before(id)?.desks, last.seats, slots, awaySeats);
    slotsOf.set(id, a.slots); overflow.push(...a.overflow);
    needs.push({ id, desks: a.desks, own: before(id)?.own });
  }
  const awayRooms = { ...ret.rooms };
  for (const [id, z] of Object.entries(zonesBefore)) awayRooms[id] = z;
  const away = Object.entries(awayRooms).filter(([id]) => !byId.has(id)).map(([id, r]) => ({ id, desks: r.desks, own: r.own }));
  const dealt = { rooms: Object.fromEntries(needs.map((n) => [n.id, { desks: n.desks, own: n.own }])),
    seats: Object.fromEntries([...slotsOf].flatMap(([zone, m]) => [...m].map(([a, slot]) => [a, { zone, slot }]))) };
  return { order, byId, needs, away, slotsOf, overflow, gen, dealt, retired: retire({ rooms: zonesBefore, seats: last.seats }, ret, byId, people, gen, now, forget) };
}

/** Retired memory limits: with opts.now, entries older than ttlMs (or of unknown age) are dropped; LRU caps always. */
export const RETIRE = Object.freeze({ ttlMs: 5 * 60 * 1000, rooms: 64, seats: 256 });
/** @param {any} prev @returns {{ rooms: Record<string, any>, seats: Record<string, any> }} */
const dealtIn = (prev) => prev?.dealt ?? { rooms: prev?.zones ?? {}, seats: prev?.seats ?? {} };
function retire(last, ret, byId, people, gen, now, forget = new Set()) {
  const t = Number.isFinite(now) ? now : null;
  const present = new Set((people ?? []).filter((p) => p && p.address != null).map((p) => String(p.address)));
  const rooms = {}, seats = {};
  for (const [id, r] of Object.entries(ret.rooms)) if (!byId.has(id)) rooms[id] = r;
  for (const [a, s] of Object.entries(ret.seats)) if (!present.has(a)) seats[a] = s;
  for (const [id, z] of Object.entries(last.rooms)) if (!byId.has(id))
    rooms[id] = { own: z.own, desks: z.desks, t, gen };
  for (const [a, s] of Object.entries(last.seats)) if (!present.has(a) && !forget.has(a)) seats[a] = { zone: s.zone, slot: s.slot, t, gen };
  const prune = (o, cap) => {
    let e = Object.entries(o).filter(([, v]) => !(t != null && (v.t == null || t - v.t > RETIRE.ttlMs)));
    if (e.length > cap) e = e.sort((x, y) => y[1].gen - x[1].gen || (x[0] < y[0] ? -1 : 1)).slice(0, cap);
    return Object.fromEntries(e.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)));
  };
  return { rooms: prune(rooms, RETIRE.rooms), seats: prune(seats, RETIRE.seats) };
}

/** The previous plan with each Open Space's spot handed to the new space taking it over ([[newId, ghostId]…]). */
export function takeOver(prev, pairs) {
  if (!prev || !pairs?.length) return prev;
  const zones = { ...prev.zones }, rooms = { ...dealtIn(prev).rooms };
  let order = [...(prev.order ?? [])];
  for (const [nid, gid] of pairs) {
    const z = prev.zones?.[gid];
    if (rooms[gid]) { rooms[nid] = rooms[gid]; delete rooms[gid]; }
    if (!z) continue;
    zones[nid] = { ...z, id: nid }; delete zones[gid];
    order = order.map((x) => (x === gid ? nid : x));
  }
  return { ...prev, zones, order, dealt: { rooms, seats: dealtIn(prev).seats } };
}
