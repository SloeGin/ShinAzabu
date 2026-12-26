// The spaceship's workstations: tablets and what they show, chairs and crates, signs, and how little is rebuilt.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { plan } from "../renderer/layout.js";
import { LightRegistry, Fader } from "../renderer/scene/style.js";

const code = await readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8");
new Function("window", "self", code + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
const T = globalThis.THREE, texts = [];
globalThis.document = { createElement: () => { const c = { width: 0, height: 0 }; const g = new Proxy({}, { get: (t, k) => (k in t ? t[k] : String(k).startsWith("create") ? () => ({ addColorStop() {} }) : k === "measureText" ? (s) => ({ width: String(s).length * 30 }) : k === "fillText" ? (s) => { texts.push(String(s)); } : k === "canvas" ? c : () => {}), set: (t, k, v) => { t[k] = v; return true; } }); c.getContext = () => g; return c; } };
const { default: ship } = await import("../renderer/themes/ship/index.js");

const crew = (sizes, more = {}) => ({ rooms: sizes.map((_, i) => ({ id: `r${i}`, name: `space${i}`, machine: null, ...more.rooms?.[i] })), people: sizes.flatMap((n, i) => Array.from({ length: n }, (_, j) => ({ address: `r${i}-${j}`, room: `r${i}`, parent: null, state: "idle", kind: "claude", ...more.people?.[`r${i}-${j}`] }))) });
function start(sizes, more) {
  const c = crew(sizes, more), p = plan(c.rooms, c.people, null, { theme: ship }), scene = new T.Scene(), ctx = { scene, lights: new LightRegistry(), fader: new Fader(), weather: { name: "cabin", roofs: [] }, look: ship.look };
  const desks = ship.buildDesks(ctx, p, { detail: 3 }); desks.setState(p, c.people); scene.updateMatrixWorld(true); return { ...c, p, scene, desks };
}
/** Instances by object name → [{ x, y, z, up }] (up: the plane's normal). */
function instances(scene, name) {
  const out = []; scene.traverse((o) => { if (!o.isInstancedMesh || o.name !== name) return; const m = new T.Matrix4(); for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); const v = new T.Vector3().setFromMatrixPosition(m); out.push({ x: v.x, y: v.y, z: v.z, up: new T.Vector3(0, 1, 0).transformDirection(m) }); } }); return out;
}
const near = (list, [x, z], r = 0.12) => list.filter((q) => Math.hypot(q.x - x, q.z - z) < r);
const down = (x, z) => new T.Raycaster(new T.Vector3(x, 9, z), new T.Vector3(0, -1, 0));

