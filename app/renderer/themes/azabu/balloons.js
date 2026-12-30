// Working buddies in the office: balloons tied to the back of the chair. There is no ceiling: one whose work is done is let go, rises and bursts.
import { flock, joined } from "../shared/flock.js";
import { toonMat, OUTLINE_COLOR } from "../../scene/style.js";

const COLORS = [0x7fb6d6, 0xf0c35a, 0x8cc4a0, 0xb79ad8, 0xf2a7b8, 0x6fc0b8], FAILED = 0xe5371f, MOST = 6;
/** Beside each other above the chair: [to the side, up, back] in metres, and the radius; with a number the first is large and on top, so that none hides it from any side. */
const PLACES = [[0, 0.12, 0, 0.2], [0.34, 0.26, 0.1, 0.2], [-0.06, 0.48, 0.05, 0.2], [0.28, 0.62, 0.14, 0.2], [0.52, 0.52, 0.02, 0.19], [0.08, 0.84, 0.1, 0.19]];
const ROUND = [[0, 0.78, 0, 0.33], ...[0, 1, 2, 3, 4].map((i) => [Math.sin(i * 1.2566) * 0.31, 0.22 + (i % 2) * 0.07, Math.cos(i * 1.2566) * 0.31, 0.185])];
/** Seconds after it is let go: when it bursts (each a little different), and how long the scraps are seen. */
const burstAt = (/** @type {any} */ o) => 2.1 + (o.seed % 1) * 0.7, FALL = 0.9, SCRAPS = 7;
const colorOf = (/** @type {any} */ o) => (o.failed ? FAILED : COLORS[Math.round(o.seed / 1.7) % COLORS.length]);
const TIE = { back: 0.3, y: 0.86 }, BASE = { back: 0.42, side: 0.46, y: 2.08 };

export function buildBalloons(ctx) {
  const T = globalThis.THREE, ball = (x, y, z, sx, sy, sz) => { const g = new T.SphereGeometry(1, 24, 16); g.scale(sx, sy, sz); g.translate(x, y, z); return g; };
  const mark = (yaw) => { const g = joined([new T.BoxGeometry(0.2, 0.62, 0.1).translate(0, 0.2, 1), new T.SphereGeometry(0.13, 10, 8).translate(0, -0.36, 0.95)]); g.rotateY(yaw); return g; };
  const lit = () => toonMat({ emissive: 0x4a3f3a, emissiveIntensity: 0.35 }), plain = (color, more = {}) => new T.MeshBasicMaterial({ color, ...more });
  const tint = new T.Color(), since = (/** @type {any} */ o) => (o.out === null ? -1 : (o.out - burstAt(o)) / FALL);      // 0 … 1 while the scraps fall
  const scrap = (/** @type {number} */ n) => {
    const a = n * 2.4, up = 0.75 - (n / (SCRAPS - 1)) * 1.3, g = new T.SphereGeometry(1, 5, 3, 0, 0.75, 1.1, 0.7).translate(-0.9, -0.1, -0.35).scale(1, 1.3, 1);
    return {
      name: "scrap", geometry: g, material: plain(0xffffff, { side: T.DoubleSide }),
      move(/** @type {any} */ o) {
        const k = since(o), far = 0.8 + 2.6 * Math.min(1, k * 2.2) ** 0.6, s = k < 0 || k >= 1 ? 0 : 1 - k ** 3; tint.set(colorOf(o));
        return { x: Math.sin(a) * far, y: up * far - 5.5 * k * k, z: Math.cos(a) * far, turn: n + k * 7, wide: s, tall: s, color: [tint.r, tint.g, tint.b] };
      },
    };
  };
  /** The bang: spikes for a moment, as in a comic. */
  const bang = { name: "bang", geometry: joined(Array.from({ length: 12 }, (_, n) => { const d = new T.Vector3(Math.sin(n * 2.4) * Math.sqrt(1 - ((n + 0.5) / 6 - 1) ** 2), (n + 0.5) / 6 - 1, Math.cos(n * 2.4) * Math.sqrt(1 - ((n + 0.5) / 6 - 1) ** 2)); return new T.ConeGeometry(0.09, 0.6, 5).translate(0, 1.15, 0).applyMatrix4(new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d))); })),
    material: plain(0xffffff), move(/** @type {any} */ o) { const k = since(o) * FALL / 0.16, s = k < 0 || k >= 1 ? 0 : 0.7 + 0.7 * k; return { y: 0, wide: s, tall: s, color: [0.95, 0.9, 0.75] }; } };
  return flock(ctx, {
    most: MOST, leave: 2.8 + FALL, number: { fill: "#ffffff", edge: "#27506b", size: 0.44, pull: 0.36 },
    parts: [
      { name: "buddy", geometry: joined([ball(0, 0, 0, 1, 1.18, 1), new T.ConeGeometry(0.2, 0.26, 10).translate(0, -1.27, 0)]), material: lit(), color: colorOf, shadow: true },
      { geometry: ball(0, 0, 0, 1.09, 1.27, 1.09), material: plain(OUTLINE_COLOR, { side: T.BackSide }) },
      { geometry: ball(0.42, 0.62, 0.72, 0.13, 0.17, 0.13), material: plain(0xf4f4f4) },
      { geometry: joined([0, 1, 2, 3].map((i) => mark(0.7 + i * Math.PI / 2))), material: plain(0xf4f4f4), failed: true },
      ...Array.from({ length: SCRAPS }, (_, n) => scrap(n)), bang,
    ],
    string: { material: plain(0x3a3344), r: 0.008, end: 1.38, tie: (h) => [h.chair[0] - Math.sin(h.facing) * TIE.back, TIE.y, h.chair[1] - Math.cos(h.facing) * TIE.back] },
    place(o, h, t, out) {
      const a = PLACES[o.i % MOST], b = ROUND[o.i % MOST];
      const w = h.many, mix = (j) => a[j] + (b[j] - a[j]) * w, low = o.failed && o.i !== 0;
      const away = (h.stand[0] - h.chair[0]) * Math.cos(h.facing) - (h.stand[1] - h.chair[1]) * Math.sin(h.facing) > 0 ? -1 : 1;   // the free side
      const s = away * (BASE.side + (low ? 0.4 : mix(0))) + Math.sin(t * 0.55 + o.seed) * 0.03, d = BASE.back + (low ? 0.1 : mix(2)), up = low ? -0.5 + (o.i % 3) * 0.12 : mix(1), sin = Math.sin(h.facing), cos = Math.cos(h.facing);
      const burst = burstAt(o), gone = Math.min(out ?? 0, burst), swell = 1 + 0.12 * Math.max(0, gone / burst * 4 - 3);
      return { x: h.chair[0] - sin * d + cos * s + gone * 0.12, y: BASE.y + up + Math.sin(t * 0.8 + o.seed) * 0.02 + gone * 0.5 + gone * gone * 0.12, z: h.chair[1] - cos * d - sin * s, yaw: 0, tilt: Math.sin(t * 0.55 + o.seed) * 0.05, size: mix(3) * (low ? 0.95 : 1) * swell, gone: out !== null && out >= burst, drop: 2.6 * Math.max(0, (out ?? 0) - burst) ** 2 };
    },
  });
}
