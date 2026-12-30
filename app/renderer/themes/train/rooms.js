// What stands in the carriages besides the desks: dining corner, luggage rack, souvenir counter, postcard stand; and for the later
// carriages bookcase, gramophone, piano and plant. Each draws around the origin of the group it gets; the far wall is at -z.
import { bx, cy, rod, ic, toon, toonMat, ctex, outlineMaterial, decal, FONT_SERIF } from "../../scene/style.js";
import { fiddleFig } from "../shared/plants.js";
import { C, T1, group, add, slab, upright, flat, rrect, cup } from "./kit.js";

const PI = Math.PI, PAPER = 0x9a927e, BOOKS = [C.red, C.green, C.indigo, C.gold, C.leather, C.white, C.maroon];
const V2 = (list) => list.map(([x, y]) => new (globalThis.THREE.Vector2)(x, y));

/** A sideboard under the windows, before it two tables with cloths, a chair left and right of each. */
export function dining(p) {
  const T = globalThis.THREE, z = 0.45, back = -1.18, top = 0.934;
  flat(p, rrect(3.6, 2.8, 0.15), decal(toonMat({ color: 0x3d5c50 })), 0, 0.016, 0);
  for (const x of [-0.93, 0.93]) {
    cy(p, 0.44, 0.44, 0.05, C.linen, x, 0.705, z, T1, 26); cy(p, 0.435, 0.5, 0.26, C.linen, x, 0.44, z, 0.01, 18); cy(p, 0.05, 0.05, 0.4, C.brass, x, 0.055, z, 0, 8); cy(p, 0.24, 0.28, 0.036, C.woodDark, x, 0.03, z, 0.01, 16);
    for (const s of [-1, 1]) {
      const c = group(p, x + s * 0.66, 0, z, -s * PI / 2);
      for (const a of [-0.17, 0.17]) for (const b of [-0.15, 0.15]) bx(c, 0.045, 0.43, 0.045, C.woodDark, a, 0.02, b);
      slab(c, 0.44, 0.08, 0.42, 0.05, C.velvet, 0, 0.445, 0, T1); bx(c, 0.4, 0.42, 0.04, C.wood, 0, 0.535, -0.185, T1); bx(c, 0.27, 0.25, 0.052, C.velvet, 0, 0.63, -0.185);
      cy(p, 0.12, 0.095, 0.015, C.white, x + s * 0.25, 0.775, z, 0.006, 18);
    }
    cup(p, x + 0.1, 0.777, z - 0.25); cy(p, 0.035, 0.05, 0.13, 0x8fb0a8, x, 0.777, z, 0.006, 10); ic(p, 0.06, C.red, x, 0.955, z, 0.005);
  }
  bx(p, 2.6, 0.84, 0.44, C.wood, 0, 0.02, back, T1); bx(p, 2.7, 0.05, 0.5, C.woodLight, 0, 0.872, back, T1);
  for (const x of [-0.85, 0, 0.85]) { bx(p, 0.74, 0.62, 0.02, C.woodLight, x, 0.14, back + 0.241, 0.006); ic(p, 0.025, C.brass, x + 0.26, 0.45, back + 0.26); }
  cy(p, 0.21, 0.21, 0.018, C.steel, -0.8, top + 0.008, back, 0.006, 22); add(p, new T.SphereGeometry(0.17, 18, 8, 0, PI * 2, 0, PI / 2), C.brass).position.set(-0.8, top + 0.034, back); ic(p, 0.026, C.brass, -0.8, top + 0.22, back, 0.004);
  for (let i = 0; i < 4; i++) cup(p, -0.25 + i * 0.14, top + 0.01, back + 0.05);
  cy(p, 0.2, 0.15, 0.03, C.brass, 0.75, top + 0.008, back, 0.006, 20); [0xd8a24a, 0xb9a060, 0xc86a4a].forEach((c, i) => ic(p, 0.07, c, 0.75 + Math.cos(i * 2.1) * 0.085, top + 0.1, back + Math.sin(i * 2.1) * 0.085, 0.006));
}

