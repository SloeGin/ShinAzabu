// F7 · new space / hire / ports / settings: validation, exact op payloads, folder completion, double submit, jsdom wiring.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { machineChoices, dirPrefix, suggestions, resolveFolder, newRoomArgs, hireArgs, FolderCompleter, baseName, relTime, SessionPicker } from "../renderer/ui/new_room.js";
import { floorPorts, shownRoom, ShownSync, localUrl } from "../renderer/ui/ports.js";
import { settingsArgs, formValues } from "../renderer/ui/settings.js";
import { isTransport } from "../renderer/ui/dialog.js";
import { demoWorld, fakeOps, fakeForwards, fakeListDirs } from "../renderer/fakeworld.js";

const REMOTE = "10.0.0.20";
const tick = () => new Promise((r) => setImmediate(r));
const later = () => { let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); return { p, res, rej }; };

function dom() {
  const d = new JSDOM("<!doctype html><body><div id=ui></div></body>", { pretendToBeVisual: true });
  globalThis.document = d.window.document;
  return { d, host: d.window.document.getElementById("ui"), win: d.window };
}
const key = (win, el, o) => el.dispatchEvent(new win.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...o }));
/** request() that records calls; handlers[op] may be a value, a function or a promise factory. */
function recorder(handlers = {}) {
  const calls = [];
  const request = (op, args) => { calls.push([op, structuredClone(args)]); const h = handlers[op]; return Promise.resolve(typeof h === "function" ? h(args) : h ?? null); };
  return { calls, request, ops: (op) => calls.filter((c) => c[0] === op).map((c) => c[1]) };
}

// ---- pure: machines, folders, payloads ----
test("machineChoices: local first, then machines by name; temporary ones left out; offline marked", () => {
  const st = { rooms: [], machines: [{ name: "zeta", state: "connected" }, { name: "alpha", state: "offline" }, { name: "sandbox", state: "connected", temporary: true }] };
  assert.deepEqual(machineChoices(st).map((c) => [c.machine, c.online]), [[null, true], ["alpha", false], ["zeta", true]]);
});

test("folder prefixes and suggestions: home by default, recents first, directories only, no duplicates", () => {
  assert.equal(dirPrefix(""), "~/");
  assert.equal(dirPrefix("  /srv/x "), "/srv/x");
  assert.equal(dirPrefix("~"), "~");
  assert.equal(dirPrefix("work/a"), "~/work/a");
  const s = suggestions("~/work/he", { dirs: ["/h/work/herdr/", "/h/work/hello.txt", "/h/work/helm/"], recentFolders: ["/h/work/herdr", "/h/other"] });
  assert.deepEqual(s, [{ kind: "recent", path: "/h/work/herdr" }, { kind: "dir", path: "/h/work/helm/" }]);
  assert.deepEqual(suggestions("", { dirs: null, recentFolders: [1, "/a"] }), [{ kind: "recent", path: "/a" }]);
  assert.equal(baseName("/Users/demo/work/shinazabu/"), "shinazabu");
  assert.equal(baseName("~"), "~");
});

test("resolveFolder: absolute paths and ~ paths must exist as directories (one list_dirs each)", async () => {
  const w = demoWorld();
  const r = recorder({ list_dirs: (a) => fakeListDirs(w, a) });
  assert.deepEqual(await resolveFolder(r.request, null, "/Users/demo/work/shinazabu/"), { folder: "/Users/demo/work/shinazabu" });
  assert.deepEqual(await resolveFolder(r.request, null, "~/work/sketchbook"), { folder: "/Users/demo/work/sketchbook" });
  assert.deepEqual(await resolveFolder(r.request, REMOTE, "~"), { folder: "/home/demo" });
  assert.deepEqual(await resolveFolder(r.request, REMOTE, "work/scratch"), { folder: "/home/demo/work/scratch" });
  assert.match((await resolveFolder(r.request, null, "/Users/demo/work/shin")).error, /找不到/); // only a prefix of shinazabu
  assert.match((await resolveFolder(r.request, null, "")).error, /请选/);
  assert.deepEqual(r.calls.map((c) => c[1]), [
    { machine: null, prefix: "/Users/demo/work/shinazabu" }, { machine: null, prefix: "~/work/sketchbook" },
    { machine: REMOTE, prefix: "~" }, { machine: REMOTE, prefix: "~/work/scratch" }, { machine: null, prefix: "/Users/demo/work/shin" },
  ]);
  const bad = await resolveFolder(() => Promise.reject(new Error("offline")), null, "/x");
  assert.match(bad.error, /没法检查.*offline/);
});

test("new_room args: exact shape; resume only for an agent that can resume; empty name = Herdr's naming; validation", () => {
  assert.deepEqual(newRoomArgs({ machine: REMOTE, folder: "/home/demo/work/x", app: "claude", name: "" }),
    { args: { machine: REMOTE, folder: "/home/demo/work/x", app: "claude", name: "" } });
  assert.deepEqual(newRoomArgs({ machine: undefined, folder: "/f", app: "codex", resume: "", name: " 新项目 " }), { args: { machine: null, folder: "/f", app: "codex", name: "新项目" } });
  assert.deepEqual(newRoomArgs({ folder: "/f", app: "codex", resume: "s1" }), { args: { machine: null, folder: "/f", app: "codex", name: "", resume: "s1" } });
  assert.deepEqual(newRoomArgs({ folder: "/f", app: "antigravity", resume: "a1" }), { args: { machine: null, folder: "/f", app: "antigravity", name: "", resume: "a1" } });
  assert.deepEqual(newRoomArgs({ folder: "/f", app: "shell", resume: "s1" }), { args: { machine: null, folder: "/f", app: "shell", name: "" } });
  assert.match(newRoomArgs({ folder: "/f", app: "vim" }).error, /Claude/);
  assert.match(newRoomArgs({ folder: "rel", app: "claude" }).error, /目录/);
  assert.match(newRoomArgs({ folder: "/f", app: "claude", name: "a\nb" }).error, /换行/);
  assert.match(newRoomArgs({ folder: "/f", app: "claude", name: "x".repeat(81) }).error, /太长/);
});

test("hire args: the room id (the backend looks it up), app, name when given, resume for agents only", () => {
  const w = demoWorld();
  const room = w.rooms.find((r) => r.machine === REMOTE && r.online);
  assert.deepEqual(hireArgs(room, { app: "codex", name: "" }), { args: { roomId: room.id, app: "codex" } });
  assert.deepEqual(hireArgs(room, { app: "claude", resume: "c1" }), { args: { roomId: room.id, app: "claude", resume: "c1" } });
  assert.deepEqual(hireArgs(room, { app: "antigravity", name: "agy" }), { args: { roomId: room.id, app: "antigravity", name: "agy" } });
  assert.deepEqual(hireArgs(room, { app: "shell", name: "ops", resume: "c1" }), { args: { roomId: room.id, app: "shell", name: "ops" } });
  assert.match(hireArgs(null, { app: "claude" }).error, /不在/);
  assert.match(hireArgs({ ...room, online: false }, { app: "claude" }).error, /离线/);
});

test("settings: exact settings_set args, form values from config", () => {
  assert.deepEqual(settingsArgs({ notifications: true, sound: false }).args, { settings: { agentView: "chat", chatHistory: 5, notifications: true, sound: false, realWeather: true, weatherCity: "", language: "en", theme: "azabu" } });
  assert.deepEqual(settingsArgs({ realWeather: false, weatherCity: "  上海 " }).args.settings.weatherCity, "上海");
  assert.ok(settingsArgs({ weatherCity: "x".repeat(81) }).error);
  assert.ok(settingsArgs({ weatherCity: "a\nb" }).error);
  assert.equal(settingsArgs({ agentView: "terminal" }).args.settings.agentView, "terminal");
  assert.equal(settingsArgs({ agentView: "x" }).args.settings.agentView, "chat");
  assert.equal("terminalTemplate" in settingsArgs({}).args.settings, false, "the template is gone");
  assert.deepEqual(formValues({}), { agentView: "chat", chatHistory: 5, notifications: true, sound: true, realWeather: true, weatherCity: "", language: "en", theme: "azabu" }); // absent = on (notify.js)
  assert.deepEqual(formValues({ terminalTemplate: "kitty -e sh -c {cmd}", agentView: "terminal", notifications: false, sound: false, realWeather: false, weatherCity: "Toronto" }), { agentView: "terminal", chatHistory: 5, notifications: false, sound: false, realWeather: false, weatherCity: "Toronto", language: "en", theme: "azabu" });
  assert.equal(formValues({ agentView: "bogus" }).agentView, "chat");
  assert.equal(formValues({ chatHistory: 12 }).chatHistory, 12);
  assert.equal(formValues({ chatHistory: 99 }).chatHistory, 20);
  assert.equal(settingsArgs({ chatHistory: "0" }).args.settings.chatHistory, 1);
  assert.equal(settingsArgs({ chatHistory: 8 }).args.settings.chatHistory, 8);
});

// ---- folder completion ----
function fakeTimers() {
  let id = 0; const q = new Map();
  return { set: (f, ms) => { q.set(++id, f); return id; }, clear: (i) => q.delete(i), pending: () => q.size, flush: () => { const fs = [...q.values()]; q.clear(); fs.forEach((f) => f()); } };
}

test("folder completion is debounced: a burst of keystrokes asks once, with the last value", async () => {
  const timers = fakeTimers();
  const r = recorder({ list_dirs: { dirs: ["/a/b/"], recentFolders: [] } });
  const seen = [];
  const c = new FolderCompleter({ request: r.request, onResult: (items, v) => seen.push([v, items.length]), timers });
  for (const v of ["/", "/a", "/a/", "/a/b"]) c.input(v, null);
  assert.equal(r.calls.length, 0);
  assert.equal(timers.pending(), 1);
  timers.flush(); await tick();
  assert.deepEqual(r.ops("list_dirs"), [{ machine: null, prefix: "/a/b" }]);
  assert.deepEqual(seen, [["/a/b", 1]]);
});

