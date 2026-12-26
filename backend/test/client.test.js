import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CoreClient } from "../src/sources/herdr/client.js";

const fake = path.join(path.dirname(fileURLToPath(import.meta.url)), "fake-hc.js");
const mk = (scenario = "basic") => new CoreClient({ command: process.execPath, args: [fake, scenario] });
const once = (em, ev) => new Promise((r) => em.once(ev, (...a) => r(a)));

test("hello is sent first and resolves start()", async () => {
  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "fh-")), "log");
  process.env.FAKE_HC_LOG = log;
  const c = mk();
  try {
    const hello = await c.start();
    assert.equal(hello.core, "fake");
    assert.equal(hello.generation, 1);
    const first = JSON.parse(fs.readFileSync(log, "utf8").split("\n")[0]);
    assert.equal(first.method, "hello");
    assert.deepEqual(first.params, { generation: 1 });
  } finally { c.stop(); delete process.env.FAKE_HC_LOG; }
});

test("call resolves by id even when responses arrive out of order", async () => {
  const c = mk("ooo");
  try {
    await c.start();
    const [a, b] = await Promise.all([c.call("echo", { n: 1 }), c.call("echo", { n: 2 })]);
    assert.deepEqual(a, { n: 1 });
    assert.deepEqual(b, { n: 2 });
  } finally { c.stop(); }
});

test("call rejects with err.kind from error.data.kind", async () => {
  const c = mk();
  try {
    await c.start();
    await assert.rejects(c.call("fail", {}), (e) => e.kind === "not_found" && /nope/.test(e.message));
  } finally { c.stop(); }
});

test("call times out", async () => {
  const c = mk();
  try {
    await c.start();
    await assert.rejects(c.call("slow", {}, { timeoutMs: 100 }), (e) => e.kind === "timeout");
  } finally { c.stop(); }
});

test("notifications emit event; subscribe result emits snapshot", async () => {
  const c = mk();
  try {
    await c.start();
    const snap = once(c, "snapshot");
    const ev = once(c, "event");
    const missed = once(c, "missed");
    const hb = once(c, "heartbeat");
    const extraEvents = [];
    c.on("event", (p) => extraEvents.push(p));
    await c.subscribe({});
    assert.equal((await snap)[0].length, 2);
    const [params, method] = await ev;
    assert.equal(params.address, "t1");
    assert.equal(method, "event");
    await missed;
    assert.deepEqual((await hb)[0], { seq: 3 });
    assert.equal(extraEvents.length, 1); // heartbeat/missed are not "event"
  } finally { c.stop(); }
});

test("a slow call does not delay other calls", async () => {
  const c = mk("ooo");
  try {
    await c.start();
    const first = c.call("echo", { n: 1 });
    let firstDone = false;
    first.then(() => { firstDone = true; });
    const second = await c.call("echo", { n: 2 });
    assert.deepEqual(second, { n: 2 });
    await first;
    assert.ok(firstDone);
  } finally { c.stop(); }
});

test("exit emits down, restarts with backoff, re-sends hello and subscribe, emits up", async () => {
  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "fh-")), "log");
  process.env.FAKE_HC_LOG = log;
  const c = mk();
  try {
    await c.start();
    await c.subscribe({ x: 1 });
    const down = once(c, "down");
    const up = once(c, "up");
    const snap = once(c, "snapshot");
    c.call("die", {}).catch(() => {});
    await down;
    const t0 = Date.now();
    await up;
    assert.ok(Date.now() - t0 < 5000);
    await snap;
    const methods = fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const names = methods.map((m) => m.method);
    assert.deepEqual(names.slice(-2), ["hello", "events.subscribe"]);
    assert.deepEqual(methods.at(-1).params, { x: 1 });
  } finally { c.stop(); delete process.env.FAKE_HC_LOG; }
});

const spawnCount = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean).length : 0);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "fh-"));

test("reconnect while the core stays down does not fan out", async () => {
  const dir = tmp();
  const spawns = path.join(dir, "spawns");
  process.env.FAKE_HC_SPAWNS = spawns;
  const c = mk("die-after-first:" + path.join(dir, "m"));
  try {
    await c.start();
    let downs = 0;
    c.on("down", () => downs++);
    c.call("die", {}).catch(() => {});
    await new Promise((r) => setTimeout(r, 3600));
    // initial + retries at ~0.5s, 1.5s, 3.5s => at most ~4 more
    assert.ok(spawnCount(spawns) <= 6, `spawns: ${spawnCount(spawns)}`);
    assert.equal(downs, 1);
  } finally { c.stop(); delete process.env.FAKE_HC_SPAWNS; }
  const after = spawnCount(spawns);
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(spawnCount(spawns), after, "no spawns after stop()");
});

test("hello failing twice runs server start once, then connects without a leaked connection", async () => {
  const dir = tmp();
  const marker = path.join(dir, "marker");
  const spawns = path.join(dir, "spawns");
  const started = path.join(dir, "started");
  process.env.FAKE_HC_SPAWNS = spawns;
  const c = new CoreClient({
    command: process.execPath,
    args: [fake, "need-marker:" + marker],
    startCommand: { command: "/bin/sh", args: ["-c", `echo 1 >> ${started}; touch ${marker}`] },
  });
  try {
    const downs = [];
    c.on("down", () => downs.push(1));
    const hello = await c.start();
    assert.equal(hello.core, "fake");
    await new Promise((r) => setTimeout(r, 1200));
    assert.equal(fs.readFileSync(started, "utf8").trim().split("\n").length, 1);
    assert.equal(spawnCount(spawns), 3); // 2 failed hellos + 1 good connect, no background retry
    assert.equal(downs.length, 0);
  } finally { c.stop(); delete process.env.FAKE_HC_SPAWNS; }
});

test("failure after reconnect hello (subscribe) retries instead of sticking", async () => {
  const c = mk();
  try {
    await c.start();
    await c.subscribe({});
    const orig = c.subscribe.bind(c);
    let fails = 1;
    c.subscribe = async (p) => { if (fails-- > 0) throw new Error("boom"); return orig(p); };
    const up = once(c, "up");
    c.call("die", {}).catch(() => {});
    await up;
  } finally { c.stop(); }
});
