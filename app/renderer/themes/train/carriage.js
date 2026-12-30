// The carriages themselves: floor and carpet, the panelled far wall with its windows, the low near side, the ends, wheels and bellows.
// Drawn in the train's own metres: x from its left end, z from its middle.
import { bx, cy, rod, toon, toonMat, decal, glassMaterial, outlineMaterial } from "../../scene/style.js";
import { LOGOS } from "../../scene/logo.js";
import { C, T1, T2, group, add, extr, flat } from "./kit.js";
import { DEPTH, FAR, NEAR, SHOP, AISLE } from "./arrange.js";
import { JOINT } from "./places.js";

const PI = Math.PI, HALF = 0.56;
/** The sign over the counter: height, width of the logo on it. */
export const SIGN_H = 0.4, SIGN_W = SIGN_H * LOGOS.wide.ratio;

/** A band along a path of right angles, `half` wide to each side, as a shape; all its edges moved in by q. */
function band(points, half, q) {
  const left = [], right = [], dir = (a, b) => [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])], k = half - q;
  points.forEach((p, i) => {
    const u = i ? dir(points[i - 1], p) : null, v = points[i + 1] ? dir(p, points[i + 1]) : null, side = (d) => [-d[1], d[0]];
    const n = u && v ? side(u).map((s, j) => s + side(v)[j]) : side(u ?? v), e = !u ? v : !v ? u.map((c) => -c) : [0, 0];
    left.push([p[0] + n[0] * k + e[0] * q, p[1] + n[1] * k + e[1] * q]); right.unshift([p[0] - n[0] * k + e[0] * q, p[1] - n[1] * k + e[1] * q]);
  });
  const s = new globalThis.THREE.Shape(); [...left, ...right].forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z))); s.closePath(); return s;
}
const carpet = (p, points) => [[0, C.runner, 0.008], [0.05, C.runnerEdge, 0.012], [0.09, C.runner, 0.016]].forEach(([q, color, y]) => flat(p, band(points, 0.54, q), decal(toonMat({ color })), 0, y, 0));

