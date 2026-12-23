import { test, after } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { PassThrough } from "node:stream";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { spawn as spawnChild } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { getPriority, homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readManifest } from "../src/mods/manifest.js";
import { ModHost, NET_FLAG, BACKOFF_MS, CRASH_LIMIT, CRASH_WINDOW_MS, KILL_MS, SHUTDOWN_KILL_MS, MAX_LINE, MAX_PENDING } from "../src/mods/host.js";

const FIXTURES = fileURLToPath(new URL("./fixtures/mods/", import.meta.url));
const SDK = fileURLToPath(new URL("../mod-sdk/office.mjs", import.meta.url));
const GUARD = fileURLToPath(new URL("../mod-sdk/guard.mjs", import.meta.url));
const THIS_FILE = fileURLToPath(import.meta.url);

// The permission model is stable from Node 22.13 / 23.5; the app runs it under Electron's Node 24.
const [major, minor] = process.versions.node.split(".").map(Number);
const PERMISSION = major > 23 || (major === 23 && minor >= 5) || (major === 22 && minor >= 13);
const real = PERMISSION ? {} : { skip: `node ${process.version} has no stable --permission (needs 22.13+ or 23.5+)` };

// Electron's own Node (the one mods run on), when the app's dependencies are installed: Node 24, no --allow-net.
const ELECTRON = (() => {
  const dir = fileURLToPath(new URL("../../app/node_modules/electron/", import.meta.url));
  try { const p = join(dir, "dist", readFileSync(join(dir, "path.txt"), "utf8").trim()); return existsSync(p) ? p : null; } catch { return null; }
})();

const temps = [];
after(() => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });
/** A fresh copy of a fixture mod in <tmp>/mods/<name>/ (tmpdir is a symlink on macOS: the host must realpath it). */
async function copyMod(name, { link = false, from = FIXTURES } = {}) {
  const base = mkdtempSync(join(tmpdir(), "mod-host-")); temps.push(base);
  const dir = join(base, "mods", name);
  if (link) {
    const src = join(base, "repo", name);
    cpSync(join(from, name), src, { recursive: true });
    mkdirSync(join(base, "mods"));
    symlinkSync(src, dir);
  } else cpSync(join(from, name), dir, { recursive: true });
  const r = await readManifest(dir);
  assert.equal(r.ok, true, r.reason);
  return r.mod;
}

/** Manual timers: advance(ms) fires what is due. */
function clock() {
  let now = 1_000_000, id = 0;
  const q = new Map();
  return {
    now: () => now,
    timers: {
      setTimeout: (fn, ms) => { const k = ++id; q.set(k, { fn, at: now + ms }); return k; },
      clearTimeout: (k) => q.delete(k),
    },
    pending: () => [...q.values()].map((t) => t.at - now).sort((a, b) => a - b),
    advance(ms) {
      now += ms;
      for (const [k, t] of [...q]) if (t.at <= now) { q.delete(k); t.fn(); }
    },
  };
}

/** Collects a host's events; next(event, pred) waits (real time) for a matching one. */
function watch(host) {
  const seen = { message: [], status: [], log: [] };
  const waiters = [];
  for (const ev of Object.keys(seen)) host.on(ev, (v) => {
    seen[ev].push(v);
    for (const w of [...waiters]) if (w.ev === ev && w.pred(v)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(v); }
  });
  const next = (ev, pred = () => true, ms = 5000) => {
    const hit = seen[ev].find(pred);
    if (hit !== undefined) { seen[ev].splice(seen[ev].indexOf(hit), 1); return Promise.resolve(hit); }
    return new Promise((resolve, reject) => {
      const w = { ev, pred, resolve: (v) => { clearTimeout(t); seen[ev].splice(seen[ev].indexOf(v), 1); resolve(v); } };
      const t = setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); reject(new Error(`no ${ev} in ${ms} ms; logs: ${seen.log.join(" | ")}`)); }, ms);
      waiters.push(w);
    });
  };
  return { seen, next };
}

