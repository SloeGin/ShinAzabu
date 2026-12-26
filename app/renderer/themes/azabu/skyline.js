// The view out of the curtain walls: a city seen from a high floor, beyond the −z and −x glass.
// Layers (parallax as the camera orbits), seen from 160 m up: near rooftops (30–90·s out), mid towers (90–200·s out),
// low blocks all round (70–200·s), a full far ring of silhouettes (radius ≈ 230–280·s) so every orbit has a horizon,
// a haze sea that swallows the streets, slow clouds below us, and Tokyo Tower far off to the west (see CITY).
// Time of day comes from the weather preset:
// toon facades take the preset lights, far colours follow the fog, and far window lights switch on at dusk
// and at night and then slowly toggle with the Prompt v4 §11 shop-lamp rule (WindowBlinker).
// rainNight only: drops sliding down the glass with water trails (GlassRain, §11 glass raindrops, stop-and-go + water trails).
// Everything outside the floor scales with s = max(w, d) / 20 (deviations in floor.js): the camera does too.

import { mulberry32, smoothstep, SHOP_TIMING, ctex, toonMat, outlineMaterial, glowTexture } from "../../scene/style.js";
const R = () => globalThis.THREE;
const PI = Math.PI;

/** Half-angle (rad) of the far-ring gap in front of Tokyo Tower. */
export const RING_GAP = 0.12;
export const CITY = Object.freeze({
  bay: 2.4, storey: 3.6,          // facade module (× s)
  // Heights: plan value + drop = y relative to our floor (0). Our floor is 160 m above street level, so with s = 1:
  // altitude (m) = plan + drop + 160. Streets 0 m (bottom), rooftops 60–90 m, our floor 160 m; mist levels below.
  drop: -75,                      // the whole city (buildings, haze, clouds, tower) sits this far below its plan heights (× s)
  // mist levels (plan heights, × s): each layer melts into the haze colour below its own level (see melt()); the haze
  // sea disc itself sits at the lowest one, under Tokyo Tower's feet
  hazeY: -65,                     // haze sea disc + Tokyo Tower's mist: 20 m
  cityHaze: -45, cityFade: 12,    // near / mid / around buildings: haze up to 40 m, clear from 52 m
  ringHaze: -30, ringFade: 8,     // far ring: haze up to 55 m, clear from 63 m
  towerFade: 20,                  // Tokyo Tower: clear from 40 m
  bottom: -85,                    // building bottoms = street level (× s)
  // Distances from the floor's edge (× s). From 160 m up nothing within ≈ 200 m of the camera shows over the office,
  // so the city spreads out: a fine grid for the near band, a coarse grid of bigger blocks beyond (≈ the same count).
  nearOut: [30, 90], midOut: [90, 200], nearPitch: 15, midPitch: 20, nearSize: [5, 10], midSize: [8, 15],
  nearTop: [-19, -6], midTop: [-17, -4], towerTop: [-6, 5], towerShare: 0.12, side: -1,
  ringR: [260, 350], ringTop: [-20, 5], ringN: 120, ringW: [8, 16], ringD: [8, 14],   // tower-like, 65–90 m, 10–35 m clear of their mist
  aroundOut: [70, 200], aroundTop: [-24, -12],   // low tops all around (beyond the cut sides too), poking out of the haze
});
/**
 * Distance look per layer, all 0..1 — far: mixed toward the haze colour; desat: saturation removed; dim: brightness
 * removed (applied in that order: desat, dim, then far; see melt()). The mist levels per layer are in CITY.
 */
export const ATMOSPHERE = Object.freeze({
  tower: { far: 0.05, desat: 0.1, dim: 0.05 },                        // Tokyo Tower, every preset (the landmark: light touch)
  ring: {                                                            // far ring (unlit, unfogged: this is all its distance)
    day: { far: 0.64, desat: 0.55, dim: 0.06 },                        // day / dusk / morning; colour from SKY_TINT[preset].ring
    night: { far: 0.45, desat: 0.45, dim: 0.4 },
  },
  // near / mid buildings (toon-lit, scene fog on top): colour × (1 − far) + haze glow × far; at night the colour also
  // × (1 − cityNight.dim) and the haze glow × cityNight.glow
  near: { far: 0.06 }, mid: { far: 0.26 }, cityNight: { dim: 0.45, glow: 0.6 },
});

/**
 * Fog weather on the far ring and Tokyo Tower: they take no scene fog (at 260–380 out any density would swallow them
 * whole), so a fog overlay veils them instead, mixing them toward the fog colour by this much per level. The tower
 * stands beyond the ring: a little more.
 */
export const FOG_VEIL = Object.freeze({
  ring: { light: 0.35, medium: 0.6, heavy: 0.82 },
  tower: { light: 0.42, medium: 0.68, heavy: 0.88 },
});
/** How much fog level (light | medium | heavy | null) veils a layer (ring | tower): 0..1. */
export const fogVeil = (layer, level) => FOG_VEIL[layer]?.[level] ?? 0;
/** Distant Tokyo Tower landmark (scaled by s; 7 equal alternating aviation bands above the 150 m Main Deck). */
export const TOKYO_TOWER = Object.freeze({
  // far beyond the building ring (≈ 380 out, beyond the far ring, inside the haze sea's opaque 490), straight behind the office as seen from the +x
  // side (≈ 50° left of the default camera's line of sight, so out of that frame; a small orbit and tilt brings it in).
  // Real proportions (333 m; Main Deck 150 m, Top Deck 250 m), base 10 m under the street (altitude −10 m): the Main Deck
  // (≈ 130–145 m) stays below our floor (160 m) since the camera never looks up, and the spire tops out at 323 m.
  x: -380, z: 9, baseY: -95, height: 333, clearance: 24,
  orange: 0xe24720, white: 0xe0dcd4, base: 0xc2bcb2, core: 0x3a3d43,   // core: the elevator shaft below the Main Deck (grey-black panoramic glass)
  glassDay: 0x202c40, glassDusk: 0xe0ad62, glassNight: 0xb4d4ff, deckGlassNight: 0x5a7fc0, beacon: 0xff4632,
  mainDeck: [0.422, 0.464], topDeck: [0.718, 0.752], bands: 7,
});
/** Lit-window share per preset (day: none; dusk and morning partly; nights mostly). */
export const WINDOW_SHARE = Object.freeze({ day: 0, dusk: 0.45, mist: 0.2, night: 0.72, rainNight: 0.72, snowNight: 0.72 });
/** Far-ring and cloud colours per preset (kept under the bloom threshold). */
export const SKY_TINT = Object.freeze({
  day: { ring: 0x8fa0b8, cloud: 0xb8bfcc, cloudOp: 0.55, haze: 0xa9c4dc },
  dusk: { ring: 0x6b5276, cloud: 0xb07a86, cloudOp: 0.5, haze: 0x8a5a76 },
  mist: { ring: 0x7f89a8, cloud: 0xa9b0c6, cloudOp: 0.5, haze: 0x9ea7c2 },
  night: { ring: 0x161c38, cloud: 0x2a3150, cloudOp: 0.45, haze: 0x0e1430 },
  rainNight: { ring: 0x141a33, cloud: 0x1f2644, cloudOp: 0.7, haze: 0x0e1430 },
  snowNight: { ring: 0x1a2040, cloud: 0x3a4262, cloudOp: 0.55, haze: 0x0e1430 },
});

// ---------------------------------------------------------------- pure plan

/**
 * planSkyline({ hx, hz, s }, seed) → { near, mid, ring } building boxes in floor-local coordinates.
 * Near and mid fill the L-shaped region beyond the −z and −x edges only. `out` = distance from the floor.
 * Each: { x, z, w, d, top, bottom, out, layer, faces: ["+z"] | ["+x"] | both (faces that look at the office) }.
 */
