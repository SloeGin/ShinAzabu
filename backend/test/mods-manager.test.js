import { test, after } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Mods, MAX_ENTRIES, MAX_LOG_LINES, RATES, DROP_REPORT_MS } from "../src/mods/manager.js";
import { KILL_MS, SHUTDOWN_KILL_MS } from "../src/mods/host.js";

const temps = [];
after(() => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });

const AREA = {
  model: "area.glb", entry: "Desk",
  states: { idle: { clip: "Idle" }, busy: { clip: "Busy" } },
  events: { ding: { play: "Ding" } },
};

/** A mods folder with the given mods: { id: { ...mod.json overrides } } or a string (raw, invalid mod.json). */
function modsDir(mods) {
  const dir = join(mkdtempSync(join(tmpdir(), "mods-mgr-")), "mods");
  temps.push(dir);
  for (const [id, m] of Object.entries(mods)) addMod(dir, id, m);
  return dir;
}
function addMod(dir, id, m) {
  mkdirSync(join(dir, id), { recursive: true });
  writeFileSync(join(dir, id, "icon.svg"), "<svg/>");
  const json = typeof m === "string" ? m : JSON.stringify({ id, name: id.toUpperCase(), version: "1.0.0", main: "main.mjs", icon: "icon.svg", ...m });
  writeFileSync(join(dir, id, "mod.json"), json);
}

class FakeHost extends EventEmitter {
  constructor(mod) { super(); this.mod = mod; this.sent = []; this.starts = 0; this.stops = 0; this.status = "stopped"; this.accept = true; }
  start() { this.starts++; this.status = "running"; this.emit("status", "running"); }
  stop(killMs) { this.stops++; this.killMs = killMs; this.status = "stopped"; this.emit("status", "stopped"); return Promise.resolve(); }
  send(msg) { this.sent.push(msg); return this.accept; }
}

