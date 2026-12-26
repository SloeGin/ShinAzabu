// Prompt v4 §7 / §11 / §12 style kit: toon gradient map, material caches, outline-shell helpers,
// glow / light-pool textures, instanced small-object batches, dollhouse fade list, light registry.
//
// THREE is the global from the vendored r128 UMD build. It is read lazily (inside functions) so the
// pure parts of this module (GRADIENT_DATA, LightRegistry, mulberry32, smoothstep) import under node --test.

const R = () => globalThis.THREE;
const PI = Math.PI;

// ---- fixed constants (§3, §7) ----
export const GRADIENT_DATA = Object.freeze([0, 0, 0, 0, 130, 190, 255, 255]);
export const OUTLINE_COLOR = 0x15111f;
export const OUTLINE_T = Object.freeze({ big: 0.026, midMin: 0.012, midMax: 0.02, smallLimit: 0.3 });
export const FONT_SANS = '"Hiragino Kaku Gothic ProN","Hiragino Sans","Noto Sans JP","Yu Gothic","Meiryo",sans-serif';
export const FONT_SERIF = '"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif';
export const PALETTE = Object.freeze({
  road: 0x2b2f45, sidewalk: 0x6c7186, concrete: 0x5a5f74, stoneLo: 0x4a4f62, stoneHi: 0x5e6276,
  trimDark: 0x3a4053, trimMid: 0x4b5266, lightWallMax: 0xd9d2c4,
  accents: [0x1c9c8c, 0xff8f3a, 0x3a68d4],
  candy: ["#ff8a8a", "#ffd36e", "#7fd1ff", "#9be38f", "#f6a5ff", "#ff9f5a", "#6f8cff", "#5fd0b8"],
});

// ---- pure helpers ----
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const smoothstep = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

// ---- textures ----
export function ctex(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  draw(g, w, h);
  const t = new (R().CanvasTexture)(c);
  t.anisotropy = 4;
  return t;
}

let _grad = null, _glow = null, _streak = null;
/** §7: 8×1 LuminanceFormat DataTexture, NearestFilter, no mipmaps. */
export function gradientMap() {
  if (_grad) return _grad;
  const T = R();
  _grad = new T.DataTexture(new Uint8Array(GRADIENT_DATA), 8, 1, T.LuminanceFormat);
  _grad.minFilter = _grad.magFilter = T.NearestFilter;
  _grad.generateMipmaps = false;
  _grad.needsUpdate = true;
  return _grad;
}
/** §7 light and atmosphere: radial gradient 1 → .55 @ .22 → .12 @ .55 → 0. Shared by glow sprites, light pools, sky glows. */
export function glowTexture() {
  return _glow ??= ctex(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.22, "rgba(255,255,255,.55)");
    r.addColorStop(0.55, "rgba(255,255,255,.12)"); r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  });
}
/** §7 reflection-strip texture 64×256: bottom-up short bars, brightness falls by k^1.6 with random breaks (fixed seed). */
export function streakTexture() {
  return _streak ??= ctex(64, 256, (g, w, h) => {
    const rnd = mulberry32(0x5eed);
    for (let y = 0; y < h; y += 2) {
      const k = y / h;
      if (rnd() < 0.18 + 0.3 * k) continue;           // broken water glints
      const a = Math.pow(Math.max(0, 1 - k), 1.6) * (0.6 + 0.4 * rnd());
      const half = (w / 2) * (0.45 + 0.5 * rnd()) * (1 - 0.5 * k);
      const lg = g.createLinearGradient(w / 2 - half, 0, w / 2 + half, 0);
      lg.addColorStop(0, "rgba(255,255,255,0)"); lg.addColorStop(0.5, `rgba(255,255,255,${a.toFixed(3)})`); lg.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = lg; g.fillRect(w / 2 - half, h - y - 2, half * 2, 2);
    }
  });
}

