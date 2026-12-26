// The spaceship's shell: merging still parts, what may hide people, the furniture that makes room for a mod.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { plan } from "../renderer/layout.js";
import { PALETTE, LightRegistry, Fader } from "../renderer/scene/style.js";

const code = await readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8");
new Function("window", "self", code + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
const T = globalThis.THREE;
const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : String(k).startsWith("create") ? () => ({ addColorStop() {} }) : k === "measureText" ? (s) => ({ width: String(s).length * 30 }) : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };
const { bake, inward, box } = await import("../renderer/themes/ship/kit.js");
const { default: ship } = await import("../renderer/themes/ship/index.js");

const crew = (sizes) => ({ rooms: sizes.map((_, i) => ({ id: `r${i}`, name: `s${i}`, machine: null })), people: sizes.flatMap((n, i) => Array.from({ length: n }, (_, j) => ({ address: `r${i}-${j}`, room: `r${i}`, parent: null }))) });
const planOf = (sizes, prev = null) => { const { rooms, people } = crew(sizes); return plan(rooms, people, prev, { theme: ship }); };
const context = () => ({ scene: new T.Scene(), lights: new LightRegistry(), fader: new Fader(), weather: { name: "cabin", roofs: [] }, now: () => new Date(2026, 11, 4, 12, 0), look: ship.look });
const triangles = (root) => { let n = 0; root.traverse((o) => { if (o.isMesh) n += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; }); return n; };
/** What stands between two points, as names; panes of glass one sees through do not count. */
function between(root, from, to) {
  const a = new T.Vector3(...from), d = new T.Vector3(...to).sub(a), far = d.length(); root.updateMatrixWorld(true);
  const ray = new T.Raycaster(a, d.normalize(), 0.01, far - 0.05); ray.camera = new T.PerspectiveCamera(); // sprites ask for one
  return ray.intersectObject(root, true).filter((h) => h.object.visible && !h.object.isPoints && !h.object.isLine && !h.object.isSprite && !(h.object.material.transparent && h.object.material.opacity <= 0.25)).map((h) => (h.point.y > 3.6 && h.object.name === "still" ? "ceiling strip" : h.object.name || h.object.type));
}

