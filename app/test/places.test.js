// Walking reads only the plan's data: a hand-written floor with no hub, pantry or elevator works like any other.
import test from "node:test";
import assert from "node:assert/strict";
import { walkGrid, findPath, waitingSpots, idleSpots, isFree } from "../renderer/walk.js";

const spot = (id, pos, front, extra = {}) => ({ id, kind: "sofa", pos, facing: 0, sit: false, front, via: [], ...extra });
const PLAN = {
  floor: { w: 10, d: 6 }, center: { x: 2, z: 0 }, zones: {},
  obstacles: [{ name: "wall", x0: 1.8, x1: 2.2, z0: -3, z1: 1.5 }, { name: "box", x0: 4, x1: 6.8, z0: -2.8, z1: -1 }],
  doors: [{ i: 0, inside: [-3.2, 0], outside: [-2, 0] }],
  waiting: [{ pos: [5, -2], facing: 0 }, { pos: [0, 0], facing: 1 }, { pos: [0.6, 0], facing: 1 }],
  spots: [spot("sofa", [5, 0.4], [5, 1], { sit: true, seatY: 0.4, via: [[5, 0.8]] }), spot("walled", [5.4, -2.4], [5.4, -2])],
};

test("a floor of 10 × 6 with one wall: the path goes round it", () => {
  const g = walkGrid(PLAN);
  assert.equal(isFree(g, 2, 0), false); assert.equal(isFree(g, 2, 2.2), true);
  const path = findPath(g, PLAN.doors[0].outside, [5, 0]);
  assert.ok(path.length > 2 && path.some(([, z]) => z > 1.5), JSON.stringify(path));
});
test("waiting places on something are skipped, the others keep their order", () => {
  assert.deepEqual(waitingSpots(PLAN, 5), [{ pos: [0, 0], facing: 1 }, { pos: [0.6, 0], facing: 1 }]);
  assert.equal(waitingSpots(PLAN, 1).length, 1);
});
test("a spot gets the free point in front of it; one whose front is walled in is left out", () => {
  const [s, ...rest] = idleSpots(PLAN);
  assert.equal(rest.length, 0);
  assert.equal(s.id, "sofa"); assert.equal(s.seatY, 0.4); assert.deepEqual(s.via, [[5, 0.8]]);
  assert.ok(Math.hypot(s.approach[0] - 5, s.approach[1] - 1) < 0.3);
  assert.deepEqual(idleSpots({ ...PLAN, spots: [] }), []);
});
