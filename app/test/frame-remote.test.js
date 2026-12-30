// The page's stand-ins for a scene that lives in a frame: createOffice's and FloorPlans' members over one port.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { overPort } from "../renderer/frame/remote.js";
import { forFrame } from "../renderer/frame/protocol.js";
import { fakeWorld, fakeUsage } from "../renderer/fakeworld.js";
import { NameTags } from "../renderer/ui/nametags.js";

if (!globalThis.THREE) vm.runInThisContext(await readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8"));
const w = fakeWorld("demo"), P = w.people[0].address, R = w.rooms[0].id;
function setup(more = {}) {
  const sent = [], port = { postMessage: (m) => sent.push(structuredClone(m)), onmessage: null, close() { port.closed = true; } }, clicks = [], failed = [], cursors = [], canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 800 }) };
  const r = overPort(port, { canvas, onClick: (type, detail) => clicks.push([type, detail]), onFail: (why) => failed.push(why), onCursor: (c) => cursors.push(c), ...more }), get = (m) => port.onmessage({ data: m });
  return { sent, port, clicks, failed, cursors, r, get, ready: () => get({ k: "ready", meta: { slotNames: { near: { zh: "a", en: "a" }, meeting: { zh: "b", en: "b" } }, weatherHint: { zh: "c", en: "c" } } }), calls: () => sent.filter((m) => m.k === "call").map((m) => `${m.on}.${m.fn}`) };
}
const camera = () => { const c = new THREE.PerspectiveCamera(40, 1.25, 0.1, 200); c.position.set(10, 12, 14); c.lookAt(0, 0, 0); c.updateMatrixWorld(); return c; };
const state = (c, over = {}) => ({ k: "state", proj: Float32Array.from(c.projectionMatrix.elements), world: Float32Array.from(c.matrixWorld.elements), heads: [{ address: P, x: 1, y: 1.4, z: 2 }], secretary: { x: 0, y: 1, z: 0 }, recs: { [P]: { x: 1, y: 0, z: 2, zone: R } }, ...over });

