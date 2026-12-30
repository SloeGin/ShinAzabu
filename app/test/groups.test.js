// Groups have a place in the office: which of them, who sits where there, who walks there and back, and the panel of a group.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { groupsOfWorld, choose, seatMembers, gathered } from "../renderer/groups.js";
import { plan, floorWorld, planInputsKey, layoutKey } from "../renderer/layout.js";
import { FloorPlans } from "../renderer/floor-plans.js";
import { forFrame, fromFrame, knownOf } from "../renderer/frame/protocol.js";
import { THEMES } from "../renderer/themes/index.js";
import { botsWorld, demoWorld } from "../renderer/fakeworld.js";
import SYNCED_ALL from "../renderer/assets/characters/index.js";

const G = (id, members, last = 0) => ({ id, name: id.toUpperCase(), members, last });
const at = (address, group = null, state = "working") => ({ address, room: "r0", state: group ? state : "idle", at: group, name: address, parent: null });

test("choose: active groups first, then the latest; a place is kept while no active group is without", () => {
  const gs = [G("a", ["x"], 1), G("b", ["y"], 9), G("c", ["z"], 5)];
  assert.deepEqual(choose(gs, [], [], 2), ["b", "c"]);
  assert.deepEqual(choose(gs, [at("x", "a")], [], 2), ["a", "b"]);
  assert.deepEqual(choose(gs, [], ["a", "c"], 2), ["a", "c"], "a later message elsewhere moves nobody's table");
  assert.deepEqual(choose(gs, [at("y", "b"), at("z", "c")], ["a", "c"], 2), ["b", "c"], "b takes the place of the one without anybody");
  assert.deepEqual(choose(gs, [at("x", "a"), at("y", "b"), at("z", "c")], ["a", "c"], 2), ["a", "c"], "nobody is sent off");
  assert.deepEqual(choose([gs[1]], [], ["a", "c"], 2), ["b"]); assert.deepEqual(choose(gs, [], [], 0), []);
});
test("seatMembers: a member keeps the seat; too many members: the busy come first", () => {
  assert.deepEqual(seatMembers(["a", "b", "c"], 6, {}, new Set()), { a: 0, b: 1, c: 2 });
  assert.deepEqual(seatMembers(["b", "c", "d"], 6, { a: 0, b: 1, c: 2 }, new Set()), { b: 1, c: 2, d: 0 });
  assert.deepEqual(seatMembers(["a", "b", "c", "d"], 2, {}, new Set(["c", "d"])), { a: null, b: null, c: 0, d: 1 });
  assert.deepEqual(seatMembers(["a", "b", "c", "d"], 2, { a: 0, b: 1 }, new Set(["b", "c"])), { a: null, b: 1, c: 0, d: null }, "only somebody idle makes room");
  assert.deepEqual(seatMembers(["a", "b", "c"], 2, { a: 0, b: 1 }, new Set(["a", "b", "c"])), { a: 0, b: 1, c: null });
  assert.deepEqual(seatMembers(["a", "b"], 2, { a: 7, b: 7 }, new Set()), { a: 0, b: 1 }, "a seat that is no more");
});
test("groupsOfWorld: only people who are there; when it last heard something", () => {
  const w = botsWorld(), [review, launch] = groupsOfWorld(w);
  assert.deepEqual(review.members, w.groups[0].members); assert.ok(launch.last > 0);
  assert.deepEqual(groupsOfWorld({ ...w, people: w.people.filter((p) => p.address === "b-lead") }).map((g) => g.members), [["b-lead"], ["b-lead"]]);
  assert.deepEqual(groupsOfWorld({ ...w, people: [] }), []); assert.deepEqual(groupsOfWorld(demoWorld()), []); assert.deepEqual(groupsOfWorld({ groups: [null, { id: 1 }] }), []);
});

/** Today's office with a simple place for each group: seats in front of things people can walk to. */
const azabu = THEMES.azabu, asked = [];
const theme = { ...azabu, id: "azabu", groups: { most: 2, seats: 3 }, arrange(needs, prev, opts) {
  const a = azabu.arrange(needs, prev, { ...opts, groups: [] }), free = a.spots.map((s) => s.front); asked.push(opts.groups);
  return { ...a, groups: Object.fromEntries((opts.groups ?? []).map((g, i) => [g.id, { id: g.id, rect: { x0: 0, x1: 1, z0: 0, z1: 1 }, sign: { pos: [0, 0], facing: 0 }, own: { i, n: g.members },
    seats: Array.from({ length: g.members }, (_, k) => { const p = free[(i * 3 + k) % free.length]; return { chair: p, facing: 0, seatY: 0.5, stand: [p[0] + 0.1, p[1]], approach: p }; }) }])) };
} };
const world = (people, groups) => ({ rooms: [{ id: "r0", machine: null, name: "space", online: true }], people, groups });
const planOf = (w, prev = null, th = theme) => { const f = floorWorld(w, null); return plan(f.rooms, f.people, prev, { theme: th, groups: f.groups }); };

