// The sea train's tables, salons and signs, and the paper figures.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { plan } from "../renderer/layout.js";
import { LightRegistry, Fader } from "../renderer/scene/style.js";
import { three } from "../../tools/theme-kit/rules.mjs";

const T = await three(), texts = [], make = globalThis.document.createElement;
globalThis.document.createElement = (...a) => { const c = make(...a), get = c.getContext?.bind(c); if (get) c.getContext = (...b) => { const g = get(...b); return new Proxy(g, { get: (t, k) => (k === "fillText" ? (s) => { texts.push(String(s)); } : t[k]), set: (t, k, v) => { t[k] = v; return true; } }); }; return c; };
const { default: train } = await import("../renderer/themes/train/index.js");

function start(sizes, more = {}, talk = []) {
  const rooms = sizes.map((_, i) => ({ id: `r${i}`, name: `space${i}`, machine: null, ...more.rooms?.[i] })), people = sizes.flatMap((n, i) => Array.from({ length: n }, (_, j) => ({ address: `r${i}-${j}`, room: `r${i}`, state: "idle", parent: null, ...more.people?.[`r${i}-${j}`] })));
  const groups = talk.map((members, i) => ({ id: `g${i}`, name: `talk${i}`, last: i, members })), p = plan(rooms, people, null, { theme: train, groups }), scene = new T.Scene(), ctx = { scene, lights: new LightRegistry(), fader: new Fader(), weather: { name: "day", roofs: [] }, look: train.look };
  const desks = train.buildDesks(ctx, p, { detail: 3 }), out = desks.setState(p, people); scene.updateMatrixWorld(true); return { rooms, people, p, scene, desks, out };
}
const all = (scene, name) => { const l = []; scene.traverse((o) => { if (o.name === name) l.push(o); }); return l; };
const states = (scene) => Object.fromEntries(all(scene, "screen").map((o) => [`${o.userData.zone}:${o.userData.slot}`, o.material.name]));
const down = (x, z) => new T.Raycaster(new T.Vector3(x, 9, z), new T.Vector3(0, -1, 0));