/** The wall at the train's left end, full height and in one piece, with the doorway. */
function doorWall(p, x) {
  const T = globalThis.THREE, g = group(p, x, 0, 0, PI / 2), dz = -AISLE, L0 = -2.68, L1 = 2.74;
  const cut = (q) => { const v = new T.Shape(); [[L0 - q, -q], [dz - HALF, -q], [dz - HALF, 2.1], [dz + HALF, 2.1], [dz + HALF, -q], [L1 + q, -q], [L1 + q, 2.9 + q], [L0 - q, 2.9 + q]].forEach(([a, b], i) => (i ? v.lineTo(a, b) : v.moveTo(a, b))); v.closePath(); return v; };
  for (const [q, d, m] of [[0, 0.14, toon(C.wall)], [0.02, 0.1, outlineMaterial()]]) { const o = add(g, extr(cut(q), d), m, !q); o.position.z = -d / 2; if (!q) o.name = "wall"; }
  for (const [a, b] of [[L0 - 0.01, dz - HALF - 0.02], [dz + HALF + 0.02, L1 + 0.01]]) { bx(g, b - a, 0.86, 0.18, C.wood, (a + b) / 2, 0.01, 0); bx(g, b - a, 0.06, 0.22, C.woodLight, (a + b) / 2, 0.877, 0, T1); }
  for (const e of [-1, 1]) bx(g, 0.1, 2.107, 0.24, C.woodDark, dz + e * (HALF + 0.04), 0.016, 0, T1);
  bx(g, 2 * HALF + 0.2, 0.1, 0.25, C.woodDark, dz, 2.13, 0, T1);
}
/** A low partition with a doorway, at the ends that would hide what is behind them. */
function partition(p, x, patterns) {
  for (const [z0, z1] of [[FAR, AISLE - 0.67], [AISLE + 0.67, NEAR + 0.1]]) {
    const d = z1 - z0, z = (z0 + z1) / 2; bx(p, 0.14, 0.92, d, C.wood, x, 0, z, T1).name = "wall"; bx(p, 0.2, 0.06, d + 0.04, C.woodLight, x, 0.93, z, T1);
    for (const s of [-1, 1]) patterns.panel(group(p, x, 0, z, s * PI / 2), d - 0.32, 0.5, 0, 0.5, 0.1, "dark", 0.22);
  }
  for (const s of [-1, 1]) bx(p, 0.23, 1.04, 0.09, C.woodDark, x, 0.016, AISLE + s * 0.67, T1);
}
function farWall(p, a, b, first, patterns, lamps) {
  const T = globalThis.THREE, len = b - a, mid = (a + b) / 2, n = Math.round(len / 2.05), step = len / n, hw = step / 2 - 0.2, wall = (w, h, d, x, y, z) => { bx(p, w, h, d, C.wood, x, y, z).name = "wall"; };
  wall(len, 0.86, 0.14, mid, 0, -2.82); bx(p, len - 0.04, 0.06, 0.24, C.woodLight, mid, 0.87, -2.8, T1); bx(p, len, 1.5, 0.05, C.maroon, mid, -0.66, -2.93, T2); wall(len, 0.64, 0.16, mid, 2.275, -2.82); bx(p, len - 0.02, 0.04, 0.2, C.woodLight, mid, 2.3, -2.794);
  bx(p, len + 0.08, 0.1, 0.62, C.cream, mid, 2.94, -2.62, T2); bx(p, len, 0.06, 0.06, C.gold, mid, 2.92, -2.285);
  const shop = (x) => first && Math.abs(x - SHOP) < 1.75, s0 = SHOP - SIGN_W / 2 - 0.17, s1 = SHOP + SIGN_W / 2 + 0.17;
  for (let i = 0; i < n; i++) {
    const x = a + (i + 0.5) * step, l = x - step / 2 + 0.08, r = x + step / 2 - 0.08;
    for (let j = 0; j < 2; j++) bx(p, step * 0.42, 0.56, 0.02, C.woodLight, x + (j - 0.5) * step * 0.48, 0.16, -2.742, 0.008);
    // the haze over the window; left and right of the sign what is left of it
    if (!first || r < s0 || l > s1) patterns.panel(p, r - l, 0.45, x, 2.62, -2.715, `haze${i & 1}`);
    else for (const [u, v] of [[l, s0], [s1, r]]) if (v - u > 0.4) patterns.panel(p, v - u, 0.45, (u + v) / 2, 2.62, -2.715, "haze2");
    // posts between the windows, at the ends of the carriage half as wide
    if (!i) wall(0.2, 1.34, 0.13, a + 0.1, 0.94, -2.82);
    wall(i === n - 1 ? 0.2 : 0.4, 1.34, 0.13, x + step / 2 - (i === n - 1 ? 0.1 : 0), 0.94, -2.82);
    if (shop(x)) { wall(step - 0.4, 1.34, 0.1, x, 0.94, -2.8); continue; }
    add(p, new T.PlaneGeometry(2 * hw, 1.0), glassMaterial(), false).position.set(x, 1.42, -2.84); add(p, new T.PlaneGeometry(2 * hw, 0.35), patterns.milkGlass(), false).position.set(x, 2.1, -2.8);
    bx(p, 2 * hw, 0.05, 0.1, C.woodLight, x, 1.88, -2.8, 0.008); bx(p, 0.04, 0.94, 0.08, C.woodLight, x, 0.94, -2.8);
    for (const s of [-1, 1]) { const u = group(p, x + s * (hw - 0.05), 0, -2.7); for (let f = 0; f < 3; f++) bx(u, 0.069, 0.94, 0.04 + 0.02 * (f % 2), C.velvet, (f - 1) * 0.07, 0.95, 0); bx(u, 0.23, 0.05, 0.08, C.gold, 0, 1.25, 0); }
    if (i) { const q = x - step / 2; bx(p, 0.07, 0.2, 0.05, C.brass, q, 1.55, -2.72, 0.006); bx(p, 0.03, 0.03, 0.2, C.woodDark, q, 1.9, -2.64); patterns.andon(p, q, 1.6, -2.55); lamps.push([q, 1.78, -2.5]); }
  }
}
function nearSide(p, a, b) {
  const len = b - a, mid = (a + b) / 2;
  bx(p, len, 1.06, 0.14, C.maroon, mid, -0.66, 2.78, T2); bx(p, len - 0.04, 0.06, 0.22, C.woodLight, mid, 0.42, 2.76, T1); bx(p, len - 0.02, 0.2, 0.03, C.cream, mid, 0.02, 2.88); for (const y of [-0.04, 0.24]) bx(p, len - 0.02, 0.03, 0.04, C.gold, mid, y, 2.885);
  rod(p, [a + 0.05, 1.12, 2.76], [b - 0.05, 1.12, 2.76], 0.022, C.brass, 0.006); for (let i = 0; i <= 12; i++) { const x = a + 0.06 + i * (len - 0.12) / 12; rod(p, [x, 0.48, 2.76], [x, 1.12, 2.76], 0.018, C.brass); }
  add(p, new (globalThis.THREE.PlaneGeometry)(len - 0.1, 0.62), glassMaterial(), false).position.set(mid, 0.8, 2.76);
}
function under(p, a, b) {
  bx(p, b - a - 0.4, 0.34, 4.6, C.black, (a + b) / 2, -0.92, 0);
  for (const x of [a + 1.7, a + 3.6, b - 3.6, b - 1.7]) { const q = group(p, x, -1.02, 2.35); q.rotation.x = PI / 2; cy(q, 0.46, 0.46, 0.12, C.metal, 0, 0, 0, T1, 22); cy(q, 0.14, 0.14, 0.17, C.gold, 0, 0.012, 0, 0, 14); }
  for (const x of [a + 2.65, b - 2.65]) bx(p, 2.7, 0.2, 0.16, C.metal, x, -1.12, 2.57, T1);
}
/** Folds of a gangway from x on, in direction s. */
function bellows(p, x, s, length, tall) {
  const n = Math.round(length / 0.17), w = length / n; bx(p, length - 0.024, 0.16, 1.7, C.metal, x + s * length / 2, -0.2, AISLE);
  for (let i = 0; i < n; i++) for (const e of [-1, 1]) bx(p, w, tall - (i % 2) * 0.06, 0.14 + (i % 2) * 0.05, i % 2 ? 0x44403e : C.black, x + s * (i + 0.5) * w, -0.1, AISLE + e * 0.87);
}