function suitcase(p, x, y, z, ry, w, h, d, c) {
  const g = group(p, x, y, z, ry); slab(g, w, h, d, 0.05, c, 0, 0, 0, T1);
  for (const s of [-0.28, 0.28]) bx(g, 0.05, h + 0.034, d + 0.034, C.woodDark, s * w, -0.017, 0);
  bx(g, 0.18, 0.03, 0.05, C.brass, 0, h + 0.015, 0);
}
/** Shelves of trunks and hat boxes, 2.4 m high. */
export function luggage(p) {
  for (const x of [-1.6, 0, 1.6]) for (const z of [-1.2, -0.2]) bx(p, 0.07, 2.279, 0.07, C.wood, x, 0.016, z, T1);
  for (const y of [0.1, 0.9, 1.65, 2.3]) { bx(p, 3.36, 0.05, 1.1, C.woodLight, 0, y, -0.7, T1); if (y > 0.2 && y < 2) rod(p, [-1.6, y + 0.18, -0.13], [1.6, y + 0.18, -0.13], 0.016, C.brass); }
  const color = [C.leather, C.maroon, C.green, C.indigo, 0xb58a4e, C.velvetDark]; let k = 0;
  for (const [y, row] of [[0.185, [[-1.15, 0.72, 0.56], [-0.42, 0.6, 0.44], [0.55, 0.9, 0.6], [1.3, 0.44, 0.38]]], [0.985, [[-1.1, 0.84, 0.46], [-0.35, 0.44, 0.52], [0.5, 0.66, 0.4], [1.2, 0.56, 0.5]]], [1.735, [[-1.2, 0.56, 0.36], [-0.45, 0.7, 0.4], [1.1, 0.78, 0.44]]]]) for (const [x, w, h] of row) { suitcase(p, x, y, -0.62, ((k * 37) % 7 - 3) * 0.02, w, h, 0.5, color[k % 6]); k++; }
  for (const [y, r] of [[1.728, 0.23], [1.925, 0.19]]) { cy(p, r, r, 0.17, C.linen, 0.45, y, -0.6, 0.01, 20); cy(p, r + 0.016, r + 0.016, 0.05, C.velvet, 0.45, y + 0.128, -0.6, 0.008, 20); }
  suitcase(p, -1.1, 0.034, 0.55, 0.2, 0.8, 0.56, 0.3, C.leather); suitcase(p, 0.9, 0.034, 0.75, -0.25, 1.0, 0.46, 0.55, C.green); suitcase(p, 0.95, 0.53, 0.75, -0.1, 0.62, 0.3, 0.4, 0xb58a4e);
  rod(p, [-0.25, 0.03, 0.5], [-0.1, 0.85, 0.1], 0.022, C.indigo, 0.006); cy(p, 0.03, 0.07, 0.5, C.indigo, -0.28, 0.1, 0.62, 0.006, 10);
}