async function running(name, opts = {}) {
  const mod = await copyMod(name, opts);
  const host = new ModHost({ mod, sdkPath: SDK, ...opts.host });
  const w = watch(host);
  host.start();
  after(() => host.stop());
  return { mod, host, ...w };
}
/** Sends a panel message and waits for the mod's panel.post reply to it. */
async function ask(h, msg) {
  h.host.send({ t: "panel.message", msg });
  return (await h.next("message", (m) => m.t === "panel.post" && m.msg?.op === msg.op)).msg;
}

// ---- real processes --------------------------------------------------------------------------------------------

test("echo mod: office.panel.post round-trips a panel.message", real, async () => {
  const h = await running("echo");
  h.host.send({ t: "panel.message", msg: { a: 1 } });
  assert.deepEqual(await h.next("message"), { t: "panel.post", msg: { a: 1 } });
  assert.deepEqual(h.seen.status, ["running"]);
  h.host.send({ t: "panel.opened", entryId: "e1" });
  assert.deepEqual(await h.next("message"), { t: "panel.post", msg: { opened: { entryId: "e1" } } });
  h.host.send({ t: "inbox.picked", entryId: "e2" });
  assert.deepEqual(await h.next("message"), { t: "panel.post", msg: { picked: "e2" } });
  h.host.send({ t: "panel.closed" });
  assert.deepEqual(await h.next("message"), { t: "panel.post", msg: { closed: null } });
  h.host.send({ t: "panel.opened", face: "chat" });
  assert.deepEqual(await h.next("message"), { t: "panel.post", msg: { opened: { face: "chat" } } });
  h.host.send({ t: "panel.face", face: "list", index: 1, extra: "dropped" });
  assert.deepEqual(await h.next("message"), { t: "panel.post", msg: { face: { face: "list", index: 1 } } });
  h.host.send({ t: "panel.visible", visible: true, extra: "dropped" });
  assert.deepEqual(await h.next("message"), { t: "panel.post", msg: { visible: { visible: true } } });
});

test("the mod cannot read outside its folder", real, async () => {
  const h = await running("echo");
  assert.equal((await ask(h, { op: "read", path: homedir() + "/.bashrc" })).code, "ERR_ACCESS_DENIED");
  assert.equal((await ask(h, { op: "read", path: THIS_FILE })).code, "ERR_ACCESS_DENIED", "a file that surely exists");
  assert.equal((await ask(h, { op: "read", path: join(h.mod.dir, "..", "..") + "/x" })).code, "ERR_ACCESS_DENIED");
  assert.equal((await ask(h, { op: "read", path: "mod.json" })).code, "ok", "its own folder is readable");
  assert.equal((await ask(h, { op: "read", path: join(realpathSync(h.mod.dir), "icon.svg") })).code, "ok");
});

test("the mod can write in data/ and not elsewhere in its folder", real, async () => {
  const h = await running("echo");
  const env = await ask(h, { op: "env" });
  const dir = realpathSync(h.mod.dir);
  assert.equal(env.cwd, dir, "runs in the real mod folder");
  assert.equal(env.env.SHINAZABU_MOD_DATA, join(dir, "data"));
  assert.equal(env.env.ELECTRON_RUN_AS_NODE, "1");
  assert.equal(env.env.SHINAZABU_SDK, realpathSync(SDK));
  assert.equal((await ask(h, { op: "write", path: "data/note.txt" })).code, "ok");
  assert.equal(readFileSync(join(dir, "data", "note.txt"), "utf8"), "x");
  assert.equal((await ask(h, { op: "write", path: "main.mjs" })).code, "ERR_ACCESS_DENIED");
  assert.equal((await ask(h, { op: "write", path: "new.txt" })).code, "ERR_ACCESS_DENIED");
  assert.equal((await ask(h, { op: "write", path: join(tmpdir(), "mod-host-escape.txt") })).code, "ERR_ACCESS_DENIED");
  assert.equal(existsSync(join(dir, "new.txt")), false);
});

