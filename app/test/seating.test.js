// Who sits at which slot (pure, no geometry): the same for every theme.
import test from "node:test";
import assert from "node:assert/strict";
import { seat, takeOver, RETIRE } from "../renderer/seating.js";

const slots = { max: 6, step: 1, distance: (a, b) => Math.abs(a - b) };
const room = (id) => ({ id });
const ps = (n, id = "a") => Array.from({ length: n }, (_, i) => ({ address: `${id}${i}`, room: id, parent: null }));
const NOW = 1_000_000;
/** The part of a plan that seating reads back: what plan() would keep. */
function planOf(s, { theme = "t", own = (id) => `place-${id}` } = {}) {
  const seats = {}, zones = {};
  for (const n of s.needs) { zones[n.id] = { id: n.id, desks: n.desks, own: own(n.id) }; for (const [a, slot] of s.slotsOf.get(n.id)) seats[a] = { zone: n.id, slot }; }
  return { theme, order: s.order, zones, seats, gen: s.gen, retired: s.retired };
}
const run = (rooms, people, prev = null, opts = {}) => seat(rooms, people, prev, { theme: "t", slots, now: NOW, ...opts });
const slotsIn = (s, id) => Object.fromEntries(s.slotsOf.get(id));

test("five people need five desks; the seventh and later have none", () => {
  assert.equal(run([room("a")], ps(5)).needs[0].desks, 5);
  const s = run([room("a")], ps(8));
  assert.equal(s.needs[0].desks, 6); assert.deepEqual(s.overflow, ["a6", "a7"]);
});
test("an empty space has one step of desks", () => {
  assert.equal(run([room("a")], []).needs[0].desks, 1);
  assert.equal(run([room("a")], ps(3), null, { slots: { ...slots, step: 4, max: 9 } }).needs[0].desks, 4);
  assert.equal(run([room("a")], ps(9), null, { slots: { ...slots, step: 4, max: 9 } }).needs[0].desks, 8, "never past max, in whole steps");
});
test("a sub-agent gets the free slot nearest its parent", () => {
  const first = run([room("a")], ps(3)), prev = planOf(first);
  const people = [ps(3)[2], { address: "a2x", room: "a", parent: "a2" }];
  assert.deepEqual(slotsIn(run([room("a")], people, { ...prev, retired: { rooms: {}, seats: {} } }, { forget: ["a0", "a1"], slots: { ...slots, step: 6 } }), "a"), { a2: 2, a2x: 1 });
});
test("who left keeps the slot for a while, not after it, and not when dismissed", () => {
  const all = ps(3), prev = planOf(run([room("a")], all)), gone = [all[0], all[2]], back = [...gone, all[1]];
  const mid = planOf(run([room("a")], gone, prev));
  assert.equal(slotsIn(run([room("a")], back, mid, { now: NOW + 1000 }), "a").a1, 1);
  assert.deepEqual(Object.keys(mid.retired.seats), ["a1"]);
  assert.deepEqual(run([room("a")], gone, mid, { now: NOW + RETIRE.ttlMs + 1 }).retired.seats, {});
  assert.deepEqual(run([room("a")], gone, prev, { forget: ["a1"] }).retired.seats, {});
});
test("a space carries its place: while it stays, when it returns, and to the space that takes it over", () => {
  const both = [room("a"), room("b")], people = [...ps(1), ...ps(1, "b")], prev = planOf(run(both, people));
  assert.deepEqual(run(both, people, prev).needs.map((n) => n.own), ["place-a", "place-b"]);
  const without = run([room("a")], ps(1), prev);
  assert.deepEqual(without.away, [{ id: "b", desks: 1, own: "place-b" }]);
  const back = run(both, people, planOf(without), { now: NOW + 1000 });
  assert.equal(back.needs[1].own, "place-b"); assert.deepEqual(back.away, []);
  const taken = takeOver(prev, [["c", "b"]]);
  assert.deepEqual(taken.order, ["a", "c"]);
  assert.equal(run([room("a"), room("c")], [...ps(1), ...ps(1, "c")], taken).needs[1].own, "place-b");
});
test("after another theme: slots that fit stay, the others are given anew, places are forgotten", () => {
  const prev = planOf(run([room("a"), room("b")], ps(6)), { theme: "other" });
  const s = run([room("a")], ps(6), prev, { slots: { ...slots, max: 4 } });
  assert.deepEqual(slotsIn(s, "a"), { a0: 0, a1: 1, a2: 2, a3: 3 }); assert.deepEqual(s.overflow, ["a4", "a5"]);
  assert.equal(s.needs[0].own, undefined); assert.deepEqual(s.away, []); assert.deepEqual(s.retired.rooms, {});
});
