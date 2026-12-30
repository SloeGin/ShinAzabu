import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { secretaryKey } from "../src/secretary/agent.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const main = path.join(here, "..", "src", "main.js");

function setup(scenario, extraEnv = {}, config = { language: "zh" }, prep = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "office-main-"));
  prep?.(dir);
  const hc = path.join(dir, "hc");
  fs.writeFileSync(hc, `#!/bin/sh\nexec node ${JSON.stringify(path.join(here, "fake-hc.js"))} ${JSON.stringify(scenario)}\n`, { mode: 0o755 });
  const log = path.join(dir, "calls.log");
  if (config) { fs.mkdirSync(path.join(dir, "cfg"), { recursive: true }); fs.writeFileSync(path.join(dir, "cfg", "config.json"), JSON.stringify(config)); }
  const env = { ...process.env, SHINAZABU_HC: hc, FAKE_HC_LOG: log, FAKE_BOOT: "bootX", SHINAZABU_BOOT: "bootX", SHINAZABU_CONFIG_DIR: path.join(dir, "cfg"), SHINAZABU_NO_NET: "1", HOME: dir, CLAUDE_CONFIG_DIR: "", ...extraEnv };   // a home of its own: with the net on, the backend starts the hub and moves its folder
  const child = spawn(process.execPath, [main], { env, stdio: ["pipe", "pipe", "pipe"] });
  let buf = "";
  const first = new Promise((resolve) => child.stdout.on("data", (d) => { buf += d; const i = buf.indexOf("\n"); if (i >= 0) resolve(buf.slice(0, i)); }));
  const exited = new Promise((r) => child.on("exit", (code) => r(code)));
  return { child, first, exited, log, dir };
}

test("prints the port/token line first and serves the world over ws", async (t) => {
  const { child, first, exited } = setup("basic");
  t.after(() => { try { child.kill("SIGKILL"); } catch {} });
  const line = JSON.parse(await first);
  assert.match(line.token, /^[0-9a-f]{32}$/);
  assert.ok(line.port > 0);
  const ws = new WebSocket(`ws://127.0.0.1:${line.port}`);
  const msgs = [];
  ws.on("message", (d) => msgs.push(JSON.parse(d.toString())));
  await new Promise((r) => ws.on("open", r));
  ws.send(JSON.stringify({ type: "auth", token: line.token }));
  ws.send(JSON.stringify({ type: "req", id: 1, op: "settings_get", args: {} }));
  await until(() => msgs.length >= 2 && msgs.some((m) => m.type === "result" && m.id === 1), 5000); // hello/world wait for readiness (≤ 5 s cap)
  assert.equal(msgs[0].type, "hello");
  assert.equal(msgs[1].type, "world");
  assert.ok(msgs.some((m) => m.type === "result" && m.id === 1 && m.ok));
  ws.send(JSON.stringify({ type: "req", id: 2, op: "bogus", args: {} }));
  await until(() => msgs.some((m) => m.id === 2), 5000);
  assert.ok(msgs.some((m) => m.id === 2 && m.ok === false));
  ws.close();
  child.stdin.end();
  assert.equal(await exited, 0);
});

test("main exits and calls stopAll when stdin closes", async () => {
  const { child, first, exited, log } = setup("forward-boot");
  await first;
  await until(() => fs.existsSync(log) && fs.readFileSync(log, "utf8").includes("terminal.list"), 8000);
  await new Promise((r) => setTimeout(r, 800)); // let the snapshot arrive
  const t0 = Date.now();
  child.stdin.end();
  assert.equal(await exited, 0);
  assert.ok(Date.now() - t0 < 2500, "exits within 2 s");
  const calls = fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(calls.some((c) => c.method === "terminal.kill" && c.params.terminal === "t9"), "forward of this boot was killed");
});

