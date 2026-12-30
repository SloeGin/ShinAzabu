// The sea train's floor plan: metres, furniture, where people go. (Which place a space gets: train-places.test.js.)
import test from "node:test";
import assert from "node:assert/strict";
import { plan } from "../renderer/layout.js";
import { walkGrid, findPath, isFree } from "../renderer/walk.js";
import { arrange, shellKey, SLOTS, GROUPS } from "../renderer/themes/train/arrange.js";
import { firstView, three } from "../../tools/theme-kit/rules.mjs";

const T = await three(), theme = { id: "train", slots: SLOTS, groups: GROUPS, arrange };
const rooms = (n) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `s${i}`, machine: null }));
const staff = (sizes) => sizes.flatMap((n, i) => Array.from({ length: n }, (_, j) => ({ address: `r${i}-${j}`, room: `r${i}`, parent: null })));
const groups = (sizes) => sizes.map((n, i) => ({ id: `g${i}`, name: `g${i}`, last: i, members: Array.from({ length: n }, (_, j) => `m${i}-${j}`) }));
const run = (sizes, talk = [], prev = null, opts = {}) => plan(rooms(sizes.length), staff(sizes), prev, { theme, groups: groups(talk), ...opts });
const long = (p) => p.own.cars.map((c) => +(c.x1 - c.x0).toFixed(1));