test("a plan has the groups' places: name, members with their seats, who is there", () => {
  const w = world([at("a", "g"), at("b"), at("c"), at("d")], [{ id: "g", name: "Launch", members: ["a", "b", "c", "d"] }]), p = planOf(w);
  assert.deepEqual(asked.at(-1), [{ id: "g", members: 3, own: undefined }], "never more seats than the theme has");
  assert.equal(p.groups.g.name, "Launch"); assert.equal(typeof p.groups.g.color, "number"); assert.equal(p.groups.g.seats.length, 3);
  assert.deepEqual(p.groups.g.members, [{ address: "a", name: "a", seat: 0, here: true }, { address: "b", name: "b", seat: 1, here: false }, { address: "c", name: "c", seat: 2, here: false }, { address: "d", name: "d", seat: null, here: false }]);
  const p2 = planOf(world([at("a"), at("d", "g"), at("b"), at("c")], w.groups), p);
  assert.deepEqual(asked.at(-1)[0].own, { i: 0, n: 3 }); assert.equal(p2.groups.g.members.find((m) => m.address === "d").seat, 0, "the first idle member makes room"); assert.deepEqual(p2.seats, p.seats, "the desks stay theirs");
  assert.deepEqual(planOf(w, null, azabu.groups ? { ...azabu, groups: undefined } : azabu).groups, {}, "a theme without places");
  assert.deepEqual(planOf(world(w.people, undefined)).groups, {});
});
test("the plan is made anew when a group or who is there changes, not for each message", () => {
  const w = botsWorld(), key = (x) => { const f = floorWorld(x, null); return planInputsKey(f.rooms, f.people, { groups: f.groups }); };
  const later = structuredClone(w); later.people[0].chats[0].at += 5000; later.people[0].activity = "x"; assert.equal(key(later), key(w));
  const gone = structuredClone(w); gone.people[0].at = null; assert.notEqual(key(gone), key(w));
  const named = structuredClone(w); named.groups[0].name = "Other"; assert.notEqual(key(named), key(w));
  const a = planOf(world([at("a", "g")], [{ id: "g", name: "n", members: ["a"] }])), b = planOf(world([at("a")], [{ id: "g", name: "n", members: ["a"] }])), c = planOf(world([at("a")], []));
  assert.equal(layoutKey(a), layoutKey(b), "who is there does not change where one can walk"); assert.notEqual(layoutKey(a), layoutKey(c));
});

test("an open group chat calls its members to the table; who works is at the desk", () => {
  const people = [at("a"), { ...at("b"), state: "done" }, at("c", "g"), at("d", "g", "blocked"), { ...at("e"), state: "working" }, at("f")];
  const w = world(people, [{ id: "g", name: "n", members: ["a", "b", "c", "d", "e"] }, { id: "h", name: "m", members: ["a", "f"] }]), where = (open, x = w) => gathered(x, open).people.map((p) => p.at ?? null);
  assert.deepEqual(where("g"), ["g", "g", null, null, null, null], "neither who works, there or elsewhere, nor who waits for an answer in the middle of it");
  assert.deepEqual(where("h"), ["h", null, null, null, null, "h"], "another chat, other people");
  assert.deepEqual(where(null), Array(6).fill(null), "closed: everybody at the desk"); assert.deepEqual(where("gone"), Array(6).fill(null));
  assert.equal(w.people[2].at, "g", "the world itself is left as it is");
  const herdr = { rooms: [], people: [{ address: "x", state: "idle" }] }; assert.equal(gathered(herdr, null), herdr);
  assert.ok(planOf(gathered(w, "g")).groups.g.members.find((m) => m.address === "a").here);
});