// A mod whose process writes its pid to data/pid and keeps a timer. `ignoreTerm`: it ignores SIGTERM and does not load
// the SDK (so nothing watches its stdin): only SIGKILL ends it. Otherwise it loads the SDK, which exits when stdin closes.
function stubbornMod(ignoreTerm) {
  return (dir) => {
    const m = path.join(dir, "cfg", "mods", "stubborn");
    fs.mkdirSync(m, { recursive: true });
    fs.copyFileSync(path.join(here, "fixtures", "mods", "echo", "icon.svg"), path.join(m, "icon.svg"));
    fs.writeFileSync(path.join(m, "mod.json"), JSON.stringify({ id: "stubborn", name: "Stubborn", version: "1", main: "main.mjs", icon: "icon.svg" }));
    fs.writeFileSync(path.join(m, "main.mjs"), [
      'import { writeFileSync } from "node:fs";',
      'import { pathToFileURL } from "node:url";',
      ignoreTerm ? 'process.on("SIGTERM", () => {});' : "await import(pathToFileURL(process.env.SHINAZABU_SDK).href);",
      'writeFileSync(process.env.SHINAZABU_MOD_DATA + "/pid", String(process.pid));',
      "setInterval(() => {}, 1000);",
    ].join("\n"));
  };
}
const MOD_CONFIG = { language: "zh", mods: { enabled: { stubborn: true }, consented: { stubborn: true }, areas: {} } };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function modPid(dir) {
  const f = path.join(dir, "cfg", "mods", "stubborn", "data", "pid");
  await until(() => fs.existsSync(f) && fs.readFileSync(f, "utf8"), 8000);
  return Number(fs.readFileSync(f, "utf8"));
}

test("quitting kills a mod that ignores SIGTERM before the backend's own exit killer fires", async (t) => {
  const { child, first, exited, dir } = setup("basic", {}, MOD_CONFIG, stubbornMod(true));
  t.after(() => { try { child.kill("SIGKILL"); } catch {} });
  await first;
  const pid = await modPid(dir);
  t.after(() => { try { process.kill(pid, "SIGKILL"); } catch {} });
  child.stdin.end();
  assert.equal(await exited, 0);
  await until(() => !alive(pid), 1000).catch(() => {});
  assert.equal(alive(pid), false, "the mod did not outlive the backend");
});

test("a mod using the SDK exits when the backend dies without stopping it (its stdin closes)", async (t) => {
  const { child, first, exited, dir } = setup("basic", {}, MOD_CONFIG, stubbornMod(false));
  t.after(() => { try { child.kill("SIGKILL"); } catch {} });
  await first;
  const pid = await modPid(dir);
  t.after(() => { try { process.kill(pid, "SIGKILL"); } catch {} });
  child.kill("SIGKILL");
  await exited;
  await until(() => !alive(pid), 3000).catch(() => {});
  assert.equal(alive(pid), false, "the orphaned mod exited");
});

test("missed: a failed resubscribe is retried until it works", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "office-resub-"));
  const marker = path.join(dir, "count");
  process.env.SHINAZABU_RETRY_MS = "200";
  const { child, first, exited, log } = setup(`resub-fail:${marker}`);
  delete process.env.SHINAZABU_RETRY_MS;
  const line = JSON.parse(await first);
  const ws = new WebSocket(`ws://127.0.0.1:${line.port}`);
  let state = null;
  const { applyPatch } = await import("../src/ws/diff.js");
  ws.on("message", (d) => { const m = JSON.parse(d.toString()); if (m.type === "world") state = m.state; else if (m.type === "patch" && state) applyPatch(state, m.ops); });
  await new Promise((r) => ws.on("open", r));
  ws.send(JSON.stringify({ type: "auth", token: line.token }));
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(fs.readFileSync(marker, "utf8").length >= 3, true, "resubscribed again after the failure");
  ws.close();
  child.stdin.end();
  assert.equal(await exited, 0);
});

// a client that connects right after (re)start: hello/world wait for machine.list + snapshot + local doc, or the cap
async function firstWorld(line) {
  const ws = new WebSocket(`ws://127.0.0.1:${line.port}`);
  const got = [];
  ws.on("message", (d) => got.push({ at: Date.now(), m: JSON.parse(d.toString()) }));
  await new Promise((r) => ws.on("open", r));
  const t0 = Date.now();
  ws.send(JSON.stringify({ type: "auth", token: line.token }));
  return { ws, got, t0 };
}
const until = async (f, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await new Promise((r) => setTimeout(r, 25)); } return false; };

test("readiness: no world before the events snapshot has landed; then the world carries it", async () => {
  const { child, first, exited } = setup("hold-snapshot", { SHINAZABU_READY_MS: "8000" });
  const t0 = Date.now();
  const line = JSON.parse(await first);
  assert.ok(Date.now() - t0 < 3000, "the first stdout line is not held");
  const { ws, got } = await firstWorld(line);
  await new Promise((r) => setTimeout(r, 600));
  assert.deepEqual(got, [], "nothing while the snapshot is outstanding");
  assert.ok(await until(() => got.some((g) => g.m.type === "world"), 4000), "world after readiness");
  assert.equal(got[0].m.type, "hello");
  ws.close();
  child.stdin.end();
  assert.equal(await exited, 0);
});