// ---- materials (§7: same colour + params share one instance) ----
const toonC = new Map(), basicC = new Map();
let _OL = null, _GLASS = null;
export function toon(c) {
  if (!toonC.has(c)) toonC.set(c, new (R().MeshToonMaterial)({ color: c, gradientMap: gradientMap() }));
  return toonC.get(c);
}
export function basic(c) {
  if (!basicC.has(c)) basicC.set(c, new (R().MeshBasicMaterial)({ color: c }));
  return basicC.get(c);
}
/** Fresh (uncached) toon material, e.g. for textures or fading roof groups. */
export function toonMat(opts = {}) { return new (R().MeshToonMaterial)({ color: 0xffffff, gradientMap: gradientMap(), ...opts }); }
export function outlineMaterial() { return _OL ??= new (R().MeshBasicMaterial)({ color: OUTLINE_COLOR, side: R().BackSide }); }
/** §7 glass */
export function glassMaterial() {
  return _GLASS ??= new (R().MeshBasicMaterial)({ color: 0xa9d0ff, transparent: true, opacity: 0.1, depthWrite: false, side: R().DoubleSide });
}
/** True for module-cached materials (toon/basic caches, outline, glass): shared across builds, never disposed by a builder. */
export function isSharedMaterial(m) {
  if (!m) return false;
  if (m === _OL || m === _GLASS) return true;
  for (const v of toonC.values()) if (v === m) return true;
  for (const v of basicC.values()) if (v === m) return true;
  return false;
}
/** True for module-cached textures (gradient map, glow, streak). */
export function isSharedTexture(t) { return !!t && (t === _grad || t === _glow || t === _streak); }
export function decal(m) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; return m; }
const mat = (m) => (typeof m === "number" ? toon(m) : m);

function finish(parent, mesh, x, y, z) {
  mesh.position.set(x, y, z);
  if (mesh.material?.isMeshToonMaterial) { mesh.castShadow = true; mesh.receiveShadow = true; }
  parent.add(mesh);
  return mesh;
}
function shell(mesh, geo, olMat) {
  const s = new (R().Mesh)(geo, olMat ?? outlineMaterial());
  s.castShadow = false; s.receiveShadow = false;
  s.userData.outline = true;
  mesh.add(s);
  return s;
}

