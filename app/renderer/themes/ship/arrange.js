// @ts-check
// The spaceship's floor plan (pure): the work bay seen from +x +z, its left end fixed, a corridor along the middle. At the left the
// lounge, the secretary and the hologram; then the spaces; then the tail, which goes with the right end: sleeping pods, plants,
// kitchen, tanks, airlock. places.js decides which column a space gets; here it all becomes metres.
import { placeAll, PITCH, MARGIN, HEAD, TAIL } from "./places.js";
import { capsule, placeLength, TABLE } from "../shared/capsule.js";
import { MOD_BOX } from "../../scene/modbox.js";

/** @typedef {import("../../contracts/theme.d.ts").XZ} XZ */
/** @typedef {import("./places.js").At} At */

/** Depth of the bay, radius of its corners, the porthole grid (from the left corner on), metres. */
export const DEPTH = 12.8, CORNER = 2.6, PANEL = 4, PANEL_FROM = CORNER + 0.4;
/** Seat heights: chairs, sofas, stools. */
export const CHAIR_Y = 0.49, SOFA_Y = 0.49, STOOL_Y = 0.64;
/** Sofas: a seat cushion's width on the long one and on the side one, and how far before the middle people sit. */
export const SOFA = Object.freeze({ cushion: 1.26, side: 0.94, edge: 0.53 });
/** A space across the corridor's direction, from its middle: a tablet's centre, a chair, the lane behind the chairs, the edge, the sign. */
export const ROW = Object.freeze({ middle: 3.3, desk: 0.5, chair: 1.28, lane: 1.6, half: 1.8, sign: 2.16 });
const LEFT = -15, PI = Math.PI;
const r3 = (/** @type {number} */ v) => Math.round(v * 1000) / 1000;

/** Slot s is in column s >> 1; even slots look at the camera, odd ones face them. */
export const SLOTS = Object.freeze({ max: 24, step: 2, distance: (/** @type {number} */ a, /** @type {number} */ b) => Math.abs((a >> 1) - (b >> 1)) + (a % 2 === b % 2 ? 0 : 0.5) });

/** Groups: at most four tables, the longest for twelve. */
export const GROUPS = Object.freeze({ most: 4, seats: 12 });
/** Columns a table takes, and the name of its place beside the spaces' own. */
const tableCols = (/** @type {number} */ members) => Math.ceil((placeLength(members) - 2 * MARGIN) / PITCH), GROUP = "group ";
/** How wide the sign of a space is. */
export const signWidth = (/** @type {import("../../contracts/theme.d.ts").Rect} */ r) => Math.min(2.1, r.x1 - r.x0 - 0.3);