test("bake: the same triangles in the same places, one mesh per material; moving parts are left alone", () => {
  const g = new T.Group(), turned = new T.Group(); turned.position.set(3, 1, 0); turned.rotation.y = 1; g.add(turned);
  box(g, 1, 1, 1, 0x112233, 0, 0, 0, 0.02); box(turned, 2, 1, 1, 0x112233, 1, 0, 0, 0.02); const door = box(turned, 1, 1, 1, 0x445566, 0, 2, 0); door.userData.live = true;
  g.updateMatrixWorld(true); const before = new T.Box3().setFromObject(g), n = triangles(g);
  bake(g); g.updateMatrixWorld(true);
  const after = new T.Box3().setFromObject(g); assert.ok(before.min.distanceTo(after.min) < 1e-5 && before.max.distanceTo(after.max) < 1e-5); assert.equal(triangles(g), n);
  let meshes = 0; g.traverse((o) => { if (o.isMesh) meshes++; }); assert.equal(meshes, 3, "boxes, outlines, the door"); assert.equal(door.parent, turned);
});
test("inward: only the faces that look to +z are left", () => {
  const g = inward(new T.BoxGeometry(1, 1, 1)); assert.equal(g.attributes.position.count, 6); for (let i = 0; i < 6; i++) assert.ok(g.attributes.normal.getZ(i) > 0.9);
});
test("from the first view every seat and the standing and sitting secretary are in plain sight of the shell", () => {
  for (const sizes of [[2, 2, 2, 2], Array(8).fill(8)]) {
    const p = planOf(sizes), shell = ship.buildShell(context(), p, { detail: 3 }), eye = p.scale.home.position;
    for (const [who, s] of Object.entries(p.seats)) assert.deepEqual(between(shell.group, eye, [s.pos[0], 1.05, s.pos[1]]), [], who);
    for (const [x, z] of [p.secretary.pos, p.secretary.stand]) assert.deepEqual(between(shell.group, eye, [x, 1.05, z]), [], "the secretary");
    shell.dispose();
  }
});
test("from behind and from the left end one looks through the walls: only the narrow ceiling strip can hide somebody", () => {
  const p = planOf(Array(6).fill(4)), shell = ship.buildShell(context(), p, { detail: 3 }), [hx, hy, hz] = p.scale.home.position, c = p.center; let seen = 0, all = 0;
  for (const eye of [[hx, hy, -hz], [c.x, hy, -hz * 1.2], [c.x - (hx - c.x), hy, -hz], [c.x - (hx - c.x) * 1.3, hy, 0]]) for (const s of Object.values(p.seats)) {
    const hits = between(shell.group, eye, [s.pos[0], 1.05, s.pos[1]]); all++; if (!hits.length) seen++;
    assert.deepEqual(hits.filter((n) => n !== "ceiling strip"), []);
  }
  assert.ok(seen / all > 0.75, `${seen} of ${all}`); shell.dispose();
});
test("walls, floor and hull are no lighter than Prompt v4 allows", async () => {
  const { C } = await import("../renderer/themes/ship/kit.js"), light = (c) => 0.2126 * (c >> 16) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255);
  for (const k of ["shell", "shell2", "floor"]) assert.ok(light(C[k]) <= light(PALETTE.lightWallMax), k);
});
test("a taken slot has neither pods nor plants, also on the longer ship that is built next; given back, they return", () => {
  const ctx = context(), a = planOf([2]), b = planOf([24, 24, 24], a); assert.notEqual(ship.shellKey(a), ship.shellKey(b));
  for (const p of [a, b]) {
    const shell = ship.buildShell(ctx, p, { detail: 3 });
    for (const which of ["meeting", "near"]) {
      const { box: m } = p.modSlots[which], inBox = () => { let n = 0; shell.group.updateMatrixWorld(true); shell.group.traverseVisible((o) => { if (!o.isMesh || o.name.startsWith("floor") || o.name.startsWith("space")) return; const q = o.geometry.attributes.position, v = new T.Vector3(); for (let i = 0; i < q.count; i++) { v.fromBufferAttribute(q, i).applyMatrix4(o.matrixWorld); if (v.x > m.x0 + 0.05 && v.x < m.x1 - 0.05 && v.z > m.z0 + 0.05 && v.z < m.z1 - 0.05 && v.y > 0.05 && v.y < 2.5) n++; } }); return n; };
      assert.ok(inBox() > 50, `${which}: furnished`); const g = shell.setModSlot(which, { glass: false }); assert.equal(inBox(), 0, `${which}: cleared`); assert.equal(shell.setModSlot(which, { glass: true }), g);
      shell.setModSlot(which, null); assert.ok(inBox() > 50);
    }
    shell.dispose();
  }
});
test("the airlock opens and closes; the hologram opens the mods; the shell is few draw calls", () => {
  const p = planOf([2]), shell = ship.buildShell(context(), p, { detail: 3 }), doors = []; shell.group.traverse((o) => { if (o.name === "airlock door") doors.push(o); });
  const open = () => doors.map((d) => d.scale.x); assert.deepEqual(open(), [1, 1]); shell.setDoorOpen(0, true); for (let i = 0; i < 20; i++) shell.update(0.1, i * 0.1); assert.ok(open().every((s) => s < 0.1));
  shell.setDoorOpen(0, false); for (let i = 0; i < 20; i++) shell.update(0.1, i * 0.1); assert.deepEqual(open(), [1, 1]);
  const ray = new T.Raycaster(new T.Vector3(p.secretary.pos[0] - 2.9, 9, p.center.z + 2.5), new T.Vector3(0, -1, 0)); shell.group.updateMatrixWorld(true); assert.ok(shell.pickModEntry(ray).distance > 0); assert.equal(shell.pickModEntry(new T.Raycaster(new T.Vector3(0, 9, 0), new T.Vector3(0, -1, 0))), null);
  let meshes = 0; shell.group.traverse((o) => { if (o.isMesh || o.isPoints || o.isSprite) meshes++; }); assert.ok(meshes < 150, `${meshes} meshes`);
  shell.dispose();
});
test("on a sofa: the legs hang free over the front edge, on the middle of a cushion, with no pillow in the way", () => {
  const p = planOf([2]), shell = ship.buildShell(context(), p, { detail: 3 }); shell.group.updateMatrixWorld(true);
  const ray = new T.Raycaster(); ray.camera = new T.PerspectiveCamera();   // sprites ask for one
  const top = (x, z) => { ray.set(new T.Vector3(x, 1.2, z), new T.Vector3(0, -1, 0)); return ray.intersectObject(shell.group, true)[0]?.point.y ?? 0; };
  const sofas = p.spots.filter((s) => s.kind === "sofa"); assert.equal(sofas.length, 4);
  for (const s of sofas) {
    const f = [Math.sin(s.facing), Math.cos(s.facing)], at = (back, side) => top(s.pos[0] - f[0] * back + f[1] * side, s.pos[1] - f[1] * back - f[0] * side);
    for (const side of [-0.2, 0, 0.2]) assert.ok(at(0, side) < 0.1, `${s.id}: legs in the sofa, ${at(0, side)}`);
    for (const side of [-0.35, 0, 0.35]) assert.ok(Math.abs(at(0.2, side) - s.seatY) < 0.03, `${s.id}: seat ${at(0.2, side)} at ${side}`);
    assert.ok(s.seatY >= 0.47, `${s.id}: the feet (0.47 below the seat) end in the floor`);
    assert.ok(at(0.75, 0) > s.seatY + 0.25, `${s.id}: a back to lean on`);
  }
  shell.dispose();
});
test("the airlock is set into the rim: with it open nothing lies across the way through, and beside it the rim is whole", () => {
  const p = planOf([2]), shell = ship.buildShell(context(), p, { detail: 3 }), { right } = p.own, oz = p.center.z; shell.setDoorOpen(0, true); for (let i = 0; i < 20; i++) shell.update(0.1, i * 0.1); shell.group.updateMatrixWorld(true);
  const ray = new T.Raycaster(); ray.camera = new T.PerspectiveCamera();
  const hit = (y, side) => { ray.set(new T.Vector3(right + 1.2, y, oz + side), new T.Vector3(-1, 0, 0)); ray.far = 3; return ray.intersectObject(shell.group, true)[0]; };
  for (const side of [-0.25, 0, 0.25]) for (const y of [0.09, 0.3, 0.8, 1.6]) assert.equal(hit(y, side)?.point.toArray().map((v) => +v.toFixed(2)).join(), undefined, `at ${side}, ${y} high`);
  for (const side of [-2.5, -1.2, 1.2, 2.5]) assert.ok(hit(0.2, side)?.point.x > right - 0.2, `rim at ${side}`);
  shell.dispose();
});
test("the airlock's leaves stay within its frame all the way while they slide", () => {
  const p = planOf([2]), shell = ship.buildShell(context(), p, { detail: 3 }), v = new T.Vector3(), leaves = []; shell.group.traverse((o) => { if (o.name === "airlock door") leaves.push(o); }); shell.setDoorOpen(0, true);
  for (let i = 0; i < 20; i++) {
    shell.update(0.05, i * 0.05); shell.group.updateMatrixWorld(true);
    for (const l of leaves) { const m = l.children[0], P = m.geometry.attributes.position; for (let j = 0; j < P.count; j++) { v.fromBufferAttribute(P, j).applyMatrix4(m.matrixWorld); const r = Math.hypot(v.z - p.center.z, Math.max(0, Math.abs(v.y - 1.17) - 0.15)); assert.ok(r < 1.29, `step ${i}: ${r.toFixed(3)} from the middle, the frame ends at 1.3`); } }
  }
  shell.dispose();
});
test("no two faces of different materials lie in one plane, where they would flicker", async () => {
  const { coplanar } = await import("../../tools/theme-kit/coplanar.mjs");
  for (const sizes of [[2], [4, 4, 4, 4, 4, 4, 4, 4]]) {
    const p = planOf(sizes), shell = ship.buildShell(context(), p, { detail: 3 }), bad = coplanar(T, shell.group), { left: L, right } = p.own;
    assert.deepEqual(bad.map((b) => `${b.materials.join(" / ")} at ${b.at} facing ${b.normal}: ${b.area.toFixed(4)} m² (floor ${L}…${right})`), []);
    shell.dispose();
  }
});
test("nothing in the ship's code draws a person", async () => {
  const { readdirSync, readFileSync } = await import("node:fs"), dir = new URL("../renderer/themes/ship/", import.meta.url);
  for (const f of readdirSync(dir)) assert.doesNotMatch(readFileSync(new URL(f, dir), "utf8").replace(/\/\/.*$/gm, ""), /suit|mannequin|astronaut|statue/i, f);
});

