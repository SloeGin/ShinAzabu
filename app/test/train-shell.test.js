// The sea train's shell: door, boards, mod places, light, and the sea around it.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { plan } from "../renderer/layout.js";
import { LightRegistry, Fader } from "../renderer/scene/style.js";
import { three } from "../../tools/theme-kit/rules.mjs";
import { arrange, SLOTS, GROUPS } from "../renderer/themes/train/arrange.js";

const T = await three();
const { buildShell } = await import("../renderer/themes/train/shell.js"), { look } = await import("../renderer/themes/train/look.js"), { SPEED, WATER } = await import("../renderer/themes/train/sea.js");
const theme = { id: "train", slots: SLOTS, groups: GROUPS, arrange };
let clock = [12, 0];
const context = () => ({ scene: new T.Scene(), lights: new LightRegistry(), fader: new Fader(), weather: { name: "day", roofs: [] }, now: () => new Date(2026, 11, 4, ...clock), look });
const planOf = (n, talk = [], opts = {}) => plan(Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `s${i}`, machine: null })), Array.from({ length: n * 4 }, (_, i) => ({ address: `a${i}`, room: `r${i >> 2}`, parent: null })), null, { theme, groups: talk.map((k, i) => ({ id: `g${i}`, name: "g", last: i, members: Array.from({ length: k }, (_, j) => `m${i}${j}`) })), ...opts });
const build = (p = planOf(2)) => { const ctx = context(), shell = buildShell(ctx, p, { detail: 3 }); return { ctx, shell, find: (name) => { let o = null; shell.group.traverse((x) => { if (x.name === name) o = x; }); return o; } }; };
const run = (shell, seconds, from = 0) => { for (let i = 0; i < seconds * 20; i++) shell.update(0.05, from + i * 0.05); };
const spot = (o) => { o.updateWorldMatrix(true, false); return new T.Vector3().setFromMatrixPosition(o.matrixWorld).toArray().map((v) => +v.toFixed(3)); };

test("the door is shut, slides open when somebody passes, and shuts again; there is no other", () => {
  const { shell, find } = build(), door = find("door"), shut = spot(door); run(shell, 1); assert.deepEqual(spot(door), shut);
  shell.setDoorOpen(1, true); run(shell, 1); assert.deepEqual(spot(door), shut); shell.setDoorOpen(0, true); run(shell, 1); assert.ok(Math.abs(spot(door)[2] - shut[2]) > 1); shell.setDoorOpen(0, false); run(shell, 1); assert.deepEqual(spot(door), shut); shell.dispose();
});
test("a mod takes the rack's place, turned to the lane; the luggage goes and comes back", () => {
  const { shell, find } = build(), rack = find("meeting"), g = shell.setModSlot("meeting", { glass: false }); assert.equal(rack.visible, false); assert.equal(g.rotation.y, Math.PI / 2); assert.equal(shell.modSlotGroup("meeting"), g); assert.equal(find("near").visible, true);
  shell.setModSlot("meeting", null); assert.equal(rack.visible, true); shell.dispose();
});
test("the postcard stand opens the mods", () => {
  const { shell } = build(); shell.group.updateMatrixWorld(true); const at = shell.modEntry.getWorldPosition(new T.Vector3()), ray = new T.Raycaster(at.clone().add(new T.Vector3(0, 0, 5)), new T.Vector3(0, 0, -1));
  assert.ok(shell.pickModEntry(ray).distance < 5); ray.ray.origin.x += 3; assert.equal(shell.pickModEntry(ray), null); shell.dispose();
});
test("four lights through the day, nothing that drifts or falls inside, no overlay, whatever the weather", () => {
  const at = (h, real = null, forced = null) => look.choose({ minutes: h * 60, real, forced }); assert.deepEqual([7, 12, 18, 23, 3].map((h) => at(h).name), ["mist", "day", "dusk", "night", "night"]);
  for (const p of Object.values(look.presets)) { assert.equal(p.particles, null); assert.equal(p.farEvent, null); }
  for (const h of [3, 12]) for (const kind of ["rain", "snow", "fog"]) assert.deepEqual(at(h, { kind, fog: "heavy" }), { name: h === 3 ? "night" : "day", overlay: null });
  assert.equal(at(12, null, "night").name, "night"); assert.equal(at(12, null, "no such light").name, "day"); for (const a of ["rain", "snow", "morning"]) assert.ok(look.presets[look.aliases[a]], a);
});