export function planSkyline({ hx, hz, s = Math.max(hx, hz) / 10 }, seed = 0x51c1) {
  const rnd = mulberry32(seed), C = CITY;
  const rr = (a, b) => a + rnd() * (b - a);
  const near = [], mid = [];
  const lo = C.nearOut[0] * s, split = C.nearOut[1] * s, hi = C.midOut[1] * s;
  // the L-shaped band only reaches C.side·s past the floor's +x / +z edges, so nothing stands in front of the cut sides
  const far = C.aroundOut[1] * s;
  // two grids: fine for the near band (out < split), coarse with bigger blocks for the mid band and all-round "around"
  for (const inner of [true, false]) {
   const P = (inner ? C.nearPitch : C.midPitch) * s, size = inner ? C.nearSize : C.midSize;
   const ext = inner ? split : hi, end = inner ? C.side * s : far;
   for (let gx = -hx - ext; gx < hx + end; gx += P) {
    for (let gz = -hz - ext; gz < hz + end; gz += P) {
      const cx = gx + P / 2 + rr(-0.15, 0.15) * P, cz = gz + P / 2 + rr(-0.15, 0.15) * P;
      const w = rr(...size) * s, d = rr(...size) * s;
      const backSide = cz + d / 2 < -hz - lo && cx + w / 2 < hx + C.side * s, leftSide = cx + w / 2 < -hx - lo && cz + d / 2 < hz + C.side * s;
      // distance from the floor rect in any direction
      const ox = Math.max(0, -hx - (cx + w / 2), cx - w / 2 - hx), oz = Math.max(0, -hz - (cz + d / 2), cz - d / 2 - hz);
      const out = Math.hypot(ox, oz);
      if (!backSide && !leftSide) {
        if (inner) continue;
        if (out < C.aroundOut[0] * s || out > far || rnd() < 0.55) continue;
        const faces = [];
        if (cx - w / 2 > hx) faces.push("-x"); else if (cx + w / 2 < -hx) faces.push("+x");
        if (cz - d / 2 > hz) faces.push("-z"); else if (cz + d / 2 < -hz) faces.push("+z");
        mid.push({ x: cx, z: cz, w, d, top: rr(...C.aroundTop) * s, bottom: C.bottom * s, out, layer: "around", faces, kind: rnd() < 0.3 ? "glass" : "block", tank: false });
        continue;
      }
      if (inner ? out >= split : out < split) continue;                            // each band from its own grid
      if (out > hi || rnd() < (inner ? 0.22 : 0.34)) continue;                     // streets and plazas
      const twX = TOKYO_TOWER.x * s, twZ = TOKYO_TOWER.z * s;
      if (Math.hypot(cx - twX, cz - twZ) < TOKYO_TOWER.clearance * s) continue;
      const layer = inner ? "near" : "mid";
      let top = layer === "near" ? rr(...C.nearTop) : rr(...C.midTop);
      if (layer === "mid" && out > 0.65 * hi && rnd() < C.towerShare) top = rr(...C.towerTop);   // a few tall ones far out
      const faces = [];
      if (backSide) faces.push("+z");
      if (leftSide) faces.push("+x");
      const kind = rnd() < 0.25 ? "glass" : rnd() < 0.35 ? "setback" : "block";
      (layer === "near" ? near : mid).push({ x: cx, z: cz, w, d, top: top * s, bottom: C.bottom * s, out, layer, faces, kind, tank: rnd() < 0.4 });
    }
   }
  }
  const ring = [];
  const twAng = Math.atan2(TOKYO_TOWER.x, -TOKYO_TOWER.z);
  for (let i = 0; i < C.ringN; i++) {
    const a = (i / C.ringN) * PI * 2 + rr(-0.03, 0.03), rad = rr(...C.ringR) * s;
    const da = Math.abs(Math.atan2(Math.sin(a - twAng), Math.cos(a - twAng)));
    const top = rr(...C.ringTop), w = rr(...C.ringW) * s, d = rr(...C.ringD) * s;   // drawn even when skipped: the seed sequence stays
    // the tower stands beyond the ring (≈ 380 out): only the blocks right in front of its legs go (a narrow gap, so
    // the horizon stays full around it; ring tops reach 75 m, the legs clear the mist at ≈ 60 m)
    if (da < RING_GAP) continue;
    ring.push({ x: Math.sin(a) * rad, z: -Math.cos(a) * rad, w, d, top: top * s, bottom: C.bottom * s, ry: a, layer: "ring" });
  }
  return { near, mid, ring, s };
}

/** Normalized square half-width of Tokyo Tower at relative height u ∈ [0, 1] (333 m tall, 88 m wide at base). */
export function towerHalfWidth(u) {
  if (u <= 0.44) return 0.020 + 0.032 * (0.44 - u) + 0.09792 * (1 - u / 0.44) ** 2;
  if (u <= 0.735) return 0.020 - (0.020 - 0.011) * ((u - 0.44) / 0.295);
  if (u <= 0.835) return 0.011 - (0.011 - 0.0058) * ((u - 0.735) / 0.10);
  return 0.0058 * Math.max(0.18, 1 - (u - 0.835) / 0.175);
}

/** Pure plan of the distant Tokyo Tower: world position, dimensions, and the 7 alternating bands above Main Deck. */
export function planTokyoTower({ s = 1 } = {}) {
  const K = TOKYO_TOWER, H = K.height * s, u0 = K.mainDeck[1], bh = (1 - u0) / K.bands;
  const bands = [];
  for (let i = 0; i < K.bands; i++) {
    bands.push({ index: i, u0: u0 + i * bh, u1: u0 + (i + 1) * bh, color: i % 2 === 0 ? "orange" : "white" });
  }
  return {
    x: K.x * s, z: K.z * s, baseY: K.baseY * s, height: H, topY: K.baseY * s + H,
    baseHalfW: towerHalfWidth(0) * H, clearance: K.clearance * s,
    mainDeck: K.mainDeck, topDeck: K.topDeck, bands,
  };
}

/**
 * Far window lights. Each window has a fixed threshold: it is lit while threshold < share. A share of lit
 * windows (cycleShare) runs the §11 shop cycle: 2.2 s smoothstep fades, on 22–40 s, off 7–12 s, each on
 * its own timer; the rest stay steady. No random flashing, no jitter. Pure (seeded) so it can be tested.
 */
export class WindowBlinker {
  constructor(n, { seed = 0xb11c, cycleShare = 0.35 } = {}) {
    const rnd = mulberry32(seed);
    this.n = n; this.rnd = rnd;
    this.thr = new Float32Array(n); this.cyc = new Uint8Array(n);
    this.level = new Float32Array(n); this.from = new Float32Array(n); this.t = new Float32Array(n);
    this.on = new Uint8Array(n); this.fading = new Uint8Array(n); this.timer = new Float32Array(n);
    for (let i = 0; i < n; i++) { this.thr[i] = rnd(); this.cyc[i] = rnd() < cycleShare ? 1 : 0; }
    this.share = 0;
  }
  _hold(on) { const [a, b] = on ? SHOP_TIMING.on : SHOP_TIMING.off; return a + this.rnd() * (b - a); }
  /** New lit share (preset change). instant: jump without fading (first build). */
  setShare(share, { instant = false } = {}) {
    this.share = share;
    for (let i = 0; i < this.n; i++) {
      const want = this.thr[i] < share ? 1 : 0;
      if (instant) {
        this.on[i] = want; this.level[i] = want; this.fading[i] = 0;
        this.timer[i] = want && this.cyc[i] ? this._hold(true) * this.rnd() : 0;
      } else if (this.on[i] !== want) this._switch(i, want);
    }
  }
  _switch(i, on) { this.on[i] = on; this.from[i] = this.level[i]; this.t[i] = 0; this.fading[i] = 1; }
  /** Advance; returns true when any level changed. */
  update(dt) {
    let dirty = false;
    for (let i = 0; i < this.n; i++) {
      const lit = this.thr[i] < this.share;
      if (lit && this.cyc[i] && !this.fading[i]) {
        this.timer[i] -= dt;
        if (this.timer[i] <= 0) this._switch(i, this.on[i] ? 0 : 1);
      }
      if (this.fading[i]) {
        this.t[i] += dt;
        const e = smoothstep(this.t[i] / SHOP_TIMING.fade);
        this.level[i] = this.from[i] + (this.on[i] - this.from[i]) * e;
        if (this.t[i] >= SHOP_TIMING.fade) {
          this.fading[i] = 0; this.level[i] = this.on[i];
          if (lit && this.cyc[i]) this.timer[i] = this._hold(!!this.on[i]);
        }
        dirty = true;
      }
    }
    return dirty;
  }
}