/** cars: [from, to] in the train's metres. → where the paper lamps are. */
export function buildCarriages(p, cars, patterns) {
  /** @type {number[][]} */ const lamps = [];
  cars.forEach(([a, b], c) => {
    const len = b - a, mid = (a + b) / 2;
    bx(p, len - 0.02, 0.2, DEPTH - 0.3, C.floor, mid, -0.2, 0).name = "floor"; for (let i = 0; i < 12; i++) bx(p, len - 0.1, 0.004, 0.016, C.woodDark, mid, 0, -2.6 + i * 0.47);
    carpet(p, c ? [[a + 0.2, 0.35], [b - 0.2, 0.35]] : [[0.2, AISLE], [0.78, AISLE], [0.78, 1.86], [9.75, 1.86], [9.75, 0.35], [b - 0.2, 0.35]]);
    farWall(p, a, b, !c, patterns, lamps); nearSide(p, a, b); under(p, a, b);
    if (c) partition(p, a + 0.07, patterns); else doorWall(p, 0.07);
    partition(p, b - 0.07, patterns);
    if (c) bellows(p, a, -1, JOINT, 0.95);
  });
  // at both ends goes on what one does not see
  bellows(p, -0.03, -1, 0.9, 2.3); bellows(p, cars[cars.length - 1][1] + 0.03, 1, 0.9, 0.95);
  return lamps;
}