test("the mod cannot start processes and gets only a small environment", real, async () => {
  process.env.MOD_HOST_TEST_SECRET = "s3cret";
  let h;
  try { h = await running("echo"); } finally { delete process.env.MOD_HOST_TEST_SECRET; }
  assert.equal((await ask(h, { op: "spawn" })).code, "ERR_ACCESS_DENIED");
  const { env } = await ask(h, { op: "env" });
  assert.equal(env.MOD_HOST_TEST_SECRET, undefined, "the backend's environment is not passed on");
  assert.equal(env.NODE_OPTIONS, undefined);
});

test("the mod can use the network", real, async () => {
  const server = createServer((req, res) => res.end("pong"));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  after(() => server.close());
  const h = await running("echo");
  assert.deepEqual(await ask(h, { op: "fetch", url: `http://127.0.0.1:${server.address().port}/` }), { op: "fetch", text: "pong" });
});

test("a symlinked mod folder runs from its real path, data/ included", real, async () => {
  const h = await running("echo", { link: true });
  const dir = realpathSync(h.mod.dir);
  assert.notEqual(dir, h.mod.dir);
  assert.equal((await ask(h, { op: "env" })).cwd, dir);
  assert.equal((await ask(h, { op: "write", path: "data/n.txt" })).code, "ok");
  assert.equal(readFileSync(join(dir, "data", "n.txt"), "utf8"), "x");
});

test("flood: a 300 KiB line is dropped and logged, the next line still arrives", real, async () => {
  const h = await running("flood");
  assert.deepEqual(await h.next("message"), { t: "panel.post", msg: { after: true } });
  assert.equal(h.seen.message.length, 0, "the long line was not delivered");
  assert.ok(h.seen.log.some((l) => /256 KiB/.test(l)), h.seen.log.join(" | "));
  assert.ok(h.seen.log.every((l) => l.length < 1000), "the dropped line is not logged whole");
});

test("crashy: a crash is logged from stderr and restarts after 1 s", real, async () => {
  const c = clock();
  const h = await running("crashy", { host: { timers: c.timers, now: c.now } });
  await h.next("status", (s) => s === "stopped");
  assert.ok(h.seen.log.some((l) => l.includes("crashy: boom")), h.seen.log.join(" | "));
  assert.ok(h.seen.log.some((l) => /exited|crashed/.test(l)));
  assert.deepEqual(c.pending(), [BACKOFF_MS[0]]);
});

test("stop() kills a mod that ignores SIGTERM after 2 s", real, async () => {
  const c = clock();
  const h = await running("echo", { host: { timers: c.timers, now: c.now } });
  await ask(h, { op: "ignoreTerm" });
  let done = false;
  const stopping = h.host.stop().then(() => { done = true; });
  assert.deepEqual(c.pending(), [KILL_MS]);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(done, false, "still alive after SIGTERM");
  c.advance(KILL_MS);
  await stopping;
  assert.equal(h.host.status, "stopped");
  assert.deepEqual(h.seen.status.slice(-1), ["stopped"]);
  assert.deepEqual(c.pending(), [], "no restart after a stop");
});

test("stop() of a mod that exits on SIGTERM needs no SIGKILL", real, async () => {
  const c = clock();
  const h = await running("echo", { host: { timers: c.timers, now: c.now } });
  await ask(h, { op: "env" });
  await h.host.stop();
  assert.deepEqual(c.pending(), [], "the kill timer is cleared");
  assert.equal(h.host.status, "stopped");
  h.host.send({ t: "panel.message", msg: {} });   // no process: ignored, no throw
});

