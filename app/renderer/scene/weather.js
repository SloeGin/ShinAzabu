// Prompt v4 §4 weather presets (verbatim table) + local-time selection + override parsing,
// and the runtime that applies a preset to a scene (sky, fog, the three ambient lights, shadows, particles).
// Pure data and selection functions are THREE-free so node --test can import them.

import { deriveView, DEFAULT_BOUNDS } from "./bounds.js";
const R = () => globalThis.THREE;

/** §4 table. Values are final ("the values in the table are final"). */
export const PRESETS = Object.freeze({
  rainNight: {
    key: "rain", sky: ["#1b2448", "#0f1531", "#05070e"], skyMid: 0.5,
    fog: { color: 0x0e1430, density: 0.0075 },
    ambient: { color: 0x3a4677, intensity: 0.62 },
    hemi: { sky: 0x6f82d6, ground: 0x1c1a33, intensity: 0.38 },
    dir: { color: 0x9fb0ff, intensity: 0.45, position: [-6, 18, 12], shadow: false },
    artificial: { indoor: "warm", outdoor: "coolWhite", note: "indoor warm light + cool-white street lamps" },
    ground: "wet", particles: "rain", farEvent: null,
  },
  snowNight: {
    key: "snow", sky: ["#1b2448", "#0f1531", "#05070e"], skyMid: 0.5,
    fog: { color: 0x0e1430, density: 0.0075 },
    ambient: { color: 0x3a4677, intensity: 0.62 },
    hemi: { sky: 0x6f82d6, ground: 0x1c1a33, intensity: 0.38 },
    dir: { color: 0x9fb0ff, intensity: 0.45, position: [-6, 18, 12], shadow: false },
    artificial: { indoor: "warm", outdoor: "warm", sodium: 0xffb066, incandescent: 0xffd9a0, hearth: 0xff8a3a, note: "all warm" },
    ground: "meltOnly", particles: "snow", farEvent: null,
  },
  day: {
    key: "day", sky: ["#5b95cf", "#9fc3e3", "#d9cfbf"], skyMid: 0.5,
    fog: { color: 0xa9c4dc, density: 0.0045 },
    ambient: { color: 0xb8c4e2, intensity: 0.32 },
    hemi: { sky: 0xbcd2f4, ground: 0x7a6c5e, intensity: 0.2 },
    dir: { color: 0xffeccc, intensity: 0.5, position: [-13, 17, 9], shadow: true },
    artificial: { indoor: "warm", outdoor: "off", note: "indoor warm light, outdoor lights off" },
    ground: null, particles: "dust", farEvent: null,
  },
  dusk: {
    key: "dusk", sky: ["#2b2c63", "#9b5277", "#eda05d"], skyMid: 0.55,
    fog: { color: 0x8a5a76, density: 0.0075 },
    ambient: { color: 0x4c4a7e, intensity: 0.5 },
    hemi: { sky: 0x8f86c9, ground: 0x2a2034, intensity: 0.35 },
    dir: { color: 0xffb36b, intensity: 0.8, position: [-15, 10, 13], shadow: true },
    artificial: { indoor: "warm", outdoor: "lantern", lantern: 0xffb46a, note: "indoor warm light + lanterns, stone lanterns, votive lamps; no cool-white street lamps" },
    ground: null, particles: "dust", farEvent: null,
  },
  mist: {
    key: "mist", sky: ["#4d6190", "#8d98ba", "#c4aea6"], skyMid: 0.5,
    fog: { color: 0x9ea7c2, density: 0.0075, levels: { light: 0.0075, medium: 0.0135, heavy: 0.018 } },
    ambient: { color: 0x7f8bb5, intensity: 0.55 },
    hemi: { sky: 0xa8b8e8, ground: 0x3b3a52, intensity: 0.42 },
    dir: { color: 0xc9d4ff, intensity: 0.5, position: [-6, 18, 12], shadow: false },
    artificial: { indoor: "warm", outdoor: "lantern", note: "indoor warm light + lanterns, andon lamps, hearth fire; no cool-white street lamps" },
    ground: "dew", particles: "mist", farEvent: null,
  },
  night: {
    key: "night", sky: ["#1b2448", "#0f1531", "#05070e"], skyMid: 0.5,
    fog: { color: 0x0e1430, density: 0.0075 },
    ambient: { color: 0x3a4677, intensity: 0.62 },
    hemi: { sky: 0x6f82d6, ground: 0x1c1a33, intensity: 0.38 },
    dir: { color: 0x9fb0ff, intensity: 0.45, position: [-6, 18, 12], shadow: false },
    artificial: { indoor: "warm", outdoor: "festival", bulb: 0xffd7a6, string: 0xffc890, stone: 0xffc98a, big: 0xffc890, note: "stall bulbs, lantern strings, stone lanterns; no cool-white street lamps" },
    ground: "waterOnly", particles: "fireflies", farEvent: "fireworks",
  },
});
export const PRESET_NAMES = Object.freeze(Object.keys(PRESETS));
/** §4 shadow settings (day, dusk). */
export const SHADOW = Object.freeze({ mapSize: 2048, extent: 15, near: 1, far: 60, bias: -0.0006, normalBias: 0.03 });

