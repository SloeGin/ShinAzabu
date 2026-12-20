// F4 · Zones layout (pure: no THREE, no DOM). One machine's office floor: which floor size to build, where each
// space's ("room's") desk-pod zone goes, and which desk every agent sits at.
//
//   plan(rooms, people, prev?, opts?) → {
//     floor: { w, d, step, compress },     // the floor office.setFloorBounds must build (centred on opts.center)
//     page, pages,                          // pagination past the cap (page 0 unless the floor is full)
//     entrance: [x, z], zoneRects: [...],   // from floorplan.planFloor at that size, world coordinates
//     order: [roomId …],                    // placement order (prev order first, then new rooms)
//     zones: { [roomId]: Zone }, seats: { [address]: Seat }, overflow: [address …],
//     gen, retired: { rooms: { id: {lane,u,len,desks,floor,t,gen} }, seats: { address: {zone,slot,t,gen} } }
//   }
//   retired: rooms / people that left recently (bounded: RETIRE TTL with opts.now, LRU caps). Passed back in through
//   prev, so a room or person that briefly disappears (partial world after a reconnect, a closed-and-reopened room)
//   comes back to the same place and seat. plan stays pure: time only enters as opts.now.
//
// Zone = { id, name, machine, online, color, rug, chair, rect: {x0,x1,z0,z1}, lane, axis, origin: [x, z], ry,
//          len, across, cols, desks, sign: { pos: [x, z], facing }, deskList: [Desk] }
// Desk = { slot, col, row, pos: [x, z] (desk centre), facing (yaw of the person), chair: [x, z], occupant }
// Seat = { zone, slot, pos: [x, z] (the chair = where the person sits), facing, chair: [x, z], desk: [x, z],
//          approach: [x, z] (open end of that row's chair lane, inside the rug), color }
//
// Yaw convention (three.js rotation.y): facing φ means looking along (sin φ, cos φ); 0 = +z.
// Rules (task F4 controller rulings):
// - Zones only in floorplan zoneRects (never the hub). Lanes: left/right strips first (inner lane = nearest the
//   hub), then front/back. A zone is one desk pod: 2 facing rows, cols × 2 desks, rug, acrylic sign at its +along end.
// - Floor size grows in FLOOR_STEPS as zones need room (cap 40×30). Grow at once; shrink only when the zones would
//   fit two steps smaller, and then only to one step above what is needed (hysteresis, no thrash).
// - Past the cap: compress the pod (POD.compact: narrower desks, 0.75 aisles = §13 minimum); still too many: paginate.
// - Stable: with the same floor size, zones keep their exact rect (pinned) and people keep their desk slot; pods only
//   grow, and shrink only when ≥ 2 columns would be spare. A sub-agent sits next to its parent's desk.
// - Deterministic: no randomness at all; colours from an FNV-1a hash of the room id / address.

import { planFloor, MIN_FLOOR } from "./scene/floorplan.js";

export const FLOOR_STEPS = Object.freeze([[20, 20], [24, 22], [28, 24], [32, 26], [36, 28], [40, 30]].map(([w, d]) => Object.freeze({ w, d })));
export const FLOOR_CAP = FLOOR_STEPS[FLOOR_STEPS.length - 1];

/** Pod dimensions (world units). chairOff = desk edge → chair centre. */
export const POD = Object.freeze({
  normal: Object.freeze({ deskW: 1.2, deskD: 0.7, chair: 0.8, chairOff: 0.42, margin: 0.15, sign: 0.75, aisle: 0.9 }),
  compact: Object.freeze({ deskW: 1.0, deskD: 0.6, chair: 0.7, chairOff: 0.38, margin: 0.1, sign: 0.7, aisle: 0.75 }),
});

/**
 * Space colours: Prompt v4 §7 candy palette for the sign; rug = the same hue, muted and darker (large lit area). No red:
 * red means close / dismiss (the quick radial, the space list), so no space wears it. Violet took coral's place (same
 * slot, so every other space keeps its colour).
 */
