import test from "node:test";
import assert from "node:assert/strict";
import { feedDoc, feedRaw, newWorld, overHerdr } from "./over-herdr.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Secretary } from "../src/secretary/index.js";
import { secretaryKey } from "../src/secretary/agent.js";
import { defaultSoul } from "../src/secretary/texts.js";

const LABEL = "shinazabu.secretary", H = 3600_000, NOW = new Date(2026, 11, 22, 12, 0).getTime();
const flush = async () => { for (let i = 0; i < 80; i++) await Promise.resolve(); };
const down = () => { throw Object.assign(new Error("core connection is down"), { kind: "down" }); };
const full = () => Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC", syscall: "write" });

// the real parts over a manual clock and a core that keeps terminals; config is saved to a file, as main.js does
function setup(t, { config = {}, configDir = null, docs = { "": ["sp1", "sp2"] }, ...options } = {}) {
  const dir = configDir ?? fs.mkdtempSync(path.join(os.tmpdir(), "office-secretary-"));
  if (!configDir) t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const h = { dir, now: NOW, config, calls: [], terms: new Map(), fail: {}, opened: [], notes: [], logs: [], runs: [], n: 0, t: 0 };
  h.home = path.join(dir, "secretary", "home");
  const timers = new Map(); let id = 0;
  h.timers = {
    setTimeout: (fn, ms) => { timers.set(++id, { fn, at: h.now + ms }); return id; }, clearTimeout: (k) => timers.delete(k),
    setInterval: (fn, ms) => { timers.set(++id, { fn, at: h.now + ms, every: ms }); return id; }, clearInterval: (k) => timers.delete(k),
  };
  h.pending = () => timers.size;
  h.core = { call: async (method, params) => {
    h.calls.push([method, structuredClone(params)]);
    if (h.fail[method]) await h.fail[method](params);
    if (method === "terminal.list") return { terminals: structuredClone([...h.terms.values()].filter((x) => params.all || x.state === "live")) };
    if (method === "terminal.run") {
      const address = `s${++h.n}`;
      h.runs.push({ soul: h.read("soul.md"), memory: h.read("memory.md") });
      h.terms.set(address, { address, state: "live", labels: { ...params.labels }, argv: params.argv, parent: null, status: null, turn: 0, foreground: { pid: 5, name: "node" }, created_ms: h.now + 1 });
      return { address };
    }
    const x = h.terms.get(params.terminal);
    if (method === "terminal.kill") x.state = "finished";
    if (method === "terminal.rm") h.terms.delete(x.address);
    if (method === "terminal.send") return { turn: x.turn };
    return {};
  } };
  h.world = newWorld({ now: () => h.now });
  for (const [m, ids] of Object.entries(docs)) feedDoc(h.world, m || null, { spaces: ids.map((i) => ({ id: i, name: `name-${i}`, folder: `/w/${i}`, tabs: [] })) }, 1);
  h.save = (next) => { fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify(next)); h.config.secretary = next.secretary; };
  h.sec = new Secretary({
    configDir: dir, terminals: overHerdr(h.core), world: h.world, conversations: { history: async () => null }, getConfig: () => h.config, saveConfig: (n) => h.save(n),
    openPath: async (p) => { h.opened.push(p); }, notify: (n) => h.notes.push(n), passive: false, log: (...a) => h.logs.push(a.join(" ")), now: () => h.now, timers: h.timers, ...options,
  });
  t.after(() => h.sec.stop());
  h.op = (name, args) => h.sec.ops[`secretary_${name}`](args);
  h.state = () => h.world.get().secretary;
  h.disk = () => JSON.parse(fs.readFileSync(path.join(dir, "config.json"), "utf8")).secretary;
  h.read = (name) => { try { return fs.readFileSync(path.join(h.home, name), "utf8"); } catch { return null; } };
  h.write = (name, text) => { const f = path.join(h.home, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  h.ls = (p) => { try { return fs.readdirSync(path.join(dir, "secretary", p)).sort(); } catch { return null; } };
  h.sync = async () => { feedRaw(h.world, structuredClone([...h.terms.values()])); h.sec.observe(h.world.get()); await flush(); };
  h.is = async (state, turn = 0) => { Object.assign(h.terms.get(`s${h.n}`), { status: { app: "claude-code", state }, turn }); await h.sync(); };
  h.live = () => [...h.terms.values()].filter((x) => x.state === "live").map((x) => x.address);
  h.of = (method) => h.calls.filter(([m]) => m === method).map(([, p]) => p);
  h.pass = async (ms) => {
    const end = h.now + ms;
    for (;;) {
      const next = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      h.now = Math.max(h.now, next[1].at);
      if (next[1].every) next[1].at += next[1].every; else timers.delete(next[0]);
      next[1].fn(); await flush();
    }
    h.now = end;
  };
  h.up = async (...rooms) => { await h.op("set", { enabled: true, app: "claude" }); for (const r of rooms) await h.op("space", { roomId: r, allowed: true }); await h.is("idle"); h.now += 1000; };
  // (a standup covers what was recorded before the moment it is prepared)
  h.done = (room, text = "Did it", more = {}) => { h.sec.onRecord({ kind: "done", person: { address: "t1", name: "Ada", app: "kiro-cli", room }, text, source: "screen", at: h.now, turn: ++h.t, ...more }); h.now += 10; };
  h.records = () => (h.ls("records") ?? []).flatMap((f) => fs.readFileSync(path.join(dir, "secretary", "records", f), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)));
  h.stateFile = (s) => { const f = path.join(dir, "secretary", "state.json"); if (s) fs.writeFileSync(f, JSON.stringify(s)); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null; };
  h.standup = () => h.state().standup;
  h.answer = async (name, body, turn) => { h.write(`standup/${h.standup().id}/${name}`, body); await h.is("idle", turn); };
  // a standup up to its list: one item per finished record
  h.list = async (turn = 1) => {
    await h.op("standup", { do: "prepare" }); await flush();
    const items = h.records().filter((r) => r.kind === "done").map((r, i) => ({ id: `i${i}`, status: "open", room: r.room, title: r.text, refs: [r.id] }));
    await h.answer("items.json", JSON.stringify({ items }), turn);
  };
  return h;
}