// ---------------------------------------------------------------- geometry helpers (THREE)

/**
 * Merge many boxes into one BufferGeometry with per-vertex colours. Side UVs are scaled to world size in
 * facade modules (bay × storey) with the top storey aligned; roofs and `plain` boxes sample a solid texel.
 */
export function mergeBoxes(list, { bay = 1, storey = 1, grow = 0 } = {}) {
  const T = R();
  const pos = [], nor = [], uv = [], col = [], idx = [];
  const c = new T.Color();
  for (const b of list) {
    const g = b.cyl ? new T.CylinderGeometry(b.w / 2 + grow, b.w / 2 + grow, b.h + 2 * grow, 12) : new T.BoxGeometry(b.w + 2 * grow, b.h + 2 * grow, b.d + 2 * grow);
    if (b.ry) g.rotateY(b.ry);
    g.translate(b.x, b.y + b.h / 2, b.z);
    const P = g.attributes.position, Nn = g.attributes.normal, U = g.attributes.uv, base = pos.length / 3;
    c.set(b.color ?? 0xffffff);
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(Nn.getX(i), Nn.getY(i), Nn.getZ(i)); col.push(c.r, c.g, c.b);
      const f = Math.floor(i / 4), u = U.getX(i), v = U.getY(i);
      if (b.plain || b.cyl || f === 2 || f === 3) { uv.push(0.03, 0.03); continue; }   // roof / plain: frame texel
      const span = f < 2 ? b.d : b.w;
      uv.push(u * (span / bay), 1 - (1 - v) * (b.h / storey));
    }
    for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
    g.dispose();
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  return geo;
}

/** Grayscale facade module: frame, window glass, spandrel; the vertex colour gives the hue (§7 texture tinting). */
function facadeTexture() {
  const t = ctex(64, 64, (g) => {
    g.fillStyle = "#d0d0d0"; g.fillRect(0, 0, 64, 64);
    g.fillStyle = "#7c7c7c"; g.fillRect(5, 9, 54, 40);
    g.fillStyle = "#9c9c9c"; g.fillRect(5, 9, 54, 8);                      // sky reflection band
    g.fillStyle = "#9a9a9a"; g.fillRect(31, 9, 2, 40);                     // mullion
    g.fillStyle = "#a8a8a8"; g.fillRect(0, 52, 64, 12);                    // spandrel
  });
  t.wrapS = t.wrapT = R().RepeatWrapping;
  return t;
}
/**
 * Far-ring facade: RING_CELLS × RING_CELLS bays × storeys per tile, each cell drawn exactly like facadeTexture (same
 * glass, mullion and spandrel per bay × storey) so the far blocks have the mid buildings' windows, only farther. Night:
 * dark walls and glass, each pane lit like the mid layer's window quads (two panes per bay, 0.36 bay × 0.42 storey,
 * centred 0.45 storey below the storey line), about 40% of them.
 */
const RING_CELLS = 8;
function ringFacadeTexture(night) {
  const rnd = mulberry32(night ? 0xd075 : 0xda7);
  const N = RING_CELLS, c = 64;
  const t = ctex(N * c, N * c, (g) => {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = i * c, y = j * c;
      g.fillStyle = night ? "#1a2040" : "#d0d0d0"; g.fillRect(x, y, c, c);
      g.fillStyle = night ? "#242b4e" : "#7c7c7c"; g.fillRect(x + 5, y + 9, 54, 40);
      if (!night) { g.fillStyle = "#9c9c9c"; g.fillRect(x + 5, y + 9, 54, 8); }
      g.fillStyle = night ? "#20264a" : "#9a9a9a"; g.fillRect(x + 31, y + 9, 2, 40);
      g.fillStyle = night ? "#1d2344" : "#a8a8a8"; g.fillRect(x, y + 52, c, 12);
      if (night) for (const u of [0.25, 0.75]) {
        if (rnd() > 0.4) continue;
        g.fillStyle = rnd() < 0.72 ? (rnd() < 0.5 ? "#ffc878" : "#ffe0a8") : "#d8e6ff";
        g.fillRect(x + (u - 0.18) * c, y + (0.45 - 0.21) * c, 0.36 * c, 0.42 * c);
      }
    }
  });
  t.wrapS = t.wrapT = R().RepeatWrapping;
  return t;
}
function puffTexture() {
  return ctex(128, 64, (g) => {
    const rnd = mulberry32(0xc10d);
    for (let i = 0; i < 9; i++) {
      const x = 24 + rnd() * 80, y = 26 + rnd() * 16, r = 14 + rnd() * 16;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, "rgba(255,255,255,.6)"); rg.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = rg; g.fillRect(0, 0, 128, 64);
    }
  });
}
/**
 * Mist on a material: below cutY (world y) it takes the haze colour, clearing over `fade` above it (a shader patch;
 * uHaze is a shared { value: Color } the owner re-tints per preset). Mixed before tone mapping, like the haze sea's own
 * colour, so the two meet without a seam.
 */
function melt(m, uHaze, cutY, fade, { far = 0, desat = 0, dim = 0 } = {}, fog = null) {
  // far: extra aerial perspective everywhere (0 = none, 1 = all haze); desat: saturation taken out first (0..1);
  // dim: brightness taken out first (0..1). Each may be a number or a shared { value } the owner changes per preset.
  // fog: { veil: { value 0..1 }, color: { value: Color } }, the fog weather's veil (FOG_VEIL), mixed in last.
  const w = (x) => (typeof x === "number" ? { value: x } : x);
  const u = { uHaze, uCut: { value: cutY }, uFade: { value: fade }, uFar: w(far), uDesat: w(desat), uDim: w(dim),
    uVeil: fog?.veil ?? { value: 0 }, uVeilC: fog?.color ?? { value: new (R().Color)() } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = "varying float vMistY;\n" + sh.vertexShader.replace("#include <project_vertex>",
      "#include <project_vertex>\n  vMistY = (modelMatrix * vec4(transformed, 1.0)).y;");
    sh.fragmentShader = "uniform vec3 uHaze;\nuniform float uCut;\nuniform float uFade;\nuniform float uFar;\nuniform float uDesat;\nuniform float uDim;\nuniform float uVeil;\nuniform vec3 uVeilC;\nvarying float vMistY;\n" +
      sh.fragmentShader.replace("#include <tonemapping_fragment>",
        "gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114))), uDesat) * (1.0 - uDim);\n" +
        "gl_FragColor.rgb = mix(uHaze, gl_FragColor.rgb, smoothstep(uCut, uCut + uFade, vMistY) * (1.0 - uFar));\n" +
        "gl_FragColor.rgb = mix(gl_FragColor.rgb, uVeilC, uVeil);\n#include <tonemapping_fragment>");
  };
  m.customProgramCacheKey = () => "shinazabu-mist";
}
function hazeTexture() {
  return ctex(256, 256, (g) => {
    const rg = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    rg.addColorStop(0, "rgba(255,255,255,1)"); rg.addColorStop(0.7, "rgba(255,255,255,.95)"); rg.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = rg; g.fillRect(0, 0, 256, 256);
  });
}

// ---------------------------------------------------------------- Tokyo Tower landmark