const ALIASES = {
  rain: "rainNight", rainy: "rainNight", "rain-night": "rainNight",
  snow: "snowNight", snowy: "snowNight", "snow-night": "snowNight",
  day: "day", sunny: "day", afternoon: "day",
  dusk: "dusk", evening: "dusk", sunset: "dusk",
  mist: "mist", dawn: "mist", morning: "mist",
  night: "night", "summer-night": "night", clear: "night",
};
/** Preset name from a preset key or an ASCII alias; null when unknown. */
export function normalizePreset(name) {
  if (typeof name !== "string") return null;
  const s = name.trim();
  if (PRESETS[s]) return s;
  return ALIASES[s.toLowerCase()] ?? null;
}
/** "HH:MM" → minutes after midnight, or null. */
export function parseTime(s) {
  if (typeof s !== "string") return null;
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(s);
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}
/**
 * Pick by local time: mist 6–9, day 9–17, dusk 17–19, night 19–6.
 * Night is snowNight when flags.snow, rainNight when flags.rain, else night (original design: rain only replaces the night preset).
 * override.weather wins outright; override.time replaces the clock.
 */
export function pickPreset({ minutes, flags = {}, override = {} } = {}) {
  const forced = normalizePreset(override.weather);
  if (forced) return forced;
  const ot = parseTime(override.time);
  const m = ot ?? minutes;
  const h = m / 60;
  if (h >= 6 && h < 9) return "mist";
  if (h >= 9 && h < 17) return "day";
  if (h >= 17 && h < 19) return "dusk";
  if (flags.snow) return "snowNight";
  if (flags.rain) return "rainNight";
  return "night";
}
export const minutesOf = (d) => d.getHours() * 60 + d.getMinutes();

// ---------------------------------------------------------------- real weather (backend state.weather)
// Deviation: rain/snow only replace the night presets → rain and snow in day, morning and dusk = that period's preset + an overlay (sky and fog color mixed 40% toward the mist fog color,
// directional light ×0.6 with no shadows, particles swapped for rain/snow); fog = mist's light/medium/heavy fog density + mist particles + sky mixed 30/60/85% toward the fog color. Reason: real weather (2026-12-04, the person's request).
export const OVERCAST = Object.freeze({ grey: 0x9ea7c2, mix: 0.4, sun: 0.6 });
export const FOG_LEVELS = PRESETS.mist.fog.levels;
/** Fog: the sky fades toward the fog colour too, or fogged-out towers leave blue gaps against it. */
export const FOG_SKY_MIX = Object.freeze({ light: 0.3, medium: 0.6, heavy: 0.85 });
const NIGHT = "night";