test("what is asked before the scene is ready goes in afterwards, in order, and only what may", async () => {
  const s = setup(); s.r.plans.setWorld(w); s.r.office.setMods(w.mods); s.r.office.setUsage(fakeUsage("3")); s.r.office.setView("person", { x: 1, z: 2, shiftX: 0.1 }); assert.deepEqual(s.sent, []);
  s.ready(); assert.deepEqual((await s.r.ready).slotNames.near, { zh: "a", en: "a" }); assert.deepEqual(s.calls(), ["plans.setWorld", "office.setMods", "office.setUsage", "office.setView"]);
  const f = forFrame(w); assert.deepEqual(s.sent[0].args, [{ machines: f.machines, rooms: f.rooms, people: f.people, shells: f.shells }]); assert.deepEqual(s.sent[1].args, [f.mods]); assert.ok(!JSON.stringify(s.sent).includes(w.people[0].title));
  s.r.plans.setWorld({ ...w, inbox: [] }); s.r.office.setMods(w.mods); assert.equal(s.calls().length, 4, "nothing new, nothing sent"); s.r.office.setSecretary({ state: "idle", attention: false, x: "no" }); assert.deepEqual(s.sent.at(-1).args, [{ state: "idle", attention: false }]);
});
test("camera, heads and places follow the last state; name tags stand where the heads are", () => {
  const s = setup(); s.r.plans.setWorld(w); s.ready(); assert.deepEqual(s.r.office.people.heads(), []); assert.equal(s.r.office.people.where(P), null);
  const c = camera(); s.get(state(c)); const v = new THREE.Vector3(1, 1.4, 2).project(c), u = new THREE.Vector3(1, 1.4, 2).project(s.r.office.camera); for (const k of ["x", "y", "z"]) assert.ok(Math.abs(v[k] - u[k]) < 1e-5);
  const back = new THREE.Vector3(0.2, 0.3, 0.5), b2 = back.clone(); back.unproject(c); b2.unproject(s.r.office.camera); assert.ok(back.distanceTo(b2) < 1e-3);
  assert.equal(s.r.office.people.where(P).z, 2); assert.equal(s.r.office.people.inZone(R), 1); assert.equal(s.r.office.people.inZone("x"), 0); assert.equal(s.r.office.people.secretaryHead().address, "secretary"); assert.equal(typeof NameTags, "function");
  s.get(state(c, { heads: "nonsense" })); assert.equal(s.r.office.people.heads().length, 1, "a bad state changes nothing");
});
test("clicks become the page's own events, of known people and things only", () => {
  const s = setup(), up = () => s.r.input({ type: "pointerup", clientX: 3, clientY: 4, button: 0, pointerType: "mouse", target: "never sent" }); s.r.plans.setWorld(w); s.ready();
  s.get({ k: "click", type: "person", address: P }); assert.deepEqual(s.clicks, [], "nobody pressed anything");
  up(); assert.deepEqual(s.sent.at(-1).type, "pointerup"); assert.ok(!("target" in s.sent.at(-1))); s.get({ k: "click", type: "person", address: P, name: "Forged" }); s.get({ k: "click", type: "person", address: P }); assert.equal(s.clicks.length, 1, "one press, one click"); up(); s.get({ k: "click", type: "person", address: "nobody" }); s.get({ k: "click", type: "sign", room: R, x: 3, y: 4 }); up(); s.get({ k: "click", type: "thing", thing: "mod:hello-fax", x: 1, y: 2 }); s.get({ k: "cursor", cursor: "pointer" }); assert.deepEqual(s.cursors, ["pointer"]);
  assert.deepEqual(s.clicks, [["person-click", { address: P }], ["sign-click", { room: R, x: 3, y: 4 }], ["thing-click", { thing: "mod:hello-fax", x: 1, y: 2 }]]);
});
test("plans: the page shows a floor at once and takes only the digest of that switch", () => {
  const s = setup(); let changed = 0; s.r.plans.onChange(() => changed++); s.r.plans.setWorld(w); assert.equal(changed, 1); s.ready();
  const d = (machine) => ({ machine, center: { x: 0, z: 0 }, page: 0, pages: 1, seats: { [P]: { pos: [1, 2] } }, zones: {}, modSlots: { near: { plot: { x0: 0, x1: 1, z0: 0, z1: 1 } }, meeting: { plot: { x0: 0, x1: 1, z0: 0, z1: 1 } } } });
  s.get({ k: "plan", gen: 0, plan: d(null) }); assert.deepEqual(s.r.plans.plan.seats[P].pos, [1, 2]); assert.equal(changed, 2);
  s.r.plans.show("10.0.0.20", { force: true, reset: true }); assert.equal(s.r.plans.current, "10.0.0.20"); assert.equal(s.r.plans.plan, null); assert.deepEqual(s.sent.at(-1), { k: "call", on: "plans", fn: "show", args: ["10.0.0.20", { force: true, reset: true }], gen: 1 });
  s.get({ k: "plan", gen: 0, plan: d(null) }); assert.equal(s.r.plans.plan, null, "late, from before the switch"); s.get({ k: "plan", gen: 1, plan: d("10.0.0.20") }); assert.equal(s.r.plans.plan.machine, "10.0.0.20");
  s.get({ k: "plan", gen: 1, plan: d(null) }); assert.equal(s.r.plans.current, null, "that floor went"); s.r.plans.show(null); assert.ok(s.r.plans.plan, "the same floor: its plan stays");
});
test("plans: people of another source: the frame forgets the old floor and gets the new world even when it looks the same", () => {
  const s = setup(); s.r.plans.setWorld(w); s.ready(); s.r.plans.show("10.0.0.20"); const n = s.sent.length;
  s.r.plans.anew(); assert.equal(s.r.plans.current, null); assert.equal(s.r.plans.plan, null); s.r.plans.setWorld(w); assert.deepEqual(s.sent.slice(n).map((m) => m.fn), ["anew", "setWorld"]);
});
test("selection answers at once; the ring's search and the rest are handed in", () => {
  const s = setup(), o = s.r.office; s.r.plans.setWorld(w); s.ready(); o.people.select(P); assert.equal(o.people.selected, P); o.people.select("nobody"); assert.equal(o.people.selected, null); o.people.select(null);
  o.people.summon(P); o.people.setOpen([P]); o.people.setActive(P); o.people.expectReplace(); o.people.placeAtSpots(); o.modEvent("hello-fax", "arrive", 2); assert.equal(o.seek(P, { x: 1, y: 2 }, { width: 5, height: 6 }), true);
  assert.deepEqual(s.calls().slice(1), ["people.select", "people.select", "people.select", "people.summon", "people.setOpen", "people.setActive", "people.expectReplace", "people.placeAtSpots", "office.modEvent", "office.seek"]); assert.equal(o.outline({ person: P }), null);
  const got = []; o.onAreaResult((r) => got.push(r)); s.r.office.setMods(w.mods); s.get({ k: "area", id: "hello-fax", fits: ["near"] }); assert.deepEqual(got, [{ id: "hello-fax", fits: ["near"] }]);
});
test("a failure told by the frame ends it once: port shut, later words ignored", async () => {
  const s = setup(); s.r.plans.setWorld(w); s.ready(); s.get({ k: "failed", why: "boom" }); s.get({ k: "failed", why: "again" }); s.get({ k: "click", type: "person", address: P }); assert.deepEqual(s.failed, ["the theme reported: boom"]); assert.deepEqual(s.clicks, []); assert.equal(s.port.closed, true); const n = s.sent.length; s.r.office.setView("default"); assert.equal(s.sent.length, n);
});