async function layer(more = {}) {
  if (!globalThis.THREE) new Function("window", "self", (await readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8")) + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
  const T = globalThis.THREE, any = new Proxy({}, { get: (t, k) => (k in t ? t[k] : /Gradient/.test(String(k)) ? () => ({ addColorStop() {} }) : k === "measureText" ? () => ({ width: 9 }) : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  const was = globalThis.document; globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => any }) };
  const P = await import("../renderer/scene/people.js"), camera = new T.PerspectiveCamera(30, 1.5, 0.5, 260); camera.position.set(27, 23, 31); camera.lookAt(0, 1.2, 0); camera.updateMatrixWorld();
  const pp = P.createPeople({ scene: new T.Scene(), weather: { name: "day" } }, { camera, bodies: P.makeBodies(SYNCED_ALL.filter((e) => e.id !== "paper_robot"), () => new T.DataTexture(new Uint8Array(4), 1, 1)), wander: false, ...more });
  if (was) globalThis.document = was; else delete globalThis.document;
  return { pp, run: (s) => { for (let i = 0; i < s * 20; i++) pp.update(1 / 20); }, rec: (a) => pp.records.get(a) };
}
test("somebody busy in a group walks to their seat there, waves there, and walks back", async () => {
  const { pp, run, rec } = await layer(), gs = [{ id: "g", name: "n", members: ["a", "b"] }]; let w = world([at("a"), at("b")], gs), p = planOf(w);
  const show = (people, groups = gs) => { w = world(people, groups); p = planOf(w, p); pp.sync(p, floorWorld(w, null).people); };
  pp.sync(p, w.people); run(0.2); const desk = p.seats.a.pos; assert.deepEqual([rec("a").x, rec("a").z], desk);
  show([at("a", "g"), at("b")]); assert.equal(rec("a").mode, "walk"); run(40);
  const seat = p.groups.g.seats[0]; assert.equal(rec("a").mode, "here"); assert.deepEqual([rec("a").x, rec("a").z], seat.chair); assert.match(rec("a").pose, /^sit_t/); assert.equal(pp.where("a").y, 0.5);
  assert.equal(pp.inZone("r0"), 2, "they still belong to their space"); assert.deepEqual([rec("b").x, rec("b").z], p.seats.b.pos, "nobody else moved");
  show([at("a", "g", "blocked"), at("b")]); run(0.2); assert.equal(rec("a").pose, "wave"); assert.deepEqual([rec("a").px, rec("a").pz], seat.stand); assert.equal(rec("a").mode, "here");
  show([{ ...at("a"), state: "working" }, at("b")]); assert.equal(rec("a").mode, "walk"); run(40); assert.deepEqual([rec("a").x, rec("a").z], desk);
  show([at("a", "g"), at("b")]); run(40); show([at("a", "g"), at("b")], []); run(40); assert.deepEqual([rec("a").x, rec("a").z], desk, "the group is gone");
});
test("called to the table: also who strolls about, and nobody strolls off from there", async () => {
  const { pp, run, rec } = await layer({ wander: true }), gs = [{ id: "g", name: "n", members: ["a", "b"] }], calm = (g) => [at("a", g, "idle"), at("b", g, "idle")]; let p = planOf(world(calm(null), gs));
  const show = (people) => { const w = world(people, gs); p = planOf(w, p); pp.sync(p, people); };
  pp.sync(p, calm(null)); run(0.2); for (let i = 0; i < 200 && !pp.wandering.a; i++) run(1); assert.ok(pp.wandering.a, "out for a stroll");
  show(calm("g")); run(40); const seat = p.groups.g.seats[0]; assert.deepEqual([rec("a").x, rec("a").z], seat.chair);
  run(300); assert.deepEqual([rec("a").x, rec("a").z], seat.chair, "stays as long as the chat is open"); assert.deepEqual(pp.wandering, {});
show([at("a", null, "idle"), { ...at("b"), state: "working" }]); run(12); assert.deepEqual([rec("b").x, rec("b").z], p.seats.b.pos, "work: back to the desk");
  assert.deepEqual([rec("a").x, rec("a").z], seat.chair, "the chat was left: no hurry"); assert.equal(pp.tableOf("a"), "g"); assert.equal(pp.tableOf("b"), null);
  const v = pp.tablesVer; for (let i = 0; i < 130 && !pp.wandering.a; i++) run(1); assert.ok(pp.wandering.a, "bored: out for a stroll"); assert.equal(pp.tableOf("a"), null); assert.ok(pp.tablesVer > v);
  for (let i = 0; i < 300 && !(rec("a").mode === "here" && !pp.wandering.a); i++) run(1); assert.deepEqual([rec("a").x, rec("a").z], p.seats.a.pos, "and then to the desk, not to the table");
});
test("another chat: who is in it goes to its table, the others stay; what ends the staying", async () => {
  const { pp, run, rec } = await layer({ wander: true }), gs = [{ id: "g", name: "n", members: ["a", "b"] }, { id: "h", name: "m", members: ["a"] }], who = (a, b) => [at("a", a, "idle"), at("b", b, "idle")]; let p = planOf(world(who("g", "g"), gs));
  const show = (people, groups = gs) => { p = planOf(world(people, groups), p); pp.sync(p, people); }, here = (a) => [rec(a).x, rec(a).z];
  pp.sync(p, who("g", "g")); run(0.2); const [, bSeat] = p.groups.g.seats; assert.deepEqual(here("b"), bSeat.chair);
  show(who("h", null)); assert.equal(rec("a").mode, "walk"); assert.equal(rec("b").mode, "here"); run(12); assert.deepEqual(here("a"), p.groups.h.seats[0].chair); assert.deepEqual(here("b"), bSeat.chair);
  show(who("h", "g")); assert.equal(rec("b").mode, "here", "called again: already there");
  show(who("h", null)); show([at("a", "h", "idle"), { ...at("b"), state: "working" }]); assert.equal(rec("b").mode, "walk", "work"); run(12); assert.deepEqual(here("b"), p.seats.b.pos);
  show(who("h", "g")); run(12); show([at("a", "h", "idle"), { ...at("b"), state: "done" }]); run(200); assert.deepEqual(here("b"), p.seats.b.pos, "done, and nobody looked: to the desk after the same time");
  show(who("h", "g")); run(12); show(who(null, null), []); run(12); assert.deepEqual(here("b"), p.seats.b.pos, "the group is gone");
  const still = await layer(); p = planOf(world(who("g", "g"), gs)); still.pp.sync(p, who("g", "g")); still.run(0.2); p = planOf(world(who(null, null), gs), p); still.pp.sync(p, who(null, null)); still.run(130); assert.deepEqual([still.rec("b").x, still.rec("b").z], p.seats.b.pos, "nobody strolls: straight to the desk");
});
test("bored, at the table or out: a click on somebody, or their panel, sends them to their desk; called ones stay", async () => {
  const gs = [{ id: "g", name: "n", members: ["a", "b"] }], who = (g) => [at("a", g, "idle"), at("b", g, "idle")];
  const left = async () => { const l = await layer({ wander: true }); let p = planOf(world(who("g"), gs)); l.pp.sync(p, who("g")); l.run(0.2); return { ...l, p, leave() { p = planOf(world(who(null), gs), p); l.pp.sync(p, who(null)); }, home: (a) => { l.run(12); assert.deepEqual([l.rec(a).x, l.rec(a).z], p.seats[a].pos); } }; };
  for (const how of [(pp) => pp.summon("a"), (pp) => pp.select("a")]) {
    const x = await left(); how(x.pp); assert.equal(x.rec("a").mode, "here", "the chat is open: stays"); x.pp.select(null); x.leave();
    how(x.pp); assert.equal(x.rec("a").mode, "walk"); assert.equal(x.pp.tableOf("a"), null); assert.equal(x.pp.tableOf("b"), "g", "only this one"); x.home("a");
  }
  const x = await left(); x.leave(); for (let i = 0; i < 200 && !x.pp.wandering.b; i++) x.run(1); assert.ok(x.pp.wandering.b); x.pp.select("b"); assert.equal(x.pp.wandering.b, undefined); x.home("b");
  const y = await left(); y.pp.setOpen(["a"]); y.pp.select("a"); y.leave(); assert.equal(y.pp.tableOf("a"), "g"); y.run(115); y.home("a");   // a panel that was open all the time: nobody sits there for ever
});
test("the panel says which group is called, and when no more", async () => {
  const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true }); Object.assign(globalThis, { window: dom.window, document: dom.window.document });
  const { GroupPanel } = await import("../renderer/ui/group-panel.js"), full = botsWorld(), called = []; let now = { ...full, source: { ...full.source, link: "none" } };
  const g = new GroupPanel({ host: document.body, getState: () => now, connected: () => true, onPerson: () => {}, onCall: (id) => called.push(id), request: async () => [] });
  g.open("g-review"); g.open("g-launch"); g.close(); g.close(); assert.deepEqual(called, ["g-review", "g-launch", null]);
  g.open("g-review"); now = { ...now, groups: [] }; g.update(); assert.deepEqual(called.slice(3), ["g-review", null], "the group is gone"); g.open("no"); assert.equal(called.at(-1), null);
});
test("no seat at the group's place, or no place: at the desk with the group's mark; a question comes before the mark", async () => {
  const { pp, run, rec } = await layer(), gs = [{ id: "g", name: "n", members: ["a", "b", "c", "d"] }], ps = ["a", "b", "c", "d"].map((a) => at(a, "g")), w = world(ps, gs), p = planOf(w), marks = () => pp.bubble.geometry.instanceCount;
  pp.sync(p, ps); run(0.2); assert.deepEqual([rec("d").x, rec("d").z], p.seats.d.pos); assert.equal(marks(), 1); assert.equal(pp.bubble.attrs.iCell.array[0], 2);
  const none = planOf(w, null, { ...theme, groups: undefined }); pp.sync(none, ps, { reset: true }); run(0.2); assert.equal(marks(), 4);
  const asks = ps.map((x) => ({ ...x, state: "blocked" })); pp.sync(none, asks); run(0.2); assert.equal(pp.bubble.attrs.iCell.array[0], 0);
});
test("a click on a group's place says which group", async () => {
  const heard = []; const { pp, run } = await layer({ pickGroup: () => ({ group: "g", distance: 5 }), pickSign: () => ({ room: "r0", distance: 9 }) }), w = world([at("a")], []);
  pp.sync(planOf(w), w.people); run(0.1); assert.equal(pp.target(0.99, 0.99).group, "g"); assert.equal(heard.length, 0);
});