// ---- the switch ----

test("on needs an agent type; without one nothing starts and nothing is made", async (t) => {
  const h = setup(t);
  await h.sec.start();
  await assert.rejects(h.op("set", { enabled: true }), /agent type/);
  await assert.rejects(h.op("set", { enabled: true, app: "vim" }), /vim/);
  await assert.rejects(h.op("set", { enabled: "yes", app: "claude" }));
  await h.op("set", { app: "codex" });
  assert.deepEqual([h.of("terminal.run"), fs.existsSync(path.join(h.dir, "secretary")), h.state().app, h.state().enabled], [[], false, "codex", false]);
});

test("on starts the agent and is saved; off ends it and keeps every file; a new type keeps soul and memory", async (t) => {
  const h = setup(t);
  await h.op("set", { enabled: true, app: "claude" });
  assert.deepEqual([h.disk().enabled, h.disk().app, h.disk().enabledAt, h.state().status], [true, "claude", NOW, "starting"]);
  await h.is("idle");
  assert.deepEqual([h.state().status, h.state().person.address, h.state().standup.phase], ["ready", "s1", "idle"]);
  h.write("soul.md", "mine"); h.write("memory.md", "note");
  h.now += 5; await h.op("set", { app: "codex" });
  assert.deepEqual([h.live(), h.disk().enabledAt, h.read("soul.md"), h.read("memory.md")], [["s2"], NOW, "mine", "note"]);
  const files = fs.readdirSync(h.home);
  await h.op("set", { enabled: false });
  assert.deepEqual([h.live(), h.state().status, h.state().enabled, fs.readdirSync(h.home)], [[], "off", false, files]);
  assert.equal(h.read("memory.md"), "note");
});

test("start: runs a secretary that is on, ends one left over from when it was turned off, and calls nothing for a new office", async (t) => {
  const on = setup(t, { config: { secretary: { enabled: true, app: "claude", enabledAt: 1, spaces: {} } } });
  assert.equal(on.state().enabled, true);
  await on.sec.start();
  assert.deepEqual(on.live(), ["s1"]);
  const off = setup(t, { config: { secretary: { enabled: false, app: "claude", enabledAt: 1, spaces: {} } } });
  off.terms.set("a1", { address: "a1", state: "live", labels: { [LABEL]: secretaryKey(off.home) }, status: { app: "claude-code", state: "idle" } });
  await off.sync();
  assert.deepEqual(off.world.get().people, []);
  await off.sec.start();
  assert.deepEqual([off.live(), fs.existsSync(path.join(off.dir, "secretary"))], [[], false]);
  const none = setup(t); await none.sec.start();
  assert.deepEqual(none.calls, []);
});

test("turning it off gives up a standup in progress; a finished report is still there when it is on again", async (t) => {
  const h = setup(t); await h.up("sp1"); h.done("sp1");
  await h.list();
  assert.equal(h.standup().phase, "picking");
  await h.op("set", { enabled: false });
  assert.deepEqual([h.standup(), h.ls("home/standup")], [null, []]);
  await h.op("set", { enabled: true }); await h.is("idle");
  assert.equal(h.standup().phase, "idle");
  await h.list(2); await h.op("standup", { do: "report", ids: ["i0"] }); await flush(); await h.answer("report.md", "# R", 3);
  await h.op("set", { enabled: false }); await h.op("set", { enabled: true });
  assert.deepEqual([h.standup().phase, h.standup().report], ["ready", "# R"]);
});

test("on and a type in one op start exactly one agent of that type", async (t) => {
  const h = setup(t);
  await h.sec.start();
  await h.op("set", { app: "claude", enabled: false });
  await h.op("set", { app: "codex", enabled: true }); await h.is("idle");
  assert.deepEqual([h.of("terminal.run").length, h.live(), h.disk().app, h.state().app, h.state().enabled], [1, ["s1"], "codex", "codex", true]);
  assert.match(h.of("terminal.run")[0].argv.join(" "), /codex/);
});