/** @type {import("../../contracts/theme.d.ts").Theme["arrange"]} */
export function arrange(needs, prev, opts) {
  const before = prev?.dealt.rooms ?? {}, cols = (/** @type {number} */ desks) => Math.ceil(desks / 2);
  const { at, pages: ids, length } = placeAll([...needs.map((n) => ({ id: n.id, cols: cols(n.desks), own: /** @type {At | undefined} */ (n.own), present: !!before[n.id] })),
    ...(opts.groups ?? []).map((g) => ({ id: GROUP + g.id, cols: tableCols(g.members), own: /** @type {At | undefined} */ (g.own), present: true, every: true }))], opts.away, { least: opts.minFloor?.w });
  const page = Math.max(0, Math.min(ids.length - 1, Math.floor(opts.page))), w = length(ids[page]);
  const L = opts.center.x + LEFT, oz = opts.center.z, right = L + w, X = right - TAIL, B = oz - DEPTH / 2, F = oz + DEPTH / 2;
  /** @type {import("../../contracts/theme.d.ts").Rect[]} */ const obstacles = [];
  const block = (/** @type {string} */ name, /** @type {number} */ x0, /** @type {number} */ x1, /** @type {number} */ z0, /** @type {number} */ z1) => { obstacles.push({ name, x0: r3(x0), x1: r3(x1), z0: r3(z0), z1: r3(z1) }); };
  const xz = (/** @type {number} */ x, /** @type {number} */ z) => /** @type {XZ} */ ([r3(x), r3(z)]);

  // the hull: walls at the far side and the left end, a low rim at the near side and the right end, rounded corners
  block("far", L, right, B, B + 0.4); block("near", L, right, F - 0.3, F); block("left", L, L + 0.4, B, F); block("right", right - 0.3, right, B, F);
  for (const [x, z] of [[L, B], [L, F - 0.9], [right - 0.9, B], [right - 0.9, F - 0.9]]) block("corner", x, x + 0.9, z, z + 0.9);

  /** @type {Record<string, import("../../contracts/theme.d.ts").ArrangedZone>} */ const zones = {};
  for (const n of needs) {
    const a = at[n.id];
    if (a.page !== ids[page]) continue;
    const x0 = L + HEAD + a.u * PITCH, x1 = x0 + a.cols * PITCH + 2 * MARGIN, z = oz + a.side * ROW.middle;
    const deskList = Array.from({ length: n.desks }, (_, slot) => {
      const x = x0 + MARGIN + PITCH * ((slot >> 1) + 0.5), d = slot % 2 ? 1 : -1;
      return { slot, pos: xz(x, z + d * ROW.desk), facing: d > 0 ? PI : 0, chair: xz(x, z + d * ROW.chair), seatY: CHAIR_Y, stand: xz(x + 0.44, z + d * (ROW.chair + 0.16)), approach: xz(x, z + d * ROW.lane) };
    });
    const rect = { x0: r3(x0), x1: r3(x1), z0: r3(z - ROW.half), z1: r3(z + ROW.half) }, sw = signWidth(rect), sx = x0 + 0.12 + sw / 2;
    zones[n.id] = { id: n.id, desks: n.desks, rect, deskList, sign: { pos: xz(sx, z + ROW.sign), facing: 0 }, own: a };
    block(`desk:${n.id}`, x0 + 0.3, x1 - 0.3, z - 0.95, z + 0.95);
    block(`sign:${n.id}`, sx - sw / 2, sx + sw / 2, z + ROW.sign - 0.1, z + ROW.sign + 0.1);
  }
  /** @type {Record<string, import("../../contracts/theme.d.ts").ArrangedGroup>} */ const groups = {};
  for (const g of opts.groups ?? []) {
    const a = at[GROUP + g.id]; if (!a) continue;
    delete at[GROUP + g.id];
    const x0 = L + HEAD + a.u * PITCH + 0.2, x1 = x0 + placeLength(g.members), z = oz + a.side * ROW.middle - 0.1;
    const rect = { x0: r3(x0), x1: r3(x1), z0: r3(z - TABLE.half), z1: r3(z + TABLE.half) }, sw = signWidth(rect), sx = x0 + sw / 2, table = capsule(g.members, { x: x0 + TABLE.half, z, seatY: CHAIR_Y });
    groups[g.id] = { id: g.id, rect, sign: { pos: xz(sx, oz + a.side * ROW.middle + ROW.sign), facing: 0 }, seats: table.seats, table, own: a };
    block(`table:${g.id}`, x0 + TABLE.half - TABLE.top, x1 - TABLE.half + TABLE.top, z - TABLE.top, z + TABLE.top);
    block(`sign:${g.id}`, sx - sw / 2, sx + sw / 2, oz + a.side * ROW.middle + ROW.sign - 0.1, oz + a.side * ROW.middle + ROW.sign + 0.1);
  }

  const slot = (/** @type {string} */ name, /** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ facing) => {
    const box = { x0: r3(x - MOD_BOX.w / 2), x1: r3(x + MOD_BOX.w / 2), z0: r3(z - MOD_BOX.d / 2), z1: r3(z + MOD_BOX.d / 2) };
    block(name, box.x0, box.x1, box.z0, box.z1); return { box, plot: box, facing };
  };
  const modSlots = { meeting: slot("pods", X + 2.0, oz - 4.3, 0), near: slot("plants", X + 2.8, oz + 4.1, PI) };
  // furniture; `own` tells the shell where (its own numbers, nobody else reads them)
  const kitchen = X + 6.2, sofa = L + 4.6, coffee = { x: L + 4.7, z: oz - 2.9 };
  block("sofa", sofa - 2.2, sofa + 2.2, B + 0.9, B + 1.9); block("side sofa", L + 1.4, L + 2.45, oz - 4.1, oz - 1.6); block("coffee table", coffee.x - 0.85, coffee.x + 0.85, coffee.z - 0.45, coffee.z + 0.45);
  block("hologram", L + 2.25, L + 3.75, oz + 1.75, oz + 3.25); block("desk", L + 5.7, L + 7.3, oz + 4.0, oz + 5.6);
  block("counter", kitchen - 2, kitchen + 2.9, B + 0.2, B + 1.1); block("island", kitchen - 1.45, kitchen + 1.45, oz - 3.3, oz - 2.4); block("tanks", X + 5.4, X + 6.05, oz + 3.0, oz + 5.7); block("cargo", X + 7.0, X + 8.95, F - 1.55, F - 0.6);

  /** @type {import("../../contracts/theme.d.ts").Spot[]} */ const spots = [];
  const stand = (/** @type {string} */ id, /** @type {string} */ kind, /** @type {XZ} */ pos, /** @type {number} */ facing, front = pos) => { spots.push({ id, kind, pos, facing, sit: false, front, via: [] }); };
  const sit = (/** @type {string} */ id, /** @type {string} */ kind, /** @type {XZ} */ pos, /** @type {number} */ facing, /** @type {number} */ seatY, /** @type {XZ} */ front) => { spots.push({ id, kind, pos, facing, sit: true, seatY, front, via: [] }); };
  // on the front edge of a cushion, in its middle: the paper legs hang down before the sofa (further in they would be inside it)
  for (const u of [-1, 0, 1]) sit(`sofa${u}`, "sofa", xz(sofa + u * SOFA.cushion, B + 1.4 + SOFA.edge), 0, SOFA_Y, xz(sofa + u * SOFA.cushion, B + 2.25));
  sit("side sofa", "sofa", xz(L + 1.95 + SOFA.edge, oz - 2.85 + SOFA.side / 2), PI / 2, SOFA_Y, xz(L + 2.8, oz - 2.85 + SOFA.side / 2));
  for (const u of [-1.1, 0, 1.1]) sit(`stool${u}`, "bar", xz(kitchen + u, oz - 1.95), PI, STOOL_Y, xz(kitchen + u, oz - 1.35));
  stand("counter", "coffee", xz(kitchen - 0.9, B + 1.5), PI);
  // the second side porthole is behind the pods on the shortest ship: then one more place at the big one
  const sides = [1, 2].filter((i) => L + PANEL_FROM + PANEL * (i + 0.5) < X - 0.4);
  for (const z of sides.length < 2 ? [-0.5, 0.7, 1.9] : [-0.5, 0.7]) stand(`end${z}`, "window", xz(L + 0.9, oz + z), -PI / 2);
  for (const i of sides) stand(`side${i}`, "window", xz(L + PANEL_FROM + PANEL * (i + 0.5), B + 0.85), PI);
  stand("plants", "plant", xz(X + 0.45, oz + 4.1), PI / 2);

  // how far off the camera starts: a short ship is nearly as deep as it is long, so it needs more than its length
  const far = Math.max(w * 1.02, 15.5 + w * 0.55);
  return {
    floor: { w, d: DEPTH }, center: { x: r3(L + w / 2), z: oz }, page, pages: ids.length, zones, groups, places: at, obstacles, modSlots, spots,
    doors: [{ i: 0, inside: xz(right - 0.1, oz), outside: xz(right - 1.9, oz) }],
    waiting: Array.from({ length: 24 }, (_, i) => ({ pos: xz(right - 2.6 - 0.65 * (i % 8), oz + 1.0 + 0.6 * Math.floor(i / 8)), facing: PI / 4 })),
    secretary: { pos: xz(L + 5.9, oz + 4.1), facing: PI / 4, seatY: CHAIR_Y, stand: xz(L + 6.5, oz + 3.45) },
    scale: { size: 26, shadow: w / 2 + 1, minDistance: 9, maxDistance: 110, closeUp: 40, home: { position: [L + w / 2 + 0.7 + far * 0.66, far * 0.68, oz + far * 0.98], target: [L + w / 2 + 1.3, 0.6, oz + 0.4] } },
    own: { left: L, right, tail: X, kitchen, sofa, coffee },
  };
}
