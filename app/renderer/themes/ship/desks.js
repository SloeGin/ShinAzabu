// The spaceship's workstations (contracts/theme.d.ts Desks). A space's floor plate, console, tablets' bodies and sign are one baked
// group, rebuilt only when that space changes. Chairs and lit tablet faces are instanced over the whole ship, crates stand singly.
import { toonMat, basic, ctex, decal, vplane, FONT_SANS } from "../../scene/style.js";
import { standFor, standMesh } from "../../scene/stands.js";
import { C, add, box, group, rrect, slab, flat, chair, bake, free } from "./kit.js";
import { PITCH } from "./places.js";
import { signWidth, CHAIR_Y } from "./arrange.js";
import { createTables } from "./tables.js";
import { createScreens, STATES } from "./screens.js";

const PI = Math.PI, R = () => globalThis.THREE;
export const TILT = 25 * PI / 180;
const TABLET = Object.freeze({ w: PITCH - 0.1, d: 0.96, y: 0.82, face: [PITCH - 0.22, 0.82] });
export const SIGN = Object.freeze({ h: 0.62, lean: 0.48, y: 0.05, past: 0.25 });
const DIM = 0.5;

const mix = (a, b, k) => { const T = R(); return new T.Color(a).lerp(new T.Color(b), k).getHex(); };
export const darker = (c, k) => "#" + [16, 8, 0].map((b) => Math.round(((c >> b) & 255) * k).toString(16).padStart(2, "0")).join("");
/** A space's colours; offline ones are darker. */
export function colours(z) {
  const on = (c) => (z.online ? c : mix(c, 0x1a2030, DIM)), c = z.online ? z.color : 0x8a8e99;
  return { plate: on(mix(c, C.shell, 0.62)), deep: on(mix(c, 0x000000, 0.14)), white: on(C.white), grey: on(C.grey) };
}
function signTexture(z, n, w) {
  return ctex(Math.round(280 * (w / SIGN.h)), 280, (g, W, H) => {
    const c = z.online ? z.color : 0x8a8e99, a = Math.min(150, W * 0.3); g.fillStyle = darker(c, 0.34); g.fillRect(0, 0, W, H); g.fillStyle = darker(c, 0.95); g.fillRect(0, 0, a, H); g.fillRect(0, H - 14, W, 14);
    g.textBaseline = "middle"; g.textAlign = "center"; g.fillStyle = "#141a2a"; g.font = `800 124px ${FONT_SANS}`; g.fillText(String(n), a / 2, H / 2);
    g.textAlign = "left"; g.fillStyle = z.online ? "#ffffff" : "#c3c7d2"; const room = W - a - 48; let q = 138; do { g.font = `800 ${q}px ${FONT_SANS}`; q -= 4; } while (q > 46 && g.measureText(z.name).width > room); g.fillText(z.name, a + 24, H / 2, room);
  });
}
/** What a space's group is built from; anything else is state. */
const keyOf = (z) => JSON.stringify([z.rect, z.desks, z.color, z.online, z.sign]);

/** One space, still parts baked. → { group, key, sign, label(name + count), dispose } */
function buildSpace(parent, z, pick) {
  const T = R(), g = group(parent), { x0, x1, z0, z1 } = z.rect, w = x1 - x0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, k = colours(z);
  g.name = `space ${z.id}`;
  flat(g, rrect(w, 3.6, 0.7), decal(toonMat({ color: k.plate })), cx, 0.01, cz).name = "floor";
  const ring = rrect(w, 3.6, 0.7); ring.holes.push(rrect(w - 0.16, 3.44, 0.62, 0, 0, T.Path)); flat(g, ring, basic(k.deep), cx, 0.016, cz).name = "floor";
  slab(g, w - 1.1, 0.52, 0.5, 0.2, k.white, cx, 0, cz); slab(g, w - 1.06, 0.1, 0.54, 0.22, k.deep, cx, 0.2, cz, 0); slab(g, w - 0.6, 0.05, 0.1, 0.04, k.deep, cx, 1.03, cz, 0.01);
  for (const d of z.deskList) { const t = tablet(g, d); slab(t, TABLET.w, 0.08, TABLET.d, 0.13, k.white, 0, -0.04, 0); }
  const sw = signWidth(z.rect), s = group(g, z.sign.pos[0], SIGN.y, z.sign.pos[1]); s.rotation.x = -SIGN.lean;
  box(s, sw, SIGN.h, 0.07, k.white, 0, 0, 0, 0.012); slab(g, sw - 0.3, 0.07, 0.24, 0.1, k.deep, z.sign.pos[0], 0, z.sign.pos[1] - 0.1, 0.01);
  const face = vplane(s, sw - 0.06, SIGN.h - 0.05, new T.MeshBasicMaterial({ color: 0xe6e6e6 }), 0, SIGN.h / 2, 0.037); face.userData.live = true;
  const hit = new T.Mesh(new T.BoxGeometry(sw + 2 * SIGN.past, SIGN.h + 2 * SIGN.past, 0.5), pick); hit.position.y = SIGN.h / 2; hit.userData = { live: true, room: z.id }; s.add(hit);
  bake(g, "desk");
  let shown = null;
  return {
    group: g, key: keyOf(z), hit, size: sw,
    label(zone, n) { const key = `${n} ${zone.name}`; if (key === shown) return; shown = key; face.material.map?.dispose(); face.material.map = signTexture(zone, n, sw); face.material.needsUpdate = true; },
    corners() { face.updateWorldMatrix(true, false); const out = []; for (const x of [-sw / 2, sw / 2]) for (const y of [-SIGN.h / 2, SIGN.h / 2]) for (const q of [-0.07, 0]) out.push(new T.Vector3(x, y, q).applyMatrix4(face.matrixWorld)); return out; },
    dispose() { hit.geometry.dispose(); s.remove(hit); free(g); },
  };
}
/** The frame of a desk's tablet: +z is its low edge, toward the person. */
function tablet(p, d) { const t = group(p, d.pos[0], TABLET.y, d.pos[1], d.facing + PI), q = group(t); q.rotation.x = TILT; return q; }