export const ZONE_PALETTE = Object.freeze([
  { name: "violet", sign: 0xb59cff, rug: 0x8a7bb4, chair: 0x6a5c94 },
  { name: "mustard", sign: 0xffd36e, rug: 0xc29a52, chair: 0x9c7a3e },
  { name: "sky", sign: 0x7fd1ff, rug: 0x6f97b0, chair: 0x52788f },
  { name: "mint", sign: 0x9be38f, rug: 0x7ea36e, chair: 0x5f8352 },
  { name: "lilac", sign: 0xf6a5ff, rug: 0xa07fae, chair: 0x7f628c },
  { name: "orange", sign: 0xff9f5a, rug: 0xc07a4c, chair: 0x9a5e38 },
  { name: "blue", sign: 0x6f8cff, rug: 0x6474b0, chair: 0x4c5a8f },
  { name: "teal", sign: 0x5fd0b8, rug: 0x55a08f, chair: 0x3f8070 },
].map(Object.freeze));

/** Signs turn toward the default camera (between +z and +x, §8 fronts face +z / +x); readable from both sides. */
export const SIGN_YAW = r3_(Math.PI / 4);
function r3_(v) { return Math.round(v * 1000) / 1000; }
const r3 = (v) => Math.round(v * 1000) / 1000;
const even = (n) => 2 * Math.ceil(n / 2);