test("hello-fax sample: a welcome entry on start; the panel's ready gets the list, readAll clears it", real, async () => {
  const h = await running("hello-fax", { from: fileURLToPath(new URL("../../examples/mods/", import.meta.url)) });
  const set = await h.next("message", (m) => m.t === "inbox.set");
  assert.equal(set.entries.length, 1);
  const [e] = set.entries;
  assert.ok(typeof e.id === "string" && e.title && typeof e.line === "string" && typeof e.at === "number", JSON.stringify(e));
  assert.deepEqual(await h.next("message", (m) => m.t === "unread"), { t: "unread", n: 1 });
  assert.deepEqual(await h.next("message", (m) => m.t === "state"), { t: "state", name: "unread" });
  assert.deepEqual(await h.next("message", (m) => m.t === "panel.post"), { t: "panel.post", msg: { type: "messages", entries: set.entries } }, "an open panel follows the list");
  h.host.send({ t: "panel.message", msg: { type: "ready" } });
  assert.deepEqual(await h.next("message", (m) => m.t === "panel.post"), { t: "panel.post", msg: { type: "messages", entries: set.entries } });
  h.host.send({ t: "panel.message", msg: { type: "readAll" } });
  assert.deepEqual(await h.next("message", (m) => m.t === "inbox.set"), { t: "inbox.set", entries: [] });
  assert.deepEqual(await h.next("message", (m) => m.t === "unread"), { t: "unread", n: 0 });
  assert.deepEqual(await h.next("message", (m) => m.t === "state"), { t: "state", name: "idle" });
  assert.deepEqual(await h.next("message", (m) => m.t === "panel.post"), { t: "panel.post", msg: { type: "messages", entries: [] } });
  assert.deepEqual(h.seen.log.filter((l) => !/ExperimentalWarning|--trace-warnings/.test(l)), [], "nothing on stderr (Node's own warnings aside)");
});

// A mod gets the network, but not local sockets: herdr-core listens on a Unix socket in the user's home, and Node 24's
// permission model does not gate it. Nor may it signal other processes (SIGUSR1 opens a Node process's inspector).
const LOCAL_WAYS = ["netPath", "netString", "socketConnect", "tls", "http", "undici", "rawPipe", "pollutedProto", "redefine", "listen"];
async function sealed(t, host) {
  const outside = mkdtempSync(join(tmpdir(), "mod-sock-")); temps.push(outside);
  const path = join(outside, "core.sock");
  let hits = 0;
  const server = createNetServer((c) => { hits++; c.destroy(); });
  server.listen(path);
  await once(server, "listening");
  t.after(() => server.close());
  const victim = spawnChild(process.execPath, ["-e", `process.on("SIGUSR1", () => console.log("usr1")); setInterval(() => {}, 1000); console.log("up")`]);
  t.after(() => victim.kill());
  let victimOut = "";
  victim.stdout.on("data", (b) => { victimOut += b; });
  await once(victim.stdout, "data");
  const tcp = createServer((req, res) => res.end("pong"));
  tcp.listen(0, "127.0.0.1");
  await once(tcp, "listening");
  t.after(() => tcp.close());

  const mod = await copyMod("echo");
  const undici = fileURLToPath(new URL("../../app/node_modules/undici/", import.meta.url));
  if (existsSync(undici)) cpSync(undici, join(mod.dir, "node_modules", "undici"), { recursive: true });
  const h = new ModHost({ mod, sdkPath: SDK, ...host });
  const w = watch(h);
  h.start();
  t.after(() => h.stop());
  const hh = { mod, host: h, ...w };
  const listenPath = join(outside, "squat.sock");
  for (const how of LOCAL_WAYS) {
    const { code } = await ask(hh, { op: "local", how, path: how === "listen" ? listenPath : path });
    if (how === "undici" && code === "no-undici") continue;
    assert.notEqual(code, "connected", `${how}: reached the socket`);
    if (how !== "pollutedProto") assert.equal(code, "ERR_ACCESS_DENIED", `${how}: ${code}`);
  }
  assert.equal(hits, 0, "the socket server never saw a connection");
  assert.equal(existsSync(listenPath), false, "no socket was made outside the mod folder");
  for (const op of ["signal", "rawSignal", "debugProcess", "setPriority"]) {
    assert.equal((await ask(hh, { op, pid: victim.pid })).code, "ERR_ACCESS_DENIED", op);
  }
  for (const name of ["pipe_wrap", "tcp_wrap", "fs"]) assert.equal((await ask(hh, { op: "binding", name })).code, "ERR_ACCESS_DENIED", `process.binding(${name})`);
  for (const name of ["electron_common_shell", "electron_common_v8_util"]) assert.equal((await ask(hh, { op: "linkedBinding", name })).code, "ERR_ACCESS_DENIED", `process._linkedBinding(${name})`);
  // node:sqlite opens and creates database files without the permission model's file checks (Node 24.23)
  assert.equal((await ask(hh, { op: "sqlite", path: join(outside, "x.db") })).code, "ERR_ACCESS_DENIED");
  assert.equal(existsSync(join(outside, "x.db")), false, "no database was made outside the mod folder");
  // a mod that swaps built-ins the guard might call (Reflect.apply, Function.prototype.call, ...) catches no raw kill
  // or setPriority it could turn on another process
  assert.deepEqual((await ask(hh, { op: "objectArgs" })).codes, Array(4).fill("ERR_ACCESS_DENIED"), "no valueOf runs inside an original");
  const prio = getPriority(victim.pid);
  const hj = await ask(hh, { op: "hijack", pid: victim.pid, path });
  assert.ok(hj.caught.length > 0, "the spies were called (by Node's own code)");
  for (const r of hj.results) assert.match(r, /ERR_ACCESS_DENIED|ERR_INVALID_ARG/, `${r} (caught: ${hj.caught.join(", ")})`);
  assert.equal(getPriority(victim.pid), prio, "the other process's priority is unchanged");
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(victimOut.includes("usr1"), false, "the other process got no signal");
  assert.deepEqual(await ask(hh, { op: "fetch", url: `http://127.0.0.1:${tcp.address().port}/` }), { op: "fetch", text: "pong" }, "TCP still works");
  assert.equal((await ask(hh, { op: "spawn" })).code, "ERR_ACCESS_DENIED");
}

