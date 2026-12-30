// Handing the remote control to the hub, step by step, and back.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { HubService } from "../src/services/hub.js";

const THEIRS = { hooks: { Stop: [{ matcher: "", hooks: [{ type: "command", command: "say done" }] }] } };
function setup(t, { reached = "ok", fails = () => false, view = {}, pairing = false } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "hr-")), file = path.join(home, "settings.json"); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const text = JSON.stringify(THEIRS), log = []; fs.writeFileSync(file, text); const s = new HubService({ env: { HOME: home, CLAUDE_CONFIG_DIR: home, AGENT_REMOTE_DIR: path.join(home, "hub") }, hasCodex: () => false, log() {} }); t.after(() => s.stop());
  s.client = { state: "up", close() {}, testRemote: async () => reached, remote: async () => ({ private: true, agreed: false, ...view }), fetchModel() {}, setRemote: async (c) => { log.push([JSON.stringify(c), fs.readFileSync(file, "utf8").includes("listen") ? "new" : "old"]); return fails(c) ? { ok: false, why: "x" } : { ok: true }; } };
  if (pairing) { const c = new EventEmitter(), done = []; s.client = Object.assign(c, s.client, { done, pairStart: async () => ({ ok: true, code: "AR1.x", until: 1, near: 1 }), pairDigits: async () => "ok", pairAccept: (y) => done.push(y ? "yes" : "no"), pairStop: () => done.push("stop"), renameRemote: (p, n) => done.push(`rename ${p} ${n}`), removeRemote: (p) => done.push(`remove ${p}`), giveRemote: async (p) => { done.push(`give ${p}`); return true; } }); s.lookMs = 60; }
  return { service: s, ops: s.ops, now: () => fs.readFileSync(file, "utf8"), log, text, file };
}
test("on: the settings change before the hub has the remote; off: after", async (t) => {
  const { ops, now, log } = setup(t); assert.deepEqual(await ops.remote_on({ broker: { host: "h" } }), { ok: true }); assert.deepEqual(log, [['{"broker":{"host":"h"},"on":false}', "old"], ['{"on":true}', "new"]]); assert.ok(now().includes("listen"));
  log.length = 0; assert.deepEqual(await ops.remote_off({}), { ok: true }); assert.deepEqual(log, [['{"on":false}', "new"]]); assert.ok(!now().includes("listen") && now().includes("claude.sh"));
});
test("on: a step that fails leaves everything as it was", async (t) => {
  for (const [opts, why, steps] of [[{ reached: "unreachable" }, "unreachable", 0], [{ fails: (c) => c.on === false }, "x", 1], [{ view: { private: false } }, "unpaired", 1], [{ fails: (c) => c.on === true }, "x", 2]]) { const { ops, now, text, log } = setup(t, opts); const r = await ops.remote_on({}); assert.deepEqual([r.ok, r.why, log.length, now()], [false, why, steps, text]); }
  const x = setup(t); fs.writeFileSync(x.file, "{ oh"); assert.equal((await x.ops.remote_on({})).why, "settings"); assert.equal(x.now(), "{ oh"); assert.equal(x.log.length, 1); assert.deepEqual(await setup(t, { view: { private: false } }).ops.remote_on({ unpaired: true }), { ok: true });
});
test("off: the settings cannot be written: the hub keeps the remote", async (t) => {
  const { ops, file, log } = setup(t); await ops.remote_on({}); fs.writeFileSync(file, "{ oh"); log.length = 0; assert.equal((await ops.remote_off({})).why, "settings"); assert.deepEqual(log.map(([c]) => c), ['{"on":false}', '{"on":true}']);
});
test("while the hub has the remote, its hooks cannot be turned off alone", async (t) => {
  const { ops, now, file } = setup(t), dir = path.join(path.dirname(file), "hub"); await ops.remote_on({}); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ remote: true })); const before = now();
  assert.equal(ops.hub_status().remote, true); await assert.rejects(ops.hub_hook({ on: false }), /remote|遥控器/); assert.equal(now(), before); fs.writeFileSync(path.join(dir, "settings.json"), "{}"); assert.equal(ops.hub_status().remote, false); await ops.hub_hook({ on: false }); assert.ok(!now().includes("claude.sh"));
});
test("pairing: how it goes is in the status; it ends when no window looks any more", async (t) => {
  const { service, ops } = setup(t, { pairing: true }), c = service.client; assert.equal((await ops.remote_status()).pairing, null); assert.equal((await ops.remote_pair_start()).code, "AR1.x");
  c.emit("pairing", { step: "asked", name: "V", device: "", check: "1234" }); assert.equal((await ops.remote_status()).pairing.check, "1234"); assert.deepEqual(await ops.remote_pair_digits({ text: "123456" }), { result: "ok" });
  await ops.remote_pair_accept({ yes: true }); ops.remote_rename({ pid: "a", name: "n" }); ops.remote_remove({ pid: "a" }); assert.deepEqual(await ops.remote_give({ pid: "a" }), { ok: true }); await new Promise((r) => setTimeout(r, 150)); assert.deepEqual(c.done, ["yes", "rename a n", "remove a", "give a", "stop"]);
});
test("what the hub kept under its older name moves along when the office starts", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "hub-old-")); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const share = path.join(home, ".local/share"), old = path.join(share, "shinazabu-hub"); fs.mkdirSync(old, { recursive: true }); fs.writeFileSync(path.join(old, "settings.json"), '{ "remote": true }');
  const s = new HubService({ env: { HOME: home, CLAUDE_CONFIG_DIR: home }, hasCodex: () => false, log: () => {}, firstMs: 60_000 }); t.after(() => s.stop()); s.start(); await s.moved;
  assert.equal(fs.existsSync(old), false); assert.equal(s.ops.hub_status().remote, true);
});
