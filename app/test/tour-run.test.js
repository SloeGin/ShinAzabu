// Welcome tour wiring: the onboarded flag after the tour, Settings' Replay, and startTour over a stand-in UI (jsdom).
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { setLang } from "../renderer/i18n.js";
import { welcomeWorld, WELCOME } from "../renderer/fakeworld.js";
import { onboardFlag, startTour, uiState, noSceneFinish, donePick } from "../renderer/tour/run.js";

setLang("en");
const tick = () => new Promise((r) => setImmediate(r));

function dom() {
  const d = new JSDOM("<!doctype html><body><div id=ui></div></body>", { pretendToBeVisual: true });
  globalThis.document = d.window.document;
  return { host: d.window.document.getElementById("ui"), win: d.window, doc: d.window.document };
}

test("onboard flag sent once after connect, retried on failure", async () => {
  const calls = [];
  let fail = true;
  const request = (op, args) => { calls.push([op, args]); return fail ? Promise.reject(new Error("down")) : Promise.resolve({}); };
  const flag = onboardFlag(request, "reconnecting…");
  assert.equal(calls.length, 0, "nothing before a connection");
  flag.connected(); await tick();
  assert.deepEqual(calls, [["settings_set", { settings: { onboarded: true } }]]);
  fail = false;
  flag.connected(); await tick();
  assert.equal(calls.length, 2, "retried on the next connection");
  flag.connected(); await tick(); flag.connected(); await tick();
  assert.equal(calls.length, 2, "nothing more after a success");
});

test("onboard flag: already connected sends at once; a second connect while in flight sends nothing", async () => {
  const calls = [];
  let done;
  const request = (op, args) => { calls.push([op, args]); return new Promise((r) => { done = r; }); };
  const flag = onboardFlag(request, "connected");
  await tick();
  assert.equal(calls.length, 1);
  flag.connected(); await tick();
  assert.equal(calls.length, 1);
  done({}); await tick();
  flag.connected(); await tick();
  assert.equal(calls.length, 1);
});

test("settings shows Replay only when replayWelcome exists", async () => {
  const { host } = dom();
  const { SettingsForm } = await import("../renderer/ui/settings.js");
  const plain = new SettingsForm({ host, request: async () => ({}) });
  assert.equal(plain.panes.get("general").querySelector(".dlg-replay"), null);
  let replays = 0;
  const form = new SettingsForm({ host, request: async () => ({}), replay: () => replays++ });
  const b = form.panes.get("general").querySelector(".dlg-replay");
  assert.ok(b);
  assert.equal(b.textContent, "Replay welcome tour");
  b.click();
  assert.equal(replays, 1);
});

/** A stand-in for app.js's ui: just the fields startTour reads. */
function fakeUi(doc) {
  const folder = doc.createElement("input");
  const inputs = [];
  folder.addEventListener("input", () => inputs.push(folder.value));
  const ui = {
    newRoom: { isOpen: false, folder, app: { value: "akemi" } },
    hire: { isOpen: false, roomId: null, app: { value: "akemi" } },
    radial: { isOpen: false, room: null },
    dock: { listOpen: false },
    inbox: { open: false },
    panel: { active: null },
  };
  return { ui, inputs };
}
function run({ web = false, office = null, floors = null, leftFree = null } = {}) {
  const { host, doc } = dom();
  let world = welcomeWorld();
  const frames = [], timers = [];
  let now = 0;
  const { ui, inputs } = fakeUi(doc);
  const finished = [];
  const tour = startTour({
    getWorld: () => world, setWorld: (w) => { world = w; }, ui: () => ui, office: () => office, floors: () => floors, host, web,
    finish: () => finished.push(1),
    raf: (fn) => { frames.push(fn); return frames.length; }, caf: () => {},
    schedule: (ms, fn) => { timers.push(fn); return timers.length; }, cancel: () => {}, now: () => now,
    ...(leftFree ? { leftFree: (px) => leftFree.push(px) } : {}),
  });
  const frame = () => { const fns = frames.splice(0); fns.forEach((f) => f()); };
  const flush = () => { while (timers.length) timers.shift()(); };
  const flushOne = () => timers.shift()?.();
  return { tour, ui, inputs, host, frame, clock: (ms) => { now += ms; }, leftFree, flush, flushOne, finished, world: () => world, text: () => host.querySelector(".coach-text").textContent };
}

