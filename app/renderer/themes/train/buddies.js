// Working buddies on the train: white paper figures (katashiro) that float behind their person and turn a little. One that failed is red
// and hangs crooked. One that is done rises over the far wall and floats out over the sea toward the torii until it is too small to see.
import { flock } from "../shared/flock.js";
import { smoothstep, OUTLINE_COLOR } from "../../scene/style.js";

const PI = Math.PI, WHITE = 0xaeaaa0, RED = 0xb52c22, SECONDS = 3, OVER = 3.55, UP = 1.05;
/** Behind and over the person: [to the side, height, distance]; the first is the one with the number. Whoever sits back to back with them
 *  is 1.4 m away, so half of that is all there is; a mark may stand over the head, and the highest must keep off the eaves. In MANY the first is large. */
const PLACES = [[0, 1.9, 0.44], [-0.12, 1.5, 0.45], [0.12, 2.31, 0.43], [-0.1, 2.31, 0.1], [0, 2.72, 0.26]], MANY = [[0, 2.02, 0.43], [-0.12, 1.48, 0.45], [0.12, 2.62, 0.43], [-0.1, 2.36, 0.0], [0, 2.79, 0.08]];

/** Its outline, q larger: a round head, wide sleeves, a skirt. */
function figure(q) {
  const T = globalThis.THREE, s = new T.Shape(), y = 0.26, r = 0.105 + q;
  s.moveTo(-0.17 - q, -0.36 - q); s.lineTo(-0.085 - q, 0); s.quadraticCurveTo(-0.25 - q, 0.05 - q, -0.27 - q, y + q); s.lineTo(-0.06, y + q);
  for (let i = 0; i <= 20; i++) { const a = -PI / 2 - 0.55 - i * (2 * PI - 1.1) / 20; s.lineTo(Math.cos(a) * r, y + 0.095 + Math.sin(a) * r); }
  s.lineTo(0.06, y + q); s.lineTo(0.27 + q, y + q); s.quadraticCurveTo(0.25 + q, 0.05 - q, 0.085 + q, 0); s.lineTo(0.17 + q, -0.36 - q); s.closePath(); return s;
}

/** The line round it: a band between two outlines, point by point (a shape with a hole is cut wrongly at the narrow neck). */
function rim() {
  const T = globalThis.THREE, g = new T.BufferGeometry(), [a, b] = [-0.002, 0.02].map((q) => figure(q).getPoints(10)), n = a.length, index = [];
  g.setAttribute("position", new T.Float32BufferAttribute([...a, ...b].flatMap((p) => [p.x, p.y, 0]), 3));
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; index.push(i, j, n + i, j, n + j, n + i); }
  g.setIndex(index); return g;
}

/** @type {NonNullable<import("../../contracts/theme.d.ts").Theme["buildBuddies"]>} */
export function buildBuddies(ctx) {
  const T = globalThis.THREE;
  return flock(ctx, {
    most: 5, leave: SECONDS, number: { fill: "#26201e", edge: "#efe9dc", size: 0.3, up: 0.02, pull: 0.12 },
    parts: [
      { name: "buddy", geometry: new T.ShapeGeometry(figure(0), 10), material: new T.MeshBasicMaterial({ side: T.DoubleSide }), color: (o) => (o.failed ? RED : WHITE) },
      { geometry: rim(), material: new T.MeshBasicMaterial({ color: OUTLINE_COLOR, side: T.DoubleSide }) },
    ],
    place(o, h, t, out) {
      const many = smoothstep(h.many ?? 0), n = o.i % PLACES.length, [u, y, d] = PLACES[n].map((v, k) => v + (MANY[n][k] - v) * many), sin = Math.sin(h.facing), cos = Math.cos(h.facing), big = o.big;
      const a = o.seed;
      const at = { x: h.chair[0] - sin * d + cos * u, y: y + 0.02 * Math.sin(t * 0.9 + a), z: h.chair[1] - cos * d - sin * u, yaw: 0.35 + 0.25 * Math.sin(t * 0.5 + a), tilt: (o.failed ? 0.4 : 0) + 0.05 * Math.sin(t * 0.8 + a * 2), size: 0.45 + 0.35 * big };
      if (out === null) return at;
      // up first, a little toward the aisle, clear of the ceiling's edge; then out
      const up = smoothstep(Math.min(1, out / UP)), k = Math.max(0, (out - UP) / (SECONDS - UP)), far = k * k * (1.6 - 0.6 * k);
      return { ...at, x: at.x - 5 * far, y: at.y + (OVER + 0.25 - at.y) * up + 1.4 * k, z: at.z + 0.5 * Math.min(1, up * 2.5) * (1 - Math.min(1, k * 3)) - 13 * far, tilt: at.tilt * (1 - up) + 0.3 * k, size: at.size * (1 - k) ** 1.2 + 0.001 };
    },
  });
}