/**
 * Low-poly procedural Tokyo Tower (merged into 6 static meshes: orange lattice, white bands/decks,
 * observation glass + subtle night beacons). Faithful silhouette: 4 flared legs with base arches,
 * FootTown podium, two-tier white Main Deck (150 m), white Top Deck (250 m), and the exact 7 equal
 * International Orange / White aviation bands above the Main Deck up to the 333 m spire tip.
 */
export function buildTokyoTower(parent, { s = 1, detail = 3 } = {}) {
  const T = R();
  const plan = planTokyoTower({ s });
  const K = TOKYO_TOWER, H = plan.height;
  const group = new T.Group(); group.name = "tokyo-tower";
  group.position.set(plan.x, plan.baseY, plan.z);
  parent.add(group);

  const owned = [];
  const own = (x) => { owned.push(x); return x; };
  const UP = new T.Vector3(0, 1, 0), tmpA = new T.Vector3(), tmpB = new T.Vector3(), tmpD = new T.Vector3(), tmpQ = new T.Quaternion(), tmpM = new T.Matrix4(), tmpC = new T.Color();

  const makeBuf = () => ({ pos: [], nor: [], col: [], idx: [] });
  const orangeB = makeBuf(), whiteB = makeBuf(), glassB = makeBuf(), shibaB = makeBuf();
  const coreB = makeBuf(), deckGlassB = makeBuf();   // the core under the Main Deck and the deck's windows: lit at night, no bloom
  const pushGeo = (buf, geo, color) => {
    const P = geo.attributes.position, Nn = geo.attributes.normal, base = buf.pos.length / 3;
    tmpC.set(color);
    for (let i = 0; i < P.count; i++) {
      buf.pos.push(P.getX(i), P.getY(i), P.getZ(i));
      buf.nor.push(Nn.getX(i), Nn.getY(i), Nn.getZ(i));
      buf.col.push(tmpC.r, tmpC.g, tmpC.b);
    }
    for (let i = 0; i < geo.index.count; i++) buf.idx.push(base + geo.index.getX(i));
    geo.dispose();
  };
  const finishBuf = (buf) => {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(buf.pos, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(buf.nor, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(buf.col, 3));
    g.setIndex(buf.idx);
    return own(g);
  };
  const addBox = (buf, x, y0, z, w, h, d, color, ry = 0) => {
    const g = new T.BoxGeometry(w, h, d);
    if (ry) g.rotateY(ry);
    g.translate(x, y0 + h / 2, z);
    pushGeo(buf, g, color);
  };
  const addCyl = (buf, rt, rb, y0, h, color, seg = 8, ry = 0) => {
    const g = new T.CylinderGeometry(rt, rb, h, seg);
    if (ry) g.rotateY(ry);
    g.translate(0, y0 + h / 2, 0);
    pushGeo(buf, g, color);
  };
  const addRod = (buf, a, b, r, color, seg = 4) => {
    tmpA.set(a[0], a[1], a[2]); tmpB.set(b[0], b[1], b[2]);
    tmpD.subVectors(tmpB, tmpA);
    const len = tmpD.length();
    if (len < 1e-5) return;
    const g = new T.CylinderGeometry(r, r, len, seg, 1, true);
    tmpQ.setFromUnitVectors(UP, tmpD.normalize());
    tmpM.compose(tmpA.clone().lerp(tmpB, 0.5), tmpQ, new T.Vector3(1, 1, 1));
    g.applyMatrix4(tmpM);
    pushGeo(buf, g, color);
  };

  const corners = (u) => {
    const w = towerHalfWidth(u) * H, y = u * H;
    return [[-w, y, -w], [w, y, -w], [w, y, w], [-w, y, w]];
  };
  const addTrussTier = (buf, u0, u1, color, { legR, braceR, xBrace = true, split = false, topRing = true, botRing = false } = {}) => {
    const c0 = corners(u0), c1 = corners(u1);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      addRod(buf, c0[i], c1[i], legR, color, 4);
      if (topRing) addRod(buf, c1[i], c1[j], braceR, color, 4);
      if (botRing) addRod(buf, c0[i], c0[j], braceR, color, 4);
      if (split) {
        // Divide the widest bays at the centre of each horizontal beam.
        const bottom = c0[i].map((v, axis) => (v + c0[j][axis]) / 2);
        const top = c1[i].map((v, axis) => (v + c1[j][axis]) / 2);
        for (const side of [i, j]) {
          addRod(buf, c0[side], top, braceR, color);
          addRod(buf, bottom, c1[side], braceR, color);
        }
      } else if (xBrace) {
        addRod(buf, c0[i], c1[j], braceR, color, 4);
        addRod(buf, c0[j], c1[i], braceR, color, 4);
      }
    }
  };

  // ---- FootTown podium + grounded skirt under the legs (the city around it is the skyline's own buildings)
  const ftW = 0.162 * H;
  addBox(shibaB, 0, -0.18 * H, 0, ftW * 1.12, 0.18 * H, ftW * 1.12, K.base);
  addBox(shibaB, 0, 0, 0, ftW, 0.056 * H, ftW, K.base);

  // ---- Base legs (u = 0 → 0.135) + 4 signature semicircular arches + spandrel bracing (International Orange)
  const legRBase = 0.0055 * H;
  addTrussTier(orangeB, 0.0, 0.068, K.orange, { legR: legRBase, braceR: legRBase * 0.50, xBrace: false, topRing: false });
  addTrussTier(orangeB, 0.068, 0.135, K.orange, { legR: legRBase * 0.90, braceR: legRBase * 0.55, xBrace: false, topRing: true });
  // arched bracing between each pair of legs
  const archN = 12, archU0 = 0.022, archPeak = 0.118, tieU = 0.135;
  const cArch0 = corners(archU0), cTie = corners(tieU);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const pts = [];
    for (let k = 0; k <= archN; k++) {
      const t = k / archN;
      const u = archU0 + 4 * t * (1 - t) * (archPeak - archU0);
      const w = towerHalfWidth(u) * H;
      const a0 = cArch0[i], a1 = cArch0[j];
      const sx = a0[0] + (a1[0] - a0[0]) * t, sz = a0[2] + (a1[2] - a0[2]) * t;
      const edgeW = Math.max(Math.abs(a0[0]), Math.abs(a0[2])) || 1;
      pts.push([sx * (w / edgeW), u * H, sz * (w / edgeW)]);
    }
    for (let k = 0; k < archN; k++) {
      addRod(orangeB, pts[k], pts[k + 1], legRBase * 0.58, K.orange, 4);
      if (k > 0) {
        const t = k / archN;
        const topPt = [cTie[i][0] + (cTie[j][0] - cTie[i][0]) * t, tieU * H, cTie[i][2] + (cTie[j][2] - cTie[i][2]) * t];
        addRod(orangeB, pts[k], topPt, legRBase * 0.36, K.orange, 4);
      }
    }
  }

  // ---- Lower open lattice shaft (u = 0.135 → 0.422, International Orange): 6 fine X-braced tiers + central elevator core
  const lowerTiers = [0.135, 0.196, 0.251, 0.300, 0.343, 0.383, K.mainDeck[0]];
  for (let t = 0; t < lowerTiers.length - 1; t++) {
    const k = t / (lowerTiers.length - 1);
    const lr = (0.0048 - 0.0018 * k) * H;
    addTrussTier(orangeB, lowerTiers[t], lowerTiers[t + 1], K.orange, { legR: lr, braceR: lr * 0.38, split: t < 2 });
  }
  // the elevator shaft up to the Main Deck: a grey-black panoramic glass casing, not the lattice's orange (its own
  // material: lit warm from inside at night, under the bloom threshold; a soft glow sprite along it gives it some glow)
  addBox(coreB, 0, 0.05 * H, 0, 0.014 * H, (K.mainDeck[0] - 0.05) * H, 0.014 * H, K.core);
  // Short paired knees land on the inset floor beams, leaving the perimeter cantilevered.
  const [md0, md1] = K.mainDeck, mdH = (md1 - md0) * H;
  for (const [x, y, z] of corners(md0 - 0.014)) {
    const reach = 0.031 * H;
    addRod(orangeB, [x, y, z], [Math.sign(x) * reach, md0 * H, z], 0.00145 * H, K.orange);
    addRod(orangeB, [x, y, z], [x, md0 * H, Math.sign(z) * reach], 0.00145 * H, K.orange);
  }

  // Stack recessed glazing between projecting floor edges and a shallow roof.
  const deckLayer = (buf, bottom, top, width) =>
    addBox(buf, 0, md0 * H + bottom * mdH, 0, width * H, (top - bottom) * mdH, width * H,
      buf === whiteB ? K.white : 0xffffff);
  // Slim window posts on each face, shared with the white frame mesh.
  const deckWindows = (bottom, top, width) => {
    deckLayer(deckGlassB, bottom, top, width);
    const y = md0 * H + bottom * mdH, h = (top - bottom) * mdH;
    for (const side of [-1, 1]) {
      const edge = side * width * H / 2;
      for (const offset of [-0.36, -0.12, 0.12, 0.36]) {
        const pos = offset * width * H;
        addBox(whiteB, edge, y, pos, 0.001 * H, h, 0.0008 * H, K.white);
        addBox(whiteB, pos, y, edge, 0.0008 * H, h, 0.001 * H, K.white);
      }
    }
  };
  deckLayer(whiteB, 0, 0.10, 0.079);
  deckWindows(0.10, 0.38, 0.077);
  deckLayer(whiteB, 0.38, 0.55, 0.087);
  deckWindows(0.55, 0.86, 0.085);
  deckLayer(whiteB, 0.86, 0.96, 0.089);
  deckLayer(whiteB, 0.96, 1, 0.069);

  // ---- 7 equal alternating bands above Main Deck (u = 0.464 → 1.000)
  const [td0, td1] = K.topDeck;
  for (const b of plan.bands) {
    const isO = b.color === "orange";
    const buf = isO ? orangeB : whiteB, col = isO ? K.orange : K.white;
    if (b.index <= 2) {
      // Bands 7, 6, 5 (Orange, White, Orange): 2 crisp delicate X-braced lattice tiers per band
      const um = (b.u0 + b.u1) / 2, lr = (0.0029 - b.index * 0.0003) * H;
      addTrussTier(buf, b.u0, um, col, { legR: lr, braceR: lr * 0.40, botRing: b.index > 0 });
      addTrussTier(buf, um, b.u1, col, { legR: lr * 0.94, braceR: lr * 0.40 });
    } else if (b.index === 3) {
      // Band 4 (White): slender white truss into Top Deck (250 m) + sleek octagonal white pod & panoramic glass
      addTrussTier(buf, b.u0, td0, col, { legR: 0.0021 * H, braceR: 0.0009 * H, botRing: true });
      const tdH = (td1 - td0) * H;
      addCyl(whiteB, 0.0235 * H, 0.0215 * H, td0 * H, tdH * 0.28, K.white, 8, PI / 8);
      addCyl(glassB, 0.0232 * H, 0.0232 * H, (td0 + (td1 - td0) * 0.26) * H, tdH * 0.46, 0xffffff, 8, PI / 8);
      addCyl(whiteB, 0.0245 * H, 0.0240 * H, (td0 + (td1 - td0) * 0.72) * H, tdH * 0.28, K.white, 8, PI / 8);
      addCyl(whiteB, 0.0155 * H, 0.0180 * H, td1 * H, (b.u1 - td1) * H, K.white, 8, PI / 8);
    } else if (b.index === 4) {
      // Band 3 (Orange): slender tapered lattice neck above Top Deck + broadcast collar
      const um = (b.u0 + b.u1) / 2;
      addTrussTier(buf, b.u0, um, col, { legR: 0.0019 * H, braceR: 0.00085 * H, botRing: true });
      addTrussTier(buf, um, b.u1, col, { legR: 0.0016 * H, braceR: 0.00075 * H });
      addCyl(buf, 0.0080 * H, 0.0088 * H, (b.u1 - 0.005) * H, 0.007 * H, col, 8);
    } else if (b.index === 5) {
      // Band 2 (White): long needle-slender broadcast antenna mast + stabilizer rings
      addCyl(buf, 0.0028 * H, 0.0044 * H, b.u0 * H, (b.u1 - b.u0) * H, col, 8);
      addCyl(buf, 0.0068 * H, 0.0068 * H, (b.u0 + (b.u1 - b.u0) * 0.48) * H, 0.003 * H, col, 8);
    } else {
      // Band 1 (Orange): razor-fine top broadcast spire tapering to tip
      addCyl(buf, 0.0010 * H, 0.0028 * H, b.u0 * H, (b.u1 - b.u0) * H, col, 8);
      addCyl(buf, 0.0038 * H, 0.0038 * H, (b.u0 + (b.u1 - b.u0) * 0.35) * H, 0.0025 * H, col, 8);
    }
  }
  // slender inner core between Main Deck and Top Deck: above the Main Deck it takes each band's own colour
  for (const b of plan.bands) {
    const y0 = Math.max(b.u0, md1), y1 = Math.min(b.u1, td0);
    if (y1 <= y0) continue;
    const isO = b.color === "orange";
    addBox(isO ? orangeB : whiteB, 0, y0 * H, 0, 0.0055 * H, (y1 - y0) * H, 0.0055 * H, isO ? K.orange : K.white);
  }

  // drawn before the haze sea (renderOrder −3 < −2): the opaque sea then covers whatever is below it, so the tower
  // rises out of the mist like the buildings do (the sea stays opaque out past the tower: see the haze disc)
  const orangeMat = own(toonMat({ vertexColors: true, fog: false, transparent: true, opacity: 1, depthWrite: true }));
  const whiteMat = own(toonMat({ vertexColors: true, fog: false, transparent: true, opacity: 1, depthWrite: true }));
  const coreMat = own(toonMat({ vertexColors: true, fog: false, transparent: true, opacity: 1, depthWrite: true }));
  const deckGlassMat = own(new T.MeshBasicMaterial({ color: K.glassDay, fog: false, transparent: true, opacity: 1, depthWrite: true }));
  const glassMat = own(new T.MeshBasicMaterial({ color: K.glassDay, fog: false, transparent: true, opacity: 1, depthWrite: true }));
  const shibaMat = own(toonMat({ vertexColors: true, fog: false, transparent: true, opacity: 1, depthWrite: true }));
  // the tower is sunk far below the city (its Main Deck level with our floor); the part under the sea is never seen, so
  // it is cut just below the sea surface (world y; the city group sits at drop)
  const mist = new T.Plane(new T.Vector3(0, 1, 0), -(CITY.hazeY + CITY.drop - 1) * s);
  for (const m of [orangeMat, whiteMat, glassMat, shibaMat, coreMat, deckGlassMat]) m.clippingPlanes = [mist];
  // nothing stands around its feet that far out, so a hard cut would read as a tower ending in mid-air: the lowest
  // stretch above the sea melts into the sea's own colour (uHaze, set per preset) instead
  const mistU = { uHaze: { value: new T.Color(SKY_TINT.day.haze) } };
  // a touch of distance on the whole tower (much less than the far ring: it is the landmark)
  // fog weather veils it on top (setFog)
  const fogU = { veil: { value: 0 }, color: { value: new T.Color() } };
  for (const m of [orangeMat, whiteMat, glassMat, shibaMat, coreMat, deckGlassMat]) melt(m, mistU.uHaze, (CITY.hazeY + CITY.drop) * s, CITY.towerFade * s, ATMOSPHERE.tower, fogU);

  const orangeMesh = new T.Mesh(finishBuf(orangeB), orangeMat);
  const whiteMesh = new T.Mesh(finishBuf(whiteB), whiteMat);
  const coreMesh = new T.Mesh(finishBuf(coreB), coreMat);
  const deckGlassMesh = new T.Mesh(finishBuf(deckGlassB), deckGlassMat);
  const glassMesh = new T.Mesh(finishBuf(glassB), glassMat);
  const shibaMesh = new T.Mesh(finishBuf(shibaB), shibaMat);
  for (const m of [shibaMesh, orangeMesh, whiteMesh, glassMesh, coreMesh, deckGlassMesh]) {
    m.castShadow = false; m.receiveShadow = false; m.renderOrder = -3;
    group.add(m);
  }

  // ---- Subtle dusk / night aviation beacons & Landmark Light halo sprites (glowTexture is shared: never own it)
  const beacons = [], halos = [];
  if (detail >= 2) {
    const gtex = glowTexture();
    const mkSprite = (color, size, y, opacity, list) => {
      const mat = own(new T.SpriteMaterial({
        map: gtex, color, transparent: true, opacity, blending: T.AdditiveBlending, depthWrite: false, fog: false,
      }));
      const sp = new T.Sprite(mat);
      sp.scale.set(size, size, 1);
      sp.position.set(0, y, 0);
      group.add(sp);
      list.push({ sp, mat, baseOp: opacity });
    };
    mkSprite(K.beacon, 0.085 * H, H * 1.005, 0.9, beacons);        // spire tip aviation beacon
    mkSprite(K.beacon, 0.055 * H, H * 0.851, 0.65, beacons);       // upper antenna collar beacon
    mkSprite(0xff9a4a, 0.30 * H, H * 0.45, 0.12, halos);           // Main Deck warm Landmark Light halo (faint: no glow from the deck down)
    mkSprite(0xff8c42, 0.16 * H, H * 0.38, 0.07, halos);           // lower lattice warm uplight halo (just above the sea)
    mkSprite(0xffb060, 0.06 * H, H * 0.24, 0.32, halos);           // the elevator shaft's warm glow, stretched along it below
    halos.at(-1).sp.scale.set(0.06 * H, 0.42 * H, 1);
    mkSprite(0xffb46a, 0.16 * H, H * 0.75, 0.20, halos);           // Top Deck warm halo
  }

  let nightLevel = 0, pulseT = 0, pulse = 1;
  // the night lights fade in the fog like the tower does
  const paintLights = () => {
    const k = nightLevel * (1 - fogU.veil.value);
    for (const h of halos) { h.sp.visible = nightLevel > 0.25; h.mat.opacity = h.baseOp * k; }
    for (const b of beacons) { b.sp.visible = nightLevel > 0.1; b.mat.opacity = b.baseOp * k; }
    if (beacons.length) beacons[0].mat.opacity *= pulse;
  };
  return {
    group, plan, meshes: [orangeMesh, whiteMesh, glassMesh, shibaMesh, coreMesh, deckGlassMesh],
    /** The fog veil (0..1) and the beacon / halo sprites, for tests. */
    veil: fogU.veil, lights: [...beacons, ...halos],
    /** Fog weather: level light | medium | heavy | null, colour the scene fog's (hex). */
    setFog(level, color = 0) {
      fogU.veil.value = fogVeil("tower", level);
      fogU.color.value.setHex(color);
      paintLights();
    },
    setPreset(name) {
      const tint = SKY_TINT[name] ?? SKY_TINT.day;
      mistU.uHaze.value.setHex(tint.haze);
      const share = WINDOW_SHARE[name] ?? 0;
      const night = share > 0.6, dusk = name === "dusk", mist = name === "mist";
      nightLevel = night ? 1 : dusk ? 0.55 : mist ? 0.2 : 0;

      // surrounding Shiba neighborhood blocks follow the same atmospheric haze as mid-layer buildings
      const sk = 0.34;
      shibaMat.color.setScalar((1 - sk) * (night ? 0.45 : 1));
      shibaMat.emissive.setHex(tint.haze).multiplyScalar(sk * (night ? 0.65 : 1));

      if (night) {
        // Landmark Light: the truss lit a vivid orange, the white bands, the core and the deck glass near white. Bloom
        // takes a pixel whole once it is over the threshold (core.js 0.78), so a saturated orange could only glow by
        // going pale: the truss stays just under it and the white parts go over, glowing like the office's lamps
        orangeMat.color.setHex(0x000000);
        orangeMat.emissive.setRGB(1.0, 0.36, 0.1);
        whiteMat.color.setHex(0x000000);
        whiteMat.emissive.setRGB(0.92, 0.9, 0.86);
        glassMat.color.setHex(K.glassNight);
      } else if (dusk) {
        const k = 0.20;
        orangeMat.color.setScalar(1 - k);
        orangeMat.emissive.setHex(tint.haze).multiplyScalar(k * 0.7).add(new T.Color(0x9a3614).multiplyScalar(0.24));
        whiteMat.color.setScalar(1 - k);
        whiteMat.emissive.setHex(tint.haze).multiplyScalar(k * 0.7).add(new T.Color(0x8a6448).multiplyScalar(0.14));
        glassMat.color.setHex(K.glassDusk);
      } else {
        const k = mist ? 0.28 : 0.22;
        orangeMat.color.setScalar(1 - k);
        orangeMat.emissive.setHex(tint.haze).multiplyScalar(k);
        whiteMat.color.setScalar(1 - k);
        whiteMat.emissive.setHex(tint.haze).multiplyScalar(k);
        glassMat.color.setHex(K.glassDay);
      }
      // the core and the Main Deck's windows light up like the rest by day and dusk; at night they stay under the bloom
      // threshold (the windows do not glow; the core's glow is its sprite's)
      coreMat.color.copy(whiteMat.color); coreMat.emissive.copy(whiteMat.emissive);
      deckGlassMat.color.copy(glassMat.color);
      if (night) { coreMat.emissive.setRGB(0.9, 0.56, 0.24); deckGlassMat.color.setHex(K.deckGlassNight); }   // warm-lit shaft
      paintLights();
    },
    update(dt) {
      if (nightLevel <= 0.1 || !beacons.length) return;
      pulseT += dt;
      // calm, slow aviation beacon breathing (never frantic flashing)
      pulse = 0.62 + 0.38 * Math.sin(pulseT * 1.6);
      beacons[0].mat.opacity = beacons[0].baseOp * nightLevel * (1 - fogU.veil.value) * pulse;
    },
    dispose() {
      parent.remove(group);
      for (const x of owned) x.dispose?.();
    },
  };
}