test("startTour shows the welcome bubble; Next pages through; the space step follows the form", () => {
  const r = run();
  assert.match(r.text(), /^Welcome to Shin Azabu\nYour personal office at 東京都港区新麻布一丁目 1-1$/);
  r.host.querySelector(".coach-next").click();
  assert.match(r.text(), /floor/i);
  for (let i = 1; i < 6; i++) r.host.querySelector(".coach-next").click();
  assert.equal(r.tour.step, "camera");
  for (const kind of ["rotate", "pan", "zoom"]) r.tour.on({ type: "camera", kind });
  assert.equal(r.tour.step, "space");
  assert.match(r.text(), /Spaces/);
  r.ui.dock.listOpen = true; r.frame();
  assert.match(r.text(), /New space/i);
});

test("space step: the folder is typed in one character at a time, once per tour", () => {
  const r = run();
  for (let i = 0; i < 6; i++) r.tour.next();
  for (const kind of ["rotate", "pan", "zoom"]) r.tour.on({ type: "camera", kind });
  r.ui.newRoom.isOpen = true; r.frame();
  r.flush();
  assert.equal(r.ui.newRoom.folder.value, "~/workspace/my_office");
  assert.equal(r.inputs.length, "~/workspace/my_office".length, "an input event per character");
  assert.equal(r.inputs[0], "~");
  r.ui.newRoom.isOpen = false; r.ui.newRoom.folder.value = ""; r.frame();
  r.ui.newRoom.isOpen = true; r.frame(); r.flush();
  assert.equal(r.ui.newRoom.folder.value, "", "not again");
});

test("space step: closing the form stops the typing", () => {
  const s = run();
  for (let i = 0; i < 6; i++) s.tour.next();
  for (const kind of ["rotate", "pan", "zoom"]) s.tour.on({ type: "camera", kind });
  s.ui.newRoom.isOpen = true; s.frame();
  s.flush.call(null);   // types it all…
  s.ui.newRoom.folder.value = ""; s.ui.newRoom.isOpen = false;
  const u = run();       // …and in a fresh tour, a close after three characters stops it there
  for (let i = 0; i < 6; i++) u.tour.next();
  for (const kind of ["rotate", "pan", "zoom"]) u.tour.on({ type: "camera", kind });
  u.ui.newRoom.isOpen = true; u.frame();
  for (let i = 0; i < 3; i++) u.flushOne();
  assert.equal(u.ui.newRoom.folder.value, "~/w");
  u.ui.newRoom.isOpen = false;
  u.flush();
  assert.equal(u.ui.newRoom.folder.value, "~/w");
  assert.equal(u.inputs.length, 3);
});

test("uiState: forms, radial, list, drawer and inbox as bubbleFor reads them", () => {
  const { doc } = dom();
  const { ui } = fakeUi(doc);
  assert.deepEqual(uiState(ui), { formOpen: null, hireRoom: null, radialRoom: null, dockList: false, app: null, folder: "", drawer: null, inboxOpen: false, folded: [] });
  ui.hire.isOpen = true; ui.hire.roomId = "sp-x"; ui.hire.app.value = "shell";
  const term = doc.createElement("aside"); term.className = "convo term-drawer";
  ui.panel.active = { address: "tf2", root: term };
  ui.radial.isOpen = true; ui.radial.room = "sp-x";
  ui.inbox.open = true;
  assert.deepEqual(uiState(ui), { formOpen: "hire", hireRoom: "sp-x", radialRoom: "sp-x", dockList: false, app: "shell", folder: "", drawer: { address: "tf2", view: "terminal" }, inboxOpen: true, folded: [] });
  ui.panel.active = { address: "tf2", root: doc.createElement("aside") };
  assert.deepEqual(uiState(ui).drawer, { address: "tf2", view: "chat" });
  const strip = doc.createElement("aside"); strip.className = "convo folded";
  ui.panel.panels = [{ address: "tf2", root: doc.createElement("aside") }, { address: "wa-api", root: strip }];
  assert.deepEqual(uiState(ui).folded, ["wa-api"], "the drawers folded into a strip");
});