/** @type {import("../../contracts/theme.d.ts").Theme["buildDesks"]} */
export function buildDesks(ctx, first, { detail = 3 } = {}) {
  const T = R(), root = group(ctx.scene), screens = createScreens(), tables = createTables(root), pick = new T.MeshBasicMaterial({ visible: false });
  root.name = "workstations";
  // one chair, baked, is the pattern of all; its seat takes the space's colour
  const model = group(root), seatTint = toonMat({ color: 0xffffff }); chair(model, 0, 0, 0, seatTint); bake(model, "chair"); root.remove(model);
  const parts = model.children.map((m) => ({ geo: m.geometry, mat: m.material, shadow: m.castShadow, name: m.material === seatTint ? "chair seat" : "chair" }));
  const plane = new T.PlaneGeometry(...TABLET.face).rotateX(-PI / 2), half = new T.PlaneGeometry(0.72, 0.6).rotateX(-PI / 2), hitGeo = new T.BoxGeometry(TABLET.w, 0.2, TABLET.d);
  /** Instanced layers over all desks; grown when a page has more. */
  let layers = null, room = 0;
  const spaces = new Map(), crates = [], hits = new Map();
  let plan = first, snap = "", disposed = false;

  function grow(n) {
    if (layers && n <= room) return;
    for (const l of layers?.all ?? []) { root.remove(l); l.dispose(); }
    room = Math.max(16, Math.ceil(n / 16) * 16);
    const make = (geo, mat, name, shadow = false) => { const m = new T.InstancedMesh(geo, mat, room); m.count = 0; m.name = name; m.castShadow = m.receiveShadow = shadow; m.frustumCulled = false; if (name === "chair seat") m.instanceColor = new T.InstancedBufferAttribute(new Float32Array(room * 3), 3); root.add(m); return m; };
    const chairs = parts.map((p) => make(p.geo, p.mat, p.name, p.shadow)), faces = Object.fromEntries(STATES.map((k) => [k, make(plane, screens.faces[k], `tablet ${k}`)])), lines = make(half, screens.lines, "tablet lines");
    layers = { chairs, faces, lines, all: [...chairs, ...Object.values(faces), lines] };
  }
  /** Fill the instanced layers, the crates and the click boxes from the plan and the people. */
  function furnish(people) {
    const zones = Object.values(plan.zones), known = new Map(people.map((x) => [String(x.address), x])), up = new T.Vector3(0, 1, 0), q = new T.Quaternion(), one = new T.Vector3(1, 1, 1), m = new T.Matrix4(), f = new T.Object3D(), inner = new T.Object3D(), tint = new T.Color(); f.add(inner); inner.rotation.x = TILT;
    const who = new Map(Object.entries(plan.seats).map(([a, s]) => [`${s.zone} ${s.slot}`, a]));
    grow(zones.reduce((n, z) => n + z.desks, 0)); for (const l of layers.all) l.count = 0;
    for (const c of crates.splice(0)) root.remove(c);
    for (const h of hits.values()) root.remove(h); hits.clear();
    const put = (layer, matrix) => layer.setMatrixAt(layer.count++, matrix);
    for (const z of zones) for (const d of z.deskList) {
      const a = who.get(`${z.id} ${d.slot}`), x = a == null ? null : known.get(String(a)), here = !!x && z.online;
      const state = !here ? "off" : STATES.includes(x.state) ? x.state : "idle";
      f.position.set(d.pos[0], TABLET.y, d.pos[1]); f.rotation.y = d.facing + PI; f.updateMatrixWorld(true);
      put(layers.faces[state], m.copy(inner.matrixWorld).multiply(new T.Matrix4().makeTranslation(0, 0.058, 0)));
      if (state === "working") put(layers.lines, m.copy(inner.matrixWorld).multiply(new T.Matrix4().makeTranslation(0.36, 0.062, 0)));
      if (x) { const h = new T.Mesh(hitGeo, pick); h.applyMatrix4(inner.matrixWorld); h.userData.address = a; h.updateMatrixWorld(true); root.add(h); hits.set(a, h); }
      if (x?.kind === "terminal") { const s = standMesh(standFor(a)); s.name = "stand"; s.position.set(d.chair[0], 0.012, d.chair[1]); s.rotation.y = d.facing + PI; root.add(s); crates.push(s); continue; }
      m.compose(new T.Vector3(d.chair[0], 0, d.chair[1]), q.setFromAxisAngle(up, d.facing), one);
      for (const l of layers.chairs) { if (l.name === "chair seat") l.setColorAt(l.count, tint.setHex(colours(z).deep)); put(l, m); }
    }
    for (const l of layers.all) { l.instanceMatrix.needsUpdate = true; if (l.instanceColor) l.instanceColor.needsUpdate = true; }
  }
  const anchor = (s, out) => ({ position: (out ?? new T.Vector3()).set(s.chair[0], CHAIR_Y, s.chair[1]), facing: s.facing });
  const nearest = (ray, list) => (disposed || !list.length ? null : ray.intersectObjects(list, false)[0] ?? null);

  return {
    detail, get desks() { return disposed ? 0 : Object.values(plan.zones).reduce((n, z) => n + (spaces.has(z.id) ? z.desks : 0), 0); },
    setState(p, people, { force = false } = {}) {
      if (disposed) return { built: [], removed: [] };
      plan = p ?? plan;
      const list = people ?? [], built = [], removed = [];
      for (const [id, s] of spaces) if (force || !plan.zones[id] || keyOf(plan.zones[id]) !== s.key) { s.dispose(); spaces.delete(id); removed.push(id); }
      for (const z of Object.values(plan.zones)) if (!spaces.has(z.id)) { spaces.set(z.id, buildSpace(root, z, pick)); built.push(z.id); }
      const known = new Map(list.map((x) => [String(x.address), x])), count = {};
      for (const [a, s] of Object.entries(plan.seats)) if (known.has(a) && known.get(a).kind !== "terminal") count[s.zone] = (count[s.zone] ?? 0) + 1;   // agents, not terminals
      for (const [id, s] of spaces) s.label(plan.zones[id], count[id] ?? 0);
      const now = JSON.stringify(Object.entries(plan.seats).map(([a, s]) => [a, s.zone, s.slot, known.get(a)?.state, known.get(a)?.kind]));
      if (built.length || removed.length || now !== snap) { snap = now; furnish(list); root.updateMatrixWorld(true); }
      tables.setState(plan);
      return { built, removed };
    },
    pickGroup: (ray) => (disposed ? null : tables.pick(ray)),
    seatAnchor(address, out) { const s = plan.seats[address]; return s ? { ...anchor(s, out), zone: s.zone, slot: s.slot, chair: s.chair, desk: s.desk, approach: s.approach } : null; },
    deskAnchor(zone, slot) { const d = plan.zones[zone]?.deskList[slot]; return d ? { ...anchor(d), desk: d.pos } : null; },
    pickScreen(ray) { const h = nearest(ray, [...hits.values()]); return h ? { address: h.object.userData.address, distance: h.distance } : null; },
    pickSign(ray) { const h = nearest(ray, [...spaces.values()].map((s) => s.hit)); return h ? { room: h.object.userData.room, distance: h.distance } : null; },
    outline(target) {
      const plain = (l) => l.map(({ x, y, z }) => ({ x, y, z }));
      if (target?.group != null) { const c = tables.corners(target.group); return c ? plain(c) : null; }
      if (target?.sign != null) { const s = spaces.get(target.sign); return s ? plain(s.corners()) : null; }
      const h = target?.computer != null ? hits.get(target.computer) : null; if (!h) return null;
      const out = []; for (const x of [-0.5, 0.5]) for (const y of [-0.05, 0.06]) for (const z of [-0.5, 0.5]) out.push(new T.Vector3(x * TABLET.w, y, z * TABLET.d).applyMatrix4(h.matrixWorld));
      return plain(out);
    },
    update(dt) { if (!disposed && layers?.lines.count) screens.update(dt); },
    dispose() {
      if (disposed) return; disposed = true;
      for (const s of spaces.values()) s.dispose(); spaces.clear(); tables.dispose();
      for (const l of layers?.all ?? []) l.dispose();
      for (const p of parts) p.geo.dispose(); for (const x of [plane, half, hitGeo]) x.dispose(); seatTint.dispose(); pick.dispose(); screens.dispose(); ctx.scene.remove(root);
    },
  };
}