/** FNV-1a 32-bit. */
export function hash32(s) {
  let h = 0x811c9dc5;
  const str = String(s ?? "");
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
export const zoneColor = (roomId) => ZONE_PALETTE[hash32(roomId) % ZONE_PALETTE.length];
export const seatColor = (address) => ZONE_PALETTE[hash32("seat:" + address) % ZONE_PALETTE.length].sign;

/** Display name of a room (name, else the folder's last part, else the id). */
export function roomName(r) {
  const n = typeof r?.name === "string" ? r.name.trim() : "";
  if (n) return n;
  return String(r?.folder ?? "").split("/").filter(Boolean).pop() || String(r?.id ?? "?");
}

export const podLen = (cols, S) => 2 * S.margin + S.sign + cols * S.deskW;
export const podAcross = (S) => 2 * (S.deskD + S.chair) + 2 * S.margin;

/** Rotate (lx, lz) by yaw θ (three.js rotation.y) and add the origin. */
export function toWorld(o, th, lx, lz) {
  const c = Math.cos(th), s = Math.sin(th);
  return [r3(o[0] + lx * c + lz * s), r3(o[1] - lx * s + lz * c)];
}
const normYaw = (a) => { let x = a % (2 * Math.PI); if (x > Math.PI) x -= 2 * Math.PI; if (x <= -Math.PI) x += 2 * Math.PI; return r3(x); };

// ------------------------------------------------------------------ lanes

const STRIP = {
  "zones-left": { short: "left", tier: 0, axis: "z", inner: "max" },
  "zones-right": { short: "right", tier: 0, axis: "z", inner: "min" },
  "zones-front": { short: "front", tier: 1, axis: "x", inner: "min" },
  "zones-back": { short: "back", tier: 1, axis: "x", inner: "max" },
};

/** Lanes of a floor: strips cut into pod-wide lanes along their long axis. Interleaved left0, right0, left1, … */
export function lanesFor(P, S, center = { x: 0, z: 0 }) {
  const A = podAcross(S), byStrip = [];
  for (const r of P.zoneRects) {
    const st = STRIP[r.name];
    if (!st) continue;
    const alongZ = st.axis === "z";
    // front/back strips end where the left/right strips begin: keep an aisle from them at both ends
    const inset = st.tier === 1 ? S.aisle : 0;
    const a0 = (alongZ ? r.z0 + center.z : r.x0 + center.x) + inset, a1 = (alongZ ? r.z1 + center.z : r.x1 + center.x) - inset;
    const c0 = (alongZ ? r.x0 + center.x : r.z0 + center.z), c1 = (alongZ ? r.x1 + center.x : r.z1 + center.z);
    const span = c1 - c0;
    const n = Math.floor((span + S.aisle) / (A + S.aisle) + 1e-9);
    const lanes = [];
    if (n >= 1 && a1 - a0 >= podLen(1, S)) {
      const used = n * A + (n - 1) * S.aisle, o = c0 + (span - used) / 2;
      for (let i = 0; i < n; i++) lanes.push({ c0: r3(o + i * (A + S.aisle)), c1: r3(o + i * (A + S.aisle) + A) });
      if (st.inner === "max") lanes.reverse();             // lane 0 = nearest the hub
    }
    byStrip.push(lanes.map((l, i) => ({ id: `${st.short}${i}`, strip: r.name, tier: st.tier, axis: st.axis, a0: r3(a0), a1: r3(a1), ...l, k: i })));
  }
  const out = [];
  for (const tier of [0, 1]) {
    const strips = byStrip.filter((ls) => ls.length && ls[0].tier === tier);
    const most = Math.max(0, ...strips.map((s) => s.length));
    for (let i = 0; i < most; i++) for (const s of strips) if (s[i]) out.push(s[i]);
  }
  return out;
}

// ------------------------------------------------------------------ placement (1-D intervals per lane)

function fitsGap(list, u, len, lane, aisle) {
  if (u < lane.a0 - 1e-6 || u + len > lane.a1 + 1e-6) return false;
  for (const iv of list) if (u < iv.u + iv.len + aisle - 1e-6 && iv.u < u + len + aisle - 1e-6) return false;
  return true;
}
/** Candidate positions for a new interval: the lane centre when empty, else hugging the existing ones. */
function candidates(list, len, lane, aisle) {
  const mid = (lane.a0 + lane.a1) / 2;
  const cs = [r3(Math.max(lane.a0, Math.min(lane.a1 - len, mid - len / 2)))];
  for (const iv of list) { cs.push(r3(iv.u + iv.len + aisle)); cs.push(r3(iv.u - aisle - len)); }
  cs.push(lane.a0, r3(lane.a1 - len));
  return cs.filter((u) => fitsGap(list, u, len, lane, aisle))
    .sort((a, b) => Math.abs(a + len / 2 - mid) - Math.abs(b + len / 2 - mid) || a - b);
}

/**
 * Place zone requests [{ id, len }] into lanes.
 * mode "cluster": pins first (same rect as before when it still fits), then each new zone into the least-used lane
 *   of the best tier, as near the lane centre as possible (zones gather round the hub level).
 * mode "compact": first-fit, lane by lane, from each lane's start (the densest packing; used to test capacity).
 * → { at: { id: { lane, u } }, failed: [id] }
 */
export function place(reqs, lanes, S, mode = "cluster", pins = {}) {
  const used = new Map(lanes.map((l) => [l.id, []]));
  const at = {}, failed = [];
  const put = (r, lane, u) => { used.get(lane.id).push({ id: r.id, u, len: r.len }); at[r.id] = { lane: lane.id, u: r3(u) }; };
  if (mode === "compact") {
    for (const r of reqs) {
      let ok = false;
      for (const lane of lanes) {
        const list = used.get(lane.id);
        const u = list.length ? Math.max(...list.map((iv) => iv.u + iv.len)) + S.aisle : lane.a0;
        if (fitsGap(list, u, r.len, lane, S.aisle)) { put(r, lane, u); ok = true; break; }
      }
      if (!ok) failed.push(r.id);
    }
    return { at, failed };
  }
  const rest = [];
  // unchanged pins first, then pods that grew (same start, or same end), so a growing pod never pushes a neighbour
  const pinned = reqs.filter((r) => pins[r.id]);
  const unchanged = (r) => pins[r.id].len == null || Math.abs(pins[r.id].len - r.len) < 1e-6;
  for (const r of [...pinned.filter(unchanged), ...pinned.filter((r) => !unchanged(r)), ...reqs.filter((r) => !pins[r.id])]) {
    const p = pins[r.id], lane = p && lanes.find((l) => l.id === p.lane);
    if (!lane) { rest.push(r); continue; }
    const list = used.get(lane.id);
    const tries = [p.u, r3(p.u + (p.len ?? r.len) - r.len)];     // same start, or same end (grew backwards)
    const u = tries.find((x) => fitsGap(list, x, r.len, lane, S.aisle));
    if (u != null) put(r, lane, u); else rest.push(r);
  }
  for (const r of rest) {
    let done = false;
    for (const tier of [0, 1]) {
      const opts = lanes.filter((l) => l.tier === tier)
        .map((l) => ({ l, load: used.get(l.id).reduce((s, iv) => s + iv.len, 0), c: candidates(used.get(l.id), r.len, l, S.aisle) }))
        .filter((o) => o.c.length)
        .sort((a, b) => a.load - b.load);
      if (opts.length) { put(r, opts[0].l, opts[0].c[0]); done = true; break; }
    }
    if (!done) failed.push(r.id);
  }
  return { at, failed };
}

// ------------------------------------------------------------------ seats (geometry-free)

const slotRC = (slot) => ({ col: Math.floor(slot / 2), row: slot % 2 });
/** Adjacency score of slot b to a parent at slot a: same row neighbour 0, across 1, else farther. */
function adjScore(a, b) {
  const A = slotRC(a), B = slotRC(b), dc = Math.abs(A.col - B.col);
  if (A.row === B.row && dc === 1) return 0;
  if (dc === 0) return 1;
  return 2 + dc + (A.row === B.row ? 0 : 0.5);
}

/** Desk count and slot of each member. members sorted; prevSeats = prev plan seats; maxDesks = geometric cap. */
export function assignSeats(roomId, members, prevZone, prevSeats, maxDesks = Infinity, retiredSeats = null) {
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
  let desks = Math.max(2, even(members.length + reserved.size));
  const pd = prevZone?.desks;
  if (Number.isInteger(pd) && pd > desks && pd - desks <= 2) desks = pd;       // hysteresis: never shrink by one column
  desks = Math.max(2, Math.min(desks, 2 * Math.floor(maxDesks / 2)));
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
    const s = ps != null ? free.sort((a, b) => adjScore(ps, a) - adjScore(ps, b) || a - b)[0] : free[0];
    slots.set(p.address, s); taken.add(s);
  }
  return { desks, slots, overflow };
}