test("skip goes to the end bubble; it has no Skip, its end button finishes once; the overlay goes away", () => {
  const r = run();
  r.host.querySelector(".coach-skip").click();
  assert.equal(r.tour.step, "end");
  assert.match(r.text(), /your own office/);
  assert.equal(r.finished.length, 0);
  assert.equal(r.host.querySelector(".coach-skip").hidden, true, "the end button is the end card's only action");
  r.host.querySelector(".coach-skip").click();   // hidden, but even a click on it does not finish
  assert.equal(r.finished.length, 0);
  r.host.querySelector(".coach-end").click();
  assert.equal(r.finished.length, 1);
  r.host.querySelector(".coach-end").click();
  assert.equal(r.finished.length, 1);
  assert.equal(r.host.querySelector(".coach").hidden, true);
});

test("web: the end button is Get Shin Azabu", () => {
  const r = run({ web: true });
  r.tour.skip(); r.frame();
  assert.equal(r.host.querySelector(".coach-end").textContent, "Get Shin Azabu");
  r.host.querySelector(".coach-end").click();
  assert.equal(r.finished.length, 1);
});

test("the colleague's name comes from the world", () => {
  assert.equal(WELCOME.colleagueName, "Fix login timeout");
  assert.equal(welcomeWorld().people.find((p) => p.address === WELCOME.colleague).name, WELCOME.colleagueName);
});

test("bubbles: a hire form with no room never says null; the chat target never matches a terminal drawer", async () => {
  const { bubbleFor } = await import("../renderer/tour/bubbles.js");
  const ctx = { own: "tf2", ownRoom: "sp-new1", roomNames: { "sp-new1": "my_office" } };
  const b = bubbleFor({ step: "shell" }, { ...ctx, ui: { formOpen: "hire", hireRoom: null, app: "akemi" } });
  assert.doesNotMatch(b.text, /null/);
  const { doc } = dom();
  doc.body.innerHTML = `<aside class="convo term-drawer" data-address="tf2"><button class="convo-switch"></button><button class="ap-to-term"></button></aside>`;
  const m = bubbleFor({ step: "terminal" }, { ...ctx, ui: { drawer: { address: "tf2", view: "chat" } } });
  assert.equal(doc.querySelector(m.target.dom), null);
  doc.body.innerHTML = `<aside class="convo" data-address="tf2"><button class="convo-switch"></button><button class="ap-to-term"></button></aside>`;
  assert.ok(doc.querySelector(m.target.dom));
});

test("hire form: the local machine reads as its localLabel", async () => {
  const { host } = dom();
  const { HireForm } = await import("../renderer/ui/new_room.js");
  const w = welcomeWorld();
  const form = new HireForm({ host, request: async () => [], connected: () => true, getState: () => w, onHired() {}, localLabel: "Welcome" });
  form.open(WELCOME.blogRoom);
  assert.match(form.subEl.textContent, /^Welcome · /);
});

test("the folder the tour types resolves in the fake world", async () => {
  const { resolveFolder } = await import("../renderer/ui/new_room.js");
  const { fakeListDirs } = await import("../renderer/fakeworld.js");
  const r = await resolveFolder(async (op, a) => fakeListDirs(welcomeWorld(), a), null, "~/workspace/my_office");
  assert.deepEqual(r, { folder: "/Users/demo/workspace/my_office" });
});

test("message step: their agent's chat starts with the suggested line, once; never over their own text", async () => {
  const lines = await import("../renderer/tour/lines.js");
  const r = run();
  const { doc } = { doc: r.host.ownerDocument };
  r.tour.own = "tf2"; r.tour.step = "message";
  const input = doc.createElement("textarea"), drafts = [];
  input.addEventListener("input", () => drafts.push(input.value));
  r.ui.panel.active = { address: "tf2", root: doc.createElement("aside"), input };
  r.frame();
  assert.equal(input.value, lines.suggestedOwnMessage);
  assert.deepEqual(drafts, [lines.suggestedOwnMessage]);
  input.value = ""; r.frame();
  assert.equal(input.value, "", "once");
  r.tour.step = "find";
  const other = doc.createElement("textarea"); other.value = "my own words";
  r.ui.panel.active = { address: WELCOME.colleague, root: doc.createElement("aside"), input: other };
  r.frame();
  assert.equal(other.value, "my own words");
});