test("readiness: capped: a machine.list that never answers delays the world only until the cap", async () => {
  const { child, first, exited } = setup("slow-machines", { SHINAZABU_READY_MS: "1500" });
  const t0 = Date.now();
  const line = JSON.parse(await first);
  const { ws, got } = await firstWorld(line);
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(got.length, 0, "no world before the cap");
  assert.ok(await until(() => got.some((g) => g.m.type === "world"), 4000), "world after the cap");
  const at = got.find((g) => g.m.type === "world").at - t0;
  assert.ok(at >= 1300 && at < 4500, `world at ${at} ms`);
  ws.close();
  child.stdin.end();
  assert.equal(await exited, 0);
});

test("passive: no forward reaping, no stopAll on exit, live ops refused, mark_seen a no-op", async () => {
  const { child, first, exited, log } = setup("forward-boot", { SHINAZABU_PASSIVE: "1", SHINAZABU_BOOT: "otherBoot" });
  const line = JSON.parse(await first);
  const ws = new WebSocket(`ws://127.0.0.1:${line.port}`);
  const msgs = [];
  ws.on("message", (d) => msgs.push(JSON.parse(d.toString())));
  await new Promise((r) => ws.on("open", r));
  ws.send(JSON.stringify({ type: "auth", token: line.token }));
  await until(() => msgs.some((m) => m.type === "world"), 4000);
  ws.send(JSON.stringify({ type: "req", id: 1, op: "send", args: { address: "t1", text: "hi" } }));
  ws.send(JSON.stringify({ type: "req", id: 2, op: "mark_seen", args: { address: "t1" } }));
  ws.send(JSON.stringify({ type: "req", id: 3, op: "settings_get", args: {} }));
  ws.send(JSON.stringify({ type: "req", id: 4, op: "forward_stop", args: { address: "t9" } }));
  await until(() => msgs.filter((m) => m.type === "result").length >= 4, 2000);
  const res = (id) => msgs.find((m) => m.type === "result" && m.id === id);
  assert.equal(res(1).ok, false); assert.match(res(1).error, /只读/);
  assert.equal(res(2).ok, true);
  assert.equal(res(3).ok, true);
  assert.equal(res(4).ok, false);
  await new Promise((r) => setTimeout(r, 5600)); // one forwards tick (5 s): t9 is another boot's forward
  ws.close();
  child.stdin.end();
  assert.equal(await exited, 0);
  const calls = fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const bad = calls.filter((c) => ["terminal.kill", "terminal.rm", "terminal.send", "terminal.label"].includes(c.method));
  assert.deepEqual(bad, [], "passive never kills, removes or sends");
});

test("non-passive: another boot's forward is reaped on the first forwards tick (control for the passive test)", async () => {
  const { child, first, exited, log } = setup("forward-boot", { SHINAZABU_BOOT: "otherBoot" });
  await first;
  await new Promise((r) => setTimeout(r, 5600));
  child.stdin.end();
  assert.equal(await exited, 0);
  const calls = fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(calls.some((c) => c.method === "terminal.kill" && c.params.terminal === "t9"));
});

test("messages follow config.language: English when it is absent, Chinese with \"zh\"", async () => {
  const ask = async (config) => {
    const { child, first, exited } = setup("basic", { SHINAZABU_PASSIVE: "1" }, config);
    const line = JSON.parse(await first);
    const ws = new WebSocket(`ws://127.0.0.1:${line.port}`);
    const msgs = [];
    ws.on("message", (d) => msgs.push(JSON.parse(d.toString())));
    await new Promise((r) => ws.on("open", r));
    ws.send(JSON.stringify({ type: "auth", token: line.token }));
    ws.send(JSON.stringify({ type: "req", id: 1, op: "send", args: { address: "t1", text: "hi" } }));
    await until(() => msgs.some((m) => m.type === "result" && m.id === 1), 8000);
    const err = msgs.find((m) => m.type === "result" && m.id === 1).error;
    ws.close(); child.stdin.end(); await exited;
    return err;
  };
  assert.match(await ask({}), /Read-only mode/);
  assert.match(await ask({ language: "zh" }), /只读模式/);
});

