// Mod area models: check a glTF against the mod box and budgets, restyle it in the office look
// (cel-shaded toon + outline shell), and drive its animation clips from mod-reported states and events.
//
// THREE (r128 global) is read lazily, like style.js, so this module imports under node --test.
import { MOD_BOX } from "./modbox.js";
import { toon, outlineMaterial, isSharedMaterial, OUTLINE_T, PALETTE } from "./style.js";

const R = () => globalThis.THREE;
export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_TRIS = 20000;
export const MAX_MESHES = 500;
export const MAX_NODES = 2000;
export const MAX_DECODED = 16 * 1024 * 1024;   // bytes all accessors may decode to (the file is 5 MB at most)
export const MAX_VERTICES = 60000;             // positions in all meshes, indexed or not
export const MAX_KEYS = 20000;                 // keyframe times in all clips
const SAMPLES = 9;
const EPS = 1e-3;

// ---------------------------------------------------------------- check
const GLB_MAGIC = 0x46546c67, CHUNK_JSON = 0x4e4f534a;
const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const COMPONENT_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

/**
 * What a GLB may decode to, read from its JSON chunk before the loader sees it (the 5 MB cap bounds the file, not
 * this): binary glTF only; everything embedded (a buffer or image with a `uri` would be fetched, against the page's
 * origin); no required extensions; no sparse accessors; all accessors together decode to at most MAX_DECODED bytes
 * (an accessor without a buffer view is still allocated count x size).
 */
export function checkGlb(buf) {
  const no = (reason) => ({ ok: false, reason });
  const dv = buf instanceof ArrayBuffer && buf.byteLength >= 20 ? new DataView(buf) : null;
  if (!dv || dv.getUint32(0, true) !== GLB_MAGIC || dv.getUint32(4, true) !== 2) return no("model is not a binary glTF 2 (.glb)");
  const len = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== CHUNK_JSON || 20 + len > buf.byteLength) return no("model has no JSON chunk");
  let json;
  try { json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, len))); } catch { return no("model JSON does not parse"); }
  if (!json || typeof json !== "object") return no("model JSON does not parse");
  const list = (k) => (Array.isArray(json[k]) ? json[k] : []);
  if (list("buffers").some((b) => b?.uri !== undefined) || list("images").some((i) => i?.uri !== undefined))
    return no("model refers to an external file (a buffer or image uri): embed everything in the .glb");
  if (list("extensionsRequired").length) return no(`model requires extensions (${list("extensionsRequired").join(", ")})`);
  let total = 0;
  for (const a of list("accessors")) {
    if (a?.sparse !== undefined) return no("model has a sparse accessor");
    const n = COMPONENTS[a?.type], b = COMPONENT_BYTES[a?.componentType];
    if (!Number.isSafeInteger(a?.count) || a.count < 0 || !n || !b) return no("model has a bad accessor");
    total += a.count * n * b;
    if (total > MAX_DECODED) return no(`model data decodes to more than ${MAX_DECODED / 1024 / 1024} MB`);
  }
  return { ok: true };
}

function triCount(mesh) {
  const g = mesh.geometry;
  if (!g) return 0;
  const n = g.index ? g.index.count : g.attributes?.position?.count ?? 0;
  return Math.floor(n / 3);
}

