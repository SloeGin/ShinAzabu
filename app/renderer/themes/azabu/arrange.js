// @ts-check
// Where each space's ("room's") desk pod goes on the Azabu floor (pure: no THREE, no DOM, no clock): which floor size to
// build, the lanes the pods stand in, and the desks of each pod. Who sits at which slot is seating.js's.
//
// Zone (beside what contracts/theme.d.ts says) = { rug, chair, palette, lane, axis, u, origin: [x, z], ry, len, across, cols }
// Desk (likewise) = { col, row }
//
// Yaw convention (three.js rotation.y): facing φ means looking along (sin φ, cos φ); 0 = +z.
// Rules (task F4 controller rulings):
// - Zones only in floorplan zoneRects (never the hub). Lanes: left/right strips first (inner lane = nearest the
//   hub), then front/back. A zone is one desk pod: 2 facing rows, cols × 2 desks, rug, acrylic sign at its +along end.
// - Floor size grows in FLOOR_STEPS as zones need room (cap 40×30). Grow at once; shrink only when the zones would
//   fit two steps smaller, and then only to one step above what is needed (hysteresis, no thrash).
// - Past the cap: compress the pod (POD.compact: narrower desks, 0.75 aisles = §13 minimum); still too many: paginate.
// - Stable: with the same floor size, zones keep their exact rect (pinned) while they all still fit.

import { planFloor, MIN_FLOOR } from "./floorplan.js";
import { places, deskStand, CHAIR_SEAT_Y } from "./places.js";
import { capsule, placeLength, TABLE } from "../shared/capsule.js";
import { atLongTable, LONG_TABLE } from "./tables-plan.js";
import { zoneColor } from "../../layout.js";

export const FLOOR_STEPS = Object.freeze([[20, 20], [24, 22], [28, 24], [32, 26], [36, 28], [40, 30]].map(([w, d]) => Object.freeze({ w, d })));
export const FLOOR_CAP = FLOOR_STEPS[FLOOR_STEPS.length - 1];

/** Pod dimensions (world units). chairOff = desk edge → chair centre. */
export const POD = Object.freeze({
  normal: Object.freeze({ deskW: 1.2, deskD: 0.7, chair: 0.8, chairOff: 0.42, margin: 0.15, sign: 0.75, aisle: 0.9 }),
  compact: Object.freeze({ deskW: 1.0, deskD: 0.6, chair: 0.7, chairOff: 0.38, margin: 0.1, sign: 0.7, aisle: 0.75 }),
});

/** Signs turn toward the default camera (between +z and +x, §8 fronts face +z / +x); readable from both sides. */
export const SIGN_YAW = r3_(Math.PI / 4);
function r3_(v) { return Math.round(v * 1000) / 1000; }
const r3 = (v) => Math.round(v * 1000) / 1000;
const even = (n) => 2 * Math.ceil(n / 2);


export const podLen = (cols, S) => 2 * S.margin + S.sign + cols * S.deskW;
export const podAcross = (S) => 2 * (S.deskD + S.chair) + 2 * S.margin;

/** Groups: the long table and up to three more, the longest for twelve. */
export const GROUPS = Object.freeze({ most: 4, seats: 12 });
const GROUP = "\u0000group:";
/** A table is made as wide as a pod. */
const tableSize = (S) => podAcross(S) / (2 * TABLE.half);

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

// ------------------------------------------------------------------ slots

const slotRC = (slot) => ({ col: Math.floor(slot / 2), row: slot % 2 });
/** Adjacency score of slot b to a parent at slot a: same row neighbour 0, across 1, else farther. */
function slotDistance(a, b) {
  const A = slotRC(a), B = slotRC(b), dc = Math.abs(A.col - B.col);
  if (A.row === B.row && dc === 1) return 0;
  if (dc === 0) return 1;
  return 2 + dc + (A.row === B.row ? 0 : 0.5);
}
/** max: a pod as long as the longest lane of the largest floor, with narrow desks. */
export const SLOTS = Object.freeze({ max: 40, step: 2, distance: slotDistance });

// ------------------------------------------------------------------ the arrangement

function sizeList(opts) {
  const base = opts.minFloor && Number.isFinite(opts.minFloor.w) && Number.isFinite(opts.minFloor.d)
    ? { w: Math.max(MIN_FLOOR.w, opts.minFloor.w), d: Math.max(MIN_FLOOR.d, opts.minFloor.d) } : null;
  const steps = FLOOR_STEPS.map((s) => ({ w: s.w ?? s[0], d: s.d ?? s[1] }));
  if (!base) return steps;
  const bigger = steps.filter((s) => s.w >= base.w && s.d >= base.d && !(s.w === base.w && s.d === base.d));
  return [base, ...bigger];
}