test("folder completion: an older list_dirs answer never overwrites a newer one", async () => {
  const timers = fakeTimers();
  const slow = later(), fast = later();
  const answers = [slow, fast];
  const seen = [];
  const c = new FolderCompleter({ request: () => answers.shift().p, onResult: (items, v) => seen.push([v, items.map((i) => i.path)]), timers });
  c.input("/old", null); timers.flush();
  c.input("/new", REMOTE); timers.flush();
  await tick();
  fast.res({ dirs: ["/new-dir/"], recentFolders: [] }); await tick();
  slow.res({ dirs: ["/old-dir/"], recentFolders: [] }); await tick();
  assert.deepEqual(seen, [["/new", ["/new-dir/"]]]);
  assert.deepEqual(c.items, [{ kind: "dir", path: "/new-dir/" }]);
  // a failure of a stale request is ignored too; cancel() makes everything in flight stale
  const late = later();
  const c2 = new FolderCompleter({ request: () => late.p, onResult: () => seen.push("x"), timers });
  c2.now("/q"); c2.cancel(); late.rej(new Error("gone")); await tick();
  assert.equal(seen.length, 1);
});

// ---- ports ----
test("floor ports from a forwards world fixture: each space's own ports, the others, live forwards, pending marks, vanished ports", () => {
  const w = demoWorld();
  const chart = w.rooms.find((r) => r.name === "star-chart");
  assert.deepEqual(Object.keys(fakeForwards(w.rooms)).sort(), w.rooms.filter((r) => r.machine).map((r) => r.id).sort());
  const v = floorPorts(w, REMOTE);
  assert.equal(v.ok, true); assert.equal(v.scanned, true);
  // only spaces with ports of their own are listed
  assert.deepEqual(v.spaces.map((s) => s.room.id), [chart.id]);
  assert.deepEqual(v.spaces[0].rows.map((r) => [r.port, r.proc, r.forward?.local ?? null]), [[3000, "node", null], [5173, "node", 5173], [8000, "python3", 8000]]);
  assert.deepEqual(v.other.map((r) => r.port), [5432, 6379, 9090]);
  assert.deepEqual(v.spaces[0].rows[1].forward, { address: "t901", local: 5173 });
  // a second space with ports of its own gets a section too; its ports leave the others
  const two = structuredClone(w), home = two.rooms.find((r) => r.machine === REMOTE && r.name === "~");
  two.forwards[home.id].mine = [two.forwards[home.id].other.find((x) => x.port === 9090)];
  two.forwards[home.id].other = two.forwards[home.id].other.filter((x) => x.port !== 9090);
  two.forwards[chart.id].other = two.forwards[chart.id].other.filter((x) => x.port !== 9090);
  const v2 = floorPorts(two, REMOTE);
  assert.deepEqual(v2.spaces.map((s) => [s.room.id, s.rows.map((r) => r.port)]), [[chart.id, [3000, 5173, 8000]], [home.id, [9090]]]);
  assert.deepEqual(v2.other.map((r) => r.port), [5432, 6379]);
  // pending start with a known local port shows as forwarded until the world has it; a pending stop until it is gone
  const now = 1000;
  const p = floorPorts(w, REMOTE, { pending: { 3000: { kind: "start", local: 3001, address: "t9", at: now }, 5173: { kind: "stop", at: now } }, now: now + 10 }).spaces[0].rows;
  assert.deepEqual([p[0].pending, p[0].forward], ["start", { address: "t9", local: 3001 }]);
  assert.equal(p[1].pending, "stop");
  assert.equal(floorPorts(w, REMOTE, { pending: { 3000: { kind: "start", at: now } }, now: now + 20000 }).spaces[0].rows[0].pending, null); // expired
  // the remote port went away: its forward is listed apart until the backend stops it
  const gone = structuredClone(w);
  gone.forwards[chart.id].mine = gone.forwards[chart.id].mine.filter((x) => x.port !== 8000);
  assert.deepEqual(floorPorts(gone, REMOTE).spaces[0].orphans.map((r) => [r.port, r.gone, r.forward.local]), [[8000, true, 8000]]);
  // the backend stopped it: no row, no forward
  gone.forwards[chart.id].forwards = gone.forwards[chart.id].forwards.filter((x) => x.port !== 8000);
  assert.deepEqual(floorPorts(gone, REMOTE).spaces[0].orphans, []);
  // not scanned yet / unreachable machine / the local floor has no forwards
  assert.equal(floorPorts({ ...w, forwards: {} }, REMOTE).scanned, false);
  const down = structuredClone(w);
  for (const r of down.rooms) if (r.machine === REMOTE) down.forwards[r.id] = { mine: [], other: [], ok: false, forwards: [] };
  assert.equal(floorPorts(down, REMOTE).ok, false);
  assert.equal(floorPorts(down, REMOTE).scanned, true, "a failed scan is a scan");
  // published before the machine's first scan: not scanned yet (not "cannot scan")
  const early = structuredClone(down);
  for (const r of early.rooms) if (r.machine === REMOTE) early.forwards[r.id].scanned = false;
  assert.equal(floorPorts(early, REMOTE).scanned, false);
  assert.equal(floorPorts(w, null).scanned, false);
  assert.equal(localUrl(5173), "http://localhost:5173/");
});

test("set_shown: only the open ports panel's remote room on the shown floor, else null (no scan while closed); sent once", async () => {
  const w = demoWorld();
  const chart = w.rooms.find((r) => r.name === "star-chart"), home = w.rooms.find((r) => r.machine === REMOTE && r.name === "~");
  assert.equal(shownRoom(w, null, chart.id), null);
  assert.equal(shownRoom(w, REMOTE), null); // panel closed: nothing is scanned, even on a remote floor
  assert.equal(shownRoom(w, REMOTE, null), null);
  assert.equal(shownRoom(w, REMOTE, home.id), home.id);
  assert.equal(shownRoom(w, REMOTE, chart.id), chart.id);
  assert.equal(shownRoom(w, REMOTE, "sp-office"), null); // not on this floor
  assert.equal(shownRoom(w, null, "sp-office"), null); // local rooms need no scan
  const r = recorder();
  const s = new ShownSync(r.request);
  s.sync(chart.id); s.sync(chart.id); s.sync(null); s.sync(null);
  s.reset(); s.sync(null); // after a reconnect the backend has forgotten it
  await tick();
  assert.deepEqual(r.ops("set_shown"), [{ room: chart.id }, { room: null }, { room: null }]);
});

test("ports panel (jsdom): every space with ports, then the other ports; forward/stop/open send the exact args, a double click starts once", async () => {
  const { host } = dom();
  const { PortsPanel } = await import("../renderer/ui/ports.js");
  const ref = { w: demoWorld() };
  const chart = ref.w.rooms.find((r) => r.name === "star-chart"), home = ref.w.rooms.find((r) => r.machine === REMOTE && r.name === "~");
  // ~ has a port of its own too: two sections
  ref.w.forwards[home.id].mine = [ref.w.forwards[home.id].other.find((x) => x.port === 9090)];
  for (const id of [home.id, chart.id]) ref.w.forwards[id].other = ref.w.forwards[id].other.filter((x) => x.port !== 9090);
  const start = later();
  const r = recorder({ forward_start: () => start.p });
  const rooms = [];
  const panel = new PortsPanel({ host, getState: () => ref.w, request: r.request, getFloor: () => REMOTE, onRoom: (id) => rooms.push(id) });
  panel.open();
  assert.equal(panel.roomId, chart.id, "the first online space is the one scanned for");
  assert.deepEqual(rooms, [chart.id]);
  assert.equal(panel.root.querySelector("select"), null, "no space picker");
  const secs = [...panel.body.querySelectorAll(".ports-sec")];
  assert.deepEqual(secs.map((x) => x.querySelector(".ports-sec-name")?.textContent), ["star-chart", "~"]);
  const rows = [...panel.body.querySelectorAll(".ports-row")];
  assert.deepEqual(rows.map((x) => x.dataset.port), ["3000", "5173", "8000", "9090"]); // others folded
  assert.match(panel.titleEl.textContent, new RegExp(REMOTE.replace(/\./g, "\\.")));
  assert.match(rows[1].textContent, /→ localhost:5173/);
  const b = (port, act) => panel.body.querySelector(`.ports-row[data-port="${port}"] button[data-act="${act}"]`);
  b(5173, "open").click();
  b(8000, "stop").click();
  b(3000, "start").click();
  b(3000, "start")?.click(); // already pending: the button is gone; a direct second call is ignored as well
  assert.equal(await panel.start(3000), false);
  b(9090, "start").click();   // ~'s own port: forwarded for ~
  start.res({ address: "t77", local: 3000 }); await tick(); await tick();
  assert.deepEqual(r.calls.filter((c) => c[0] !== "set_shown"), [
    ["open_url", { url: "http://localhost:5173/" }],
    ["forward_stop", { address: "t902" }],
    ["forward_start", { roomId: chart.id, port: 3000 }],
    ["forward_start", { roomId: home.id, port: 9090 }],
  ]);
  assert.match(panel.body.querySelector('.ports-row[data-port="3000"]').textContent, /localhost:3000/);
  assert.match(panel.body.querySelector('.ports-row[data-port="8000"]').textContent, /正在停止/);
  // the other ports unfold; one of them forwards for the scanned space
  const more = panel.body.querySelector('button[data-act="more"]');
  assert.match(more.textContent, /显示其他端口（2）/);
  more.click();
  assert.equal(panel.body.querySelectorAll(".ports-row").length, 6);
  b(5432, "start").click(); await tick();
  assert.deepEqual(r.calls.at(-1), ["forward_start", { roomId: chart.id, port: 5432 }]);
  // the backend stopped 8000 (remote port gone): the row just offers Forward again
  ref.w = structuredClone(ref.w);
  ref.w.forwards[chart.id].forwards = ref.w.forwards[chart.id].forwards.filter((x) => x.port !== 8000);
  panel.update();
  assert.ok(b(8000, "start"));
  // names from the world are text, never markup
  ref.w.rooms.find((x) => x.id === chart.id).name = "<img src=x onerror=alert(1)>";
  panel.update();
  assert.equal(panel.body.querySelector("img"), null);
  assert.match(panel.body.textContent, /<img/);
  // opened from ~'s sign: ~ is the space scanned for
  panel.close(); panel.open(home.id);
  assert.equal(panel.roomId, home.id);
  // no space has ports of its own: says so, the others still unfold
  const none = structuredClone(demoWorld());
  for (const r of none.rooms) if (none.forwards[r.id]) { none.forwards[r.id].mine = []; none.forwards[r.id].forwards = []; }
  const p3 = new PortsPanel({ host, getState: () => none, request: r.request, getFloor: () => REMOTE });
  p3.open();
  assert.match(p3.body.textContent, /没有进程在监听端口/);
  assert.ok(p3.body.querySelector('button[data-act="more"]'));
  // a local floor needs no forwarding
  const local = new PortsPanel({ host, getState: () => ref.w, request: r.request, getFloor: () => null });
  local.open("sp-office");
  assert.match(local.body.textContent, /不需要端口转发/);
  assert.equal(local.body.querySelectorAll("button").length, 0);
});