/** The daruma's face. One eye is painted; the other waits until the wish has come true. */
function face(g, a, b) {
  const c = a / 2, ink = "#2a2624", gold = "#c9a24e", dot = (x, y, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }, oval = (w, h, col) => { g.beginPath(); g.ellipse(c, 158, w, h, 0, 0, 7); g.fillStyle = col; g.fill(); };
  const line = (w, col, path) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = g.lineJoin = "round"; g.beginPath(); path(); g.stroke(); };
  g.fillStyle = "#b8352a"; g.fillRect(0, 0, a, b); g.fillStyle = gold; g.fillRect(0, b - 118, a, 9); oval(156, 82, gold); oval(145, 72, "#bdb296");
  for (const e of [-1, 1]) {
    dot(c + e * 60, 160, 33, ink); dot(c + e * 60, 160, 27, "#c8c2b0");
    line(17, ink, () => { g.moveTo(c + e * 22, 124); g.quadraticCurveTo(c + e * 70, 88, c + e * 118, 128); });
    line(12, ink, () => { g.moveTo(c + e * 14, 205); g.quadraticCurveTo(c + e * 62, 196, c + e * 92, 216); g.quadraticCurveTo(c + e * 118, 214, c + e * 116, 192); });
    line(9, gold, () => { for (const q of [0, 1]) { g.moveTo(c + e * (96 + q * 44), 368); g.quadraticCurveTo(c + e * (190 + q * 40), 350, c + e * (176 + q * 44), 268 - q * 22); } });
  }
  dot(c - 60, 162, 14, ink); dot(c, 180, 8, "#9d7f63"); line(7, "#a5392d", () => { g.moveTo(c - 15, 217); g.lineTo(c + 15, 217); });
  g.fillStyle = "#d9b25c"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = `700 104px ${FONT_SERIF}`; g.fillText("福", c, 315);
}
function gift(p, x, y, z, w, h, c) { bx(p, w, h, w * 0.8, c, x, y, z, 0.008); bx(p, 0.03, h + 0.02, w * 0.8 + 0.02, C.gold, x, y - 0.01, z); bx(p, w + 0.02, h + 0.024, 0.03, C.gold, x, y - 0.012, z); }
function littleGate(p, x, y, z, k) {
  const g = group(p, x, y, z); g.scale.setScalar(k);
  for (const s of [-1, 1]) cy(g, 0.02, 0.024, 0.294, C.torii, s * 0.12, 0.006, 0, 0.006, 8);
  bx(g, 0.34, 0.03, 0.044, C.torii, 0, 0.21, 0, 0.006); bx(g, 0.42, 0.045, 0.06, C.torii, 0, 0.312, 0, 0.006); bx(g, 0.46, 0.02, 0.07, C.black, 0, 0.36, 0);
}
/** The souvenir counter, 3 m long, with shelves at the wall (z = far) on both sides, and the secretary's chair. x = 0: its middle. */
export function counter(p, patterns, far) {
  const T = globalThis.THREE, z = -1.22, wide = 2.95, y = 0.7;
  bx(p, wide, 0.62, 0.62, C.wood, 0, 0.016, z, T1); bx(p, wide + 0.1, 0.05, 0.72, C.woodLight, 0, 0.638, z, T1);
  for (const x of [-0.975, 0, 0.975]) patterns.panel(p, 0.86, 0.42, x, 0.33, z + 0.341, "dark", 0.21);
  const skin = patterns.keep(toonMat({ map: patterns.keep(ctex(1024, 512, face)) }));
  const side = new T.SplineCurve(V2([[0.001, 0], [0.08, 0], [0.114, 0.028], [0.131, 0.085], [0.124, 0.145], [0.1, 0.2], [0.058, 0.238], [0.001, 0.25]])).getSpacedPoints(26);
  for (const [x, k] of [[-1.265, 1.2], [-0.955, 0.92], [-0.715, 0.7]]) { const g = group(p, x, y, z + 0.1, 0.3); g.scale.setScalar(k); add(g, new T.LatheGeometry(side, 32, PI), skin); add(g, new T.LatheGeometry(side.map((v) => new T.Vector2(v.x * 1.06 + 0.002, v.y * 1.05 - 0.006)), 24), outlineMaterial(), false); }
  littleGate(p, 0.925, y, z + 0.08, 0.95); littleGate(p, 1.255, y, z + 0.12, 0.65); gift(p, 0.625, y + 0.01, z + 0.05, 0.2, 0.12, C.indigo); gift(p, 0.625, y + 0.155, z + 0.05, 0.15, 0.09, C.velvet);
  for (const cx of [-1.175, 1.183]) {
    const w = 0.66; bx(p, w + 0.08, 1.5, 0.3, C.wood, cx, 0.016, far + 0.2, T1);
    for (let r = 0; r < 3; r++) {
      const h = 0.16 + r * 0.45; bx(p, w, 0.38, 0.02, C.woodDark, cx, h + 0.002, far + 0.358); bx(p, w - 0.03, 0.03, 0.1, C.woodLight, cx, h, far + 0.4);
      for (let i = 0; i < 4; i++) {
        const x = cx - w / 2 + 0.1 + i * 0.155, c = BOOKS[(i * 2 + r * 3) % 7], kind = (i + r) % 3;
        if (kind === 0) cy(p, 0.055, 0.055, 0.17, c, x, h + 0.041, far + 0.43, 0.006, 12); else if (kind === 1) gift(p, x, h + 0.045, far + 0.43, 0.11, 0.1 + 0.04 * (i % 2), c);
        else add(p, new T.CircleGeometry(0.08, 14, 0.5, PI - 1), toonMat({ color: c, side: T.DoubleSide }), false).position.set(x, h + 0.05, far + 0.43);
      }
    }
  }
  const c = group(p, 0, 0, -2.02); cy(c, 0.2, 0.23, 0.04, C.brass, 0, 0.016, -0.24, T1, 12); cy(c, 0.04, 0.04, 0.35, C.brass, 0, 0.056, -0.24, 0, 8);
  slab(c, 0.52, 0.09, 0.46, 0.07, C.velvet, 0, 0.41, -0.24, T1); bx(c, 0.46, 0.26, 0.05, C.velvet, 0, 0.56, -0.47, T1);
}
/** A turning stand with postcards. */
export function postcards(p, x, z) {
  const g = group(p, x, 0, z), cards = [[0x7fb4c4, C.torii], [0xe3a878, C.indigo], [0x93b48a, C.cream], [0x35507a, C.gold]];
  cy(g, 0.2, 0.24, 0.04, C.woodDark, 0, 0.016, 0, T1, 16); cy(g, 0.025, 0.025, 1.5, C.brass, 0, 0.05, 0, 0, 8); ic(g, 0.05, C.brass, 0, 1.58, 0, 0.008);
  for (let r = 0; r < 4; r++) for (let i = 0; i < 6; i++) {
    const a = i * PI / 3 + r * 0.2, q = group(g, Math.sin(a) * 0.2, 0.32 + r * 0.31, Math.cos(a) * 0.2, a), [b, d] = cards[(i + r) % 4]; q.rotation.order = "YXZ"; q.rotation.x = -0.12;
    bx(q, 0.19, 0.25, 0.012, C.linen, 0, 0, 0, 0.005); bx(q, 0.16, 0.16, 0.004, b, 0, 0.065, 0.0165); bx(q, 0.06, 0.06, 0.004, d, 0.02, 0.09, 0.0215);
  }
}

