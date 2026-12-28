// Plants, stones and animals in drawn-looking solids. Everything here is still; what moves is in life.js.
export const C = Object.freeze({
  moss: 0x4f8a4c, mossDark: 0x34693f, leaf: 0x3f9a5a, leafDark: 0x23623f, leafBlue: 0x2b7f78, lime: 0x8fbf58,
  bark: 0x6b4a3a, barkDark: 0x4a3230, wood: 0xa8794e, woodLight: 0xc79a66, stone: 0x6f7c80, stoneDark: 0x4e5a62,
  cream: 0xcdbf9f, white: 0xc4c0c8, pink: 0xd77fae, lilac: 0x9d84d6, sky: 0x74b4dc, gold: 0xd9a83e, red: 0xc4524e, orange: 0xd98545, ink: 0x221c2a,
  water: 0x3f9fb8, glowTeal: 0x62d8c8, glowPink: 0xe08ad0, glowGold: 0xe8c860,
});

export function makeKit(sdk) {
  const T = sdk.THREE, { toon, basic, outlineMaterial, bx, cy, cn, ic, rod, mulberry32 } = sdk.style, { group, add } = sdk.shapes;
  const PI = Math.PI;
  /** An ellipsoid with its outline. */
  const ell = (p, rx, ry, rz, m, x, y, z, t = 0.014, tilt = 0) => {
    const e = add(p, new T.SphereGeometry(1, 14, 10), m); e.scale.set(rx, ry, rz); e.position.set(x, y, z); e.rotation.x = tilt;
    if (t) { const o = new T.Mesh(new T.SphereGeometry(1, 14, 10), outlineMaterial()); o.scale.set(rx + t, ry + t, rz + t); o.position.set(x, y, z); o.rotation.x = tilt; p.add(o); }
    return e;
  };
  const glow = (p, r, c, x, y, z) => { const m = new T.Mesh(new T.SphereGeometry(r, 10, 8), basic(c)); m.position.set(x, y, z); p.add(m); return m; };
  const eyes = (p, r, x, y, z) => { for (const s of [-1, 1]) ell(p, r, r * 1.25, r, C.ink, s * x, y, z, 0); };

  /** A toadstool: stem, cap with dots; `top` is how high one sits on it. */
  function toadstool(p, x, z, top, r, cap, dots = true) {
    const g = group(p, x, 0, z), capH = r * 0.62, y = top - capH;
    cy(g, r * 0.36, r * 0.5, y + 0.02, C.cream, 0, 0, 0, 0.012, 10);
    const c = add(g, new T.SphereGeometry(r, 16, 8, 0, PI * 2, 0, PI / 2), cap); c.scale.y = 0.62; c.position.y = y;
    const o = new T.Mesh(new T.SphereGeometry(r + 0.014, 16, 8, 0, PI * 2, 0, PI / 2), outlineMaterial()); o.scale.y = 0.66; o.position.y = y - 0.012; g.add(o);
    const under = add(g, new T.CylinderGeometry(r * 0.97, r * 0.9, 0.03, 16), C.cream); under.position.y = y - 0.012;
    if (dots) for (let i = 0; i < 5; i++) { const a = i * 1.257 + 0.3, k = 0.66; ell(g, r * 0.15, r * 0.07, r * 0.15, C.white, Math.cos(a) * r * k, y + capH * Math.sqrt(1 - k * k), Math.sin(a) * r * k, 0); }
    return g;
  }
  /** A small mushroom whose cap shines. */
  function glowshroom(p, x, z, h, c) { cy(p, h * 0.1, h * 0.14, h * 0.7, C.cream, x, 0, z, 0.008, 7); const m = new T.Mesh(new T.SphereGeometry(h * 0.36, 12, 6, 0, PI * 2, 0, PI / 2), basic(c)); m.position.set(x, h * 0.66, z); p.add(m); }
  /** A fern: leaves in a rosette. */
  function fern(p, x, z, s, seed, m = C.leaf) {
    const rnd = mulberry32(seed), n = 7, g = group(p, x, 0, z);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * PI * 2 + rnd() * 0.4, len = s * (0.8 + rnd() * 0.4), q = group(g, 0, 0, 0, a);
      const l = add(q, new T.ConeGeometry(s * 0.17, len, 4), i % 2 ? m : C.leafDark); l.scale.z = 0.25; l.rotation.x = 0.95 + rnd() * 0.2; l.position.set(0, len * 0.27, len * 0.42);
    }
  }
  function flower(p, x, z, h, c, seed = 1) {
    const g = group(p, x, 0, z, seed); cy(g, 0.014, 0.018, h, C.leafDark, 0, 0, 0, 0, 5);
    for (let i = 0; i < 5; i++) { const a = i * 1.2566; ell(g, 0.05, 0.022, 0.05, c, Math.cos(a) * 0.062, h, Math.sin(a) * 0.062, 0); }
    ell(g, 0.034, 0.03, 0.034, C.gold, 0, h + 0.012, 0, 0);
  }
  function rock(p, x, y, z, r, seed, m = C.stone, t = 0.014) { const k = ic(p, r, m, x, y, z, t); k.rotation.y = seed; k.scale.y = 0.72; return k; }
  function bush(p, x, z, r, seed) { const rnd = mulberry32(seed); for (let i = 0; i < 4; i++) { const b = ic(p, r * (0.6 + rnd() * 0.35), [C.leaf, C.leafDark, C.leafBlue, C.moss][i], x + (rnd() - 0.5) * r * 1.5, r * (0.4 + rnd() * 0.35), z + (rnd() - 0.5) * r, 0.018); b.rotation.set(rnd() * 3, rnd() * 6, rnd() * 3); } }

  /** A very large tree: trunk, roots, crowns, hanging vines with lights. */
  function giant(p, x, z, h, r, seed) {
    const g = group(p, x, 0, z), rnd = mulberry32(seed);
    cy(g, r * 0.62, r, h, C.bark, 0, -0.1, 0, 0.03, 11);
    for (let i = 0; i < 6; i++) { const a = i * 1.047 + rnd() * 0.5, l = r * (1.7 + rnd() * 0.7); rod(g, [Math.cos(a) * r * 0.5, r * 0.95, Math.sin(a) * r * 0.5], [Math.cos(a) * l, -0.12, Math.sin(a) * l], r * 0.24, C.bark, 0.024, 7); }
    for (let i = 0; i < 4; i++) { const a = rnd() * 6.28; ell(g, 0.12, 0.3, 0.12, C.moss, Math.cos(a) * r * 0.86, 1 + rnd() * (h * 0.5), Math.sin(a) * r * 0.86, 0); }
    const crown = [C.leafDark, C.leaf, C.leafBlue, C.mossDark];
    for (let i = 0; i < 8; i++) { const a = i * 0.79 + rnd(), d = r * (1.2 + rnd() * 2.1); ic(g, r * (1.5 + rnd() * 0.9), crown[i % 4], Math.cos(a) * d, h + (rnd() - 0.3) * r * 1.9, Math.sin(a) * d, 0.035); }
    for (let i = 0; i < 6; i++) { const a = i * 1.047 + rnd() * 0.6, d = r * (1.5 + rnd() * 1.2), len = 1.2 + rnd() * 2.2, X = Math.cos(a) * d, Z = Math.sin(a) * d, top = h - r * 0.7; rod(g, [X, top, Z], [X, top - len, Z], 0.026, C.leafDark, 0, 5); glow(g, 0.075, [C.glowTeal, C.glowPink, C.glowGold][i % 3], X, top - len, Z); }
    return g;
  }

  // ---- animals, all looking along +z, on the ground ----
  /** Body, neck and head of a unicorn; without legs when `legs` is false (life.js moves those). */
  function unicorn(p, { legs = true, mane = [C.pink, C.lilac, C.sky], graze = false } = {}) {
    const g = group(p), W = C.white;
    ell(g, 0.29, 0.31, 0.56, W, 0, 1.0, 0, 0.018); ell(g, 0.24, 0.27, 0.26, W, 0, 1.06, 0.36, 0.018);
    const neck = graze ? [0, 0.72, 0.95] : [0, 1.56, 0.68], base = [0, 1.12, 0.42]; rod(g, base, neck, 0.145, W, 0.018, 10);
    const head = group(g, ...neck); head.rotation.x = graze ? 1.05 : 0.42;
    ell(head, 0.145, 0.155, 0.2, W, 0, 0.03, 0.06, 0.016); ell(head, 0.1, 0.1, 0.16, W, 0, -0.015, 0.25, 0.014); ell(head, 0.085, 0.07, 0.05, C.pink, 0, -0.03, 0.385, 0);
    eyes(head, 0.028, 0.127, 0.055, 0.15); for (const s of [-1, 1]) { const e = cn(head, 0.045, 0.15, W, s * 0.085, 0.15, -0.02, 0.01, 6); e.rotation.z = -s * 0.25; }
    const horn = cn(head, 0.042, 0.36, C.gold, 0, 0.15, 0.13, 0.01, 8); horn.rotation.x = 0.42;
    for (let i = 0; i < 6; i++) { const k = i / 5; ell(g, 0.075, 0.115, 0.115, mane[i % 3], (i % 2 ? 0.035 : -0.035), base[1] + (neck[1] - base[1]) * k + 0.12, base[2] + (neck[2] - base[2]) * k - (graze ? 0.02 : 0.13), 0.01); }
    ell(head, 0.07, 0.07, 0.1, mane[0], 0, 0.17, 0.04, 0.008);
    for (let i = 0; i < 6; i++) ell(g, 0.085 - i * 0.006, 0.12, 0.085 - i * 0.004, mane[i % 3], Math.sin(i) * 0.03, 1.1 - i * 0.12, -0.56 - Math.sin(i * 0.5) * 0.16, 0.01);
    if (legs) for (const [x, z] of LEGS) leg(group(g, x, 0.82, z));
    return g;
  }
  const LEGS = [[-0.16, 0.36], [0.16, 0.36], [-0.16, -0.36], [0.16, -0.36]];
  /** A leg that hangs from its hip. */
  function leg(p) { cy(p, 0.085, 0.06, 0.74, C.white, 0, -0.72, 0, 0.014, 9); cy(p, 0.068, 0.08, 0.1, C.gold, 0, -0.82, 0, 0.012, 9); return p; }
  /** A foal asleep, legs folded, its head on the moss. */
  function sleeper(p) {
    const g = group(p); ell(g, 0.36, 0.3, 0.6, C.white, 0, 0.36, 0, 0.018); rod(g, [0, 0.42, 0.4], [0.24, 0.42, 0.78], 0.13, C.white, 0.016, 9);
    const h = group(g, 0.3, 0.34, 0.84, 1.0); ell(h, 0.14, 0.14, 0.19, C.white, 0, 0, 0.04, 0.016); ell(h, 0.095, 0.09, 0.14, C.white, 0, -0.04, 0.21, 0.014);
    for (const s of [-1, 1]) { ell(h, 0.012, 0.008, 0.035, C.ink, s * 0.128, 0.03, 0.12, 0); cn(h, 0.04, 0.13, C.white, s * 0.08, 0.1, -0.04, 0.01, 6); }
    const horn = cn(h, 0.034, 0.24, C.gold, 0, 0.11, 0.12, 0.01, 8); horn.rotation.x = 0.5;
    for (let i = 0; i < 5; i++) ell(g, 0.085, 0.09, 0.1, [C.sky, C.lilac, C.pink][i % 3], 0.05 + i * 0.05, 0.56 - i * 0.015, 0.38 + i * 0.09, 0.01);
    for (let i = 0; i < 5; i++) ell(g, 0.09, 0.07, 0.1, [C.pink, C.sky, C.lilac][i % 3], 0.1 + i * 0.09, 0.2 - i * 0.02, -0.6 - Math.sin(i * 0.6) * 0.06, 0.01);
    for (const [x, z] of [[-0.3, 0.42], [0.32, 0.36], [-0.32, -0.3], [0.34, -0.26]]) ell(g, 0.08, 0.075, 0.24, C.white, x, 0.09, z, 0.012);
    return g;
  }
  function fawn(p) {
    const g = group(p); ell(g, 0.19, 0.21, 0.36, C.woodLight, 0, 0.68, 0); rod(g, [0, 0.76, 0.26], [0, 1.08, 0.42], 0.085, C.woodLight, 0.012, 8);
    ell(g, 0.1, 0.11, 0.17, C.woodLight, 0, 1.13, 0.5); ell(g, 0.05, 0.045, 0.04, C.ink, 0, 1.1, 0.665, 0); eyes(g, 0.022, 0.09, 1.16, 0.56);
    for (const s of [-1, 1]) { const e = ell(g, 0.035, 0.1, 0.03, C.woodLight, s * 0.12, 1.25, 0.42, 0.01); e.rotation.z = -s * 0.7; for (const z of [0.22, -0.22]) cy(g, 0.042, 0.032, 0.54, C.wood, s * 0.1, 0, z, 0.01, 7); }
    for (const [x, y, z] of [[0.11, 0.82, 0.08], [-0.11, 0.82, -0.02], [0.13, 0.78, -0.14], [-0.13, 0.78, 0.14], [0.05, 0.88, -0.08]]) ell(g, 0.03, 0.02, 0.03, C.white, x, y, z, 0);
    ell(g, 0.05, 0.07, 0.05, C.white, 0, 0.78, -0.36); return g;
  }
  function fox(p) {
    const g = group(p); ell(g, 0.15, 0.23, 0.17, C.orange, 0, 0.25, 0, 0.014, 0.15); ell(g, 0.09, 0.15, 0.06, C.white, 0, 0.26, 0.125, 0);
    ell(g, 0.15, 0.13, 0.14, C.orange, 0, 0.56, 0.07); const s = add(g, new T.ConeGeometry(0.075, 0.17, 8), C.white); s.rotation.x = PI / 2; s.position.set(0, 0.52, 0.24); ell(g, 0.022, 0.02, 0.02, C.ink, 0, 0.525, 0.33, 0);
    eyes(g, 0.02, 0.07, 0.59, 0.19); for (const k of [-1, 1]) { cn(g, 0.06, 0.15, C.orange, k * 0.09, 0.65, 0.04, 0.011, 5); cy(g, 0.036, 0.036, 0.2, C.barkDark, k * 0.07, 0, 0.13, 0.008, 7); }
    ell(g, 0.09, 0.09, 0.24, C.orange, 0.2, 0.12, -0.06); ell(g, 0.06, 0.06, 0.09, C.white, 0.22, 0.12, 0.18); return g;
  }
  function rabbit(p, m = C.cream) {
    const g = group(p); ell(g, 0.12, 0.125, 0.16, m, 0, 0.13, 0, 0.011); ell(g, 0.085, 0.085, 0.09, m, 0, 0.27, 0.12, 0.011); eyes(g, 0.014, 0.06, 0.29, 0.185); ell(g, 0.014, 0.012, 0.012, C.pink, 0, 0.265, 0.21, 0);
    for (const s of [-1, 1]) ell(g, 0.026, 0.11, 0.02, m, s * 0.04, 0.42, 0.09, 0.009); ell(g, 0.045, 0.045, 0.045, C.white, 0, 0.14, -0.17, 0.008); return g;
  }
  function turtle(p) { const g = group(p); const s = add(g, new T.SphereGeometry(0.26, 9, 6, 0, PI * 2, 0, PI / 2), C.mossDark); s.scale.y = 0.75; s.position.y = 0.08; const o = new T.Mesh(new T.SphereGeometry(0.275, 9, 6, 0, PI * 2, 0, PI / 2), outlineMaterial()); o.scale.y = 0.78; o.position.y = 0.066; g.add(o); for (let i = 0; i < 6; i++) ell(g, 0.05, 0.03, 0.05, C.lime, Math.cos(i * 1.05) * 0.15, 0.235, Math.sin(i * 1.05) * 0.15, 0); ell(g, 0.075, 0.07, 0.09, C.lime, 0, 0.14, 0.32, 0.01); eyes(g, 0.013, 0.05, 0.165, 0.375); for (const [x, z] of [[-0.2, 0.16], [0.2, 0.16], [-0.2, -0.16], [0.2, -0.16]]) ell(g, 0.07, 0.045, 0.07, C.lime, x, 0.045, z, 0.008); return g; }
  function toucan(p, x, y, z, ry) {
    const g = group(p, x, y, z, ry); ell(g, 0.13, 0.19, 0.14, C.ink, 0, 0.2, 0); ell(g, 0.085, 0.1, 0.05, C.gold, 0, 0.27, 0.11, 0); ell(g, 0.1, 0.1, 0.1, C.ink, 0, 0.43, 0.04);
    const b = ell(g, 0.045, 0.06, 0.17, C.orange, 0, 0.42, 0.24, 0.01, 0.2); b.name = ""; ell(g, 0.03, 0.03, 0.04, C.ink, 0, 0.39, 0.385, 0); for (const s of [-1, 1]) { ell(g, 0.03, 0.03, 0.02, C.sky, s * 0.07, 0.46, 0.11, 0); ell(g, 0.012, 0.014, 0.01, C.ink, s * 0.078, 0.46, 0.128, 0); }
    ell(g, 0.05, 0.16, 0.03, C.ink, 0, 0.0, -0.13, 0.01, 0.4); return g;
  }
  function frog(p) { const g = group(p); ell(g, 0.12, 0.085, 0.13, C.lime, 0, 0.085, 0, 0.011); for (const s of [-1, 1]) { ell(g, 0.042, 0.045, 0.042, C.lime, s * 0.06, 0.165, 0.06, 0.009); ell(g, 0.018, 0.024, 0.014, C.ink, s * 0.06, 0.175, 0.095, 0); ell(g, 0.05, 0.04, 0.09, C.lime, s * 0.125, 0.04, -0.02, 0.009); } return g; }
  function monkey(p) {
    const g = group(p); ell(g, 0.15, 0.2, 0.13, C.bark, 0, -0.62, 0); ell(g, 0.09, 0.13, 0.04, C.woodLight, 0, -0.63, 0.11, 0); ell(g, 0.14, 0.13, 0.13, C.bark, 0, -0.32, 0.03); ell(g, 0.1, 0.085, 0.05, C.woodLight, 0, -0.335, 0.135, 0); eyes(g, 0.016, 0.042, -0.3, 0.175);
    for (const s of [-1, 1]) { ell(g, 0.05, 0.055, 0.03, C.woodLight, s * 0.155, -0.31, 0.02, 0.009); rod(g, [s * 0.1, -0.5, 0], [s * 0.05, 0.0, 0], 0.036, C.bark, 0.009, 7); rod(g, [s * 0.08, -0.76, 0], [s * 0.15, -0.94, 0.1], 0.04, C.bark, 0.009, 7); }
    rod(g, [0, -0.74, -0.1], [0.1, -1.0, -0.2], 0.022, C.bark, 0.007, 6); return g;
  }
  return { T, PI, ell, glow, toadstool, glowshroom, fern, flower, rock, bush, giant, unicorn, sleeper, leg, LEGS, fawn, fox, rabbit, turtle, toucan, frog, monkey };
}
