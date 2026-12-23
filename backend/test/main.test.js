import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

const here = path.dirname(fileURLToPath(import.meta.url));
const main = path.join(here, "..", "src", "main.js");

function setup(scenario, extraEnv = {}, config = { language: "zh" }, prep = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "office-main-"));
  prep?.(dir);
  const hc = path.join(dir, "hc");
  fs.writeFileSync(hc, `#!/bin/sh\nexec node ${JSON.stringify(path.join(here, "fake-hc.js"))} ${JSON.stringify(scenario)}\n`, { mode: 0o755 });
  const log = path.join(dir, "calls.log");
  if (config) { fs.mkdirSync(path.join(dir, "cfg"), { recursive: true }); fs.writeFileSync(path.join(dir, "cfg", "config.json"), JSON.stringify(config)); }
  const env = { ...process.env, SHINAZABU_HC: hc, FAKE_HC_LOG: log, FAKE_BOOT: "bootX", SHINAZABU_BOOT: "bootX", SHINAZABU_CONFIG_DIR: path.join(dir, "cfg"), SHINAZABU_NO_NET: "1", ...extraEnv };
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
