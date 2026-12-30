// Small things that belong to people at their desks (balloons, drones): each comes, follows its place and leaves. One instanced mesh per
// part, so the number of draw calls does not grow with the number of people.
import { drawnBuddies } from "../../buddies.js";
import { numberSprite, freeNumber, nearestBall } from "../../scene/buddies.js";
import { smoothstep } from "../../scene/style.js";

/** Several geometries as one, without textures. */
export function joined(list) {
  const T = globalThis.THREE, out = new T.BufferGeometry(), flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const k of ["position", "normal"]) out.setAttribute(k, new T.BufferAttribute(Float32Array.from(flat.flatMap((g) => [...g.attributes[k].array])), 3));
  for (const g of new Set([...list, ...flat])) g.dispose();
  return out;
}

/**
 * most: how many of one person's are drawn. parts: [{ geometry, material, color?(item), failed?: only on failed ones, move?(item, t) → { x?, y, z?, turn?, wide, tall?, color }:
 * moves by itself within the item: by x, y and z, turned, `wide` times as wide and `tall` times as high, with this colour (an array of three), name?, shadow? }], all in
 * the space of one item. place(item, host, t, out): out seconds after it left (null while it is there) → { x, y, z, yaw, tilt, size, gone?, drop? }; gone: only
 * the parts that move by themselves are still seen; drop: how far its string has fallen since.
 * leave: seconds until it is gone. string?: { material, r, tie(host) → [x, y, z] | null (none), end: how far below
 * the item, held?: none to one that failed or leaves, else it hangs from one that leaves }. host.head: the top of the head, or null. number: how the number looks,
 * number.up: how far above the item, number.pull: towards the camera (out of a round thing).
 * hit: the radius of one to a click.
 * host: the person as set() got it, with many: 0 … 1, how much there is a number.
 * item: { i: its place, 0 = the one with the number, failed, big: 0 … 1, how much it is the one with the number, seed }.
 */