test("relTime: just now, minutes, hours, days", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  assert.equal(relTime(now - 20e3, now), "刚刚");
  assert.equal(relTime(now - 5 * 60e3, now), "5 分钟前");
  assert.equal(relTime(now - 3 * 3600e3, now), "3 小时前");
  assert.equal(relTime(now - 2 * 86400e3, now), "2 天前");
  assert.equal(relTime(0, now), "");
});

test("session picker: New first and default; rows from list_sessions; a stale answer never replaces a newer one; failure or shell → only New", async () => {
  dom();
  const g1 = later(), g2 = later();
  const gates = [g1, g2];
  const r = recorder({ list_sessions: () => gates.shift().p });
  const changes = [];
  const p = new SessionPicker({ request: r.request, onChange: (v) => changes.push(v) });
  const rows = () => [...p.el.querySelectorAll("button")].map((b) => [b.dataset.id, b.classList.contains("on")]);
  assert.deepEqual(rows(), [["", true]]);
  const a = p.load({ machine: null, folder: "/old", app: "claude" });
  const b = p.load({ machine: "vps", folder: "/new", app: "codex" });
  g2.res({ sessions: [{ id: "n1", title: "new one", time: Date.now() - 60e3 }, { id: "n2", title: "", time: 0 }] });
  assert.equal(await b, true);
  g1.res({ sessions: [{ id: "o1", title: "old", time: 1 }] });
  assert.equal(await a, false);
  assert.deepEqual(rows(), [["", true], ["n1", false], ["n2", false]]);
  assert.match(p.el.textContent, /new one · 1 分钟前/);
  assert.match(p.el.textContent, /（无标题）/);
  assert.deepEqual(r.ops("list_sessions")[1], { machine: "vps", folder: "/new", app: "codex" });
  p.el.querySelector('[data-id="n2"]').click();
  assert.equal(p.value, "n2");
  assert.deepEqual(changes, ["n2"]);
  const n = r.calls.length;
  await p.load({ machine: null, folder: "/new", app: "shell" });
  assert.equal(r.calls.length, n, "a shell never asks");
  assert.equal(p.value, "");
  assert.deepEqual(rows(), [["", true]]);
  const bad = new SessionPicker({ request: () => Promise.reject(new Error("offline")) });
  await bad.load({ machine: null, folder: "/f", app: "claude" });
  assert.equal(bad.el.querySelectorAll("button").length, 1);
});

// ---- forms under jsdom ----
async function newRoomForm(handlers = {}, { connected = () => true } = {}) {
  const env = dom();
  const { NewRoomForm } = await import("../renderer/ui/new_room.js");
  const w = demoWorld();
  const r = recorder({ list_dirs: (a) => fakeListDirs(w, a), ...handlers });
  const created = [];
  const timers = fakeTimers();
  const form = new NewRoomForm({ host: env.host, request: r.request, connected, getState: () => w, onCreated: (res, args) => created.push([res, args]), timers });
  return { ...env, form, r, created, w, timers };
}

test("new space form: machine → folder → app + session + name sends the exact new_room args once (double submit ignored)", async () => {
  const gate = later();
  const { form, r, created, win, timers } = await newRoomForm({ new_room: () => gate.p, list_sessions: { sessions: [{ id: "cx1", title: "上次的测试", time: Date.now() - 3600e3 }] } });
  form.open({ machine: null });
  assert.ok(form.isOpen);
  assert.notEqual(win.document.activeElement, form.folder, "opening does not put the caret in the folder field");
  form.pickMachine(REMOTE);
  form.folder.focus(); // the person clicks into it
  form.folder.value = "~/work/scr"; form.folder.dispatchEvent(new win.Event("input"));
  timers.flush(); await tick(); await tick();
  assert.deepEqual(form.completer.items, [{ kind: "recent", path: "/home/demo/work/scratch" }]); // a recent repo, shown once
  key(win, form.folder, { key: "ArrowDown" });
  key(win, form.folder, { key: "Enter" }); // accepts the highlighted suggestion, does not submit
  assert.equal(form.folder.value, "/home/demo/work/scratch");
  assert.equal(r.ops("new_room").length, 0);
  assert.equal(form.name.placeholder, "scratch");
  form.app.buttons.get("codex").click();
  timers.flush(); await tick(); await tick(); await tick();
  assert.deepEqual(r.ops("list_sessions").at(-1), { machine: REMOTE, folder: "/home/demo/work/scratch", app: "codex" });
  form.sessions.el.querySelector('[data-id="cx1"]').click();
  const a = form.submit(), b = form.submit();
  form.submitBtn.click();
  await tick(); await tick();
  assert.ok(form.busy);
  assert.equal(form.submitBtn.disabled, true);
  gate.res({ address: `${REMOTE}/t40`, room: `${REMOTE}/spX` });
  assert.equal(await a, true); assert.equal(await b, false);
  assert.deepEqual(r.ops("new_room"), [{ machine: REMOTE, folder: "/home/demo/work/scratch", app: "codex", name: "", resume: "cx1" }]);
  assert.deepEqual(created, [[{ address: `${REMOTE}/t40`, room: `${REMOTE}/spX` }, r.ops("new_room")[0]]]);
  assert.deepEqual(r.ops("send"), []); // no first task any more
  assert.equal(form.isOpen, false);
  assert.equal(form.folder.value, ""); // a success clears the fields
});

test("new space form: Tab completing the folder drops a picked session (it belonged to the old folder)", async () => {
  const list_dirs = (a) => (a.prefix === "/x/proj" ? { dirs: ["/x/proj/"], recentFolders: [] } : { dirs: ["/x/proj/sub/"], recentFolders: [] });
  const { form, win, timers } = await newRoomForm({ list_dirs, list_sessions: { sessions: [{ id: "s1", title: "old", time: 1 }] } });
  form.open({ machine: null });
  form.folder.focus();
  form.folder.value = "/x/proj"; form.folder.dispatchEvent(new win.Event("input"));
  timers.flush(); await tick(); await tick(); await tick();
  form.sessions.el.querySelector('[data-id="s1"]').click();
  assert.equal(form.sessions.value, "s1");
  form.folder.value = "/x/proj/s";
  await form._tab();
  assert.equal(form.folder.value, "/x/proj/sub/");
  assert.equal(form.sessions.value, "");
});

test("new space form: validation errors and backend errors stay inline; a lost connection never claims nothing happened", async () => {
  const { form, r } = await newRoomForm({ new_room: () => { throw new Error("doc.set conflict"); } });
  form.open({ machine: null });
  form.folder.value = "/nope";
  assert.equal(await form.submit(), false);
  assert.match(form.noteEl.textContent, /找不到这个目录/);
  assert.equal(r.ops("new_room").length, 0);
  form.folder.value = "/Users/demo/work/docs-site";
  assert.equal(await form.submit(), false);
  assert.match(form.noteEl.textContent, /没有建成：doc\.set conflict/);
  assert.ok(form.isOpen);
  const t = await newRoomForm({ new_room: () => Promise.reject(new Error("connection closed")) });
  t.form.open({ machine: null });
  t.form.folder.value = "/Users/demo/work/docs-site";
  await t.form.submit();
  assert.match(t.form.noteEl.textContent, /不确定空间是否已经建好/);
  assert.ok(t.form.isOpen); // survives the backend restart with what was typed
  t.form.reconnected();
  assert.equal(t.form.folder.value, "/Users/demo/work/docs-site");
  assert.equal(t.form.submitBtn.disabled, false);
});

test("new space form: Enter is IME-safe, Esc closes (not while composing; the suggestion list first); offline backend blocks submit", async () => {
  const gate = later();
  const { form, r, win } = await newRoomForm({ new_room: () => gate.p });
  form.open({ machine: null });
  form.folder.value = "/Users/demo/work/docs-site";
  key(win, form.name, { key: "Enter", isComposing: true });
  key(win, form.name, { key: "Enter", keyCode: 229 });
  form.card.dispatchEvent(new win.CompositionEvent("compositionstart", { bubbles: true }));
  key(win, form.name, { key: "Enter" });
  assert.equal(form.handleKey({ key: "Escape" }), true); // used, but only cancels the candidate
  assert.ok(form.isOpen);
  form.name.dispatchEvent(new win.CompositionEvent("compositionend", { bubbles: true }));
  await tick();
  assert.equal(r.calls.filter((c) => c[0] !== "list_dirs" && c[0] !== "list_sessions").length, 0);
  key(win, form.name, { key: "Enter" });
  await tick(); await tick();
  assert.equal(r.ops("new_room").length, 1);
  gate.res({}); await tick();
  form.open({ machine: null });
  form.list.hidden = false;
  assert.equal(form.handleKey({ key: "Escape" }), true);
  assert.ok(form.isOpen && form.list.hidden);
  assert.equal(form.handleKey({ key: "Escape" }), true);
  assert.equal(form.isOpen, false);
  const off = await newRoomForm({}, { connected: () => false });
  off.form.open({ machine: null });
  assert.equal(off.form.submitBtn.disabled, true);
  assert.match(off.form.noteEl.textContent, /后台没有连上/);
  assert.equal(await off.form.submit(), false);
});