/**
 * Time-of-day preset + real weather → { name, overlay }. overlay = { precip: "rain"|"snow"|null, fog: "light"|"medium"|"heavy"|null } | null.
 * --weather wins outright (no overlay); --time only replaces the clock. Night rain/snow use the rainNight/snowNight presets as they are.
 */
export function composeWeather({ minutes, real = null, override = {} } = {}) {
  const forced = normalizePreset(override.weather);
  if (forced) return { name: forced, overlay: null };
  let name = pickPreset({ minutes, override });
  if (!real || typeof real !== "object") return { name, overlay: null };
  let precip = real.kind === "rain" || real.kind === "snow" ? real.kind : null;
  const fog = FOG_LEVELS[real.fog] ? real.fog : real.kind === "fog" ? "light" : null;
  if (name === NIGHT && precip) { name = precip === "rain" ? "rainNight" : "snowNight"; precip = null; }
  return { name, overlay: precip || fog ? { precip, fog } : null };
}

const mixHex = (a, b, t) => {
  const ch = (x, k) => (x >> k) & 255;
  const m = (k) => Math.round(ch(a, k) + (ch(b, k) - ch(a, k)) * t);
  return (m(16) << 16) | (m(8) << 8) | m(0);
};
const css = (n) => "#" + n.toString(16).padStart(6, "0");
const num = (c) => parseInt(String(c).replace("#", ""), 16);

/** A preset with the real-weather overlay applied (a new object; PRESETS stay frozen and untouched). */
export function overlayPreset(p, overlay) {
  if (!overlay) return p;
  const q = { ...p, fog: { ...p.fog }, dir: { ...p.dir } };
  if (overlay.precip) {
    const g = OVERCAST.grey, t = OVERCAST.mix;
    q.sky = p.sky.map((c) => css(mixHex(num(c), g, t)));
    q.fog.color = mixHex(p.fog.color, g, t);
    q.dir.intensity = p.dir.intensity * OVERCAST.sun;
    q.dir.shadow = false;
    q.particles = overlay.precip;
    q.ground = overlay.precip === "rain" ? "wet" : "meltOnly";
  }
  if (overlay.fog) {
    q.fog.density = FOG_LEVELS[overlay.fog];
    delete q.fog.levels;
    const sky = q.sky, fc = q.fog.color, t = FOG_SKY_MIX[overlay.fog];
    q.sky = sky.map((c) => css(mixHex(num(c), fc, t)));
    if (!overlay.precip) q.particles = "mist";
    q.farEvent = null;
  }
  return q;
}

// ---------------------------------------------------------------- runtime (needs THREE + DOM)

function skyTexture(p) {
  const c = document.createElement("canvas");
  c.width = 4; c.height = 256;
  const g = c.getContext("2d");
  const l = g.createLinearGradient(0, 0, 0, 256);
  l.addColorStop(0, p.sky[0]); l.addColorStop(p.skyMid, p.sky[1]); l.addColorStop(1, p.sky[2]);
  g.fillStyle = l; g.fillRect(0, 0, 4, 256);
  return new (R().CanvasTexture)(c);
}

/**
 * Owns the three preset lights + sky + fog + particles of one scene.
 * apply(name) swaps them; scene structure never changes. setFloorBounds() rescales what Prompt v4 sized for
 * the 20×20 base: fog density ÷ s, shadow camera ±15·s / far 60·s centred on the floor, sun offset × s
 * (same direction), particle areas = the floor. At 20×20 every value is the table value.
 */