test("mods: world lists the mods folder; mod ops are wired; passive refuses them", async (t) => {
  const addMod = (dir) => {
    const modDir = path.join(dir, "cfg", "mods", "hello");
    fs.mkdirSync(modDir, { recursive: true });
    fs.writeFileSync(path.join(modDir, "icon.svg"), "<svg/>");
    fs.writeFileSync(path.join(modDir, "mod.json"), JSON.stringify({ id: "hello", name: "Hello", version: "1.0.0", icon: "icon.svg" }));
  };
  const run = async (extraEnv) => {
    const { child, first, exited } = setup("basic", extraEnv, { language: "en" }, addMod);
    t.after(() => { try { child.kill("SIGKILL"); } catch {} });
    const line = JSON.parse(await first);
    const ws = new WebSocket(`ws://127.0.0.1:${line.port}`);
    t.after(() => ws.close());
    const msgs = [];
    let state = null;
    const { applyPatch } = await import("../src/ws/diff.js");
    ws.on("message", (d) => { const m = JSON.parse(d.toString()); msgs.push(m); if (m.type === "world") state = m.state; else if (m.type === "patch" && state) applyPatch(state, m.ops); });
    await new Promise((r) => ws.on("open", r));
    ws.send(JSON.stringify({ type: "auth", token: line.token }));
    assert.ok(await until(() => state, 8000), "world arrives");
    let id = 0;
    const req = async (op, args) => {
      const n = ++id;
      ws.send(JSON.stringify({ type: "req", id: n, op, args }));
      await until(() => msgs.some((m) => m.type === "result" && m.id === n), 4000);
      return msgs.find((m) => m.type === "result" && m.id === n);
    };
    const out = { state: () => state, req, close: async () => { ws.close(); child.stdin.end(); return exited; } };
    return out;
  };

  const live = await run({});
  assert.ok(await until(() => live.state()?.mods?.some((m) => m.id === "hello"), 3000), "world.mods lists the mod");
  assert.equal((await live.req("mod_rescan", {})).ok, true);
  const r1 = await live.req("mod_set", { id: "hello", enabled: true });
  assert.equal(r1.ok, false); assert.match(r1.error, /consent/);
  assert.equal((await live.req("mod_set", { id: "hello", consent: true, enabled: true })).ok, true);
  assert.ok(await until(() => live.state().mods.find((m) => m.id === "hello")?.enabled === true, 3000));
  assert.equal((await live.req("mod_panel_send", { id: "hello", msg: { a: 1 } })).ok, true, "no process: the send is dropped, the op resolves");
  for (const op of ["mod_panel_open", "mod_panel_close", "mod_panel_face", "mod_panel_visible", "mod_inbox_pick"]) {
    const r = await live.req(op, { id: "nope", entryId: "e", face: "a", index: 0 });
    assert.equal(r.ok, false); assert.match(r.error, /unknown mod/, op);
  }
  assert.equal(await live.close(), 0);

  const passive = await run({ SHINAZABU_PASSIVE: "1" });
  assert.ok(await until(() => passive.state()?.mods?.some((m) => m.id === "hello"), 3000), "passive: scan still fills the world");
  for (const op of ["mod_set", "mod_rescan", "mod_open_folder", "mod_panel_open", "mod_panel_close", "mod_panel_face", "mod_panel_visible", "mod_panel_send", "mod_inbox_pick"]) {
    const r = await passive.req(op, { id: "hello" });
    assert.equal(r.ok, false, op); assert.match(r.error, /Read-only/, op);
  }
  assert.equal(await passive.close(), 0);
});

// ---- the secretary ----

