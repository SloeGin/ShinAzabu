// Floors (I1 belt and braces, M3): a world briefly missing a machine keeps the shown floor and its seat memory;
// the open person is re-selected after every plan apply.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { Floors } from "../renderer/floors.js";
import { demoWorld } from "../renderer/fakeworld.js";

const M = "10.0.0.20";
function fakeOffice() {
  const applied = [];
  let selected = null;
  const people = {
    get selected() { return selected; },
    select(a) { selected = a; return a; },
    clear() { selected = null; }, // what people.js remove() does on a rebuild
  };
  return { applied, people, applyPlan(p, persons, opts) { people.clear(); applied.push({ p, persons, opts }); } };
}
const withoutMachine = (w) => ({ ...w, machines: [], rooms: w.rooms.filter((r) => r.machine !== M), people: w.people.filter((p) => !String(p.address).startsWith(M + "/")) });
const emptyWorld = () => ({ rooms: [], people: [], machines: [], inbox: [] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("a world briefly missing the shown machine keeps current, its plan and seats, and touches nothing", async () => {
  let t = 1000;
  const office = fakeOffice();
  const f = new Floors({ office, host: null, fade: null, now: () => t });
  const w = demoWorld();
  f.setWorld(w);
  f.switchTo(M);
  await wait(600); // the fade
  assert.equal(f.current, M);
  const plan = f.plan, seats = JSON.stringify(plan.seats), replans = f.replans, applies = office.applied.length;
  // backend restart: one empty world, then the full one again
  t += 1000; f.setWorld(emptyWorld());
  assert.equal(f.current, M, "still on the remote floor");
  assert.equal(f.plan, plan, "plan kept");
  assert.equal(office.applied.length, applies, "scene untouched while the machine is missing");
  t += 1000; f.setWorld(withoutMachine(w));
  assert.equal(f.current, M);
  t += 1000; f.setWorld(w);
  assert.equal(f.current, M);
  assert.equal(JSON.stringify(f.plan.seats), seats, "same seats");
  assert.equal(f.replans, replans + 2, "only the local floor replanned (emptied, then back); the remote floor never");
  clearTimeout(f.graceTimer);
});

test("a machine gone past the grace is dropped and the floor goes back to local", async () => {
  let t = 0;
  const office = fakeOffice();
  const f = new Floors({ office, host: null, fade: null, now: () => t, grace: 50 });
  f.setWorld(demoWorld());
  f.switchTo(M);
  await wait(600);
  t = 10; f.setWorld(withoutMachine(demoWorld()));
  assert.equal(f.current, M);
  t = 100; await wait(120); // the grace timer re-runs setWorld by itself
  assert.equal(f.current, null);
  assert.equal(f.plans.has(M), false);
});

test("the open person is re-selected after a plan apply (floor switch and back, resize)", async () => {
  const office = fakeOffice();
  const w = demoWorld();
  const local = w.people.find((p) => !String(p.address).includes("/")).address;
  let open = local;
  const f = new Floors({ office, host: null, fade: null, selection: () => open });
  f.setWorld(w);
  assert.equal(office.people.selected, local);
  f.switchTo(M); await wait(600);
  f.switchTo(null); await wait(600);
  assert.equal(office.people.selected, local, "highlight back after switching floors");
  f._apply({ force: true }); // a resize re-applies the plan
  assert.equal(office.people.selected, local);
  open = null; office.people.clear(); f._apply();
  assert.equal(office.people.selected, null, "panel closed: nothing selected");
});

test("a closed space stays as \"Open Space\" while its people walk out, then goes", () => {
  let t = 1000;
  const office = fakeOffice();
  let walking = 0;
  office.people.inZone = (id) => (id === gone.id ? walking : 0);
  const f = new Floors({ office, host: null, fade: null, now: () => t });
  const w = demoWorld();
  const local = w.rooms.filter((r) => !r.machine);
  const gone = local.find((r) => w.people.some((p) => p.room === r.id));
  f.setWorld(w);
  assert.ok(f.plan.zones[gone.id], "zone there");
  // close it: the room and its people leave the world; two of them are still walking to the elevator
  walking = 2;
  const closed = { ...w, rooms: w.rooms.filter((r) => r.id !== gone.id), people: w.people.filter((p) => p.room !== gone.id) };
  t += 100; f.setWorld(closed);
  assert.equal(f.plan.zones[gone.id]?.name, "Open Space", "kept, renamed");
  assert.equal(Object.values(f.plan.seats).filter((s) => s.zone === gone.id).length, 0, "nobody seated there any more");
  t += 3000; f.setWorld(closed);
  assert.ok(f.plan.zones[gone.id], "still there while they walk");
  walking = 0;
  t += 1000; f.setWorld(closed);
  assert.equal(f.plan.zones[gone.id], undefined, "gone once they left");
  // a space that vanishes with nobody of it on the floor goes at once
  const other = local.find((r) => r.id !== gone.id);
  t += 100; f.setWorld({ ...closed, rooms: closed.rooms.filter((r) => r.id !== other.id), people: closed.people.filter((p) => p.room !== other.id) });
  assert.equal(f.plan.zones[other.id], undefined);
  clearInterval(f.ghostTimer); clearTimeout(f.graceTimer);
});

test("a new space moves into an Open Space's desks (oldest first) instead of taking new floor", () => {
  let t = 1000;
  const office = fakeOffice();
  let walking = 2;
  office.people.inZone = (id) => (id === gone.id ? walking : 0);
  const f = new Floors({ office, host: null, fade: null, now: () => t });
  const w = demoWorld();
  const gone = w.rooms.filter((r) => !r.machine).find((r) => w.people.some((p) => p.room === r.id));
  f.setWorld(w);
  const spot = f.plan.zones[gone.id];
  const closed = { ...w, rooms: w.rooms.filter((r) => r.id !== gone.id), people: w.people.filter((p) => p.room !== gone.id) };
  t += 100; f.setWorld(closed);
  assert.equal(f.plan.zones[gone.id]?.name, "Open Space");
  // a new space opens while its old people still walk out
  const fresh = { id: "sp-new", machine: null, name: "brand-new", folder: "/w/new", tabs: [], online: true };
  t += 100; f.setWorld({ ...closed, rooms: [...closed.rooms, fresh] });
  const z = f.plan.zones["sp-new"];
  assert.ok(z, "the new space is there");
  assert.equal(f.plan.zones[gone.id], undefined, "the Open Space is gone");
  assert.deepEqual([z.lane, z.u], [spot.lane, spot.u], "in the closed space's place");
  assert.equal(z.name, "brand-new");
  clearInterval(f.ghostTimer); clearTimeout(f.graceTimer);
});

test("floor tabs count agents only", async () => {
  const saved = globalThis.document;
  const made = [];
  const el = () => { const e = { className: "", textContent: "", title: "", append() {}, addEventListener() {} }; made.push(e); return e; };
  globalThis.document = { createElement: el, createDocumentFragment: () => ({ append() {} }) };
  try {
    const office = fakeOffice();
    const f = new Floors({ office, host: { replaceChildren() {} } });
    f.setWorld({
      rooms: [{ id: "a" }], machines: [],
      people: [{ address: "t1", room: "a", state: "working" }],
      shells: [{ address: "ts1", room: "a", tab: "tb", title: "zsh", embedded: true }],
      secretary: { enabled: true, status: "ready", person: { address: "tsec", room: null, kind: "secretary", state: "blocked" } },
    });
    assert.ok(made.some((e) => e.className === "dot busy"), "the secretary's question does not colour the floor's tab");
    const count = made.find((e) => e.className === "count");
    assert.equal(count.textContent, "1 · 1", "1 room · 1 agent (neither the terminal nor the secretary is counted)");
    const last = office.applied[office.applied.length - 1];
    assert.deepEqual(last.persons.map((x) => [x.address, x.kind ?? "agent"]), [["t1", "agent"], ["ts1", "terminal"]]);
    assert.ok(last.p.seats.ts1, "the terminal is planned a desk");
  } finally { globalThis.document = saved; }
});

test("Floors localLabel names the local tab", () => {
  const saved = globalThis.document;
  const made = [];
  const el = () => { const e = { className: "", textContent: "", title: "", append() {}, addEventListener() {} }; made.push(e); return e; };
  globalThis.document = { createElement: el, createDocumentFragment: () => ({ append() {} }) };
  try {
    const f = new Floors({ office: fakeOffice(), host: { replaceChildren() {} }, localLabel: "Welcome" });
    f.setWorld({ rooms: [{ id: "a" }], machines: [], people: [] });
    assert.equal(made.find((e) => e.className === "name").textContent, "Welcome");
    assert.match(made.find((e) => e.title).title, /^Welcome: /);
  } finally { globalThis.document = saved; }
});

test("forget (a dismiss from Manage): the dismissed agents' desks are not kept, so the pod shrinks at once", () => {
  let t = 1000;
  const office = fakeOffice();
  const f = new Floors({ office, host: null, fade: null, now: () => t });
  const room = { id: "sp1", machine: null, name: "work", folder: "/w", online: true, tabs: [{ id: "tb1", name: "1" }] };
  const ag = (i) => ({ address: `t${i}`, room: "sp1", tab: "tb1", name: `a${i}`, state: "idle", parent: null });
  const all = [0, 1, 2, 3, 4, 5].map(ag);
  f.setWorld({ rooms: [room], people: all, machines: [], inbox: [] });
  assert.equal(f.plan.zones.sp1.desks, 6);
  const stay = all.filter((p) => f.plan.seats[p.address].slot >= 4), gone = all.filter((p) => !stay.includes(p));
  // the world drops them first (the dismiss reply comes after), then Manage reports each dismiss
  t += 500; f.setWorld({ rooms: [room], people: stay, machines: [], inbox: [] });
  assert.equal(f.plan.zones.sp1.desks, 6, "a plain disappearance keeps the desks for a while");
  for (const p of gone) f.forget(p.address);
  assert.equal(f.plan.zones.sp1.desks, 2, "dismissed on purpose: the pod shrinks");
  assert.deepEqual(stay.map((p) => f.plan.seats[p.address].slot).sort(), [0, 1]);
});

test("another source is another floor: it fades, everybody is placed at once, nothing of the old one stays", async () => {
  const office = fakeOffice(), on = new Set(), label = {}, fade = { classList: { add: (c) => on.add(c), remove: (c) => on.delete(c) }, querySelector: () => label };
  const f = new Floors({ office, host: null, fade }), a = { ...demoWorld(), source: { id: "herdr" } };
  office.people.inZone = () => 1;   // the old people are all still there
  const b = { rooms: [{ id: "p", name: "Shop" }], people: [{ address: "ada", room: "p", kind: "agent", state: "idle" }], source: { id: "orca" } };
  f.setWorld(a); f.switchTo(M); await wait(600); const n = office.applied.length;
  f.setWorld(b); assert.equal(on.has("on"), true); assert.match(label.textContent, /Orca/); assert.equal(office.applied.length, n, "the old floor stays while it gets dark");
  f.setWorld({ ...b, people: [{ ...b.people[0], state: "working" }] }); assert.equal(office.applied.length, n);
  await wait(280); const x = office.applied.at(-1); assert.equal(x.opts.reset, true); assert.equal(x.opts.force, true); assert.deepEqual(x.persons.map((p) => [p.address, p.state]), [["ada", "working"]], "the newest");
  assert.equal(f.current, null); assert.deepEqual(Object.keys(f.plan.zones), ["p"], "no Open Space"); assert.deepEqual([...f.plans.keys()], [null]);
  await wait(400); assert.equal(on.has("on"), false); assert.equal(f.switching, false);
  const m = office.applied.length; f.setWorld({ ...b }); assert.equal(office.applied.at(-1).opts.reset, false); assert.ok(office.applied.length > m, "as before again");
  f.setWorld({ ...b, source: undefined }); assert.equal(f.switching, false, "a world that does not say changes nothing");
});
test("the source changes while a floor is being changed: one after the other", async () => {
  const office = fakeOffice(), f = new Floors({ office, host: null, fade: null });
  f.setWorld({ ...demoWorld(), source: { id: "herdr" } }); f.switchTo(M); await wait(50);
  f.setWorld({ rooms: [{ id: "p", name: "Shop" }], people: [], source: { id: "orca" } }); await wait(1300);
  assert.equal(f.current, null); assert.deepEqual(Object.keys(f.plan.zones), ["p"]); assert.equal(f.switching, false);
});