export class Weather {
  constructor({ scene, renderer, fogLevel = "light", onSkyMid } = {}) {
    const T = R();
    this.scene = scene; this.renderer = renderer; this.fogLevel = fogLevel; this.onSkyMid = onSkyMid;
    this.ambient = new T.AmbientLight(0xffffff, 0);
    this.hemi = new T.HemisphereLight(0xffffff, 0x000000, 0);
    this.dir = new T.DirectionalLight(0xffffff, 0);
    this.dir.shadow.mapSize.set(SHADOW.mapSize, SHADOW.mapSize);
    this.dir.shadow.bias = SHADOW.bias; this.dir.shadow.normalBias = SHADOW.normalBias;
    scene.add(this.ambient, this.hemi, this.dir, this.dir.target);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    scene.fog = new T.FogExp2(0x000000, 0);
    this.name = null; this.overlay = null; this.key = null; this.preset = null; this.particles = null; this.sky = null;
    /** Roof footprints that stop rain/snow: [{x0,x1,z0,z1,y}] (F3 registers its ceilings here). */
    this.roofs = [];
    /** Outdoor band for rain/snow/mist/fireflies (F3: outside the glass): { rects: [{x0,x1,z0,z1}], top, bottom } or null = the floor. */
    this.outdoor = null;
    this.view = null;
    this.setFloorBounds(DEFAULT_BOUNDS);
  }
  setFloorBounds(b) {
    this.view = deriveView(b);
    const v = this.view, sc = this.dir.shadow.camera, e = v.shadow.extent;
    sc.left = -e; sc.right = e; sc.top = e; sc.bottom = -e;
    sc.near = v.shadow.near; sc.far = v.shadow.far; sc.updateProjectionMatrix();
    this.dir.target.position.set(v.center.x, 0, v.center.z);
    if (this.preset) {
      const n = this.name; this.key = null; this.apply(n, this.overlay);   // re-place sun, fog, particles for the new floor
    }
    return v;
  }
  /** Preset by name, optionally with the real-weather overlay (composeWeather). Same name + overlay → no-op. */
  apply(name, overlay = null) {
    const base = PRESETS[name];
    if (!base) throw new Error(`unknown weather preset ${name}`);
    const key = name + JSON.stringify(overlay ?? null);
    if (this.key === key) return;
    const p = overlayPreset(base, overlay);
    this.name = name; this.overlay = overlay ?? null; this.key = key; this.preset = p;
    this.sky?.dispose();
    this.sky = skyTexture(p);
    this.scene.background = this.sky;
    const dens = p.fog.levels ? (p.fog.levels[this.fogLevel] ?? p.fog.density) : p.fog.density;
    this.scene.fog.color.setHex(p.fog.color); this.scene.fog.density = dens * this.view.fogScale;
    this.ambient.color.setHex(p.ambient.color); this.ambient.intensity = p.ambient.intensity;
    this.hemi.color.setHex(p.hemi.sky); this.hemi.groundColor.setHex(p.hemi.ground); this.hemi.intensity = p.hemi.intensity;
    this.dir.color.setHex(p.dir.color); this.dir.intensity = p.dir.intensity;
    const [px, py, pz] = p.dir.position, s = this.view.s;
    this.dir.position.set(this.view.center.x + px * s, py * s, this.view.center.z + pz * s);
    this.dir.castShadow = p.dir.shadow;
    this.onSkyMid?.(p.sky[1]);
    this.particles?.dispose();
    this.particles = makeParticles(p.particles, this);
  }
  /** Move outdoor particles (rain, snow, mist, fireflies) into these rects; null puts them back over the floor. */
  setOutdoor(o) {
    this.outdoor = o && o.rects?.length ? o : null;
    if (this.preset) { this.particles?.dispose(); this.particles = makeParticles(this.preset.particles, this); }
  }
  update(dt, t, camera) { this.particles?.update(dt, t, camera); }
  dispose() { this.particles?.dispose(); this.sky?.dispose(); }
}

// ---------------------------------------------------------------- §11 particle modules

