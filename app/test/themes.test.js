// Every theme against the contract, and people through a change of theme.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { THEMES } from "../renderer/themes/index.js";
import { plan, layoutKey } from "../renderer/layout.js";
import { themeContract } from "./theme-contract.js";
import { corridorTheme } from "./corridor-theme.js";

const EXCEPTIONS = {
  azabu: { "no two faces lie in one plane, where they would flicker": "thirteen small places; its look stays as recorded (theme-unchanged.test.js)",
    "legs hang free before a sofa": "its sofa is drawn over the legs; its look stays as recorded", "feet do not go through the floor": "the same sofa, 0.44 high",
    "few draw calls": "it was drawn piece by piece before there were themes",
    "a space that grows moves nobody else": "the same as below: a larger floor, or a pod that no longer fits its lane",
    "groups: a group that comes, grows or goes moves no space": "the same: a larger floor, and every pod is placed again",
    "keeps places": "today's office places every pod again when its floor grows, when a new one does not fit beside the others, and at narrow desks",
    "a space that was away a moment gets its place back, its people their slots": "the same: today's office may grow its floor when the space comes back" },
};
for (const [id, theme] of Object.entries(THEMES)) {
  test(`${id} is listed under its own id`, () => assert.equal(theme.id, id));
  themeContract(id, theme, { exceptions: EXCEPTIONS[id] });
}
themeContract("corridor", corridorTheme);

test("a change of theme and back: nobody is lost, and slots both themes have stay", () => {
  const rooms = Array.from({ length: 6 }, (_, i) => ({ id: `r${i}`, name: `s${i}`, machine: null }));
  const people = rooms.flatMap((r, i) => Array.from({ length: 1 + i }, (_, j) => ({ address: `${r.id}-${j}`, room: r.id, parent: null })));
  const a = plan(rooms, people, null, { theme: THEMES.azabu }), b = plan(rooms, people, a, { theme: corridorTheme }), c = plan(rooms, people, b, { theme: THEMES.azabu });
  const slots = (p) => Object.fromEntries(Object.entries(p.seats).map(([k, s]) => [k, `${s.zone}/${s.slot}`]));
  assert.equal(Object.keys(a.seats).length, people.length);
  assert.deepEqual(slots(b), slots(a)); assert.deepEqual(slots(c), slots(a));
  assert.equal(b.theme, "corridor"); assert.equal(c.theme, "azabu");
});

test("corridor: the place of a space that is away is not given to a new one while there is other room", () => {
  const room = (id) => ({ id, name: id, machine: null }), one = (rs) => rs.map((r) => ({ address: `a-${r.id}`, room: r.id, parent: null }));
  const at = (rs, prev) => plan(rs, one(rs), prev, { theme: corridorTheme }), [a, b, c, d] = ["a", "b", "c", "d"].map(room);
  const p = at([a, b, c], null), q = at([a, c, d], p), r = at([a, b, c, d], q);
  assert.notDeepEqual(q.zones.d.rect, p.zones.b.rect); assert.deepEqual(r.zones.b.rect, p.zones.b.rect);
});

test("layoutKey changes when anything people walk by moves, on the same floor and in the same spaces", () => {
  const rooms = [{ id: "a", name: "a", machine: null }], people = [{ address: "x", room: "a", parent: null }];
  const with_ = (change) => plan(rooms, people, null, { theme: { ...corridorTheme, arrange: (...q) => { const r = corridorTheme.arrange(...q); change(r); return r; } } });
  const key = layoutKey(with_(() => {}));
  assert.equal(layoutKey(with_(() => {})), key);
  for (const [what, change] of Object.entries({
    obstacle: (r) => { r.obstacles.push({ x0: 0, x1: 1, z0: 0, z1: 1 }); },
    door: (r) => { r.doors[0].outside[0] -= 1; },
    waiting: (r) => { r.waiting[0].pos[0] -= 1; },
    spot: (r) => { r.spots.push({ id: "s", kind: "window", pos: [0, 0], facing: 0, sit: false, front: [0, 0], via: [] }); },
    "the space's size": (r) => { r.zones.a.rect.x1 += 1; },
    "a desk's side": (r) => { r.zones.a.deskList[0].facing += 1; },
    "the way to a desk": (r) => { r.zones.a.deskList[0].approach[1] += 1; },
  })) assert.notEqual(layoutKey(with_(change)), key, what);
});
