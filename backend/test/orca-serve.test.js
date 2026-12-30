// Orca without a window: started by the person's button only, ended with the office, and never one that somebody else started.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { makeOrca } from "./fake-orca.js";
import { orcaSource } from "../src/sources/orca/source.js";
import { Serve, startedAt } from "../src/sources/orca/serve.js";

const until = async (f, what, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end;) { const x = await f(); if (x) return x; await new Promise((r) => setTimeout(r, 20)); } assert.fail(`never: ${what}`); };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const serves = (orca) => orca.calls().filter((c) => c[0] === "serve");
function setup(t, state, more = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orca-serve-")), orca = makeOrca(dir, { bots: [], chats: {}, agents: [], projects: [], ...state }), file = path.join(dir, "orca-serve.json"), said = [];
  const env = { ...process.env, SHINAZABU_ORCA: orca.bin };
  const serve = (over = {}) => new Serve({ file, env, up: async () => JSON.parse(fs.readFileSync(orca.file, "utf8")).running === true, log: (...a) => said.push(a.join(" ")), waitMs: 5000, killMs: 400, pollMs: 20, ...over });
  t.after(async () => { const pid = orca.servePid(); if (pid && alive(pid)) process.kill(pid, "SIGKILL"); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  return { dir, orca, file, env, said, serve };
}

test("it is started once, listens on this computer only, and is ended by stop()", async (t) => {
  const o = setup(t, { running: false, serve: { after: 100 } }), s = o.serve();
  assert.equal(s.mine, false);
  const [a, b] = await Promise.all([s.start(o.orca.bin), s.start(o.orca.bin)]);
  assert.deepEqual([a, b], [{ ok: true }, { ok: true }]); assert.equal(s.mine, true);
  assert.deepEqual(serves(o.orca), [["serve", "--bind", "127.0.0.1", "--no-pairing"]]);
  const pid = o.orca.servePid(); assert.ok(alive(pid)); assert.equal(fs.statSync(o.file).mode & 0o777, 0o600);
  await s.stop();
  assert.equal(alive(pid), false); assert.equal(s.mine, false); assert.equal(fs.existsSync(o.file), false);
});

test("one that already runs is used as it is: nothing is started and nothing is ended", async (t) => {
  const o = setup(t, { running: true }), s = o.serve();
  assert.deepEqual(await s.start(o.orca.bin), { ok: true }); await s.stop();
  assert.deepEqual(serves(o.orca), []); assert.equal(s.mine, false);
});

test("it is not known whether Orca runs: nothing is started", async (t) => {
  const o = setup(t, { running: false }), s = o.serve({ up: async () => { throw new Error("timeout"); } });
  assert.equal((await s.start(o.orca.bin)).ok, false); assert.deepEqual(serves(o.orca), []);
});

test("no answer in time: its last line is told and it is ended", async (t) => {
  const o = setup(t, { running: false, serve: {} }), s = o.serve({ waitMs: 3000 });
  const r = await s.start(o.orca.bin);
  assert.equal(r.ok, false); assert.match(r.error, /Orca is getting ready/);
  assert.equal(alive(o.orca.servePid()), false); assert.equal(s.mine, false); assert.equal(fs.existsSync(o.file), false);
});

test("it ends by itself: its last line is told at once, and it can be tried again", async (t) => {
  const o = setup(t, { running: false, serve: { dies: "another Orca \u001b[31mserves\u001b[0m this profile" } }), s = o.serve({ waitMs: 60000 });
  const r = await s.start(o.orca.bin);
  assert.equal(r.ok, false); assert.match(r.error, /another Orca serves this profile/); assert.equal(s.mine, false);
  o.orca.edit((x) => { x.serve = { after: 50 }; });
  assert.deepEqual(await s.start(o.orca.bin), { ok: true }); await s.stop();
  assert.ok(o.said.every((l) => !l.includes("profile")), "its words are not in the log");
});

test("one that does not listen is killed after a while", async (t) => {
  const o = setup(t, { running: false, serve: { after: 50, stubborn: true } }), s = o.serve();
  await s.start(o.orca.bin); const pid = o.orca.servePid(), t0 = Date.now();
  await s.stop();
  assert.ok(Date.now() - t0 >= 380); await until(() => !alive(pid), "killed");
});

test("stop() while it is still starting ends it too", async (t) => {
  const o = setup(t, { running: false, serve: {} }), s = o.serve({ waitMs: 60000 }), p = s.start(o.orca.bin);
  const pid = await until(() => o.orca.servePid(), "started"); await s.stop();
  assert.equal((await p).ok, false); assert.equal(alive(pid), false);
});

test("a backend that died leaves its Orca behind: the next one ends it, and only that very process", async (t) => {
  const o = setup(t, {}), child = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { detached: true, stdio: "ignore" }); t.after(() => { try { child.kill("SIGKILL"); } catch {} });
  const pid = child.pid, started = await until(() => startedAt(pid), "its start"), gone = 2 ** 22 + 12345;
  const left = (x) => fs.writeFileSync(o.file, typeof x === "string" ? x : JSON.stringify(x));
  left({ pid, started: "Mon Jan  1 00:00:00 2001", by: gone }); await o.serve().sweep(); assert.ok(alive(pid), "another process has the number now");
  assert.equal(fs.existsSync(o.file), false);
  left({ pid, started, by: process.ppid }); await o.serve().sweep(); assert.ok(alive(pid), "another office still has it"); assert.ok(fs.existsSync(o.file));
  for (const bad of ["{", "null", { pid: 1, started: "x", by: gone }, { pid: -1, started, by: gone }, { pid: "7", started, by: gone }]) { left(bad); await o.serve().sweep(); }
  assert.ok(alive(pid));
  left({ pid, started, by: gone }); await o.serve().sweep();
  await until(() => !alive(pid), "ended"); assert.equal(fs.existsSync(o.file), false);
});

test("the office: only the op starts it; people come; leaving the source ends it", async (t) => {
  const bot = { id: "a", name: "A", agent: "claude", paused: false, specialty: null, chats: { count: 1, home: true } };
  const o = setup(t, { running: false, serve: { after: 300 }, bots: [bot], chats: { a: [{ id: "ha", title: "Home", lastActivityAt: 1, lastAsked: null, lastSaid: null, home: true, closed: false }] } });
  const source = orcaSource({ env: o.env, config: {}, configDir: o.dir, passive: false, log() {}, pace: { agents: 40, lists: 40, inner: 80, find: 40, inbox: 1000 } }); t.after(() => source.stop());
  source.start(); await source.ready; await until(() => o.orca.calls().length > 4, "asked again");
  assert.deepEqual(serves(o.orca), []); assert.equal(source.passiveOps.includes("orca_start"), false);
  const p = source.ops.orca_start({}); await until(() => source.board.get().source.status?.state === "starting", "starting");
  assert.deepEqual(await p, { ok: true });
  await until(() => source.board.get().people.length === 1 && !source.board.get().source.status, "the bot");
  const pid = o.orca.servePid(); await source.stop(); assert.equal(alive(pid), false);
});

test("the office: it could not be started → stopped again, with the reason", async (t) => {
  const o = setup(t, { running: false, serve: { dies: "no room" } });
  const source = orcaSource({ env: o.env, config: {}, configDir: o.dir, passive: false, log() {}, pace: { agents: 40, lists: 40, inner: 80, find: 40, inbox: 1000 } }); t.after(() => source.stop());
  source.start(); await source.ready;
  const r = await source.ops.orca_start({}); assert.equal(r.ok, false); assert.match(r.error, /no room/);
  await until(() => source.board.get().source.status?.state === "stopped", "stopped");
});

test("an office that only looks ends nothing", async (t) => {
  const o = setup(t, { running: false }), child = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { detached: true, stdio: "ignore" }); t.after(() => { try { child.kill("SIGKILL"); } catch {} });
  fs.writeFileSync(o.file, JSON.stringify({ pid: child.pid, started: await until(() => startedAt(child.pid), "its start"), by: 2 ** 22 + 12345 }));
  const source = orcaSource({ env: o.env, config: {}, configDir: o.dir, passive: true, log() {} }); t.after(() => source.stop());
  source.start(); await source.ready; await new Promise((r) => setTimeout(r, 200)); assert.ok(alive(child.pid));
});

test("the next office runs on herdr: what the last one left of Orca is ended all the same", async (t) => {
  const { sweepOrca } = await import("../src/sources/index.js");
  const o = setup(t, {}), child = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { detached: true, stdio: "ignore" }); t.after(() => { try { child.kill("SIGKILL"); } catch {} });
  fs.writeFileSync(o.file, JSON.stringify({ pid: child.pid, started: await until(() => startedAt(child.pid), "its start"), by: 2 ** 22 + 12345 }));
  await sweepOrca({ configDir: o.dir, env: o.env, log() {} }); await until(() => !alive(child.pid), "ended"); assert.deepEqual(o.orca.calls(), []);
});