test("the mod cannot reach a local socket or signal another process; TCP still works", real, (t) => sealed(t, {}));

test("…the same on Electron's own Node, as the app runs it", { skip: !ELECTRON && "app/node_modules/electron is not installed" },
  (t) => sealed(t, { execPath: ELECTRON, netFlags: [] }));

// ---- fake spawn ------------------------------------------------------------------------------------------------

function fakeSpawn() {
  const calls = [];
  const spawn = (cmd, args, opts) => {
    const child = new EventEmitter();
    Object.assign(child, { pid: 1000 + calls.length, stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(), signals: [] });
    child.kill = (sig) => { child.signals.push(sig); return true; };
    child.exit = (code, signal = null) => { child.stdout.end(); child.stderr.end(); child.emit("exit", code, signal); child.emit("close", code, signal); };
    calls.push({ cmd, args, opts, child });
    return child;
  };
  return { spawn, calls, last: () => calls.at(-1).child };
}

test("spawn: permission flags, real paths, env and data/ made before spawn", async () => {
  const mod = await copyMod("echo", { link: true });
  const f = fakeSpawn(), c = clock();
  const host = new ModHost({ mod, sdkPath: SDK, execPath: "/bin/node-x", spawn: f.spawn, timers: c.timers, now: c.now });
  host.start();
  const dir = realpathSync(mod.dir), sdk = realpathSync(SDK), guard = realpathSync(GUARD);
  const [{ cmd, args, opts }] = f.calls;
  assert.equal(cmd, "/bin/node-x");
  assert.deepEqual(args, ["--permission", `--allow-fs-read=${dir}`, `--allow-fs-read=${sdk}`, `--allow-fs-read=${guard}`,
    `--allow-fs-write=${join(dir, "data")}`, ...NET_FLAG, `--import=${pathToFileURL(guard).href}`, join(dir, "main.mjs")], "the guard loads before main");
  assert.deepEqual(NET_FLAG, process.allowedNodeEnvironmentFlags.has("--allow-net") ? ["--allow-net"] : []);
  assert.ok(!args.some((a) => /child-process|worker|addons|wasi/.test(a)));
  assert.equal(opts.cwd, dir);
  assert.equal(opts.env.ELECTRON_RUN_AS_NODE, "1");
  assert.equal(opts.env.SHINAZABU_SDK, sdk);
  assert.equal(opts.env.SHINAZABU_MOD_DATA, join(dir, "data"));
  assert.ok(existsSync(join(dir, "data")));
  host.start();
  assert.equal(f.calls.length, 1, "start() while running is a no-op");
  assert.throws(() => new ModHost({ mod: { ...mod, main: null }, sdkPath: SDK }), /main/);
});

