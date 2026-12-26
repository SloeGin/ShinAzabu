// Finds faces that flicker: two materials drawing overlapping faces that look the same way and lie in (almost) the same plane.
// Offset (decal), see-through and hidden materials are left out; so are pairs of one material, which look the same either way.
const EPS = 0.0015, MIN_AREA = 4e-4;

/** Area shared by two triangles given as [[u, v] × 3]. */
function shared(a, b) {
  const turn = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const s = Math.sign(turn(...b)); let poly = a;
  for (let i = 0; i < 3 && poly.length; i++) {
    const p = b[i], q = b[(i + 1) % 3], next = [];
    for (let j = 0; j < poly.length; j++) {
      const c = poly[j], d = poly[(j + 1) % poly.length], tc = turn(p, q, c) * s, td = turn(p, q, d) * s;
      if (tc >= 0) next.push(c);
      if (tc * td < 0) { const t = tc / (tc - td); next.push([c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t]); }
    }
    poly = next;
  }
  let area = 0; for (let i = 1; i + 1 < poly.length; i++) area += turn(poly[0], poly[i], poly[i + 1]) / 2;
  return Math.abs(area);
}

/** → [{ at: [x, y, z], normal, area, materials: [name, name] }], one per pair of materials and plane. */
export function coplanar(T, root) {
  root.updateMatrixWorld(true);
  const planes = new Map(), found = new Map(), A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3(), n = new T.Vector3(), e = new T.Vector3();
  const named = (o) => { for (let x = o; x && x !== root; x = x.parent) if (x.name) return x === o ? x.name : `a part of ${x.name}`; return "mesh"; };
  const label = (o) => o.userData.outline || o.material.side === T.BackSide ? "outline" : `${named(o)} #${o.material.color?.getHexString() ?? o.material.type}`;
  root.traverseVisible((o) => {
    if (!o.isMesh || Array.isArray(o.material) || o.material.transparent || o.material.polygonOffset || !o.material.visible) return;
    const P = o.geometry.attributes.position, I = o.geometry.index, count = I ? I.count : P.count, place = new T.Matrix4();
    const get = (v, i) => v.fromBufferAttribute(P, I ? I.getX(i) : i).applyMatrix4(place);
    for (let k = 0; k < (o.isInstancedMesh ? o.count : 1); k++) { if (o.isInstancedMesh) { o.getMatrixAt(k, place); place.premultiply(o.matrixWorld); } else place.copy(o.matrixWorld); for (let i = 0; i < count; i += 3) {
      get(A, i); get(B, i + 1); get(C, i + 2); n.subVectors(B, A).cross(e.subVectors(C, A)); const len = n.length(); if (len < 1e-7) continue;
      n.divideScalar(len); if (o.material.side === T.BackSide) n.negate();
      if (n.y < -0.99) continue;   // undersides: the camera never gets below the floor
      const d = n.dot(A), ax = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)], drop = ax.indexOf(Math.max(...ax)), flat = (v) => v.toArray().filter((_, k) => k !== drop);
      const pts = [flat(A), flat(B), flat(C)], us = pts.map((p) => p[0]), vs = pts.map((p) => p[1]);
      const tri = { o, d, n: n.clone(), pts, at: A.clone().add(B).add(C).divideScalar(3), u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
      const key = [n.x, n.y, n.z].map((c) => Math.round(c * 200)).join();
      if (!planes.has(key)) planes.set(key, []); planes.get(key).push(tri);
    } }
  });
  for (const [key, tris] of planes) {
    tris.sort((a, b) => a.d - b.d);
    for (let i = 0; i < tris.length; i++) for (let j = i + 1; j < tris.length && tris[j].d - tris[i].d < EPS; j++) {
      const a = tris[i], b = tris[j];
      if (a.o.material === b.o.material || a.u1 <= b.u0 || b.u1 <= a.u0 || a.v1 <= b.v0 || b.v1 <= a.v0) continue;
      const area = shared(a.pts, b.pts); if (area < 1e-6) continue;
      const names = [label(a.o), label(b.o)].sort(), id = `${key}|${a.d.toFixed(2)}|${names}`, f = found.get(id) ?? { at: a.at.toArray().map((v) => +v.toFixed(2)), normal: a.n.toArray().map((v) => +v.toFixed(2)), area: 0, materials: names };
      f.area += area; found.set(id, f);
    }
  }
  return [...found.values()].filter((f) => f.area > MIN_AREA).sort((a, b) => b.area - a.area);
}
