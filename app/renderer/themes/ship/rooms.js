// What stands in the bay beside the desks: the lounge, the secretary's desk, the kitchen, the cargo, and what fills the two mod places
// while no mod is there: sleeping pods and plants. All still (kit.js bake).
import { basic, bx, cy, ic, rod, decal, toonMat, outlineMaterial } from "../../scene/style.js";
import { makeLeafKit, monstera, fiddleFig, snakePlant } from "../shared/plants.js";
import { C, COOL, add, group, rrect, upright, sector, slab, flat, chair, line } from "./kit.js";
import { DEPTH as D, SOFA, SOFA_Y } from "./arrange.js";

const PI = Math.PI, R = () => globalThis.THREE;

/** n seat cushions, each cw wide, with a back cushion behind it; the back along −z. pillows: [x, colour, turn]. */
function sofa(g, x, z, n, cw, ry, pillows) {
  const s = group(g, x, 0, z, ry), len = n * cw + 0.62;
  slab(s, len - 0.4, 0.1, 0.8, 0.3, C.grey, 0, 0, -0.03, 0); slab(s, len, 0.21, 1.0, 0.3, C.white, 0, 0.1, 0); slab(s, len, 0.56, 0.26, 0.13, C.white, 0, 0.28, -0.4);
  for (const k of [-1, 1]) slab(s, 0.29, 0.38, 0.96, 0.14, C.white, k * (len / 2 - 0.15), 0.28, 0);
  for (let i = 0; i < n; i++) {
    const cx = (i - (n - 1) / 2) * cw;
    slab(s, cw - 0.04, 0.19, 0.75, 0.1, C.white, cx, SOFA_Y - 0.19, 0.14, 0.01);
    const back = group(s, cx, SOFA_Y + 0.23, -0.2); back.rotation.x = -0.14; pillow(back, cw - 0.05, 0.46, 0.24, C.sofa, 0.03);
  }
  for (const [px, color, turn] of pillows) {
    const p = group(s, px, SOFA_Y + 0.2, 0.03, turn); p.rotation.order = "YXZ"; p.rotation.x = -0.32; p.rotation.z = turn * 0.4;
    pillow(p, 0.42, 0.42, 0.17, color, 0.07); add(p, puff(0.42, 0.42, 0.17, 0.07, 0.014, 0.17), C.white);
  }
}
/** A stuffed cushion standing in XY around the origin: thick in the middle, thin at the seam, its sides drawn in by `pinch` between the corners. */
function pillow(p, w, h, t, color, pinch) { add(add(p, puff(w, h, t, pinch), color), puff(w, h, t, pinch, 0.012), outlineMaterial()); }
/** Its shape, grown by q; band < 1: only the middle strip of that share of the width, hardly taller, so that it lies on the cloth up to the seam. */
function puff(w, h, t, pinch, q = 0, band = 1) {
  const N = 12, pos = [], uv = [], index = [], row = N + 1;
  for (const side of [1, -1]) for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const u = (i / N * 2 - 1) * band, v = j / N * 2 - 1, fat = Math.sqrt((1 - u ** 4) * (1 - v ** 4));
    pos.push(u * (w / 2 + q) * (1 - pinch * (1 - v * v)), v * (h / 2 + (band < 1 ? q * 0.3 : q)) * (1 - pinch * (1 - u * u)), side * (0.012 + q + fat * (t / 2 - 0.012))); uv.push(i / N, j / N);
  }
  const quad = (a, b, c, d) => index.push(a, b, c, a, c, d);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * row + i, o = row * row; quad(a, a + 1, a + row + 1, a + row); quad(o + a, o + a + row, o + a + row + 1, o + a + 1); }
  // the seam all round, between the two faces
  const rim = [...Array(N).keys()].flatMap((i) => [[i, i + 1], [i * row + N, (i + 1) * row + N], [N * row + i + 1, N * row + i], [(i + 1) * row, i * row]]);
  for (const [a, b] of rim) quad(a, a + row * row, b + row * row, b);
  const geo = new (R().BufferGeometry)(); geo.setAttribute("position", new (R().Float32BufferAttribute)(pos, 3)); geo.setAttribute("uv", new (R().Float32BufferAttribute)(uv, 2)); geo.setIndex(index); geo.computeVertexNormals(); return geo;
}
export function lounge(g, plan) {
  const { left: L, sofa: x, coffee } = plan.own, B = plan.center.z - D / 2;
  flat(g, rrect(5.2, 3.2, 1.2), decal(toonMat({ color: 0x8eaad4 })), L + 4.7, 0.008, plan.center.z - 3.1).name = "floor";
  const end = SOFA.cushion * 1.5 - 0.23;   // pillows in the corners: nobody sits on one, and whoever sits there does not hide it
  sofa(g, x, B + 1.4, 3, SOFA.cushion, 0, [[-end, C.orange, 0.3], [end, C.blue, -0.3]]);
  sofa(g, L + 1.95, plan.center.z - 2.85, 2, SOFA.side, PI / 2, [[SOFA.side * 0.72, C.orange, -0.2]]);
  slab(g, 1.7, 0.1, 0.95, 0.46, C.white, coffee.x, 0.36, coffee.z); cy(g, 0.14, 0.34, 0.36, C.white, coffee.x, 0, coffee.z, 0.012);
}
export function secretaryDesk(g, plan) {
  const { pos: [x, z], facing } = plan.secretary;
  upright(g, (q) => sector(0.85 - q, 1.45 + q, -1.75 - q, 0.18 + q), 0.74, C.white, x, 0, z, 0.016, 16);
  upright(g, () => sector(0.9, 1.4, -1.7, 0.13), 0.012, C.shell2, x, 0.742, z, 0, 16);
  chair(g, x, z, facing, C.orange);
}
export function kitchen(g, plan) {
  const x = plan.own.kitchen, z = plan.center.z, B = z - D / 2 + 0.65, front = B + 0.4, top = 0.96;
  // the counter: four cupboards with handles under a blue top
  slab(g, 4.0, 0.9, 0.8, 0.1, C.white, x, 0, B); slab(g, 4.0, 0.06, 0.86, 0.12, C.blue, x, 0.9, B); bx(g, 3.8, 0.1, 0.02, C.dark, x, 0, front);
  for (const u of [-1, 0, 1]) bx(g, 0.014, 0.74, 0.012, C.seam, x + u * 0.97, 0.12, front);
  for (const u of [-1.45, -0.48, 0.48, 1.45]) bx(g, 0.34, 0.035, 0.04, C.grey, x + u, 0.74, front + 0.015);
  fridge(g, x + 2.45, B); microwave(g, x - 1.55, top, B - 0.05); coffeeMachine(g, x - 0.8, top, B - 0.02); sink(g, x + 0.95, top, B);
  mug(g, x - 0.2, top, B + 0.16, C.white); mug(g, x + 0.04, top, B + 0.06, C.orange); mug(g, x + 0.2, top, B + 0.22, C.blue);
  // the island with a bowl of fruit, and three stools
  slab(g, 2.9, 0.1, 0.95, 0.46, C.white, x, 0.86, z - 2.85); cy(g, 0.3, 0.5, 0.86, C.shell2, x, 0, z - 2.85, 0.014, 28);
  cy(g, 0.3, 0.14, 0.13, C.blue, x + 0.7, top, z - 2.9, 0.012, 24);
  for (const [u, v, h, c] of [[-0.11, 0.05, 0.15, C.orange], [0.1, 0.08, 0.15, 0xc9483c], [0.02, -0.11, 0.15, 0x86a84e], [0, 0.01, 0.26, C.orange]]) ic(g, 0.1, c, x + 0.7 + u, top + h, z - 2.9 + v, 0.01);
  for (const u of [-1.1, 0, 1.1]) { cy(g, 0.05, 0.05, 0.56, C.grey, x + u, 0, z - 1.95, 0.01); cy(g, 0.26, 0.2, 0.1, u ? C.orange : C.blue, x + u, 0.54, z - 1.95, 0.012, 24); cy(g, 0.22, 0.24, 0.04, C.white, x + u, 0, z - 1.95, 0.01, 24); }
}
/** A round-shouldered fridge of the fifties: freezer door above, large door below, chrome handles. */
function fridge(g, x, z) {
  const f = z + 0.4;
  slab(g, 0.86, 0.08, 0.7, 0.08, C.dark, x, 0, z, 0); slab(g, 0.9, 1.8, 0.8, 0.14, C.orange, x, 0.08, z);
  for (const [y, h] of [[0.14, 1.1], [1.3, 0.5]]) { const d = upright(g, (q) => rrect(0.78 + 2 * q, h + 2 * q, 0.1 + q), 0.05, C.orange, x, y + h / 2, f, 0.01, 6); d.rotation.x = 0; }
  for (const [y, h] of [[0.72, 0.4], [1.4, 0.26]]) { bx(g, 0.045, h, 0.05, C.white, x - 0.29, y, f + 0.09, 0.008); for (const k of [0.04, h - 0.08]) bx(g, 0.04, 0.04, 0.06, C.grey, x - 0.29, y + k, f + 0.05); }
  bx(g, 0.2, 0.05, 0.015, C.white, x + 0.18, 1.6, f + 0.05);
}
function microwave(g, x, y, z) {
  bx(g, 0.66, 0.38, 0.42, C.white, x, y + 0.02, z, 0.012); bx(g, 0.42, 0.26, 0.015, C.dark, x - 0.08, y + 0.08, z + 0.212); bx(g, 0.34, 0.18, 0.012, 0x46506a, x - 0.08, y + 0.12, z + 0.222);
  bx(g, 0.11, 0.05, 0.012, basic(0x8ff0c8), x + 0.24, y + 0.29, z + 0.214); for (let i = 0; i < 6; i++) bx(g, 0.035, 0.03, 0.012, C.grey, x + 0.215 + (i % 2) * 0.05, y + 0.1 + (i >> 1) * 0.055, z + 0.214);
}
/** Back, overhanging head with two spouts, drip tray and a cup under them. */
function coffeeMachine(g, x, y, z) {
  slab(g, 0.52, 0.07, 0.5, 0.05, C.dark, x, y, z, 0.01); slab(g, 0.52, 0.5, 0.2, 0.05, C.orange, x, y + 0.07, z - 0.15, 0.01); slab(g, 0.52, 0.2, 0.46, 0.05, C.orange, x, y + 0.42, z - 0.02, 0.012);
  slab(g, 0.4, 0.05, 0.3, 0.04, C.grey, x, y + 0.62, z - 0.05, 0.008); bx(g, 0.4, 0.015, 0.22, C.grey, x, y + 0.07, z + 0.08);
  for (const u of [-0.05, 0.05]) cy(g, 0.018, 0.014, 0.08, C.grey, x + u, y + 0.35, z + 0.1, 0, 10);
  mug(g, x, y + 0.085, z + 0.1, C.white); bx(g, 0.1, 0.045, 0.012, basic(0xffd08a), x - 0.12, y + 0.5, z + 0.213); for (const u of [0.04, 0.12, 0.2]) bx(g, 0.04, 0.04, 0.02, C.white, x + u, y + 0.5, z + 0.212);
}
function sink(g, x, y, z) {
  slab(g, 0.86, 0.012, 0.52, 0.1, C.grey, x, y, z + 0.02, 0); slab(g, 0.74, 0.006, 0.4, 0.08, C.dark, x, y + 0.012, z + 0.04, 0);
  rod(g, [x, y, z - 0.27], [x, y + 0.36, z - 0.27], 0.028, C.white, 0.008); rod(g, [x, y + 0.35, z - 0.28], [x, y + 0.35, z - 0.02], 0.024, C.white, 0.008); rod(g, [x, y + 0.36, z - 0.03], [x, y + 0.26, z - 0.03], 0.024, C.white, 0.008); cy(g, 0.03, 0.03, 0.07, C.orange, x + 0.14, y, z - 0.27, 0.006, 12);
}
function mug(g, x, y, z, color) {
  cy(g, 0.075, 0.062, 0.13, color, x, y, z, 0.008, 16); cy(g, 0.06, 0.06, 0.004, 0x5a3a28, x, y + 0.13, z, 0, 16);
  bx(g, 0.05, 0.018, 0.02, color, x + 0.09, y + 0.09, z); bx(g, 0.05, 0.018, 0.02, color, x + 0.09, y + 0.035, z); bx(g, 0.018, 0.073, 0.02, color, x + 0.112, y + 0.035, z);
}
/** What came on board, beside the tanks: two crates, a hand cart with a tool box, an extinguisher. */
export function cargo(g, plan) {
  const X = plan.own.tail, F = plan.center.z + D / 2;
  crate(g, X + 8.45, 0, F - 1.05, 0.92, 0.66, 0.78, C.white, C.orange); crate(g, X + 8.4, 0.68, F - 1.05, 0.7, 0.5, 0.62, C.orange, C.white);
  cart(g, X + 7.42, F - 1.05);
}
/** A cargo box: dark corner posts, a strap over it, a handle and a label with an arrow pointing up. */
function crate(g, x, y, z, w, h, d, color, accent) {
  bx(g, w, h, d, color, x, y + 0.02, z, 0.014); const f = z + d / 2, e = x + w / 2;
  for (const a of [-1, 1]) for (const b of [-1, 1]) bx(g, 0.1, h + 0.03, 0.1, C.dark, x + a * (w / 2 - 0.03), y + 0.01, z + b * (d / 2 - 0.03));
  bx(g, 0.1, h + 0.025, d + 0.044, accent, x - w * 0.22, y + 0.02, z); bx(g, 0.14, 0.07, d * 0.1, C.grey, x - w * 0.22, y + h + 0.03, z + d * 0.25);
  const lx = x + w * 0.17; bx(g, w * 0.36, h * 0.52, 0.012, 0xf2ead8, lx, y + h * 0.24, f + 0.004);
  bx(g, 0.035, h * 0.24, 0.012, C.dark, lx, y + h * 0.32, f + 0.012); for (const s of [-1, 1]) { const a = bx(g, 0.032, h * 0.2, 0.012, C.dark, lx + s * 0.04, y + h * 0.48, f + 0.012); a.rotation.z = s * 0.75; }
  bx(g, 0.03, 0.05, d * 0.36, C.dark, e + 0.026, y + h * 0.66, z, 0.006);
}
/** A flat hand cart with a push bar; on it a tool box and a fire extinguisher. */
function cart(g, x, z) {
  slab(g, 0.86, 0.07, 0.62, 0.08, C.blue, x, 0.17, z, 0.012);
  for (const a of [-0.3, 0.3]) for (const b of [-0.24, 0.24]) { const w = cy(g, 0.085, 0.085, 0.06, C.dark, x + a, 0.085, z + b, 0.006, 16); w.rotation.x = PI / 2; }
  for (const b of [-0.24, 0.24]) rod(g, [x - 0.38, 0.22, z + b], [x - 0.44, 0.98, z + b], 0.022, C.grey, 0.008);
  rod(g, [x - 0.44, 0.98, z - 0.26], [x - 0.44, 0.98, z + 0.26], 0.028, C.orange, 0.008);
  bx(g, 0.42, 0.22, 0.26, C.orange, x - 0.08, 0.24, z + 0.12, 0.012); bx(g, 0.43, 0.03, 0.27, C.dark, x - 0.08, 0.38, z + 0.12); bx(g, 0.07, 0.07, 0.02, C.grey, x - 0.08, 0.35, z + 0.255);
  for (const s of [-0.1, 0.1]) bx(g, 0.025, 0.09, 0.03, C.dark, x - 0.08 + s, 0.46, z + 0.12); bx(g, 0.24, 0.03, 0.04, C.dark, x - 0.08, 0.54, z + 0.12, 0.006);
  cy(g, 0.09, 0.1, 0.42, 0xc9483c, x + 0.28, 0.24, z - 0.1, 0.01, 18); cy(g, 0.045, 0.085, 0.07, 0xc9483c, x + 0.28, 0.66, z - 0.1, 0.008, 18); cy(g, 0.03, 0.03, 0.05, C.dark, x + 0.28, 0.73, z - 0.1, 0, 10);
  bx(g, 0.18, 0.025, 0.04, C.dark, x + 0.24, 0.78, z - 0.1); rod(g, [x + 0.34, 0.74, z - 0.08], [x + 0.39, 0.42, z - 0.04], 0.014, C.dark, 0);
}
/** Three sleeping pods with glass lids, their feet to the corridor. */
export function pods(s) {
  const T = R(), glass = new T.MeshBasicMaterial({ color: 0x9fd4ff, transparent: true, opacity: 0.24, depthWrite: false, side: T.DoubleSide });
  for (let i = 0; i < 3; i++) {
    const p = group(s, -1.26 + i * 1.26, 0, 0); slab(p, 1.06, 0.34, 2.7, 0.5, C.white, 0, 0.1, 0); slab(p, 0.86, 0.08, 2.44, 0.4, i === 1 ? 0x7fa3d8 : 0x9fb8dc, 0, 0.44, 0); slab(p, 0.6, 0.12, 0.38, 0.16, C.sofa, 0, 0.52, -0.9);
    const lid = add(p, new T.SphereGeometry(0.5, 24, 12, 0, 2 * PI, 0, PI / 2), glass, false); lid.scale.set(0.98, 1.25, 2.55); lid.position.y = 0.46; lid.renderOrder = 2;
    bx(p, 0.36, 0.05, 0.03, basic(i === 1 ? 0xffa860 : 0x8ff0c8), 0, 0.26, 1.36);
  }
  bx(s, 3.76, 1.5, 0.1, C.shell2, 0, 0, -1.43, 0.014); for (let i = 0; i < 3; i++) line(s, 0.7, 0.05, 0.03, -1.26 + i * 1.26, 1.2, -1.37, COOL);
}
/** Two planters under a grow lamp. → the leaf kit, to be freed with the shell */
export function garden(s) {
  const kit = makeLeafKit();
  slab(s, 3.6, 0.42, 1.25, 0.6, C.white, 0, 0, -0.75); slab(s, 3.3, 0.04, 0.95, 0.46, C.soil, 0, 0.41, -0.75, 0); slab(s, 1.5, 0.42, 1.2, 0.58, C.white, -1.0, 0, 0.7); slab(s, 1.24, 0.04, 0.94, 0.46, C.soil, -1.0, 0.41, 0.7, 0);
  const up = group(s, 0, 0.3, 0); monstera(up, kit, -1.1, -0.75, 0.8, 4, C.white); fiddleFig(up, kit, 0.1, -0.8, 1.5, 5, C.white); monstera(up, kit, 1.15, -0.75, 0.7, 9, C.white);
  snakePlant(up, kit, -1.25, 0.7, 0.8, 3, C.white); snakePlant(up, kit, -0.75, 0.7, 0.6, 8, C.white); snakePlant(up, kit, 0.6, -0.7, 0.7, 6, C.white);
  for (const k of [-0.9, 0.9]) rod(s, [k, 0.4, -1.3], [k, 2.0, -1.3], 0.03, C.grey, 0.01);
  bx(s, 2.4, 0.08, 0.22, C.white, 0, 2.0, -1.25, 0.012); bx(s, 2.2, 0.035, 0.12, basic(0xf4ddff), 0, 1.97, -1.25);
  return kit;
}