test("the step after the space step shows with no drawer open (nothing throws into the op)", () => {
  const r = run();
  r.tour.step = "space";
  r.tour.on({ type: "op", op: "new_room", args: { app: "akemi" }, result: { address: "tf2", room: "sp-new1" } });
  assert.equal(r.tour.step, "message");
  assert.match(r.text(), /your agent/i);
});

test("no office scene in the welcome world: the tour finishes at once; never in the real office", () => {
  const calls = [];
  assert.equal(noSceneFinish({ welcome: true, office: undefined, finish: () => calls.push(1) }), true);
  assert.equal(calls.length, 1);
  assert.equal(noSceneFinish({ welcome: true, office: {}, finish: () => calls.push(1) }), false);
  assert.equal(noSceneFinish({ welcome: false, office: undefined, finish: () => calls.push(1) }), false);
  assert.equal(calls.length, 1);
});

// ---- the welcome world names the local machine "Welcome" everywhere ----
test("dock: the Spaces list heading and the empty floor use localLabel", async () => {
  const { host } = dom();
  const { Dock } = await import("../renderer/ui/dock.js");
  const mkDock = (localLabel) => new Dock({ host, getState: () => welcomeWorld(), getFloor: () => null, request: async () => ({}), actions: {}, localLabel });
  const d = mkDock("Welcome");
  d.toggleList(true); d.update();
  assert.match(d.list.querySelector(".dock-head").textContent, /^Welcome · 2 spaces/);
  assert.match(d.emptyTitle.textContent, /^Welcome /);
  const plain = mkDock(undefined);
  plain.toggleList(true); plain.update();
  assert.match(plain.list.querySelector(".dock-head").textContent, /^Local · /);
});

test("chat drawer header and inbox use localLabel; default stays Local", async () => {
  const { host, win } = dom();
  globalThis.innerWidth ??= 1200;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const { inboxItems } = await import("../renderer/ui/inbox.js");
  const w = welcomeWorld();
  const c = new Conversations({ host, getState: () => w, markdown: createMarkdown(win), request: async () => [], drafts: { get: () => "", set() {} }, localLabel: "Welcome", motion: () => false });
  const p = c.open(WELCOME.blogAgent);
  assert.match(p.subEl.textContent, /^Welcome · blog/);
  const plain = new Conversations({ host, getState: () => w, markdown: createMarkdown(win), request: async () => [], drafts: { get: () => "", set() {} }, motion: () => false });
  assert.match(plain.open(WELCOME.colleague).subEl.textContent, /^Local · api-server/);
  const st = { ...w, inbox: [{ address: WELCOME.colleague, kind: "done", since: 1 }] };
  assert.equal(inboxItems(st, { localLabel: "Welcome" })[0].floor, "Welcome");
  assert.equal(inboxItems(st)[0].floor, "Local");
});

test("floors: no ＋ (new floor) tab without onAdd, as in the welcome world", async () => {
  const { doc } = dom();
  const { Floors } = await import("../renderer/floors.js");
  const office = { setFloor() {}, setPlan() {}, applyWorld() {}, apply() {}, people: null };
  const tabs = (onAdd) => {
    const host = doc.createElement("div");
    const f = new Floors({ office: new Proxy(office, { get: (o, k) => o[k] ?? (() => {}) }), host, onAdd, localLabel: "Welcome" });
    f.setWorld(welcomeWorld());
    return host;
  };
  assert.equal(tabs(null).querySelector(".floor-tab.add"), null);
  assert.ok(tabs(() => {}).querySelector(".floor-tab.add"));
});