test("two switches at once: the last one counts, with one terminal at most", async (t) => {
  const h = setup(t);
  await Promise.all([h.op("set", { enabled: true, app: "claude" }), h.op("set", { enabled: false }), h.op("set", { enabled: true })]);
  assert.deepEqual([h.live().length, h.state().enabled], [1, true]);
  await Promise.all([h.op("set", { enabled: true }), h.op("set", { enabled: false })]);
  assert.deepEqual([h.live(), h.state().status], [[], "off"]);
});

// ---- spaces ----

test("a space must be in the world, and the secretary on", async (t) => {
  const h = setup(t);
  await assert.rejects(h.op("space", { roomId: "sp1", allowed: true }), /is off/);
  await assert.rejects(h.op("standup", { do: "prepare" }), /is off/);
  await h.up();
  await assert.rejects(h.op("space", { roomId: "nope", allowed: true }), /Unknown room/);
  await h.op("space", { roomId: "sp1", allowed: true });
  const at = h.state().spaces.sp1;
  h.now += 50; await h.op("space", { roomId: "sp1", allowed: true });
  assert.deepEqual([h.state().spaces, h.disk().spaces], [{ sp1: at }, { sp1: { allowedAt: at } }], "allowed again changes nothing");
  await h.op("space", { roomId: "sp2", allowed: false });
  assert.deepEqual(h.live(), ["s1"], "nor does sealing one that was not allowed");
});

test("records: only of allowed spaces, and none while it is off", async (t) => {
  const h = setup(t);
  h.done("sp1", "off"); await h.up("sp1");
  h.done("sp1", "yes"); h.done("sp2", "no");
  assert.deepEqual(h.records().map((r) => r.text), ["yes"]);
});

test("sealing takes the space out of everything but the reports, and restarts the agent", async (t) => {
  const h = setup(t); await h.up("sp1", "sp2"); h.done("sp1", "secret"); h.done("sp2", "fine");
  const item = (room) => ({ id: `c-${room}`, status: "open", room, space: room, title: `t-${room}`, detail: "", refs: [] });
  h.stateFile({ last: { id: "old", from: 1, cutoff: NOW - H, madeAt: NOW - H, carriedIn: [item("sp1"), item("sp2")] }, open: [item("sp1"), item("sp2")], dropped: [{ room: "sp1", title: "x", to: NOW }, { room: "sp2", title: "y", to: NOW }] });
  for (const f of ["material.md", "items.json", "selection.json", "report.md"]) h.write(`standup/old/${f}`, "secret");
  await h.list();
  assert.equal(h.standup().phase, "picking");
  const before = h.live();
  await h.op("space", { roomId: "sp1", allowed: false });
  assert.deepEqual([Object.keys(h.state().spaces), h.standup().phase, h.ls("home/standup"), h.ls("home/standup/old")], [["sp2"], "idle", ["old"], ["report.md"]]);
  const s = h.stateFile();
  assert.deepEqual([s.open.map((x) => x.room), s.last.carriedIn.map((x) => x.room), s.dropped.map((x) => x.room)], [["sp2"], ["sp2"], ["sp2"]]);
  assert.equal(h.live().length, 1); assert.notDeepEqual(h.live(), before);
  assert.equal(h.records().length, 2, "sealed, not deleted");
  // again: nothing from before, even with the clock set back
  h.now -= 2 * H;
  await h.op("space", { roomId: "sp1", allowed: true }); await h.op("space", { roomId: "sp2", allowed: false });
  h.now += 2 * H + 5000; await h.is("idle");
  await h.op("standup", { do: "prepare" }); await flush();
  assert.equal(h.standup().empty, "nothing");
});

test("sealing leaves a finished report on the screen", async (t) => {
  const h = setup(t); await h.up("sp1"); h.done("sp1");
  await h.list(); await h.op("standup", { do: "report", ids: ["i0"] }); await flush();
  await h.answer("report.md", "# Report", 2);
  assert.deepEqual([h.standup().phase, h.standup().report], ["ready", "# Report"]);
  await h.op("space", { roomId: "sp1", allowed: false });
  assert.deepEqual([h.standup().phase, h.ls(`home/standup/${h.standup().id}`), h.stateFile().open], ["ready", ["report.md"], []]);
});

test("sealing: what the old agent writes while it is ended goes too", async (t) => {
  const h = setup(t); await h.up("sp1"); h.done("sp1"); await h.list();
  const { id } = h.standup();
  h.fail["terminal.kill"] = () => { h.write(`standup/${id}/report.md`, "secret"); h.write("standup/older/items.json", "secret"); };
  await h.op("space", { roomId: "sp1", allowed: false });
  assert.deepEqual(h.ls("home/standup"), []);
});