test("stdout: JSON lines become messages; other lines are logged; stderr lines are logged", async () => {
  const mod = await copyMod("echo");
  const f = fakeSpawn();
  const host = new ModHost({ mod, sdkPath: SDK, spawn: f.spawn, timers: clock().timers });
  const w = watch(host);
  host.start();
  const ch = f.last();
  ch.stdout.write('{"t":"unread","n":3}\n{"t":"sta');
  ch.stdout.write('te","name":"idle"}\nhello\n[1]\n');
  ch.stderr.write("warn one\nwarn ");
  ch.stderr.write("two\n");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(w.seen.message, [{ t: "unread", n: 3 }, { t: "state", name: "idle" }]);
  assert.ok(w.seen.log.some((l) => l.includes("hello")));
  assert.ok(w.seen.log.some((l) => l.includes("[1]")), "JSON that is not a message is logged");
  assert.ok(w.seen.log.includes("warn one") && w.seen.log.includes("warn two"), w.seen.log.join(" | "));
  host.send({ t: "panel.message", msg: { b: 2 } });
  assert.equal(ch.stdin.read().toString(), '{"t":"panel.message","msg":{"b":2}}\n');
  ch.stdout.write("y".repeat(MAX_LINE + 10));
  ch.stdout.write('\n{"t":"log","text":"ok"}\n');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(w.seen.message.at(-1), { t: "log", text: "ok" });
  assert.equal(w.seen.message.length, 3);
});

test("log lines say where they come from: the mod's output is \"mod\", the host's own lines (exited, crashed) are not", async () => {
  const mod = await copyMod("echo");
  const f = fakeSpawn(), c = clock();
  const host = new ModHost({ mod, sdkPath: SDK, spawn: f.spawn, timers: c.timers, now: c.now });
  const logs = [];
  host.on("log", (line, from) => logs.push([line, from]));
  host.start();
  f.last().stdout.write("not json\n");
  f.last().stderr.write("warn\n");
  await new Promise((r) => setImmediate(r));
  f.last().exit(1);
  host.start();
  f.last().exit(0);
  assert.deepEqual(logs, [["not json", "mod"], ["warn", "mod"], ["crashed (exit code 1)", undefined], ["exited", undefined]]);
});

test("crashy: restarts with backoff, 5 crashes in 60 s → failed, no further spawn", async () => {
  const mod = await copyMod("crashy");
  const f = fakeSpawn(), c = clock();
  const host = new ModHost({ mod, sdkPath: SDK, spawn: f.spawn, timers: c.timers, now: c.now });
  const w = watch(host);
  host.start();
  const delays = [];
  for (let i = 1; i < CRASH_LIMIT; i++) {
    f.last().exit(1);
    assert.equal(host.status, "stopped");
    delays.push(c.pending()[0]);
    c.advance(c.pending()[0]);
    assert.equal(f.calls.length, i + 1);
    assert.equal(host.status, "running");
  }
  assert.deepEqual(delays, BACKOFF_MS.slice(0, CRASH_LIMIT - 1));
  assert.ok(delays.reduce((a, b) => a + b) < CRASH_WINDOW_MS);
  f.last().exit(null, "SIGSEGV");
  assert.equal(host.status, "failed");
  assert.deepEqual(c.pending(), [], "no restart scheduled");
  c.advance(10 * CRASH_WINDOW_MS);
  assert.equal(f.calls.length, CRASH_LIMIT, "no further spawn");
  assert.deepEqual(w.seen.status.at(-1), "failed");
  host.start();   // re-enabled
  assert.equal(f.calls.length, CRASH_LIMIT + 1);
  assert.equal(host.status, "running");
  f.last().exit(1);
  assert.deepEqual(c.pending(), [BACKOFF_MS[0]], "re-enabling forgets old crashes");
});