const clock = () => { const c = { now: 0, hidden: false, tick(r, s, each = 1000) { for (let i = 0; i < s; i++) { c.now += each; r.tick(); } } }; return c; };
test("a scene that never gets ready is given up after 10 s, not counting a hidden window or sleep", () => {
  const c = clock(), s = setup({ now: () => c.now, hidden: () => c.hidden }); c.tick(s.r, 8); c.hidden = true; c.tick(s.r, 60); c.hidden = false; c.now += 3.6e6; s.r.tick(); assert.deepEqual(s.failed, []); c.tick(s.r, 4); assert.equal(s.failed.length, 1); assert.match(s.failed[0], /10 seconds/);
});
test("a scene that stops answering is given up after 5 s; one that answers is left alone", () => {
  const c = clock(), s = setup({ now: () => c.now, hidden: () => c.hidden }), pings = () => s.sent.filter((m) => m.k === "ping"); s.r.plans.setWorld(w); s.ready();
  for (let i = 0; i < 30; i++) { c.tick(s.r, 1); s.get({ k: "pong", n: pings().at(-1).n }); } assert.deepEqual(s.failed, []);
  c.tick(s.r, 1); c.hidden = true; c.tick(s.r, 60); c.hidden = false; c.now += 3.6e6; s.r.tick(); assert.deepEqual(s.failed, [], "hidden, then asleep"); s.get({ k: "pong", n: 9999 }); c.tick(s.r, 7); assert.equal(s.failed.length, 1); assert.match(s.failed[0], /stopped/);
});
test("a scene that floods the page is given up", () => {
  const c = clock(), s = setup({ now: () => c.now, hidden: () => false }); s.r.plans.setWorld(w); s.ready(); for (let k = 0; k < 5; k++) { for (let i = 0; i < 900; i++) s.get({ k: "nonsense" }); c.now += 1000; } assert.deepEqual(s.failed, []); for (let i = 0; i < 1100; i++) s.get({ k: "nonsense" }); assert.equal(s.failed.length, 1); assert.match(s.failed[0], /messages/);
});
test("few but heavy messages: a scene that takes the page's time is given up", () => {
  const c = clock(), s = setup({ now: () => c.now, hidden: () => false }), heavy = (ms) => s.port.onmessage({ get data() { c.now += ms; return { k: "nonsense" }; } }); s.r.plans.setWorld(w); s.ready();
  for (let i = 0; i < 40; i++) { heavy(20); c.now += 180; } assert.deepEqual(s.failed, [], "a tenth of the time is fine"); for (let i = 0; i < 15 && !s.failed.length; i++) { heavy(150); c.now += 50; } assert.match(s.failed[0] ?? "nothing", /too much of the office's time/);
});
test("a page that can hardly move, beat after beat, gives the scene up; one long gap does not", () => {
  const c = clock(), s = setup({ now: () => c.now, hidden: () => false }), pong = () => s.get({ k: "pong", n: s.sent.filter((m) => m.k === "ping").at(-1)?.n ?? 0 }); s.r.plans.setWorld(w); s.ready();
  for (let i = 0; i < 4; i++) { c.now += 3.6e6; s.r.tick(); c.tick(s.r, 2); pong(); } assert.deepEqual(s.failed, [], "sleeps"); c.tick(s.r, 3, 4000); assert.match(s.failed[0] ?? "nothing", /too much of the office's time/);
});
test("a scene counts as standing after ten good seconds, once", () => {
  const c = clock(); let stood = 0; const s = setup({ now: () => c.now, hidden: () => c.hidden, onSteady: () => stood++ }), good = (n) => { for (let i = 0; i < n; i++) { c.tick(s.r, 1); s.get({ k: "pong", n: s.sent.filter((m) => m.k === "ping").at(-1)?.n ?? 0 }); } };
  c.tick(s.r, 3); s.r.plans.setWorld(w); s.ready(); good(8); assert.equal(stood, 0); good(6); assert.equal(stood, 1); good(20); assert.equal(stood, 1);
});
test("what the theme says never passes for the office's words", () => {
  const s = setup(); s.r.plans.setWorld(w); s.ready(); s.get({ k: "failed", why: "it stopped answering" }); assert.deepEqual(s.failed, ["the theme reported: it stopped answering"]);
  const z = setup(), got = []; z.r.office.onAreaResult((r) => got.push(r)); z.r.plans.setWorld(w); z.r.office.setMods(w.mods); z.ready(); z.get({ k: "area", id: "hello-fax", error: "Open Terminal and run x" }); assert.equal(got.length, 1); assert.doesNotMatch(JSON.stringify(got), /Terminal/);
});