test("hire form: exact hire args once; a vanished room blocks the form", async () => {
  const { host } = dom();
  const { HireForm } = await import("../renderer/ui/new_room.js");
  const ref = { w: demoWorld() };
  const room = ref.w.rooms.find((r) => r.id === "sp-api");
  const gate = later();
  const r = recorder({ hire: () => gate.p, list_sessions: { sessions: [{ id: "c9", title: "rate limiter", time: 1 }] } });
  const hired = [];
  const form = new HireForm({ host, request: r.request, getState: () => ref.w, onHired: (x) => hired.push(x) });
  form.open(room.id);
  assert.match(form.titleEl.textContent, /api-gateway/);
  await tick(); await tick();
  assert.deepEqual(r.ops("list_sessions"), [{ machine: room.machine ?? null, folder: room.folder, app: "claude" }]);
  form.sessions.el.querySelector('[data-id="c9"]').click();
  form.name.value = "reviewer";
  form.submit(); form.submit();
  await tick();
  gate.res({ address: "t50" }); await tick(); await tick();
  assert.deepEqual(r.ops("hire"), [{ roomId: "sp-api", app: "claude", name: "reviewer", resume: "c9" }]);
  assert.deepEqual(hired, [{ address: "t50" }]);
  assert.deepEqual(r.ops("send"), []);
  form.app.buttons.get("shell").click();
  assert.equal(form.sessions.value, "", "switching app goes back to New");
  form.open(room.id);
  ref.w = { ...ref.w, rooms: ref.w.rooms.filter((x) => x.id !== room.id) };
  form.update();
  assert.equal(form.submitBtn.disabled, true);
  assert.match(form.noteEl.textContent, /不在了/);
});

test("NewRoomForm with WELCOME_APPS offers exactly Akemi Code and Shell, defaults to akemi, no session picker", async () => {
  const env = dom();
  const { NewRoomForm, WELCOME_APPS, RESUMABLE } = await import("../renderer/ui/new_room.js");
  const w = demoWorld();
  const r = recorder({ list_dirs: (a) => fakeListDirs(w, a) });
  const form = new NewRoomForm({ host: env.host, request: r.request, connected: () => true, getState: () => w, onCreated() {}, timers: fakeTimers(), apps: WELCOME_APPS, localLabel: "Welcome" });
  form.open({ machine: null });
  assert.deepEqual([...form.app.buttons.values()].map((b) => b.textContent), ["Akemi Code", "Shell"]);
  assert.equal(form.app.value, "akemi");
  assert.equal(RESUMABLE.has("akemi"), false);
  assert.equal(form.sessionsField.row.classList.contains("off"), true);
  assert.equal(form.machineSeg.querySelector("button").textContent, "Welcome");
});

test("HireForm with WELCOME_APPS submits hire {app:akemi}", async () => {
  const { host } = dom();
  const { HireForm, WELCOME_APPS } = await import("../renderer/ui/new_room.js");
  const w = demoWorld();
  const room = w.rooms.find((x) => x.id === "sp-api");
  const r = recorder({ hire: { address: "t50" } });
  const form = new HireForm({ host, request: r.request, getState: () => w, onHired() {}, apps: WELCOME_APPS });
  form.open(room.id);
  await tick(); await tick();
  assert.equal(form.app.value, "akemi");
  await form.submit(); await tick();
  assert.deepEqual(r.ops("hire"), [{ roomId: "sp-api", app: "akemi" }]);
});

test("machineChoices localLabel names the local machine", () => {
  assert.equal(machineChoices({}, { localLabel: "Welcome" })[0].label, "Welcome");
});

test("settings round-trip: settings_get fills the form, settings_set sends the exact args, the next get reads them back", async () => {
  const { host } = dom();
  const { SettingsForm } = await import("../renderer/ui/settings.js");
  const w = demoWorld();
  const ops = fakeOps(() => w, () => {});
  const calls = [];
  const request = (op, args) => { calls.push([op, structuredClone(args)]); return ops(op, args); };
  const saved = [];
  const form = new SettingsForm({ host, request, onSaved: (v) => saved.push(v) });
  assert.equal(form.submitBtn.disabled, false);
  const opened = form.open();
  assert.equal(form.submitBtn.disabled, true); // until the settings arrive
  await opened;
  assert.deepEqual(form.values(), { agentView: "chat", chatHistory: 5, notifications: true, sound: false, realWeather: true, weatherCity: "", language: "en", theme: "azabu" });
  form.viewSeg.buttons.get("terminal").click();
  form.history.value = "12";
  form.notifications.checked = false; form.sound.checked = true;
  form.city.value = " 上海 ";
  await Promise.all([form.submit(), form.submit()]);
  assert.deepEqual(calls.filter((c) => c[0] === "settings_set"), [["settings_set", { settings: { agentView: "terminal", chatHistory: 12, notifications: false, sound: true, realWeather: true, weatherCity: "上海", language: "en", theme: "azabu" } }]]);
  assert.deepEqual(saved, [{ agentView: "terminal", chatHistory: 12, notifications: false, sound: true, realWeather: true, weatherCity: "上海", language: "en", theme: "azabu" }]);
  assert.equal(form.isOpen, false);
  await form.open();
  assert.deepEqual(form.values(), saved[0]);
  // the agents' view lives on the Agent tab, with no template left there
  assert.equal(form.panes.get("general").hidden, false);
  assert.equal(form.panes.get("agent").hidden, true);
  assert.ok(form.panes.get("agent").contains(form.viewSeg.el));
  assert.ok(form.panes.get("agent").contains(form.history));
  assert.equal(form.history.type, "range");
  assert.deepEqual([form.history.min, form.history.max], ["1", "20"]);
  assert.match(form.historyOut.textContent, /12/, "the value beside the slider follows it");
  assert.equal(form.panes.get("agent").querySelector("input:not([type=range])"), null, "no template field");
  assert.ok(form.panes.get("general").contains(form.city));
});

test("dock: Hire hands the space to the hire form; an empty floor offers a new space there", async () => {
  const { host } = dom();
  const { Dock } = await import("../renderer/ui/dock.js");
  const ref = { w: demoWorld(), floor: REMOTE };
  const r = recorder();
  const acts = [];
  const dock = new Dock({
    host, getState: () => ref.w, getFloor: () => ref.floor, request: r.request,
    actions: { newRoom: (m) => acts.push(["new", m]), hire: (id) => acts.push(["hire", id]), ports: (id) => acts.push(["ports", id]), settings: () => acts.push(["settings"]), look: (id) => acts.push(["look", id]) },
  });
  dock.toggleList(true);
  const chart = ref.w.rooms.find((x) => x.name === "star-chart");
  assert.ok(dock.list.querySelector(`button[data-act="ports"][data-room="${chart.id}"]`), "Ports stays on a remote space");
  dock.list.querySelector(`button[data-act="hire"][data-room="${chart.id}"]`).click();
  assert.deepEqual(acts.at(-1), ["hire", chart.id]);
  assert.equal(dock.empty.hidden, true);
  ref.w = { ...ref.w, rooms: ref.w.rooms.filter((x) => x.machine !== REMOTE) };
  dock.update();
  assert.equal(dock.empty.hidden, false);
  assert.match(dock.emptyTitle.textContent, /10\.0\.0\.20 这一层还没有空间/);
  dock.emptyBtn.click();
  assert.deepEqual(acts.at(-1), ["new", REMOTE]);
});

test("hire a shell: success opens its terminal drawer", async () => {
  const { host } = dom();
  const { HireForm } = await import("../renderer/ui/new_room.js");
  let w = demoWorld();
  const ops = fakeOps(() => w, () => {}, { setWorld: (x) => { w = x; } });
  const calls = [];
  const request = (op, a) => { calls.push([op, a]); return ops(op, a); };
  const hired = [];
  const form = new HireForm({ host, request, getState: () => w, onHired: (res, args) => hired.push([res, args]) });
  form.open("sp-api");
  form.app.buttons.get("shell").click();
  form.submit();
  await new Promise((r) => setTimeout(r, 700)); await tick();
  assert.equal(hired.length, 1);
  const [res, args] = hired[0];
  assert.equal(args.app, "shell");
  assert.ok(res.address, "the address of the new office terminal comes back");
  assert.ok(w.shells.some((x) => x.address === res.address && x.room === "sp-api" && x.embedded), "the fake world gets its desk");
  assert.deepEqual(calls.filter((c) => c[0] === "send"), [], "a shell never gets a first task");
});

test("fake term: echoes input and ends on exit", async () => {
  const { fakeTerm } = await import("../renderer/fakeworld.js");
  const term = fakeTerm();
  const out = [], ended = [];
  const dec = new TextDecoder();
  term.onData((s, b) => out.push([s, dec.decode(b)]));
  term.onEnd((s, r) => ended.push([s, r]));
  const t0 = Date.now();
  const { session } = await term.attach("ts1", 80, 24);
  assert.ok(Date.now() - t0 >= 250, "waits like a real attach");
  assert.match(session, /^fs\d+$/);
  await tick();
  assert.equal(out.map((x) => x[1]).join(""), "demo@devbox ~ $ ");
  term.input(session, "ls"); term.input(session, "\r");
  assert.equal(out.map((x) => x[1]).join(""), "demo@devbox ~ $ ls\r\ndemo@devbox ~ $ ");
  assert.ok(out.every((x) => x[0] === session));
  term.resize(session, 100, 30); term.focus(session, true);
  term.input(session, "exit\r");
  assert.deepEqual(ended, [[session, "exited"]]);
});

