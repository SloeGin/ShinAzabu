// The ship itself: hull, floor, the far wall and the left end with their portholes, the ceiling strip above them, the low rim toward the
// camera and the airlock at the right end. Walls are drawn from the inside only, so the camera may go behind them.
import { toon, toonMat, basic, ctex, decal, fplane, glassMaterial, outlineMaterial } from "../../scene/style.js";
import { C, LIT, COOL, add, box, group, rrect, extr, upright, slab, flat, inward, line } from "./kit.js";
import { DEPTH as D, CORNER as RC, PANEL, PANEL_FROM } from "./arrange.js";

const PI = Math.PI, R = () => globalThis.THREE;
/** Height of the walls; how thick the hull stands around the floor. */
export const H = 3.7, SKIN = 0.34;
/** Half the opening the rim leaves for the airlock: its ends are inside the hatch's frame. */
const GAP = 0.77;

const floorTexture = () => ctex(512, 512, (g, w) => {
  const h = w / 2; g.fillStyle = "#dedbd5"; g.fillRect(0, 0, w, w); g.fillStyle = "#d4d1cb"; g.fillRect(0, 0, h, h); g.fillRect(h, h, h, h);
  g.strokeStyle = "#b3b2b4"; g.lineWidth = 5; for (const x of [0, h]) for (const y of [0, h]) g.strokeRect(x, y, h, h);
  g.fillStyle = "#a5a5ab"; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.beginPath(); g.arc(i * w / 4 + (i % 2 ? 108 : 20), j * w / 4 + (j % 2 ? 108 : 20), 4, 0, 7); g.fill(); }
});

/** A wall in XY, looking to +z, with rounded windows. */
function wall(p, len, windows) {
  const T = R(), s = new T.Shape(); s.moveTo(-len / 2, 0); s.lineTo(len / 2, 0); s.lineTo(len / 2, H); s.lineTo(-len / 2, H); s.closePath();
  for (const o of windows) s.holes.push(rrect(o.w, o.h, o.r, o.x, o.y, T.Path));
  const m = add(p, new T.ShapeGeometry(s, 10), C.shell); m.castShadow = false; m.name = "wall";
  for (const o of windows) {
    const f = group(p, o.x, o.y, 0), ring = (a, b, depth, mat) => { const q = rrect(o.w + 2 * b, o.h + 2 * b, o.r + b); q.holes.push(rrect(o.w - 2 * a, o.h - 2 * a, Math.max(0.05, o.r - a), 0, 0, T.Path)); const e = add(f, inward(extr(q, depth, 10)), mat); e.name = "wall"; e.castShadow = false; return e; };
    ring(0, o.band + 0.022, 0.05, basic(0x15111f)); ring(0.022, o.band, 0.09, C.white); ring(0.04, 0.0, 0.092, C.shell2);
    const glass = add(f, new T.ShapeGeometry(rrect(o.w, o.h, o.r), 10), glassMaterial()); glass.position.z = 0.01; glass.name = "wall glass"; glass.visible = true;
    const shine = add(f, new T.ShapeGeometry(rrect(0.34, o.h * 0.78, 0.05)), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, depthWrite: false })); shine.position.set(-o.w * 0.22, 0, 0.02); shine.rotation.z = -0.5; shine.name = "wall glass";
  }
}
/** A quarter of the hull seen from inside, h high, its middle at (x, z), from angle a on. */
function corner(p, x, z, a, r, h, color, y = 0) {
  const T = R(), g = new T.CylinderGeometry(r, r, h, 14, 1, true, 0, PI / 2), N = g.attributes.normal, I = g.index.array;
  for (let i = 0; i < N.count; i++) N.setXYZ(i, -N.getX(i), -N.getY(i), -N.getZ(i));
  for (let i = 0; i < I.length; i += 3) { const t = I[i]; I[i] = I[i + 1]; I[i + 1] = t; }
  const m = add(p, g, color); m.position.set(x, y + h / 2, z); m.rotation.y = a; m.castShadow = false; m.name = "wall";
}

/**
 * One band around half the ship (the right end from `from` on, its near corner, the near side, the other corner), `inner` inside the
 * floor's edge to `outer` outside it, grown by q. In one piece: parts laid end to end would each draw their outline across the joint.
 */
function around(w, inner, outer, q, from = D / 2 - RC) {
  const s = new (R().Shape)(), x = w / 2, y = D / 2, end = from + q, o = outer + q, n = inner + q;
  s.moveTo(x + o, end); s.lineTo(x + o, RC - y); s.absarc(x - RC, RC - y, RC + o, 0, -PI / 2, true); s.lineTo(RC - x, -y - o); s.absarc(RC - x, RC - y, RC + o, -PI / 2, -PI, true);
  s.lineTo(-x - o, RC - y + q); s.lineTo(n - x, RC - y + q); s.absarc(RC - x, RC - y, RC - n, -PI, -PI / 2, false); s.lineTo(x - RC, n - y); s.absarc(x - RC, RC - y, RC - n, -PI / 2, 0, false); s.lineTo(x - n, end); s.closePath(); return s;
}