// ---------------------------------------------------------------- backdrop builder

/**
 * buildBackdrop(parent, { hx, hz, s, detail }) → { group, setPreset(name), setFog(level, color), update(dt, t), dispose(), windows, plan }.
 * detail 1: masses only (buildings, ring, haze); 2: + far window lights and clouds; 3: + rooftop clutter.
 */
export function buildBackdrop(parent, { hx, hz, s, detail = 3 }) {
  const T = R();
  const plan = planSkyline({ hx, hz, s });
  const group = new T.Group(); group.name = "backdrop";
  group.position.y = CITY.drop * s;
  parent.add(group);
  const owned = [];                                       // materials / textures / geometries to dispose
  const own = (x) => { owned.push(x); return x; };
  const rnd = mulberry32(0xface);
  const C = CITY, bay = C.bay * s, storey = C.storey * s;
  const facade = own(facadeTexture());

  // near + mid buildings: one toon mesh each (vertex-coloured), near layer outlined; rooftop clutter on near
  const tints = [0xb9bfcc, 0xc9c3b6, 0xd2c8b8, 0xb4bccb, 0xc2b4a6, 0xa9b3c6, 0xd8cfc0], glassTints = [0x8fb0d0, 0x9cc0d8, 0x86a4c4];
  const boxesOf = (arr) => arr.flatMap((b) => {
    const color = b.kind === "glass" ? glassTints[Math.floor(rnd() * 3)] : tints[Math.floor(rnd() * tints.length)];
    const main = { x: b.x, z: b.z, w: b.w, d: b.d, y: b.bottom, h: b.top - b.bottom, color };
    if (b.kind !== "setback") return [main];
    const st = (2 + Math.floor(rnd() * 2)) * storey;               // a narrower top block (setback)
    return [main, { x: b.x - b.w * 0.12, z: b.z - b.d * 0.12, w: b.w * 0.62, d: b.d * 0.62, y: b.top, h: st, color }];
  });
  const nearBoxes = boxesOf(plan.near), midBoxes = boxesOf(plan.mid);
  const clutter = [];
  if (detail >= 3) {
    for (const b of plan.near) {
      const k = 1 + Math.floor(rnd() * 3);
      for (let i = 0; i < k; i++) {
        const w = (0.8 + rnd() * 1.6) * s, d = (0.8 + rnd() * 1.4) * s, h = (0.5 + rnd() * 1.2) * s;
        clutter.push({ x: b.x + (rnd() - 0.5) * (b.w - w) * 0.8, z: b.z + (rnd() - 0.5) * (b.d - d) * 0.8, w, d, y: b.top, h, color: rnd() < 0.5 ? 0xc8c8c8 : 0x8f939f, plain: true });
      }
      if (b.tank) clutter.push({ cyl: true, x: b.x + b.w * 0.25, z: b.z - b.d * 0.2, w: 1.4 * s, d: 1.4 * s, y: b.top + 0.6 * s, h: 1.3 * s, color: 0xb8c4d0, plain: true });
      clutter.push({ x: b.x, z: b.z, w: b.w + 0.1 * s, d: b.d + 0.1 * s, y: b.top, h: 0.3 * s, color: 0x9aa1b2, plain: true, parapet: true });
    }
  }
  // aerial perspective: each layer leans toward the preset's haze colour (colour × (1 − k) + emissive haze × k)
  const nearMat = own(toonMat({ map: facade, vertexColors: true })), midMat = own(toonMat({ map: facade, vertexColors: true }));
  // each layer sinks into the mist at its own level (CITY.cityHaze / ringHaze); one haze colour for all, set per preset
  const cityHaze = { value: new T.Color(SKY_TINT.day.haze) };
  const olMat = own(outlineMaterial().clone());   // the shared outline can't carry the mist patch
  for (const m of [nearMat, midMat, olMat]) melt(m, cityHaze, (C.cityHaze + C.drop) * s, C.cityFade * s);
  const layerHaze = [[nearMat, ATMOSPHERE.near.far], [midMat, ATMOSPHERE.mid.far]];
  const nearMesh = new T.Mesh(own(mergeBoxes([...nearBoxes, ...clutter.filter((c) => !c.parapet)], { bay, storey })), nearMat);
  const midMesh = new T.Mesh(own(mergeBoxes(midBoxes, { bay, storey })), midMat);
  const olMesh = new T.Mesh(own(mergeBoxes(nearBoxes, { grow: 0.026 * s })), olMat);
  for (const m of [nearMesh, midMesh]) { m.receiveShadow = false; m.castShadow = false; group.add(m); }
  group.add(olMesh);

  // far ring: flat silhouettes, day colour from the preset, lit-window dots at night
  // no scene fog: at 230–280 out it would swallow the ring whole; its per-preset colours are already the hazed ones
  const ringMat = own(new T.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, fog: false }));
  // the farthest layer: hazier, darker at night and greyer than the mid buildings (aerial perspective; it is unlit and
  // unfogged, so this is all the distance it gets). Per preset in setPreset.
  const ringLook = { far: { value: 0 }, desat: { value: 0 }, dim: { value: 0 } };   // ATMOSPHERE.ring, per preset
  const ringFog = { veil: { value: 0 }, color: { value: new T.Color() } };   // fog weather (setFog)
  melt(ringMat, cityHaze, (C.ringHaze + C.drop) * s, C.ringFade * s, ringLook, ringFog);
  const ringBoxes = plan.ring.map((b) => ({ x: b.x, z: b.z, w: b.w, d: b.d, y: b.bottom, h: b.top - b.bottom, ry: b.ry, color: 0xe8e8e8 + 0 }));
  // one texture tile = RING_CELLS bays × storeys of the near facade module, so windows match the near buildings' size
  const ringMesh = new T.Mesh(own(mergeBoxes(ringBoxes, { bay: bay * RING_CELLS, storey: storey * RING_CELLS })), ringMat);
  group.add(ringMesh);
  const ringNight = own(ringFacadeTexture(true)), ringDay = own(ringFacadeTexture(false));

  // distant Tokyo Tower landmark
  const tower = buildTokyoTower(group, { s, detail });

  // haze sea
  const hazeTex = own(hazeTexture());
  const hazeMat = own(new T.MeshBasicMaterial({ map: hazeTex, color: 0xa9c4dc, transparent: true, depthWrite: false }));
  const haze = new T.Mesh(own(new T.CircleGeometry(700 * s, 64)), hazeMat);
  haze.rotation.x = -PI / 2; haze.position.y = C.hazeY * s; haze.renderOrder = -2;
  group.add(haze);

  // clouds (detail ≥ 2): slow tangential drift around the floor
  const clouds = [];
  if (detail >= 2) {
    const ptex = own(puffTexture());
    for (let i = 0; i < 14; i++) {
      const sp = new T.Sprite(own(new T.SpriteMaterial({ map: ptex, color: 0xb8bfcc, transparent: true, opacity: 0.5, depthWrite: false })));
      const W = (34 + rnd() * 40) * s;
      sp.scale.set(W, W * 0.32, 1);
      const a = -PI * 0.15 + rnd() * PI * 2, rad = (140 + rnd() * 180) * s, y = (-20 + rnd() * 24) * s;
      clouds.push({ sp, a, rad, y, w: (PI * 2) / (700 + rnd() * 500), op: 0.7 + rnd() * 0.3 });
      group.add(sp);
    }
  }

  // far window lights (detail ≥ 2): instanced quads on the faces that look at the office
  let windows = null, blinker = null, winColors = null;
  if (detail >= 2) {
    const spots = [];
    for (const b of [...plan.near, ...plan.mid]) {
      const lowest = Math.max(b.bottom, (C.cityHaze + C.cityFade * 0.7) * s);   // no lit windows down in the mist
      for (const f of b.faces) {
        const span = f[1] === "z" ? b.w : b.d, nb = Math.max(1, Math.floor(span / bay)) * 2;   // two panes per bay
        const fade = 1 - 0.35 * Math.min(1, b.out / (C.midOut[1] * s));                       // farther = dimmer
        for (let k = 0; k < nb; k++) {
          const u = -span / 2 + (k + 0.5) * (span / nb);
          for (let y = b.top - storey * 0.45; y > lowest; y -= storey) {
            if (rnd() > 0.55) continue;
            const warm = rnd() < 0.72, br = (0.82 + rnd() * 0.18) * fade;
            const sg = f[0] === "+" ? 1 : -1;
            spots.push(f[1] === "z"
              ? { x: b.x + u, y, z: b.z + sg * (b.d / 2 + 0.03 * s), ry: sg > 0 ? 0 : PI, warm, br }
              : { x: b.x + sg * (b.w / 2 + 0.03 * s), y, z: b.z + u, ry: sg > 0 ? PI / 2 : -PI / 2, warm, br });
          }
        }
      }
    }
    const geo = own(new T.PlaneGeometry(bay * 0.36, storey * 0.42));
    const mat = own(new T.MeshBasicMaterial({ color: 0xffffff }));
    windows = new T.InstancedMesh(geo, mat, Math.max(1, spots.length));
    windows.count = spots.length;
    const m4 = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), one = new T.Vector3(1, 1, 1);
    winColors = spots.map((sp, i) => {
      m4.compose(new T.Vector3(sp.x, sp.y, sp.z), q.setFromEuler(e.set(0, sp.ry, 0)), one);
      windows.setMatrixAt(i, m4);
      return new T.Color(sp.warm ? (rnd() < 0.5 ? 0xffc878 : 0xffe0a8) : 0xd8e6ff).multiplyScalar(sp.br);
    });
    windows.instanceMatrix.needsUpdate = true;
    windows.frustumCulled = false;
    blinker = new WindowBlinker(spots.length);
    group.add(windows);
  }
  const tmpC = new (T.Color)();
  const paintWindows = () => {
    if (!windows) return;
    for (let i = 0; i < winColors.length; i++) windows.setColorAt(i, tmpC.copy(winColors[i]).multiplyScalar(blinker.level[i]));
    if (windows.instanceColor) windows.instanceColor.needsUpdate = true;
    windows.visible = blinker.share > 0 || blinker.level.some((v) => v > 0);
  };

  let preset = null, winDirty = false, winT = 0;
  const api = {
    group, plan, tower, get windows() { return windows; }, get blinker() { return blinker; },
    /** Objects that move every frame (keep matrixAutoUpdate on). */
    dynamic: clouds.map((c) => c.sp),
    setPreset(name, { instant = false } = {}) {
      if (preset === name) return;
      const first = preset == null;
      preset = name;
      const tint = SKY_TINT[name] ?? SKY_TINT.day;
      const night = (WINDOW_SHARE[name] ?? 0) > 0.6;
      const look = night ? ATMOSPHERE.ring.night : ATMOSPHERE.ring.day;
      for (const k of ["far", "desat", "dim"]) ringLook[k].value = look[k];
      ringMat.map = night ? ringNight : ringDay; ringMat.color.setHex(night ? 0xffffff : tint.ring); ringMat.needsUpdate = true;
      hazeMat.color.setHex(tint.haze); cityHaze.value.setHex(tint.haze);
      const cn = ATMOSPHERE.cityNight;
      for (const [m, k] of layerHaze) { m.color.setScalar((1 - k) * (night ? 1 - cn.dim : 1)); m.emissive.setHex(tint.haze).multiplyScalar(k * (night ? cn.glow : 1)); }
      for (const c of clouds) { c.sp.material.color.setHex(tint.cloud); c.sp.material.opacity = tint.cloudOp * c.op; }
      tower.setPreset(name);
      if (blinker) { blinker.setShare(WINDOW_SHARE[name] ?? 0, { instant: instant || first }); paintWindows(); }
    },
    /** Fog weather (level light | medium | heavy | null, the scene fog's colour): veils the far ring and the tower. */
    setFog(level, color = 0) {
      ringFog.veil.value = fogVeil("ring", level); ringFog.color.value.setHex(color);
      tower.setFog(level, color);
    },
    update(dt) {
      for (const c of clouds) {
        c.a += c.w * dt;
        c.sp.position.set(Math.sin(c.a) * c.rad, c.y, -Math.cos(c.a) * c.rad);
      }
      tower.update(dt);
      // the blinker advances every frame, but the ~2.5k instance colours are re-uploaded at most 10 times a
      // second (a 2.2 s fade in 0.1 s steps reads smooth on distant windows)
      if (blinker && blinker.update(dt)) winDirty = true;
      winT += dt;
      if (winDirty && winT >= 0.1) { winT = 0; winDirty = false; paintWindows(); }
    },
    dispose() {
      tower.dispose();
      parent.remove(group);
      windows?.dispose?.();
      for (const x of owned) x.dispose?.();
    },
  };
  api.update(0);
  return api;
}

