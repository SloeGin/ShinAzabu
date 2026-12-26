// Floor planning without the page (it also runs in an imported theme's frame), what the page gets back of it, and the tabs over
// plans that answer later.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FloorPlans, digestOf } from "../renderer/floor-plans.js";
import { Floors } from "../renderer/floors.js";
import { THEMES } from "../renderer/themes/index.js";
import { demoWorld } from "../renderer/fakeworld.js";

const M = "10.0.0.20", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const office = () => { const applied = []; return { applied, applyPlan(p, persons, opts) { applied.push({ p, opts }); }, people: { selected: null, select() {} } }; };

test("the digest: where every seat and space of the shown floor is, by itself, as plain data", () => {
  const plans = new FloorPlans({ theme: THEMES.ship, office: office() }), w = demoWorld(); assert.equal(plans.digest(), null); plans.setWorld(w);
  const d = plans.digest(), p = plans.plan; assert.deepEqual(structuredClone(d), d);
  assert.equal(d.machine, null); assert.deepEqual([d.page, d.pages], [p.page, p.pages]); assert.deepEqual(d.center, { x: p.center.x, z: p.center.z });
  assert.deepEqual(Object.keys(d.seats).sort(), Object.keys(p.seats).sort()); for (const [a, s] of Object.entries(p.seats)) assert.deepEqual(d.seats[a], { pos: [s.pos[0], s.pos[1]] });
  for (const [id, z] of Object.entries(p.zones)) assert.deepEqual(d.zones[id], { rect: { x0: z.rect.x0, x1: z.rect.x1, z0: z.rect.z0, z1: z.rect.z1 }, color: z.color });
  for (const k of ["near", "meeting"]) assert.deepEqual(Object.keys(d.modSlots[k].plot).sort(), ["x0", "x1", "z0", "z1"]);
  assert.deepEqual(digestOf(p, null), d);
});
test("the tabs work over plans that answer later: a switch, a page, a dismissal and a floor that went", async () => {
  const calls = []; let changed = null;
  const plans = { plan: null, current: null, onChange(f) { changed = f; }, setWorld: (w) => { calls.push(["world", w.rooms.length]); }, show(m, o) { this.current = m; calls.push(["show", m, o]); }, hold: (on) => calls.push(["hold", on]), turnPage: () => calls.push(["page"]), forget: (a) => calls.push(["forget", a]) };
  const f = new Floors({ plans, host: null, fade: null }), w = demoWorld(); f.setWorld(w); assert.equal(f.plan, null); assert.equal(f.current, null);
  plans.plan = { page: 0, pages: 1, seats: {}, zones: {} }; changed(); assert.equal(f.plan, plans.plan);
  assert.equal(f.switchTo(M), true); assert.equal(f.switchTo(M), false, "one switch at a time"); await wait(600); assert.deepEqual(calls.filter((c) => c[0] === "show").map((c) => c[1]), [M, M]); assert.deepEqual(calls.find((c) => c[0] === "show")[2], { force: true, reframe: true, reset: true });
  assert.deepEqual(calls.filter((c) => c[0] === "hold").map((c) => c[1]), [true, false]); plans.current = null; changed(); assert.equal(f.current, null); f.forget("x"); assert.deepEqual(calls.at(-1), ["forget", "x"]);
});
