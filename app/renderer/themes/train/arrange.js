// @ts-check
// The sea train's floor plan (pure), seen from +x +z; its left end is fixed. In the first carriage, from the left: the door, the luggage
// rack, the dining corner, the souvenir counter; then the spaces. Later carriages hold spaces, salons for groups and things to look at.
// Everything stands at the far side; at the near window is one row of seats. places.js decides who is where, here it becomes metres.
import { placeAll, deskUnits, salonUnits, sofaSeats, UNIT, END, JOINT, FIRST, room } from "./places.js";
import { MOD_BOX } from "../../scene/modbox.js";

/** @typedef {import("../../contracts/theme.d.ts").XZ} XZ */
/** @typedef {import("./places.js").At} At */

/** Depth of the train; from its middle: the inner side of the far and of the near wall. */
export const DEPTH = 5.7, FAR = -2.75, NEAR = 2.6;
/** From the left end: the rack, the dining corner, the counter (its middle), the first space. The aisle's middle in the doorways. */
export const RACK = 1.35, DINING = 5.25, SHOP = 10.62, HEAD = 12.9, AISLE = 0.25;
export const SEAT_Y = 0.5;
/** A bench's front edge from the left end of its table's place, and the table's middle; tables follow one another every 3 m. */
export const TABLE = Object.freeze({ pitch: 3, left: 0.7, right: 2.3, middle: 1.5, half: 1.3, wide: 0.9, narrow: 0.52, rows: [-2.1, -1.05] });
export const SIGN = Object.freeze({ z: -0.47, wide: 1.2, half: 1.0, tall: 0.68, group: 1.6, groupZ: -0.6 });
/** How wide the ways out of the row are: the gap between the two tables of a long salon. */
const GAP = 0.9, LEFT = -12, PI = Math.PI;
const r3 = (/** @type {number} */ v) => Math.round(v * 1000) / 1000;

/** Slots s, s ^ 1 share a bench; s >> 2 is the table. */
export const SLOTS = Object.freeze({ max: 20, step: 1, distance: (/** @type {number} */ a, /** @type {number} */ b) => Math.abs((a >> 2) - (b >> 2)) * 4 + (a >> 1 === b >> 1 ? 0 : 1) + (a % 2 === b % 2 ? 0 : 0.5) });
export const GROUPS = Object.freeze({ most: 4, seats: 12 });
const GROUP = "group ";
/** What stands in the free ends of the carriages after the first, in units, by carriage. */
const WIDE = Object.freeze({ bookcase: 8, gramophone: 5, piano: 9, plant: 4 });
/** @type {readonly (keyof typeof WIDE)[][]} */ const THINGS = [[], ["piano", "gramophone", "bookcase", "plant"], ["bookcase", "plant", "gramophone", "piano"]];

/** Changes with the carriages and with where they are, and with nothing else. */
export const shellKey = (/** @type {any} */ p) => JSON.stringify([p.center, p.own.cars]);