// ---------------------------------------------------------------- rainNight glass rain

/**
 * GlassRain on the outer face of the curtain walls: still droplets + drops that wait, slide (stop-and-go)
 * and leave fading water trails. walls: [{ axis: "z" | "x", at, a0, a1 }] — a plane at z = at (or x = at)
 * spanning a0..a1 along the other axis, y ∈ [0.15, 3.2]. Additive, so trails fade by colour.
 */
export function buildGlassRain(parent, walls, { density = 4, seed = 0x0d40 } = {}) {
  const T = R();
  const rnd = mulberry32(seed);
  const group = new T.Group(); group.name = "glass-rain"; group.visible = false;
  parent.add(group);
  const dropTex = ctex(32, 32, (g) => {
    const r = g.createRadialGradient(13, 12, 1, 16, 16, 15);
    r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.5, "rgba(200,220,255,.6)"); r.addColorStop(1, "rgba(200,220,255,0)");
    g.fillStyle = r; g.fillRect(0, 0, 32, 32);
  });
  const len = walls.reduce((a, w) => a + (w.a1 - w.a0), 0);
  const nDrops = Math.round(len * density), nStill = Math.round(len * density * 2.2);
  const add = (geo, color, n) => {
    const m = new T.InstancedMesh(geo, new T.MeshBasicMaterial({ map: geo.userData.tex ?? null, color: 0xffffff, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide }), n);
    m.frustumCulled = false; m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    for (let i = 0; i < n; i++) m.setColorAt(i, new T.Color(color));
    group.add(m);
    return m;
  };
  const dg = new T.PlaneGeometry(0.045, 0.06); dg.userData.tex = dropTex;
  const sg = new T.PlaneGeometry(0.028, 0.034); sg.userData.tex = dropTex;
  const tg = new T.PlaneGeometry(0.012, 1); tg.translate(0, -0.5, 0);           // top at the origin
  const drops = add(dg, 0x8ea2c8, nDrops), still = add(sg, 0x6f80a6, nStill), trails = add(tg, 0x000000, nDrops);
  const pick = () => { let u = rnd() * len; for (const w of walls) { const L = w.a1 - w.a0; if (u <= L) return [w, w.a0 + u]; u -= L; } return [walls[0], walls[0].a0]; };
  const m4 = new T.Matrix4(), q = new T.Quaternion(), v = new T.Vector3(), sc = new T.Vector3();
  const qZ = new T.Quaternion(), qX = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), PI / 2);
  const place = (mesh, i, w, a, y, sy = 1) => {
    v.set(w.axis === "z" ? a : w.at, y, w.axis === "z" ? w.at : a);
    sc.set(1, sy, 1);
    mesh.setMatrixAt(i, m4.compose(v, w.axis === "z" ? qZ : qX, sc));
  };
  for (let i = 0; i < nStill; i++) { const [w, a] = pick(); place(still, i, w, a, 0.2 + rnd() * 3.0); }
  still.instanceMatrix.needsUpdate = true;
  const st = [];
  const spawn = (d, init) => { const [w, a] = pick(); d.w = w; d.a = a; d.y = init ? 0.4 + rnd() * 2.7 : 2.4 + rnd() * 0.8; d.top = d.y; d.v = 0; d.wait = rnd() * 2.5; d.trail = 0; };
  for (let i = 0; i < nDrops; i++) { const d = {}; spawn(d, true); st.push(d); }
  const tc = new T.Color(), trailC = new T.Color(0x5d6d92);
  return {
    group,
    set active(on) { group.visible = on; },
    get active() { return group.visible; },
    update(dt) {
      if (!group.visible) return;
      st.forEach((d, i) => {
        if (d.wait > 0) { d.wait -= dt; d.trail = Math.max(0, d.trail - dt / 3); }
        else {
          d.v = 0.12 + rnd() * 0.33;
          d.y -= d.v * dt; d.trail = 1;
          if (rnd() < dt * 0.6) d.wait = 0.3 + rnd() * 1.4;          // stop-and-go
          if (d.y < 0.18) spawn(d, false);
        }
        place(drops, i, d.w, d.a, d.y);
        place(trails, i, d.w, d.a, d.top, Math.max(0.001, d.top - d.y));
        trails.setColorAt(i, tc.copy(trailC).multiplyScalar(d.trail * 0.8));
      });
      drops.instanceMatrix.needsUpdate = true; trails.instanceMatrix.needsUpdate = true; trails.instanceColor.needsUpdate = true;
    },
    dispose() {
      parent.remove(group);
      for (const m of [drops, still, trails]) { m.geometry.dispose(); m.material.dispose(); m.dispose?.(); }
      dropTex.dispose();
    },
  };
}
