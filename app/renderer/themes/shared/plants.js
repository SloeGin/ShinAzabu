// Indoor foliage with real leaf outlines (Prompt v4 §9 natural shapes): monstera (cordate, pinnate slits),
// fiddle-leaf fig (violin-shaped, wavy margin), snake plant (upright sword leaves with bands).
// The outline functions are pure and are used both by ShapeGeometry and by canvas drawing (the lounge
// print), so the two always match. §12 geometry check: finite points, no repeated neighbours, first ≠
// last, and the triangulated area within 1% of the shoelace area. Leaves are small objects: no outlines.

import { toonMat, cy, rod, ic, mulberry32 } from "../../scene/style.js";
const R = () => globalThis.THREE;
const PI = Math.PI;
const cl = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- pure outlines (leaf in XY, petiole at origin, tip +y)

/** Monstera deliciosa: heart-shaped blade, pointed tip, basal notch, 5 pinnate slits per side. Length 1. */
export function monsteraOutline({ n = 26, slits = [0.72, 1.12, 1.5, 1.88, 2.26], depth = 0.62, half = 0.032 } = {}) {
  const c = 0.5, R0 = 0.4;
  const r = (phi) => {
    let v = R0 * (1 + 0.12 * Math.cos(phi));
    v *= 1 + 0.28 * Math.exp(-Math.pow(phi / 0.26, 2));                // pointed tip
    v *= 1 - 0.58 * Math.exp(-Math.pow((PI - phi) / 0.3, 2));          // basal sinus (heart)
    return v;
  };
  const pt = (phi, k = 1) => [r(phi) * k * Math.sin(phi), c + r(phi) * k * Math.cos(phi)];
  // events sorted by angle: margin samples outside every slit + each slit as (margin, inner end, margin)
  const ev = [];
  for (let i = 0; i <= n; i++) {
    const phi = (PI * i) / n;
    if (!slits.some((s) => Math.abs(phi - s) <= half + 0.02)) ev.push([phi, pt(phi)]);
  }
  for (const s of slits) ev.push([s - half, pt(s - half)], [s, pt(s + 0.09, 1 - depth)], [s + half, pt(s + half)]);
  ev.sort((a, b) => a[0] - b[0]);
  const right = ev.map((e) => e[1]);
  const left = right.slice(1, -1).reverse().map(([x, y]) => [-x, y]);
  return dedupe([...right, ...left]);
}

/** Fiddle-leaf fig: obovate violin blade, waist below the middle, rounded apex, gently wavy edge. Length 1. */
export function fiddleOutline({ n = 30 } = {}) {
  const hw = (t) => {
    const base = 0.95 * Math.pow(t, 0.55) * Math.pow(Math.max(0, 1 - t), 0.32);
    const waist = 1 - 0.14 * Math.exp(-Math.pow((t - 0.38) / 0.11, 2));
    return 0.42 * base * waist * (1 + 0.035 * Math.sin(t * 26));
  };
  const right = [];
  for (let i = 0; i <= n; i++) { const t = i / n; right.push([hw(t), t]); }
  const left = right.slice(1, -1).reverse().map(([x, y]) => [-x, y]);
  return dedupe([...right, ...left]);
}

/** Snake plant (Sansevieria): long sword leaf, widest low, long pointed tip. Length 1. */
export function snakeOutline({ n = 18 } = {}) {
  const hw = (t) => 0.075 * Math.pow(Math.sin(PI * cl(t * 0.9 + 0.1, 0, 1)), 0.45) * (1 - 0.55 * t);
  const right = [[0.03, 0]];
  for (let i = 1; i <= n; i++) { const t = i / n; right.push([i === n ? 0 : hw(t), t]); }
  const left = right.slice(0, -1).reverse().map(([x, y]) => [-x, y]);
  return dedupe([...right, ...left]);
}

function dedupe(pts) {
  const out = [];
  for (const p of pts) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6) out.push(p); }
  while (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 1e-6) out.pop();
  return out;
}

/** Shoelace area (absolute). */
export function polyArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; a += x0 * y1 - x1 * y0; }
  return Math.abs(a) / 2;
}
/** §12 outline check without THREE: finite, no repeated neighbours, first ≠ last. */
export function checkOutline(pts) {
  const errs = [];
  if (pts.length < 3) errs.push("fewer than 3 points");
  pts.forEach(([x, y], i) => { if (!Number.isFinite(x) || !Number.isFinite(y)) errs.push(`point ${i} not finite`); });
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    if (Math.hypot(x1 - x0, y1 - y0) <= 1e-6) errs.push(i === pts.length - 1 ? "first equals last" : `points ${i},${i + 1} coincide`);
  }
  return errs;
}
export const LEAF_OUTLINES = Object.freeze({ monstera: monsteraOutline, fiddle: fiddleOutline, snake: snakeOutline });