test("crashes spread over more than 60 s never fail the mod; backoff is capped at 10 s", async () => {
  const mod = await copyMod("crashy");
  const f = fakeSpawn(), c = clock();
  const host = new ModHost({ mod, sdkPath: SDK, spawn: f.spawn, timers: c.timers, now: c.now });
  host.start();
  for (let i = 0; i < 12; i++) {
    c.advance(CRASH_WINDOW_MS / 2);   // runs for 30 s, then crashes
    f.last().exit(1);
    assert.equal(host.status, "stopped", `crash ${i}`);
    assert.ok(c.pending()[0] <= 10_000);
    c.advance(c.pending()[0]);
  }
  assert.equal(host.status, "running");
  assert.equal(Math.max(...BACKOFF_MS), 10_000);
  assert.equal(BACKOFF_MS[0], 1000);
});

test("a clean exit (code 0) is stopped, not restarted; a spawn error counts as a crash", async () => {
  const mod = await copyMod("echo");
  const f = fakeSpawn(), c = clock();
  const host = new ModHost({ mod, sdkPath: SDK, spawn: f.spawn, timers: c.timers, now: c.now });
  const w = watch(host);
  host.start();
  f.last().exit(0);
  assert.equal(host.status, "stopped");
  assert.deepEqual(c.pending(), []);
  host.start();
  const ch = f.last();
  ch.emit("error", Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" }));
  ch.emit("close", -2, null);
  assert.equal(host.status, "stopped");
  assert.deepEqual(c.pending(), [BACKOFF_MS[0]], "one crash, counted once");
  assert.ok(w.seen.log.some((l) => l.includes("ENOENT")));
});

test("stop() during a backoff cancels the restart; stop() with SIGKILL timer uses SIGTERM first", async () => {
  const mod = await copyMod("crashy");
  const f = fakeSpawn(), c = clock();
  const host = new ModHost({ mod, sdkPath: SDK, spawn: f.spawn, timers: c.timers, now: c.now });
  host.start();
  f.last().exit(1);
  assert.equal(c.pending().length, 1);
  await host.stop();
  assert.deepEqual(c.pending(), []);
  assert.equal(f.calls.length, 1);
  host.start();
  const ch = f.last();
  const p = host.stop();
  assert.deepEqual(ch.signals, ["SIGTERM"]);
  c.advance(KILL_MS - 1);
  assert.deepEqual(ch.signals, ["SIGTERM"]);
  c.advance(1);
  assert.deepEqual(ch.signals, ["SIGTERM", "SIGKILL"]);
  ch.exit(null, "SIGKILL");
  await p;
  assert.equal(host.status, "stopped");
  assert.deepEqual(c.pending(), []);
});

// Node's permission model follows symlinks that already exist, so a symlink out of the folder (or a data/ that is
// one) would be a way out: the host refuses to start such a mod. The mod itself cannot make symlinks.
test("a symlink out of the mod folder, or a data/ that is a symlink, stops the mod from starting", async () => {
  const outside = mkdtempSync(join(tmpdir(), "mod-host-outside-")); temps.push(outside);
  const cases = [
    ["a link to a file outside", (dir) => symlinkSync(THIS_FILE, join(dir, "peek.js"))],
    ["a deep link to a folder outside", (dir) => { mkdirSync(join(dir, "lib", "x"), { recursive: true }); symlinkSync(outside, join(dir, "lib", "x", "out")); }],
    ["a dangling link outside", (dir) => symlinkSync(join(outside, "not-yet"), join(dir, "later.txt"))],
    ["a relative link that climbs out", (dir) => symlinkSync("../../..", join(dir, "up"))],
    ["data/ as a link outside", (dir) => symlinkSync(outside, join(dir, "data"))],
    ["data/ as a link inside", (dir) => symlinkSync(".", join(dir, "data"))],
    ["data/ as a dangling link outside", (dir) => symlinkSync(join(outside, "made-by-mkdir"), join(dir, "data"))],
    ["data as a file", (dir) => writeFileSync(join(dir, "data"), "")],
  ];
  for (const [name, plant] of cases) {
    const mod = await copyMod("echo");
    plant(mod.dir);
    const f = fakeSpawn();
    const host = new ModHost({ mod, sdkPath: SDK, spawn: f.spawn, timers: clock().timers });
    const w = watch(host);
    host.start();
    assert.equal(f.calls.length, 0, name);
    assert.equal(host.status, "failed", name);
    assert.ok(w.seen.log.some((l) => /link|data/.test(l)), `${name}: ${w.seen.log.join(" | ")}`);
  }
  assert.equal(existsSync(join(outside, "made-by-mkdir")), false, "nothing was made outside");
});

test("links that stay inside the mod folder are fine", async () => {
  const mod = await copyMod("echo");
  mkdirSync(join(mod.dir, "lib"));
  symlinkSync("../main.mjs", join(mod.dir, "lib", "main-link.mjs"));
  symlinkSync(join(realpathSync(mod.dir), "lib"), join(mod.dir, "lib2"));
  const f = fakeSpawn();
  const host = new ModHost({ mod, sdkPath: SDK, spawn: f.spawn, timers: clock().timers });
  host.start();
  assert.equal(f.calls.length, 1);
  assert.equal(host.status, "running");
});

test("stop(killMs): a shutdown stop sends SIGKILL at the given time", async () => {
  const mod = await copyMod("echo");
  const f = fakeSpawn(), c = clock();
  const host = new ModHost({ mod, sdkPath: SDK, spawn: f.spawn, timers: c.timers, now: c.now });
  host.start();
  const p = host.stop(SHUTDOWN_KILL_MS);
  assert.deepEqual(c.pending(), [SHUTDOWN_KILL_MS]);
  c.advance(SHUTDOWN_KILL_MS);
  assert.deepEqual(f.last().signals, ["SIGTERM", "SIGKILL"]);
  f.last().exit(null, "SIGKILL");
  await p;
});

test("start() while a stop is under way starts again once the old process has ended", async () => {
  const mod = await copyMod("echo");
  const f = fakeSpawn(), c = clock();
  const host = new ModHost({ mod, sdkPath: SDK, spawn: f.spawn, timers: c.timers, now: c.now });
  host.start();
  const p = host.stop();
  host.start();
  assert.equal(f.calls.length, 1, "not two processes at once");
  f.last().exit(null, "SIGTERM");
  await p;
  assert.equal(f.calls.length, 2);
  assert.equal(host.status, "running");
});

test("send(): a mod that stops reading stdin cannot grow the backend's memory", async () => {
  const mod = await copyMod("echo");
  const f = fakeSpawn();
  const host = new ModHost({ mod, sdkPath: SDK, spawn: f.spawn, timers: clock().timers });
  const w = watch(host);
  host.start();
  const stdin = f.last().stdin;   // never read
  const msg = { t: "panel.message", msg: { pad: "z".repeat(10_000) } };
  const size = JSON.stringify(msg).length + 1;
  let refused = 0;
  for (let i = 0; i < 1000; i++) if (!host.send(msg)) refused++;
  assert.ok(refused > 800, `refused ${refused}`);
  assert.ok(stdin.writableLength <= MAX_PENDING + size, `${stdin.writableLength}`);
  assert.equal(w.seen.log.filter((l) => /stdin/.test(l)).length, 1, "logged once, not per message");
  stdin.resume();                 // the mod reads again: sends go through, and a new overflow is logged again
  await once(stdin, "drain");
  assert.equal(host.send(msg), true);
  stdin.pause();
  for (let i = 0; i < 1000; i++) host.send(msg);
  assert.equal(w.seen.log.filter((l) => /stdin/.test(l)).length, 2);
});