/** @type {import("../../contracts/theme.d.ts").Theme["arrange"]} */
export function arrange(needs, prev, opts) {
  const before = prev?.dealt.rooms ?? {}, talk = opts.groups ?? [];
  const { at, pages: ids, length } = placeAll([...needs.map((n) => ({ id: n.id, n: deskUnits(n.desks), own: /** @type {At | undefined} */ (n.own), present: !!before[n.id] })),
    ...talk.map((g) => ({ id: GROUP + g.id, n: salonUnits(g.members), own: /** @type {At | undefined} */ (g.own), present: true, every: true }))], opts.away, { least: opts.minFloor?.w });
  const page = Math.max(0, Math.min(ids.length - 1, Math.floor(opts.page))), L = opts.center.x + LEFT, oz = opts.center.z;
  /** @type {{ x0: number, x1: number }[]} */ const cars = [];
  for (const l of length(ids[page])) { const x0 = cars.length ? cars[cars.length - 1].x1 + JOINT : L; cars.push({ x0: r3(x0), x1: r3(x0 + l) }); }
  const w = r3(cars[cars.length - 1].x1 - L), right = L + w;
  /** The x of a carriage's unit. */
  const X = (/** @type {number} */ car, /** @type {number} */ u) => (car ? cars[car].x0 + END : L + HEAD) + u * UNIT;
  const xz = (/** @type {number} */ x, /** @type {number} */ z) => /** @type {XZ} */ ([r3(x), r3(oz + z)]);
  /** @type {import("../../contracts/theme.d.ts").Rect[]} */ const obstacles = [];
  const rect = (/** @type {number} */ x0, /** @type {number} */ x1, /** @type {number} */ z0, /** @type {number} */ z1) => ({ x0: r3(x0), x1: r3(x1), z0: r3(oz + z0), z1: r3(oz + z1) });
  const block = (/** @type {string} */ name, /** @type {number} */ x0, /** @type {number} */ x1, /** @type {number} */ z0, /** @type {number} */ z1) => { obstacles.push({ name, ...rect(x0, x1, z0, z1) }); };

  // walls, and at both ends of every carriage a partition with a doorway; between two carriages the gangway
  block("far", L, right, -DEPTH / 2, FAR); block("near", L, right, NEAR, DEPTH / 2);
  for (const { x0, x1 } of cars) for (const [a, b] of [[x0, x0 + 0.15], [x1 - 0.15, x1]]) { block("end", a, b, FAR, AISLE - 0.7); block("end", a, b, AISLE + 0.7, NEAR); }
  cars.slice(1).forEach(({ x0 }) => { block("gangway", x0 - JOINT, x0, FAR, AISLE - 0.7); block("gangway", x0 - JOINT, x0, AISLE + 0.7, NEAR); });

  /** @type {Record<string, import("../../contracts/theme.d.ts").ArrangedZone>} */ const zones = {};
  for (const n of needs) {
    const a = at[n.id]; if (a.page !== ids[page]) continue;
    const x0 = X(a.car, a.u), half = n.desks <= 2, count = half ? 1 : Math.ceil(n.desks / 4);
    const deskList = Array.from({ length: n.desks }, (_, slot) => {
      const f = slot & 2 ? -1 : 1, x = x0 + (slot >> 2) * TABLE.pitch + (f > 0 ? TABLE.left : TABLE.right), z = TABLE.rows[slot & 1];
      return { slot, pos: xz(x + f * 0.62, z), facing: f * PI / 2, chair: xz(x, z), seatY: SEAT_Y, stand: xz(x + f * 0.2, z), approach: xz(x + f * 0.14, -0.2) };
    });
    const tables = Array.from({ length: count }, (_, i) => ({ x: r3(x0 + i * TABLE.pitch + (half ? TABLE.half : TABLE.middle)), wide: half ? TABLE.narrow : TABLE.wide }));
    const sw = half ? SIGN.half : SIGN.wide, sx = half ? x0 + 1.47 : tables[0].x;
    zones[n.id] = { id: n.id, desks: n.desks, rect: rect(x0, x0 + a.n * UNIT, FAR, -0.35), deskList, tables, sign: { pos: xz(sx, SIGN.z), facing: 0 }, own: a };
    for (const t of tables) block(`table:${n.id}`, t.x - t.wide / 2, t.x + t.wide / 2, FAR, -0.55);
    block(`sign:${n.id}`, sx - sw / 2, sx + sw / 2, SIGN.z - 0.06, SIGN.z + 0.06);
  }

  /** @type {Record<string, import("../../contracts/theme.d.ts").ArrangedGroup>} */ const groups = {};
  for (const g of talk) {
    const a = at[GROUP + g.id]; if (!a) continue;
    delete at[GROUP + g.id];
    // the sofa at the windows, an armchair at each end of the table; one gets in between armchair and sofa, and in a long one also in the middle
    const row = sofaSeats(g.members), x0 = X(a.car, a.u), s0 = x0 + 1.3, s1 = s0 + row * 0.8, mid = (s0 + s1) / 2, two = row >= 6, ways = [s0 - 0.12, ...(two ? [mid] : []), s1 + 0.12];
    const chair = (/** @type {number} */ x, /** @type {number} */ f) => ({ chair: xz(x, -1.22), facing: f * PI / 2, seatY: SEAT_Y, stand: xz(x + f * 0.1, -1.22), approach: xz(x + f * 0.2, -0.3) });
    const sofa = Array.from({ length: row }, (_, i) => { const x = s0 + (i + 0.5) * 0.8, way = ways.reduce((b, c) => (Math.abs(c - x) < Math.abs(b - x) ? c : b)); return { chair: xz(x, -2.1), facing: 0, seatY: SEAT_Y, stand: xz(x, -1.98), approach: xz(way, -1.9) }; });
    const tables = (two ? [[s0 + 0.1, mid - GAP / 2], [mid + GAP / 2, s1 - 0.1]] : [[s0 + 0.1, s1 - 0.1]]).map(([p, q]) => ({ x0: r3(p), x1: r3(q) })), sx = (tables[0].x0 + tables[0].x1) / 2, sw = Math.min(SIGN.group, tables[0].x1 - tables[0].x0);
    groups[g.id] = { id: g.id, rect: rect(x0, x0 + a.n * UNIT, FAR, -0.4), sign: { pos: xz(sx, SIGN.groupZ), facing: 0 }, signWide: r3(sw), seats: [chair(x0 + 0.75, 1), chair(s1 + 0.55, -1), ...sofa], tables, sofa: { x0: r3(s0), x1: r3(s1), row }, own: a };
    for (const t of tables) block(`salon:${g.id}`, t.x0, t.x1, -1.55, -0.95);
    block(`sign:${g.id}`, sx - sw / 2, sx + sw / 2, SIGN.groupZ - 0.06, SIGN.groupZ + 0.06);
    block(`armchair:${g.id}`, x0 + 0.2, x0 + 0.75, -1.57, -0.87); block(`armchair:${g.id}`, s1 + 0.55, s1 + 1.1, -1.57, -0.87);
  }

  // in the free ends of the later carriages, evenly spread
  /** @type {{ kind: string, x0: number, x1: number }[]} */ const decor = [];
  cars.forEach((c, car) => {
    if (!car) return;
    const taken = [...Object.values(zones), ...Object.values(groups)].map((z) => /** @type {At} */ (z.own)).filter((a) => a.car === car).sort((a, b) => a.u - b.u), things = [...THINGS[car]]; let from = 0;
    for (const { u, n } of [...taken, { u: room(c.x1 - c.x0) + 1, n: 0 }]) {
      const free = u - 1 - from, here = []; let used = 0;
      for (const k of [...things]) if (used + WIDE[k] + here.length <= free) { here.push(k); used += WIDE[k]; things.splice(things.indexOf(k), 1); }
      const space = (free - used) / (here.length + 1); let x = from + space;
      for (const k of here) { decor.push({ kind: k, x0: r3(X(car, x)), x1: r3(X(car, x + WIDE[k])) }); block("decor", X(car, x), X(car, x + WIDE[k]), FAR, k === "piano" ? -1.35 : -2.0); x += WIDE[k] + space; }
      from = u + n + 1;
    }
  });

  const slot = (/** @type {string} */ name, /** @type {number} */ x0, /** @type {number} */ wide, /** @type {number} */ deep, /** @type {number} */ facing) => {
    const box = rect(x0, x0 + wide, FAR + 0.02, FAR + 0.02 + deep); obstacles.push({ name, ...box }); return { box, plot: box, facing };
  };
  const modSlots = { meeting: slot("rack", L + RACK, MOD_BOX.d, MOD_BOX.w, PI / 2), near: slot("dining", L + DINING, MOD_BOX.w, MOD_BOX.d, 0) };
  block("counter", L + SHOP - 1.55, L + SHOP + 1.55, -1.55, -0.85); block("shelves", L + SHOP - 1.55, L + SHOP - 0.75, FAR, FAR + 0.5); block("shelves", L + SHOP + 0.8, L + SHOP + 1.6, FAR, FAR + 0.5); block("postcards", L + 12.3, L + 12.75, -1.2, -0.75);

  // the row at the near window; in every third gap is a little table, the seats beside it are reached from their other side
  /** @type {number[]} */ const view = []; /** @type {number[]} */ const small = []; /** @type {number[]} */ const side = [];
  cars.forEach(({ x0, x1 }, car) => { let i = 0; for (let x = car ? x0 + 1.1 : L + HEAD + 0.5; x < x1 - 1.6; x += 1.35, i++) { if (i && i % 3 === 0) small.push(r3(x - 0.675)); view.push(r3(x)); side.push(i % 3 ? -0.675 : 0.675); } });
  for (const x of view) block("view", x - 0.36, x + 0.36, 1.2, 1.74); for (const x of small) block("little table", x - 0.17, x + 0.17, 1.93, 2.27);
  /** @type {import("../../contracts/theme.d.ts").Spot[]} */
  const spots = view.map((x, i) => ({ id: `view${i}`, kind: "sofa", pos: xz(x, 1.78), facing: 0, sit: true, seatY: SEAT_Y, front: xz(x + side[i], 0.7), via: [xz(x + side[i], 2.0)] }));

  // the first view: one carriage from nearer and more from the side, a long train nearly from the front
  const one = cars.length < 2, dist = one ? 32 : 12 + w * 1.09, az = one ? 0.42 : 0.2, el = one ? 0.42 : 0.5, target = /** @type {[number, number, number]} */ ([L + w / 2 + (one ? 0.9 : 0.7), 0.9, oz]);
  return {
    floor: { w, d: DEPTH }, center: { x: r3(L + w / 2), z: oz }, page, pages: ids.length, zones, groups, places: at, obstacles, modSlots, spots,
    doors: [{ i: 0, inside: xz(L + 0.1, AISLE), outside: xz(L + 0.8, 0.6) }],
    waiting: Array.from({ length: 14 }, (_, i) => ({ pos: xz(L + 5 + i * 0.55, 2.2), facing: 0.4 })),
    secretary: { pos: xz(L + SHOP, -2.02), facing: 0, seatY: SEAT_Y, stand: xz(L + SHOP + 0.75, -1.95) },
    scale: { size: 26, shadow: w / 2 + 3, minDistance: 5, maxDistance: 120, closeUp: 26, home: { position: [target[0] + dist * Math.sin(az) * Math.cos(el), target[1] + dist * Math.sin(el), oz + dist * Math.cos(az) * Math.cos(el)], target } },
    own: { left: L, right, cars, view, small, decor },
  };
}