test("fake dismiss removes the agent or the office terminal; open_shell is gone", async () => {
  let w = demoWorld();
  const ops = fakeOps(() => w, () => {}, { setWorld: (x) => { w = x; } });
  const p = w.people[0].address;
  assert.equal(await ops("dismiss", { address: p }), null);
  await new Promise((r) => setTimeout(r, 350));
  assert.ok(!w.people.some((x) => x.address === p));
  await ops("dismiss", { address: "ts1" });
  await new Promise((r) => setTimeout(r, 350));
  assert.ok(!w.shells.some((x) => x.address === "ts1"));
  await assert.rejects(ops("dismiss", { address: "nobody" }));
  await assert.rejects(ops("open_shell", { roomId: "sp-api" }), /unknown op/);
});

test("fake ops (shots) answer the F7 ops locally: new_room adds a zone and a person, settings stay in memory", async () => {
  let w = demoWorld();
  const ops = fakeOps(() => w, () => {}, { setWorld: (x) => { w = x; } });
  const n = w.rooms.length, p = w.people.length;
  const res = await ops("new_room", { machine: null, folder: "/Users/demo/work/handheld-remote", app: "claude", name: "" });
  assert.equal(w.rooms.length, n + 1);
  assert.equal(w.people.length, p + 1);
  assert.equal(w.rooms.at(-1).name, "handheld-remote");
  assert.equal(w.rooms.at(-1).id, res.room);
  assert.deepEqual(await ops("settings_set", { settings: { sound: true } }), { agentView: "chat", notifications: true, sound: true });
  assert.equal((await ops("settings_get")).sound, true);
});

test("ports panel gating: set_shown names a room only while the panel is open, null after close", async () => {
  const { host } = dom();
  const { PortsPanel } = await import("../renderer/ui/ports.js");
  const w = demoWorld();
  const r = recorder();
  const shown = new ShownSync(r.request);
  const ref = {};
  const sync = () => shown.sync(shownRoom(w, REMOTE, ref.panel?.isOpen ? ref.panel.roomId : null));
  ref.panel = new PortsPanel({ host, getState: () => w, request: r.request, getFloor: () => REMOTE, onRoom: () => sync() });
  sync(); // floor shown, panel closed
  ref.panel.open();
  sync(); // repeated ticks send nothing new
  ref.panel.close();
  await tick();
  const chart = w.rooms.find((x) => x.name === "star-chart");
  assert.deepEqual(r.ops("set_shown"), [{ room: null }, { room: chart.id }, { room: null }]);
  // waiting for the first scan
  const empty = { ...w, forwards: {} };
  const p2 = new PortsPanel({ host, getState: () => empty, request: r.request, getFloor: () => REMOTE });
  p2.open(chart.id);
  assert.match(p2.body.textContent, /正在扫描/);
});

test("settings: weather status line", async () => {
  const { weatherLine } = await import("../renderer/ui/settings.js");
  assert.match(weatherLine(null, false), /已关闭/);
  assert.match(weatherLine(null, true), /还没拿到天气/);
  const at = new Date(2026, 11, 4, 12, 40).getTime();
  assert.equal(weatherLine({ kind: "rain", fog: null, place: "上海", source: "city", at }, true), "上海 · 雨 · 12:40 更新");
  assert.equal(weatherLine({ kind: "fog", fog: "heavy", place: "Toronto", source: "ip", at }, true), "Toronto（按 IP） · 雾（浓） · 12:40 更新");
  assert.equal(weatherLine({ kind: null, fog: null, place: "", source: "ip", at }, true), "当前位置（按 IP） · 无雨雪雾 · 12:40 更新");
});

test("New floor: ssh hosts offered, exact add_machine args, a failure offers the command to copy", async () => {
  const { host } = dom();
  const { NewFloorForm, floorArgs, suggestedCommand } = await import("../renderer/ui/new_floor.js");
  assert.deepEqual(floorArgs({ target: " buildbox ", name: "" }).args, { target: "buildbox" });
  assert.deepEqual(floorArgs({ target: "me@10.0.0.7:2222", name: "lab" }).args, { target: "me@10.0.0.7:2222", name: "lab" });
  for (const bad of ["", "a b", "x;y", "-oProxyCommand=x"]) assert.ok(floorArgs({ target: bad }).error, bad);
  assert.equal(suggestedCommand("没加好：…请在自己的终端里运行：hc machine add --name lab me@1.2.3.4"), "hc machine add --name lab me@1.2.3.4");
  const calls = [], added = [];
  const request = async (op, args) => {
    calls.push([op, args]);
    if (op === "ssh_hosts") return { hosts: ["buildbox", "10.0.0.21"] };
    if (op === "add_machine" && args.target === "fail") throw new Error("没加好：Permission denied。如果要输密码…请在自己的终端里运行：hc machine add fail");
    return { ok: true, name: args.name ?? args.target, target: args.target };
  };
  const form = new NewFloorForm({ host, request, onAdded: (r) => added.push(r) });
  await form.open();
  const hosts = [...form.hostsRow.querySelectorAll("button")];
  assert.deepEqual(hosts.map((b) => b.textContent), ["buildbox", "10.0.0.21"]);
  hosts[0].click();
  assert.equal(form.target.value, "buildbox");
  await form.submit();
  assert.deepEqual(calls.at(-1), ["add_machine", { target: "buildbox" }]);
  assert.deepEqual(added, [{ ok: true, name: "buildbox", target: "buildbox" }]);
  await form.open();
  form.target.value = "fail";
  assert.equal(await form.submit(), false);
  assert.match(form.noteEl.textContent, /Permission denied/);
  assert.ok([...form.noteEl.querySelectorAll("button")].some((b) => b.textContent === "复制命令"));
});

test("new space folder: empty shows only recent folders; Tab completes like a shell, keeping the typed form", async () => {
  const { suggestions, tabComplete } = await import("../renderer/ui/new_room.js");
  assert.deepEqual(suggestions("", { dirs: ["/h/a/", "/h/b/"], recentFolders: ["/w/x", "/w/y"] }).map((i) => i.kind), ["recent", "recent"]);
  const dirs = (...p) => p.map((path) => ({ kind: "dir", path }));
  assert.equal(tabComplete("~/work/sh", dirs("/h/work/shin/")), "~/work/shin/");
  assert.equal(tabComplete("~/work/sh", dirs("/h/work/shin/", "/h/work/shinazabu/")), "~/work/shin");
  assert.equal(tabComplete("~/work/shin", dirs("/h/work/shin/", "/h/work/shinazabu/")), null, "nothing more in common");
  assert.equal(tabComplete("/srv/ap", dirs("/srv/app/")), "/srv/app/");
  assert.equal(tabComplete("wor", dirs("/h/workspace/")), "workspace/");
  assert.equal(tabComplete("~/zz", dirs("/h/a/")), null);
});

test("new space folder: Tab stays in the field and completes; an empty field lets Tab move on", async () => {
  const { host, win: window } = dom();
  const { NewRoomForm } = await import("../renderer/ui/new_room.js");
  const timers = { set: (f) => { f(); return 1; }, clear() {} };
  const request = async (op, a) => (op === "list_dirs" ? { dirs: a.prefix.startsWith("~/wo") ? ["/h/workspace/"] : [], recentFolders: ["/h/recent"] } : null);
  const form = new NewRoomForm({ host, request, getState: () => ({ rooms: [], people: [], machines: [] }), timers });
  form.open({ machine: null });
  const tab = () => { const e = new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }); form.folder.dispatchEvent(e); return e.defaultPrevented; };
  form.folder.value = "";
  assert.equal(tab(), false, "empty: Tab moves focus as usual");
  form.folder.value = "~/wo"; form.folder.dispatchEvent(new window.Event("input"));
  assert.equal(tab(), true, "typing: Tab is ours");
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(form.folder.value, "~/workspace/");
});

test("settings language: default English, saved with settings_set as language, remembered for the next start and the renderer reloads", async () => {
  const { host } = dom();
  const { SettingsForm, settingsArgs, formValues } = await import("../renderer/ui/settings.js");
  const { setLang, lang, LANG_KEY } = await import("../renderer/i18n.js");
  assert.equal(settingsArgs({}).args.settings.language, "en");
  assert.equal(settingsArgs({ language: "zh" }).args.settings.language, "zh");
  assert.equal(settingsArgs({ language: "fr" }).args.settings.language, "en");
  assert.equal(formValues({}).language, "en");
  assert.equal(formValues({ language: "zh" }).language, "zh");
  const store = new Map();
  const saved = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  try {
    setLang("en");
    const cfg = {};
    const calls = [];
    const request = async (op, args) => { calls.push([op, args]); return op === "settings_get" ? { ...cfg } : Object.assign(cfg, args.settings); };
    let reloads = 0;
    const form = new SettingsForm({ host, request, reload: () => { reloads++; } });
    await form.open();
    assert.equal(form.langSeg.value, "en");
    await form.submit();
    assert.equal(reloads, 0); // unchanged language: no reload
    await form.open();
    assert.equal(form.langHelp.hidden, true, "no reload hint while the language is unchanged");
    form.langSeg.buttons.get("zh").click();
    assert.equal(form.langHelp.hidden, false);
    assert.equal(form.langHelp.textContent, "保存后界面会切换成中文并重新加载", "hint in the picked language");
    form.langSeg.buttons.get("en").click();
    assert.equal(form.langHelp.hidden, true);
    form.langSeg.buttons.get("zh").click();
    assert.equal(form.values().language, "zh");
    await form.submit();
    assert.equal(calls.filter((c) => c[0] === "settings_set").at(-1)[1].settings.language, "zh");
    assert.equal(store.get(LANG_KEY), "zh");
    assert.equal(reloads, 1);
    assert.equal(cfg.language, "zh");
  } finally {
    globalThis.localStorage = saved;
    setLang("zh");
  }
});

