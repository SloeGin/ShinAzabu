// Which source the office runs on: a setting; changing it ends the backend with a code the app starts again at once.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { RESTART, sourceId } from "../src/sources/index.js";

const here = path.dirname(fileURLToPath(import.meta.url)), main = path.join(here, "..", "src", "main.js");
async function office(t, config, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "office-source-")), hc = path.join(dir, "hc"), log = path.join(dir, "calls.log"), cfg = path.join(dir, "cfg", "config.json");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(hc, `#!/bin/sh\nexec node ${JSON.stringify(path.join(here, "fake-hc.js"))} basic\n`, { mode: 0o755 });
  fs.mkdirSync(path.dirname(cfg)); fs.writeFileSync(cfg, JSON.stringify(config));
  const child = spawn(process.execPath, [main], { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, SHINAZABU_HC: hc, FAKE_HC_LOG: log, SHINAZABU_ORCA: path.join(dir, "no-orca"), SHINAZABU_CONFIG_DIR: path.join(dir, "cfg"), SHINAZABU_NO_NET: "1", SHINAZABU_READY_MS: "300", HOME: dir, SHINAZABU_SOURCE: "", ...env } });
  t.after(() => { try { child.kill("SIGKILL"); } catch { /* gone */ } });
  const exited = new Promise((r) => child.on("exit", r));
  const { port, token } = JSON.parse(await new Promise((r) => { let b = ""; child.stdout.on("data", (d) => { b += d; if (b.includes("\n")) r(b.split("\n")[0]); }); }));
  const ws = new WebSocket(`ws://127.0.0.1:${port}`), waiting = new Map(); let id = 0, state;
  const world = new Promise((r) => ws.on("message", (d) => { const m = JSON.parse(d.toString()); if (m.type === "world") { state = m.state; r(m.state); } else if (m.type === "result") waiting.get(m.id)?.(m); }));
  await new Promise((r) => ws.on("open", r));
  ws.send(JSON.stringify({ type: "auth", token }));
  t.after(() => ws.close());
  return { exited, world, ask: (op, args = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ type: "req", id, op, args })); }), saved: () => JSON.parse(fs.readFileSync(cfg, "utf8")), herdrAsked: () => fs.existsSync(log), end: () => child.stdin.end() };
}

test("herdr unless Orca is chosen; the environment wins", () => {
  assert.equal(sourceId({}, {}), "herdr");
  assert.equal(sourceId({}, { source: "orca" }), "orca");
  assert.equal(sourceId({}, { source: "something" }), "herdr");
  assert.equal(sourceId({ SHINAZABU_SOURCE: "herdr" }, { source: "orca" }), "herdr");
  assert.equal(sourceId({ SHINAZABU_SOURCE: "orca" }, {}), "orca");
});

test("choosing Orca is saved, answered, and ends the backend with the restart code; an unknown source changes nothing", async (t) => {
  const o = await office(t, { language: "zh", chatHistory: 7 });
  assert.equal((await o.world).source.id, "herdr");
  assert.equal((await o.ask("source_set", { id: "tmux" })).ok, false);
  assert.equal(o.saved().source, undefined);
  await o.ask("settings_set", { settings: { source: "orca", sounds: false } });
  assert.equal(o.saved().source, undefined, "a settings form cannot change the source");
  const r = await o.ask("source_set", { id: "orca" });
  assert.deepEqual([r.ok, r.value], [true, { restart: true }]);
  assert.deepEqual([o.saved().source, o.saved().chatHistory], ["orca", 7]);
  assert.equal(await o.exited, RESTART);
});

test("choosing the source it has does nothing", async (t) => {
  const o = await office(t, { language: "zh" });
  assert.deepEqual((await o.ask("source_set", { id: "herdr" })).value, { restart: false });
  assert.equal((await o.ask("settings_get")).ok, true);
});

test("with Orca herdr is never asked, what Orca cannot do is refused as such, and the secretary is off", async (t) => {
  const o = await office(t, { language: "zh", source: "orca", secretary: { enabled: true, app: "claude" } });
  const w = await o.world;
  assert.equal(w.source.id, "orca"); assert.equal(w.source.can.hire, false);
  assert.deepEqual([w.secretary.enabled, w.secretary.person], [false, null]);
  for (const op of ["hire", "term_attach", "forward_start", "secretary_set", "interrupt"]) assert.match((await o.ask(op, {})).error, /这个数据源不支持此操作/, op);
  assert.match((await o.ask("bogus")).error, /unknown op/);
  assert.equal(o.saved().secretary.enabled, true, "the secretary's settings are kept");
  o.end(); assert.equal(await o.exited, 0);
  assert.equal(o.herdrAsked(), false);
});

test("the environment's choice cannot be changed in Settings", async (t) => {
  const o = await office(t, { language: "zh" }, { SHINAZABU_SOURCE: "orca" });
  assert.equal((await o.world).source.fixed, true);
  assert.match((await o.ask("source_set", { id: "herdr" })).error, /SHINAZABU_SOURCE/);
});