// ------------------------------------------------------------------ the plan

function sizeList(opts) {
  const base = opts.minFloor && Number.isFinite(opts.minFloor.w) && Number.isFinite(opts.minFloor.d)
    ? { w: Math.max(MIN_FLOOR.w, opts.minFloor.w), d: Math.max(MIN_FLOOR.d, opts.minFloor.d) } : null;
  const steps = (opts.steps ?? FLOOR_STEPS).map((s) => ({ w: s.w ?? s[0], d: s.d ?? s[1] }));
  if (!base) return steps;
  const bigger = steps.filter((s) => s.w >= base.w && s.d >= base.d && !(s.w === base.w && s.d === base.d));
  return [base, ...bigger];
}

/**
 * plan(rooms, people, prev = null, opts = {}) — see the header. opts: { center = {x:0,z:0}, page = 0,
 * steps = FLOOR_STEPS, minFloor?: {w, d} (e.g. the --floor override: the smallest size used) }.
 * rooms / people: this machine's only (the caller splits the world per machine).
 */
export function plan(rooms = [], people = [], prev = null, opts = {}) {
  const center = { x: opts.center?.x ?? 0, z: opts.center?.z ?? 0 };
  const sizes = sizeList(opts);
  const gen = (prev?.gen ?? 0) + 1;
  const cap = sizes[sizes.length - 1];

  // rooms in placement order: prev order first (still present), then new ones in input order
  const seen = new Set(), list = [];
  for (const r of rooms ?? []) if (r && r.id != null && !seen.has(String(r.id))) { seen.add(String(r.id)); list.push(r); }
  const byId = new Map(list.map((r) => [String(r.id), r]));
  const order = [];
  for (const id of prev?.order ?? []) if (byId.has(id) && !order.includes(id)) order.push(id);
  for (const r of list) if (!order.includes(String(r.id))) order.push(String(r.id));

  // members per room: sorted by address (determinism)
  const members = new Map(order.map((id) => [id, []]));
  for (const p of people ?? []) if (p && p.address != null && members.has(String(p.room))) members.get(String(p.room)).push(p);
  for (const m of members.values()) m.sort((a, b) => (String(a.address) < String(b.address) ? -1 : String(a.address) > String(b.address) ? 1 : 0));

  // geometric cap on one pod: the longest lane at the cap size, compact pods
  const capLanes = lanesFor(planFloor(cap.w, cap.d), POD.compact, center);
  const longest = Math.max(0, ...capLanes.map((l) => l.a1 - l.a0));
  const maxDesks = 2 * Math.max(1, Math.floor((longest - 2 * POD.compact.margin - POD.compact.sign) / POD.compact.deskW + 1e-9));

  // retired memory (fix round 1): rooms and seats that left recently, so a brief absence does not move them
  const fresh = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => !(Number.isFinite(opts.now) && (v.t == null || opts.now - v.t > RETIRE.ttlMs))));
  // opts.forget: addresses dismissed on purpose (Manage → Dismiss / Close): their desks are not kept for them
  const forget = new Set([...(opts.forget ?? [])].map(String));
  const ret = { rooms: fresh(prev?.retired?.rooms), seats: Object.fromEntries(Object.entries(fresh(prev?.retired?.seats)).filter(([a]) => !forget.has(a))) };
  const prevZoneOf = (id) => prev?.zones?.[id] ?? ret.rooms[id] ?? null;
  // seats of people away right now: remembered ones plus those who left since the last plan
  const here = new Set((people ?? []).filter((p) => p && p.address != null).map((p) => String(p.address)));
  const away = { ...ret.seats };
  for (const [a, st] of Object.entries(prev?.seats ?? {})) if (!here.has(a) && !forget.has(a)) away[a] = st;
  const seatsOf = new Map(), overflow = [];
  for (const id of order) {
    const a = assignSeats(id, members.get(id), prevZoneOf(id), prev?.seats, maxDesks, away);
    seatsOf.set(id, a); overflow.push(...a.overflow);
  }
  const reqsFor = (S) => order.map((id) => ({ id, len: r3(podLen(seatsOf.get(id).desks / 2, S)) }));

  const geo = (sz) => planFloor(Math.max(MIN_FLOOR.w, sz.w), Math.max(MIN_FLOOR.d, sz.d));
  const fits = (sz, S) => {
    const lanes = lanesFor(geo(sz), S, center), reqs = reqsFor(S);
    return place(reqs, lanes, S, "cluster").failed.length === 0 || place(reqs, lanes, S, "compact").failed.length === 0;
  };

  // floor size: smallest step that fits with normal pods; hysteresis against prev
  let need = sizes.findIndex((sz) => fits(sz, POD.normal));
  const atCap = need < 0;
  if (atCap) need = sizes.length - 1;
  const prevIdx = prev?.floor ? sizes.findIndex((s) => s.w === prev.floor.w && s.d === prev.floor.d) : -1;
  let idx = need;
  if (prevIdx >= 0 && !atCap) idx = need > prevIdx ? need : need <= prevIdx - 2 ? need + 1 : prevIdx;
  if (prevIdx >= 0 && atCap) idx = sizes.length - 1;
  const size = sizes[idx];
  const compress = idx === sizes.length - 1 && !fits(size, POD.normal);
  const S = compress ? POD.compact : POD.normal;
  const P = geo(size);
  const lanes = lanesFor(P, S, center);
  const reqs = reqsFor(S);

  // placement: pinned when the floor and pod style are unchanged
  const same = prev?.floor && prev.floor.w === size.w && prev.floor.d === size.d && !!prev.floor.compress === compress;
  const pins = {};
  if (same) for (const id of order) { const z = prev.zones?.[id]; if (z && z.lane != null && z.u != null) pins[id] = { lane: z.lane, u: z.u, len: z.len }; }
  for (const id of order) {
    const r = ret.rooms[id];
    if (!pins[id] && !prev?.zones?.[id] && r && r.floor && r.floor.w === size.w && r.floor.d === size.d && !!r.floor.compress === compress) pins[id] = { lane: r.lane, u: r.u, len: r.len };
  }
  // ghosts: rooms only briefly away (retired, same floor) keep their spot free while it costs nothing
  const ghosts = [];
  const awayRooms = { ...ret.rooms };
  for (const [id, z] of Object.entries(prev?.zones ?? {})) if (!byId.has(id)) awayRooms[id] = { lane: z.lane, u: z.u, len: z.len, floor: prev.floor };
  for (const [id, r] of Object.entries(awayRooms)) {
    if (byId.has(id) || !r.floor || r.floor.w !== size.w || r.floor.d !== size.d || !!r.floor.compress !== compress) continue;
    const gid = `\u0000ghost:${id}`;
    ghosts.push({ id: gid, len: r.len }); pins[gid] = { lane: r.lane, u: r.u, len: r.len };
  }
  let res = place([...reqs.filter((q) => pins[q.id]), ...ghosts, ...reqs.filter((q) => !pins[q.id])], lanes, S, "cluster", pins);
  if (res.failed.some((id) => !id.startsWith("\u0000ghost:"))) res = place(reqs, lanes, S, "cluster", pins);
  else for (const g of ghosts) delete res.at[g.id];
  res = { at: res.at, failed: res.failed.filter((id) => !id.startsWith("\u0000ghost:")) };
  if (res.failed.length) res = place(reqs, lanes, S, "cluster");
  if (res.failed.length) res = place(reqs, lanes, S, "compact");

  // pagination: still not everything fits (only possible at the cap, compressed)
  let pages = 1, page = 0;
  if (res.failed.length) {
    const pagesList = [];
    let rest = reqs;
    while (rest.length) {
      const r = place(rest, lanes, S, "compact");
      const placed = rest.filter((q) => r.at[q.id]);
      if (!placed.length) { pagesList.push({ at: {}, ids: rest.map((q) => q.id), dropped: true }); break; }
      pagesList.push({ at: r.at, ids: placed.map((q) => q.id) });
      rest = rest.filter((q) => !r.at[q.id]);
    }
    pages = pagesList.length;
    page = Math.max(0, Math.min(pages - 1, Math.floor(opts.page ?? 0)));
    res = { at: pagesList[page].at, failed: [] };
  }

  // build zones + seats in world coordinates
  const A = podAcross(S);
  const zones = {}, seats = {};
  for (const id of order) {
    const at = res.at[id];
    if (!at) continue;
    const room = byId.get(id), lane = lanes.find((l) => l.id === at.lane);
    const { desks, slots } = seatsOf.get(id);
    const cols = desks / 2, len = podLen(cols, S), cm = (lane.c0 + lane.c1) / 2;
    // pod frame: local x along the lane (+along), local z across. axis z → yaw −π/2 (local x → world +z)
    const ry = lane.axis === "z" ? -Math.PI / 2 : 0;
    const origin = lane.axis === "z" ? [r3(cm), at.u] : [at.u, r3(cm)];
    const W = (lx, lz) => toWorld(origin, ry, lx, lz);
    const c1 = W(0, -A / 2), c2 = W(len, A / 2);
    const rect = { x0: r3(Math.min(c1[0], c2[0])), x1: r3(Math.max(c1[0], c2[0])), z0: r3(Math.min(c1[1], c2[1])), z1: r3(Math.max(c1[1], c2[1])) };
    const pal = zoneColor(id);
    const occ = new Map([...slots].map(([a, s]) => [s, a]));
    const deskList = [];
    for (let s = 0; s < desks; s++) {
      const { col, row } = slotRC(s), sg = row === 0 ? -1 : 1;
      const lx = S.margin + S.deskW * (col + 0.5);
      deskList.push({
        slot: s, col, row, pos: W(lx, (sg * S.deskD) / 2), facing: normYaw(ry + (row === 0 ? 0 : Math.PI)),
        chair: W(lx, sg * (S.deskD + S.chairOff)), occupant: occ.get(s) ?? null,
      });
    }
    zones[id] = {
      id, name: roomName(room), machine: room.machine ?? null, online: room.online !== false,
      color: pal.sign, rug: pal.rug, chair: pal.chair, palette: pal.name,
      rect, lane: lane.id, axis: lane.axis, u: at.u, origin, ry: r3(ry), len: r3(len), across: r3(A), cols, desks,
      sign: { pos: W(len - S.margin - S.sign / 2, 0), facing: SIGN_YAW },
      deskList,
    };
    for (const [addr, s] of slots) {
      const dk = deskList[s], sg = dk.row === 0 ? -1 : 1;
      seats[addr] = {
        zone: id, slot: s, pos: dk.chair, facing: dk.facing, chair: dk.chair, desk: dk.pos,
        approach: W(S.margin / 2, sg * (S.deskD + S.chairOff)), color: seatColor(addr),
      };
    }
  }
  return {
    floor: { w: size.w, d: size.d, step: idx, compress, cap: { w: cap.w, d: cap.d } },
    center, page, pages, entrance: [r3(P.entrance[0] + center.x), r3(P.entrance[1] + center.z)],
    zoneRects: P.zoneRects.map((r) => ({ name: r.name, x0: r3(r.x0 + center.x), x1: r3(r.x1 + center.x), z0: r3(r.z0 + center.z), z1: r3(r.z1 + center.z) })),
    hub: { x0: r3(P.hub.x0 + center.x), x1: r3(P.hub.x1 + center.x), z0: r3(P.hub.z0 + center.z), z1: r3(P.hub.z1 + center.z) },
    pod: S, order, zones, seats, overflow,
    gen, retired: retire(prev, ret, byId, people, gen, opts.now, forget),
  };
}

