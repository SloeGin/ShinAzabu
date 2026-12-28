// What moves: unicorns on their round behind the clearing, fairies, butterflies, birds, a monkey on its vine, falling water. Everything
// is placed from the time alone. The fairies are little lights with wings, not people: only agents look like people here.
import { C } from "./kit.js";

export function createLife(sdk, K, parent, { left, right, oz, back, front }) {
  const { T, PI } = K, { basic, glowSprite, mulberry32, ctex, outlineMaterial } = sdk.style, { group, bake } = sdk.shapes, rnd = mulberry32(77);
  const own = [], w = right - left, m4 = new T.Matrix4(), d = new T.Object3D(), up = new T.Object3D(); up.add(d);
  const inst = (geo, mat, n, name) => { const m = new T.InstancedMesh(geo, mat, n); m.name = name; m.frustumCulled = false; m.userData.live = true; parent.add(m); own.push(() => m.dispose?.()); return m; };

  // unicorns: one walks an oval meadow behind the clearing, two the one before it; their legs are instances
  const MANES = [[C.pink, C.lilac, C.sky], [C.glowTeal, C.sky, C.lilac], [C.gold, C.orange, C.pink]], cz = [back - 2.9, front + 3.5, front + 3.5], rx = w / 2 - 2.4, rz = 1.15, cx = (left + right) / 2;
  const walkers = MANES.map((mane, i) => { const g = group(parent); g.userData.live = true; K.unicorn(g, { legs: false, mane }); bake(g, "unicorn"); g.scale.setScalar([1.2, 1.2, 0.72][i]); return { g, at: [0.62, 0.36, 0.315][i] }; });
  const proto = group(parent); K.leg(proto); bake(proto, "leg"); parent.remove(proto);
  const legs = proto.children.map((c) => { const m = inst(c.geometry, c.material, walkers.length * 4, "unicorn leg"); m.castShadow = c.castShadow; return m; });
  const round = 2 * PI * Math.sqrt((rx * rx + rz * rz) / 2), pace = 0.62;

  // fairies: a drop of light in a petal skirt, four wings, two feelers, a trail of sparks
  const N = 7, body = inst(new T.SphereGeometry(0.062, 10, 8), new T.MeshBasicMaterial({ color: 0xffffff }), N, "fairy"), skirt = inst(new T.ConeGeometry(0.095, 0.15, 6, 1, true), new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide }), N, "fairy petals");
  const wingShape = new T.Shape(); wingShape.moveTo(0, 0); wingShape.bezierCurveTo(0.05, 0.19, 0.24, 0.25, 0.25, 0.1); wingShape.bezierCurveTo(0.25, 0.0, 0.1, -0.03, 0, 0);
  const wings = inst(new T.ShapeGeometry(wingShape, 6), new T.MeshBasicMaterial({ color: 0x8ad2c6, transparent: true, opacity: 0.62, side: T.DoubleSide, depthWrite: false }), N * 4, "fairy wings");
  const sparks = inst(new T.OctahedronGeometry(0.022, 0), new T.MeshBasicMaterial({ color: 0xffffff }), N * 6, "fairy dust");
  const HUES = [C.glowGold, C.glowPink, C.glowTeal, C.lilac], tint = new T.Color();
  const fairies = Array.from({ length: N }, (_, i) => {
    tint.setHex(HUES[i % 4]); body.setColorAt(i, new T.Color(0xc8b088)); skirt.setColorAt(i, tint); for (let k = 0; k < 6; k++) sparks.setColorAt(i * 6 + k, tint);
    const halo = glowSprite(HUES[i % 4], 0.7, 0.22); halo.userData.live = true; parent.add(halo);
    return { halo, x: left + 2 + ((i + 0.5) / N) * (w - 4), z: oz + [-3.4, 0.3, 3.1][i % 3], y: 2.15 + rnd() * 0.75, p: rnd() * 6.28, a: 1.1 + rnd() * 0.9, s: 0.26 + rnd() * 0.14 };
  });
  const spot = (f, t) => [f.x + Math.sin(t * f.s + f.p) * f.a * 1.4, f.y + Math.sin(t * f.s * 2.3 + f.p) * 0.24, f.z + Math.sin(t * f.s * 1.6 + f.p * 2) * f.a * 0.7];

  // butterflies over the flowers, birds over the trees
  const B = 14, wingB = new T.CircleGeometry(0.085, 7); wingB.scale(1, 1.25, 1); wingB.translate(0.085, 0, 0); wingB.rotateX(-PI / 2);
  const flies = inst(wingB, new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide }), B * 2, "butterflies");
  const bf = Array.from({ length: B }, (_, i) => { tint.setHex([C.sky, C.orange, C.pink, C.gold][i % 4]); flies.setColorAt(i * 2, tint); flies.setColorAt(i * 2 + 1, tint); return { x: left + rnd() * w, z: i % 2 ? oz + 6.9 + rnd() * 1.4 : back - 0.6 - rnd() * 0.8, y: 0.55 + rnd() * 0.6, p: rnd() * 6.28 }; });
  const wingV = new T.BufferGeometry(); wingV.setAttribute("position", new T.BufferAttribute(new Float32Array([0, 0, 0.16, 0, 0, -0.16, 0.75, 0, -0.1]), 3)); wingV.setAttribute("normal", new T.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  const birds = inst(wingV, new T.MeshBasicMaterial({ color: C.red, side: T.DoubleSide }), 14, "birds");

  // a monkey swinging on a vine
  const swing = group(parent, left + 8.2, 9.2, back - 3.9, 0.45); swing.userData.live = true; sdk.style.rod(swing, [0, 0, 0], [0, -6.4, 0], 0.045, C.leafDark, 0, 6); K.monkey(group(swing, 0, -5.3, 0.06)).scale.setScalar(1.35); bake(swing, "monkey");

  // falling water: a drawn sheet that runs
  const map = ctex(128, 512, (g, W, H) => { g.fillStyle = "#58a8c4"; g.fillRect(0, 0, W, H); for (let i = 0; i < 60; i++) { g.fillStyle = i % 3 ? "rgba(206,238,240,.55)" : "rgba(40,120,156,.5)"; const x = Math.floor(rnd() * 16) * 8, h = 50 + rnd() * 170, y = rnd() * H; g.fillRect(x, y, 5, h); g.fillRect(x, y - H, 5, h); } });
  map.wrapS = map.wrapT = T.RepeatWrapping; map.repeat.set(1.5, 1);
  const waterMat = new T.MeshBasicMaterial({ map, color: 0xc8d4dc }), foam = inst(new T.IcosahedronGeometry(0.26, 1), new T.MeshBasicMaterial({ color: 0x86aab4 }), 9, "foam");
  const legBase = K.LEGS;

  return {
    waterMat, rear: [swing, foam, birds],
    fall: null,
    update(dt, t) {
      walkers.forEach((u, i) => {
        const a = -(t * pace / round) * 2 * PI + u.at * 2 * PI, x = cx + Math.cos(a) * rx, z = cz[i] + Math.sin(a) * rz, dx = Math.sin(a) * rx, dz = -Math.cos(a) * rz, step = t * 4.2 + i * 2;
        u.g.position.set(x, Math.abs(Math.sin(step)) * 0.028, z); u.g.rotation.set(Math.sin(step) * 0.015, Math.atan2(dx, dz), 0); u.g.updateMatrixWorld(true);
        legBase.forEach(([lx, lz], k) => { d.position.set(lx, 0.82, lz); d.rotation.set(Math.sin(step + (k === 0 || k === 3 ? 0 : PI)) * 0.4, 0, 0); d.scale.setScalar(1); d.updateMatrix(); m4.copy(parent.matrixWorld).invert().multiply(u.g.matrixWorld).multiply(d.matrix); for (const l of legs) l.setMatrixAt(i * 4 + k, m4); });
      });
      for (const l of legs) l.instanceMatrix.needsUpdate = true;
      fairies.forEach((f, i) => {
        const [x, y, z] = spot(f, t), [nx, , nz] = spot(f, t + 0.1), yaw = Math.atan2(nx - x, nz - z); f.halo.position.set(x, y, z);
        d.scale.setScalar(1.75); d.rotation.set(0.25, yaw, 0, "YXZ"); d.position.set(x, y, z); d.updateMatrix(); body.setMatrixAt(i, d.matrix);
        d.position.y = y - 0.17; d.updateMatrix(); skirt.setMatrixAt(i, d.matrix);
        const flap = Math.sin(t * 9 + f.p) * 0.45;
        for (let k = 0; k < 4; k++) { const s = k % 2 ? -1 : 1, low = k > 1; d.position.set(x, y - 0.03, z); d.rotation.set(low ? 2.3 : 0.1, yaw + (s > 0 ? 0 : PI) + s * (0.5 + flap), 0, "YXZ"); d.scale.setScalar(low ? 1.35 : 2.0); d.updateMatrix(); wings.setMatrixAt(i * 4 + k, d.matrix); }
        for (let k = 0; k < 6; k++) { const [sx, sy, sz] = spot(f, t - 0.28 * (k + 1)); d.position.set(sx + Math.sin(k * 9 + f.p) * 0.05, sy - 0.1 - k * 0.035, sz + Math.cos(k * 7) * 0.05); d.rotation.set(t, t * 0.7 + k, 0); d.scale.setScalar(1.25 - k * 0.16); d.updateMatrix(); sparks.setMatrixAt(i * 6 + k, d.matrix); }
      });
      bf.forEach((b, i) => { const x = b.x + Math.sin(t * 0.4 + b.p) * 1.1, z = b.z + Math.sin(t * 0.63 + b.p) * 0.35, y = b.y + Math.sin(t * 1.3 + b.p) * 0.16, yaw = Math.sin(t * 0.3 + b.p) * 2; for (const k of [0, 1]) { d.position.set(x, y, z); d.scale.setScalar(1); d.rotation.set(0, yaw + (k ? PI : 0), 0.35 + Math.sin(t * 8 + b.p) * 0.6, "YXZ"); d.updateMatrix(); flies.setMatrixAt(i * 2 + k, d.matrix); } });
      for (let i = 0; i < 7; i++) { const span = 90, x = left - 28 + ((t * 2.2 + i * 1.7 + (i % 2) * 0.6 + 40) % span), z = back - 13 - Math.abs(i - 3) * 1.1, y = 9.5 + Math.sin(t * 0.5 + i) * 0.4; for (const k of [0, 1]) { d.position.set(x, y, z); d.scale.set(k ? -1 : 1, 1, 1); d.rotation.set(0, PI / 2, 0); d.rotation.z = (k ? -1 : 1) * Math.sin(t * 4 + i) * 0.45; d.updateMatrix(); birds.setMatrixAt(i * 2 + k, d.matrix); } }
      swing.rotation.z = Math.sin(t * 1.15) * 0.13;
      map.offset.y = (t * 0.32) % 1;
      if (this.fall) for (let i = 0; i < 9; i++) { const [x, y, z] = this.fall; d.position.set(x - 1.4 + i * 0.35, y + 0.05 + Math.abs(Math.sin(t * 1.9 + i * 1.3)) * 0.1, z + (i % 2) * 0.22); d.rotation.set(0, i, 0); d.scale.setScalar(0.8 + Math.sin(t * 1.5 + i * 2) * 0.16); d.updateMatrix(); foam.setMatrixAt(i, d.matrix); }
      for (const m of [body, skirt, wings, sparks, flies, birds, foam]) m.instanceMatrix.needsUpdate = true;
    },
    dispose() { for (const f of own) f(); map.dispose(); },
  };
}
