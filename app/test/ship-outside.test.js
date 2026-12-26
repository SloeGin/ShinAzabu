// Outside the spaceship (planet by the hour, the real weather as meteors, aurora and dust) and the hologram that shows the mods.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { plan } from "../renderer/layout.js";
import { LightRegistry, Fader } from "../renderer/scene/style.js";

const code = await readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8");
new Function("window", "self", code + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
const T = globalThis.THREE; let texts = [], images = 0;
globalThis.document = { createElement: () => { const c = { width: 0, height: 0 }; const g = new Proxy({}, { get: (t, k) => (k in t ? t[k] : String(k).startsWith("create") ? () => ({ addColorStop() {} }) : k === "measureText" ? (s) => ({ width: String(s).length * 22 }) : k === "fillText" ? (s) => { texts.push(String(s)); } : k === "drawImage" ? () => { images++; } : k === "canvas" ? c : () => {}), set: (t, k, v) => { t[k] = v; return true; } }); c.getContext = () => g; return c; } };
const { createOutside } = await import("../renderer/themes/ship/outside.js"), { createHologram } = await import("../renderer/themes/ship/hologram.js"), { default: ship } = await import("../renderer/themes/ship/index.js");

const planOf = (n) => { const rooms = Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `s${i}`, machine: null })); return plan(rooms, rooms.flatMap((r) => [0, 1, 2, 3].map((j) => ({ address: `${r.id}-${j}`, room: r.id, parent: null }))), null, { theme: ship }); };
const make = (n = 2) => { const p = planOf(n), scene = new T.Scene(), out = createOutside(scene, p); return { p, scene, out, run: (s) => { for (let i = 0; i < s * 20; i++) out.update(0.05, i * 0.05); } }; };
const seen = (scene) => ["meteors", "aurora", "dust"].filter((n) => scene.getObjectByName(`space ${n}`).visible);
const strength = (scene, n) => { let v = 0; (scene.getObjectByName(`space ${n}`) ?? scene.getObjectByName(n)).traverse((o) => { if (o.material) v = Math.max(v, o.material.uniforms?.strength?.value ?? o.material.opacity); }); return v; };

test("rain is a meteor shower, snow an aurora, fog dust; rain or snow with fog are both; no weather is clear space", () => {
  const { scene, out, run } = make(); assert.deepEqual(seen(scene), []);
  for (const [real, want] of [[{ kind: "rain", fog: null }, ["meteors"]], [{ kind: "snow", fog: null }, ["aurora"]], [{ kind: "fog", fog: "light" }, ["dust"]], [{ kind: "fog", fog: null }, ["dust"]], [{ kind: "rain", fog: "heavy" }, ["meteors", "dust"]], [{ kind: "snow", fog: "medium" }, ["aurora", "dust"]], [{ kind: null, fog: null }, []], [{ kind: "rain" }, ["meteors"]], [null, []], [{ kind: "frogs" }, []]]) {
    out.setWeather(real); run(2.5); assert.deepEqual(seen(scene), want, JSON.stringify(real));
  }
});
test("dust has three densities, and at the heaviest the planet still shows through", () => {
  const { scene, out, run } = make(), v = ["light", "medium", "heavy"].map((fog) => { out.setWeather({ kind: "fog", fog }); run(2.5); return strength(scene, "dust haze"); });
  assert.ok(v[0] > 0.08 && v[1] > v[0] + 0.08 && v[2] > v[1] + 0.08 && v[2] < 0.65, v.join());
});
test("a change fades: small steps, done within 2.5 s, also when it turns back half way; nothing is built", () => {
  const { scene, out, run } = make(); run(0.1); const count = () => { let n = 0; scene.traverse(() => n++); return n; }, n = count(); let last = 0;
  out.setWeather({ kind: "fog", fog: "heavy" });
  for (let i = 0; i < 20; i++) { out.update(0.05, i); const s = strength(scene, "dust haze"); assert.ok(s - last < 0.05 && s >= last, `${last} → ${s}`); last = s; } assert.ok(last > 0.1);
  out.setWeather(null); out.update(0.05, 2); assert.ok(Math.abs(strength(scene, "dust haze") - last) < 0.05, "from where it was"); run(2.5); assert.deepEqual(seen(scene), []); assert.equal(count(), n);
});
test("a ship built during rain has its meteors at once", () => { const { scene, out } = make(); out.setWeather({ kind: "rain", fog: null }); out.update(0.05, 0); assert.ok(strength(scene, "meteors") > 0.9); });
test("all of it is far outside the hull and farther than the camera ever is, on the shortest and the longest ship", () => {
  for (const n of [1, 12]) {
    const { p, scene, out, run } = make(n), c = new T.Vector3(p.center.x, 0, p.center.z), away = p.scale.maxDistance + p.floor.w / 2 + 5; out.setWeather({ kind: "rain", fog: "heavy" }); run(3); out.setWeather({ kind: "snow", fog: "heavy" }); run(3); scene.updateMatrixWorld(true);
    let least = Infinity; const v = new T.Vector3(); scene.traverse((o) => { const q = o.geometry?.attributes.position; if (!q || o.isSprite) return; for (let i = 0; i < q.count; i++) least = Math.min(least, v.fromBufferAttribute(q, i).applyMatrix4(o.matrixWorld).distanceTo(c)); });
    assert.ok(least > away, `${least.toFixed(0)} m, ship ${p.floor.w} m, camera up to ${away}`);
  }
});
test("meteors fall the same way, move, and come at uneven intervals", () => {
  const { scene, out, run } = make(), m = scene.getObjectByName("space meteors"); out.setWeather({ kind: "rain", fog: null }); run(1);
  const a = Float32Array.from(m.geometry.attributes.position.array); out.update(0.05, 1.05); assert.notDeepEqual(a, m.geometry.attributes.position.array); let moved = 0; for (let i = 0; i < a.length; i += 12) { const dy = m.geometry.attributes.position.array[i + 1] - a[i + 1]; if (Math.abs(dy) > 60) continue; if (dy > 0.01) assert.fail("one rises"); if (dy < 0) moved++; } assert.ok(moved > 10);
  const lit = []; for (let i = 0; i < 200; i++) { out.update(0.05, i * 0.05); const c = m.geometry.attributes.color.array; let n = 0; for (let k = 0; k < c.length; k += 12) if (Math.max(c[k], c[k + 3], c[k + 6], c[k + 9]) > 0.2) n++; lit.push(n); } assert.ok(new Set(lit).size > 3 && Math.max(...lit) < 150, "a shower, not a curtain: over the whole sky");
});
test("the planet's light turns with the hour; at midnight a lit edge is left", () => {
  const { scene, out } = make(), sun = () => { out.update(0.05, 0); return scene.getObjectByName("space planet").material.uniforms.sun.value.clone(); };
  const at = (h) => { out.setTime(h * 60); return sun(); }, noon = at(12), dusk = at(18), night = at(0), eye = new T.Vector3(...make().p.scale.home.position).sub(scene.getObjectByName("space planet").getWorldPosition(new T.Vector3())).normalize();
  assert.ok(noon.dot(eye) > 0.8); assert.ok(Math.abs(dusk.dot(eye)) < 0.5); assert.ok(night.dot(eye) < -0.5 && night.dot(eye) > -0.97); assert.ok(at(9).distanceTo(at(9.1)) < 0.05, "slowly");
});