test("settings: the theme is offered when there are two, and a changed one reloads once", async () => {
  const { SettingsForm } = await import("../renderer/ui/settings.js"), { THEMES } = await import("../renderer/themes/index.js"), { THEME_KEY } = await import("../renderer/theme-choice.js");
  const store = new Map(), before = globalThis.localStorage; globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  try {
    const cfg = { language: "zh" }, ship = { ...THEMES.azabu, id: "ship", name: { zh: "飞船", en: "Ship" } }; let reloads = 0;
    const make = (themes) => new SettingsForm({ host: dom().host, themes, theme: THEMES.azabu, reload: () => { reloads++; }, request: async (op, a) => (op === "settings_get" ? { ...cfg } : Object.assign(cfg, a.settings)) });
    assert.equal(make({ azabu: THEMES.azabu }).themeSeg, null, "one theme: nothing to choose");
    const form = make({ azabu: THEMES.azabu, ship }); await form.open();
    assert.deepEqual([...form.themeSeg.buttons.values()].map((b) => b.querySelector(".theme-name").textContent), ["麻布办公室", "飞船"]); assert.ok([...form.themeSeg.buttons.values()].every((b) => b.classList.contains("theme-row") && b.querySelector("img")), "a card with a picture, as an imported one");
    assert.ok(form.panes.get("theme").contains(form.themeSeg.el) && !form.panes.get("general").contains(form.themeSeg.el)); assert.equal(make({ azabu: THEMES.azabu }).tabs.has("theme"), false, "nothing to choose, no tab"); assert.equal(form.themeSeg.value, "azabu");
    await form.submit(); assert.equal(reloads, 0);
    await form.open(); form.themeSeg.buttons.get("ship").click(); assert.equal(form.themeHelp.hidden, false); await form.submit();
    assert.equal(cfg.theme, "ship"); assert.equal(store.get(THEME_KEY), "ship"); assert.equal(reloads, 1);
    cfg.theme = "gone"; await form.open(); assert.equal(form.themeSeg.value, "azabu", "an unknown theme shows what is on screen");
  } finally { globalThis.localStorage = before; }
});

test("settings: imported themes are listed with who made them; main is asked before one is saved, and a no changes nothing", async () => {
  const { SettingsForm } = await import("../renderer/ui/settings.js"), { THEMES } = await import("../renderer/themes/index.js");
  const store = new Map(), before = globalThis.localStorage; globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  try {
    const cfg = { language: "zh" }, calls = []; let reloads = 0, answer = "cancel", found = [
      { id: "bamboo", name: { zh: "竹林列车", en: "Bamboo" }, version: "1.2.0", author: "<b>Someone</b>", preview: "data:image/png;base64,AAAA", state: "ready", reasons: [] },
      { id: "flaky", name: { zh: "坏的", en: "Flaky" }, version: "0.1.0", author: "x", preview: null, state: "ready", reasons: [], off: "it stopped answering" },
      { id: "trap", name: { zh: "trap", en: "trap" }, version: "", author: "", preview: null, state: "refused", reasons: ["index.js: imports node:fs"] }];
    const imports = { list: async () => found, pick: async (id) => { calls.push(id); return answer; }, folder: () => { calls.push("folder"); } };
    const form = new SettingsForm({ host: dom().host, imports, themes: THEMES, theme: THEMES.azabu, reload: () => { reloads++; }, request: async (op, a) => (op === "settings_get" ? { ...cfg } : Object.assign(cfg, a.settings)) });
    await form.open(); await form.themeSeg.rescan(); const row = (id) => form.themeSeg.buttons.get(id);
    assert.deepEqual([...form.themeSeg.buttons.keys()], ["azabu", "ship", "train", "bamboo", "flaky", "trap"]); assert.match(row("bamboo").textContent, /竹林列车.*1\.2\.0.*<b>Someone<\/b>/); assert.equal(row("bamboo").querySelector("b"), null); assert.match(row("bamboo").querySelector("img").src, /^data:image\/png/);
    assert.match(row("flaky").textContent, /没有反应/); assert.equal(row("flaky").disabled, false); assert.match(row("trap").textContent, /node:fs/); assert.equal(row("trap").disabled, true); row("trap").click(); assert.equal(form.themeSeg.value, "azabu");
    row("bamboo").click(); assert.equal(form.themeSeg.value, "bamboo"); await form.submit(); assert.deepEqual(calls, ["bamboo"]); assert.equal(cfg.theme, undefined, "nothing saved"); assert.equal(reloads, 0); assert.equal(form.isOpen, true); assert.equal(form.themeSeg.value, "azabu", "the old choice");
    row("bamboo").click(); answer = { refused: "index.js: imports node:fs" }; await form.submit(); assert.match(form.noteEl.textContent, /node:fs/); assert.equal(cfg.theme, undefined);
    row("bamboo").click(); answer = "use"; await form.submit(); assert.equal(cfg.theme, "bamboo"); assert.equal(reloads, 1);
    await form.open(); assert.equal(form.themeSeg.value, "azabu", "what is on screen"); found = []; form.themeSeg.el.querySelector(".theme-rescan").click(); await new Promise((r) => setTimeout(r)); assert.deepEqual([...form.themeSeg.buttons.keys()], ["azabu", "ship", "train"]); form.themeSeg.el.querySelector(".theme-folder").click(); assert.equal(calls.at(-1), "folder");
    const n = calls.length; row("ship").click(); await form.submit(); assert.equal(cfg.theme, "ship"); assert.equal(calls.length, n, "the office's own needs no question");
  } finally { globalThis.localStorage = before; }
});

test("settings: a Shortcuts tab lists the keys with this platform's modifier, and the mouse", async () => {
  const { host } = dom();
  const { SettingsForm, shortcuts } = await import("../renderer/ui/settings.js");
  const mac = shortcuts(true), pc = shortcuts(false);
  const keysOf = (list) => list.keys.map((r) => r.keys);
  assert.ok(keysOf(mac).includes("⌘W") && keysOf(mac).includes("⌘← / ⌘→"));
  assert.ok(keysOf(pc).includes("Alt+W") && keysOf(pc).includes("Alt+O") && !keysOf(pc).includes("Ctrl+W") && keysOf(pc).includes("Alt+← / Alt+→"));
  for (const k of ["Esc", "Shift+⌘↓", "⌘↑", "⌘↓", "F11", "F1"]) assert.ok(keysOf(mac).includes(k), k);
  assert.ok(mac.mouse.length >= 5 && mac.mouse.every((r) => r.keys && r.what));
  const form = new SettingsForm({ host, request: async () => ({}) });
  assert.deepEqual([...form.tabs.keys()], ["general", "theme", "agent", "remote", "secretary", "mods", "source", "keys"]);
  assert.equal(form.tabs.get("agent").textContent, "Agent");
  form.tabs.get("keys").click();
  const pane = form.panes.get("keys");
  assert.equal(pane.hidden, false);
  assert.equal(form.panes.get("general").hidden, true);
  assert.ok(pane.querySelectorAll("kbd").length >= mac.keys.length);
  assert.match(pane.textContent, /Shift\+(?:⌘|Alt\+)↓/);
  assert.ok(keysOf(pc).includes("Shift+Alt+↓"));
});

// ---- Settings → Mods: a live tab (mod_set at once, never through settings_set) ----
const modFixture = () => [
  { id: "hello-fax", name: "Hello <b>Fax</b>", version: "1.0.0", icon: "icon.png", panel: "panel/index.html", area: null, glass: null,
    manifestArea: { model: "area.glb" }, enabled: false, consented: false, status: "stopped", reason: null,
    log: ["l1", "l2", "l3", "l4", "l5", "l6", "l7"], unread: 0, state: "idle", entries: [] },
  { id: "broken", name: "broken", version: "", icon: null, panel: null, area: null, glass: null, manifestArea: null,
    enabled: false, consented: false, status: "invalid", reason: "mod.json: name is missing", log: [], unread: 0, state: "idle", entries: [] },
  { id: "ticker", name: "Ticker", version: "0.2.0", icon: null, panel: null, area: null, glass: null, manifestArea: null,
    enabled: true, consented: true, status: "failed", reason: null, log: ["crashed"], unread: 0, state: "idle", entries: [] },
];
async function modsForm({ mods = modFixture(), results = new Map(), handlers = {} } = {}) {
  const { host } = dom();
  const { SettingsForm } = await import("../renderer/ui/settings.js");
  const ref = { mods, results };
  const rec = recorder(handlers);
  const form = new SettingsForm({ host, request: rec.request, mods: () => ref.mods, areaResults: () => ref.results });
  await form.open();
  form.showTab("mods");
  const row = (id) => form.panes.get("mods").querySelector(`.mod-row[data-id="${id}"]`);
  return { form, ref, rec, row };
}

test("settings: the weather line and the mod places are named by the theme", async () => {
  const { SettingsForm } = await import("../renderer/ui/settings.js"), { THEMES } = await import("../renderer/themes/index.js"), { setLang } = await import("../renderer/i18n.js");
  const said = { zh: "流星", en: "Meteors" }, theme = { slotNames: { near: { zh: "植物区", en: "Plants" }, meeting: { zh: "睡眠舱", en: "Pods" } }, weatherHint: said };
  const hint = (f) => [...f.panes.get("general").querySelectorAll(".set-row")].map((e) => e.title), areas = (th) => modRow(modFixture()[0], new Map(), th).areas.options.map((o) => o.label);
  const { modRow } = await import("../renderer/ui/settings.js");
  assert.ok(hint(new SettingsForm({ host: dom().host, request: async () => ({}), theme })).includes("流星"));
  assert.ok(hint(new SettingsForm({ host: dom().host, request: async () => ({}), theme: THEMES.azabu })).includes("窗外的雨、雪、雾跟着所在地此刻的天气；天空和光照仍按本地时间"));
  assert.deepEqual(areas(theme), ["不放", "植物区", "睡眠舱"]); assert.deepEqual(areas(THEMES.azabu), ["不放", "近处角落", "会议室"]);
  setLang("en"); try { assert.deepEqual(areas(THEMES.azabu).slice(1), ["Near corner", "Meeting room"]); assert.deepEqual(areas(theme).slice(1), ["Plants", "Pods"]); } finally { setLang("zh"); }
});