/** Retired memory limits: with opts.now, entries older than ttlMs (or of unknown age) are dropped; LRU caps always. */
export const RETIRE = Object.freeze({ ttlMs: 5 * 60 * 1000, rooms: 64, seats: 256 });
function retire(prev, ret, byId, people, gen, now, forget = new Set()) {
  const t = Number.isFinite(now) ? now : null;
  const present = new Set((people ?? []).filter((p) => p && p.address != null).map((p) => String(p.address)));
  const rooms = {}, seats = {};
  for (const [id, r] of Object.entries(ret.rooms)) if (!byId.has(id)) rooms[id] = r;
  for (const [a, s] of Object.entries(ret.seats)) if (!present.has(a)) seats[a] = s;
  for (const [id, z] of Object.entries(prev?.zones ?? {})) if (!byId.has(id))
    rooms[id] = { lane: z.lane, u: z.u, len: z.len, desks: z.desks, floor: { w: prev.floor.w, d: prev.floor.d, compress: !!prev.floor.compress }, t, gen };
  for (const [a, s] of Object.entries(prev?.seats ?? {})) if (!present.has(a) && !forget.has(a)) seats[a] = { zone: s.zone, slot: s.slot, t, gen };
  const prune = (o, cap) => {
    let e = Object.entries(o).filter(([, v]) => !(t != null && (v.t == null || t - v.t > RETIRE.ttlMs)));
    if (e.length > cap) e = e.sort((x, y) => y[1].gen - x[1].gen || (x[0] < y[0] ? -1 : 1)).slice(0, cap);
    return Object.fromEntries(e.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)));
  };
  return { rooms: prune(rooms, RETIRE.rooms), seats: prune(seats, RETIRE.seats) };
}