function bookcase(g) {
  bx(g, 1.325, 1.98, 0.36, C.wood, 0, 0.016, -2.454, T1); bx(g, 1.4, 0.08, 0.44, C.woodDark, 0, 2.02, -2.46, T1);
  for (let r = 0; r < 4; r++) { bx(g, 1.16, 0.4, 0.02, C.woodDark, 0, 0.12 + r * 0.46, -2.282); let u = -0.54; for (let i = 0; u < 0.48; i++) { const w = 0.06 + ((i * 7 + r * 3) % 4) * 0.014, h = 0.26 + ((i * 5 + r) % 4) * 0.03; if ((i + r * 2) % 9 !== 7) bx(g, w, h, 0.05, BOOKS[(i * 3 + r) % 7], u + w / 2, 0.13 + r * 0.46, -2.232, 0.004); u += w + 0.012; } }
}
function gramophone(p) {
  const T = globalThis.THREE, g = group(p, 0, 0, -2.4);
  bx(g, 0.66, 0.71, 0.56, C.wood, 0, 0.016, 0, T1); bx(g, 0.5, 0.5, 0.02, C.woodLight, 0, 0.12, 0.3, 0.008); bx(g, 0.56, 0.18, 0.5, C.woodLight, 0, 0.755, 0, T1); cy(g, 0.2, 0.2, 0.02, C.black, 0, 0.951, 0.02, 0, 20); cy(g, 0.06, 0.06, 0.024, C.red, 0, 0.953, 0.02, 0, 12); rod(g, [0.2, 0.94, -0.18], [0.2, 1.2, -0.2], 0.03, C.brass);
  const h = group(g, 0.18, 1.2, -0.18); h.rotation.set(0.9, -0.5, 0); add(h, new T.LatheGeometry(V2([[0.03, 0], [0.05, 0.18], [0.1, 0.34], [0.2, 0.48], [0.36, 0.56]]), 18), toonMat({ color: C.brass, side: T.DoubleSide }));
}
function piano(p) {
  const g = group(p, 0, 0, -2.3);
  bx(g, 1.5, 1.2, 0.42, C.woodDark, 0, 0.016, -0.12, T1); bx(g, 1.56, 0.05, 0.43, C.wood, 0, 1.245, -0.12, T1); bx(g, 1.46, 0.12, 0.3, C.woodDark, 0, 0.62, 0.24, T1); bx(g, 1.34, 0.025, 0.18, PAPER, 0, 0.755, 0.27);
  for (let i = 0; i < 17; i++) if (![2, 6, 9, 13].includes(i)) bx(g, 0.035, 0.02, 0.1, C.black, -0.6 + i * 0.075, 0.782, 0.23);
  for (const s of [-1, 1]) { bx(g, 0.08, 0.58, 0.08, C.woodDark, s * 0.68, 0.012, 0.32, 0.008); rod(g, [s * 0.5, 0.98, 0.1], [s * 0.5, 0.98, 0.2], 0.014, C.brass); cy(g, 0.03, 0.03, 0.12, PAPER, s * 0.5, 0.98, 0.2, 0, 8); }
  bx(g, 0.5, 0.26, 0.02, PAPER, 0, 0.92, 0.12, 0.006); slab(g, 0.7, 0.1, 0.34, 0.05, C.velvet, 0, 0.42, 0.78, T1); for (const a of [-0.28, 0.28]) for (const b of [0.68, 0.88]) bx(g, 0.05, 0.4, 0.05, C.woodDark, a, 0.012, b);
}
/** By the kind arrange.js names (Plan.own.decor): around x = 0, against the far wall. leaves: makeLeafKit(). */
export const DECOR = Object.freeze({ bookcase, gramophone, piano, plant: (p, leaves) => fiddleFig(p, leaves, 0, -2.3, 1.5, 4, C.indigo) });
export const doorPlant = (p, leaves) => fiddleFig(p, leaves, 0.62, -2.25, 1.6, 3, C.indigo);