test("the cabin is bright, but no large surface reaches the glow (bloom) threshold", async () => {
  const { C } = await import("../renderer/themes/ship/kit.js"), { RENDER } = await import("../renderer/scene/core.js"), { cabin } = ship.look.presets, ch = (c, i) => ((c >> (16 - 8 * i)) & 255) / 255;
  const lit = (c) => [0, 1, 2].map((i) => ch(c, i) * (ch(cabin.ambient.color, i) * cabin.ambient.intensity + ch(cabin.hemi.sky, i) * cabin.hemi.intensity + ch(cabin.dir.color, i) * cabin.dir.intensity)), light = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  for (const k of ["shell", "shell2", "floor"]) { const v = light(lit(C[k])); assert.ok(v < RENDER.bloom.threshold - 0.02 && v > 0.6, `${k} ${v.toFixed(3)}`); }
  for (const [k, most] of [["white", 0], ["sofa", 0.007]]) { const v = light(lit(C[k])); assert.ok(v < RENDER.bloom.threshold + most && v > light(lit(C.shell)) + 0.015, `furniture, ${k}: ${v.toFixed(3)}, the wall ${light(lit(C.shell)).toFixed(3)}`); }
});
test("the planet's light follows the clock while the office stays open", () => {
  let h = 12; const ctx = { ...context(), now: () => new Date(2026, 11, 4, h, 0) }, shell = ship.buildShell(ctx, planOf([2]), { detail: 3 }), sun = () => shell.group.getObjectByName("space planet").material.uniforms.sun.value.clone();
  const noon = sun(); h = 18; shell.update(0.1, 1); assert.ok(sun().distanceTo(noon) > 0.5); shell.dispose();
});
