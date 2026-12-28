// The clearing without its desks (Shell in theme.d.ts): ground, furniture grown from the forest, the trees around it.
import { C, makeKit } from "./kit.js";
import { createLife } from "./life.js";
import { SOFA, SOFA_Y, CHAIR_Y, STOOL_Y, DEPTH } from "./arrange.js";

const INK = Object.freeze({ mid: "#d8c48a", hi: "#f4e8bc", lo: "#b89850", name: "#f4e8c8", jp: "#a8e0c0", line: "#8a7a4a" });

export const makeShell = (sdk) => function buildShell(ctx, plan) {
  const K = makeKit(sdk), { T, PI } = K, { toon, basic, bx, cy, cn, ic, rod, ctex, decal, toonMat, vplane, glowSprite, lightPool, mulberry32, outlineMaterial } = sdk.style, { group, add, rrect, slab, flat, bake, free } = sdk.shapes, { LOGOS } = sdk.logo;
  const g = group(ctx.scene), o = plan.own, L = o.left, R = o.right, X = o.tail, oz = plan.center.z, B = oz - DEPTH / 2, F = oz + DEPTH / 2, w = R - L, mid = (L + R) / 2, rnd = mulberry32(4242);
  g.name = "jungle";
  const lamps = [];
  const lamp = (color, x, y, z, intensity, distance, size = 1.6, pool = null) => {
    const s = glowSprite(color, size, 0.55); s.position.set(x, y, z); s.userData.live = true; g.add(s); const pools = [];
    if (pool) { const q = lightPool(pool, pool, color, 0.24, 0.03); q.position.x = x; q.position.z = z; q.userData.live = true; g.add(q); pools.push(q); }
    lamps.push(ctx.lights.add({ type: "stall", point: { color, intensity, distance, x, y, z, parent: g }, sprites: [s], pools, glows: [] }));
  };

  // ---- ground: forest floor, clearing, path of stones ----
  const ground = flat(g, rrect(w + 190, 190, 30), toon(0x2b5a3c), mid, -0.06, oz - 20); ground.name = "floor forest";
  const edge = new T.Shape(), n = 44, hw = w / 2 + 0.7, hd = DEPTH / 2 + 0.6;
  for (let i = 0; i <= n; i++) { const a = (i / n) * PI * 2, c = Math.cos(a), s = Math.sin(a), k = 1 / Math.pow(Math.pow(Math.abs(c), 8) + Math.pow(Math.abs(s), 8), 1 / 8), bump = i % n ? 1 + Math.sin(i * 2.7) * 0.012 : 1, x = c * k * hw * bump, y = s * k * hd * bump; if (i) edge.lineTo(x, y); else edge.moveTo(x, y); }
  flat(g, edge, decal(toonMat({ color: 0x4f8f50 })), mid, -0.02, oz).name = "floor clearing";
  const path = new T.Shape(); path.moveTo(-w / 2 + 3.6, -0.75); for (let i = 0; i <= 24; i++) path.lineTo(-w / 2 + 3.6 + (i / 24) * (w - 2.8), -0.82 + Math.sin(i * 1.9) * 0.1); for (let i = 24; i >= 0; i--) path.lineTo(-w / 2 + 3.6 + (i / 24) * (w - 2.8), 0.82 + Math.sin(i * 2.3) * 0.1);
  flat(g, path, decal(toonMat({ color: 0x8a7650 })), mid, -0.005, oz).name = "floor path";
  for (let x = L + 4.4; x < R - 0.6; x += 0.92) { const s = cy(g, 0.27 + rnd() * 0.1, 0.3 + rnd() * 0.1, 0.055, C.stone, x, 0, oz + (rnd() - 0.5) * 0.85, 0.008, 8); s.name = "floor"; }
  for (let i = 0; i < w * 2.6; i++) { const x = L + 0.6 + rnd() * (w - 1.2), z = B + 0.4 + rnd() * (DEPTH - 0.8); if (Math.abs(z - oz) > 1.1) cn(g, 0.035, 0.12, C.lime, x, 0, z, 0, 4); }

  // ---- lounge: mossy logs, a stump, the sign with the logo ----
  const log = (p, len, cushions, cw) => {
    slab(p, len, 0.3, 0.86, 0.2, C.bark, 0, 0, 0.0); for (let i = 0; i < cushions; i++) slab(p, cw - 0.05, SOFA_Y - 0.31, 0.9, 0.16, [C.moss, C.mossDark, C.moss][i % 3], (i - (cushions - 1) / 2) * cw, 0.31, 0.06);
    const b = rod(p, [-len / 2 - 0.12, 0.6, -0.36], [len / 2 + 0.12, 0.6, -0.36], 0.21, C.bark, 0.016, 10); b.name = ""; for (const s of [-1, 1]) { const e = cy(p, 0.17, 0.17, 0.02, C.woodLight, 0, 0, 0, 0, 12); e.rotation.z = PI / 2; e.position.set(s * (len / 2 + 0.135), 0.6, -0.36); }
    K.glowshroom(p, -len / 2 + 0.2, -0.52, 1.05, C.glowTeal); K.glowshroom(p, len / 2 - 0.35, -0.55, 0.92, C.glowPink);
  };
  log(group(g, o.sofa, 0, B + 1.4), 3 * SOFA.cushion + 0.1, 3, SOFA.cushion); log(group(g, L + 1.95, 0, oz - 2.85, PI / 2), 2 * SOFA.side + 0.1, 2, SOFA.side);
  const stump = group(g, o.coffee.x, 0, o.coffee.z); cy(stump, 0.44, 0.52, 0.36, C.bark, 0, 0, 0, 0.016, 12); cy(stump, 0.4, 0.4, 0.02, C.woodLight, 0, 0.362, 0, 0, 16); cy(stump, 0.07, 0.05, 0.1, C.cream, 0.18, 0.384, 0.1, 0.008, 10); cy(stump, 0.07, 0.05, 0.1, C.sky, -0.16, 0.384, 0.12, 0.008, 10); for (let i = 0; i < 4; i++) K.ell(stump, 0.045, 0.045, 0.045, [C.red, C.lilac][i % 2], -0.02 + (i % 2) * 0.08, 0.425, -0.14 + (i >> 1) * 0.07, 0.006);
  const sx = o.sofa, sw = 4.2; for (const s of [-1, 1]) { rod(g, [sx + s * (sw / 2 + 0.05), -0.05, B - 0.05], [sx + s * (sw / 2 - 0.05), 3.5, B - 0.05], 0.11, C.bark, 0.016, 8); } rod(g, [sx - sw / 2 - 0.35, 3.3, B - 0.05], [sx + sw / 2 + 0.35, 3.36, B - 0.05], 0.09, C.bark, 0.016, 8);
  bx(g, sw - 0.5, 1.28, 0.09, C.barkDark, sx, 1.84, B + 0.02, 0.018); for (const s of [-1, 1]) rod(g, [sx + s * 1.4, 3.1, B + 0.02], [sx + s * 1.4, 3.3, B - 0.02], 0.025, C.lime, 0, 6);
  const lw = 3.2, logo = new T.Mesh(new T.PlaneGeometry(lw, lw / LOGOS.standard.ratio), new T.MeshBasicMaterial({ map: ctex(1536, 512, (k, a, b) => LOGOS.standard.draw(k, a, b, INK)), transparent: true, color: 0xd8d4cc })); logo.position.set(sx, 2.48, B + 0.085); logo.userData.live = true; logo.name = "logo"; g.add(logo);

  // ---- crystal spring: opens the mods ----
  const spring = group(g, L + 3.0, 0, oz + 2.5); for (let i = 0; i < 11; i++) { const a = i * 0.571; K.rock(spring, Math.cos(a) * 0.62, 0.1, Math.sin(a) * 0.62, 0.17, i, i % 3 ? C.stone : C.stoneDark); }
  const pool = cy(spring, 0.55, 0.55, 0.1, basic(C.water), 0, 0.02, 0, 0, 18); pool.castShadow = false; for (const [a, h, c] of [[0.6, 0.3, C.lilac], [2.7, 0.24, C.glowTeal], [4.6, 0.27, C.glowPink]]) { const k = add(spring, new T.OctahedronGeometry(0.1, 0), c); k.scale.y = h * 9; k.position.set(Math.cos(a) * 0.36, 0.12 + h * 0.5, Math.sin(a) * 0.36); }
  const crystal = group(spring, 0, 1.12, 0); crystal.userData.live = true; const gem = new T.Mesh(new T.OctahedronGeometry(0.2, 0), toonMat({ color: 0x9a86e8, emissive: 0x4a3aa0 })); gem.scale.y = 1.75; crystal.add(gem); const rim = new T.Mesh(new T.OctahedronGeometry(0.222, 0), outlineMaterial()); rim.scale.y = 1.72; crystal.add(rim);

  // ---- reception: a toadstool seat behind a stump desk ----
  const desk = group(g, L + 6.68, 0, oz + 4.88, PI / 4); slab(desk, 1.36, 0.06, 0.52, 0.22, C.wood, 0, 0.66, 0); cy(desk, 0.2, 0.27, 0.66, C.bark, 0.36, 0, 0, 0.014, 9); cy(desk, 0.2, 0.27, 0.66, C.bark, -0.36, 0, 0, 0.014, 9); K.flower(desk, 0.5, 0.05, 0.02, C.pink); cy(desk, 0.05, 0.06, 0.12, C.cream, 0.5, 0.722, 0.05, 0.008, 8); K.ell(desk, 0.1, 0.012, 0.07, C.lime, -0.3, 0.735, 0.05, 0.005);
  K.toadstool(g, L + 5.86, oz + 4.06, CHAIR_Y, 0.31, toon(C.lilac));

  // ---- berry bar: spring water, barrels, fruit; a log to stand glasses on ----
  const bar = group(g, o.kitchen + 0.45, 0, B + 0.66); slab(bar, 4.7, 0.812, 0.74, 0.2, C.stoneDark, 0, 0, 0); slab(bar, 4.8, 0.074, 0.84, 0.24, C.wood, 0, 0.835, 0);
  for (const [x, c] of [[-1.9, C.red], [-1.35, C.lilac]]) { cy(bar, 0.2, 0.2, 0.44, C.wood, x, 0.92, -0.05, 0.014, 12); for (const y of [1.0, 1.22]) cy(bar, 0.212, 0.212, 0.035, C.barkDark, x, y, -0.05, 0, 12); K.ell(bar, 0.05, 0.05, 0.05, c, x, 1.14, 0.17, 0.008); rod(bar, [x, 1.04, 0.12], [x, 1.02, 0.25], 0.022, C.gold, 0.006, 6); }
  slab(bar, 0.9, 0.09, 0.5, 0.2, C.wood, 0.1, 0.925, 0); for (let i = 0; i < 9; i++) K.ell(bar, 0.085, 0.085, 0.085, [C.orange, C.red, C.lime, C.gold][i % 4], -0.16 + (i % 4) * 0.17 + (i > 7 ? 0.25 : 0), 1.07 + (i > 7 ? 0.12 : 0), -0.09 + ((i >> 2) % 2) * 0.17, 0.008);
  for (let i = 0; i < 4; i++) cy(bar, 0.055, 0.04, 0.13, [C.sky, C.pink][i % 2], 1.0 + i * 0.16, 0.92, 0.1 - (i % 2) * 0.12, 0.007, 10); K.toucan(bar, 1.95, 0.91, 0, 0.5);
  const isl = group(g, o.kitchen, 0, oz - 2.85); rod(isl, [-1.32, 0.45, 0], [1.32, 0.45, 0], 0.32, C.bark, 0.018, 12); slab(isl, 2.75, 0.07, 0.72, 0.2, C.woodLight, 0, 0.8, 0); for (const s of [-1, 1]) K.ell(isl, 0.2, 0.05, 0.16, C.moss, s * 0.9, 0.79, 0.33, 0); for (const x of [-0.9, 0.2, 1.0]) cy(isl, 0.055, 0.04, 0.13, C.cream, x, 0.872, 0.08, 0.007, 10);
  for (const u of [-1.1, 0, 1.1]) K.toadstool(g, o.kitchen + u, oz - 1.92, STOOL_Y, 0.25, toon([C.red, C.orange, C.pink][Math.round(u) + 1]));

  // ---- nook with animals, chest under flowers, vine gate ----
  const nook = group(g, X + 5.72, 0, oz + 4.35); slab(nook, 0.66, 0.1, 2.5, 0.26, C.mossDark, 0, 0, 0); K.fox(group(nook, 0, 0.1, -0.75, 0.9)); K.rabbit(group(nook, -0.05, 0.1, 0.15, 0.5)); K.rabbit(group(nook, 0.08, 0.1, 0.62, 1.0), C.woodLight); K.turtle(group(nook, 0, 0.1, 1.0 - 0.02, 0.3)).scale.setScalar(0.62);
  const chest = group(g, X + 7.95, 0, F - 1.08); slab(chest, 1.7, 0.1, 0.8, 0.3, C.mossDark, 0, 0, 0); bx(chest, 0.74, 0.32, 0.46, C.wood, -0.3, 0.1, 0, 0.014); const lid = add(chest, new T.CylinderGeometry(0.23, 0.23, 0.74, 12, 1, false, 0, PI), C.wood); lid.rotation.set(0, 0, PI / 2); lid.position.set(-0.3, 0.43, 0); bx(chest, 0.1, 0.13, 0.03, C.gold, -0.3, 0.32, 0.245, 0.006); for (let i = 0; i < 4; i++) K.flower(chest, 0.28 + (i % 2) * 0.24, -0.16 + (i >> 1) * 0.28, 0.42 + i * 0.05, [C.pink, C.sky, C.gold, C.lilac][i], i); 
  const gate = group(g, R - 0.12, 0, oz); for (const s of [-1, 1]) { rod(gate, [0, -0.05, s * 0.95], [0, 1.6, s * 0.86], 0.15, C.bark, 0.018, 9); rod(gate, [0, 1.5, s * 0.87], [0, 2.3, s * 0.42], 0.13, C.bark, 0.018, 9); K.fern(gate, 0.1, s * 1.25, 0.5, 5 + s); } rod(gate, [0, 2.26, -0.5], [0, 2.26, 0.5], 0.13, C.bark, 0.018, 9);
  for (let i = 0; i < 9; i++) { const a = PI * (i / 8), y = 1.35 + Math.sin(a) * 1.05, z = Math.cos(a) * 0.86; K.ell(gate, 0.17, 0.13, 0.17, i % 2 ? C.leaf : C.leafDark, 0, y, z, 0.012); K.ell(gate, 0.065, 0.065, 0.065, [C.pink, C.gold, C.lilac][i % 3], -0.17, y + 0.03, z, 0); K.ell(gate, 0.065, 0.065, 0.065, [C.pink, C.gold, C.lilac][i % 3], 0.17, y + 0.03, z, 0); }
  const veil = new T.Mesh(new T.PlaneGeometry(1.44, 2.0), new T.MeshBasicMaterial({ color: 0x74dcc8, transparent: true, opacity: 0.34, side: T.DoubleSide, depthWrite: false })); veil.rotation.y = PI / 2; veil.position.set(0, 1.02, 0); veil.userData.live = true; gate.add(veil);

  // ---- the two mod places: a sleeping foal's bed; a fairy ring ----
  const place = (which) => { const { box: b, facing } = plan.modSlots[which], s = group(g, (b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2, facing); s.userData.live = true; return s; };
  const filled = { meeting: place("meeting"), near: place("near") }, taken = { meeting: null, near: null };
  { const p = filled.meeting; slab(p, 2.9, 0.12, 2.0, 0.9, C.mossDark, 0, 0, 0.1); slab(p, 2.4, 0.1, 1.55, 0.7, C.moss, 0, 0.13, 0.1); const s = K.sleeper(group(p, -0.1, 0.2, -0.1, 1.05)); s.scale.setScalar(1.1); for (let i = 0; i < 9; i++) { const a = 0.4 + i * 0.66; K.flower(p, Math.cos(a) * 1.5, 0.05 + Math.sin(a) * 1.05, 0.28 + (i % 3) * 0.1, [C.pink, C.lilac, C.sky][i % 3], i); }
    rod(p, [-1.65, -0.05, -1.2], [-1.0, 2.2, -1.1], 0.09, C.bark, 0.014, 8); rod(p, [1.65, -0.05, -1.2], [1.0, 2.2, -1.1], 0.09, C.bark, 0.014, 8); rod(p, [-1.05, 2.15, -1.1], [1.05, 2.15, -1.1], 0.08, C.bark, 0.014, 8); for (let i = 0; i < 7; i++) { const x = -1.05 + i * 0.35; K.ell(p, 0.24, 0.17, 0.24, i % 2 ? C.leaf : C.leafDark, x, 2.22 + (i % 3) * 0.06, -1.1, 0.014); rod(p, [x, 2.1, -1.0], [x, 1.62 - (i % 2) * 0.22, -1.0], 0.014, C.lime, 0, 4); K.glow(p, 0.05, [C.glowGold, C.glowPink, C.glowTeal][i % 3], x, 1.6 - (i % 2) * 0.22, -1.0); } }
  { const p = filled.near; for (let i = 0; i < 11; i++) { const a = i * 0.571; if (i % 3 === 1) K.glowshroom(p, Math.cos(a) * 1.45, Math.sin(a) * 1.05, 0.42, [C.glowTeal, C.glowPink][i % 2]); else K.toadstool(p, Math.cos(a) * 1.45, Math.sin(a) * 1.05, 0.26 + (i % 2) * 0.1, 0.17, toon([C.red, C.orange, C.lilac][i % 3])); }
    K.fawn(group(p, -0.35, 0, 0.0, PI + 0.5)).scale.setScalar(0.86); K.rabbit(group(p, 0.62, 0, -0.28, PI - 0.4)); K.frog(group(p, 0.3, 0, 0.42, PI)); }
  bake(filled.meeting); bake(filled.near);

  // ---- the rim: ferns, stones and flowers, low toward the camera ----
  for (let x = L + 0.3; x < R; x += 0.85) { const s = Math.floor(x * 13 + 999); if (rnd() < 0.62) K.fern(g, x, F + 0.35 + rnd() * 0.5, 0.34 + rnd() * 0.14, s); else K.rock(g, x, 0.04, F + 0.3, 0.2 + rnd() * 0.1, s); if (rnd() < 0.5) K.flower(g, x + 0.3, F + 0.75, 0.26, [C.pink, C.gold, C.sky, C.lilac][s & 3], s); }
  for (let z = B + 0.8; z < F; z += 0.95) { if (Math.abs(z - oz) > 1.5) K.fern(g, R + 0.4, z, 0.4, Math.floor(z * 31 + 500)); K.bush(g, L - 0.55, z, 0.5, Math.floor(z * 17 + 700)); }
  for (let x = L + 0.2; x < R; x += 0.9) { if (Math.abs(x - sx) > 2.4) K.fern(g, x, B + 0.05 - 0.35, 0.42, Math.floor(x * 7 + 300), C.leafBlue); if (rnd() < 0.4) K.glowshroom(g, x + 0.4, B - 0.55, 0.3 + rnd() * 0.25, [C.glowTeal, C.glowPink][Math.floor(rnd() * 2)]); }

  // ---- the meadow before the clearing: low, so that it hides nobody; the unicorns' way stays free ----
  for (let i = 0; i < 30 + w * 2.4; i++) {
    const x = L - 7 + rnd() * (w + 13), z = F + (rnd() < 0.3 ? 1.3 + rnd() * 0.7 : 5.4 + rnd() * 9), s = Math.floor(rnd() * 9999), kind = rnd();
    if (kind < 0.42) K.fern(g, x, z, 0.4 + rnd() * 0.35, s); else if (kind < 0.6) K.glowshroom(g, x, z, 0.3 + rnd() * 0.4, [C.glowTeal, C.glowPink, C.lilac][s % 3]); else if (kind < 0.68) K.bush(g, x, z, 0.42, s); else if (kind < 0.76) K.rock(g, x, 0.05, z, 0.25 + rnd() * 0.3, s, s % 2 ? C.stone : C.stoneDark);
    else for (let k = 0; k < 5; k++) K.flower(g, x + (rnd() - 0.5) * 1.1, z + (rnd() - 0.5) * 0.9, 0.25 + rnd() * 0.2, [C.pink, C.gold, C.sky, C.lilac][(s + (k >> 1)) % 4], k);
  }
  const herd = group(g, mid - w * 0.12, 0, F + 7.2, 0.8); K.fawn(herd).scale.setScalar(1.1); K.fawn(group(herd, 1.1, 0, -0.5, 0.9)).scale.setScalar(0.78); K.rabbit(group(g, mid + 2.5, 0, F + 6.2, 0.6)).scale.setScalar(1.3); K.rabbit(group(g, mid + 3.3, 0, F + 6.6, -0.4), C.woodLight).scale.setScalar(1.25); K.turtle(group(g, L + 5, 0, F + 5.8, 0.9)); K.fox(group(g, R - 3, 0, F + 6.4, 0.2)).scale.setScalar(1.2);

  // ---- the forest behind: waterfall, great trees; plain ones as instances; far hills ----
  const far = group(g); far.userData.live = true; far.name = "forest";
  const life = createLife(sdk, K, g, { left: L, right: R, oz, back: B, front: F });
  const fx = o.kitchen - 0.6, fz = B - 8.6; for (let i = 0; i < 13; i++) { const s = i % 2 ? 1 : -1, k = i >> 1; K.rock(far, fx + s * (2.4 + (k % 3) * 0.7), 0.7 + k * 0.95, fz - 0.4 - (k % 2) * 0.7, 1.55 - k * 0.06, i * 1.7, i % 3 ? C.stone : C.stoneDark, 0.03); } bx(far, 3.4, 6.2, 1.2, C.stoneDark, fx, -0.1, fz - 0.9, 0.03);
  const sheet = vplane(far, 3.0, 6.3, life.waterMat, fx, 3.1, fz - 0.2); sheet.userData.live = true; flat(far, rrect(6.4, 3.2, 1.5), basic(C.water), fx, 0.0, fz + 1.35).name = "floor pool"; life.fall = [fx, 0.02, fz + 0.1];
  for (let i = 0; i < 10; i++) K.rock(far, fx + Math.cos(i * 0.63) * 3.35, 0.05, fz + 1.35 + Math.sin(i * 0.63) * 1.8, 0.34, i, C.stone);
  for (const [x, z, c] of [[fx - 1.6, fz + 2.1, C.pink], [fx + 1.2, fz + 2.3, C.lilac]]) { cy(far, 0.36, 0.36, 0.03, C.leaf, x, 0.03, z, 0, 14); for (let i = 0; i < 6; i++) K.ell(far, 0.06, 0.1, 0.05, c, x + Math.cos(i * 1.05) * 0.09, 0.13, z + Math.sin(i * 1.05) * 0.09, 0); }
  K.giant(far, L - 2.9, B - 1.6, 9.5, 1.0, 11); K.giant(far, L + 9.6, B - 6.2, 10.5, 1.15, 23); K.giant(far, R + 4.6, B - 6.4, 10, 1.05, 37); if (w > 34) K.giant(far, L + w * 0.55, B - 6.8, 11, 1.1, 51);
  K.unicorn(group(far, L + 4.6, 0, B - 5.2, 1.0), { graze: true, mane: [C.gold, C.orange, C.pink] }); K.fawn(group(far, fx + 4.4, 0, fz + 2.6, -0.5)); K.fawn(group(far, fx + 5.4, 0, fz + 1.7, 0.7)).scale.setScalar(0.8); K.toucan(far, L + 10.6, 0.98, B - 4.6, 0.6); K.rock(far, L + 10.6, 0.4, B - 4.6, 0.75, 3);
  for (let i = 0; i < 40 + w; i++) { const x = L - 6 + rnd() * (w + 10), z = B - 5.6 - rnd() * 8, s = Math.floor(rnd() * 9999); if (Math.abs(x - fx) < 5 || Math.hypot(x - L - 4.6, z - B + 5.2) < 1.3) continue; if (s % 5 < 3) K.fern(far, x, z, 0.6 + rnd() * 0.4, s, s % 2 ? C.leafBlue : C.leaf); else K.glowshroom(far, x, z, 0.5 + rnd() * 0.6, [C.glowTeal, C.glowPink, C.lilac][s % 3]); }
  bake(far);
  // shafts of light between the crowns
  const ray = new T.MeshBasicMaterial({ map: ctex(64, 256, (k, a, b) => { const q = k.createLinearGradient(0, 0, 0, b); q.addColorStop(0, "rgba(255,240,190,.5)"); q.addColorStop(1, "rgba(255,240,190,0)"); k.fillStyle = q; k.beginPath(); k.moveTo(a * 0.38, 0); k.lineTo(a * 0.62, 0); k.lineTo(a, b); k.lineTo(0, b); k.fill(); }), transparent: true, opacity: 0.3, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }), shafts = [];
  for (let i = 0; i < 5; i++) { const q = vplane(g, 3.4, 13, ray, L + 1.5 + (i / 4) * (w - 7), 6.2, B - 5 - (i % 2) * 2, 0.35); q.rotation.z = -0.3; q.userData.live = true; q.name = "light"; shafts.push(q); }
  const trees = Math.round(70 + w * 1.6), D = new T.Object3D(), forest = [], put = (x, z, h) => forest.push([x, z, h]);
  for (let i = 0; i < trees * 4 && forest.length < trees; i++) { const x = L - 34 + rnd() * (w + 68), z = B - 8.5 - rnd() * 34, h = 5.5 + rnd() * 5; if (Math.abs(x - fx) < 4.4 && z > fz - 3.5) continue; if (forest.every(([a, b]) => Math.hypot(a - x, b - z) > 1.9)) put(x, z, h); }
  const backTrees = forest.length; for (let i = 0; i < 26; i++) put(L - 5 - rnd() * 24, B - 4 + rnd() * 26, 5 + rnd() * 4.5);
  const layer = (geo, m, c, name) => { const q = new T.InstancedMesh(geo, m, c); q.frustumCulled = false; q.name = name; q.userData.live = true; g.add(q); return q; };
  const trunks = layer(new T.CylinderGeometry(0.2, 0.34, 1, 7), toon(C.barkDark), forest.length, "trunks"), crowns = layer(new T.IcosahedronGeometry(1, 1), toonMat({ color: 0xffffff }), forest.length * 3, "crowns"), hue = new T.Color(), HUES = [0x2f7f55, 0x23684a, 0x3a9464, 0x2a7478, 0x4a6f9a, 0x7a5a9c];
  forest.forEach(([x, z, h], i) => { D.rotation.set(0, i, 0); D.position.set(x, h / 2 - 0.2, z); D.scale.set(1, h, 1); D.updateMatrix(); trunks.setMatrixAt(i, D.matrix); for (let k = 0; k < 3; k++) { const s = 1.9 - k * 0.42 + rnd() * 0.5; D.position.set(x + (rnd() - 0.5) * 1.5, h - 0.9 + k * 1.15, z + (rnd() - 0.5) * 1.5); D.scale.set(s, s * 0.78, s); D.updateMatrix(); crowns.setMatrixAt(i * 3 + k, D.matrix); crowns.setColorAt(i * 3 + k, hue.setHex(HUES[Math.floor(rnd() * (rnd() < 0.25 ? 6 : 4))])); } });
  const hills = layer(new T.SphereGeometry(1, 16, 8), toonMat({ color: 0xffffff }), 9, "hills"); for (let i = 0; i < 9; i++) { D.rotation.set(0, 0, 0); D.position.set(L - 46 + i * ((w + 92) / 8), -3, B - 50 - (i % 3) * 9); D.scale.set(17, 13 + (i % 4) * 4, 9); D.updateMatrix(); hills.setMatrixAt(i, D.matrix); hills.setColorAt(i, hue.setHex([0x4a8a86, 0x5a7ea0, 0x3f7a70][i % 3])); }

  // ---- lamps ----
  lamp(0x8af0dc, o.sofa - 1.6, 1.3, B + 0.9, 0.7, 6, 1.5); lamp(0xb49cff, L + 3.0, 1.25, oz + 2.5, 0.75, 6, 1.9, 1.7); lamp(0xffd890, L + 7.6, 2.3, oz + 5.8, 0.5, 5, 0.5); lamp(0xffb060, o.kitchen + 0.4, 2.5, B + 1.9, 0.5, 7, 0.9); lamp(0x8af0dc, R - 0.5, 1.4, oz, 0.6, 6, 1.6); if (w > 28) lamp(0xffd890, L + w * 0.5, 2.6, oz, 0.6, 8, 0.5);
  bake(g);

  let open = 0, want = 0, disposed = false, eye = null; 
  crowns.onBeforeRender = (r, s, cam) => { if (cam.isPerspectiveCamera) eye = cam.position; };
  const rear = [far, ...shafts, ...life.rear], hour = () => { const at = ctx.now?.() ?? new Date(), h = at.getHours() + at.getMinutes() / 60; ray.opacity = h >= 6 && h < 19 ? 0.3 : 0.1; }; hour();
  life.update(0, 0);
  return {
    group: g, logo, modEntry: crystal, outdoor: { rects: [{ x0: L - 6, x1: R + 6, z0: B - 8, z1: F + 4 }], top: 12, bottom: 0 },
    setDoorOpen(i, x) { if (i === 0) want = x ? 1 : 0; },
    setModSlot(which, spec) { if (disposed || !filled[which]) return null; filled[which].visible = !spec; if (!spec) { if (taken[which]) g.remove(taken[which]); return (taken[which] = null); } return (taken[which] ??= place(which)); },
    modSlotGroup: (which) => taken[which] ?? null,
    pickModEntry(ray) { if (disposed) return null; const h = ray.intersectObject(gem, false)[0]; return h ? { distance: h.distance } : null; },
    update(dt, t) {
      if (disposed) return;
      open += Math.max(-dt / 0.6, Math.min(dt / 0.6, want - open)); veil.material.opacity = 0.34 - open * 0.24;
      crystal.position.y = 1.12 + Math.sin(t * 1.1) * 0.07; crystal.rotation.y = t * 0.5;
      // whatever would stand between the camera and the clearing steps aside: the forest from behind, the trees on the left from the left
      if (eye) { const behind = eye.z < B - 1, side = eye.x < L - 3, n = behind ? 0 : side ? backTrees : forest.length; for (const x of rear) x.visible = !behind; trunks.count = n; crowns.count = n * 3; }
      hour(); life.update(dt, t);
    },
    dispose() { if (disposed) return; disposed = true; for (const l of lamps) ctx.lights.remove(l); for (const s of Object.values(taken)) if (s) g.remove(s); life.dispose(); free(g); },
  };
};
