// Shapes every theme may use: rounded slabs and shapes with their outline, groups, one-sided walls; bake(), which turns a group of still
// parts into one mesh per material (a floor is a few hundred parts, and every draw call counts); free(), which gives a group back.
import { toon, outlineMaterial, bx, isSharedMaterial, isSharedTexture } from "../../scene/style.js";

const PI = Math.PI, R = () => globalThis.THREE;
export const box = bx;
export const group = (p, x = 0, y = 0, z = 0, ry = 0) => { const g = new (R().Group)(); g.position.set(x, y, z); g.rotation.y = ry; p.add(g); return g; };
export function add(p, geo, m, shadow = true) {
  const me = new (R().Mesh)(geo, typeof m === "number" ? toon(m) : m);
  if (shadow && me.material.isMeshToonMaterial) me.castShadow = me.receiveShadow = true;
  p.add(me); return me;
}
/** A rounded rectangle around (x, y), as a Shape or (S = THREE.Path) a hole. */
export function rrect(w, h, r, x = 0, y = 0, S = R().Shape) {
  const s = new S(), a = x - w / 2, b = y - h / 2; r = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3);
  s.moveTo(a + r, b); s.lineTo(a + w - r, b); s.absarc(a + w - r, b + r, r, -PI / 2, 0); s.lineTo(a + w, b + h - r); s.absarc(a + w - r, b + h - r, r, 0, PI / 2);
  s.lineTo(a + r, b + h); s.absarc(a + r, b + h - r, r, PI / 2, PI); s.lineTo(a, b + r); s.absarc(a + r, b + r, r, PI, PI * 1.5); return s;
}
export const extr = (s, depth, seg = 8) => new (R().ExtrudeGeometry)(s, { depth, bevelEnabled: false, curveSegments: seg });
/** A ring sector lying in XY, from angle a to b. */
export function sector(r0, r1, a, b) { const s = new (R().Shape)(); s.absarc(0, 0, r1, a, b); s.absarc(0, 0, r0, b, a, true); s.closePath(); return s; }
/** A shape standing on the floor, h high, y = bottom, with an outline of t. outer(q): the shape grown by q. */
export function upright(p, outer, h, m, x, y, z, t = 0.014, seg = 8) {
  const g = add(p, extr(outer(0), h, seg), m); g.rotation.x = -PI / 2; g.position.set(x, y, z);
  if (t) add(g, extr(outer(t), h + 2 * t, seg), outlineMaterial()).position.z = -t;
  return g;
}
/** A rounded slab, w × d on the floor, r round, y = bottom. */
export const slab = (p, w, h, d, r, m, x, y, z, t = 0.014) => upright(p, (q) => rrect(w + 2 * q, d + 2 * q, r + q), h, m, x, y, z, t, 6);
/** A flat shape on the floor. */
export function flat(p, shape, m, x, y, z) { const f = add(p, new (R().ShapeGeometry)(shape, 10), m); f.rotation.x = -PI / 2; f.position.set(x, y, z); f.castShadow = false; return f; }

/** Only the triangles that look to +z: seen from one side, not there from the other. The old geometry is freed. */
export function inward(geo) {
  const T = R(), g = geo.index ? geo.toNonIndexed() : geo.clone(), { position: P, normal: N, uv: U } = g.attributes, keep = [];
  for (let i = 0; i < P.count; i += 3) if (N.getZ(i) + N.getZ(i + 1) + N.getZ(i + 2) > 1.5) keep.push(i, i + 1, i + 2);
  const out = new T.BufferGeometry(), pick = (a) => { const v = new Float32Array(keep.length * a.itemSize); keep.forEach((k, j) => { for (let c = 0; c < a.itemSize; c++) v[j * a.itemSize + c] = a.array[k * a.itemSize + c]; }); return new T.BufferAttribute(v, a.itemSize); };
  out.setAttribute("position", pick(P)); out.setAttribute("normal", pick(N)); if (U) out.setAttribute("uv", pick(U));
  geo.dispose(); g.dispose(); return out;
}

/**
 * Merge the still meshes under root: one mesh per material, shadow and draw order, named `name`. What has userData.live, and
 * everything below it, stays as it is. Mesh names starting with "wall" and "floor" are kept apart from the rest.
 */
export function bake(root, name = "still") {
  const T = R(), sets = new Map(), old = [];
  root.updateWorldMatrix(true, true);
  const back = new T.Matrix4().copy(root.matrixWorld).invert();
  const walk = (o) => {
    if (o !== root && o.userData.live) return;
    if (o.isMesh && !o.isInstancedMesh && !Array.isArray(o.material)) {
      const kind = /^(wall|floor|space)/.exec(o.name)?.[0] ?? name, key = [kind, o.material.uuid, o.castShadow, o.receiveShadow, o.renderOrder].join();
      if (!sets.has(key)) sets.set(key, { kind, like: o, parts: [] });
      sets.get(key).parts.push(o); old.push(o);
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  for (const { kind, like, parts } of sets.values()) {
    const geos = parts.map((o) => { const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); return g.applyMatrix4(new T.Matrix4().multiplyMatrices(back, o.matrixWorld)); });
    const count = geos.reduce((n, g) => n + g.attributes.position.count, 0), out = new T.BufferGeometry();
    for (const [attr, size] of [["position", 3], ["normal", 3], ["uv", 2]]) {
      const v = new Float32Array(count * size); let at = 0;
      for (const g of geos) { const a = g.attributes[attr]; if (a) v.set(a.array, at); at += g.attributes.position.count * size; }
      out.setAttribute(attr, new T.BufferAttribute(v, size));
    }
    geos.forEach((g) => g.dispose());
    const me = new T.Mesh(out, like.material); me.name = kind; me.castShadow = like.castShadow; me.receiveShadow = like.receiveShadow; me.renderOrder = like.renderOrder;
    if (like.userData.outline) me.userData.outline = true;
    root.add(me);
  }
  // the parts go; whatever live thing hangs below one keeps its place in the tree
  for (const o of old.reverse()) { o.geometry.dispose(); if (o.children.length) { const g = new T.Group(); g.position.copy(o.position); g.quaternion.copy(o.quaternion); g.scale.copy(o.scale); for (const c of [...o.children]) g.add(c); o.parent.add(g); } o.parent.remove(o); }
  const prune = (o) => { for (const c of [...o.children]) if (!c.userData.live) prune(c); if (o !== root && o.type === "Group" && !o.children.length) o.parent.remove(o); };
  prune(root);
  return root;
}
/** Free everything under a group that is not shared, and take the group out of the scene. */
export function free(root) {
  const mats = new Set();
  root.traverse((o) => { if (!o.isSprite) o.geometry?.dispose(); for (const m of [o.material].flat()) if (m && !isSharedMaterial(m)) mats.add(m); });
  for (const m of mats) { const map = m.map ?? m.uniforms?.map?.value; if (map && !isSharedTexture(map)) map.dispose(); m.dispose(); }
  root.parent?.remove(root);
}