// ---- the welcome world keeps nothing: the drawers' memory (views, drafts, terminal widths) lives in memory ----
test("welcome world: step 3 opens their agent's chat even when localStorage remembers a terminal; the tour writes nothing there", async () => {
  const d = new JSDOM("<!doctype html><body><div id=ui></div></body>", { url: "http://localhost/", pretendToBeVisual: true });
  globalThis.document = d.window.document; globalThis.innerWidth = 3000;
  const saved = globalThis.localStorage; globalThis.localStorage = d.window.localStorage;
  const { VIEWS_KEY } = await import("../renderer/ui/views.js");
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { TerminalDrawer } = await import("../renderer/ui/terminal.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const { fakeOps, fakeTerm } = await import("../renderer/fakeworld.js");
  const { drawerMemory } = await import("../renderer/tour/run.js");
  localStorage.setItem(VIEWS_KEY, JSON.stringify({ tf2: "terminal" }));   // left by an earlier tour's step 6
  localStorage.setItem("shinazabu.lang", "en");
  const dump = () => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]));
  const before = dump();
  let w = welcomeWorld();
  const ops = fakeOps(() => w, () => {}, { setWorld: (x) => { w = x; } });
  const { address } = await ops("new_room", { folder: "~/workspace/my_office", app: "akemi" });
  assert.equal(address, "tf2");
  globalThis.Terminal = function () { this.cols = 90; this.rows = 20; this.loadAddon = () => {}; this.open = () => {}; this.onData = () => {}; this.write = () => {}; this.dispose = () => {}; this.focus = () => {}; this.registerLinkProvider = () => {}; this.attachCustomKeyEventHandler = () => {}; };
  globalThis.FitAddon = { FitAddon: function () { this.fit = () => {}; } };
  try {
    const mem = drawerMemory({ welcome: true });
    const c = new Conversations({ host: d.window.document.getElementById("ui"), getState: () => w, markdown: createMarkdown(d.window), request: async () => [],
      term: fakeTerm(), motion: () => false, views: mem.views, drafts: mem.drafts, storage: mem.storage });
    assert.ok(!(c.open("tf2") instanceof TerminalDrawer), "step 3: the chat");
    mem.drafts.set("tf2", "half a message");
    const tp = c.switchView("tf2", "terminal");   // step 6
    assert.ok(tp instanceof TerminalDrawer);
    tp.prefW = 700;
    c.panels.slice().forEach((p) => p.close());
    assert.ok(c.open("tf2") instanceof TerminalDrawer, "remembered within the tour");
    assert.equal(c.panels[0].prefW, 700, "the width too");
    mem.forget("tf2");
    await new Promise((r) => setTimeout(r, 350));   // the drafts' delayed save
    assert.deepEqual(dump(), before, "nothing written to localStorage");
    assert.equal(drawerMemory({ welcome: false }).storage, localStorage, "the real office keeps using localStorage");
  } finally {
    delete globalThis.Terminal; delete globalThis.FitAddon; globalThis.localStorage = saved;
  }
});

test("dev --world welcome without a scene does not finish (it would only reopen the tour, again and again)", () => {
  const calls = [];
  assert.equal(noSceneFinish({ welcome: true, dev: true, office: undefined, finish: () => calls.push(1) }), false);
  assert.equal(calls.length, 0);
});

// ---- revision 1 wiring: the camera lesson from real input, the intro's fly-ins, drawers, inbox picks ----

/** OrbitControls as the tour sees it: object (the camera), target, and start / change / end events. */
function fakeControls() {
  const fns = {};
  const c = {
    object: { position: { x: 20, y: 20, z: 20 } }, target: { x: 0, y: 0, z: 0 },
    addEventListener: (type, fn) => { (fns[type] ??= new Set()).add(fn); },
    removeEventListener: (type, fn) => { fns[type]?.delete(fn); },
    emit: (type) => { for (const fn of [...(fns[type] ?? [])]) fn({ type }); },
    // a user gesture: start, the move (a change per step), end
    gesture(move) { c.emit("start"); move(c); c.emit("change"); c.emit("end"); },
  };
  return c;
}
/** An office stand-in: controls, setView calls recorded, people.where / summon. */
function fakeOffice() {
  const views = [], summoned = [];
  const controls = fakeControls();
  return {
    views, summoned, controls,
    setView: (name, at) => { views.push(at ? [name, { x: at.x, z: at.z }] : [name]); controls.emit("change"); return true; },
    people: { where: (a) => (a === WELCOME.blogAgent ? { x: 3, y: 0, z: 4 } : null), summon: (a) => { summoned.push(a); return true; }, select() {} },
  };
}
const fakePlan = () => ({ zones: { [WELCOME.blogRoom]: { sign: { pos: [1, 2] } } },
  seats: { [WELCOME.blogShell]: { pos: [5, 6], desk: [5, 7] }, [WELCOME.blogAgent]: { pos: [7, 8], desk: [7, 9] } } });