test("a closed space stays allowed while it has records or unfinished items, and goes with the last", async (t) => {
  const h = setup(t, { docs: { "": ["sp1", "sp2", "sp3"], vps: ["spv"] } }); await h.sec.start(); await h.up("sp1", "sp2", "sp3");
  h.config.secretary.spaces["mac/s1"] = { allowedAt: 1 };                       // its machine has not answered yet
  h.done("sp1"); h.done("sp2");
  feedDoc(h.world, null, { spaces: [{ id: "sp2", name: "two", tabs: [] }] }, 2);
  await h.pass(6 * H);
  assert.deepEqual(Object.keys(h.state().spaces), ["sp1", "sp2", "mac/s1"], "sp3 had nothing");
  const past = { from: 0, madeAt: h.now, id: "x", carriedIn: [], cutoff: h.now + 1 };
  h.stateFile({ last: past, open: [{ id: "c1", room: "sp1", title: "left" }], dropped: [] });
  await h.pass(31 * 24 * H);
  assert.deepEqual([h.records(), Object.keys(h.disk().spaces)], [[], ["sp1", "sp2", "mac/s1"]]);
  h.stateFile({ last: past, open: [], dropped: [] });
  await h.pass(6 * H);
  assert.deepEqual(Object.keys(h.disk().spaces), ["sp2", "mac/s1"]);
});

// ---- clearing ----

test("clear soul and memory: at once, and again between the old agent and the new one", async (t) => {
  for (const [what, file, fresh] of [["soul", "soul.md", defaultSoul("en")], ["memory", "memory.md", ""]]) {
    const h = setup(t); await h.up("sp1"); h.done("sp1");
    h.write("soul.md", "old"); h.write("memory.md", "old");
    let at; h.fail["terminal.kill"] = () => { at = h.read(file); h.write(file, "written back"); };
    await h.op("clear", { what });
    assert.deepEqual([at, h.runs.at(-1)[what], h.read(file)], [fresh, fresh, fresh]);
    assert.equal(h.read(what === "soul" ? "memory.md" : "soul.md"), "old");
    assert.deepEqual([h.live().length, h.of("terminal.kill").length, h.records().length, h.disk().again], [1, 1, 1, undefined]);
  }
  const h = setup(t); await h.up();
  await assert.rejects(h.op("clear", { what: "everything" }));
});

test("delete all records: no record, standup folder or open item is left, nor comes back; soul and memory stay", async (t) => {
  const h = setup(t); await h.up("sp1"); h.done("sp1"); await h.list();
  await h.op("standup", { do: "report", ids: ["i0"] }); await flush(); await h.answer("report.md", "# R", 2);
  h.write("soul.md", "mine"); h.write("memory.md", "note");
  h.now += 1000;
  h.fail["terminal.kill"] = () => h.write("standup/late/report.md", "x");
  await h.op("clear", { what: "records" });
  assert.deepEqual([h.records(), h.ls("home/standup"), h.stateFile(), h.standup().phase], [[], [], null, "idle"]);
  assert.deepEqual([h.read("soul.md"), h.read("memory.md"), h.disk().enabledAt, h.live().length], ["mine", "note", h.now, 1]);
  h.done("sp1", "from before", { at: h.now - 500 });
  assert.deepEqual(h.records(), []);
});

test("a standup prepared while the cleared agent still has to go is left alone", async (t) => {
  const h = setup(t); await h.up("sp1"); h.done("sp1");
  h.fail["terminal.list"] = down;
  await h.op("clear", { what: "records" });
  h.now += 1000; h.done("sp1", "new");
  await h.op("standup", { do: "prepare" }); await flush();
  h.fail = {}; await h.pass(10_000);
  assert.deepEqual(h.ls(`home/standup/${h.standup().id}`), ["material.md"]);
  await h.is("idle");
  assert.equal(h.of("terminal.send").length, 1);
});

test("a clear holds when the core is away, also over an office restart", async (t) => {
  const h = setup(t); await h.up(); h.write("memory.md", "old");
  h.fail["terminal.list"] = down;
  await h.op("clear", { what: "memory" });
  assert.equal(h.state().status, "starting");
  h.write("memory.md", "written back");
  h.sec.stop();
  const next = setup(t, { config: { secretary: h.disk() }, configDir: h.dir });
  next.terms = h.terms; next.n = 1; next.now = h.now + 60_000;
  next.core.call("terminal.list", { all: true });
  await next.sec.start();
  assert.deepEqual([next.live(), next.read("memory.md"), next.runs.length], [["s2"], "", 1]);
  // and the new one is reused from then on
  next.sec.stop();
  const third = setup(t, { config: { secretary: next.disk() }, configDir: h.dir });
  third.terms = next.terms; third.n = 2; third.write("memory.md", "new note");
  await third.sec.start();
  assert.deepEqual([third.live(), third.read("memory.md")], [["s2"], "new note"]);
});