test("into the frame go the groups' names and members, no more; out of it only known groups", () => {
  const w = botsWorld(), f = forFrame({ ...w, groups: w.groups.map((g) => ({ ...g, secret: "s" })) }); assert.deepEqual(Object.keys(f.groups[0]).sort(), ["id", "last", "members", "name"]);
  assert.equal(f.people[0].at, w.people[0].at); assert.ok(!("chats" in f.people[0])); assert.ok(!("name" in f.people[0]));
  assert.ok(!("groups" in forFrame(demoWorld())) || forFrame(demoWorld()).groups.length === 0);
  assert.deepEqual(groupsOfWorld(f), f.groups, "the frame plans with the same groups");
  const known = knownOf(w); assert.deepEqual(fromFrame({ k: "click", type: "group", group: "g-review", x: 1, y: 2 }, known), { k: "click", type: "group", group: "g-review", x: 1, y: 2 }); assert.equal(fromFrame({ k: "click", type: "group", group: "no", x: 1, y: 2 }, known), null);
});
test("the floor plans hand the groups on", () => {
  const plans = new FloorPlans({ theme, office: null }); plans.setWorld(botsWorld()); assert.deepEqual(Object.keys(plans.plan.groups).sort(), ["g-launch", "g-review"]);
  const n = plans.replans; plans.setWorld(botsWorld()); assert.equal(plans.replans, n);
});