const toCamera = (r) => { while (r.tour.step === "welcome") r.tour.next(); r.frame(); };

test("programmatic camera moves do not tick the checklist", () => {
  const office = fakeOffice();
  const r = run({ office, floors: { plan: fakePlan() } });
  toCamera(r);
  assert.equal(r.tour.step, "camera");
  const c = office.controls;
  // setView / a glide: the camera moves and change fires, but no start (OrbitControls sends start for user input only)
  c.object.position = { x: 5, y: 30, z: 2 }; c.target = { x: 3, y: 0, z: 1 }; c.emit("change");
  office.setView("default");
  r.frame();
  assert.deepEqual(r.tour.camera, { rotate: false, pan: false, zoom: false });
});

test("user rotate/pan/zoom tick the checklist", () => {
  const office = fakeOffice();
  const r = run({ office, floors: { plan: fakePlan() } });
  toCamera(r);
  const c = office.controls;
  c.gesture((k) => { k.object.position = { x: 28, y: 20, z: 5 }; });   // round the target: same distance? close enough, azimuth turns
  assert.deepEqual(r.tour.camera, { rotate: true, pan: false, zoom: false });
  c.gesture((k) => { k.object.position = { x: 33, y: 20, z: 10 }; k.target = { x: 5, y: 0, z: 5 }; });   // both slide together
  assert.deepEqual(r.tour.camera, { rotate: true, pan: true, zoom: false });
  assert.match(r.host.querySelector(".coach-check").textContent, /Rotate/i);
  c.gesture((k) => { k.object.position = { x: 5 + 14, y: 10, z: 5 + 2.5 }; });   // straight in toward the target
  assert.equal(r.tour.step, "space", "all three: on to the space step");
});

test("intro page changes fly the camera", () => {
  const office = fakeOffice();
  const r = run({ office, floors: { plan: fakePlan() } });
  assert.ok(office.summoned.includes(WELCOME.blogAgent), "the blog agent is kept near its desk for the intro");
  r.tour.next();   // page 1: the floor tab, no move
  assert.deepEqual(office.views, []);
  r.tour.next();   // page 2: the sign
  assert.deepEqual(office.views.at(-1), ["person", { x: 1, z: 2 }]);
  r.tour.next();   // page 3: the agent's seat (it is held there), not where it is walking now
  assert.deepEqual(office.views.at(-1), ["person", { x: 7, z: 8 }]);
  r.tour.next();   // page 4: the terminal's desk
  assert.deepEqual(office.views.at(-1), ["person", { x: 5, z: 6 }]);
  r.tour.next();   // page 5: the toolbar, back to the default view
  assert.deepEqual(office.views.at(-1), ["default"]);
  assert.equal(office.views.length, 4);
  r.tour.next(); r.frame();
  assert.equal(r.tour.step, "camera");
  assert.deepEqual(r.tour.camera, { rotate: false, pan: false, zoom: false }, "the fly-ins never tick the camera lesson");
});

test("close gets the drawer count, folded strips counted; none open: straight on to find", () => {
  const r = run();
  const doc = r.host.ownerDocument;
  const strip = doc.createElement("aside"); strip.className = "convo folded";
  r.ui.panel.panels = [{ address: "tf2", root: doc.createElement("aside") }, { address: WELCOME.colleague, root: strip }];
  r.tour.own = "tf2"; r.tour.step = "message";
  r.tour.on({ type: "op", op: "send", args: { address: "tf2", text: "hi" } });
  r.flushOne();
  assert.equal(r.tour.step, "close");
  r.ui.panel.panels = r.ui.panel.panels.slice(1); r.frame();
  assert.equal(r.tour.step, "close", "a folded strip still counts as open");
  r.ui.panel.panels = []; r.frame();
  assert.equal(r.tour.step, "find");
  const u = run();
  u.tour.own = "tf2"; u.tour.step = "message";
  u.tour.on({ type: "op", op: "send", args: { address: "tf2", text: "hi" } });
  u.flushOne();
  assert.equal(u.tour.step, "find");
});