/** Refuse or accept a model. The box is centred on the origin (half-extents from MOD_BOX), front +z. */
export function checkArea(root, area, clips, bytes) {
  const T = R();
  const no = (reason) => ({ ok: false, reason });
  if (bytes > MAX_BYTES) return no("model is larger than 5 MB");
  let tris = 0, bad = null, nodes = 0, meshes = 0, verts = 0;
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (bad) return;
    if (++nodes > MAX_NODES) bad = `model has more than ${MAX_NODES} nodes`;
    else if (o.isLight) bad = "model contains a light";
    else if (o.isCamera) bad = "model contains a camera";
    else if (o.isSkinnedMesh) bad = "model contains a skinned mesh";
    else if (o.isInstancedMesh) bad = "model contains an instanced mesh";
    else if (o.isPoints || o.isLine || o.isSprite) bad = "model contains points, lines or sprites";
    else if (o.isMesh) {
      const g = o.geometry;
      if (o.morphTargetInfluences?.length || Object.keys(g?.morphAttributes ?? {}).length) bad = "model contains morph targets";
      else if (++meshes > MAX_MESHES) bad = `model has more than ${MAX_MESHES} meshes`;
      else if ((verts += g?.attributes?.position?.count ?? 0) > MAX_VERTICES) bad = `model has more than ${MAX_VERTICES} vertices`;
      else tris += triCount(o);
    }
  });
  if (bad) return no(bad);
  if (tris > MAX_TRIS) return no(`model has ${tris} triangles (max ${MAX_TRIS})`);
  let keys = 0;
  for (const c of clips ?? []) for (const tr of c.tracks ?? []) keys += tr.times?.length ?? 0;
  if (keys > MAX_KEYS) return no(`model animations have ${keys} keyframes (max ${MAX_KEYS})`);
  const have = new Set((clips ?? []).map((c) => c.name));
  const named = [];
  for (const s of Object.values(area.states ?? {})) named.push(s.clip, s.enter, s.then);
  const countN = countMax(area);
  for (const e of Object.values(area.events ?? {})) {
    named.push(e.then);
    if (e.play?.includes("{count}")) for (let i = 1; i <= countN; i++) named.push(e.play.replace("{count}", i));
    else named.push(e.play);
  }
  for (const n of named) if (n && !have.has(n)) return no(`animation clip "${n}" not found in the model`);
  if (area.entry && !root.getObjectByName(area.entry)) return no(`entry node "${area.entry}" not found in the model`);
  const hx = MOD_BOX.w / 2, hz = MOD_BOX.d / 2;
  const measure = () => {
    root.updateMatrixWorld(true);
    const box = new T.Box3().setFromObject(root);
    if (box.isEmpty()) return { err: "model is empty" };
    if (box.min.y < -EPS) return { err: "model goes below the floor (y < 0)" };
    if (box.min.x < -hx - EPS || box.max.x > hx + EPS || box.min.z < -hz - EPS || box.max.z > hz + EPS)
      return { err: `model is outside the ${+(hx * 2).toFixed(2)} x ${+(hz * 2).toFixed(2)} m box` };
    if (box.max.y > MOD_BOX.h + EPS) return { err: `model is taller than ${MOD_BOX.h} m` };
    return { box };
  };
  const rest = measure();
  if (rest.err) return no(rest.err);
  // Clips may move, rotate and scale nodes: the model must stay in the box at every sampled time.
  const err = sampleClips(root, clips ?? [], measure);
  if (err) return no(err);
  const box = rest.box;
  const fits = box.max.y <= MOD_BOX.hNear + EPS ? ["near", "meeting"] : ["meeting"];
  return { ok: true, fits, tris };
}

/** Apply each clip at SAMPLES evenly spaced times (0..duration) and measure; restores the rest pose. */
function sampleClips(root, clips, measure) {
  const T = R();
  const saved = [];
  root.traverse((o) => saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone(), o.visible]));
  const mixer = new T.AnimationMixer(root);
  let err = null;
  try {
    for (const clip of clips) {
      const action = mixer.clipAction(clip);
      for (let i = 0; i < SAMPLES && !err; i++) {
        action.reset(); action.play();
        action.time = (clip.duration * i) / (SAMPLES - 1);
        action.paused = true;
        mixer.update(0);
        const m = measure();
        if (m.err) err = `animation clip "${clip.name}": ${m.err}`;
      }
      action.stop();
      if (err) break;
    }
  } finally {
    mixer.stopAllAction(); mixer.uncacheRoot(root);
    for (const [o, p, q, s, v] of saved) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); o.visible = v; }
    root.updateMatrixWorld(true);
  }
  return err;
}

// ---------------------------------------------------------------- restyle
const hex = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
/**
 * The colours a mod model is made in, by `pal:` name: the Azabu office furniture's (its props.js COLORS), then the accents and the candy pastels by index (accent0..2, candy0..7). A material that names none of these
 * is snapped to the nearest of them. A theme draws each key in its own colour (Look.modPalette). docs/mods.md lists the keys (a test keeps it in step).
 */