function setup({ mods = {}, config = {}, passive = false } = {}) {
  const dir = modsDir(mods);
  let cfg = structuredClone(config);
  const saved = [], broadcasts = [], notes = [], opened = [], hosts = {};
  const world = { mods: null, setMods(list) { this.mods = list; } };
  // manual time: advance(ms) moves the clock and runs the timers that fall due
  const due = new Map();
  let tid = 0;
  const clock = {
    t: 1_000_000,
    advance(ms) {
      this.t += ms;
      for (const [k, x] of [...due].sort((a, b) => a[1].at - b[1].at)) if (x.at <= this.t) { due.delete(k); x.fn(); }
    },
  };
  const timers = { setTimeout: (fn, ms) => { due.set(++tid, { fn, at: clock.t + ms }); return tid; }, clearTimeout: (k) => due.delete(k) };
  const m = new Mods({
    now: () => clock.t, timers,
    modsDir: dir, sdkPath: "/sdk/office.mjs",
    getConfig: () => cfg,
    saveConfig: (next) => { cfg = next; saved.push(structuredClone(next)); },
    world, passive,
    broadcast: (msg) => broadcasts.push(msg),
    notify: (n) => notes.push(n),
    openUrl: (url) => { if (!/^https?:\/\//i.test(String(url))) throw new Error("only http(s) urls can be opened"); opened.push(url); },
    hostFactory: (mod) => (hosts[mod.id] = new FakeHost(mod)),
  });
  return { m, dir, world, saved, broadcasts, notes, opened, hosts, clock, cfg: () => cfg };
}
const modOf = (world, id) => world.mods.find((x) => x.id === id);
const tick = () => new Promise((r) => setImmediate(r));

test("world.mods carries the manifest's panel path (null without one, and for an invalid mod)", async () => {
  const { m, world } = setup({ mods: { paneled: { panel: "panel/app.html" }, plain: {}, broken: "{ nope" } });
  await m.scan();
  assert.equal(modOf(world, "paneled").panel, "panel/app.html");
  assert.equal(modOf(world, "plain").panel, null);
  assert.equal(modOf(world, "broken").panel, null);
});

test("world.mods carries faces (null without any)", async () => {
  const { m, world } = setup({ mods: { two: { panel: "p.html", faces: ["chat", "list"] }, plain: { panel: "p.html" } } });
  await m.scan();
  assert.deepEqual(modOf(world, "two").faces, ["chat", "list"]);
  assert.equal(modOf(world, "plain").faces, null);
});

test("scan → world.mods lists valid and invalid mods", async () => {
  const { m, world } = setup({ mods: { alpha: { area: AREA }, beta: {}, broken: "{ nope" } });
  await m.scan();
  assert.deepEqual(world.mods.map((x) => x.id), ["alpha", "beta", "broken"]);
  const a = modOf(world, "alpha");
  assert.equal(a.name, "ALPHA");
  assert.equal(a.version, "1.0.0");
  assert.equal(a.icon, "icon.svg");
  assert.equal(a.area, null);
  assert.equal(a.glass, true);
  assert.deepEqual(Object.keys(a.manifestArea.states), ["idle", "busy"]);
  assert.equal(a.enabled, false);
  assert.equal(a.consented, false);
  assert.equal(a.status, "stopped");
  assert.equal(a.reason, null);
  assert.deepEqual(a.log, []);
  assert.equal(a.unread, 0);
  assert.equal(a.state, "idle");
  assert.deepEqual(a.entries, []);
  assert.equal(modOf(world, "beta").manifestArea, null);
  assert.equal(a.panel, null, "no panel in its manifest");
  const b = modOf(world, "broken");
  assert.equal(b.status, "invalid");
  assert.match(b.reason, /not valid JSON/);
});

test("enable without consent is refused; with consent starts the host", async () => {
  const { m, world, hosts, cfg } = setup({ mods: { alpha: {} } });
  await m.scan();
  await assert.rejects(m.set({ id: "alpha", enabled: true }), /consent/);
  assert.equal(hosts.alpha, undefined);
  await m.set({ id: "alpha", enabled: true, consent: true });
  assert.equal(hosts.alpha.starts, 1);
  assert.deepEqual(cfg().mods.enabled, { alpha: true });
  assert.deepEqual(cfg().mods.consented, { alpha: true });
  const a = modOf(world, "alpha");
  assert.equal(a.enabled, true);
  assert.equal(a.consented, true);
  assert.equal(a.status, "running");
  await m.set({ id: "alpha", enabled: false });
  assert.equal(hosts.alpha.stops, 1);
  assert.equal(modOf(world, "alpha").status, "stopped");
  await assert.rejects(m.set({ id: "nope", enabled: true }), /unknown mod/);
});

test("enabled and consented mods start on scan", async () => {
  const { m, hosts } = setup({ mods: { alpha: {}, beta: {} }, config: { mods: { enabled: { alpha: true, beta: true }, consented: { alpha: true } } } });
  await m.scan();
  assert.equal(hosts.alpha.starts, 1);
  assert.equal(hosts.beta, undefined, "enabled without consent does not run");
});

test("area moves from the old holder", async () => {
  const { m, world, cfg } = setup({ mods: { alpha: { area: AREA }, beta: { area: AREA }, plain: {} } });
  await m.scan();
  await m.set({ id: "alpha", area: "meeting" });
  assert.equal(modOf(world, "alpha").area, "meeting");
  await m.set({ id: "beta", area: "meeting" });
  assert.equal(modOf(world, "alpha").area, null);
  assert.equal(modOf(world, "beta").area, "meeting");
  assert.deepEqual(cfg().mods.areas, { near: null, meeting: "beta" });
  await m.set({ id: "beta", area: "near" });   // a mod holds one area
  assert.deepEqual(cfg().mods.areas, { near: "beta", meeting: null });
  await assert.rejects(m.set({ id: "plain", area: "near" }), /no area/);
  await assert.rejects(m.set({ id: "alpha", area: "roof" }), /area/);
  await m.set({ id: "beta", area: null });
  assert.deepEqual(cfg().mods.areas, { near: null, meeting: null });
});

test("inbox.set is capped and trimmed", async () => {
  const { m, world, hosts } = setup({ mods: { alpha: {} }, config: { mods: { enabled: { alpha: true }, consented: { alpha: true } } } });
  await m.scan();
  const h = hosts.alpha;
  const many = Array.from({ length: 250 }, (_, i) => ({ id: `e${i}`, title: "t".repeat(500), line: "l".repeat(900), at: i, extra: { deep: 1 } }));
  h.emit("message", { t: "inbox.set", entries: [{ id: "bad", title: 5, at: 1 }, ...many] });
  await tick();
  const a = modOf(world, "alpha");
  assert.equal(a.entries.length, MAX_ENTRIES);
  assert.deepEqual(Object.keys(a.entries[0]).sort(), ["at", "id", "line", "title"]);
  assert.equal(a.entries[0].id, "e0");
  assert.equal(a.entries[0].title.length, 120);
  assert.equal(a.entries[0].line.length, 300);
  assert.ok(a.log.some((l) => /inbox/.test(l)), "the bad entry is logged");
  h.emit("message", { t: "inbox.set", entries: "nope" });
  await tick();
  assert.equal(modOf(world, "alpha").entries.length, MAX_ENTRIES, "a bad message is dropped");
  h.emit("message", { t: "unread", n: 1e9 });
  assert.equal(modOf(world, "alpha").unread, 9999);
  h.emit("message", { t: "unread", n: -3 });
  assert.equal(modOf(world, "alpha").unread, 0);
  h.emit("message", { t: "unread", n: "7" });
  assert.equal(modOf(world, "alpha").unread, 0);
});

test("state and log: unknown state is logged; the log keeps the last lines", async () => {
  const { m, world, hosts, clock } = setup({ mods: { alpha: { area: AREA } }, config: { mods: { enabled: { alpha: true }, consented: { alpha: true } } } });
  await m.scan();
  const h = hosts.alpha;
  h.emit("message", { t: "state", name: "busy" });
  assert.equal(modOf(world, "alpha").state, "busy");
  h.emit("message", { t: "state", name: "toString" });
  assert.equal(modOf(world, "alpha").state, "busy");
  assert.ok(modOf(world, "alpha").log.some((l) => /toString/.test(l)));
  for (let i = 0; i < 80; i++) { clock.advance(RATES.log.per); h.emit("log", `line ${i}`); }
  const log = modOf(world, "alpha").log;
  assert.equal(log.length, MAX_LOG_LINES);
  assert.equal(log.at(-1), "line 79");
  h.emit("message", { t: "log", text: "hello" });
  assert.equal(modOf(world, "alpha").log.at(-1), "hello");
  h.emit("message", { t: "whatever" });
  assert.match(modOf(world, "alpha").log.at(-1), /unknown message/);
});

test("trigger broadcasts mod_event; unknown event is logged", async () => {
  const { m, world, hosts, broadcasts } = setup({ mods: { alpha: { area: AREA } }, config: { mods: { enabled: { alpha: true }, consented: { alpha: true } } } });
  await m.scan();
  hosts.alpha.emit("message", { t: "trigger", event: "ding" });
  hosts.alpha.emit("message", { t: "trigger", event: "boom" });
  assert.deepEqual(broadcasts, [{ type: "mod_event", id: "alpha", event: "ding", count: 0 }]);
  assert.ok(modOf(world, "alpha").log.some((l) => /boom/.test(l)));
});

test("mod_event carries the unread count the mod set before triggering", async () => {
  const { m, hosts, broadcasts } = setup({ mods: { alpha: { area: AREA } }, config: { mods: { enabled: { alpha: true }, consented: { alpha: true } } } });
  await m.scan();
  hosts.alpha.emit("message", { t: "unread", n: 3 });
  hosts.alpha.emit("message", { t: "trigger", event: "ding" });
  assert.deepEqual(broadcasts.filter((b) => b.type === "mod_event"), [{ type: "mod_event", id: "alpha", event: "ding", count: 3 }]);
});

test("panel.post broadcasts mod_panel; unserialisable or oversized posts are dropped", async () => {
  const { m, world, hosts, broadcasts } = setup({ mods: { alpha: {} }, config: { mods: { enabled: { alpha: true }, consented: { alpha: true } } } });
  await m.scan();
  hosts.alpha.emit("message", { t: "panel.post", msg: { kind: "hi", list: [1, { a: 2 }] } });
  hosts.alpha.emit("message", { t: "panel.post", msg: "x".repeat(300 * 1024) });
  const cyc = {}; cyc.self = cyc;
  hosts.alpha.emit("message", { t: "panel.post", msg: cyc });
  assert.deepEqual(broadcasts, [{ type: "mod_panel", id: "alpha", msg: { kind: "hi", list: [1, { a: 2 }] } }]);
  assert.equal(modOf(world, "alpha").log.filter((l) => /panel\.post/.test(l)).length, 2);
});

test("notify posts with address mod:<id>; openUrl is http(s) only", async () => {
  const { m, world, hosts, notes, opened, clock } = setup({ mods: { alpha: {} }, config: { mods: { enabled: { alpha: true }, consented: { alpha: true } } } });
  await m.scan();
  hosts.alpha.emit("message", { t: "notify", title: "Mail", body: "3 new", extra: 1 });
  hosts.alpha.emit("message", { t: "notify", title: 4 });
  assert.deepEqual(notes, [{ title: "Mail", body: "3 new", sound: "done", address: "mod:alpha" }], "sounds like an agent's, so the Sound setting applies");
  clock.advance(RATES.notify.per * 3);
  hosts.alpha.emit("message", { t: "notify", title: "Chat", entryId: "spaces/A" });
  hosts.alpha.emit("message", { t: "notify", title: "Chat", entryId: { a: 1 } });
  assert.deepEqual(notes.slice(1), [{ title: "Chat", body: "", sound: "done", address: "mod:alpha", entryId: "spaces/A" }, { title: "Chat", body: "", sound: "done", address: "mod:alpha" }], "an invalid entryId is dropped, the notification stays");
  assert.ok(modOf(world, "alpha").log.some((l) => /entryId/.test(l)));
  hosts.alpha.emit("message", { t: "openUrl", url: "https://example.com" });
  clock.advance(RATES.openUrl.per);
  hosts.alpha.emit("message", { t: "openUrl", url: "file:///etc/passwd" });
  await tick();
  assert.deepEqual(opened, ["https://example.com"]);
  assert.ok(modOf(world, "alpha").log.some((l) => /http/.test(l)));
});

// ---- rate limits (a token bucket per mod and kind; drops summed into one log line at most every DROP_REPORT_MS)
const running = async () => {
  const s = setup({ mods: { alpha: { area: AREA } }, config: { mods: { enabled: { alpha: true }, consented: { alpha: true } } } });
  await s.m.scan();
  const send = (msg, n = 1) => { for (let i = 0; i < n; i++) s.hosts.alpha.emit("message", msg); };
  const reports = () => modOf(s.world, "alpha").log.filter((l) => /rate limit/.test(l));
  return { ...s, send, reports };
};
test("rate limits: notify 3 at once, then 1 per 5 s; openUrl 1 per 10 s", async () => {
  assert.deepEqual(RATES.notify, { per: 5000, burst: 3 });
  assert.deepEqual(RATES.openUrl, { per: 10_000, burst: 1 });
  const { send, notes, opened, clock, reports } = await running();
  send({ t: "notify", title: "x" }, 10);
  assert.equal(notes.length, 3);
  clock.advance(4999); send({ t: "notify", title: "x" });
  assert.equal(notes.length, 3);
  clock.advance(1); send({ t: "notify", title: "x" });
  assert.equal(notes.length, 4);
  send({ t: "openUrl", url: "https://a.example" }, 5);
  clock.advance(9999); send({ t: "openUrl", url: "https://a.example" });
  clock.advance(1); send({ t: "openUrl", url: "https://a.example" });
  await tick();
  assert.equal(opened.length, 2);
  assert.ok(reports().length >= 1 && reports().length <= 3, reports().join(" | "));   // 15 s of drops: at most one line per 5 s
});
test("rate limits: trigger, panel.post and log 20 at once, then 20 a second", async () => {
  for (const k of ["trigger", "panel.post", "log"]) assert.deepEqual(RATES[k], { per: 50, burst: 20 }, k);
  const { send, broadcasts, clock, world } = await running();
  send({ t: "trigger", event: "ding" }, 100);
  send({ t: "panel.post", msg: 1 }, 100);
  assert.equal(broadcasts.filter((b) => b.type === "mod_event").length, 20);
  assert.equal(broadcasts.filter((b) => b.type === "mod_panel").length, 20);
  clock.advance(1000);
  send({ t: "trigger", event: "ding" }, 100);
  assert.equal(broadcasts.filter((b) => b.type === "mod_event").length, 40);
  const before = modOf(world, "alpha").log.length;
  clock.advance(1000);
  send({ t: "log", text: "spam" }, 1000);
  const lines = modOf(world, "alpha").log.slice(before);
  assert.equal(lines.filter((l) => l === "spam").length, 20);
});
test("rate limits: drops are one log line per DROP_REPORT_MS, naming the counts; stderr lines count as log", async () => {
  const { send, hosts, clock, reports } = await running();
  send({ t: "log", text: "spam" }, 500);
  for (let i = 0; i < 500; i++) hosts.alpha.emit("log", "stderr spam", "mod");
  send({ t: "notify", title: "x" }, 10);
  assert.equal(reports().length, 1, "one line at the first drop");
  clock.advance(DROP_REPORT_MS);
  send({ t: "notify", title: "x" });   // gets through, and brings the summary of what was dropped since the first line
  assert.equal(reports().length, 2);
  assert.match(reports()[1], /dropped .*\d+ log.*\d+ notify|dropped .*\d+ notify.*\d+ log/);
  const total = reports().map((l) => [...l.matchAll(/(\d+) (log|notify)/g)].reduce((a, m) => a + Number(m[1]), 0)).reduce((a, b) => a + b, 0);
  assert.equal(total, 980 + 7, "every drop is counted once");
});

test("rate limits: the host's own lines (exited, crashed) are never dropped; the drop summary comes on a timer", async () => {
  const { send, hosts, clock, world, reports } = await running();
  send({ t: "log", text: "spam" }, 100);
  assert.equal(reports().length, 1);
  hosts.alpha.emit("log", "crashed (exit code 1)");
  assert.equal(modOf(world, "alpha").log.at(-1), "crashed (exit code 1)", "not rate-limited");
  hosts.alpha.emit("log", "more stderr", "mod");
  clock.advance(DROP_REPORT_MS);   // nothing else from the mod: the timer brings the summary
  assert.equal(reports().length, 2);
  assert.match(reports()[1], /dropped 80 log/);
  clock.advance(10 * DROP_REPORT_MS);
  assert.equal(reports().length, 2, "nothing left to report, no more lines");
});

test("a handler that throws is logged, not thrown into the host", async () => {
  const s = setup({ mods: { alpha: {} }, config: { mods: { enabled: { alpha: true }, consented: { alpha: true } } } });
  await s.m.scan();
  s.m.notify = () => { throw new Error("kaboom"); };
  assert.doesNotThrow(() => s.hosts.alpha.emit("message", { t: "notify", title: "x" }));
  assert.ok(modOf(s.world, "alpha").log.some((l) => /kaboom/.test(l)));
});

test("panel and inbox ops reach the host; a dropped send still resolves", async () => {
  const { m, hosts } = setup({ mods: { alpha: {} }, config: { mods: { enabled: { alpha: true }, consented: { alpha: true } } } });
  await m.scan();
  m.panelOpened("alpha", "e1");
  m.panelOpened("alpha");
  m.panelMessage("alpha", { q: 1 });
  m.inboxPicked("alpha", "e2");
  m.panelClosed("alpha");
  hosts.alpha.accept = false;
  assert.doesNotThrow(() => m.panelMessage("alpha", { q: 2 }));
  assert.deepEqual(hosts.alpha.sent, [
    { t: "panel.opened", entryId: "e1" }, { t: "panel.opened" }, { t: "panel.message", msg: { q: 1 } },
    { t: "inbox.picked", entryId: "e2" }, { t: "panel.closed" }, { t: "panel.message", msg: { q: 2 } },
  ]);
  assert.throws(() => m.panelMessage("nope", {}), /unknown mod/);
  assert.throws(() => m.inboxPicked("alpha", { x: 1 }), /entryId/);
});

test("panel faces: panelFace sends panel.face; panelOpened carries the face; an unknown face is refused", async () => {
  const { m, hosts } = setup({ mods: { x: { panel: "panel/index.html", faces: ["chat", "list"] }, plain: { panel: "panel/index.html" } },
    config: { mods: { enabled: { x: true, plain: true }, consented: { x: true, plain: true } } } });
  await m.scan();
  m.panelOpened("x", undefined, "chat");
  m.panelFace("x", "list", 1);
  m.panelOpened("x", "e1", "list");
  assert.deepEqual(hosts.x.sent, [{ t: "panel.opened", face: "chat" }, { t: "panel.face", face: "list", index: 1 }, { t: "panel.opened", entryId: "e1", face: "list" }]);
  assert.throws(() => m.panelFace("x", "nope", 0), /face/);
  assert.throws(() => m.panelFace("x", "list", 0), /face/, "the index must be the face's");
  assert.throws(() => m.panelOpened("x", undefined, "nope"), /face/);
  assert.throws(() => m.panelFace("plain", "chat", 0), /face/, "a mod without faces has none to turn to");
  assert.throws(() => m.panelFace("nope", "chat", 0), /unknown mod/);
  // a restarted process hears the face showing now
  m.panelFace("x", "chat", 0);
  hosts.x.sent.length = 0;
  hosts.x.emit("status", "stopped"); hosts.x.emit("status", "running");
  assert.deepEqual(hosts.x.sent, [{ t: "panel.opened", entryId: "e1", face: "chat" }]);
});

test("a restarted mod process is told again that its panel is open (with the last entry), a closed one is not", async () => {
  const { m, hosts } = setup({ mods: { alpha: {} }, config: { mods: { enabled: { alpha: true }, consented: { alpha: true } } } });
  await m.scan();
  const h = hosts.alpha;
  m.panelOpened("alpha", "e7");
  h.sent.length = 0;
  h.status = "stopped"; h.emit("status", "stopped");   // crashed
  h.status = "running"; h.emit("status", "running");   // restarted after its backoff
  assert.deepEqual(h.sent, [{ t: "panel.opened", entryId: "e7" }]);
  m.panelOpened("alpha");                              // reopened without an entry
  m.panelClosed("alpha");
  h.sent.length = 0;
  h.emit("status", "stopped"); h.emit("status", "running");
  assert.deepEqual(h.sent, [], "closed: nothing to tell");
  m.panelOpened("alpha");
  h.sent.length = 0;
  h.emit("status", "stopped"); h.emit("status", "running");
  assert.deepEqual(h.sent, [{ t: "panel.opened" }]);
});

test("rescan after the folder is removed frees the area and stops the host", async () => {
  const { m, world, hosts, dir, cfg } = setup({ mods: { alpha: { area: AREA } }, config: { mods: { enabled: { alpha: true }, consented: { alpha: true }, areas: { near: "alpha", meeting: null } } } });
  await m.scan();
  assert.equal(modOf(world, "alpha").area, "near");
  rmSync(join(dir, "alpha"), { recursive: true });
  addMod(dir, "gamma", {});
  await m.scan();
  assert.equal(hosts.alpha.stops, 1);
  assert.deepEqual(world.mods.map((x) => x.id), ["gamma"]);
  assert.deepEqual(cfg().mods.areas, { near: null, meeting: null });
});

test("stopAll stops every host, with SIGKILL at SHUTDOWN_KILL_MS (under the backend's 1.8 s exit killer)", async () => {
  const { m, hosts } = setup({ mods: { alpha: {}, beta: {} }, config: { mods: { enabled: { alpha: true, beta: true }, consented: { alpha: true, beta: true } } } });
  await m.scan();
  await m.stopAll();
  assert.equal(hosts.alpha.stops, 1);
  assert.equal(hosts.beta.stops, 1);
  assert.equal(hosts.alpha.killMs, SHUTDOWN_KILL_MS);
  assert.ok(SHUTDOWN_KILL_MS < KILL_MS && SHUTDOWN_KILL_MS + 300 <= 1800, "lands before main.js's exit killer");
});

test("passive: scan fills state, set/panel ops throw", async () => {
  const { m, world, hosts, saved } = setup({ passive: true, mods: { alpha: { area: AREA } }, config: { mods: { enabled: { alpha: true }, consented: { alpha: true }, areas: { near: "alpha", meeting: "gone" } } } });
  await m.scan();
  assert.equal(modOf(world, "alpha").area, "near");
  assert.equal(modOf(world, "alpha").enabled, true);
  assert.deepEqual(hosts, {}, "no process in passive mode");
  assert.deepEqual(saved, [], "passive never writes the config");
  await assert.rejects(m.set({ id: "alpha", enabled: false }), /passive/);
  assert.throws(() => m.panelOpened("alpha"), /passive/);
  assert.throws(() => m.panelMessage("alpha", {}), /passive/);
  assert.throws(() => m.inboxPicked("alpha", "e1"), /passive/);
});

test("rescan does not revive a failed mod or one waiting to restart after a crash", async () => {
  const { m, world, hosts } = setup({ mods: { alpha: {}, beta: {} }, config: { mods: { enabled: { alpha: true, beta: true }, consented: { alpha: true, beta: true } } } });
  await m.scan();
  hosts.alpha.status = "failed"; hosts.alpha.emit("status", "failed");     // crashed 5 times in 60 s
  hosts.beta.status = "stopped"; hosts.beta.emit("status", "stopped");     // crashed, waiting in backoff
  await m.scan();
  assert.equal(hosts.alpha.starts, 1);
  assert.equal(hosts.beta.starts, 1);
  assert.equal(modOf(world, "alpha").status, "failed");
  await m.set({ id: "alpha", enabled: true });                              // re-enabling does revive it
  assert.equal(hosts.alpha.starts, 2);
});

test("panel visible: panelVisible sends panel.visible; a non-boolean and an unknown mod are refused", async () => {
  const { m, hosts } = setup({ mods: { x: { panel: "panel/index.html" } }, config: { mods: { enabled: { x: true }, consented: { x: true } } } });
  await m.scan();
  m.panelVisible("x", true);
  m.panelVisible("x", false);
  assert.deepEqual(hosts.x.sent, [{ t: "panel.visible", visible: true }, { t: "panel.visible", visible: false }]);
  assert.throws(() => m.panelVisible("x", "yes"), /visible/);
  assert.throws(() => m.panelVisible("nope", true), /unknown mod/);
});

test("panel visible: a restarted process hears panel.visible after panel.opened; closing forgets it", async () => {
  const { m, hosts } = setup({ mods: { x: { panel: "panel/index.html" } }, config: { mods: { enabled: { x: true }, consented: { x: true } } } });
  await m.scan();
  m.panelOpened("x", undefined);
  m.panelVisible("x", true);
  hosts.x.sent.length = 0;
  hosts.x.emit("status", "stopped"); hosts.x.emit("status", "running");
  assert.deepEqual(hosts.x.sent, [{ t: "panel.opened" }, { t: "panel.visible", visible: true }]);
  m.panelClosed("x");
  m.panelOpened("x", undefined);
  hosts.x.sent.length = 0;
  hosts.x.emit("status", "stopped"); hosts.x.emit("status", "running");
  assert.deepEqual(hosts.x.sent, [{ t: "panel.opened" }], "closed: the old value is gone");
});