// the backend over a core whose terminals and document are in a file (fake-hc.js, "office:"); terminals: a list, or a
// function of the secretary's home/ (its label is made from that)
async function office(t, { config = { language: "en" }, terminals = [], env = {} } = {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "office-core-")), "core.json");
  const core = () => JSON.parse(fs.readFileSync(file, "utf8"));
  const edit = (fn) => { const s = core(); fn(s); fs.writeFileSync(`${file}.t`, JSON.stringify(s)); fs.renameSync(`${file}.t`, file); };
  const doc = { spaces: [{ id: "sp1", name: "azabu", folder: "/w/azabu", tabs: [] }] };
  const prep = (dir) => fs.writeFileSync(file, JSON.stringify({ terminals: typeof terminals === "function" ? terminals(path.join(dir, "cfg", "secretary", "home")) : terminals, doc }));
  const run = setup(`office:${file}`, { SHINAZABU_RECONCILE_MS: "100", SHINAZABU_READY_MS: "1000", SHINAZABU_HOST: "electron", ...env }, config, prep);
  t.after(() => { try { run.child.kill("SIGKILL"); } catch {} });
  let stdout = ""; run.child.stdout.on("data", (d) => { stdout += d; });
  const line = JSON.parse(await run.first), msgs = [];
  const ws = new WebSocket(`ws://127.0.0.1:${line.port}`);
  t.after(() => ws.close());
  const { applyPatch } = await import("../src/ws/diff.js");
  let state = null, id = 0;
  ws.on("message", (d) => { const m = JSON.parse(d.toString()); msgs.push(m); if (m.type === "world") state = m.state; else if (m.type === "patch" && state) applyPatch(state, m.ops); });
  await new Promise((r) => ws.on("open", r));
  ws.send(JSON.stringify({ type: "auth", token: line.token }));
  assert.ok(await until(() => state?.rooms?.length, 8000), "world arrives");
  const o = {
    edit, core, msgs, kill: (s) => run.child.kill(s), cfg: path.join(run.dir, "cfg"), state: () => state, sec: () => state.secretary, stdout: () => stdout,
    config: () => JSON.parse(fs.readFileSync(path.join(run.dir, "cfg", "config.json"), "utf8")),
    calls: (m) => fs.readFileSync(run.log, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((c) => c.method === m).map((c) => c.params),
    req: async (op, args) => {
      const n = ++id;
      ws.send(JSON.stringify({ type: "req", id: n, op, args }));
      assert.ok(await until(() => msgs.some((m) => m.type === "result" && m.id === n), 8000), op);
      return msgs.find((m) => m.type === "result" && m.id === n);
    },
    ok: async (op, args) => { const r = await o.req(op, args); assert.equal(r.ok, true, `${op}: ${r.error}`); return r; },
    wait: async (f, what) => assert.ok(await until(f, 8000), what),
    agent: (st, turn = 0) => edit((s) => { Object.assign(s.terminals.find((x) => x.labels["shinazabu.secretary"] && x.state === "live"), { status: { app: "claude-code", state: st }, status_ms: Date.now(), turn }); }),
    // another window's connection
    second: async () => {
      const w = new WebSocket(`ws://127.0.0.1:${line.port}`), got = []; let n = 0;
      t.after(() => w.close());
      w.on("message", (d) => got.push(JSON.parse(d.toString())));
      await new Promise((r) => w.on("open", r));
      w.send(JSON.stringify({ type: "auth", token: line.token }));
      return { ws: w, ok: async (op, args) => { const id = ++n; w.send(JSON.stringify({ type: "req", id, op, args })); assert.ok(await until(() => got.some((m) => m.type === "result" && m.id === id && m.ok), 8000), op); } };
    },
    close: async () => { ws.close(); run.child.stdin.end(); return run.exited; },
  };
  return o;
}
const ada = (st, turn) => ({ address: "t1", state: "live", labels: { "herdr.space": "sp1", "herdr.display": "Ada" }, status: { app: "kiro-cli", state: st }, status_ms: Date.now(), turn, parent: null, foreground: { pid: 9 }, created_ms: 1 });

test("secretary: a whole standup, from the switch to the report, through the real backend", async (t) => {
  const o = await office(t, { terminals: [ada("idle", 1)], config: { language: "en", sound: true } });
  assert.equal((await o.req("secretary_set", { enabled: true })).ok, false);
  await o.ok("secretary_set", { enabled: true, app: "claude" });
  await o.ok("secretary_space", { roomId: "sp1", allowed: true });
  // neither op touches the other's settings, also when the form sends back an old copy
  await o.ok("settings_set", { settings: { sound: false, secretary: { enabled: false } } });
  assert.deepEqual([o.config().sound, o.config().secretary.enabled, Object.keys(o.config().secretary.spaces)], [false, true, ["sp1"]]);
  await o.ok("secretary_set", { app: "claude" });
  assert.equal(o.config().sound, false);
  assert.deepEqual(fs.readdirSync(o.cfg).filter((f) => f.includes("tmp")), []);
  o.agent("idle");
  await o.wait(() => o.sec().person && o.sec().status === "ready", "the secretary is there");
  assert.deepEqual(o.state().people.map((p) => p.address), ["t1"]);
  // an agent finishes
  o.edit((s) => { s.screen = "All tests pass"; s.terminals[0] = ada("working", 1); });
  await o.wait(() => o.state().people[0].state === "working", "working");
  o.edit((s) => { s.terminals[0] = ada("done", 2); });
  const records = path.join(o.cfg, "secretary", "records");
  const read = () => fs.readdirSync(records).flatMap((f) => fs.readFileSync(path.join(records, f), "utf8").trim().split("\n").map((l) => JSON.parse(l)));
  await o.wait(() => fs.existsSync(records) && fs.readdirSync(records).length, "recorded");
  const [r] = read();
  assert.deepEqual([r.kind, r.room, r.name], ["done", "sp1", "Ada"]);
  await o.ok("secretary_standup", { do: "prepare" });
  await o.wait(() => o.sec().standup.phase === "listing" && o.calls("terminal.send").length === 1, "asked for the list");
  const folder = path.join(o.cfg, "secretary", "home", "standup", o.sec().standup.id);
  fs.writeFileSync(path.join(folder, "items.json"), JSON.stringify({ items: [{ id: "i1", status: "done", room: "sp1", title: "Tests", refs: [r.id] }] }));
  o.agent("done", 1);
  await o.wait(() => o.sec().standup.phase === "picking", "the list");
  await o.ok("secretary_standup", { do: "report", ids: ["i1"] });
  await o.wait(() => o.calls("terminal.send").length === 2, "asked for the report");
  fs.writeFileSync(path.join(folder, "report.md"), "# Standup");
  o.agent("done", 2);
  await o.wait(() => o.sec().standup.phase === "ready" && o.sec().standup.report === "# Standup", "the report");
  const notes = o.stdout().split("\n").filter((l) => l.includes('"notify"')).map((l) => JSON.parse(l).notify.title);
  assert.deepEqual(notes.filter((x) => /Standup|Report|Secretary/.test(x)), ["Standup list ready", "Report ready"]);
  // quitting leaves the agent running
  assert.equal(await o.close(), 0);
  assert.deepEqual(o.calls("terminal.kill"), []);
});

