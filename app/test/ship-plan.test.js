// The spaceship's floor plan: metres, furniture, where people go. (Which column a space gets: ship-places.test.js.)
import test from "node:test";
import assert from "node:assert/strict";
import { plan } from "../renderer/layout.js";
import { walkGrid, isFree, idleSpots } from "../renderer/walk.js";
import { arrange, SLOTS } from "../renderer/themes/ship/arrange.js";

const theme = { id: "ship", slots: SLOTS, arrange };
const rooms = (n) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `s${i}`, machine: null }));
const staff = (sizes) => sizes.flatMap((n, i) => Array.from({ length: n }, (_, j) => ({ address: `r${i}-${j}`, room: `r${i}`, parent: null })));
const run = (sizes, prev = null, opts = {}) => plan(rooms(sizes.length), staff(sizes), prev, { theme, ...opts });
const hits = (a, b) => a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.z0 < b.z1 - 1e-6 && b.z0 < a.z1 - 1e-6;

test("two facing rows along the corridor: more people make a space longer, never deeper", () => {
  const two = run([2]).zones.r0, eight = run([8]).zones.r0, d = (z) => z.rect.z1 - z.rect.z0, w = (z) => z.rect.x1 - z.rect.x0;
  assert.equal(d(two), d(eight)); assert.ok(w(eight) > w(two) + 4); assert.equal(eight.desks, 8);
  for (const k of eight.deskList) { assert.equal(Math.cos(k.facing), k.slot % 2 ? -1 : 1); assert.ok(Math.sign(eight.deskList[k.slot ^ 1].pos[1] - k.pos[1]) === Math.sign(Math.cos(k.facing)), "facing the other row"); }
});
test("2 to 24 desks; the rest wait", () => { assert.equal(run([0]).zones.r0.desks, 2); const p = run([30]); assert.equal(p.zones.r0.desks, 24); assert.equal(p.overflow.length, 6); });
test("a sub-agent sits across from its parent, else in the next column", () => {
  const d = SLOTS.distance; assert.ok(d(0, 1) < d(0, 2)); assert.ok(d(0, 2) < d(0, 3)); assert.ok(d(0, 3) < d(0, 4)); assert.equal(d(3, 6), d(6, 3));
});
test("every seat is as high as the chair, and people stand up beside it", () => {
  const p = run([8, 2]); for (const z of Object.values(p.zones)) for (const k of z.deskList) { assert.equal(k.seatY, 0.49); const s = Math.hypot(k.stand[0] - k.chair[0], k.stand[1] - k.chair[1]); assert.ok(s > 0.4 && s < 0.7); }
  const { pos, stand } = p.secretary, s = Math.hypot(stand[0] - pos[0], stand[1] - pos[1]); assert.ok(s > 0.5 && s < 1, "the secretary too"); assert.equal(p.secretary.seatY, 0.49);
});
test("signs stand on the camera's side of their space, and people walk round them", () => {
  const p = run([2, 2, 8, 24]);
  for (const z of Object.values(p.zones)) {
    assert.equal(z.sign.facing, 0); for (const k of z.deskList) assert.ok(z.sign.pos[1] > k.chair[1] + 0.6);
    assert.ok(p.obstacles.some((o) => o.name === `sign:${z.id}` && z.sign.pos[0] > o.x0 && z.sign.pos[0] < o.x1 && z.sign.pos[1] >= o.z0 && z.sign.pos[1] <= o.z1));
  }
});
test("the lounge, the secretary and the hologram stay at the left; pods, plants, kitchen and airlock go with the right end", () => {
  const a = run([2]), b = run([24, 24, 24]), right = (p) => p.center.x + p.floor.w / 2, left = (p) => p.center.x - p.floor.w / 2, from = (p, x) => Math.round((right(p) - x) * 1000);
  assert.ok(b.floor.w > a.floor.w); assert.equal(left(a), left(b)); assert.deepEqual(a.secretary, b.secretary); assert.equal(a.floor.d, 12.8);
  for (const s of ["near", "meeting"]) assert.equal(from(a, a.modSlots[s].box.x0), from(b, b.modSlots[s].box.x0)); assert.equal(from(a, a.doors[0].inside[0]), from(b, b.doors[0].inside[0]));
  assert.equal(a.doors.length, 1); assert.ok(a.doors[0].inside[0] - a.secretary.pos[0] > 15, "the way in is far from the secretary");
});
test("idle agents: sofas, stools, the counter, the big porthole, two side portholes, the plants; every one can be used and none is in a mod's place", () => {
  for (const sizes of [[], [2, 8, 2], Array(12).fill(4)]) {
    const p = run(sizes), g = walkGrid(p), ids = idleSpots(p, g).map((s) => s.id), count = (k) => p.spots.filter((s) => s.kind === k).length;
    assert.deepEqual(ids, p.spots.map((s) => s.id));
    assert.ok(count("sofa") >= 3 && count("bar") === 3 && count("coffee") === 1 && count("window") === 4 && count("plant") === 1, JSON.stringify(p.spots.map((s) => s.kind)));
    for (const s of p.spots) for (const m of Object.values(p.modSlots)) assert.ok(!hits({ x0: s.pos[0], x1: s.pos[0], z0: s.pos[1], z1: s.pos[1] }, m.plot), s.id);
    assert.ok(isFree(g, ...p.secretary.stand)); assert.ok(isFree(g, ...p.doors[0].outside));
  }
});
test("half the spaces gone for two seconds (a reconnect): nobody and nothing has moved", () => {
  const sizes = [2, 8, 4, 2, 6, 2, 12, 2, 3, 2], now = 1_800_000_000_000, all = run(sizes, null, { now }), keep = rooms(10).filter((_, i) => i % 2), ids = new Set(keep.map((r) => r.id));
  const mid = plan(keep, staff(sizes).filter((x) => ids.has(x.room)), all, { theme, now: now + 1000 }), back = run(sizes, mid, { now: now + 3000 });
  assert.deepEqual(mid.floor, all.floor); for (const id of ids) assert.deepEqual(mid.zones[id].rect, all.zones[id].rect);
  assert.deepEqual(back.seats, all.seats); assert.deepEqual(back.floor, all.floor);
  const late = plan(keep, staff(sizes).filter((x) => ids.has(x.room)), mid, { theme, now: now + 6 * 60 * 1000 }); for (const id of ids) assert.deepEqual(late.zones[id].rect, all.zones[id].rect);
});
test("pages: each has its own length, and turning one moves nobody", () => {
  const sizes = Array(20).fill(6), a = run(sizes), b = run(sizes, a, { page: 1 }); assert.equal(a.pages, 2); assert.equal(a.floor.w, 62); assert.ok(b.floor.w < 62);
  assert.equal(b.page, 1); assert.deepEqual(run(sizes, b, { page: 0 }).seats, a.seats); assert.equal(run(sizes, b, { page: 9 }).page, 1);
});
test("the tanks face the airlock with room to stand before them; the cargo is out of the way", () => {
  for (const sizes of [[2], [24, 24, 24]]) {
    const p = run(sizes), g = walkGrid(p), o = (n) => p.obstacles.find((x) => x.name === n), l = o("tanks"), c = o("cargo"), out = p.doors[0].outside;
    assert.ok(l && c); for (const z of [l.z0 + 0.4, (l.z0 + l.z1) / 2]) assert.ok(isFree(g, l.x1 + 0.6, z)); assert.ok(l.x1 < out[0] && l.z0 > out[1] + 1);
    for (const b of [l, c]) assert.ok(!hits(b, p.modSlots.near.box)); assert.ok(!hits(l, c));
  }
});
test("--floor asks for a longer ship", () => { assert.equal(run([2], null, { minFloor: { w: 44, d: 20 } }).floor.w, 46); });