test("clear and open work while it is off if the folder is there, and start nothing", async (t) => {
  const h = setup(t);
  for (const [op, what] of [["clear", "memory"], ["open", "folder"]]) await assert.rejects(h.op(op, { what }), /no folder/);
  assert.equal(fs.existsSync(path.join(h.dir, "secretary")), false);
  await h.up(); await h.op("set", { enabled: false });
  h.write("memory.md", "old");
  await h.op("clear", { what: "memory" }); await h.op("open", { what: "folder" }); await h.op("open", { what: "soul" });
  assert.deepEqual([h.read("memory.md"), h.live(), h.opened, h.disk().again], ["", [], [path.join(h.dir, "secretary"), path.join(h.home, "soul.md")], undefined]);
  h.write("soul.md", "edited"); await h.op("set", { enabled: true });
  assert.equal(h.read("soul.md"), "edited", "nothing is cleared later");
  await assert.rejects(h.op("open", { what: "/etc/passwd" }));
});

test("a clear during a seal: both hold, one agent", async (t) => {
  const h = setup(t); await h.up("sp1"); h.done("sp1"); h.write("memory.md", "old"); await h.list();
  await Promise.all([h.op("space", { roomId: "sp1", allowed: false }), h.op("clear", { what: "memory" }), h.op("clear", { what: "soul" })]);
  assert.deepEqual([h.live().length, h.read("memory.md"), h.state().spaces, h.ls("home/standup"), h.disk().again], [1, "", {}, [], undefined]);
});

// ---- when the disk, the clock or the office lets it down ----

// fs calls on a path that ends with `name` fail until the returned function is called
function broken(t, method, name) {
  const real = fs[method];
  const fake = t.mock.method(fs, method, (p, ...a) => { if (String(p).endsWith(name)) throw full(); return real(p, ...a); });
  return () => fake.mock.restore();
}

test("a seal whose folder cannot be deleted: the standup is over, and no agent starts until it is gone", async (t) => {
  for (const phase of ["picking", "listing"]) {
    const h = setup(t); await h.up("sp1", "sp2"); h.done("sp1", "secret");
    if (phase === "picking") await h.list(); else { await h.op("standup", { do: "prepare" }); await flush(); }
    const { id } = h.standup();
    assert.equal(h.standup().phase, phase);
    const mend = broken(t, "rmSync", id);
    await assert.rejects(h.op("space", { roomId: "sp1", allowed: false }), /ENOSPC/);
    assert.deepEqual([h.standup().phase, h.standup().items, h.live(), h.state().status], ["idle", [], [], "failed"], phase);
    await assert.rejects(h.op("standup", { do: "report", ids: ["i0"] }));
    mend(); await h.pass(10_000);
    assert.deepEqual([h.ls("home/standup"), h.live().length, h.disk().again], [[], 1, undefined], phase);
  }
});

test("a seal also takes what the old agent writes late for an earlier unfinished standup", async (t) => {
  const h = setup(t); await h.up("sp1"); h.write("standup/early/material.md", "secret"); h.write("standup/made/report.md", "# R");
  h.fail["terminal.kill"] = () => h.write("standup/early/report.md", "secret");
  await h.op("space", { roomId: "sp1", allowed: false });
  assert.deepEqual(h.ls("home/standup"), ["made"]);
});

test("delete all records while state.json cannot be written or removed: its items reach no later standup", async (t) => {
  for (const method of ["writeFileSync", "rmSync"]) {
    const h = setup(t); await h.up("sp1"); h.done("sp1", "old work");
    h.stateFile({ last: { id: "x", from: 1, cutoff: h.now - 100, madeAt: h.now - 100, carriedIn: [] }, open: [{ id: "c1", status: "open", room: "sp1", space: "one", title: "old item", detail: "", refs: [] }], dropped: [{ room: "sp1", title: "old drop", to: h.now }] });
    const mend = broken(t, method, method === "rmSync" ? "state.json" : "state.json.tmp");
    const r = await h.op("clear", { what: "records" }).then(() => "ok", (e) => e.message);
    if (method === "writeFileSync") assert.equal(r, "ok"); else assert.match(r, /ENOSPC/);
    h.now += 1000; h.done("sp1", "new work");
    await h.op("standup", { do: "prepare" }); await flush();
    const { id } = h.standup(), material = h.read(`standup/${id}/material.md`);
    assert.match(material, /new work/); assert.doesNotMatch(material, /old (work|item|drop)/);
    mend(); await h.pass(10_000);
    assert.deepEqual([h.stateFile(), h.standup().id, h.ls(`home/standup/${id}`), h.live().length, h.records().map((x) => x.text)], [null, id, ["material.md"], 1, ["new work"]]);
  }
});