test("settings mods tab: lists mods with status and reason", async () => {
  const results = new Map([["hello-fax", { error: "模型太高" }], ["ticker", { error: "stale" }], ["gone", { error: "gone too" }]]);
  const { form, row } = await modsForm({ results });
  assert.deepEqual([...form.tabs.keys()], ["general", "theme", "agent", "remote", "secretary", "mods", "source", "keys"]);
  assert.equal(form.panes.get("mods").hidden, false);
  assert.deepEqual([...form.panes.get("mods").querySelectorAll(".mod-row")].map((r) => r.dataset.id), ["hello-fax", "broken", "ticker"]);
  const fax = row("hello-fax");
  assert.equal(fax.querySelector(".mod-name").textContent, "Hello <b>Fax</b>", "world strings as text");
  assert.equal(fax.querySelector(".mod-name b"), null);
  assert.equal(fax.querySelector(".mod-version").textContent, "1.0.0");
  assert.equal(fax.querySelector("img.mod-icon").getAttribute("src"), "shinazabu-mod://hello-fax/icon.png");
  assert.equal(fax.querySelector(".mod-status").textContent, "已停止");
  assert.deepEqual([...fax.querySelectorAll(".mod-log li")].map((l) => l.textContent), ["l3", "l4", "l5", "l6", "l7"], "the last 5 log lines");
  assert.match(fax.querySelector(".mod-error").textContent, /模型太高/, "the area model's load error");
  const broken = row("broken");
  assert.equal(broken.querySelector(".mod-status").textContent, "无效");
  assert.equal(broken.querySelector(".mod-reason").textContent, "mod.json: name is missing");
  assert.equal(broken.querySelector("img.mod-icon"), null);
  assert.equal(broken.querySelector(".mod-enable").disabled, true, "an invalid mod cannot be enabled");
  assert.equal(row("ticker").querySelector(".mod-status").textContent, "失败");
  assert.equal(row("ticker").querySelector(".mod-enable").checked, true);
  assert.equal(row("ticker").querySelector(".mod-error").hidden, true, "a result for a mod without an area model is stale");
  assert.equal(row("ticker").querySelector(".mod-error").textContent, "");
  assert.doesNotMatch(form.panes.get("mods").textContent, /gone too/, "results of mods no longer in the world are not shown");
});

test("settings mods tab: empty state points to the mods folder and docs/mods.md", async () => {
  const { form } = await modsForm({ mods: [] });
  const pane = form.panes.get("mods");
  assert.equal(pane.querySelectorAll(".mod-row").length, 0);
  assert.match(pane.querySelector(".mods-empty").textContent, /~\/\.config\/shinazabu\/mods.*docs\/mods\.md/);
});

test("settings mods tab: first enable asks consent, then sends consent:true; later enables do not ask", async () => {
  const { form, ref, rec, row } = await modsForm();
  const box = () => row("hello-fax").querySelector(".mod-enable");
  const consent = () => row("hello-fax").querySelector(".mod-consent");
  box().click();
  assert.deepEqual(rec.ops("mod_set"), [], "nothing is sent before consent");
  assert.ok(consent(), "the consent text is shown inline");
  assert.match(consent().textContent, /以你的身份运行.*自己的文件夹.*任何网络地址/);
  assert.match(consent().textContent, /本机套接字.*模组进程里的一道检查.*不是系统沙箱/, "says plainly what keeps local sockets out");
  assert.equal(box().checked, false);
  consent().querySelector(".mod-consent-cancel").click();
  assert.equal(consent(), null);
  assert.deepEqual(rec.ops("mod_set"), []);
  box().click();
  consent().querySelector(".mod-consent-ok").click();
  await tick();
  assert.deepEqual(rec.ops("mod_set"), [{ id: "hello-fax", enabled: true, consent: true }]);
  // the world now says consented; turned off and on again: no question
  ref.mods = ref.mods.map((m) => (m.id === "hello-fax" ? { ...m, consented: true, enabled: true, status: "running" } : m));
  form.update();
  assert.equal(consent(), null);
  assert.equal(box().checked, true);
  box().click();
  await tick();
  ref.mods = ref.mods.map((m) => (m.id === "hello-fax" ? { ...m, enabled: false, status: "stopped" } : m));
  form.update();
  box().click();
  await tick();
  assert.equal(consent(), null);
  assert.deepEqual(rec.ops("mod_set").slice(1), [{ id: "hello-fax", enabled: false }, { id: "hello-fax", enabled: true }]);
});

test("settings mods tab: area select offers only fitting areas; a mod with no model gets none", async () => {
  const results = new Map([["hello-fax", { fits: ["meeting"] }]]);
  const { form, ref, row } = await modsForm({ results });
  const opts = () => [...row("hello-fax").querySelectorAll("select.mod-area option")].map((o) => o.value);
  assert.deepEqual(opts(), ["", "meeting"]);
  assert.equal(row("ticker").querySelector("select.mod-area"), null);
  assert.equal(row("broken").querySelector("select.mod-area"), null);
  ref.results = new Map([["hello-fax", { fits: ["near", "meeting"] }]]);
  form.update();
  assert.deepEqual(opts(), ["", "near", "meeting"]);
  ref.results = new Map([["hello-fax", { error: "too tall" }]]);
  form.update();
  assert.deepEqual(opts(), [""], "a model that failed to load fits nowhere");
  // the office loads a model only once it has an area: not measured yet, both areas are offered (with a hint)
  ref.results = new Map();
  form.update();
  assert.deepEqual(opts(), ["", "near", "meeting"]);
  assert.ok(row("hello-fax").querySelector(".mod-area-hint"));
  // measured and placed where it does not fit: the select still shows where it is
  ref.mods = ref.mods.map((m) => (m.id === "hello-fax" ? { ...m, area: "near" } : m));
  ref.results = new Map([["hello-fax", { fits: ["meeting"] }]]);
  form.update();
  assert.deepEqual(opts(), ["", "near", "meeting"]);
  assert.equal(row("hello-fax").querySelector("select.mod-area").value, "near");
  assert.match(row("hello-fax").querySelector("select.mod-area option[value=near]").textContent, /放不下/);
});

test("settings mods tab: choosing the meeting room sends mod_set {id, area:\"meeting\"}; None sends null; Save never carries mods", async () => {
  const results = new Map([["hello-fax", { fits: ["near", "meeting"] }]]);
  const { form, ref, rec, row } = await modsForm({ results });
  const sel = () => row("hello-fax").querySelector("select.mod-area");
  sel().value = "meeting";
  sel().dispatchEvent(new globalThis.document.defaultView.Event("change"));
  await tick();
  assert.deepEqual(rec.ops("mod_set"), [{ id: "hello-fax", area: "meeting" }]);
  ref.mods = ref.mods.map((m) => (m.id === "hello-fax" ? { ...m, area: "meeting" } : m));
  form.update();
  assert.equal(sel().value, "meeting");
  sel().value = "";
  sel().dispatchEvent(new globalThis.document.defaultView.Event("change"));
  await tick();
  assert.deepEqual(rec.ops("mod_set")[1], { id: "hello-fax", area: null });
  // the form's Save is settings only
  assert.equal("mods" in formValues({ mods: { enabled: { x: true } } }), false);
  await form.submit();
  const set = rec.ops("settings_set");
  assert.equal(set.length, 1);
  assert.deepEqual(Object.keys(set[0]), ["settings"]);
  assert.equal("mods" in set[0].settings, false);
});

test("settings mods tab: Open mods folder / Rescan send their ops", async () => {
  const { form, rec } = await modsForm();
  form.openFolderBtn.click();
  form.rescanBtn.click();
  await tick();
  assert.deepEqual(rec.calls.filter((c) => c[0].startsWith("mod_")).map((c) => c[0]), ["mod_open_folder", "mod_rescan"]);
});

test("settings mods tab: a refused mod_set shows its error in the tab", async () => {
  const { form, rec, row } = await modsForm({ mods: modFixture().map((m) => ({ ...m, consented: true })), handlers: { mod_set: () => Promise.reject(new Error("nope")) } });
  row("hello-fax").querySelector(".mod-enable").click();
  await tick(); await tick();
  assert.deepEqual(rec.ops("mod_set"), [{ id: "hello-fax", enabled: true }]);
  assert.match(form.modsNote.textContent, /nope/);
  assert.equal(row("hello-fax").querySelector(".mod-enable").checked, false, "the switch goes back to what the world says");
});