test("secretary: the office's handlers find it by its address", async (t) => {
  const o = await office(t);
  await o.ok("secretary_set", { enabled: true, app: "claude" });
  o.agent("idle", 3);
  await o.wait(() => o.sec().person, "the secretary is there");
  const { address } = o.sec().person;
  await o.ok("send", { address, text: "hello" });
  assert.deepEqual(o.calls("terminal.send").at(-1), { terminal: address, text: "hello" });
  assert.ok((await o.ok("posts", { address })).value?.some((p) => p.kind === "prompt" && p.text === "hello"));
  await o.ok("interrupt", { address });
  assert.deepEqual(o.calls("terminal.interrupt"), [{ terminal: address }]);
  await o.ok("mark_seen", { address });
  assert.deepEqual(o.calls("terminal.label"), [{ terminal: address, labels: { "herdr.seen": "3" } }]);
  const { session } = (await o.ok("term_attach", { address, cols: 80, rows: 24 })).value;
  await o.wait(() => o.msgs.some((m) => m.type === "term" && m.session === session), "the terminal's screen");
  await o.ok("term_detach", { session });
  // an ask
  o.edit((s) => { s.screen = "Do you want to run ls?\n❯ 1. Yes\n  2. No\n"; });
  o.agent("blocked", 3);
  const ask = () => o.state().inbox.find((e) => e.address === address && e.readable);
  await o.wait(ask, "in the inbox");
  const r = await o.ok("approve", { address, want: "yes", askId: ask().askId });
  assert.equal(r.value.ok, true);
  assert.deepEqual(o.calls("terminal.keys"), [{ terminal: address, keys: ["1"] }]);
  // a relative path is its folder's: it is found there (and refused, as it would run)
  const home = path.join(o.cfg, "secretary", "home");
  fs.writeFileSync(path.join(home, "x.sh"), "");
  assert.match((await o.req("open_path", { address, path: "x.sh" })).error, /home\/x\.sh/);
  assert.match((await o.req("open_path", { address, path: "none.md" })).error, /Not found: .*home\/none\.md/);
  assert.equal(await o.close(), 0);
});

const leftBehind = (home) => ({ address: "a1", state: "live", labels: { "shinazabu.secretary": secretaryKey(home) }, status: { app: "claude-code", state: "idle" }, turn: 0, foreground: { pid: 3 } });

test("secretary, passive: every op is refused, no folder is made, no call is for it; the world shows it", async (t) => {
  const config = { language: "en", secretary: { enabled: true, app: "claude", enabledAt: 1, spaces: { sp1: { allowedAt: 5 } } } };
  const o = await office(t, { config, env: { SHINAZABU_PASSIVE: "1" }, terminals: (home) => [ada("idle", 1), leftBehind(home)] });
  await o.wait(() => o.sec().person?.address === "a1", "the person");
  assert.deepEqual([o.sec().enabled, o.sec().app, o.sec().spaces], [true, "claude", { sp1: 5 }]);
  for (const op of ["set", "space", "clear", "open", "standup"]) assert.match((await o.req(`secretary_${op}`, { enabled: false })).error, /Read-only/, op);
  assert.equal(await o.close(), 0);
  assert.equal(fs.existsSync(path.join(o.cfg, "secretary")), false);
  for (const m of ["terminal.run", "terminal.kill", "terminal.rm", "terminal.send"]) assert.deepEqual(o.calls(m), [], m);
  assert.ok(o.calls("terminal.list").every((p) => !p.all));
});