/** Theme.arrange (contracts/theme.d.ts). */
export function arrange(needs, prev, opts) {
  const center = { x: opts.center?.x ?? 0, z: opts.center?.z ?? 0 };
  const sizes = sizeList(opts);
  const cap = sizes[sizes.length - 1];
  // one small group has the long table: whoever has it, else the first that is new. The others stand in the lanes, as pods do
  const all = opts.groups ?? [], small = all.filter((g) => g.members <= LONG_TABLE.seats), long = small.find((g) => g.own?.long) ?? small.find((g) => !g.own), tables = all.filter((g) => g !== long);
  const reqsFor = (S) => [...needs.map((n) => ({ id: n.id, len: r3(podLen(n.desks / 2, S)) })), ...tables.map((g) => ({ id: GROUP + g.id, len: placeLength(g.members, tableSize(S)) }))];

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
  const here = (own) => (own && own.floor.w === size.w && own.floor.d === size.d && own.floor.compress === compress ? { lane: own.lane, u: own.u, len: own.len } : null);
  const pins = {};
  for (const n of needs) { const at = here(n.own); if (at) pins[n.id] = at; }
  for (const g of tables) { const at = g.own?.floor && here(g.own); if (at) pins[GROUP + g.id] = at; }
  // ghosts: spaces only briefly away (same floor) keep their spot free while it costs nothing
  const ghosts = [];
  for (const n of opts.away) {
    const at = here(n.own);
    if (!at) continue;
    const gid = `\u0000ghost:${n.id}`;
    ghosts.push({ id: gid, len: at.len }); pins[gid] = at;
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
    const every = reqs.filter((q) => q.id.startsWith(GROUP));        // the tables stand at the same place on every page
    let rest = reqs.filter((q) => !every.includes(q));
    while (rest.length) {
      const r = place([...every, ...rest], lanes, S, "compact");
      const placed = rest.filter((q) => r.at[q.id]);
      if (!placed.length && opts.minFloor) return arrange(needs, prev, { ...opts, minFloor: null });   // too shallow a floor was asked for
      if (!placed.length) { pagesList.push({ at: {}, ids: rest.map((q) => q.id), dropped: true }); break; }
      pagesList.push({ at: r.at, ids: placed.map((q) => q.id) });
      rest = rest.filter((q) => !r.at[q.id]);
    }
    pages = pagesList.length;
    page = Math.max(0, Math.min(pages - 1, Math.floor(opts.page ?? 0)));
    res = { at: pagesList[page].at, failed: [] };
  }

  // the pods in world coordinates
  const A = podAcross(S);
  const zones = {};
  for (const { id, desks } of needs) {
    const at = res.at[id];
    if (!at) continue;
    const lane = lanes.find((l) => l.id === at.lane);
    const cols = desks / 2, len = podLen(cols, S), cm = (lane.c0 + lane.c1) / 2;
    // pod frame: local x along the lane (+along), local z across. axis z → yaw −π/2 (local x → world +z)
    const ry = lane.axis === "z" ? -Math.PI / 2 : 0;
    const origin = lane.axis === "z" ? [r3(cm), at.u] : [at.u, r3(cm)];
    const W = (lx, lz) => toWorld(origin, ry, lx, lz);
    const c1 = W(0, -A / 2), c2 = W(len, A / 2);
    const rect = { x0: r3(Math.min(c1[0], c2[0])), x1: r3(Math.max(c1[0], c2[0])), z0: r3(Math.min(c1[1], c2[1])), z1: r3(Math.max(c1[1], c2[1])) };
    const pal = zoneColor(id);
    const deskList = [];
    for (let s = 0; s < desks; s++) {
      const { col, row } = slotRC(s), sg = row === 0 ? -1 : 1;
      const lx = S.margin + S.deskW * (col + 0.5);
      deskList.push({
        slot: s, col, row, pos: W(lx, (sg * S.deskD) / 2), facing: normYaw(ry + (row === 0 ? 0 : Math.PI)),
        chair: W(lx, sg * (S.deskD + S.chairOff)), approach: W(S.margin / 2, sg * (S.deskD + S.chairOff)),
      });
    }
    for (const dk of deskList) Object.assign(dk, deskStand(dk, r3(ry)));
    zones[id] = {
      id, rug: pal.rug, chair: pal.chair, palette: pal.name,
      rect, lane: lane.id, axis: lane.axis, u: at.u, origin, ry: r3(ry), len: r3(len), across: r3(A), cols, desks,
      sign: { pos: W(len - S.margin - S.sign / 2, 0), facing: SIGN_YAW },
      deskList, own: { lane: lane.id, u: at.u, len: r3(len), floor: { w: size.w, d: size.d, compress } },
    };
  }
  /** @type {Record<string, any>} */ const groups = {};
  for (const g of tables) {
    const at = res.at[GROUP + g.id]; if (!at) continue;
    const lane = lanes.find((l) => l.id === at.lane), k = tableSize(S), len = placeLength(g.members, k), cm = (lane.c0 + lane.c1) / 2, along = lane.axis === "z";
    const rect = along ? { x0: r3(cm - A / 2), x1: r3(cm + A / 2), z0: at.u, z1: r3(at.u + len) } : { x0: at.u, x1: r3(at.u + len), z0: r3(cm - A / 2), z1: r3(cm + A / 2) };
    const first = at.u + TABLE.half * k, table = capsule(g.members, { x: along ? cm : first, z: along ? first : cm, ry: along ? -Math.PI / 2 : 0, k, seatY: CHAIR_SEAT_Y });
    // the sign at the corner that is on the left as the camera first sees it: in front of nobody
    groups[g.id] = { id: g.id, rect, sign: { pos: [r3(rect.x0 + 0.25), r3(rect.z1 - 0.25)], facing: SIGN_YAW }, seats: table.seats, table, own: { lane: lane.id, u: at.u, len, floor: { w: size.w, d: size.d, compress } } };
  }
  if (long) groups[long.id] = { id: long.id, ...atLongTable(P.hub, center, SIGN_YAW), long: true, own: { long: true } };
  const pod = S, moved = (r) => ({ x0: r3(r.x0 + center.x), x1: r3(r.x1 + center.x), z0: r3(r.z0 + center.z), z1: r3(r.z1 + center.z) });
  const own = { pod, entrance: [r3(P.entrance[0] + center.x), r3(P.entrance[1] + center.z)], zoneRects: P.zoneRects.map((r) => ({ name: r.name, ...moved(r) })), hub: moved(P.hub) };
  const floor = { w: size.w, d: size.d, step: idx, compress, cap: { w: cap.w, d: cap.d } };
  return { floor, center, page, pages, zones, groups, own, ...places({ floor, center, zones, pod, groups }) };
}