test("the panel without the link to Orca: name, members with their state and what each last said; a click opens their chat of the group", async () => {
  const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true }); Object.assign(globalThis, { window: dom.window, document: dom.window.document });
  const { GroupPanel } = await import("../renderer/ui/group-panel.js"), full = botsWorld(), w = { ...full, source: { ...full.source, link: "none" } }, calls = [], opened = []; let now = w;
  const g = new GroupPanel({ host: document.body, getState: () => now, connected: () => true, onPerson: (...a) => opened.push(a), request: async (op, a) => { calls.push([op, a]); if (a.address === "b-notes") throw new Error("no"); return [{ kind: "prompt", markdown: "you said" }, { kind: "done", markdown: "## All\n**done** <b>x</b>" }, { kind: "prompt", markdown: "go" }]; } });
  g.open("g-review"); await new Promise((r) => setTimeout(r)); const rows = () => [...g.body.querySelectorAll("button.group-row")];
  assert.equal(g.titleEl.textContent, "Release review"); assert.deepEqual(rows().map((r) => r.dataset.address), w.groups[0].members); assert.ok(rows()[1].textContent.includes("Reviewer"));
  assert.ok(rows()[1].querySelector(".blocked")); assert.ok(rows()[0].textContent.includes("All done <b>x</b>"), rows()[0].textContent); assert.equal(g.body.querySelector("b"), null);
  assert.deepEqual(calls[1], ["posts", { address: "b-review", chat: "bot-group-member-review-1" }]); assert.equal(rows()[0].dataset.here, undefined, "Lead is busy elsewhere"); assert.equal(rows()[1].dataset.here, "1");
  rows()[1].click(); assert.deepEqual(opened, [["b-review", "bot-group-member-review-1"]]); assert.equal(g.isOpen, true, "the group stays open beside it");
  const n = calls.length; g.update(); assert.equal(calls.length, n, "asked again only when something happened there");
  now = { ...w, groups: [] }; g.update(); assert.equal(g.isOpen, false, "the group is gone");
});
test("the space list names the groups: the way to those without a place", async () => {
  const { Dock } = await import("../renderer/ui/dock.js"), w = botsWorld(), opened = [];
  const d = new Dock({ host: document.body, getState: () => w, getFloor: () => null, request: async () => ({}), actions: { group: (id) => opened.push(id) } }); d.update(); d.toggleList(true);
  const row = d.list.querySelector('[data-group="g-launch"]'); assert.ok(row.textContent.includes("Launch week")); row.click(); assert.deepEqual(opened, ["g-launch"]);
  assert.equal(d.listOpen, false);
});
test("buddies at work keep somebody at the desk: called back from a stroll, off again when they are done", async () => {
  const { pp, run, rec } = await layer({ wander: true }), who = (n) => [{ ...at("a", null, "idle"), state: "idle", ...(n && { buddies: { working: n, failed: 0 } }) }, { ...at("b"), state: "working" }]; let p = planOf(world(who(0), []));
  const show = (people) => { p = planOf(world(people, []), p); pp.sync(p, people); };
  show(who(0)); run(0.2); for (let i = 0; i < 200 && !pp.wandering.a; i++) run(1); assert.ok(pp.wandering.a, "out for a stroll");
  show(who(2)); run(40); assert.deepEqual([rec("a").x, rec("a").z], p.seats.a.pos); run(300); assert.deepEqual(pp.wandering, {}, "as long as they work");
  show(who(0)); for (let i = 0; i < 200 && !pp.wandering.a; i++) run(1); assert.ok(pp.wandering.a);
});
test("headOf: the middle of the top of the sticker as drawn, also when the pose leans to a side", async () => {
  const { pp, run } = await layer(), w = world([at("a"), at("b")], []), p = planOf(w); pp.sync(p, w.people); run(0.3);
  const c = pp.outline("a"), mid = (k) => (Math.min(...c.map((q) => q[k])) + Math.max(...c.map((q) => q[k]))) / 2, h = pp.headOf("a");
  assert.ok(Math.abs(h.x - mid("x")) < 1e-6 && Math.abs(h.z - mid("z")) < 1e-6); assert.ok(Math.abs(h.y - Math.max(...c.map((q) => q.y))) < 1e-6); assert.equal(pp.headOf("nobody"), null);
});
test("a click on somebody's buddies says whose, unless something is nearer", async () => {
  const { pp, run } = await layer({ pickBuddies: () => ({ address: "a", distance: 5 }), pickSign: () => ({ room: "r0", distance: 9 }) }), w = world([at("a")], []);
  pp.sync(planOf(w), w.people); run(0.1); const h = pp.target(0.99, 0.99); assert.equal(h.buddies, "a"); assert.ok(!h.address, "not a click on the person");
  const near = await layer({ pickBuddies: () => ({ address: "a", distance: 5 }), pickSign: () => ({ room: "r0", distance: 2 }) }); near.pp.sync(planOf(w), w.people); near.run(0.1); assert.equal(near.pp.target(0.99, 0.99).room, "r0");
});
test("the shadow and the ring under the feet are seen from above", async () => {
  const { pp } = await layer(), m = pp.shadow.mesh, i = m.geometry.index?.array ?? [0, 1, 2], p = m.geometry.attributes.position, at = (k) => { const x = p.getX(k) * 2 - 1, y = p.getY(k) * 2 - 1; return new THREE.Vector3(x, 0, 0).add(new THREE.Vector3(0, 0, 1).multiplyScalar(y)); };   // SHADOW_VS with uRight = +x
  const up = new THREE.Vector3().crossVectors(at(i[1]).sub(at(i[0])), at(i[2]).sub(at(i[0]))).y > 0; assert.ok(up || m.material.side === THREE.DoubleSide, "its back is not drawn, and that is what a camera above sees");
});