test("secretary: turned off, a terminal left behind is nobody and is ended; no folder is made", async (t) => {
  const config = { language: "en", secretary: { enabled: false, app: "claude", enabledAt: 1, spaces: {} } };
  const o = await office(t, { config, terminals: (home) => [ada("idle", 1), leftBehind(home)] });
  await o.wait(() => !o.core().terminals.some((x) => x.address === "a1"), "ended");
  const seen = o.msgs.filter((m) => m.type === "world").flatMap((m) => m.state.people.map((p) => p.address));
  assert.deepEqual([seen.includes("a1"), o.state().people.map((p) => p.address), o.sec().enabled], [false, ["t1"], false]);
  assert.equal(await o.close(), 0);
  assert.equal(fs.existsSync(path.join(o.cfg, "secretary")), false);
});

test("secretary: a watched Standup view gets no notification; one whose connection closed does not count", async (t) => {
  const o = await office(t, { terminals: [ada("idle", 1)], config: { language: "en", sound: false } });
  await o.ok("secretary_set", { enabled: true, app: "claude" });
  await o.ok("secretary_space", { roomId: "sp1", allowed: true });
  o.agent("idle"); await o.wait(() => o.sec().person && o.sec().status === "ready", "there");
  o.edit((s) => { s.screen = "Done it"; s.terminals[0] = ada("working", 1); });
  await o.wait(() => o.state().people[0].state === "working", "working");
  o.edit((s) => { s.terminals[0] = ada("done", 2); });
  const records = path.join(o.cfg, "secretary", "records");
  await o.wait(() => fs.existsSync(records) && fs.readdirSync(records).length, "recorded");
  const [r] = fs.readdirSync(records).flatMap((f) => fs.readFileSync(path.join(records, f), "utf8").trim().split("\n").map((l) => JSON.parse(l)));
  const notes = () => o.stdout().split("\n").filter((l) => l.includes('"notify"')).map((l) => JSON.parse(l).notify.title).filter((x) => /Standup|Report/.test(x));
  let sends = 0;
  const list = async (turn) => {
    await o.ok("secretary_standup", { do: "prepare" });
    sends++; await o.wait(() => o.sec().standup.phase === "listing" && o.calls("terminal.send").length === sends, "asked");
    fs.writeFileSync(path.join(o.cfg, "secretary", "home", "standup", o.sec().standup.id, "items.json"), JSON.stringify({ items: [{ id: "i1", status: "done", room: "sp1", title: "T", refs: [r.id] }] }));
    o.agent("done", turn); await o.wait(() => o.sec().standup.phase === "picking", "the list");
  };
  const other = await o.second();
  await other.ok("secretary_watch", { on: true });
  await list(1);
  await new Promise((r) => setTimeout(r, 100)); assert.deepEqual(notes(), []);
  other.ws.close(); await new Promise((r) => other.ws.on("close", r));
  await list(2);
  await o.wait(() => notes().length === 1, "told"); assert.deepEqual(notes(), ["Standup list ready"]);
});

test("the subscriptions' usage is asked once the core answers, on this machine, and reaches the world; passive asks nothing", async (t) => {
  const answer = JSON.stringify({ type: "control_response", response: { subtype: "success", response: { rate_limits: { five_hour: { utilization: 28 } } } } });
  const run = async (extraEnv) => {
    const o = setup("basic", {}, null), file = path.join(o.dir, "core.json"); o.child.kill(); await o.exited;
    fs.writeFileSync(file, JSON.stringify({ terminals: [], doc: null, exec: answer }));
    const { child, first, log } = setup(`office:${file}`, extraEnv, { language: "en", realWeather: false });
    t.after(() => { try { child.kill("SIGKILL"); } catch {} });
    const line = JSON.parse(await first), ws = new WebSocket(`ws://127.0.0.1:${line.port}`); t.after(() => ws.close());
    const { applyPatch } = await import("../src/ws/diff.js"); let state = null, start = null;
    ws.on("message", (d) => { const m = JSON.parse(d.toString()); if (m.type === "world") { state = m.state; start ??= structuredClone(state.usage); } else if (m.type === "patch" && state) applyPatch(state, m.ops); });
    await new Promise((r) => ws.on("open", r)); ws.send(JSON.stringify({ type: "auth", token: line.token }));
    assert.ok(await until(() => state, 8000));
    const came = await until(() => state.usage.length, 8000);
    const asked = fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((c) => c.method === "machine.exec" && c.params.argv[3] === "shinazabu-usage").map((c) => [c.params.argv[4], c.params.on ?? null]);
    return { start, came: !!came, usage: state.usage, asked };
  };
  // SHINAZABU_NO_NET is what keeps the other tests from asking; realWeather: false keeps this one off the network
  const [live, passive] = await Promise.all([run({ SHINAZABU_NO_NET: "" }), run({ SHINAZABU_NO_NET: "", SHINAZABU_PASSIVE: "1" })]);
  assert.deepEqual([live.start, live.came, live.usage[0]?.code, live.usage[0]?.windows], [[], true, "CLDE", [{ span: "5H", left: 72, resetsAt: null, timeLeft: null }]]);
  assert.deepEqual(live.asked[0], ["claude", null]);
  assert.deepEqual([passive.start, passive.came, passive.asked], [[], false, []]);
});