export const MOD_PALETTE = Object.freeze({
  wood: 0xa07850, woodDark: 0x6a5444, woodLight: 0xc4a27c, white: 0xe6e1d7, offWhite: 0xd8d2c6, wall: 0xcfc7b8,
  metal: 0x9aa0ad, dark: 0x3a4053, charcoal: 0x2e3242, chair: 0x3b3f52,
  teal: 0x2f7a78, mustard: 0xd29a3a, terracotta: 0xc4673e, sage: 0x8aa37a, navy: 0x3a4f7a, rose: 0xc98a8a,
  ...Object.fromEntries(PALETTE.accents.map((c, i) => [`accent${i}`, c])),
  ...Object.fromEntries(PALETTE.candy.map((c, i) => [`candy${i}`, parseInt(c.slice(1), 16)])),
});
const PAL = Object.entries(MOD_PALETTE);
/** The key whose colour is nearest to c. */
export function nearestKey(c) {
  const [r, g, b] = hex(c);
  let best = PAL[0][0], bd = Infinity;
  for (const [key, p] of PAL) {
    const [pr, pg, pb] = hex(p);
    const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (d < bd) { bd = d; best = key; }
  }
  return best;
}
function styled(m, palette) {
  const T = R();
  const name = m?.name ?? "";
  if (name.startsWith("screen:")) return new T.MeshBasicMaterial({ name, map: m.map ?? null });
  const key = name.startsWith("pal:") ? name.slice(4) : null;
  return toon(palette[key && Object.hasOwn(MOD_PALETTE, key) ? key : nearestKey(m?.color ? m.color.getHex() : 0xffffff)]);
}
/** Outline thickness from the §7 rule: big objects 0.026, small ones thinner. */
function outlineT(size) {
  if (size >= 1) return OUTLINE_T.big;
  if (size <= OUTLINE_T.smallLimit) return OUTLINE_T.midMin;
  return OUTLINE_T.midMin + (OUTLINE_T.midMax - OUTLINE_T.midMin) * ((size - OUTLINE_T.smallLimit) / (1 - OUTLINE_T.smallLimit));
}
/** Inverted-hull geometry: a copy pushed out along smoothed (position-averaged) normals. */
function hullGeometry(geo, t) {
  const g = geo.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  const pos = g.attributes.position, nor = g.attributes.normal;
  const sum = new Map(), key = (i) => `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = key(i), s = sum.get(k) ?? [0, 0, 0];
    s[0] += nor.getX(i); s[1] += nor.getY(i); s[2] += nor.getZ(i); sum.set(k, s);
  }
  for (let i = 0; i < pos.count; i++) {
    const s = sum.get(key(i)), l = Math.hypot(s[0], s[1], s[2]) || 1;
    pos.setXYZ(i, pos.getX(i) + (s[0] / l) * t, pos.getY(i) + (s[1] / l) * t, pos.getZ(i) + (s[2] / l) * t);
  }
  pos.needsUpdate = true;
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

/** Every mesh material → toon(the theme's colour for its palette key) + one outline shell; textures dropped except `screen:*`. */
export function restyle(root, palette = MOD_PALETTE) {
  const T = R();
  const meshes = [];
  root.traverse((o) => { if (o.isMesh && !o.userData.outline) meshes.push(o); });
  for (const mesh of meshes) {
    const old = mesh.material;
    const first = Array.isArray(old) ? old[0] : old;
    mesh.material = styled(first, palette);
    for (const m of Array.isArray(old) ? old : [old]) {
      if (!m) continue;
      for (const k of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "aoMap", "alphaMap"]) if (m[k] && m[k] !== mesh.material.map) m[k].dispose?.();
      m.dispose?.();
    }
    mesh.castShadow = true; mesh.receiveShadow = true;
    for (const c of mesh.children.filter((x) => x.userData.outline)) { mesh.remove(c); c.geometry.dispose(); }
    mesh.geometry.computeBoundingBox();
    const sz = mesh.geometry.boundingBox.getSize(new T.Vector3());
    // a flat mesh (a leaf, a sheet, a sticky note) has no inside: draw both faces, and no shell (it would outline
    // nothing but its own edge, as the office's leaves have none)
    if (Math.min(sz.x, sz.y, sz.z) < 1e-4) {
      if (!mesh.material.isMeshBasicMaterial) { mesh.material = mesh.material.clone(); mesh.material.side = T.DoubleSide; }
      continue;
    }
    const shell = new T.Mesh(hullGeometry(mesh.geometry, outlineT(Math.max(sz.x, sz.y, sz.z))), outlineMaterial());
    shell.castShadow = false; shell.receiveShadow = false;
    shell.userData.outline = true;
    mesh.add(shell);
  }
}

/** Free a model's GPU resources: geometries (and outline shells), uncached materials and their maps. */
export function disposeArea(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry?.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || isSharedMaterial(m)) continue;
      m.map?.dispose?.();
      m.dispose();
    }
  });
}

// "arrive{count}" names arrive1..N: N is the longest unread binding (its items are what the clips hand over to), 1 with none
const countMax = (area) => Math.max(1, ...(area.bindings ?? []).map((b) => b.show?.length ?? 0));

// ---------------------------------------------------------------- animate
export class AreaAnimator {
  constructor(root, clips, area) {
    const T = R();
    this.root = root; this.clips = clips ?? []; this.area = area;
    this.mixer = new T.AnimationMixer(root);
    this.state = "idle";
    this.loopClip = null;     // the clip to return to after a one-shot
    this.current = null;
    this.mixer.addEventListener("finished", (e) => {
      if (e.action !== this.current || !this.afterOnce) return;
      const next = this.afterOnce; this.afterOnce = null;
      this._play(next, true);
    });
    this.afterOnce = null;
    this.setState("idle");
  }
  _action(name) {
    const c = this.clips.find((x) => x.name === name);
    return c ? this.mixer.clipAction(c) : null;
  }
  _play(name, loop) {
    const T = R();
    const a = name ? this._action(name) : null;
    if (this.current && this.current !== a) this.current.stop();
    this.current = a;
    if (!a) return;
    a.reset();
    a.setLoop(loop ? T.LoopRepeat : T.LoopOnce, loop ? Infinity : 1);
    a.clampWhenFinished = !loop;
    a.play();
  }
  /** Play `once` one time, then loop `then` (or just loop `then` when there is no `once`). */
  _sequence(once, then) {
    this.afterOnce = null;
    if (once && this._action(once)) { this.afterOnce = then ?? null; this._play(once, false); }
    else this._play(then, true);
  }
  setState(name) {
    const s = this.area.states?.[name];
    if (!s) return;
    this.state = name;
    this.loopClip = s.then ?? s.clip ?? null;
    this._sequence(s.enter, s.then ?? s.clip);
  }
  /** `count`: the unread count when the mod triggered, for a play named "…{count}" (held to 1..N). */
  trigger(event, count) {
    const e = this.area.events?.[event];
    if (!e) return;
    const s = this.area.states?.[this.state];
    const n = Math.min(Math.max(1, Math.floor(Number(count)) || 1), countMax(this.area));
    this._sequence(e.play?.replace("{count}", n), e.then ?? s?.then ?? s?.clip);
  }
  setCount(key, n) {
    for (const b of this.area.bindings ?? []) {
      if (b.count !== key) continue;
      const k = Math.min(Math.max(0, n | 0), b.show.length);
      b.show.forEach((nm, i) => { const o = this.root.getObjectByName(nm); if (o) o.visible = i < k; });
    }
  }
  update(dt) { this.mixer.update(dt); }
  dispose() { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.root); }
}

// ---------------------------------------------------------------- load
/** Fetch, size-check (before parsing), parse, check and restyle. Resolves `{ root, animator, fits }` or `{ error }`. */
export async function loadArea(url, area, { modPalette = MOD_PALETTE } = {}) {
  try {
    const res = await fetch(url);
    if (!res.ok) return { error: `model request failed (${res.status})` };
    const len = Number(res.headers?.get?.("content-length"));
    if (len > MAX_BYTES) return { error: "model is larger than 5 MB" };
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return { error: "model is larger than 5 MB" };
    const pre = checkGlb(buf);
    if (!pre.ok) return { error: pre.reason };
    const T = R();
    if (!T.GLTFLoader) return { error: "GLTFLoader is not loaded" };
    const gltf = await new Promise((ok, err) => new T.GLTFLoader().parse(buf, "", ok, err));
    const root = gltf.scene;
    const clips = gltf.animations ?? [];
    const r = checkArea(root, area, clips, buf.byteLength);
    if (!r.ok) return { error: r.reason };
    restyle(root, modPalette);
    return { root, animator: new AreaAnimator(root, clips, area), fits: r.fits };
  } catch (e) {
    return { error: String(e?.message ?? e) };
  }
}