const span = ([a, b]) => a + Math.random() * (b - a);
/** Where outdoor particles live: weighted rects of w.outdoor, else the floor bounds. */
function area(w) {
  const o = w.outdoor;
  if (!o) { const A = w.view.particles; return { size: (A.x[1] - A.x[0]) * (A.z[1] - A.z[0]), top: 9, bottom: 0, pick: () => [span(A.x), span(A.z)], outdoor: false }; }
  const sizes = o.rects.map((r) => (r.x1 - r.x0) * (r.z1 - r.z0)), total = sizes.reduce((a, b) => a + b, 0);
  return {
    size: total, top: o.top ?? 9, bottom: o.bottom ?? 0, outdoor: true,
    pick: () => { let u = Math.random() * total; for (let i = 0; i < sizes.length; i++) { if (u <= sizes[i]) { const r = o.rects[i]; return [span([r.x0, r.x1]), span([r.z0, r.z1])]; } u -= sizes[i]; } const r = o.rects[0]; return [r.x0, r.z0]; },
  };
}
function roofAt(w, x, z) {
  for (const r of w.roofs) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r.y;
  return 0;
}
function softPuffTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  for (let i = 0; i < 7; i++) {
    const x = 30 + ((i * 37) % 68), y = 52 + ((i * 23) % 26), r = 26 + ((i * 13) % 16);
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, "rgba(255,255,255,.55)"); rg.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
  }
  return new (R().CanvasTexture)(c);
}
function dotTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 32;
  const g = c.getContext("2d");
  const rg = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  rg.addColorStop(0, "rgba(255,255,255,1)"); rg.addColorStop(0.4, "rgba(255,255,255,.6)"); rg.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = rg; g.fillRect(0, 0, 32, 32);
  return new (R().CanvasTexture)(c);
}

function makeParticles(kind, w) {
  switch (kind) {
    case "rain": return rain(w);
    case "snow": return snow(w);
    case "mist": return mist(w);
    case "dust": return dust(w);
    case "fireflies": return fireflies(w);
    default: return null;
  }
}
const own = (scene, objs, extra = []) => ({
  objs, dispose() {
    for (const o of objs) { scene.remove(o); o.geometry?.dispose(); o.material?.dispose(); }
    for (const x of extra) x.dispose();
  },
});

/** Rain: ~2600 LineSegments, #a3b8e2, opacity .42, slightly slanted; vanishes on roofs. */
function rain(w) {
  const T = R(), Ar = area(w), TOP = Ar.top, BOT = Ar.bottom, LEN = 0.32, SL = 0.08;
  // density of the §11 module (2600 over the 20×20 base, 9 high) kept for any area / height
  const N = Ar.outdoor ? Math.min(8000, Math.round(2600 * (Ar.size / 400) * ((TOP - BOT) / 9))) : Math.round(2600 * w.view.s * w.view.s);
  const pos = new Float32Array(N * 6), vel = new Float32Array(N);
  const seed = (i, y) => {
    const [x, z] = Ar.pick();
    pos.set([x, y, z, x + SL * LEN, y + LEN, z], i * 6);
    vel[i] = 11 + Math.random() * 4;
  };
  for (let i = 0; i < N; i++) seed(i, BOT + Math.random() * (TOP - BOT));
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
  const ls = new T.LineSegments(geo, new T.LineBasicMaterial({ color: 0xa3b8e2, transparent: true, opacity: 0.42, depthWrite: false }));
  ls.frustumCulled = false;
  w.scene.add(ls);
  const o = own(w.scene, [ls]);
  o.update = (dt) => {
    for (let i = 0; i < N; i++) {
      const k = i * 6, d = vel[i] * dt;
      pos[k + 1] -= d; pos[k + 4] -= d; pos[k] -= d * SL; pos[k + 3] -= d * SL;
      if (pos[k + 1] <= Math.max(BOT, roofAt(w, pos[k], pos[k + 2]))) seed(i, TOP + Math.random());
    }
    geo.attributes.position.needsUpdate = true;
  };
  return o;
}