// ---- the hub: the real script, the real hub and this backend; only the core is a stand-in ----
test("an approval goes from Claude's hook to the window and back; a backend that ends lets it go", async (t) => {
  const { spawn } = await import("node:child_process"), { fileURLToPath } = await import("node:url");
  const HUB = fileURLToPath(new URL("../../hub/", import.meta.url));
  const home = fs.mkdtempSync(path.join(process.platform === "darwin" ? "/tmp" : os.tmpdir(), "ho-")), dir = path.join(home, "hub"), settings = path.join(home, ".claude/settings.json");
  fs.mkdirSync(path.dirname(settings)); fs.writeFileSync(settings, '{\n  "model": "opus"\n}\n');
  t.after(async () => { try { fs.renameSync(dir, `${dir}-gone`); } catch {} await new Promise((r) => setTimeout(r, 300)); fs.rmSync(home, { recursive: true, force: true }); });
  const claude = { address: "c1", state: "live", turn: 1, status: { app: "claude-code", state: "working" }, status_ms: 1, foreground: { pid: process.pid, name: "claude", cwd: "/w/azabu" }, cwd: "/w/azabu", labels: {} };
  const o = await office(t, { terminals: [claude], env: { AGENT_REMOTE_DIR: dir, HOME: home, CLAUDE_CONFIG_DIR: "" } });
  assert.deepEqual([(await o.ok("hub_status")).value.hook, (await o.ok("hub_status")).value.hub], ["off", "off"]);
  assert.equal((await o.ok("hub_hook", { on: true })).value.hook, "on");
  await o.wait(() => o.req("hub_status").then((r) => r.value.hub === "up"), "the hub is up");
  const command = JSON.parse(fs.readFileSync(settings, "utf8")).hooks.PermissionRequest[0].hooks[0].command;
  const ask = (text) => {   // as Claude runs it: this process is "Claude"
    const c = spawn("/bin/sh", ["-c", command], { env: { PATH: process.env.PATH, HOME: home, AGENT_REMOTE_DIR: dir, HC_TERMINAL_ID: "c1" }, stdio: ["pipe", "pipe", "ignore"] });
    let out = ""; c.stdout.on("data", (d) => { out += d; });
    c.stdin.end(JSON.stringify({ hook_event_name: "PermissionRequest", session_id: "s", cwd: "/w", tool_name: "Bash", tool_input: { command: text, description: "why" } }));
    return new Promise((r) => c.on("close", () => r(out)));
  };
  const first = ask("npm test");
  await o.wait(() => o.state().inbox[0]?.ask, "the ask");
  const e = o.state().inbox[0];
  assert.deepEqual([e.address, e.ask.runs[0].text, e.ask.says, o.state().people.find((p) => p.address === "c1").state], ["c1", "npm test", "why", "blocked"]);
  await o.ok("ask_shown", { ids: [e.askId] });
  assert.deepEqual((await o.ok("ask_answer", { address: "c1", id: e.askId, answer: { choice: "allow" } })).value, { ok: true });
  assert.equal(JSON.parse(await first).hookSpecificOutput.decision.behavior, "allow");
  const second = ask("npm run x");
  await o.wait(() => o.state().inbox[0]?.ask?.runs[0].text === "npm run x", "the second");
  await o.ok("ask_shown", { ids: [o.state().inbox[0].askId] });
  await o.ok("hub_hook", { on: false });
  assert.equal(fs.readFileSync(settings, "utf8"), '{\n  "model": "opus"\n}\n');
  const t0 = Date.now(); o.kill("SIGKILL");
  assert.equal(await second, ""); assert.ok(Date.now() - t0 < 2000);
});