// ---- §12 builders. y is the BOTTOM; t > 0 adds an outline shell grown by the §7 rule. ----
/** bx(parent, w, h, d, colorOrMat, x, yBottom, z, t): box; shell w/h/d + 2t. */
export function bx(p, w, h, d, m, x, y, z, t = 0, olMat) {
  const T = R();
  const me = finish(p, new T.Mesh(new T.BoxGeometry(w, h, d), mat(m)), x, y + h / 2, z);
  if (t > 0) shell(me, new T.BoxGeometry(w + 2 * t, h + 2 * t, d + 2 * t), olMat);
  return me;
}
/** cy(parent, rTop, rBottom, h, mat, x, yBottom, z, t, seg): cylinder; shell radius + t, height + 2t. */
export function cy(p, rt, rb, h, m, x, y, z, t = 0, seg = 16, olMat) {
  const T = R();
  const me = finish(p, new T.Mesh(new T.CylinderGeometry(rt, rb, h, seg), mat(m)), x, y + h / 2, z);
  if (t > 0) shell(me, new T.CylinderGeometry(rt + t, rb + t, h + 2 * t, seg), olMat);
  return me;
}
/** cn(parent, r, h, mat, x, yBottom, z, t, seg): cone; shell radius + t, height + 2t. */
export function cn(p, r, h, m, x, y, z, t = 0, seg = 16, olMat) {
  const T = R();
  const me = finish(p, new T.Mesh(new T.ConeGeometry(r, h, seg), mat(m)), x, y + h / 2, z);
  if (t > 0) shell(me, new T.ConeGeometry(r + t, h + 2 * t, seg), olMat);
  return me;
}
/** ic(parent, r, mat, x, yCentre, z, t): Icosahedron detail 1 (faceted by itself, §3 r128 trap); shell radius + t. */
export function ic(p, r, m, x, y, z, t = 0, olMat) {
  const T = R();
  const me = finish(p, new T.Mesh(new T.IcosahedronGeometry(r, 1), mat(m)), x, y, z);
  if (t > 0) shell(me, new T.IcosahedronGeometry(r + t, 1), olMat);
  return me;
}
/** rod(parent, a, b, r, mat, t): cylinder between two points, aligned with quaternion.setFromUnitVectors. */
export function rod(p, a, b, r, m, t = 0, seg = 8, olMat) {
  const T = R();
  const A = new T.Vector3(a[0] ?? a.x, a[1] ?? a.y, a[2] ?? a.z), B = new T.Vector3(b[0] ?? b.x, b[1] ?? b.y, b[2] ?? b.z);
  const v = new T.Vector3().subVectors(B, A), len = v.length();
  const me = new T.Mesh(new T.CylinderGeometry(r, r, len, seg), mat(m));
  me.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize());
  const mid = A.clone().lerp(B, 0.5);
  finish(p, me, mid.x, mid.y, mid.z);
  if (t > 0) shell(me, new T.CylinderGeometry(r + t, r + t, len + 2 * t, seg), olMat);
  return me;
}
/** Vertical plane (normal +z, rotated by ry). y is the CENTRE (planes have no bottom). */
export function vplane(p, w, h, m, x, y, z, ry = 0) {
  const T = R();
  const me = new T.Mesh(new T.PlaneGeometry(w, h), mat(m));
  me.rotation.y = ry;
  me.position.set(x, y, z);
  p.add(me);
  return me;
}
/** Flat plane (rotateX −π/2: canvas top → −z, left → −x, §12). */
export function fplane(p, w, d, m, x, y, z, ry = 0) {
  const T = R();
  const me = new T.Mesh(new T.PlaneGeometry(w, d), mat(m));
  me.rotation.order = "YXZ";
  me.rotation.set(-PI / 2, ry, 0);
  me.position.set(x, y, z);
  if (me.material?.isMeshToonMaterial) me.receiveShadow = true;
  p.add(me);
  return me;
}

// ---- §7 glow sprite + light pool ----
export function glowSprite(color, size, opacity = 0.8, { fog = true } = {}) {
  const T = R();
  const sp = new T.Sprite(new T.SpriteMaterial({
    map: glowTexture(), color, transparent: true, opacity, blending: T.AdditiveBlending, depthWrite: false, fog,
  }));
  sp.scale.set(size, size, 1);
  return sp;
}
/**
 * Ground light pool. groundTop = top of the highest ground it covers, groundT = that ground's outline t;
 * height = groundTop + groundT + 0.015 (§7) so it never sinks into the outline shell.
 */
export function lightPool(rx, rz, color, opacity, groundTop = 0, groundT = 0) {
  const T = R();
  const m = new T.Mesh(new T.PlaneGeometry(rx * 2, rz * 2), decal(new T.MeshBasicMaterial({
    map: glowTexture(), color, transparent: true, opacity: clamp(opacity, 0.15, 0.32), blending: T.AdditiveBlending, depthWrite: false,
  })));
  m.rotation.x = -PI / 2;
  m.position.y = groundTop + groundT + 0.015;
  m.renderOrder = 2;
  return m;
}