/** Geometry signature of a plan: equal keys ⇒ the built zones can stay (only monitor / lamp states change). */
export function layoutKey(p) {
  if (!p) return "";
  return JSON.stringify([p.floor.w, p.floor.d, p.floor.compress, p.page, p.order.filter((id) => p.zones[id]).map((id) => {
    const z = p.zones[id];
    return [id, z.name, z.color, z.rect.x0, z.rect.z0, z.ry, z.desks];   // online is state (zones.setState), not geometry
  })]);
}

/** Signature of everything that can change a plan (rooms, people address/room/parent, page, minFloor); states excluded. */
export function planInputsKey(rooms, people, { page = 0, minFloor = null } = {}) {
  return JSON.stringify([page, minFloor ? [minFloor.w, minFloor.d] : null,
    (rooms ?? []).map((r) => [r?.id, r?.name, r?.folder, r?.machine ?? null, r?.online !== false]),
    (people ?? []).map((p) => [p?.address, p?.room, p?.parent ?? null])]);
}

// ------------------------------------------------------------------ the world, per machine

/** Machines with a floor: local (null) first, then by name (world.machines, minus temporary, plus rooms' machines). */
export function machineList(world) {
  const names = new Set();
  for (const m of world?.machines ?? []) if (m && m.name != null && !m.temporary) names.add(String(m.name));
  for (const r of world?.rooms ?? []) if (r?.machine != null) names.add(String(r.machine));
  return [null, ...[...names].sort((a, b) => a.localeCompare(b))];
}
/**
 * One machine's rooms, people (agents only) and terminals (its office terminals: world.shells with embedded);
 * rooms of a machine that is not connected count as offline.
 */
export function floorWorld(world, machine) {
  const m = machine ?? null;
  const ms = (world?.machines ?? []).find((x) => x?.name === m);
  const down = m != null && ms && ms.state && ms.state !== "connected";
  const rooms = (world?.rooms ?? []).filter((r) => (r?.machine ?? null) === m).map((r) => (down ? { ...r, online: false } : r));
  const ids = new Set(rooms.map((r) => String(r.id)));
  const people = (world?.people ?? []).filter((p) => ids.has(String(p?.room)));
  const terminals = (world?.shells ?? []).filter((s) => s?.embedded === true && ids.has(String(s?.room)));
  return { rooms, people, terminals };
}
/** Office terminals as desk members for plan() and the scene: kind "terminal", always "working" (the monitor runs code). */
export function terminalMembers(terminals) {
  return (terminals ?? []).map((s) => ({ address: s.address, room: s.room, tab: s.tab, name: s.title || s.address, kind: "terminal", state: "working" }));
}