/** Snow: ~3200 Points (size .12, #c9d3ee, opacity .85) + ~260 big flakes (size .22); sway; vanish on roofs. */
function snow(w) {
  const T = R(), tex = dotTexture(), objs = [], Ar = area(w), s2 = w.view.s * w.view.s, TOP = Ar.top, BOT = Ar.bottom;
  const layer = (n, size, fall) => {
    const N = Ar.outdoor ? Math.min(9000, Math.round(n * (Ar.size / 400) * ((TOP - BOT) / 9))) : Math.round(n * s2);
    const pos = new Float32Array(N * 3), ph = new Float32Array(N), home = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) { const [x, z] = Ar.pick(); pos.set([x, BOT + Math.random() * (TOP - BOT), z], i * 3); home.set([x, z], i * 2); ph[i] = Math.random() * 6.28; }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
    const pts = new T.Points(geo, new T.PointsMaterial({ color: 0xc9d3ee, size, map: tex, transparent: true, opacity: 0.85, depthWrite: false }));
    pts.frustumCulled = false;
    w.scene.add(pts); objs.push(pts);
    return (dt, t) => {
      for (let i = 0; i < N; i++) {
        const k = i * 3;
        pos[k + 1] -= fall * dt;
        pos[k] += Math.sin(t * 0.9 + ph[i]) * 0.25 * dt;
        pos[k + 2] += Math.cos(t * 0.7 + ph[i]) * 0.2 * dt;
        if (pos[k + 1] <= Math.max(BOT, roofAt(w, pos[k], pos[k + 2]))) { const [x, z] = Ar.pick(); pos[k] = x; pos[k + 2] = z; home.set([x, z], i * 2); pos[k + 1] = TOP; }
        const hx = home[i * 2], hz = home[i * 2 + 1];                // sway stays within ±0.6 of the spawn column
        pos[k] = Math.max(hx - 0.6, Math.min(hx + 0.6, pos[k])); pos[k + 2] = Math.max(hz - 0.6, Math.min(hz + 0.6, pos[k + 2]));
      }
      geo.attributes.position.needsUpdate = true;
    };
  };
  const a = layer(3200, 0.12, 0.7), b = layer(260, 0.22, 0.55);
  const o = own(w.scene, objs, [tex]);
  o.update = (dt, t) => { a(dt, t); b(dt, t); };
  return o;
}

/** mist fog puffs: 20 low (y .3–1.2, w 4.5–7, h .42w, op .16–.25) + 10 high (y 1.9–3.3, w 3.5–5.5, h .32w, op .08–.13). */
function mist(w) {
  const T = R(), tex = softPuffTexture(), objs = [], puffs = [], M0 = w.view.mist, Ar = w.outdoor ? area(w) : null;
  const r = (a, b) => a + Math.random() * (b - a);
  const add = (n, y0, y1, w0, w1, hk, o0, o1) => {
    for (let i = 0; i < n; i++) {
      const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, color: 0xbcc5da, transparent: true, depthWrite: false, opacity: r(o0, o1) }));
      const W = r(w0, w1);
      sp.scale.set(W, W * hk, 1);
      const [px, pz] = Ar ? Ar.pick() : [span(M0.x), span(M0.z)];
      sp.position.set(px, r(y0, y1), pz);
      w.scene.add(sp); objs.push(sp);
      const M = Ar ? { x: [px - 0.5, px + 0.5], z: [pz - 0.4, pz + 0.4] } : M0;
      puffs.push({ sp, x: sp.position.x, z: sp.position.z, op: sp.material.opacity, ph: Math.random() * 6.28, per: r(30, 55), M });
    }
  };
  add(20, 0.3, 1.2, 4.5, 7, 0.42, 0.16, 0.25);
  add(10, 1.9, 3.3, 3.5, 5.5, 0.32, 0.08, 0.13);
  const o = own(w.scene, objs, [tex]);
  o.update = (dt, t) => {
    for (const p of puffs) {
      const a = (t / p.per) * 6.28 + p.ph;
      p.sp.position.x = Math.max(p.M.x[0], Math.min(p.M.x[1], p.x + Math.sin(a) * 0.5));
      p.sp.position.z = Math.max(p.M.z[0], Math.min(p.M.z[1], p.z + Math.cos(a * 0.8) * 0.4));
      p.sp.material.opacity = p.op * (0.85 + 0.15 * Math.sin(a * 1.3));
    }
  };
  return o;
}