// ---- §12 I(): small-object instance batches ----
const BATCH_GEO = {
  box: () => new (R().BoxGeometry)(1, 1, 1),
  cyl: () => new (R().CylinderGeometry)(0.5, 0.5, 1, 12),
  sph: () => new (R().SphereGeometry)(0.5, 12, 8),
  ico: () => new (R().IcosahedronGeometry)(0.5, 1),
  cone: () => new (R().ConeGeometry)(0.5, 1, 12),
};
export class Batches {
  constructor() { this.items = new Map(); this.built = []; }
  /** I(type, parent, x, yCentre, z, sx, sy, sz, color, rx, ry, rz): rotation order 'YXZ' (tilt about x, then turn about y). */
  I(type, parent, x, y, z, sx, sy, sz, color, rx = 0, ry = 0, rz = 0) {
    const T = R();
    if (!BATCH_GEO[type]) throw new Error(`unknown batch type ${type}`);
    parent.updateMatrixWorld(true);
    const m = new T.Matrix4().compose(
      new T.Vector3(x, y, z),
      new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, "YXZ")),
      new T.Vector3(sx, sy, sz));
    m.premultiply(parent.matrixWorld);
    if (!this.items.has(type)) this.items.set(type, []);
    this.items.get(type).push({ m, c: new T.Color(color) });
  }
  /** Bake everything into InstancedMeshes (frustumCulled = false, material colour 0xffffff, §3). */
  build(scene) {
    const T = R(), out = [];
    for (const [type, list] of this.items) {
      const im = new T.InstancedMesh(BATCH_GEO[type](), toonMat({ color: 0xffffff }), list.length);
      list.forEach((it, i) => { im.setMatrixAt(i, it.m); im.setColorAt(i, it.c); });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true;
      scene.add(im); out.push(im);
    }
    this.items.clear();
    this.built.push(...out);
    return out;
  }
  /** Remove every InstancedMesh this batch built and free its geometry and material (F2 deferred minor). */
  dispose() {
    for (const im of this.built) { im.parent?.remove(im); im.geometry?.dispose(); im.material?.dispose(); im.dispose?.(); }
    this.built = [];
    this.items.clear();
  }
}

// ---- §8 / §12 dollhouse fade (roof groups fade to 10% when polar < 0.61) ----
// Since the 45° pitch cap (camera.js MIN_POLAR = π/4 ≈ 0.785) the camera never gets there: roofs stay at 100%.
export class Fader {
  constructor() { this.mats = new Set(); this.hide = new Set(); this.op = 1; }
  material(m) { this.mats.add(m); return m; }
  hideWhenFaded(o) { this.hide.add(o); return o; }
  /** Forget a material or object (removed roof/ceiling group) so it can be collected. */
  delete(obj) { this.mats.delete(obj); this.hide.delete(obj); }
  clear() { this.mats.clear(); this.hide.clear(); }
  update(dt, polar) {
    const tgt = polar < 0.61 ? 0.1 : 1;
    this.op += (tgt - this.op) * Math.min(1, dt * 4);
    const tr = this.op < 0.995, dw = this.op > 0.5;
    for (const m of this.mats) {
      if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; }
      m.opacity = this.op; m.depthWrite = dw;
    }
    const vis = this.op > 0.6;
    for (const o of this.hide) o.visible = vis;
  }
}

// ---- §11 / §12 light registry ----
export const POINT_LIGHT_MAX = 12;
export const POINT_LIGHT_RULES = Object.freeze({ decay: 1.6, intensity: [0.5, 1.2], distance: [4, 9] });
/** §11 lighting rules: the four kinds, never mixed. */
export const LIGHT_TYPES = Object.freeze({
  shop: "shop",       // shop, indoor lighting: 2.2 s smoothstep on/off, steady while lit; point keeps 8% when off
  stall: "stall",     // festival stall bulbs: always on, perfectly steady
  fire: "fire",       // fire light: slow breathing ≤ ±4%, ≤ 4 Hz, two summed sines
  flicker: "flicker", // broken tube / neon: only when the scene explicitly asks for it
});
export const SHOP_TIMING = Object.freeze({ fade: 2.2, on: [22, 40], off: [7, 12], offPoint: 0.08, emissive: [0.2, 1] });
export const FIRE_BREATH = Object.freeze({ a1: 0.025, f1: 2.3, a2: 0.015, f2: 3.7 }); // rad/s; |sum| ≤ 0.04, ≤ 0.6 Hz

export function fireFactor(t, ph) {
  return 1 + FIRE_BREATH.a1 * Math.sin(t * FIRE_BREATH.f1 + ph) + FIRE_BREATH.a2 * Math.sin(t * FIRE_BREATH.f2 + ph * 1.7);
}