const mods = (n, o = {}) => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, name: `Mod ${i}`, icon: { naturalWidth: 64, naturalHeight: 64 }, unread: 0, ...o }));
const holo = () => { const g = new T.Group(), h = createHologram(g, 0, 0); g.updateMatrixWorld(true); return { g, h, pane: g.getObjectByName("hologram pane") }; };
test("the pane: nothing without mods; one, six, and nine as six and +3", () => {
  const { h, pane } = holo(); assert.equal(pane.visible, false);
  for (const [n, more] of [[1, null], [3, null], [6, null], [9, "+3"]]) { texts = []; images = 0; h.showMods(mods(n)); assert.equal(pane.visible, true); assert.equal(texts.filter((t) => t.startsWith("Mod ")).length, Math.min(6, n)); assert.equal(images, Math.min(6, n)); assert.equal(texts.find((t) => t.startsWith("+")) ?? null, more); }
  h.showMods([]); assert.equal(pane.visible, false);
});
test("unread counts, long names, and a letter where there is no icon yet", () => {
  const { h } = holo(); texts = []; images = 0; h.showMods([{ id: "a", name: "A very very very long mod name indeed", icon: null, unread: 120 }, { id: "b", name: "Chat", icon: { naturalWidth: 9, naturalHeight: 9 }, unread: 3 }, { id: "c", name: "Zero", icon: null, unread: 0 }]);
  assert.ok(texts.includes("99+") && texts.includes("3") && !texts.includes("0")); assert.ok(texts.some((t) => t.endsWith("…") && t.length < 20)); assert.ok(texts.includes("A") && texts.includes("Z")); assert.equal(images, 1);
});
test("a click on the projector or the pane opens the mods; the hidden pane does not answer", () => {
  const { h } = holo(), at = (y) => { const d = new T.Vector3(Math.sin(0.72), 0, Math.cos(0.72)), r = new T.Raycaster(d.clone().multiplyScalar(6).setY(y), d.negate()); return h.pick(r); };
  assert.ok(at(0.5)); assert.equal(at(2.2), null); h.showMods(mods(2)); assert.ok(at(2.2));
});
test("the secretary, seated or beside the chair, is not behind the pane or the projector in the first view", () => {
  const p = planOf(6), scene = new T.Scene(), shell = ship.buildShell({ scene, lights: new LightRegistry(), fader: new Fader(), weather: { roofs: [] }, now: () => new Date(), look: ship.look }, p, { detail: 3 }); shell.showMods(mods(6)); scene.updateMatrixWorld(true);
  const eye = new T.Vector3(...p.scale.home.position); for (const [x, z] of [p.secretary.pos, p.secretary.stand]) for (const y of [0.7, 1.05, 1.4]) { const d = new T.Vector3(x, y, z).sub(eye); assert.equal(shell.pickModEntry(new T.Raycaster(eye, d.clone().normalize(), 0, d.length())), null, `${x},${y}`); }
  shell.dispose(); assert.equal(scene.children.length, 0);
});