test("the office dies inside a deletion: the next start finishes it before any agent or backfill", async (t) => {
  const h = setup(t); await h.up("sp1"); h.done("sp1", "deleted");
  h.stateFile({ last: null, open: [{ id: "c1", room: "sp1", title: "old" }], dropped: [] }); h.write("standup/old/report.md", "x");
  const from = path.join(h.dir, "secretary"), copy = path.join(h.dir, "copy");
  fs.cpSync(from, copy, { recursive: true });
  h.fail["terminal.list"] = down;   // the old agent is not ended before the office dies
  await h.op("clear", { what: "records" });
  h.sec.stop(); fs.rmSync(from, { recursive: true }); fs.renameSync(copy, from);   // as if nothing after the save was done
  assert.deepEqual([h.records().length, !!h.disk().again], [1, true]);
  let atRead = null;
  const turns = [{ prompt: "p", reply: "deleted", at: h.now - 500, promptAt: h.now - 600, last: true }];
  const next = setup(t, { configDir: h.dir, config: { secretary: h.disk() }, conversations: { history: async () => { atRead ??= next.records().length; return { session: "s", turns }; } } });
  next.now = h.now + 5000; next.terms = h.terms; next.n = 1;
  next.terms.set("t1", { address: "t1", state: "live", labels: { "herdr.space": "sp1" }, status: { app: "claude-code", state: "idle" }, turn: 1, foreground: { pid: 1 }, created_ms: 1 });
  await next.sync();
  assert.equal(atRead, 0);
  await next.sec.start();
  assert.deepEqual([next.records(), next.stateFile(), next.ls("home/standup"), next.disk().again, next.live()], [[], null, [], undefined, ["t1", "s2"]]);
});

test("the clock is set back: a space records at once, and a standup finds it", async (t) => {
  for (const when of ["before it is allowed", "after it is allowed"]) {
    const h = setup(t); await h.up("sp2"); h.done("sp2", "earlier");
    if (when.startsWith("after")) await h.op("space", { roomId: "sp1", allowed: true });
    h.now -= 2 * H; await h.sync();
    if (when.startsWith("before")) await h.op("space", { roomId: "sp1", allowed: true });
    h.now += 1000; h.done("sp1", "after the change");
    assert.deepEqual(h.records().map((r) => r.text), ["earlier", "after the change"], when);
    h.now += 1000; await h.op("standup", { do: "prepare" }); await flush();
    assert.match(h.read(`standup/${h.standup().id}/material.md`), /after the change/, when);
  }
});

test("the clock is set back: sealed turns stay out, though their time is later than the space's", async (t) => {
  const turns = [];
  const h = setup(t, { conversations: { history: async () => ({ session: "s", turns }) } }); await h.up();
  const ended = h.now + 60_000; h.now = ended + 1000;
  turns.push({ prompt: "p", reply: "sealed", at: ended, promptAt: ended - 10, last: true });
  h.terms.set("t1", { address: "t1", state: "live", labels: { "herdr.space": "sp1" }, status: { app: "codex", state: "idle" }, status_ms: ended, turn: 1, foreground: { pid: 1 }, created_ms: 1 });
  await h.sync();
  h.now -= 2 * H; await h.sync();
  await h.op("space", { roomId: "sp1", allowed: true }); await h.sync();
  h.sec.onRecord({ kind: "done", person: { address: "t1", name: "Ada", app: "codex", room: "sp1" }, text: "sealed", source: "transcript", at: ended, turn: 2 });   // drawn again
  h.now += 3 * H; await h.sync();
  assert.deepEqual(h.records(), []);
});

test("the clock is set back and the agent went on: the sealed turn from before stays out", async (t) => {
  const turns = [], agent = (more) => ({ address: "t1", state: "live", labels: { "herdr.space": "sp1" }, foreground: { pid: 1 }, created_ms: 1, ...more });
  const h = setup(t, { conversations: { history: async () => ({ session: "s", turns }) } }); await h.up();
  const ended = h.now, two = ended - 2 * H + 5000;
  turns.unshift({ prompt: "sealed prompt", reply: "sealed", at: ended, promptAt: ended - 10 });
  h.now = two; h.terms.set("t1", agent({ status: { app: "claude-code", state: "working" }, status_ms: two, turn: 1 })); await h.sync();
  h.now += 1000; await h.op("space", { roomId: "sp1", allowed: true });
  h.now += 3 * H;
  turns.unshift({ prompt: "p2", reply: "new", at: two + 60_000, promptAt: two, last: true });
  h.terms.set("t1", agent({ status: { app: "claude-code", state: "idle" }, status_ms: two + 60_000, turn: 2 })); await h.sync();
  assert.deepEqual(h.records(), [], "nor is the new one read back: by its time the secretary was not on yet");
});

test("the clock is set back: allowed, sealed and allowed again are three moments", async (t) => {
  const h = setup(t); await h.up("sp2"); h.done("sp2", "earlier");
  h.now -= 2 * H; await h.sync();
  await h.op("space", { roomId: "sp1", allowed: true }); await h.sync(); const first = h.state().spaces.sp1;
  h.now += 1000; await h.op("space", { roomId: "sp1", allowed: false }); await h.sync();
  h.now += 1000; const ended = h.now;
  h.now += 300; await h.op("space", { roomId: "sp1", allowed: true });
  assert.ok(h.state().spaces.sp1 > first);
  h.now += 400; h.done("sp1", "sealed", { at: ended });
  h.now += 1000; h.done("sp1", "new");
  assert.deepEqual(h.records().map((r) => r.text), ["earlier", "new"]);
});

