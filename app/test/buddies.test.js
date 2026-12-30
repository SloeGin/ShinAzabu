// Working buddies: helpers a person has at work. The source says how many work and failed, the theme draws them.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { three } from "../../tools/theme-kit/rules.mjs";
import * as pure from "../renderer/buddies.js";
import { buddiesOf, drawnBuddies, helped } from "../renderer/buddies.js";
import { gathered } from "../renderer/groups.js";
import { forFrame, fromFrame, knownOf } from "../renderer/frame/protocol.js";
import { THEMES } from "../renderer/themes/index.js";
import { buddyLayer } from "../renderer/scene/buddies.js";
import { botsWorld, buddiesAt } from "../renderer/fakeworld.js";
import { serveScene } from "../themeproto.js";
const T = await three();
const seat = (x = 0, facing = 0) => ({ pos: [x, 0], chair: [x, 0], stand: [x + 0.6, 0], desk: [x, 1], facing, seatY: 0.5 });
const planOf = (...who) => ({ seats: Object.fromEntries(who.map((a, i) => [a, seat(i * 3)])) });

test("buddiesOf: two whole numbers, or nobody; odd values do no harm", () => {
  assert.deepEqual(buddiesOf({ buddies: { working: 3, failed: 1 } }), { working: 3, failed: 1 });
  assert.deepEqual(buddiesOf({ buddies: { working: 2 } }), { working: 2, failed: 0 });
  for (const b of [undefined, null, 3, "x", {}, { working: 0, failed: 0 }, { working: -2 }, { working: NaN, failed: "4" }]) assert.equal(buddiesOf({ buddies: b }), null, JSON.stringify(b));
  assert.deepEqual(buddiesOf({ buddies: { working: 2.7, failed: 1e9 } }), { working: 2, failed: 999 }); assert.equal(buddiesOf(null), null);
  assert.equal(helped({ buddies: { working: 1 } }), true); assert.equal(helped({ buddies: { failed: 2 } }), false, "only failed ones: nobody is at work");
});
test("drawnBuddies: each one up to `most`, then a number; failed ones are always seen", () => {
  assert.deepEqual(drawnBuddies({ working: 2, failed: 1 }, 6), { failed: 1, working: 2, number: null });
  assert.deepEqual(drawnBuddies({ working: 6, failed: 0 }, 6), { failed: 0, working: 6, number: null });
  assert.deepEqual(drawnBuddies({ working: 23, failed: 0 }, 6), { failed: 0, working: 6, number: 23 });
  assert.deepEqual(drawnBuddies({ working: 20, failed: 2 }, 6), { failed: 2, working: 4, number: 22 });
  assert.deepEqual(drawnBuddies({ working: 1, failed: 20 }, 6), { failed: 5, working: 1, number: 21 }, "one that works is seen too");
  assert.deepEqual(drawnBuddies({ working: 0, failed: 9 }, 6), { failed: 6, working: 0, number: 9 });
});
test("somebody whose buddies work is not called to a group's place", () => {
  const w = { groups: [{ id: "g", members: ["a", "b"] }], people: [{ address: "a", state: "idle", buddies: { working: 2, failed: 0 } }, { address: "b", state: "idle", buddies: { working: 0, failed: 1 } }] };
  assert.deepEqual(gathered(w, "g").people.map((p) => p.at), [null, "g"]);
});
test("into the frame of an imported theme go the two numbers, nothing else", async () => {
  const f = forFrame({ people: [{ address: "a", room: "r", buddies: { working: 3, failed: 1, names: ["hush"] } }, { address: "b", room: "r", buddies: "x" }] });
  assert.deepEqual(f.people[0].buddies, { working: 3, failed: 1 }); assert.ok(!("buddies" in f.people[1])); assert.ok(!JSON.stringify(f).includes("hush"));
  const r = await serveScene({ files: () => new Map(), root: new URL("../renderer", import.meta.url).pathname })({ url: `shinazabu-scene://${"a".repeat(64)}/buddies.js`, method: "GET" }); assert.equal(r.status, 200);
});
test("the scene tells the theme who has buddies and a desk, only when it changed", () => {
  const told = [], theme = { buildBuddies: () => ({ set: (l) => told.push(l), update() {}, dispose() {} }) }, layer = buddyLayer({ scene: new T.Scene() }, theme);
  const p = planOf("a", "b"), people = [{ address: "a", buddies: { working: 3 } }, { address: "b" }, { address: "elsewhere", buddies: { working: 4 } }];
  layer.sync(p, people); layer.sync(p, people.map((x) => ({ ...x, state: "working" })));
  assert.equal(told.length, 1); assert.deepEqual(told[0], [{ address: "a", working: 3, failed: 0, chair: [0, 0], stand: [0.6, 0], facing: 0, seatY: 0.5 }]);
  layer.sync(p, [{ address: "a", buddies: { working: 2, failed: 1 } }]); assert.equal(told.length, 2); layer.sync(p, []); assert.deepEqual(told[2], []);
  layer.dispose();
});
test("a theme without its own picture, or whose picture fails, gets a number", () => {
  const { error } = console; console.error = () => {};
  try {
    for (const theme of [{}, { buildBuddies() { throw new Error("no"); } }, { buildBuddies: () => ({ set() { throw new Error("no"); }, update() {}, dispose() {} }) }]) {
      const scene = new T.Scene(), layer = buddyLayer({ scene }, theme); let n = 0;
      layer.sync(planOf("a", "b"), [{ address: "a", buddies: { working: 23 } }, { address: "b", buddies: { working: 1, failed: 1 } }]); layer.update(0.1, 0.1);
      scene.traverse((o) => { if (o.isSprite) n++; }); assert.equal(n, 2); layer.dispose(); assert.equal(scene.children.length, 0);
    }
  } finally { console.error = error; }
});
const seen = (scene) => { let n = 0; scene.traverse((o) => { if (o.isInstancedMesh && o.name === "buddy") n += o.count; }); return n; };
for (const id of ["azabu", "ship", "train"]) test(`${id}: one for each, a number past the most, and they leave when done`, () => {
  const scene = new T.Scene(), b = THEMES[id].buildBuddies({ scene }), at = (working, failed = 0) => [{ address: "a", chair: [0, 0], stand: [0.6, 0], facing: 0, seatY: 0.5, working, failed }], run = (s) => { for (let i = 0; i < s * 20; i++) b.update(0.05, i * 0.05); };
  const numbers = () => { let n = 0; scene.traverse((o) => { if (o.isSprite && o.visible) n++; }); return n; };
  b.set(at(3)); run(2); assert.equal(seen(scene), 3); assert.equal(numbers(), 0);
  b.set(at(23)); run(2); const many = seen(scene); assert.ok(many >= 4 && many <= 6, String(many)); assert.equal(numbers(), 1);
  b.set(at(2)); b.update(0.05, 0); assert.ok(seen(scene) > 2, "the others are still leaving"); run(8); assert.equal(seen(scene), 2); assert.equal(numbers(), 0);
  b.set([]); run(8); assert.equal(seen(scene), 0); b.dispose(); assert.equal(scene.children.length, 0);
});
for (const id of ["azabu", "ship", "train"]) test(`${id}: every one has a colour, a failed one another, also when there are suddenly many`, () => {
  const scene = new T.Scene(), b = THEMES[id].buildBuddies({ scene }), at = (n, working, failed) => Array.from({ length: n }, (_, i) => ({ address: `p${i}`, chair: [i, 0], stand: [i + 0.6, 0], facing: 0, seatY: 0.5, working, failed }));
  const colours = () => { let m; scene.traverse((o) => { if (o.name === "buddy") m = o; }); return Array.from({ length: m.count }, (_, i) => [...m.instanceColor.array.slice(i * 3, i * 3 + 3)].join()); };
  b.set(at(1, 2, 0)); b.update(0.1, 0); const fine = colours(); b.set(at(20, 2, 1)); b.update(0.1, 0.1); const all = colours();
  assert.equal(all.length, 60); for (const c of all) assert.ok(c !== "0,0,0" && c !== "1,1,1" && c.length > 3, c);
  assert.equal(all.filter((c) => !fine.includes(c)).length >= 20, true); b.dispose();
});
test("azabu: the balloons keep off the side where the person stands to wave", () => {
  for (const side of [-1, 1]) for (const n of [6, 23]) {
    const scene = new T.Scene(), b = THEMES.azabu.buildBuddies({ scene }); b.set([{ address: "a", chair: [0, 0], stand: [side * 0.6, 0], facing: 0, seatY: 0.5, working: n, failed: 1 }]);
    for (let i = 0; i < 60; i++) b.update(0.05, i * 0.05);
    let m; scene.traverse((o) => { if (o.name === "buddy") m = o; });
    for (let i = 0; i < m.count; i++) { const x = m.instanceMatrix.array[i * 16 + 12] * side; assert.ok(x < 0.1, `stands at ${side}, ${n}: one at ${x}`); }
    b.dispose();
  }
});
test("ship: waves spread below each drone and fade, and carry one that leaves", () => {
  const scene = new T.Scene(), b = THEMES.ship.buildBuddies({ scene }), at = (working) => [{ address: "a", chair: [0, 0], stand: [0.6, 0], facing: 0, seatY: 0.5, working, failed: 0 }];
  b.set(at(1)); for (let i = 0; i < 40; i++) b.update(0.05, i * 0.05);
  const of = (name) => { const l = []; scene.traverse((o) => { if (o.name === name) l.push(o); }); return l; }, waves = of("wave"); assert.ok(waves.length >= 2);
  const y = (m) => m.instanceMatrix.array[13], size = (m) => Math.hypot(...m.instanceMatrix.array.slice(0, 3)), strong = (m) => m.instanceColor.array[0];
  const seen = []; for (let i = 0; i < 80; i++) { b.update(0.05, 2 + i * 0.05); assert.ok(y(waves[0]) < y(of("buddy")[0])); seen.push([size(waves[0]), strong(waves[0])]); }
  const small = seen.reduce((a, x) => (x[0] < a[0] ? x : a)), large = seen.reduce((a, x) => (x[0] > a[0] ? x : a));
  assert.ok(large[0] > small[0] * 1.8, "they spread"); assert.ok(large[1] < 0.15 && Math.max(...seen.map((x) => x[1])) > 0.5, "and fade as they do");
  b.set(at(0)); const up = y(of("buddy")[0]); let most = 0; for (let i = 0; i < 30; i++) { b.update(0.05, 6 + i * 0.05); most = Math.max(most, ...waves.map(strong)); assert.ok(waves.some((m) => strong(m) > 0.3), "it rises on them"); }
  assert.ok(y(of("buddy")[0]) > up + 0.5); assert.ok(most > 0.6); b.dispose();
});
test("ship: a failed one is red, body and waves", () => {
  const scene = new T.Scene(), b = THEMES.ship.buildBuddies({ scene }); b.set([{ address: "a", chair: [0, 0], stand: [0.6, 0], facing: 0, seatY: 0.5, working: 0, failed: 1 }]); b.update(0.1, 0);
  scene.traverse((o) => { if (o.name === "buddy") { const [r, g, u] = o.instanceColor.array; assert.ok(r > 2 * g && r > 2 * u, [r, g, u].join()); } if (o.name === "wave") assert.equal(o.instanceColor.array[1], 1); }); b.dispose();
});
test("azabu: a balloon that is let go rises, bursts, and its scraps fall", () => {
  const scene = new T.Scene(), b = THEMES.azabu.buildBuddies({ scene }), of = (name) => { const l = []; scene.traverse((o) => { if (o.name === name) l.push(o); }); return l; }, m = (o) => o.instanceMatrix.array, size = (o) => Math.hypot(m(o)[0], m(o)[1], m(o)[2]);
  b.set([{ address: "a", chair: [0, 0], stand: [0.6, 0], facing: 0, seatY: 0.5, working: 1, failed: 0 }]); let t = 0; const step = () => b.update(0.05, t += 0.05); for (let i = 0; i < 40; i++) step();
  const body = of("buddy")[0], scraps = of("scrap"), start = m(body)[13]; assert.ok(scraps.length >= 5); for (const s of scraps) assert.equal(size(s), 0, "no scraps yet");
  b.set([]); let top = start, i = 0; for (; i < 100 && size(body) > 0; i++) { top = m(body)[13]; step(); for (const s of scraps) if (size(body) > 0) assert.equal(size(s), 0); }
  assert.ok(i > 30 && i < 80, `bursts after ${i * 0.05} s`); assert.ok(top > start + 1); assert.ok(size(scraps[0]) > 0, "scraps");
  const spread = () => Math.max(...scraps.map((s) => m(s)[12])) - Math.min(...scraps.map((s) => m(s)[12])), w = spread(), h = m(scraps[0])[13]; for (let k = 0; k < 12; k++) step();
  assert.ok(spread() > w * 1.3, "apart"); assert.ok(m(scraps[0])[13] < h, "down"); for (let k = 0; k < 60; k++) step(); assert.equal(body.count, 0); b.dispose();
});
test("the made-up bots' buddies come and go by themselves", () => {
  let w = botsWorld(); const seen = new Map(w.people.map((p) => [p.address, new Set()])), before = JSON.stringify(w);
  const first = w; for (let i = 0; i < 30; i++) { w = buddiesAt(w, i); for (const p of w.people) seen.get(p.address).add(JSON.stringify(p.buddies)); }
  assert.equal(JSON.stringify(first), before, "the world itself is left as it is");
  for (const a of ["b-lead", "b-test", "b-notes", "b-research"]) assert.ok(seen.get(a).size >= 3, a); assert.deepEqual([...seen.get("b-writer")], [undefined]);
  assert.deepEqual(buddiesAt(first, 0), first, "it begins as it is");
});
for (const id of ["azabu", "ship", "train"]) test(`${id}: also with a number some are seen leaving when some are done, and only then`, () => {
  const scene = new T.Scene(), b = THEMES[id].buildBuddies({ scene }), set = (working, failed = 0) => b.set([{ address: "a", chair: [0, 0], stand: [0.6, 0], facing: 0, seatY: 0.5, working, failed }]), run = (s) => { for (let i = 0; i < s * 20; i++) b.update(0.05, i * 0.05); };
  set(23); run(2); const all = seen(scene); set(22); run(0.1); assert.equal(seen(scene), all + 1, "one leaves, one takes its place"); run(6); assert.equal(seen(scene), all);
  set(12); run(0.1); assert.equal(seen(scene), all + 2, "two at most"); run(6); set(20); run(0.1); assert.equal(seen(scene), all, "more: nobody leaves"); set(19, 1); run(0.1); assert.equal(seen(scene), all, "one failed: nobody leaves");
  b.dispose();
});
test("ship: a thin line from the head to each cylinder; it follows the head, is cut when one fails and gone when one leaves", () => {
  const scene = new T.Scene(), b = THEMES.ship.buildBuddies({ scene }), set = (working, failed = 0) => b.set([{ address: "a", chair: [0, 0], stand: [0.6, 0], facing: 0, seatY: 0.5, working, failed }]);
  let head = { x: 0, y: 1.6, z: 0 }; const run = (s) => { for (let i = 0; i < s * 20; i++) b.update(0.05, i * 0.05, () => head); };
  const line = () => { let m; scene.traverse((o) => { if (o.name === "string") m = o; }); return m; }, start = (i = 0) => { const e = line().instanceMatrix.array.slice(i * 16, i * 16 + 16); return [12, 13, 14].map((k) => e[k] - e[k - 8] / 2); }, long = (i) => Math.hypot(...line().instanceMatrix.array.slice(i * 16 + 4, i * 16 + 7));
  const near = (p, q) => assert.ok(Math.hypot(p[0] - q.x, p[1] - q.y, p[2] - q.z) < 0.08, `${p} is not at ${JSON.stringify(q)}`);
  set(2); run(2); near(start(0), head); near(start(1), head);
  head = { x: 0.6, y: 1.95, z: 0 }; run(2); near(start(0), head);
  head = { x: 9, y: 1.9, z: 9 }; run(1); assert.equal(long(0), 0, "far from the desk: none"); head = null; run(1); assert.equal(long(0), 0, "not drawn: none");
  head = { x: 0, y: 1.6, z: 0 }; run(2); set(1, 1); run(0.5); assert.equal([0, 1].filter((i) => long(i) > 0).length, 1, "no line to the failed one"); set(0, 1); run(0.2); assert.equal([0, 1].filter((i) => long(i) > 0).length, 0); b.dispose();
});
test("ship: one that is done rises straight through a level portal that opens above it, is cut off there, and the portal shuts", () => {
  const scene = new T.Scene(), b = THEMES.ship.buildBuddies({ scene }), at = (working) => [{ address: "a", chair: [0, 0], stand: [0.6, 0], facing: 0, seatY: 0.5, working, failed: 0 }];
  let t = 0; const step = () => b.update(0.05, t += 0.05), of = (name) => { let m; scene.traverse((o) => { if (o.name === name) m = o; }); return m; }, e = (n) => of(n).instanceMatrix.array, wide = () => Math.hypot(...e("portal").slice(0, 3));
  b.set(at(1)); for (let i = 0; i < 40; i++) step(); assert.ok(wide() < 1e-6, "none while it is there");
  const x = e("buddy")[12], z = e("buddy")[14]; b.set(at(0)); let most = 0, height = null, through = false, shut = false;
  for (let i = 0; i < 80 && of("buddy").count > 0; i++) {
    step(); if (!of("buddy").count) break; const w = wide(); most = Math.max(most, w);
    if (w > 0.05) { const y = e("portal")[13]; height ??= y; assert.ok(Math.abs(y - height) < 1e-4, "it stays at its height"); assert.ok(Math.abs(e("portal")[12] - x) < 0.02 && Math.abs(e("portal")[14] - z) < 0.02, "right above"); assert.ok(Math.abs(e("portal")[4]) + Math.abs(e("portal")[6]) < 1e-6, "level"); }
    if (height !== null && e("buddy")[13] > height - 0.15 && !through) assert.ok(w > 0.9, "open when it gets there");
    if (height !== null && e("buddy")[13] > height + 0.15) through = true; if (through && w < 0.3) shut = true;
  }
  assert.ok(most > 0.9 && through && shut, JSON.stringify({ most, through, shut })); assert.equal(of("buddy").count, 0);
  const [cut] = of("buddy").material.clippingPlanes; assert.ok(cut.distanceToPoint(new T.Vector3(0, height - 0.01, 0)) > 0 && cut.distanceToPoint(new T.Vector3(0, height + 0.01, 0)) < 0, "nothing of it above the portal"); b.dispose();
});
const LIST = [{ id: "w1", name: "secret plan", state: "working", note: "hush hush" }, { id: "w2", name: "tests", state: "failed" }];
test("buddyList: who they are, when the source says so; odd values do no harm", () => {
  assert.deepEqual(pure.buddyList({ buddies: { working: 1, failed: 1, list: LIST } }), [{ id: "w1", name: "secret plan", state: "working", note: "hush hush" }, { id: "w2", name: "tests", state: "failed", note: "" }]);
  for (const list of [undefined, null, 3, "x", {}, [], [null, 3, {}, { name: "no id", state: "working" }, { id: "x", name: "y", state: "odd" }]]) { assert.deepEqual(pure.buddyList({ buddies: { working: 1, list } }), []); assert.equal(pure.listed({ buddies: { working: 1, list } }), false); }
  assert.deepEqual(pure.buddyList(null), []); assert.equal(pure.listed({ buddies: { working: 1, list: LIST } }), true);
  assert.deepEqual(buddiesOf({ buddies: { working: 23, failed: 1, list: LIST } }), { working: 23, failed: 1 }, "the counts are the source's, not the list's length");
});
test("an imported theme's frame learns that there is a list, not what is in it; a click comes out for known people only", () => {
  const w = { people: [{ address: "a", room: "r", buddies: { working: 1, failed: 1, list: LIST } }, { address: "b", room: "r", buddies: { working: 1 } }] }, f = forFrame(w), known = knownOf(w);
  assert.deepEqual(f.people[0].buddies, { working: 1, failed: 1, listed: true }); assert.equal(pure.listed(f.people[0]), true); assert.deepEqual(f.people[1].buddies, { working: 1, failed: 0 }); assert.doesNotMatch(JSON.stringify(f), /secret plan|hush|tests|w1/);
  assert.deepEqual(fromFrame({ k: "click", type: "buddies", address: "a", x: 1, y: 2, name: "forged" }, known), { k: "click", type: "buddies", address: "a", x: 1, y: 2 }); assert.equal(fromFrame({ k: "click", type: "buddies", address: "no", x: 1, y: 2 }, known), null);
});
const rayTo = (p, from = [p[0] + 4, p[1] + 5, p[2] + 6]) => { const r = new T.Raycaster(), o = new T.Vector3(...from); r.set(o, new T.Vector3(...p).sub(o).normalize()); return r; };
for (const [id, theme] of [["azabu", THEMES.azabu], ["ship", THEMES.ship], ["train", THEMES.train], ["no picture of its own", {}]]) test(`${id}: a ray at a buddy finds whose it is, only with a list, and not one that leaves`, () => {
  const scene = new T.Scene(), layer = buddyLayer({ scene }, theme), plan = planOf("a", "b"), who = (list) => ["a", "b"].map((address) => ({ address, buddies: { working: 1, failed: 0, list } })), run = () => { for (let i = 0; i < 30; i++) layer.update(0.05, i * 0.05); };
  layer.sync(plan, who(LIST)); run(); const at = []; scene.traverse((o) => { if (o.name === "buddy") for (let i = 0; i < o.count; i++) at.push([12, 13, 14].map((k) => o.instanceMatrix.array[i * 16 + k])); else if (o.isSprite) at.push(o.position.toArray()); });
  assert.equal(at.length, 2); assert.deepEqual(at.map((p) => layer.pick(rayTo(p))?.address), ["a", "b"]); const h = layer.pick(rayTo(at[0])); assert.ok(Math.abs(h.distance - Math.hypot(4, 5, 6)) < 0.4, `${h.distance}`);
  assert.equal(layer.pick(rayTo([at[0][0], 9, 9])), null); assert.equal(layer.pick(rayTo([at[0][0] + 1, at[0][1], at[0][2]])), null);
  layer.sync(plan, who(undefined)); assert.equal(layer.pick(rayTo(at[0])), null, "no list: nothing to click"); layer.sync(plan, who(LIST)); assert.ok(layer.pick(rayTo(at[0])));
  layer.sync(plan, []); assert.equal(layer.pick(rayTo(at[0])), null); layer.dispose(); assert.equal(layer.pick(rayTo(at[0])), null);
});
test("a theme that cannot say what was hit: nothing is clicked, its picture stays", () => {
  const scene = new T.Scene(), made = []; const layer = buddyLayer({ scene }, { buildBuddies: () => { made.push(1); return { set() {}, update() {}, dispose() {} }; } }); layer.sync(planOf("a"), [{ address: "a", buddies: { working: 1, list: LIST } }]);
  assert.equal(layer.pick(rayTo([0, 1, 0])), null); assert.equal(scene.children.length, 0); assert.equal(made.length, 1); layer.dispose();
});
test("train: the line round a paper figure runs along its edge and never over the paper", () => {
  const scene = new T.Scene(), l = THEMES.train.buildBuddies({ scene }); l.set([{ address: "a", chair: [0, 0], stand: [0.6, 0], facing: 0, seatY: 0.5, working: 2, failed: 0 }]); l.update(0.1, 1);
  const meshes = []; scene.traverse((o) => { if (o.isInstancedMesh) meshes.push(o); }); const paper = meshes.find((m) => m.name === "buddy"), line = meshes.find((m) => m !== paper && m.geometry.index);
  const covers = (g, x, y) => { const P = g.attributes.position, I = g.index; for (let i = 0; i < I.count; i += 3) { const t = [0, 1, 2].map((k) => [P.getX(I.getX(i + k)), P.getY(I.getX(i + k))]), s = t.map((a, k) => { const b = t[(k + 1) % 3]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]); }); if (s.every((v) => v > 1e-9) || s.every((v) => v < -1e-9)) return true; } return false; };
  for (const [x, y] of [[0, 0.35], [0.05, 0.4], [-0.05, 0.3], [0, 0.2], [0.18, 0.2], [-0.18, 0.2], [0.003, -0.2], [0.1, -0.3]]) { assert.ok(covers(paper.geometry, x, y), `no paper at ${x}, ${y}`); assert.ok(!covers(line.geometry, x, y), `the line covers the paper at ${x}, ${y}`); }
  for (const [x, y] of [[0.17, 0.32], [-0.17, 0.32], [0.14, 0.36], [-0.12, 0.3], [0.2, -0.1]]) for (const m of meshes) if (m.geometry.index) assert.ok(!covers(m.geometry, x, y), `something is drawn beside the head or skirt at ${x}, ${y}`);
  for (const [x, y] of [[0.001, 0.47], [0.001, -0.37]]) assert.ok(covers(line.geometry, x, y), `no line at ${x}, ${y}`); l.dispose();
});
test("train: the total keeps its place on the paper, however often a frame draws the scene (the water draws it once more)", () => {
  const scene = new T.Scene(), b = THEMES.train.buildBuddies({ scene }); b.set([{ address: "a", chair: [0, 0], stand: [0.6, 0], facing: 0, seatY: 0.5, working: 9, failed: 0 }]); for (let i = 0; i < 40; i++) b.update(0.05, i * 0.05); scene.updateMatrixWorld(true);
  let s = null; scene.traverse((o) => { if (o.isSprite && o.visible) s = o; }); const under = new T.PerspectiveCamera(), over = new T.PerspectiveCamera(); under.position.set(3, -20, 20); over.position.set(3, 14, 20); under.updateMatrixWorld(); over.updateMatrixWorld();
  const at = () => [12, 13, 14].map((k) => +s.matrixWorld.elements[k].toFixed(4)); s.onBeforeRender(null, scene, over); const once = at(); scene.updateMatrixWorld(true); s.onBeforeRender(null, scene, under); s.onBeforeRender(null, scene, over); assert.deepEqual(at(), once); b.dispose();
});
test("train: paper figures stay on their person's side: never over those of whom they sit back to back with, beside or opposite, nor over each other from the front", () => {
  const people = [["a", 0, 0, -1], ["b", 1.4, 0, 1], ["c", 0, 1.05, -1], ["d", 1.4, 1.05, 1], ["e", -1.6, 0, 1], ["f", -1.6, 1.05, 1]];
  for (const [working, failed] of [[2, 0], [5, 0], [4, 1], [9, 0], [23, 1]]) {
    const scene = new T.Scene(), b = THEMES.train.buildBuddies({ scene }); b.set(people.map(([address, x, z, f]) => ({ address, chair: [x, z], stand: [x, z], facing: f * Math.PI / 2, seatY: 0.5, working, failed })));
    for (let i = 0; i < 80; i++) b.update(0.05, i * 0.05); let m; scene.traverse((o) => { if (o.name === "buddy") m = o; }); m.geometry.computeBoundingBox();
    const M = new T.Matrix4(), each = m.count / people.length, boxes = Array.from({ length: m.count }, (_, i) => { m.getMatrixAt(i, M); return new T.Box3().setFromBufferAttribute(m.geometry.attributes.position.clone().applyMatrix4(M)); });
    boxes.forEach((p, i) => boxes.slice(i + 1).forEach((q, k) => {
      const j = i + 1 + k, same = Math.floor(i / each) === Math.floor(j / each), x = Math.min(p.max.x, q.max.x) - Math.max(p.min.x, q.min.x), y = Math.min(p.max.y, q.max.y) - Math.max(p.min.y, q.min.y);
      if (same) assert.ok(x < 0.05 || y < 0.05, `${working}+${failed}: one person's ${i} ${j}: ${x} ${y}`); else assert.ok(!p.intersectsBox(q) && (people[Math.floor(i / each)][1] === people[Math.floor(j / each)][1] || x < 0), `${working}+${failed}: ${people[Math.floor(i / each)][0]} ${people[Math.floor(j / each)][0]} ${x}`);
    }));
    b.dispose();
  }
});
