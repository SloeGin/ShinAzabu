// @ts-check
// Where people go on this theme's floor (pure: no THREE, no DOM): what they walk round, the elevator, where they wait,
// what an idle agent may do, the secretary's place and the two mod plots. World coordinates; see contracts/theme.d.ts.
import { planFloor, modBox } from "./floorplan.js";
import { toWorld, podAcross } from "./arrange.js";
import { TABLE } from "../shared/capsule.js";
import { secretarySpot } from "./reception.js";

export const SOFA_SEAT_Y = 0.44, STOOL_SEAT_Y = 0.66, CHAIR_SEAT_Y = 0.49;
/** Waving and cheering: beside the chair, toward the open end of the chair lane, and a little back from the desk. */
const STAND_SIDE = 0.52, STAND_BACK = 0.08;

/** The floor's amenities, columns and hub, every desk and each pod's sign end. */
function obstacles(p, P) {
  const cx = p.center.x, cz = p.center.z, S = p.pod, out = [];
  const long = Object.values(p.groups ?? {}).find((g) => g.long);
  for (const r of [...P.amenities, ...P.columns, P.hub]) out.push({ name: long && r === P.hub ? `hub:${long.id}` : r.name, x0: r.x0 + cx, x1: r.x1 + cx, z0: r.z0 + cz, z1: r.z1 + cz });
  const A = podAcross(S);
  for (const z of Object.values(p.zones ?? {})) {
    const [hw, hd] = z.axis === "z" ? [S.deskD / 2, S.deskW / 2] : [S.deskW / 2, S.deskD / 2];
    for (const dk of z.deskList) out.push({ name: `desk:${z.id}:${dk.slot}`, x0: dk.pos[0] - hw, x1: dk.pos[0] + hw, z0: dk.pos[1] - hd, z1: dk.pos[1] + hd });
    // the +along end: sign, snake plant and low cabinet across the whole pod width
    const a = toWorld(z.origin, z.ry, z.len - S.margin - S.sign, -A / 2), b = toWorld(z.origin, z.ry, z.len, A / 2);
    out.push({ name: `sign:${z.id}`, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[1], b[1]), z1: Math.max(a[1], b[1]) });
  }
  for (const g of Object.values(p.groups ?? {})) {
    const [x, z] = g.sign.pos, half = 0.42;                       // the sign is turned to the camera: a square is near enough
    out.push({ name: `sign:${g.id}`, x0: x - half, x1: x + half, z0: z - half, z1: z + half });
    if (g.table) { const r = g.rect, k = g.table.k * (TABLE.half - TABLE.top); out.push({ name: `table:${g.id}`, x0: r.x0 + k, x1: r.x1 - k, z0: r.z0 + k, z1: r.z1 - k }); }
  }
  return out;
}

/** The elevator doors: the centre inside the core, and the point just outside on the landing. */
const doors = (p, P) => P.doors.map((d) => { const z = (d.z0 + d.z1) / 2 + p.center.z, x = d.x + p.center.x; return { i: d.i, inside: [x - 0.45, z], outside: [x + 0.55, z] }; });

/** A loose row in front of the reception waiting sofas, facing the room, and more rows behind it. */
function waiting(p, P) {
  const cx = p.center.x, cz = p.center.z, w = P.waiting, out = [];
  for (let row = 0; row < 4; row++) {
    const z = w.z0 + cz - 0.55 - row * 0.5;
    for (let x = w.x0 + cx + 0.25 + (row % 2) * 0.25; x <= w.x1 + cx + 1.2; x += 0.55)
      out.push({ pos: [Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000], facing: Math.PI / 4 });
  }
  return out;
}

/**
 * What an idle agent may do. Kinds: printer, sink, coffee, fridge, vending, bar (pantry high-table stools), sofa, hub (the
 * long table's chairs), plant, window. via: the lane inside the amenity (between counter and high table, beside the
 * lounge's coffee table). facing: the seats' convention (dx = sin, dz = cos).
 */