/** Sunlight dust: ~70 Points, 0xffd49a, size .07, additive, opacity .65, drift period > 20 s in front of the centre. */
function dust(w) {
  const T = R(), N = 70, tex = dotTexture(), { center: c, s } = w.view;
  const base = new Float32Array(N * 3), pos = new Float32Array(N * 3), ph = new Float32Array(N);
  for (let i = 0; i < N; i++) { base.set([c.x + (-4 + Math.random() * 8) * s, 0.6 + Math.random() * 3.2, c.z + (-1 + Math.random() * 7) * s], i * 3); ph[i] = Math.random() * 6.28; }
  pos.set(base);
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
  const pts = new T.Points(geo, new T.PointsMaterial({ color: 0xffd49a, size: 0.07, map: tex, transparent: true, opacity: 0.65, blending: T.AdditiveBlending, depthWrite: false }));
  pts.frustumCulled = false;
  w.scene.add(pts);
  const o = own(w.scene, [pts], [tex]);
  o.update = (dt, t) => {
    for (let i = 0; i < N; i++) {
      const k = i * 3, a = t * (6.28 / 24) + ph[i];
      pos[k] = base[k] + Math.sin(a) * 0.6; pos[k + 1] = base[k + 1] + Math.sin(a * 0.7 + 1) * 0.35; pos[k + 2] = base[k + 2] + Math.cos(a * 0.9) * 0.5;
    }
    geo.attributes.position.needsUpdate = true;
  };
  return o;
}

/** Fireflies: Points + radial glow texture, additive, each with its own slow blink, slow drift. */
function fireflies(w) {
  const T = R(), N = Math.round(36 * w.view.s * w.view.s), tex = dotTexture(), A = w.view.particles;
  const base = new Float32Array(N * 3), pos = new Float32Array(N * 3), col = new Float32Array(N * 3), ph = new Float32Array(N);
  const Ar = w.outdoor ? area(w) : null;
  for (let i = 0; i < N; i++) {
    const [fx, fz] = Ar ? Ar.pick() : [A.x[0] + 0.1 * (A.x[1] - A.x[0]) + 0.8 * Math.random() * (A.x[1] - A.x[0]), A.z[0] + 0.1 * (A.z[1] - A.z[0]) + 0.8 * Math.random() * (A.z[1] - A.z[0])];
    base.set([fx, 0.3 + Math.random() * 1.4, fz], i * 3); ph[i] = Math.random() * 6.28;
  }
  pos.set(base);
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute("color", new T.BufferAttribute(col, 3).setUsage(T.DynamicDrawUsage));
  const pts = new T.Points(geo, new T.PointsMaterial({ size: 0.16, map: tex, vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false }));
  pts.frustumCulled = false;
  w.scene.add(pts);
  const o = own(w.scene, [pts], [tex]);
  const c = new T.Color(0xc8ff7a);
  o.update = (dt, t) => {
    for (let i = 0; i < N; i++) {
      const k = i * 3, a = t * 0.25 + ph[i];
      pos[k] = base[k] + Math.sin(a) * 0.5; pos[k + 1] = base[k + 1] + Math.sin(a * 1.3) * 0.2; pos[k + 2] = base[k + 2] + Math.cos(a * 0.8) * 0.5;
      const b = Math.max(0, Math.sin(t * 0.9 + ph[i] * 3)) ** 2;
      col[k] = c.r * b; col[k + 1] = c.g * b; col[k + 2] = c.b * b;
    }
    geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
  };
  return o;
}