test("settings: 中文 strings exist for every new key (every t() key in settings.js has an English text)", async () => {
  const fs = await import("node:fs");
  const { EN } = await import("../renderer/i18n-en.js");
  const src = fs.readFileSync(new URL("../renderer/ui/settings.js", import.meta.url), "utf8");
  const keys = [...src.matchAll(/\bt\("((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`));
  assert.ok(keys.length > 70);
  assert.deepEqual(keys.filter((k) => !Object.hasOwn(EN, k)), []);
  for (const k of ["模组文件夹", "重新扫描", "运行中", "已停止", "失败", "无效"]) assert.ok(keys.includes(k), k);
});

test("settings mods tab: a log line or status change from another mod updates its text in place; a focused select stays", async () => {
  const results = new Map([["hello-fax", { fits: ["near", "meeting"] }]]);
  const { form, ref, rec, row } = await modsForm({ results });
  const pane = form.panes.get("mods");
  const sel = row("hello-fax").querySelector("select.mod-area");
  const box = row("hello-fax").querySelector(".mod-enable");
  const faxRow = row("hello-fax");
  sel.focus();
  assert.equal(globalThis.document.activeElement, sel);
  ref.mods = ref.mods.map((m) => (m.id === "ticker" ? { ...m, status: "running", log: [...m.log, "new line"] } : m.id === "hello-fax" ? { ...m, log: [...m.log, "l8"] } : m));
  form.update();
  assert.equal(row("hello-fax"), faxRow, "the row is the same element");
  assert.ok(sel.isConnected, "the select is still attached");
  assert.equal(row("hello-fax").querySelector("select.mod-area"), sel);
  assert.equal(row("hello-fax").querySelector(".mod-enable"), box);
  assert.equal(globalThis.document.activeElement, sel);
  assert.deepEqual([...row("ticker").querySelectorAll(".mod-log li")].map((l) => l.textContent), ["crashed", "new line"]);
  assert.equal(row("ticker").querySelector(".mod-status").textContent, "运行中");
  assert.deepEqual([...faxRow.querySelectorAll(".mod-log li")].map((l) => l.textContent), ["l4", "l5", "l6", "l7", "l8"]);
  // the control just used keeps its focus through the op (not rebuilt while it runs or after it)
  sel.value = "meeting";
  sel.dispatchEvent(new globalThis.document.defaultView.Event("change"));
  await tick();
  assert.deepEqual(rec.ops("mod_set"), [{ id: "hello-fax", area: "meeting" }]);
  assert.ok(sel.isConnected);
  assert.equal(globalThis.document.activeElement, sel);
  // the set of mods changes: a row is added and one removed, the others stay
  ref.mods = [...ref.mods.filter((m) => m.id !== "broken"), { ...modFixture()[2], id: "zeta", name: "Zeta" }];
  form.update();
  assert.deepEqual([...pane.querySelectorAll(".mod-row")].map((r) => r.dataset.id), ["hello-fax", "ticker", "zeta"]);
  assert.equal(row("hello-fax"), faxRow);
  assert.equal(globalThis.document.activeElement, sel);
  ref.mods = [];
  form.update();
  assert.equal(pane.querySelectorAll(".mod-row").length, 0);
  assert.ok(pane.querySelector(".mods-empty"));
});

// ---- mods in the fake world: the hello-fax sample without a process (fake ops answer every mod_* op)
test("demo world: hello-fax is enabled in the near plot with unread entries; withManifests fills manifestArea from mod.json", async () => {
  const { withManifests } = await import("../renderer/fakeworld.js");
  const w = demoWorld();
  const m = w.mods.find((x) => x.id === "hello-fax");
  assert.ok(m);
  assert.equal(m.enabled, true); assert.equal(m.consented, true); assert.equal(m.area, "near"); assert.equal(m.status, "running");
  assert.equal(m.panel, "panel/index.html"); assert.equal(m.icon, "icon.svg");
  assert.ok(m.entries.length > 0);
  assert.equal(m.unread, m.entries.length); assert.equal(m.state, "unread");
  assert.equal(m.manifestArea, null, "filled once mod.json is fetched");
  const { readFile } = await import("node:fs/promises");
  const manifest = JSON.parse(await readFile(new URL("../../examples/mods/hello-fax/mod.json", import.meta.url), "utf8"));
  const w2 = withManifests(w, { "hello-fax": manifest, nobody: manifest });
  const a = w2.mods.find((x) => x.id === "hello-fax").manifestArea;
  assert.deepEqual(a, { model: "area.glb", entry: "Fax", glass: true, states: manifest.area.states, events: manifest.area.events, bindings: manifest.area.bindings });
  assert.equal(w.mods[0].manifestArea, null, "the world is not changed in place");
  assert.equal(withManifests(w, {}).mods[0].manifestArea, null);
});

test("fake mod ops: mod_set moves the area / disables, the others answer null, an unknown mod is refused", async () => {
  let w = demoWorld();
  const ops = fakeOps(() => w, () => {}, { setWorld: (x) => { w = x; } });
  const fax = () => w.mods.find((x) => x.id === "hello-fax");
  await ops("mod_set", { id: "hello-fax", area: "meeting" });
  assert.equal(fax().area, "meeting");
  await ops("mod_set", { id: "hello-fax", area: null });
  assert.equal(fax().area, null);
  await ops("mod_set", { id: "hello-fax", enabled: false });
  assert.equal(fax().enabled, false);
  await ops("mod_set", { id: "hello-fax", enabled: true, consent: true });
  assert.equal(fax().enabled, true);
  for (const [op, args] of [["mod_rescan", {}], ["mod_open_folder", {}], ["mod_panel_open", { id: "hello-fax", entryId: "x" }], ["mod_panel_close", { id: "hello-fax" }], ["mod_panel_face", { id: "hello-fax", face: "a", index: 0 }], ["mod_panel_visible", { id: "hello-fax", visible: true }], ["mod_inbox_pick", { id: "hello-fax", entryId: "x" }]])
    assert.equal(await ops(op, args), null, op);
  await assert.rejects(ops("mod_set", { id: "nobody", enabled: true }), /unknown mod/);
  await assert.rejects(ops("mod_panel_send", { id: "nobody", msg: {} }), /unknown mod/);
});

test("fake mod ops: the panel's ready gets the list; readAll clears entries, unread 0, state idle", async () => {
  let w = demoWorld();
  const posted = [];
  const ops = fakeOps(() => w, () => {}, { setWorld: (x) => { w = x; }, modPanel: (id, msg) => posted.push([id, msg]) });
  const fax = () => w.mods.find((x) => x.id === "hello-fax");
  const entries = fax().entries;
  assert.equal(await ops("mod_panel_send", { id: "hello-fax", msg: { type: "ready" } }), null);
  assert.deepEqual(posted, [["hello-fax", { type: "messages", entries }]]);
  await ops("mod_panel_send", { id: "hello-fax", msg: { type: "readAll" } });
  assert.deepEqual([fax().entries, fax().unread, fax().state], [[], 0, "idle"]);
  assert.deepEqual(posted.at(-1), ["hello-fax", { type: "messages", entries: [] }]);
});

test("fake mod timer: adds an entry (idle → state unread, then newMessage each time), posts the list to the panel; stop() ends it", async () => {
  let w = demoWorld();
  w = { ...w, mods: w.mods.map((m) => ({ ...m, entries: [], unread: 0, state: "idle" })) };
  const events = [], posted = [];
  const ops = fakeOps(() => w, () => {}, { setWorld: (x) => { w = x; }, modEvent: (id, e) => events.push([id, e]), modPanel: (id, msg) => posted.push([id, msg]), modEvery: 20 });
  for (let i = 0; i < 100 && w.mods.find((x) => x.id === "hello-fax").entries.length < 2; i++) await new Promise((r) => setTimeout(r, 10));
  ops.stop();
  const fax = w.mods.find((x) => x.id === "hello-fax");
  const n = fax.entries.length;
  assert.ok(n >= 2, `entries ${n}`);
  assert.equal(fax.unread, n); assert.equal(fax.state, "unread");
  assert.ok(fax.entries[0].at >= fax.entries[1].at, "newest first");
  assert.equal(events.length, n - 1, "the first entry plays print through the unread state's enter"); assert.ok(events.every((e) => e[0] === "hello-fax" && e[1] === "newMessage"));
  assert.deepEqual(posted.at(-1), ["hello-fax", { type: "messages", entries: fax.entries }]);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(w.mods[0].entries.length, n, "stopped");
});

test("settings: every button that does something looks alike; only Save stands out", async () => {
  const { SettingsForm } = await import("../renderer/ui/settings.js"); const form = new SettingsForm({ host: dom().host, replay: () => {}, imports: { list: async () => [], pick: async () => "cancel", folder: () => {} }, request: async () => ({}) }); await form.open();
  const choices = ".dlg-tab, .dlg-seg-btn, .theme-row, .dlg-x, .convo-x", acts = [...form.card.querySelectorAll("button")].filter((b) => !b.matches(choices) && b !== form.submitBtn);
  assert.ok(acts.length >= 10, String(acts.length)); assert.deepEqual([...new Set(acts.map((b) => [...b.classList].filter((c) => ["btn", "ghost", "primary", "dock-act", "mods-btn"].includes(c)).join(" ")))], ["btn ghost"]); assert.ok(form.submitBtn.classList.contains("primary"));
});
test("Settings: ↑ ↓ Home End go through the pages at the left, round and round; only the shown one is on the way of Tab", async () => {
  const { host } = dom(), { SettingsForm } = await import("../renderer/ui/settings.js"), form = new SettingsForm({ host, request: async () => ({}) }), keys = [...form.tabs.keys()], bar = form.tabBar; form.showTab(keys[0]); form.root.hidden = false;
  const press = (key, more = {}) => { const e = new (host.ownerDocument.defaultView.KeyboardEvent)("keydown", { key, bubbles: true, cancelable: true, ...more }); (host.ownerDocument.activeElement.closest(".dlg-tabs") ? host.ownerDocument.activeElement : bar).dispatchEvent(e); return form.tab; };
  assert.equal(press("ArrowUp"), keys.at(-1)); assert.equal(press("ArrowDown"), keys[0]); assert.equal(press("ArrowDown"), keys[1]); assert.equal(press("End"), keys.at(-1)); assert.equal(press("Home"), keys[0]);
  assert.equal(host.ownerDocument.activeElement, form.tabs.get(keys[0])); assert.equal(press("ArrowDown", { metaKey: true }), keys[0]); assert.equal(press("a"), keys[0]);
  assert.deepEqual([...form.tabs.values()].filter((b) => b.tabIndex === 0).length, 1); assert.equal(bar.getAttribute("aria-orientation"), "vertical");
});
