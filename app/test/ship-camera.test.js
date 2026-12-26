// The camera on a ship that changes length: it follows only while nobody has touched it (scene/camera.js setFloorBounds).
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { plan } from "../renderer/layout.js";
import { arrange, SLOTS } from "../renderer/themes/ship/arrange.js";
const code = await readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8");
new Function("window", "self", code + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
const THREE = globalThis.THREE;
const { createCamera } = await import("../renderer/scene/camera.js");

const theme = { id: "ship", slots: SLOTS, arrange };
const ship = (n) => plan(Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: "s", machine: null })), [], null, { theme });
const bounds = (p) => ({ x0: p.center.x - p.floor.w / 2, x1: p.center.x + p.floor.w / 2, z0: p.center.z - p.floor.d / 2, z1: p.center.z + p.floor.d / 2 });
class Controls extends THREE.EventDispatcher { constructor(c) { super(); this.object = c; this.target = new THREE.Vector3(); } update() { this.object.lookAt(this.target); } getPolarAngle() { return 1; } dispose() {} }
THREE.OrbitControls = Controls;
const setup = (p) => { const cam = createCamera(1.5, bounds(p), { scale: p.scale }); cam.attach({ addEventListener() {}, removeEventListener() {}, clientHeight: 800 }); return cam; };
const settle = (cam) => { const real = performance.now.bind(performance), at = real() + 5000; performance.now = () => at; try { cam.update(); } finally { performance.now = real; } };
const near = (v, [x, y, z]) => v.distanceTo(new THREE.Vector3(x, y, z)) < 0.05;

test("an untouched camera follows the ship's new length, gently; also twice in a row", () => {
  const a = ship(1), b = ship(5), c = ship(12), cam = setup(a), from = cam.camera.position.clone(); assert.ok(b.floor.w > a.floor.w && c.floor.w > b.floor.w);
  cam.setFloorBounds(bounds(b), { scale: b.scale }); assert.ok(cam.gliding); assert.ok(cam.camera.position.distanceTo(from) < 0.05, "no jump");
  cam.setFloorBounds(bounds(c), { scale: c.scale }); settle(cam);
  assert.ok(near(cam.camera.position, c.scale.home.position)); assert.ok(near(cam.controls.target, c.scale.home.target));
});
test("a camera someone has moved stays where it is", () => {
  const a = ship(1), b = ship(5), cam = setup(a); cam.camera.position.x += 2; const was = cam.camera.position.clone();
  cam.setFloorBounds(bounds(b), { scale: b.scale }); settle(cam); assert.ok(cam.camera.position.distanceTo(was) < 1e-6);
});
test("a theme without a view of its own keeps the camera still, as before", () => {
  const a = ship(1), b = ship(5); const cam = createCamera(1.5, bounds(a)); cam.attach({ addEventListener() {}, removeEventListener() {} }); const was = cam.camera.position.clone();
  cam.setFloorBounds(bounds(b)); settle(cam); assert.ok(cam.camera.position.distanceTo(was) < 1e-6);
});
test("the whole ship is in view at every length, also in a squarish window", () => {
  for (const n of [0, 3, 5, 12, 20]) for (const aspect of [1.4, 1.5, 1.8]) {
    const p = ship(n), b = bounds(p), { camera } = createCamera(aspect, b, { scale: p.scale }); camera.updateMatrixWorld();
    for (const x of [b.x0, b.x1]) for (const z of [b.z0, b.z1]) for (const y of [0, 3.7]) { if (y && z === b.z1) continue; const v = new THREE.Vector3(x, y, z).project(camera); assert.ok(Math.abs(v.x) < 1.06 && Math.abs(v.y) < 1.05, `${p.floor.w} m, ${aspect}: ${v.x.toFixed(2)} ${v.y.toFixed(2)}`); }
  }
});