const first = (mesh) => { const m = new T.Matrix4(); mesh.getMatrixAt(100, m); return m.elements[12]; };
test("the sleepers pass at 0.22 m/s, by the clock alone: a new shell goes on where the old one was", () => {
  assert.equal(SPEED, 0.22); const a = build(), b = build(planOf(2, [3])), s = a.find("sleepers"); a.shell.update(0.1, 8); const x = first(s); a.shell.update(0.1, 9); assert.ok(Math.abs(x - first(s) - 0.22) < 1e-4); b.shell.update(0.1, 9); assert.ok(Math.abs(first(b.find("sleepers")) - first(s)) < 1e-4); a.shell.dispose(); b.shell.dispose();
});
test("the torii never moves, and is at the same place for one carriage and for three; far away, behind the train, left of the middle", () => {
  const a = build(), b = build(planOf(2, [12, 12, 12])), at = spot(a.find("torii")); assert.deepEqual(spot(b.find("torii")), at); run(a.shell, 5); assert.deepEqual(spot(a.find("torii")), at); assert.ok(at[2] < -250 && at[0] < 0); a.shell.dispose(); b.shell.dispose();
});
test("the torii is one piece: seen from the front, no gap from the water to the top at a pillar, nor between the tie and the lintel at the tablet", () => {
  const { shell, find } = build(), g = find("torii"); shell.group.updateMatrixWorld(true); const ray = new T.Raycaster(), solid = []; g.traverse((o) => { if (o.isMesh && !o.material.isShaderMaterial && o.material.side !== T.BackSide) solid.push(o); });
  const seen = (x, y, z = 60) => { const from = g.localToWorld(new T.Vector3(x, y, z)), to = g.localToWorld(new T.Vector3(x, y, z - 1)); ray.set(from, to.sub(from).normalize()); return ray.intersectObjects(solid, false).length > 0; };
  for (const [x, from, to] of [[-11, 0.2, 29], [11, 0.2, 29], [0, 19.4, 28]]) { const gaps = []; for (let y = from; y < to; y += 0.1) if (!seen(x, y)) gaps.push(+y.toFixed(1)); assert.deepEqual(gaps, [], `x ${x}`); }
  shell.dispose();
});
test("the low sun burns out a few thin edges and sparks on the water: at dusk only, and not in rain, snow or fog", () => {
  const { shell, find } = build(), edges = [], sparks = find("sun sparks"), was = clock; shell.group.traverse((o) => { if (o.name === "sun edge") edges.push(o); }); assert.ok(edges.length === 2 && sparks, "the two table cloths");
  const lit = (h, m) => { clock = [h, m]; run(shell, 0.1); const k = edges[0].material.opacity; assert.ok(edges.every((o) => o.material === edges[0].material && o.visible === k > 0) && sparks.visible === k > 0); return k; };
  for (const t of [[8, 0], [12, 0], [16, 59], [19, 1], [23, 0]]) assert.equal(lit(...t), 0, t.join()); assert.equal(lit(17, 50), 1); assert.ok(lit(17, 5) > 0 && lit(17, 5) < 1, "comes slowly");
  const c = edges[0].material.color; assert.ok(0.299 * c.r + 0.587 * c.g + 0.114 * c.b > 0.8, "over the glow's threshold");
  for (const o of edges) { o.geometry.computeBoundingBox(); const v = o.geometry.boundingBox.getSize(new T.Vector3()), [a, b] = [v.x, v.y, v.z].sort((x, y) => x - y); assert.ok(a <= 0.1 && (b <= 0.1 || o.geometry.type === "TorusGeometry"), "thin"); }
  for (const w of [{ kind: "rain", fog: null }, { kind: "snow", fog: null }, { kind: "clear", fog: "heavy" }]) { shell.setWeather(w); run(shell, 40); assert.ok(lit(17, 50) < 0.35, JSON.stringify(w)); }
  clock = was; shell.dispose();
});
test("at dusk the haze shines golden and the brass rail like metal, by where the sun stands; the wooden backs do not", () => {
  const p = planOf(2), ctx = context(), was = clock, shell = buildShell(ctx, p, { detail: 3 }), rails = [], gold = new Set(); shell.group.traverse((o) => { if (o.name === "sun rail") rails.push(o); if (o.material?.emissiveMap) gold.add(o.material); });
  const at = (h, m) => { clock = [h, m]; run(shell, 0.1); }; assert.equal(rails.length, 2 * p.own.cars.length, "the rail, and the gilt moulding under the eaves"); assert.ok(gold.size >= 2);
  const water = []; shell.group.traverse((o) => { if (o.name === "water" || o.name === "sun sparks") water.push(o.material.uniforms); }); assert.equal(water.length, 2);
  at(12, 0); for (const u of water) assert.equal(u.level.value, 0); for (const m of gold) assert.equal(m.emissiveIntensity, 0); assert.ok(rails.every((r) => !r.visible));
  at(17, 50); for (const m of gold) assert.ok(m.emissiveIntensity > 0.2); const d = new T.Vector3(...look.presets.dusk.dir.position).normalize(); for (const u of water) { assert.equal(u.level.value, 1); const v = u.sun.value; assert.ok(Math.abs(Math.atan2(v.x, v.z) - Math.atan2(d.x, d.z)) < 1e-6 && v.y > 0.1 && v.y < d.y, "same side, lower"); } for (const r of rails) { assert.ok(r.visible); assert.equal(r.material.uniforms.level.value, 1); assert.ok(r.material.uniforms.sun.value.distanceTo(d) < 1e-6); }
  shell.group.updateMatrixWorld(true); shell.group.traverse((o) => { if (o.name === "sun edge") { const b = new T.Box3().setFromObject(o); assert.ok(!(b.min.z > p.center.z + 0.5 && b.max.z < p.center.z + 2.5 && b.min.y > 0.8 && b.max.y < 1.1), "a seat's back"); } });
  clock = was; shell.dispose();
});
test("the glints grow and shrink where they are", () => {
  const { shell, find } = build(), g = find("glints"), m = new T.Matrix4(), read = () => { g.getMatrixAt(7, m); return [...m.elements]; }, a = read(); shell.update(0.1, 3); const b = read(); assert.deepEqual(a.slice(12, 15), b.slice(12, 15)); assert.notEqual(a[0], b[0]); shell.dispose();
});
test("the sea follows the office's clock without a new shell; the lanterns at the torii are lit at night only", () => {
  clock = [16, 59]; const { shell, find } = build(), sea = find("sea"); shell.update(0.1, 1); assert.equal(sea.userData.phase, "day"); assert.equal(find("lantern").visible, false); clock = [17, 0]; shell.update(0.1, 2); assert.equal(sea.userData.phase, "dusk"); clock = [19, 0]; shell.update(0.1, 3); assert.equal(sea.userData.phase, "night"); assert.equal(find("lantern").visible, true); clock = [6, 30]; shell.update(0.1, 4); assert.equal(sea.userData.phase, "mist"); clock = [12, 0]; shell.dispose();
});
const levels = (find) => ({ ...find("sea").userData.weather });
test("rain, snow and fog fade in and out; a shell built in rain shows it at once", () => {
  const { shell, find } = build(); shell.setWeather(null); run(shell, 1); shell.setWeather({ kind: "rain", fog: null }); shell.update(0.05, 1); const early = levels(find); assert.ok(early.rain > 0 && early.rain < 0.1); run(shell, 3, 1); assert.deepEqual(levels(find), { rain: 1, snow: 0, fog: 0 }); assert.equal(find("rain").visible, true);
  shell.setWeather({ kind: "snow", fog: "heavy" }); run(shell, 3, 4); const l = levels(find); assert.equal(l.rain, 0); assert.equal(l.snow, 1); assert.ok(l.fog > 0.85 && l.fog < 1, "the torii is just recognisable"); assert.equal(find("rain").visible, false);
  const again = build(); again.shell.setWeather({ kind: "rain", fog: "light" }); const at = levels(again.find); assert.equal(at.rain, 1); assert.ok(at.fog > 0.3 && at.fog < l.fog); shell.dispose(); again.shell.dispose();
});
test("nothing falls on the train, and what falls ends at the water", () => {
  const { shell, find } = build(planOf(2, [12, 12, 12])); for (const k of ["rain", "snow"]) { const P = find(k).geometry.attributes.position; assert.ok(P.count > 200); for (let i = 0; i < P.count; i++) assert.ok(Math.abs(P.getZ(i)) > 3.2, `${k} at ${P.getZ(i)}`); }
  const r = find("rings"), m = new T.Matrix4(); for (let i = 0; i < r.count; i++) { r.getMatrixAt(i, m); assert.ok(Math.abs(m.elements[14]) > 3.2 && Math.abs(m.elements[13] - WATER) < 0.1); } shell.dispose();
});
test("nothing is left behind, and few things are drawn, also with three carriages", () => {
  const { ctx, shell } = build(planOf(2, [12, 12, 12])); let n = 0; shell.group.traverseVisible((o) => { if (o.isMesh || o.isPoints || o.isLine || o.isSprite) n++; }); assert.ok(n < 150, `${n} drawn objects`);
  shell.setModSlot("near", { glass: false }); shell.dispose(); shell.dispose(); assert.deepEqual([ctx.scene.children.length, ctx.lights.lamps.length], [0, 0]);
});
test("a usage board: icon, short name and never the name, both windows, a white line for the time that is left; none: dark", async () => {
  const { drawBoard, MARK } = await import("../renderer/themes/train/shell.js"), draw = (u) => { const text = [], lines = [], k = new Proxy({}, { get: (t, n) => (n === "fillText" ? (s) => text.push(String(s)) : n === "fillRect" ? (x, y, w) => { if (t.fillStyle === MARK) lines.push(x + w / 2); } : t[n] ?? (() => {})), set: (t, n, v) => { t[n] = v; return true; } }); drawBoard(k, u); return { text, lines }; };
  const u = (timeLeft) => ({ app: "claude", name: "Claude Max", code: "CLDE", icon: { naturalWidth: 1 }, stale: false, windows: [{ span: "5H", left: 72, timeLeft, resetsAt: null }, { span: "WK", left: 9, timeLeft, resetsAt: null }] });
  assert.deepEqual(draw(u(50)).text, ["CLDE", "5H", "72%", "WK", "9%"]); const [a, m, z] = [0, 50, 100].map((t) => draw(u(t)).lines); assert.equal(m.length, 2); assert.ok(z[0] > a[0] + 180 && Math.abs((a[0] + z[0]) / 2 - m[0]) < 1e-9); assert.deepEqual(draw(u(null)).lines, []); assert.deepEqual(draw(null).text, []);
});
test("the sleepers reach a little past the rails, on a bank of gravel that widens downward, fades into the sea bed, and passes with them", () => {
  const { shell, find } = build(), s = find("sleepers"), b = find("ballast"); assert.ok(b, "a bank"); s.geometry.computeBoundingBox(); const long = s.geometry.boundingBox.max.z; assert.ok(long > 2.3 && long < 2.9, `half a sleeper ${long}`);
  const P = b.geometry.attributes.position, A = b.geometry.attributes.color; assert.equal(A.itemSize, 4); const xs = Array.from({ length: P.count }, (_, i) => P.getX(i)), by = Math.min(...xs.map((x) => Math.abs(x - 12))), mid = [], out = []; for (let i = 0; i < P.count; i++) if (Math.abs(xs[i] - 12) === by) (P.getY(i) > -1.7 ? mid : out).push(i);
  const half = (l) => Math.max(...l.map((i) => P.getZ(i))) - Math.min(...l.map((i) => P.getZ(i))); assert.ok(half(mid) > 2 * long + 0.4, "carries the sleepers"); assert.ok(half(out) > half(mid) + 3, "wider below");
  const low = Math.min(...out.map((i) => P.getY(i))); assert.ok(low < -3); for (const i of mid) assert.equal(A.getW(i), 1); for (const i of out) assert.ok(P.getY(i) > low ? A.getW(i) > 0 && A.getW(i) < 1 : A.getW(i) === 0);
  for (const end of [Math.min(...xs), Math.max(...xs)]) for (let i = 0; i < P.count; i++) if (P.getX(i) === end) assert.equal(A.getW(i), 0, "gone at the ends");
  // the picture on it moves as far as the sleepers do
  const U = b.geometry.attributes.uv, i = 0, j = [...xs.keys()].find((k) => P.getX(k) !== P.getX(0) && P.getZ(k) === P.getZ(0)), perMetre = (U.getX(j) - U.getX(i)) / (P.getX(j) - P.getX(i)); shell.update(0.1, 1); const u = b.material.map.offset.x; shell.update(0.1, 2); assert.ok(Math.abs((b.material.map.offset.x - u) / perMetre - SPEED) < 1e-6);
  shell.dispose();
});
test("the line does not end in sight: toward both ends the water's own colour covers it more and more", () => {
  const { find } = build(), sea = find("sea"), s = find("sleepers"), box = new T.Box3(), m = new T.Matrix4(); sea.updateMatrixWorld(true);
  for (const i of [0, s.count - 1]) { s.getMatrixAt(i, m); box.expandByPoint(new T.Vector3().setFromMatrixPosition(m).applyMatrix4(s.matrixWorld)); }
  const ends = []; sea.traverse((o) => { if (o.name === "line end") ends.push(o); }); assert.equal(ends.length, 2);
  const left = new T.Box3().setFromObject(ends[0]), right = new T.Box3().setFromObject(ends[1]);
  assert.ok(left.min.x < box.min.x - 2 && right.max.x > box.max.x + 2, "past the last sleeper"); assert.ok(left.max.x < -20 && right.min.x > 60, "clear of the longest train");
  for (const [e, dark] of [[ends[0], "min"], [ends[1], "max"]]) {
    const P = e.geometry.attributes.position, A = e.geometry.attributes.color, b = new T.Box3().setFromBufferAttribute(P); assert.equal(A.itemSize, 4);
    for (let i = 0; i < P.count; i++) { const x = P.getX(i); if (x === b[dark].x) assert.equal(A.getW(i), 1); if (x === b[dark === "min" ? "max" : "min"].x) assert.equal(A.getW(i), 0); }
    assert.ok(e.position.y < WATER && e.position.y > -1.4, "between the rails and the water");
  }
});
test("the mirror's picture starts with an empty depth, whatever was drawn just before", () => {
  const { find } = build(), water = find("water"), did = [], cam = new T.PerspectiveCamera(30, 2, 0.5, 800); cam.position.set(10, 12, 20); cam.updateMatrixWorld();
  const r = { getDrawingBufferSize: (v) => v.set(64, 32), getRenderTarget: () => null, setRenderTarget() {}, getClearAlpha: () => 1, getClearColor() {}, setClearColor() {}, shadowMap: {}, state: { buffers: { depth: { setMask: (on) => did.push(`mask ${on}`) } } }, clear: () => did.push("clear"), render: () => did.push("render", find("night stars").material.size) };
  water.onBeforeRender(r, new T.Scene(), cam); assert.deepEqual(did, ["mask true", "clear", "render", 1.2], "a picture half as large: stars half as many pixels"); assert.equal(find("night stars").material.size, 2.4);
});
test("stars stand in the night sky, above the horizon and far behind the torii; not by day or dusk, nor behind rain, snow or fog", () => {
  const { shell, find } = build(), stars = find("night stars"), was = clock; assert.ok(stars?.isPoints);
  const seen = (h, m = 0) => { clock = [h, m]; run(shell, 0.1); return stars.visible ? stars.material.opacity : 0; };
  assert.equal(seen(23), 1); assert.equal(seen(12), 0); assert.equal(seen(17, 50), 0); const p = stars.geometry.attributes.position; assert.ok(p.count >= 400);
  for (let i = 0; i < p.count; i++) assert.ok(p.getY(i) > 5 && Math.hypot(p.getX(i), p.getY(i), p.getZ(i)) > 450);
  for (const w of [{ kind: "rain", fog: null }, { kind: "snow", fog: null }, { kind: "clear", fog: "heavy" }]) { shell.setWeather(w); run(shell, 40); assert.ok(seen(23) < 0.35, JSON.stringify(w)); }
  clock = was; shell.dispose();
});