export function flock(ctx, { most, parts, place, leave, string = null, number, hit = 0.2 }) {
  const T = globalThis.THREE, root = new T.Group(), hosts = new Map(); root.name = "buddies"; ctx.scene.add(root);
  let items = [], cap = 0, meshes = [], thread = null, matrix = null, dirty = false, seed = 0, clock = 0;
  const M = new T.Matrix4(), P = new T.Vector3(), Q = new T.Quaternion(), S = new T.Vector3(), E = new T.Euler(0, 0, 0, "YXZ"), A = new T.Vector3(), D = new T.Vector3(), UP = new T.Vector3(0, 1, 0), IN = new T.Matrix4(), NONE = new T.Matrix4().makeScale(0, 0, 0), C = new T.Color();
  const rope = string && new T.CylinderGeometry(string.r, string.r, 1, 5, 1, true);
  const clear = () => { for (const m of [...meshes, thread]) if (m) { root.remove(m); m.dispose(); } meshes = []; thread = null; };
  function room(n) {
    if (n <= cap) return;
    clear(); cap = Math.max(16, 2 ** Math.ceil(Math.log2(n))); dirty = true;
    const mesh = (geometry, material) => { const m = new T.InstancedMesh(geometry, material, cap); m.frustumCulled = false; m.raycast = () => {}; m.count = 0; root.add(m); return m; };
    matrix = null;
    meshes = parts.map((p) => { const m = mesh(p.geometry, p.material); m.name = p.name ?? ""; m.castShadow = !!p.shadow; if (!p.failed && !p.move) { if (matrix) m.instanceMatrix = matrix; else matrix = m.instanceMatrix; }
      if (p.color || p.move) m.instanceColor = new T.InstancedBufferAttribute(new Float32Array(cap * 3), 3);   // setColorAt makes room for `count` only, 0 now
      return m; });
    if (rope) { thread = mesh(rope, string.material); thread.name = "string"; }
  }
  /** Bring one person's items to what is to be drawn: one that fails stays where it is and changes. */
  function follow(host, want, all) {
    const live = items.filter((o) => o.host === host && o.out === null), ok = live.filter((o) => !o.failed).sort((a, b) => a.i - b.i), bad = live.filter((o) => o.failed);
    while (bad.length < want.failed && ok.length > want.working) { const o = ok.pop(); o.failed = true; bad.push(o); }
    const go = [...ok.splice(want.working), ...bad.splice(want.failed)];
    // not each one is drawn: some leave all the same when some are done, and others take their places
    if (want.number) for (let n = Math.min(2, (host.all ?? 0) - all) - go.length; n > 0 && ok.length > 1; n--) go.push(ok.pop());
    host.all = all; for (const o of go) o.out = 0;
    const add = (failed, l) => { const used = new Set([...ok, ...bad].map((o) => o.i)); let i = 0; while (used.has(i)) i++; const o = { host, i, failed, k: 0, out: null, big: 0, seed: (seed += 1.7) }; l.push(o); items.push(o); };
    while (ok.length < want.working) add(false, ok);
    while (bad.length < want.failed) add(true, bad);
    // the first place is that of the one with the number
    const there = [...ok, ...bad], first = ok[0] ?? bad[0];
    if (first && first.i !== 0) { const o = there.find((x) => x.i === 0); if (o) o.i = first.i; first.i = 0; }
    host.first = first ?? null;
    if (host.number !== want.number) { if (host.sprite) freeNumber(host.sprite); host.sprite = null; host.number = want.number; }
    if (want.number && !host.sprite) {
      const s = host.sprite = numberSprite(want.number, number); s.visible = false; root.add(s);
      if (number.pull) s.onBeforeRender = (r, sc, camera) => { const e = s.matrixWorld.elements; s.parent?.localToWorld(A.copy(s.position)).toArray(e, 12); D.setFromMatrixPosition(camera.matrixWorld).sub(A.set(e[12], e[13], e[14])).normalize(); e[12] += D.x * number.pull; e[13] += D.y * number.pull; e[14] += D.z * number.pull; };
    }
  }
  return {
    set(list) {
      const here = new Set(list.map((b) => b.address));
      for (const b of list) { const h = hosts.get(b.address) ?? {}; Object.assign(h, { address: b.address, chair: b.chair, stand: b.stand, facing: b.facing, seatY: b.seatY }); hosts.set(b.address, h); follow(h, drawnBuddies(b, most), b.working + b.failed); }
      for (const [a, h] of hosts) if (!here.has(a)) { follow(h, { working: 0, failed: 0, number: null }, 0); hosts.delete(a); }
      dirty = true; room(items.length);
    },
    update(dt, t, head = () => null) {
      clock = t; if (!items.length) { for (const m of [...meshes, thread]) if (m) m.count = 0; return; }
      const n0 = items.length;
      for (const h of new Set(items.map((o) => o.host))) {
        const at = head(h.address); if (!at || !h.head) h.head = at; else for (const k of ["x", "y", "z"]) h.head[k] += (at[k] - h.head[k]) * Math.min(1, dt * 10);
        h.many = (h.many ?? 0) + ((h.number ? 1 : 0) - (h.many ?? 0)) * Math.min(1, dt * 4);
      }
      for (const o of items) { o.k = Math.min(1, o.k + dt / 0.7); if (o.out !== null) o.out += dt; const to = o.out === null && o.host.number && o.host.first === o ? 1 : 0; o.big += (to - o.big) * Math.min(1, dt * 5); }
      items = items.filter((o) => o.out === null || o.out < leave); if (items.length !== n0) dirty = true;
      items.forEach((o, i) => {
        const p = place(o, o.host, clock, o.out), size = p.size * smoothstep(o.k);
        M.compose((o.at ??= new T.Vector3()).copy(P.set(p.x, p.y, p.z)), Q.setFromEuler(E.set(0, p.yaw, p.tilt)), S.setScalar(size)); matrix.array.set((p.gone ? NONE : M).elements, i * 16);
        parts.forEach((q, j) => {
          if (q.failed) meshes[j].setMatrixAt(i, o.failed && !p.gone ? M : NONE);
          else if (q.move) { const w = q.move(o, clock); meshes[j].setMatrixAt(i, IN.compose(A.set(w.x ?? 0, w.y, w.z ?? 0), Q.setFromEuler(E.set(w.turn ?? 0, (w.turn ?? 0) * 1.3, 0)), S.set(w.wide, w.tall ?? 1, w.wide)).premultiply(M)); meshes[j].instanceColor.array.set(w.color, i * 3); meshes[j].instanceColor.needsUpdate = true; }
        });
        if (o.host.sprite && o.host.first === o) { o.host.sprite.visible = true; o.host.sprite.position.set(p.x, p.y + (number.up ?? 0), p.z); }
        if (thread) {
          P.y -= string.end * size + (p.drop ?? 0); const from = o.out === null ? string.tie(o.host) : null, none = string.held ? !from || o.failed : false; if (from) A.set(...from); else A.set(P.x, P.y - 0.5, P.z);
          D.subVectors(P, A); const l = Math.max(1e-4, D.length()); Q.setFromUnitVectors(UP, D.divideScalar(l)); M.compose(A.addScaledVector(D, l / 2), Q, S.set(1, l, 1)); thread.setMatrixAt(i, none ? NONE : M);
        }
        if (dirty) parts.forEach((q, j) => { if (q.color) meshes[j].setColorAt(i, C.set(q.color(o))); });
      });
      for (const m of [...meshes, thread]) if (m) { m.count = items.length; m.instanceMatrix.needsUpdate = true; if (dirty && m.instanceColor) m.instanceColor.needsUpdate = true; }
      dirty = false;
    },
    pick: (ray) => nearestBall(ray, items.filter((o) => o.out === null && o.at).map((o) => ({ address: o.host.address, at: o.at, r: hit * (1 + 0.35 * o.big) }))),
    dispose() {
      clear(); for (const h of hosts.values()) if (h.sprite) freeNumber(h.sprite);
      for (const p of parts) { p.geometry.dispose(); p.material.dispose(); } rope?.dispose(); string?.material.dispose();
      ctx.scene.remove(root); hosts.clear(); items = [];
    },
  };
}