/** Draw an outline on a canvas (same function as the 3D leaf). ox, oy = petiole position in px, s = px per unit. */
export function drawOutline(g, pts, ox, oy, s, rot = 0) {
  const cr = Math.cos(rot), sr = Math.sin(rot);
  g.beginPath();
  pts.forEach(([x, y], i) => {
    const X = ox + (x * cr - y * sr) * s, Y = oy - (x * sr + y * cr) * s;
    i ? g.lineTo(X, Y) : g.moveTo(X, Y);
  });
  g.closePath();
}

// ---------------------------------------------------------------- THREE geometry (+ §12 area check)

/** ShapeGeometry with UVs normalised to the bounding box (§12). Returns { geo, area, shoelace }. */
export function leafGeometry(pts) {
  const T = R();
  const shape = new T.Shape(pts.map(([x, y]) => new T.Vector2(x, y)));
  const geo = new T.ShapeGeometry(shape);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < pos.count; i++) { x0 = Math.min(x0, pos.getX(i)); x1 = Math.max(x1, pos.getX(i)); y0 = Math.min(y0, pos.getY(i)); y1 = Math.max(y1, pos.getY(i)); }
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) - x0) / (x1 - x0 || 1), (pos.getY(i) - y0) / (y1 - y0 || 1));
  return { geo, area: triArea(geo), shoelace: polyArea(pts) };
}
export function triArea(geo) {
  const p = geo.attributes.position, idx = geo.index;
  const n = idx ? idx.count : p.count;
  let a = 0;
  for (let k = 0; k < n; k += 3) {
    const i = idx ? idx.getX(k) : k, j = idx ? idx.getX(k + 1) : k + 1, l = idx ? idx.getX(k + 2) : k + 2;
    a += Math.abs((p.getX(j) - p.getX(i)) * (p.getY(l) - p.getY(i)) - (p.getX(l) - p.getX(i)) * (p.getY(j) - p.getY(i))) / 2;
  }
  return a;
}

// ---------------------------------------------------------------- builders

/**
 * Leaf kit for one floor build: shared leaf geometries + materials, all disposed by the floor.
 * Colours: evergreen foliage from the §7 palette (evergreen shrub 0x4f6a3e 0x46613a) plus two fresher indoor greens.
 */
export function makeLeafKit() {
  const T = R();
  const geos = {}, mats = [];
  for (const k of Object.keys(LEAF_OUTLINES)) {
    const { geo, area, shoelace } = leafGeometry(LEAF_OUTLINES[k]());
    if (Math.abs(area - shoelace) / shoelace > 0.01) console.warn(`leaf ${k}: triangulated area off by > 1%`);
    geos[k] = geo;
  }
  const m = (c, extra = {}) => { const x = toonMat({ color: c, side: T.DoubleSide, ...extra }); mats.push(x); return x; };
  const bands = (() => {
    const c = document.createElement("canvas"); c.width = 32; c.height = 128;
    const g = c.getContext("2d");
    g.fillStyle = "#d8d8d8"; g.fillRect(0, 0, 32, 128);
    const rnd = mulberry32(77);
    for (let y = 4; y < 128; y += 7 + rnd() * 5) { g.fillStyle = `rgba(40,40,40,${0.35 + rnd() * 0.25})`; g.beginPath(); g.ellipse(16, y, 16, 1.6 + rnd() * 1.4, 0, 0, PI * 2); g.fill(); }
    g.fillStyle = "#f2f0d8"; g.fillRect(0, 0, 2, 128); g.fillRect(30, 0, 2, 128);  // pale margin
    return new T.CanvasTexture(c);
  })();
  const kit = {
    geos,
    mon: [m(0x3f7a45), m(0x4c8a4f), m(0x356b3d)],
    fig: [m(0x4f6a3e), m(0x46613a), m(0x5a7d45)],
    snake: [m(0x7fa05a, { map: bands }), m(0x6a9350, { map: bands })],
    stem: m(0x5d7a3a),
    textures: [bands],
    dispose() { for (const g of Object.values(geos)) g.dispose(); for (const x of mats) x.dispose(); bands.dispose(); },
  };
  return kit;
}