function spots(p, P) {
  const cx = p.center.x, cz = p.center.z, out = [];
  const PI = Math.PI, L = -p.floor.w / 2, B = -p.floor.d / 2;
  const W = (/** @type {number[]} */ [x, z]) => [Math.round((x + cx) * 1000) / 1000, Math.round((z + cz) * 1000) / 1000];
  const add = (/** @type {string} */ id, /** @type {string} */ kind, /** @type {number[]} */ at, /** @type {number} */ facing, /** @type {{ front?: number[], via?: number[][], sit?: boolean, seatY?: number }} */ { front, via = [], sit = false, seatY } = {}) =>
    out.push({ id, kind, pos: W(at), facing, sit, ...(sit ? { seatY } : {}), front: W(front ?? at), via: via.map(W) });
  // printer corner (−x glass): stand at the copier's front (it faces +x), come in from the corner's open side
  const pr = P.printer;
  add("printer", "printer", [pr.x0 + 1.4, pr.z0 + 0.7], -PI / 2, { front: [pr.x1 + 0.35, pr.z0 + 0.7] });
  // pantry (−z glass, right corner): in at the gap between high table and fridge, then along the counter lane
  const pt = P.pantry, c0 = pt.x0 + 0.3, fx = pt.x1 - 1.85, tx = (pt.x0 + fx - 0.4) / 2, door = pt.x0 + 3.25, lane = pt.z0 + 1.38;
  const inPantry = (x) => ({ front: [door, pt.z1 + 0.35], via: [[door, lane], [x, lane]] });
  add("sink", "sink", [c0 + 0.5, pt.z0 + 1.05], PI, inPantry(c0 + 0.5));
  add("coffee", "coffee", [c0 + 1.3, pt.z0 + 1.05], PI, inPantry(c0 + 1.3));
  add("fridge", "fridge", [fx, pt.z0 + 1.2], PI, inPantry(fx));
  add("vending", "vending", [pt.x1 - 0.81, pt.z0 + 1.25], PI, inPantry(pt.x1 - 0.81));
  for (const u of [-0.6, 0.6]) add(`bar${u}`, "bar", [tx + u, pt.z0 + 2.95], PI, { front: [tx + u, pt.z1 + 0.35], sit: true, seatY: STOOL_SEAT_Y });
  // lounge sofa (faces +z): down the side of the coffee table, then onto the seat; the cat has the left cushion
  const lg = P.lounge, lc = (lg.x0 + lg.x1) / 2, side = lc + 0.95;
  for (const u of [0, 0.62]) add(`sofa${u}`, "sofa", [lc + u, lg.z0 + 1.08], 0, { front: [side, lg.z1 + 0.35], via: [[side, lg.z0 + 1.6], [lc + u, lg.z0 + 1.6]], sit: true, seatY: SOFA_SEAT_Y });
  // the hub's long table, unless a group has it: the +z row (faces −z) from the open side; of the −z row only the chair clear of the whiteboard
  const hb = P.hub, hx = (hb.x0 + hb.x1) / 2, hz = (hb.z0 + hb.z1) / 2;
  const free = !Object.values(p.groups ?? {}).some((g) => g.long);
  if (free) for (let i = 0; i < 4; i++) { const u = -1.2 + i * 0.8; add(`hub+${i}`, "hub", [hx + u, hz + 1.0], PI, { front: [hx + u, hb.z1 + 0.35], sit: true, seatY: CHAIR_SEAT_Y }); }
  if (free) add("hub-3", "hub", [hx + 1.2, hz - 0.7], 0, { front: [hx + 1.2, hb.z0 - 0.35], sit: true, seatY: CHAIR_SEAT_Y });
  // plants: monsteras on the window side (even back fillers), fiddle-leaf figs on the left glass (every third)
  P.backFill.forEach((r, i) => { if (i % 2 === 0) add(`plant-b${i}`, "plant", [(r.x0 + r.x1) / 2, r.z1 + 0.45], PI); });
  P.leftFill.forEach((r, i) => { if (i % 3 === 1) add(`plant-l${i}`, "plant", [L + 1.35, (r.z0 + r.z1) / 2], -PI / 2); });
  // windows: step into the gaps between the left-glass fillers / the window-side fillers and look out
  for (let i = 0; i + 1 < P.leftFill.length; i++) { const z = (P.leftFill[i].z1 + P.leftFill[i + 1].z0) / 2; add(`window-l${i}`, "window", [L + 0.55, z], -PI / 2, { front: [L + 1.3, z] }); }
  for (let i = 0; i + 1 < P.backFill.length; i++) {
    const x = (P.backFill[i].x1 + P.backFill[i + 1].x0) / 2;
    if (P.backFill[i + 1].x0 - P.backFill[i].x1 < 1.2) add(`window-b${i}`, "window", [x, B + 0.6], PI, { front: [x, B + 1.9] });
  }
  return out;
}

const plot = (p, P, which) => {
  const at = (r) => ({ x0: r.x0 + p.center.x, x1: r.x1 + p.center.x, z0: r.z0 + p.center.z, z1: r.z1 + p.center.z });
  // the near plot is walked up to from the office (−z), the meeting room from its door side (+z)
  return { box: at(modBox(P.plots[which], which)), plot: at(P.plots[which]), facing: which === "near" ? Math.PI : 0 };
};

/** Everything but the spaces that the shared code reads from a plan. */
export function places(p) {
  const P = planFloor(p.floor.w, p.floor.d);
  return {
    obstacles: obstacles(p, P), doors: doors(p, P), waiting: waiting(p, P), spots: spots(p, P),
    secretary: { ...secretarySpot(p), seatY: CHAIR_SEAT_Y },
    modSlots: { near: plot(p, P, "near"), meeting: plot(p, P, "meeting") },
  };
}
/** A desk's seat height and the point beside its chair (ry: the pod's yaw). */
export function deskStand(desk, ry) {
  const dx = Math.sin(desk.facing), dz = Math.cos(desk.facing);
  return { seatY: CHAIR_SEAT_Y, stand: [desk.chair[0] - Math.cos(ry) * STAND_SIDE - dx * STAND_BACK, desk.chair[1] + Math.sin(ry) * STAND_SIDE - dz * STAND_BACK] };
}