/**
 * One registry per scene. Each lamp registers its whole group (point light, glow sprites, emissive basic
 * materials, light pools, reflection streaks, warm interior emissives) with a §11 type; update() drives
 * every group by type, nothing else touches their intensities. Point lights are created once at init
 * (≤ 12); switching only changes intensity.
 */
export class LightRegistry {
  constructor({ max = POINT_LIGHT_MAX, makePoint, random = Math.random } = {}) {
    this.max = Math.min(max, POINT_LIGHT_MAX);
    this.makePoint = makePoint ?? ((c, i, d) => new (R().PointLight)(c, i, d, POINT_LIGHT_RULES.decay));
    this.random = random;
    this.lamps = [];
    this.points = 0;
    this.daylight = 1;
  }
  get pointCount() { return this.points; }
  /**
   * spec: { type, name?, point?: {color, intensity, distance, x, y, z, parent?}, sprites?: Sprite[],
   *         glows?: Material[] (MeshBasic emissive faces), pools?: Mesh[], streaks?: Mesh[], emissives?: Material[],
   *         cycle?: boolean (shop: run the on/off loop; false = stays as setOn left it), on?: boolean, explicit?: boolean }
   */
  add(spec) {
    const type = spec.type;
    if (!LIGHT_TYPES[type]) throw new Error(`unknown light type ${type}`);
    if (type === "flicker" && !spec.explicit) throw new Error("flicker lights need explicit: true (Prompt v4 §11)");
    let light = null;
    if (spec.point) {
      if (this.points >= this.max) throw new RangeError(`point light budget exceeded (${this.max}): ${spec.name ?? type}`);
      const { color, intensity, distance } = spec.point;
      const [i0, i1] = POINT_LIGHT_RULES.intensity, [d0, d1] = POINT_LIGHT_RULES.distance;
      if (!(intensity >= i0 && intensity <= i1)) throw new RangeError(`point intensity ${intensity} outside ${i0}–${i1}`);
      if (!(distance >= d0 && distance <= d1)) throw new RangeError(`point distance ${distance} outside ${d0}–${d1}`);
      light = this.makePoint(color, intensity, distance);
      if (light.position?.set) light.position.set(spec.point.x ?? 0, spec.point.y ?? 0, spec.point.z ?? 0);
      spec.point.parent?.add(light);
      this.points++;
    }
    const base = (arr, key) => (arr ?? []).map((o) => ({ o, v: key(o) }));
    const lamp = {
      type, name: spec.name ?? type, light, baseI: light?.intensity ?? 0,
      sprites: base(spec.sprites, (s) => s.material.opacity),
      pools: base(spec.pools, (m) => m.material.opacity),
      streaks: base(spec.streaks, (m) => m.material.opacity),
      glows: base(spec.glows, (m) => m.color.clone()),
      emissives: (spec.emissives ?? []).map((o) => ({ o })),
      ph: this.random() * PI * 2,
      cycle: type === "shop" && spec.cycle !== false,
      on: spec.on !== false, level: spec.on === false ? 0 : 1, from: 1, t: 0, fading: false,
      timer: 0, flick: { off: 0, next: 0.25 + this.random() * 0.65 },
    };
    if (lamp.cycle) lamp.timer = this._hold(lamp.on) * this.random(); // independent per-shop phase
    this.lamps.push(lamp);
    this._apply(lamp, lamp.level);
    return lamp;
  }
  /** Remove one lamp: free its point-light slot, detach light/sprites/pools/streaks, dispose their materials. */
  remove(lamp) {
    const i = this.lamps.indexOf(lamp);
    if (i < 0) return false;
    this.lamps.splice(i, 1);
    if (lamp.light) {
      this.points = Math.max(0, this.points - 1);
      lamp.light.parent?.remove(lamp.light);
      lamp.light.dispose?.();
    }
    // Pools own their geometry (lightPool builds a PlaneGeometry per call): dispose it. Streak meshes have no
    // builder in this module yet (only the shared cached streakTexture, which material.dispose() never touches),
    // so their geometry is caller-owned and left alone. Sprite geometry is shared internally by three r128.
    for (const { o } of lamp.pools) { o.parent?.remove(o); o.geometry?.dispose?.(); o.material?.dispose?.(); }
    for (const { o } of [...lamp.sprites, ...lamp.streaks]) { o.parent?.remove(o); o.material?.dispose?.(); }
    return true;
  }
  clear() { for (const l of [...this.lamps]) this.remove(l); this.points = 0; }
  /**
   * Registry-wide daylight factor (0..1]: multiplies every lamp's point intensity and sprite / pool opacity
   * (not glows or emissives), now and for lamps added later. Registered values are the night values. While a
   * lamp is lit the scaled values never drop below Prompt v4 §7's floors (point ≥ 0.5, pool ≥ 0.15) when the
   * registered value was within range. office.js sets it from the weather preset (the look's `daylight`).
   */
  setDaylight(k) {
    this.daylight = clamp(k, 0.05, 1);
    for (const l of this.lamps) this._apply(l, l.type === "fire" || l.type === "flicker" ? 1 : l.level);
    return this.daylight;
  }
  /** Effective (daylight-scaled) base values of a lamp, floored at the §7 minimums. */
  _dl(v, floor) { const s = v * this.daylight; return v >= floor ? Math.max(floor, s) : s; }
  _hold(on) { const [a, b] = on ? SHOP_TIMING.on : SHOP_TIMING.off; return a + this.random() * (b - a); }
  /** Switch a shop/indoor lamp (2.2 s smoothstep). Other types ignore it. */
  setOn(lamp, on) {
    if (lamp.type !== "shop" || lamp.on === on) return;
    lamp.on = on; lamp.from = lamp.level; lamp.t = 0; lamp.fading = true;
  }
  _apply(l, k) {
    // k: overall factor (shop: level 0..1; fire/flicker: multiplier around 1)
    const dl = this.daylight ?? 1;
    if (l.light) l.light.intensity = this._dl(l.baseI, POINT_LIGHT_RULES.intensity[0]) * (l.type === "shop" ? SHOP_TIMING.offPoint + (1 - SHOP_TIMING.offPoint) * k : k);
    for (const s of l.sprites) s.o.material.opacity = dl * s.v * k;
    for (const p of l.pools) p.o.material.opacity = this._dl(p.v, 0.15) * k;
    for (const s of l.streaks) s.o.material.opacity = s.v * k;
    for (const g of l.glows) g.o.color.copy(g.v).multiplyScalar(l.type === "shop" ? 0.18 + 0.82 * k : k);
    const [e0, e1] = SHOP_TIMING.emissive;
    for (const e of l.emissives) e.o.emissiveIntensity = e0 + (e1 - e0) * clamp(k, 0, 1);
  }
  update(dt, t) {
    for (const l of this.lamps) {
      if (l.type === "stall") continue;                       // fixed values, never touched
      if (l.type === "fire") { this._apply(l, fireFactor(t, l.ph)); continue; }
      if (l.type === "flicker") {
        const f = l.flick;
        f.next -= dt;
        if (f.next <= 0) { f.off = f.off > 0 ? 0 : 1; f.next = 0.25 + this.random() * 0.65; }
        this._apply(l, f.off ? 0.15 : 1 + 0.04 * Math.sin(t * 3.1 + l.ph));
        continue;
      }
      // shop
      if (l.cycle && !l.fading) {
        l.timer -= dt;
        if (l.timer <= 0) { this.setOn(l, !l.on); }
      }
      if (l.fading) {
        l.t += dt;
        const e = smoothstep(l.t / SHOP_TIMING.fade);
        l.level = l.from + ((l.on ? 1 : 0) - l.from) * e;
        if (l.t >= SHOP_TIMING.fade) { l.fading = false; l.level = l.on ? 1 : 0; if (l.cycle) l.timer = this._hold(l.on); }
        this._apply(l, l.level);
      }
    }
  }
}