test("1 to 20 desks; the rest wait at the near window", () => { const p = run([26]); assert.equal(p.zones.r0.desks, 20); assert.equal(p.overflow.length, 6); assert.ok(p.waiting.length >= 12); for (const w of p.waiting) assert.ok(w.pos[1] > p.center.z + 1.9); });
test("two to a bench, face to face over a table; a third agent turns half a table into a whole one and moves nobody", () => {
  const four = run([4]).zones.r0.deskList; assert.deepEqual(four.map((d) => Math.sign(Math.sin(d.facing))), [1, 1, -1, -1]); assert.equal(four[0].chair[0], four[1].chair[0]); assert.equal(four[0].chair[1], four[2].chair[1]); assert.ok(four[2].chair[0] - four[0].chair[0] > 1.4);
  const two = run([2]), three_ = run([3], [], two); assert.deepEqual(three_.zones.r0.deskList.slice(0, 2).map((d) => d.chair), two.zones.r0.deskList.map((d) => d.chair));
});
test("a sub-agent sits beside its parent or across from it before it sits at another table", () => { const d = SLOTS.distance; assert.ok(d(0, 1) < d(0, 2)); assert.ok(d(0, 3) < d(0, 4)); assert.equal(d(2, 7), d(7, 2)); });
test("the left end is fixed: a longer train moves nothing that was there, and only the first carriage has mod places", () => {
  const a = run([4]), b = run([4, 4, 4, 4, 4, 4], [6, 12]); assert.deepEqual(long(a), [23.8]); assert.equal(b.own.cars.length, 3);
  for (const k of ["modSlots", "secretary", "doors"]) assert.deepEqual(b[k], a[k], k); assert.deepEqual(b.zones.r0.rect, a.zones.r0.rect);
  for (const s of Object.values(b.modSlots)) assert.ok(s.box.x1 < b.own.cars[0].x1); const m = b.modSlots.meeting; assert.equal(m.facing, Math.PI / 2); assert.ok(Math.abs(m.box.x1 - m.box.x0 - 3) < 1e-6 && Math.abs(m.box.z1 - m.box.z0 - 3.8) < 1e-6);
});
test("the way from the door goes round the rack; from the lane one reaches its front", () => {
  const p = run([4]), g = walkGrid(p), way = findPath(g, p.doors[0].outside, p.zones.r0.deskList[0].approach), { box } = p.modSlots.meeting;
  assert.ok(way.some(([, z]) => z > box.z1)); for (const [x, z] of way) assert.ok(!(x > box.x0 && x < box.x1 && z > box.z0 && z < box.z1));
  assert.ok(isFree(g, box.x1 + 0.45, (box.z0 + box.z1) / 2), "the lane before the rack");
});
test("one row of single seats at the near window, in every carriage, and nothing else to idle at", () => {
  const p = run([4, 4, 4, 4], [3]); assert.ok(p.spots.length >= 10); for (const s of p.spots) { assert.equal(s.facing, 0); assert.ok(s.sit && s.pos[1] > p.center.z + 1.5); }
  for (const c of p.own.cars) assert.ok(p.spots.some((s) => s.pos[0] > c.x0 && s.pos[0] < c.x1)); assert.equal(p.own.view.length, p.spots.length);
  assert.ok(p.own.small.length >= 3); for (const x of p.own.small) for (const s of p.spots) assert.ok(Math.abs(s.via[0][0] - x) > 0.6, "nobody walks through a little table");
});
test("a salon: a sofa at the window, an armchair at each end, nobody with the back to the aisle; every seat within 3 m of its approach", () => {
  for (const n of [2, 5, 8, 12]) {
    const g = run([1], [n]).groups.g0, back = g.seats.filter((s) => Math.abs(Math.cos(s.facing) + 1) < 1e-6); assert.equal(back.length, 0); assert.ok(g.seats.length >= n);
    assert.equal(g.seats.filter((s) => Math.abs(Math.sin(s.facing)) > 0.9).length, 2); assert.equal(g.tables.length, n >= 7 ? 2 : 1);
    for (const s of g.seats) assert.ok(Math.hypot(s.chair[0] - s.approach[0], s.chair[1] - s.approach[1]) <= 2.5, `${n}: ${s.chair}`);
  }
});
test("a group grows: a seat keeps its number and its place when the sofa stays where it is", () => {
  const a = run([1], [4]), b = run([1], [6], a), sofa = (p) => p.groups.g0.seats.slice(2); assert.deepEqual(sofa(b).slice(0, 2).map((s) => s.chair), sofa(a).slice(0, 2).map((s) => s.chair));
});
test("things to look at in the free ends of the later carriages; they give way to a space", () => {
  assert.deepEqual(run([4]).own.decor, []); const a = run([4], [3]), kinds = a.own.decor.map((d) => d.kind); assert.ok(kinds.includes("piano") && kinds.includes("bookcase")); for (const d of a.own.decor) assert.ok(d.x0 > a.own.cars[1].x0);
  const b = run([4, 4, 4, 4, 4, 4, 4], [3], a); for (const d of b.own.decor) for (const r of [...Object.values(b.zones), ...Object.values(b.groups)].map((z) => z.rect)) assert.ok(d.x1 <= r.x0 + 1e-6 || d.x0 >= r.x1 - 1e-6, d.kind);
});
test("the shell's key: the lengths of the carriages and where the train is, not who is in it", () => {
  const k = (...a) => shellKey(run(...a)); assert.equal(k([1]), k([4, 4, 4])); assert.notEqual(k([1]), k([1], [3])); assert.notEqual(k([1]), k([1], [], null, { center: { x: 1, z: 0 } }));
});
test("the first view holds the whole train at every length", () => {
  for (const [sizes, talk] of [[[1], []], [[4], [2]], [[4, 4, 4, 20], []], [[4, 4, 4, 20, 8], []], [[4], [12, 12, 2]], [[4], [12, 12, 12]], [[4], [12, 12, 12, 12]]]) {
    const p = run(sizes, talk), cam = firstView(T, p), h = p.floor;
    for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) for (const y of [0, 2.9]) { const v = new T.Vector3(p.center.x + x * h.w, z > 0 ? 0 : y, p.center.z + z * h.d).project(cam); assert.ok(Math.abs(v.x) < 0.985 && Math.abs(v.y) < 0.95, `${long(p)}: ${v.x.toFixed(2)}, ${v.y.toFixed(2)}`); }
  }
});
/** Does a way of straight legs cross the box, 2 cm in from its edges? */
const crosses = (way, [x0, x1, z0, z1]) => way.some(([x, z], i) => { if (!i) return false; const [a, b] = way[i - 1]; for (let k = 0; k <= 40; k++) { const u = a + (x - a) * k / 40, v = b + (z - b) * k / 40; if (u > x0 + 0.02 && u < x1 - 0.02 && v > z0 + 0.02 && v < z1 - 0.02) return true; } return false; });
test("nobody called to a group walks through an armchair", () => {
  for (const talk of [[2], [5], [12], [3, 12]]) {
    const p = run([4, 3], talk), g = walkGrid(p), chairs = Object.values(p.groups).flatMap((q) => q.seats.filter((s) => s.facing).map(({ chair: [x, z], facing }) => { const f = Math.sign(facing); return [Math.min(x, x - f * 0.55), Math.max(x, x - f * 0.55), z - 0.33, z + 0.33]; }));
    const from = [p.doors[0].outside, ...p.zones.r0.deskList.map((d) => d.approach), ...p.zones.r1.deskList.map((d) => d.approach), ...p.spots.map((s) => s.front)];
    for (const q of Object.values(p.groups)) for (const s of q.seats) for (const a of from) { const way = findPath(g, a, s.approach); assert.ok(way, `${talk}: no way`); for (const c of chairs) assert.ok(!crosses(way, c), `${talk}: from ${a} to ${s.approach} through the chair at ${c}`); }
  }
});
test("nobody walks through the row at the near window, wherever they wait, work or come in", () => {
  for (const sizes of [[26], [4, 4, 4, 20], [4]]) {
    const p = run(sizes), g = walkGrid(p), row = [...p.own.view.map((x) => [x - 0.34, x + 0.34, 1.25, 1.74]), ...p.own.small.map((x) => [x - 0.15, x + 0.15, 1.95, 2.25])];
    const to = Object.values(p.zones).flatMap((z) => z.deskList.map((d) => d.approach)), from = [p.doors[0].outside, ...p.waiting.map((w) => w.pos), ...p.spots.map((s) => s.front)];
    for (const a of from) for (const b of to) { const way = findPath(g, a, b); assert.ok(way, `${sizes}: no way from ${a} to ${b}`); for (const c of row) assert.ok(!crosses(way, c), `${sizes}: from ${a} to ${b} through ${c}`); }
    for (const s of p.spots) for (const v of [s.front, ...s.via]) assert.ok(isFree(g, ...v), `${s.id}: ${v}`);
  }
});