test("an agent that moved out of a sealed space before the office restarted keeps its old turns to itself", async (t) => {
  const turns = [], conversations = { history: async () => ({ session: "s", turns }) };
  const agent = (space) => ({ address: "t1", state: "live", labels: { "herdr.space": space }, status: { app: "claude-code", state: "idle" }, status_ms: NOW, turn: 1, foreground: { pid: 1 }, created_ms: 1 });
  const h = setup(t, { conversations }); h.terms.set("t1", agent("sp2")); await h.sync();
  await h.sec.start(); await h.op("set", { enabled: true, app: "claude" }); await h.op("space", { roomId: "sp1", allowed: true }); await h.sync();
  assert.equal(fs.statSync(path.join(h.dir, "secretary", "places.json")).mode & 0o777, 0o600);
  await h.op("clear", { what: "records" });
  h.now += 60_000; turns.push({ prompt: "p", reply: "sealed", at: h.now, promptAt: h.now - 10, last: true });
  h.sec.stop();
  const next = setup(t, { configDir: h.dir, config: { secretary: h.disk() }, conversations });
  next.terms = h.terms; next.n = h.n; next.now = h.now + 60_000; next.terms.set("t1", agent("sp1"));
  await next.sync(); await next.sec.start(); await next.sync();
  assert.deepEqual(next.records(), []);
});

test("places that cannot be saved are an error of the secretary only, until they can", async (t) => {
  const h = setup(t); await h.sec.start(); await h.up();
  const mend = broken(t, "writeFileSync", "places.json.tmp");
  const agent = (space) => h.terms.set("t1", { address: "t1", state: "live", labels: { "herdr.space": space }, status: { app: "claude-code", state: "idle" }, turn: 1, foreground: { pid: 1 }, created_ms: 1 });
  agent("sp1"); await h.sync();
  assert.match(h.state().error, /ENOSPC/);
  mend(); await h.sync();
  assert.equal(h.state().error, null);
});

test("the clocks of other machines are saved when a space is allowed, on turning on and on deleting the records", async (t) => {
  const h = setup(t, { docs: { "": ["sp1"], vps: ["a", "b"] } });
  const far = (address, space, status_ms) => h.terms.set(address, { address, state: "live", labels: { "herdr.space": space }, status: { app: "codex", state: "idle" }, status_ms, turn: 1, foreground: { pid: 1 }, created_ms: 1 });
  far("vps/t1", "a", NOW + 5000); far("vps/t2", "a", NOW + 4000); far("vps/t3", "b", NOW + 9000); far("t4", "sp1", NOW - 5);
  h.world.setMachines([{ name: "vps", state: "connected" }]); await h.sync();
  await h.op("set", { enabled: true, app: "claude" });
  assert.deepEqual(h.disk().enabledClocks, { vps: NOW + 9000 });
  await h.op("space", { roomId: "vps/a", allowed: true }); await h.op("space", { roomId: "sp1", allowed: true });
  assert.deepEqual([h.disk().spaces["vps/a"].clocks, Object.keys(h.disk().spaces.sp1), h.state().spaces["vps/a"]], [{ vps: NOW + 5000 }, ["allowedAt"], h.disk().spaces["vps/a"].allowedAt]);
  far("vps/t1", "a", NOW + 7000); far("vps/t3", "b", NOW + 12000); await h.sync();
  await h.op("clear", { what: "records" });
  assert.deepEqual([h.disk().spaces["vps/a"].clocks, h.disk().enabledClocks], [{ vps: NOW + 7000 }, { vps: NOW + 12000 }]);
});

test("the clock is set back after a clear: the new terminal is still reused after an office restart", async (t) => {
  const h = setup(t); await h.up(); await h.op("clear", { what: "memory" }); await h.is("idle");
  h.now -= 2 * H; await h.op("clear", { what: "memory" }); await h.is("idle");
  const live = h.live(); h.sec.stop();
  const next = setup(t, { configDir: h.dir, config: { secretary: h.disk() } });
  next.terms = h.terms; next.n = h.n; next.now = h.now;
  await next.sec.start();
  assert.deepEqual([next.live(), live.length], [live, 1]);
});

test("the clock is set back and the clear could not end the old terminal: it is not taken for a new one", async (t) => {
  const h = setup(t); await h.up();
  h.now -= 2 * H; h.fail["terminal.list"] = down;
  await h.op("clear", { what: "memory" }); h.sec.stop();
  const next = setup(t, { configDir: h.dir, config: { secretary: h.disk() } });
  next.terms = h.terms; next.n = h.n; next.now = h.now;
  await next.sec.start();
  assert.deepEqual(next.live(), ["s2"]);
});

// ---- standup, errors, quitting ----