function leaf(p, geo, mat, x, y, z, size, yaw, pitch, roll = 0) {
  const T = R();
  const me = new T.Mesh(geo, mat);
  me.scale.setScalar(size);
  me.position.set(x, y, z);
  me.rotation.order = "YXZ";
  me.rotation.set(pitch, yaw, roll);
  me.castShadow = true; me.receiveShadow = true;
  p.add(me);
  return me;
}

/** Pot (tapered cylinder + rim + soil). Returns the soil top height. */
export function pot(p, x, z, r, h, color = 0xb8673e) {
  cy(p, r, r * 0.78, h, color, x, 0, z, 0.016, 16);
  cy(p, r * 1.06, r * 1.06, 0.06, color, x, h - 0.06, z, 0, 16);
  cy(p, r * 0.92, r * 0.92, 0.02, 0x4a3628, x, h - 0.03, z, 0, 12);
  return h;
}

/** Monstera in a pot: 9–12 leaves on arching petioles. s = overall scale (1 ≈ 1.3 tall). */
export function monstera(p, kit, x, z, s = 1, seed = 1, potColor = 0xe6e1d7) {
  const rnd = mulberry32(seed);
  const top = pot(p, x, z, 0.24 * s, 0.42 * s, potColor);
  const n = 9 + Math.floor(rnd() * 4);
  for (let i = 0; i < n; i++) {
    const yaw = (i / n) * PI * 2 + rnd() * 0.5;
    const reach = (0.25 + rnd() * 0.35) * s, hgt = top + (0.45 + rnd() * 0.55) * s;
    const ex = x + Math.sin(yaw) * reach, ez = z + Math.cos(yaw) * reach;
    rod(p, [x + Math.sin(yaw) * 0.05, top, z + Math.cos(yaw) * 0.05], [ex, hgt, ez], 0.012 * s, kit.stem);
    leaf(p, kit.geos.monstera, kit.mon[i % 3], ex, hgt - 0.02, ez, (0.5 + rnd() * 0.2) * s, yaw, 0.6 + rnd() * 0.55, (rnd() - 0.5) * 0.4);
  }
}

/** Fiddle-leaf fig: trunk + 2 branches, leaves clustered up the stems. h ≈ total height. */
export function fiddleFig(p, kit, x, z, h = 1.8, seed = 2, potColor = 0x3a3f4f) {
  const rnd = mulberry32(seed);
  const top = pot(p, x, z, 0.22, 0.4, potColor);
  const stems = [[0, 0, h], [0.18, 0.05, h * 0.78], [-0.12, -0.15, h * 0.66]];
  stems.forEach(([dx, dz, sh], si) => {
    const tx = x + dx, tz = z + dz;
    rod(p, [x, top, z], [tx, sh, tz], si ? 0.018 : 0.028, 0x6a4a36);
    const nl = si ? 6 : 9;
    for (let i = 0; i < nl; i++) {
      const k = 0.35 + (0.65 * i) / nl, yaw = i * 2.4 + rnd() * 0.6;
      const lx = x + dx * k, lz = z + dz * k, ly = top + (sh - top) * k + 0.05;
      leaf(p, kit.geos.fiddle, kit.fig[i % 3], lx + Math.sin(yaw) * 0.04, ly, lz + Math.cos(yaw) * 0.04, 0.34 + rnd() * 0.1, yaw, 0.5 + rnd() * 0.6);
    }
  });
}

/** Snake plant: 7–9 upright banded sword leaves. h = leaf length. */
export function snakePlant(p, kit, x, z, h = 0.9, seed = 3, potColor = 0xd8d2c6, potH = 0.34) {
  const rnd = mulberry32(seed);
  const top = pot(p, x, z, 0.16, potH, potColor);
  const n = 7 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const yaw = rnd() * PI * 2, off = rnd() * 0.08;
    leaf(p, kit.geos.snake, kit.snake[i % 2], x + Math.sin(yaw) * off, top - 0.02, z + Math.cos(yaw) * off,
      h * (0.6 + rnd() * 0.45), yaw, (rnd() - 0.5) * 0.25, (rnd() - 0.5) * 0.3);
  }
}

/** Small desk/shelf plant: low pot + a few icosahedron leaf clumps (small object; no outline). */
export function tinyPlant(p, x, y, z, s = 1, color = 0x5f8a56, potColor = 0xb8673e) {
  cy(p, 0.07 * s, 0.055 * s, 0.1 * s, potColor, x, y, z, 0, 10);
  ic(p, 0.09 * s, color, x, y + 0.16 * s, z);
  ic(p, 0.06 * s, color, x + 0.05 * s, y + 0.22 * s, z - 0.02 * s);
}