test("tidy gets the drawer count", () => {
  const r = run();
  const { doc } = { doc: r.host.ownerDocument };
  const strip = doc.createElement("aside"); strip.className = "convo folded";
  r.ui.panel.panels = [{ address: "tf2", root: doc.createElement("aside") }, { address: WELCOME.colleague, root: strip }];
  r.tour.own = "tf2"; r.tour.ownRoom = "sp-new1"; r.tour.step = "terminal";
  r.tour.on({ type: "menu", address: "tf2", choice: 1 });
  assert.equal(r.tour.step, "tidy");
  r.ui.panel.panels = r.ui.panel.panels.slice(1); r.frame();
  assert.equal(r.tour.step, "tidy", "a folded strip still counts as open");
  r.ui.panel.panels = []; r.frame();
  assert.equal(r.tour.step, "shell");
  // no drawer open when tidy starts: straight on
  const u = run();
  u.tour.own = "tf2"; u.tour.step = "terminal";
  u.tour.on({ type: "menu", address: "tf2", choice: 1 });
  assert.equal(u.tour.step, "shell");
});

test("inbox pick of own ends the tour", async () => {
  const { inboxItems } = await import("../renderer/ui/inbox.js");
  const r = run();
  r.tour.own = WELCOME.blogAgent; r.tour.shell = "sh1"; r.tour.step = "dev";
  r.tour.on({ type: "autotyped", address: "sh1" });
  r.flush();
  assert.equal(r.tour.step, "done");
  const items = inboxItems(r.world());
  assert.ok(items.some((i) => i.address === WELCOME.blogAgent && i.kind === "done"), "their agent's done entry is in the inbox list");
  r.tour.on({ type: "pick", address: WELCOME.colleague });
  assert.equal(r.tour.step, "done", "someone else: still waiting");
  r.tour.on({ type: "pick", address: WELCOME.blogAgent });
  assert.equal(r.tour.step, "end");
});

test("find step: the focused chat composer lets go, so holding Space shows the name tags", () => {
  const r = run();
  const doc = r.host.ownerDocument;
  const drawer = doc.createElement("aside"); drawer.className = "convo";
  const box = doc.createElement("textarea"); drawer.append(box); doc.body.append(drawer);
  box.focus();
  assert.equal(doc.activeElement, box);
  r.tour.own = "tf2"; r.tour.step = "message";
  r.tour.on({ type: "op", op: "send", args: { address: "tf2", text: "hi" } });
  r.flush();
  assert.equal(r.tour.step, "find");
  assert.notEqual(doc.activeElement, box);
});

test("skip during intro removes the mask", () => {
  const r = run();
  r.tour.next(); r.tour.next();
  assert.ok(r.host.querySelector(".coach-mask"), "the intro masks the page");
  r.host.querySelector(".coach-skip").click();
  assert.equal(r.tour.step, "end");
  assert.equal(r.host.querySelector(".coach-mask"), null);
});

test("intro page 3 without a seat for the agent: where it is now", () => {
  const office = fakeOffice();
  const plan = fakePlan(); delete plan.seats[WELCOME.blogAgent];
  const r = run({ office, floors: { plan } });
  r.tour.next(); r.tour.next(); r.tour.next();
  assert.deepEqual(office.views.at(-1), ["person", { x: 3, z: 4 }]);
});