test("standup ops reach the standup; its notes carry the secretary's address", async (t) => {
  const h = setup(t); await h.up("sp1"); h.done("sp1", "a"); h.now++; h.done("sp1", "b");
  await h.list();
  assert.deepEqual([h.notes, h.standup().unseen], [[{ title: "Standup list ready", sound: "done", address: "s1" }], true]);
  await h.op("standup", { do: "seen" });
  assert.equal(h.standup().unseen, false);
  await h.op("standup", { do: "drop", itemId: "i0" });
  assert.deepEqual(h.standup().items.map((x) => x.id), ["i1"]);
  await assert.rejects(h.op("standup", { do: "retry" }), /retry/);
  await assert.rejects(h.op("standup", { do: "report", ids: [] }));
  await assert.rejects(h.op("standup", { do: "constructor" }));
  assert.equal(h.state().error, null, "a wrong click is no fault of the secretary");
});

test("a full disk: the seal still holds, the error is shown, and nothing else breaks", async (t) => {
  const h = setup(t); await h.up("sp1"); h.done("sp1");
  const save = h.save; h.save = () => { throw full(); };
  await assert.rejects(h.op("space", { roomId: "sp2", allowed: true }), /ENOSPC/);
  assert.deepEqual(Object.keys(h.state().spaces), ["sp1"], "not allowed, as it could not be saved");
  await assert.rejects(h.op("space", { roomId: "sp1", allowed: false }), /ENOSPC/);
  assert.deepEqual([h.state().spaces, /ENOSPC/.test(h.state().error), h.logs.some((l) => /ENOSPC/.test(l))], [{}, true, true]);
  h.save = save; await h.op("set", { enabled: true }); await h.is("idle");
  assert.deepEqual([h.state().error, h.live().length, h.disk().spaces], [null, 1, {}]);
});

test("a backup that cannot be written is shown until one can", async (t) => {
  const h = setup(t); await h.up("sp1");
  const dir = path.join(h.dir, "secretary", "records");
  fs.rmSync(dir, { recursive: true }); fs.writeFileSync(dir, "in the way");
  h.done("sp1"); h.sec.observe(h.world.get());
  assert.ok(h.state().error);
  fs.rmSync(dir); h.done("sp1");
  assert.deepEqual([h.state().error, h.records().length], [null, 1]);
});

test("the office quits: no terminal is ended, no timer is left", async (t) => {
  const h = setup(t); await h.sec.start(); await h.up();
  h.calls.length = 0; h.sec.stop(); await flush();
  assert.deepEqual([h.calls, h.pending(), h.live()], [[], 0, ["s1"]]);
  await h.sec.start();
  assert.deepEqual([h.calls, h.pending()], [[], 0]);
});

test("passive: every op is refused, nothing is written or called; the world still shows the secretary", async (t) => {
  const config = { secretary: { enabled: true, app: "claude", enabledAt: 1, spaces: { sp1: { allowedAt: 7 } } } };
  const h = setup(t, { config, passive: true });
  await h.sec.start();
  for (const op of Object.keys(h.sec.ops)) await assert.rejects(h.sec.ops[op]({ enabled: false, roomId: "sp1", what: "folder", do: "prepare" }), /Read-only/, op);
  h.done("sp1");
  h.terms.set("a1", { address: "a1", state: "live", labels: { [LABEL]: secretaryKey(h.home) }, status: { app: "claude-code", state: "idle" } });
  await h.sync(); await h.pass(24 * H);
  h.sec.stop();
  assert.deepEqual([h.calls, h.opened, fs.readdirSync(h.dir)], [[], [], []]);
  const { enabled, app, spaces, status, person } = h.state();
  assert.deepEqual([enabled, app, spaces, status, person.address], [true, "claude", { sp1: 7 }, "ready", "a1"]);
});

test("a watched Standup view: no note for the list or the report; forgotten when its client goes", async (t) => {
  const h = setup(t); await h.up("sp1"); h.done("sp1");
  const client = (id) => { const fns = []; return { id, onClose: (f) => fns.push(f), close: () => fns.forEach((f) => f()) }; };
  const a = client(1), b = client(2), watch = (on, c) => h.sec.ops.secretary_watch({ on }, c);
  assert.equal(await watch(true, a), null);
  await assert.rejects(watch("yes", a));
  await h.list(); assert.equal(h.standup().phase, "picking");
  assert.deepEqual(h.notes, []);
  await watch(true, b); await watch(false, a);
  await h.op("standup", { do: "report", ids: ["i0"] }); await flush(); await h.answer("report.md", "# R", 2);
  assert.equal(h.standup().phase, "ready"); assert.deepEqual(h.notes, [], "one of two windows still looks at it");
  b.close();
  await watch(true, b);   // was on its way as the connection closed
  await h.list(3);
  assert.deepEqual(h.notes.map((n) => n.title), ["Standup list ready"]);
  await watch(true, a); await watch(false, a);
  await h.op("standup", { do: "report", ids: ["i0"] }); await flush(); await h.answer("report.md", "# R2", 4);
  assert.deepEqual(h.notes.map((n) => n.title), ["Standup list ready", "Report ready"]);
  await h.op("set", { enabled: false });
  assert.equal(await watch(false, a), null, "the panel closes as the secretary is turned off");
});