test("a screen shows the state; free, unknown and offline ones are dark; a state is no reason to build", () => {
  const { p, scene, desks, people } = start([5], { people: { "r0-0": { state: "working" }, "r0-1": { state: "blocked" }, "r0-2": { state: "done" }, "r0-4": { state: "whatever" } } }), slot = (a) => `r0:${p.seats[a].slot}`, s = states(scene);
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => s[slot(`r0-${i}`)]), ["working", "blocked", "done", "idle", "idle"]); assert.equal(Object.values(s).filter((x) => x === "off").length, p.zones.r0.desks - 5);
  assert.deepEqual(desks.setState(p, people.map((x) => ({ ...x, state: "done" }))), { built: [], removed: [] }); assert.equal(states(scene)[slot("r0-0")], "done");
  desks.setState(p, people.slice(1)); assert.equal(states(scene)[slot("r0-0")], "off"); desks.setState({ ...p, zones: { r0: { ...p.zones.r0, online: false } } }, people); assert.ok(Object.values(states(scene)).every((x) => x === "off"));
});
test("a terminal's robot has a crate and no bench; the bench comes back with an agent", () => {
  const { p, scene, desks, people } = start([3], { people: { "r0-1": { kind: "terminal" } } }), at = p.seats["r0-1"].chair, seat = () => { scene.updateMatrixWorld(true); const h = new T.Raycaster(new T.Vector3(at[0] - 0.2, 9, at[1]), new T.Vector3(0, -1, 0)); return h.intersectObjects([scene], true).filter((x) => x.object.material.visible !== false).map((x) => x.point.y); };
  assert.equal(all(scene, "stand").length, 1); assert.deepEqual([all(scene, "stand")[0].position.x, all(scene, "stand")[0].position.z], at); assert.ok(!seat().some((y) => Math.abs(y - 0.5) < 0.02)); desks.setState(p, people.map((x) => ({ ...x, kind: "claude" }))); assert.equal(all(scene, "stand").length, 0); assert.ok(seat().some((y) => Math.abs(y - 0.5) < 0.02));
});
test("signs say the name and how many agents, for a group who is there; clicks on sign, computer and salon", () => {
  texts.length = 0; const { p, desks, people } = start([4, 2], { people: { "r0-3": { kind: "terminal" } } }, [["r0-0", "r1-0", "gone"]]); for (const s of ["space0", "3", "space1", "2", "talk0"]) assert.ok(texts.includes(s), `${s}: ${texts}`);
  for (const id of ["r0", "r1"]) { const s = p.zones[id].sign.pos; assert.equal(desks.pickSign(down(...s)).room, id); assert.equal(desks.outline({ sign: id }).length, 8); }
  const g = p.groups.g0; assert.equal(desks.pickGroup(down(...g.sign.pos)).group, "g0"); assert.equal(desks.pickGroup(down((g.tables[0].x0 + g.tables[0].x1) / 2, p.center.z - 1.25)).group, "g0"); assert.equal(desks.outline({ group: "g0" }).length, 8);
  const c = desks.outline({ computer: "r0-0" }); assert.equal(c.length, 8); const mid = c.reduce((a, q) => [a[0] + q.x / 8, a[1] + q.z / 8], [0, 0]); assert.equal(desks.pickScreen(down(...mid)).address, "r0-0"); assert.equal(desks.outline({ computer: "nobody" }), null);
  texts.length = 0; desks.setState({ ...p, zones: { ...p.zones, r1: { ...p.zones.r1, name: "renamed" } } }, people); assert.deepEqual([...new Set(texts)].sort(), ["2", "renamed"], "nothing else is drawn");
});
test("only what changed is built anew; what stands in a free end gives way; nothing is left behind", () => {
  const { rooms, people, p, scene, desks, out } = start([4, 2], {}, [["r0-0", "r1-0"]]); assert.deepEqual(out.built.sort(), ["r0", "r1"]); assert.ok(all(scene, "decor").length);
  const more = [...people, { address: "r1-2", room: "r1", state: "idle", parent: null }], q = plan(rooms, more, p, { theme: train, groups: [{ id: "g0", name: "talk0", last: 0, members: ["r0-0", "r1-0"] }] }); assert.deepEqual(desks.setState(q, more), { built: ["r1"], removed: ["r1"] });
  desks.setState({ ...q, groups: {}, own: { ...q.own, decor: [] } }, more); assert.equal(all(scene, "decor").length, 0); assert.equal(desks.desks, q.zones.r0.desks + q.zones.r1.desks); desks.dispose(); assert.equal(scene.children.length, 0); assert.equal(desks.desks, 0);
});
test("a paper figure that is done is over the wall before it leaves the train, then it goes far out and gets small", () => {
  const scene = new T.Scene(), b = train.buildBuddies({ scene }), at = (working, failed = 0) => [{ address: "a", chair: [0, -2.1], stand: [0.2, -2.1], facing: Math.PI / 2, seatY: 0.5, working, failed }], m = () => all(scene, "buddy")[0], e = (i = 0) => m().instanceMatrix.array.slice(i * 16, i * 16 + 16);
  let t = 0; const step = () => b.update(0.05, t += 0.05); b.set(at(5)); for (let i = 0; i < 40; i++) step(); for (let i = 0; i < 5; i++) assert.ok(e(i)[13] > 1.4 && e(i)[14] > -2.7 && (e(i)[12] < -0.3 || e(i)[13] > 2.2) && (e(i)[13] < 2.65 || e(i)[14] > -2.15), `behind or over the person, inside, off the eaves: ${e(i).slice(12, 15)}`);
  const size = Math.hypot(...e().slice(0, 3)); b.set([]); let far = 0, last = size; for (let i = 0; i < 70 && m().count; i++) { step(); for (let j = 0; j < m().count; j++) { const [, y, z] = e(j).slice(12, 15); if (z < -2.7) assert.ok(y > 3.3, `through the wall at ${y}`); if (y > 2.6 && y < 3.3) assert.ok(z > -2.1, `into the ceiling at ${z}`); far = Math.min(far, z); last = Math.hypot(...e(j).slice(0, 3)); } }
  assert.equal(m().count, 0, "gone within three seconds and a half"); assert.ok(far < -7 && last < size * 0.25);
  b.set(at(0, 1)); step(); const [r, g, u] = m().instanceColor.array; assert.ok(r > 2 * g && r > 2 * u); b.dispose();
});
test("a computer has one screen, toward its person, at tables with people on one side too", () => {
  for (const n of [1, 2, 4]) { const { scene, desks } = start([n]); assert.equal(all(scene, "screen back").length, 0); assert.ok(all(scene, "screen").length > 0); desks.dispose(); }
});