test("skip during a zoomed-in intro page puts the camera back; the camera lesson does not tick from it", () => {
  for (const page of [2, 3, 4]) {
    const office = fakeOffice();
    const r = run({ office, floors: { plan: fakePlan() } });
    for (let i = 0; i < page; i++) r.tour.next();
    assert.equal(office.views.at(-1)[0], "person", `page ${page} zoomed in`);
    r.host.querySelector(".coach-skip").click();
    assert.equal(r.tour.step, "end");
    assert.deepEqual(office.views.at(-1), ["default"], `page ${page}: back to the default view`);
    assert.deepEqual(r.tour.camera, { rotate: false, pan: false, zoom: false });
  }
  // skipped before any fly-in: the camera is left alone
  const office = fakeOffice();
  const r = run({ office, floors: { plan: fakePlan() } });
  r.tour.next();
  r.host.querySelector(".coach-skip").click();
  assert.deepEqual(office.views, []);
  // the intro finished: page 5 already went back, nothing more
  const o2 = fakeOffice();
  const r2 = run({ office: o2, floors: { plan: fakePlan() } });
  toCamera(r2);
  assert.deepEqual(o2.views.at(-1), ["default"]);
  assert.equal(o2.views.length, 4);
  assert.deepEqual(r2.tour.camera, { rotate: false, pan: false, zoom: false });
});

test("done step picks: a folded strip click picks own, its × does not, a person click (openPerson) does", () => {
  const setup = () => {
    const r = run();
    const doc = r.host.ownerDocument;
    const picked = donePick({ tour: r.tour, host: r.host });
    const strip = doc.createElement("aside"); strip.className = "convo folded"; strip.dataset.address = "tf2";
    const x = doc.createElement("button"); x.className = "convo-x"; strip.append(x);
    const label = doc.createElement("span"); strip.append(label);
    r.host.append(strip);
    r.tour.own = "tf2"; r.tour.step = "done";
    return { r, picked, strip, x, label };
  };
  const a = setup();
  a.x.click();
  assert.equal(a.r.tour.step, "done", "the strip's × only closes the drawer");
  a.label.click();
  assert.equal(a.r.tour.step, "end", "a click inside the strip picks");
  const b = setup();
  b.strip.dataset.address = "wa-api"; b.strip.click();
  assert.equal(b.r.tour.step, "done", "someone else's strip");
  b.picked("tf2");
  assert.equal(b.r.tour.step, "end", "a person click (openPerson / focusPerson) picks");
  const c = setup();
  c.r.tour.step = "tidy";
  c.picked("tf2"); c.label.click();
  assert.equal(c.r.tour.step, "tidy", "not the done step: nothing");
});

test("each new hands-on step shrinks its ring from the whole window; sub-targets in a step do not", () => {
  const r = run();
  const doc = r.host.ownerDocument;
  for (const cls of ["dock-spaces", "dock-add"]) {
    const el = doc.createElement("button"); el.className = cls;
    el.getBoundingClientRect = () => ({ left: 10, top: 10, width: 60, height: 30, right: 70, bottom: 40 });
    doc.body.append(el);
  }
  const ring = () => r.host.querySelector(".coach-ring:not(.coach-also)");
  for (let i = 0; i < 6; i++) r.tour.next();
  for (const kind of ["rotate", "pan", "zoom"]) r.tour.on({ type: "camera", kind });
  assert.equal(r.tour.step, "space");
  assert.equal(ring().classList.contains("shrinking"), true, "the Spaces button: from the whole window");
  r.clock(1000); r.frame();
  assert.equal(ring().classList.contains("shrinking"), false, "settled");
  r.ui.dock.listOpen = true; r.frame();
  assert.match(r.text(), /New space/i);
  assert.equal(ring().classList.contains("shrinking"), false, "a sub-target in the same step appears in place");
});

test("the drawers leave the left free for the hint card: at least MIN_LEFT_FREE, more when the card is wider", async () => {
  const { MIN_LEFT_FREE } = await import("../renderer/ui/conversations.js");
  const r = run({ leftFree: [] });
  const win = r.host.ownerDocument.defaultView;
  let max = "360px";
  win.getComputedStyle = () => ({ left: "20px", maxWidth: max });
  for (let i = 0; i < 5; i++) r.tour.next();
  r.frame();
  assert.deepEqual(r.leftFree, [], "the intro's card is not docked: nothing yet");
  r.tour.next(); r.frame();
  assert.deepEqual(r.leftFree, [MIN_LEFT_FREE], "a narrow card: the floor");
  max = "520px"; win.dispatchEvent(new win.Event("resize")); r.frame();
  assert.deepEqual(r.leftFree, [MIN_LEFT_FREE, 560], "a wider card (a bigger window): its room");
  r.frame(); r.frame();
  assert.equal(r.leftFree.length, 2, "told only on a change");
});