/** Still parts go into g (to be baked). → { doors: the two leaves of the airlock, logoWall: where the logo's panel hangs } */
export function buildHull(g, plan) {
  const T = R(), w = plan.floor.w, { left: L, right } = plan.own, cx = L + w / 2, oz = plan.center.z, B = oz - D / 2, F = oz + D / 2;
  // below: the hull with its orange line
  slab(g, w + 1.0, 1.5, D + 1.0, RC + 0.5, C.shell, cx, -1.62, oz, 0.03); slab(g, w + 1.12, 0.2, D + 1.12, RC + 0.55, C.orange, cx, -1.5, oz, 0.02); slab(g, w - 2, 1.0, D - 2, RC, C.grey, cx, -2.6, oz, 0.03);
  const map = floorTexture(); map.wrapS = map.wrapT = T.RepeatWrapping; map.repeat.set(1 / 2.5, 1 / 2.5);
  flat(g, rrect(w, D, RC), toonMat({ map, color: 0xf0ebe1 }), cx, 0, oz).name = "floor";
  const lane = fplane(g, w - 3.2, 2.1, decal(toonMat({ color: C.floor })), cx + 0.6, 0.006, oz); lane.name = "floor";
  for (const s of [-1, 1]) line(g, w - 3.2, 0.02, 0.07, cx + 0.6, 0.004, oz + s * 1.08).name = "floor";

  // the far wall: panel 0 carries the logo, every other one a porthole
  const len = w - 2 * RC, n = Math.round((len - 0.8) / PANEL), at = (i) => L + PANEL_FROM + PANEL * (i + 0.5);
  const far = group(g, cx, 0, B), side = group(g, L, 0, oz, PI / 2);
  wall(far, len, Array.from({ length: n - 1 }, (_, i) => ({ x: at(i + 1) - cx, y: 2.05, w: PANEL - 1.05, h: 2.05, r: 0.95, band: 0.17 })));
  wall(side, D - 2 * RC, [{ x: 0, y: 2.02, w: D - 2 * RC - 0.7, h: 3.0, r: 1.4, band: 0.22 }]);
  corner(g, L + RC, B + RC, PI, RC, H, C.shell); corner(g, right - RC, B + RC, PI / 2, RC, H, C.shell);
  const strip = (p, l, h, y, z, m) => { const s = add(p, new T.PlaneGeometry(l, h), m); s.position.set(0, y + h / 2, z); s.name = "wall"; s.castShadow = false; return s; };
  strip(far, len, 0.5, 0, 0.06, C.shell2); strip(far, len, 0.05, 0.5, 0.07, basic(COOL));
  for (let i = 1; i < n; i++) { const r = group(far, at(i) - PANEL / 2 - cx, 0, 0); strip(r, 0.34, H, 0, 0.05, C.shell2); strip(r, 0.07, 2.4, 0.75, 0.07, basic(COOL)); }
  // the little ceiling along the portholes
  for (const [l, x, z, ry] of [[len + 0.02, cx, B, 0], [D - 2 * RC + 0.02, L, oz, PI / 2]]) { const c = group(g, x, 0, z, ry); line(c, l - 0.2, 0.05, 0.12, 0, H - 0.05, 0.5, LIT); }
  upright(g, (q) => around(w, 0.66, SKIN, q), 0.24, C.shell, cx, H, oz, 0.024, 14).rotation.z = PI;

  // the low rim: near side, right end, and round the corners
  upright(g, (q) => around(w, 0.17, 0.13, q, -GAP), 0.34, C.shell, cx, 0, oz, 0.02, 14);
  box(g, 0.3, 0.34, D / 2 - RC - GAP, C.shell, right + 0.02, 0, oz - (D / 2 - RC + GAP) / 2, 0.02);

  // the airlock, set into the rim, its sill level with the floor: a round hatch with two leaves that slide into its frame
  const lock = group(g, right + 0.17, 1.17, oz, -PI / 2), hatch = (iw, ih, r, band, depth, m, z, t = 0.02) => { const mk = (q) => { const s = rrect(iw + 2 * (band + q), ih + 2 * (band + q), r + band + q); s.holes.push(rrect(iw - 2 * q, ih - 2 * q, r - q, 0, 0, T.Path)); return extr(s, depth + 2 * q, 12); }; const f = add(lock, mk(0), m); f.position.z = z; add(f, mk(t), outlineMaterial()).position.z = -t; };
  hatch(2.0, 2.3, 1.0, 0.3, 0.5, C.white, -0.1); hatch(2.36, 2.66, 1.18, 0.1, 0.44, C.orange, 0.02);
  add(lock, new T.ShapeGeometry(rrect(2.0, 2.3, 1.0), 12), basic(0x0b1020)).position.z = -0.06; fplane(g, 0.7, 1.7, decal(toonMat({ color: C.dark })), right - 0.62, 0.007, oz).name = "floor";
  const doors = [-1, 1].map((s) => {
    const leaf = new T.Shape(); leaf.moveTo(0, -1.15); leaf.absarc(0, -0.15, 1.0, -PI / 2, 0); leaf.absarc(0, 0.15, 1.0, 0, PI / 2); leaf.closePath();
    const h = group(lock, s, 0, 0.05), m = new T.Mesh(extr(leaf, 0.12, 12), toon(C.grey)); h.userData.live = true; h.name = "airlock door"; h.rotation.y = 0;
    m.position.x = -s; m.receiveShadow = true; if (s < 0) { m.rotation.z = PI; } h.add(m); return h;
  });
  return { doors, logoWall: { x: at(0), y: 2.05, z: B, w: PANEL - 0.9 } };
}