test("tablets lie at 25°, their low edge toward the person", () => {
  const { p, scene } = start([2, 4]), faces = instances(scene, "tablet idle"); assert.equal(faces.length, 6);
  for (const z of Object.values(p.zones)) for (const d of z.deskList) {
    const [f] = near(faces, d.pos); assert.ok(f, `${z.id}:${d.slot}`); assert.ok(Math.abs(Math.acos(f.up.y) * 180 / Math.PI - 25) < 0.01);
    assert.equal(Math.sign(f.up.z), Math.sign(d.chair[1] - d.pos[1]), "it leans to the person");
  }
});
test("a tablet shows the state; free, unknown and offline ones are dark", () => {
  const { p, scene, desks, people } = start([5], { people: { "r0-0": { state: "working" }, "r0-1": { state: "blocked" }, "r0-2": { state: "done" }, "r0-4": { state: "whatever" } } });
  const shown = (a) => ["off", "idle", "working", "blocked", "done"].filter((k) => near(instances(scene, `tablet ${k}`), p.seats[a].desk).length);
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => shown(`r0-${i}`)), [["working"], ["blocked"], ["done"], ["idle"], ["idle"]]);
  assert.equal(near(instances(scene, "tablet off"), p.zones.r0.deskList[5].pos).length, 1, "the free desk");
  assert.equal(instances(scene, "tablet lines").length, 1, "moving lines only where somebody works");
  desks.setState(p, people.filter((x) => x.address !== "r0-1")); assert.deepEqual(shown("r0-1"), ["off"], "nobody known there");
  const off = { ...p, zones: { r0: { ...p.zones.r0, online: false } } }; desks.setState(off, people); assert.equal(instances(scene, "tablet off").length, 6); assert.equal(instances(scene, "tablet lines").length, 0);
});
test("lines move while somebody works", () => {
  const { scene, desks } = start([1], { people: { "r0-0": { state: "working" } } }); let map = null; scene.traverse((o) => { if (o.name === "tablet lines") map = o.material.map; });
  const y = map.offset.y; desks.update(0.5, 0.5); assert.notEqual(map.offset.y, y);
});
test("a terminal stands on its crate, with no chair; an agent who takes the desk gets the chair back", () => {
  const { p, scene, desks, people } = start([3], { people: { "r0-1": { kind: "terminal" } } }), at = p.seats["r0-1"].chair;
  const stands = () => { const l = []; scene.traverse((o) => { if (o.name === "stand") l.push([o.position.x, o.position.z]); }); return l; };
  assert.equal(instances(scene, "chair seat").length, 3); assert.equal(near(instances(scene, "chair seat"), at).length, 0); assert.deepEqual(stands(), [at]);
  desks.setState(p, people.map((x) => ({ ...x, kind: "claude" }))); assert.equal(near(instances(scene, "chair seat"), at).length, 1); assert.deepEqual(stands(), []);
});
test("the chair's seat is where people sit", () => {
  const { p, scene } = start([2]); for (const d of p.zones.r0.deskList) { const [c] = near(instances(scene, "chair seat"), d.chair); assert.ok(c); }
  let top = 0; scene.updateMatrixWorld(true); scene.traverse((o) => { if (o.name === "chair seat") { o.geometry.computeBoundingBox(); top = o.geometry.boundingBox.max.y; } }); assert.ok(Math.abs(top - 0.49) < 0.005, String(top));
});
test("signs: 0.6 m or higher, easy to hit, and in front of nobody's face", () => {
  const { p, scene, desks } = start([2, 8, 1, 3]), eye = new T.Vector3(...p.scale.home.position);
  for (const z of Object.values(p.zones)) {
    const box = desks.outline({ sign: z.id }), ys = box.map((q) => q.y), xs = box.map((q) => q.x), zs = box.map((q) => q.z); assert.equal(box.length, 8); assert.ok(Math.max(...ys) >= 0.6 * Math.cos(0.48) && Math.min(...ys) >= 0);
    const mid = (Math.min(...zs) + Math.max(...zs)) / 2; for (const x of [Math.min(...xs) - 0.18, Math.max(...xs) + 0.18, z.sign.pos[0]]) assert.equal(desks.pickSign(down(x, mid))?.room, z.id);
    assert.equal(desks.pickSign(down(z.deskList[0].chair[0], z.deskList[0].chair[1])), null);
  }
  const hidden = []; for (const [who, s] of Object.entries(p.seats)) { const face = new T.Vector3(s.pos[0], 1.05, s.pos[1]), d = face.clone().sub(eye), ray = new T.Raycaster(eye, d.clone().normalize(), 0, d.length() - 0.05); if (desks.pickSign(ray)) hidden.push(who); }
  assert.deepEqual(hidden, []); void scene;
});
test("a sign says how many agents and which space; a new count or name is drawn, nothing else is", () => {
  texts.length = 0; const { p, desks, people } = start([2, 2]); assert.ok(texts.includes("space0") && texts.includes("space1") && texts.includes("2"));
  texts.length = 0; const q = { ...p, seats: Object.fromEntries(Object.entries(p.seats).filter(([a]) => a !== "r0-1")) }; desks.setState(q, people.filter((x) => x.address !== "r0-1")); assert.deepEqual([...new Set(texts)].sort(), ["1", "space0"]);
  texts.length = 0; desks.setState({ ...q, zones: { ...q.zones, r1: { ...q.zones.r1, name: "renamed" } } }, people); assert.ok(texts.includes("renamed"));
});
test("a sign counts agents, not terminals nor people nobody knows", () => {
  texts.length = 0; const { p, desks, people } = start([4], { people: { "r0-1": { kind: "terminal" }, "r0-3": { kind: "terminal" } } }); assert.ok(texts.includes("2") && !texts.includes("4"), texts.join());
  texts.length = 0; desks.setState(p, people.map((x) => ({ ...x, kind: "claude" }))); assert.ok(texts.includes("4"), "a terminal became an agent"); texts.length = 0; desks.setState(p, people.slice(0, 1)); assert.ok(texts.includes("1"));
});
test("clicks on a tablet name its person; free desks do not answer", () => {
  const { p, desks } = start([3]); const s = p.seats["r0-2"]; assert.equal(desks.pickScreen(down(...s.desk)).address, "r0-2"); assert.equal(desks.pickScreen(down(...p.zones.r0.deskList[3].pos)), null);
  const box = desks.outline({ computer: "r0-2" }); assert.equal(box.length, 8); assert.ok(box.every((c) => Math.hypot(c.x - s.desk[0], c.z - s.desk[1]) < 1.1)); assert.equal(desks.outline({ computer: "nobody" }), null); assert.equal(desks.outline({ sign: "nowhere" }), null);
});
test("only a space that changed is rebuilt; states, names and people are not a reason", () => {
  const { p, desks, rooms, people } = start([2, 2, 2]), more = [...people, { address: "new", room: "r1", state: "idle", kind: "claude", parent: null }], q = plan(rooms, more, p, { theme: ship });
  assert.deepEqual(desks.setState(p, people.map((x) => ({ ...x, state: "working" }))).built, []);
  const r = desks.setState(q, more); assert.deepEqual([r.built, r.removed], [["r1"], ["r1"]]); assert.equal(desks.desks, 8);
  const less = plan(rooms.slice(1), more.filter((x) => x.room !== "r0"), q, { theme: ship }); assert.deepEqual(desks.setState(less, more).removed, ["r0"]);
  assert.equal(desks.setState(less, more, { force: true }).built.length, 2);
});
test("an offline space is dimmed as a whole, and only that one", () => {
  const { p, scene, desks, people } = start([2, 2]), light = (id) => { const l = []; scene.getObjectByName(`space ${id}`).traverse((o) => { if (o.isMesh && !o.userData.outline && o.material.visible && !o.material.map) l.push(o.material.color.r + o.material.color.g + o.material.color.b); }); return l.reduce((a, b) => a + b, 0) / l.length; };
  const a = light("r0"), b = light("r1"); desks.setState({ ...p, zones: { ...p.zones, r0: { ...p.zones.r0, online: false } } }, people); assert.ok(light("r0") < a * 0.75); assert.equal(light("r1"), b);
  desks.setState(p, people); assert.equal(light("r0"), a);
});
test("a full page of desks is few draw calls, and everything is given back", () => {
  const { p, scene, desks } = start(Array(12).fill(8)); assert.ok(desks.desks >= 80, String(desks.desks)); let n = 0; scene.traverse((o) => { if ((o.isMesh || o.isSprite) && o.material.visible !== false && !(o.isInstancedMesh && !o.count)) n++; }); assert.ok(n < 140, `${n} for ${Object.keys(p.zones).length} spaces`);
  desks.dispose(); assert.equal(scene.children.length, 0); assert.deepEqual(desks.setState(p, []), { built: [], removed: [] });
});
test("every chair's seat has its space's colour, with a buffer as long as the layer", () => {
  const { p, scene } = start([3, 3]); let seat = null; scene.traverse((o) => { if (o.name === "chair seat") seat = o; });
  assert.ok(seat.instanceColor.count >= seat.count, `${seat.instanceColor.count} colours for ${seat.count} chairs`);
  const m = new T.Matrix4(), c = new T.Color(), by = {}; for (let i = 0; i < seat.count; i++) { seat.getMatrixAt(i, m); seat.getColorAt(i, c); const x = m.elements[12], z = m.elements[14], id = Object.values(p.zones).find((q) => x > q.rect.x0 && x < q.rect.x1 && z > q.rect.z0 && z < q.rect.z1).id; (by[id] ??= new Set()).add(c.getHex()); }
  assert.deepEqual(Object.values(by).map((s) => s.size), [1, 1]); assert.notDeepEqual([...by.r0], [...by.r1]);
});
