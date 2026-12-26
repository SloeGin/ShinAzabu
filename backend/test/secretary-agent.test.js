import test from "node:test";
import assert from "node:assert/strict";
import { feedRaw, newWorld, overHerdr } from "./over-herdr.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { CoreClient } from "../src/sources/herdr/client.js";
import { Store } from "../src/secretary/store.js";
import { SecretaryAgent, secretaryKey } from "../src/secretary/agent.js";
import { defaultSoul, fixPrompt, jobText, listPrompt, missingText, reportPrompt } from "../src/secretary/texts.js";
import { materialOf } from "../src/secretary/standup.js";
import { launchArgv } from "../src/services/actions.js";

const LABEL = "shinazabu.secretary";
const APPS = { claude: "claude-code", codex: "codex", antigravity: "antigravity", kiro: "kiro-cli", opencode: "opencode" };
const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };

// a manual clock, a core that keeps terminals, and the real world over them
function setup(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "office-agent-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new Store({ dir: path.join(dir, "secretary") });
  const h = { store, now: 1_000_000, calls: [], terms: new Map(), status: [], fail: {}, reply: {}, n: 0 };
  h.key = secretaryKey(store.home);
  const timers = new Map(); let id = 0;
  h.timers = { setTimeout: (fn, ms) => { timers.set(++id, { fn, at: h.now + ms }); return id; }, clearTimeout: (k) => timers.delete(k) };
  h.pending = () => timers.size;
  h.add = (address, more = {}) => { h.terms.set(address, { address, state: "live", labels: {}, parent: null, status: null, turn: 0, foreground: { pid: 5, name: "node" }, ...more }); };
  h.core = { call: async (method, params) => {
    h.calls.push([method, structuredClone(params)]);
    if (h.fail[method]) await h.fail[method](params);
    if (method === "terminal.list") return { terminals: structuredClone([...h.terms.values()].filter((x) => params.all || x.state === "live")) };
    if (method === "terminal.run") { const address = `s${++h.n}`; h.add(address, { argv: params.argv, labels: { ...params.labels } }); return { address }; }
    const x = h.terms.get(params.terminal);
    if (!x) throw Object.assign(new Error("no such terminal"), { kind: "not_found" });
    if (method === "terminal.kill") {
      x.state = "finished";
      for (const c of h.terms.values()) if (c.parent === x.address && !c.outlive) c.state = "finished";
    }
    if (method === "terminal.rm") h.terms.delete(x.address);
    if (method === "terminal.send") return { turn: x.turn, status: x.status?.state, ...h.reply };
    if (method === "terminal.read") return { text: h.screen ?? "" };
    return {};
  } };
  h.world = newWorld({ now: () => h.now });
  h.agent = new SecretaryAgent({ terminals: overHerdr(h.core), world: h.world, store, now: () => h.now, timers: h.timers, onStatus: (s) => h.status.push(s), ...options });
  h.sync = async () => { feedRaw(h.world, structuredClone([...h.terms.values()])); h.agent.observe(h.world.get()); await flush(); };
  h.set = async (address, more) => { Object.assign(h.terms.get(address), more); await h.sync(); };
  h.is = (state, turn, address = `s${h.n}`) => h.set(address, { status: { app: APPS[h.app ?? "claude"], state }, ...(turn == null ? {} : { turn }) });
  h.pass = async (ms) => {
    const end = h.now + ms;
    for (;;) {
      const next = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      timers.delete(next[0]); h.now = Math.max(h.now, next[1].at); next[1].fn(); await flush();
    }
    h.now = end;
  };
  h.of = (method) => h.calls.filter(([m]) => m === method).map(([, p]) => p);
  h.live = () => [...h.terms.values()].filter((x) => x.state === "live").map((x) => x.address);
  h.up = async (app = "claude") => { h.app = app; await h.agent.ensure(app); await h.is("idle", 0); h.calls.length = 0; };
  h.ask = (check, more = {}) => {
    const r = { state: "pending" };
    h.agent.ask("do it", { check, ...more }).then((value) => Object.assign(r, { state: "ok", value }), (error) => Object.assign(r, { state: "failed", code: error.code, detail: error.detail }));
    return r;
  };
  h.mine = (address, app, more = {}) => h.add(address, { labels: { [LABEL]: h.key }, argv: launchArgv(app), status: { app: APPS[app], state: "idle" }, ...more });
  return h;
}

// ---- starting ----

test("ensure starts one local terminal in the agent's folder, under this office's label", async (t) => {
  const h = setup(t);
  assert.equal(h.key, createHash("sha256").update(h.store.home).digest("hex").slice(0, 12));
  assert.equal(await h.agent.ensure("codex"), "starting");
  assert.deepEqual(h.of("terminal.run"), [{ argv: launchArgv("codex"), cwd: h.store.home, labels: { [LABEL]: h.key }, keep: true, no_parent: true }]);
  assert.deepEqual(h.status, [{ status: "starting", error: null }]);
  h.app = "codex"; await h.is("idle");
  assert.deepEqual(h.status.at(-1), { status: "ready", error: null });
});

test("ensure writes the job, soul and memory, privately, in the office's language", async (t) => {
  const h = setup(t, { lang: () => "zh" });
  await h.agent.ensure("codex");
  const read = (name) => fs.readFileSync(path.join(h.store.home, name), "utf8");
  assert.deepEqual(["AGENTS.md", "CLAUDE.md", "soul.md", "memory.md"].map(read), [jobText("zh"), jobText("zh"), defaultSoul("zh"), ""]);
  assert.equal(fs.statSync(path.join(h.store.home, "AGENTS.md")).mode & 0o777, 0o600);
  fs.writeFileSync(path.join(h.store.home, "soul.md"), "mine"); fs.writeFileSync(path.join(h.store.home, "AGENTS.md"), "changed");
  await h.agent.restart("codex");
  assert.deepEqual([read("soul.md"), read("AGENTS.md")], ["mine", jobText("zh")]);
});

test("Claude Code's settings allow only the folder; other types get no permission file or flag", async (t) => {
  const h = setup(t);
  await h.agent.ensure("claude");
  const file = path.join(h.store.home, ".claude", "settings.json");
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), {
    permissions: {
      allow: ["Edit(/**)"],
      deny: ["Edit(/.claude/**)", "Edit(/AGENTS.md)", "Edit(/CLAUDE.md)", "Read(~/.claude/projects/**)", "Read(~/.codex/sessions/**)", "Read(~/.gemini/**)"],
    },
    autoMemoryEnabled: false,
  });
  assert.deepEqual([fs.statSync(file).mode & 0o777, fs.statSync(path.dirname(file)).mode & 0o777], [0o600, 0o700]);
  for (const app of ["codex", "antigravity", "kiro", "opencode"]) {
    const o = setup(t);
    await o.agent.ensure(app);
    assert.deepEqual(fs.readdirSync(o.store.home).sort(), ["AGENTS.md", "CLAUDE.md", "memory.md", "soul.md", "standup"], app);
    assert.deepEqual(o.of("terminal.run")[0].argv, launchArgv(app));
  }
});

test("a live terminal of this office with the same type is reused; another type is ended first; a second one is ended", async (t) => {
  for (const [app, more] of [["claude", {}], ["kiro", {}], ["codex", { status: null }]]) {
    const h = setup(t);
    h.mine("a1", app, more); h.app = app;
    await h.sync();                                      // the world knew it before: no new state is on its way
    await h.agent.ensure(app);
    assert.deepEqual([h.of("terminal.run").length, h.of("terminal.kill").length], [0, 0], app);
    if (!more.status && app !== "codex") assert.equal(h.agent.status, "ready");
  }
  const h = setup(t);
  h.mine("a1", "claude");
  await h.agent.ensure("codex");
  assert.deepEqual(h.calls.map(([m]) => m).filter((m) => m === "terminal.run" || m === "terminal.kill"), ["terminal.kill", "terminal.run"]);
  const two = setup(t);
  two.mine("a1", "claude"); two.mine("a2", "claude");
  await two.agent.ensure("claude");
  assert.deepEqual([two.live(), two.of("terminal.run").length], [["a1"], 0]);
});

test("reuse writes the home files again; an unknown status name is told by what was started", async (t) => {
  const h = setup(t);
  h.mine("a1", "kiro", { status: { app: "kiro-next", state: "idle" } });
  h.store.ensure(); h.store.writeHome("AGENTS.md", "old");
  await h.agent.ensure("kiro");
  assert.deepEqual([h.live(), h.of("terminal.run").length], [["a1"], 0]);
  assert.equal(fs.readFileSync(path.join(h.store.home, "AGENTS.md"), "utf8"), jobText("en"));
  await h.agent.ensure("codex");
  assert.deepEqual(h.live(), ["s1"]);
});

test("another office's secretary, and one on another machine with the same key, are left alone", async (t) => {
  const h = setup(t);
  h.mine("a1", "claude", { labels: { [LABEL]: "000000000000" } }); h.mine("vps/a2", "claude");
  await h.sync();
  assert.equal(h.world.get().secretary.person, null);
  await h.agent.ensure("claude"); await h.agent.stop();
  assert.deepEqual(h.live(), ["a1", "vps/a2"]);
});

test("ensure twice at once, and again while the first is running: one terminal", async (t) => {
  const h = setup(t);
  let go; h.fail["terminal.run"] = () => new Promise((r) => { go = r; });
  const all = [h.agent.ensure("claude"), h.agent.ensure("claude")];
  await flush();
  all.push(h.agent.ensure("claude"));
  go(); await Promise.all(all);
  assert.deepEqual([h.of("terminal.run").length, h.live()], [1, ["s1"]]);
});

test("stop and restart during a start end that terminal", async (t) => {
  for (const op of ["stop", "restart"]) {
    const h = setup(t);
    let go; h.fail["terminal.run"] = () => new Promise((r) => { go = r; });
    h.agent.ensure("claude"); await flush();
    const done = h.agent[op]();
    h.fail = {}; go(); await done;
    assert.deepEqual(h.live(), op === "stop" ? [] : ["s2"], op);
    assert.equal(h.agent.status, op === "stop" ? "off" : "starting");
  }
});

test("a start that failed says why; one that got no answer but did start is found", async (t) => {
  const h = setup(t);
  h.fail["terminal.run"] = () => { throw new Error("check the program name"); };
  assert.equal(await h.agent.ensure("claude"), "failed");
  assert.deepEqual(h.status.at(-1), { status: "failed", error: "check the program name" });
  h.fail = {};
  const runs = h.of("terminal.run").length;
  assert.equal(await h.agent.ensure("nope"), "failed");
  assert.match(h.agent.error, /nope/);
  assert.equal(h.of("terminal.run").length, runs);
  h.fail["terminal.run"] = (p) => { h.mine("late", "claude", { argv: p.argv, status: null }); throw Object.assign(new Error("timed out"), { kind: "timeout" }); };
  assert.equal(await h.agent.ensure("claude"), "starting");
  await h.agent.stop();
  assert.deepEqual(h.live(), []);
});

test("a session that could not be ended is not used again", async (t) => {
  const h = setup(t); await h.up();
  h.fail["terminal.kill"] = () => { throw new Error("no"); };
  assert.equal(await h.agent.restart("claude"), "failed");
  await h.sync();
  assert.deepEqual([h.agent.status, h.live()], ["failed", ["s1"]], "still there, and not called ready");
  h.fail = {};
  await h.agent.ensure("claude");
  assert.deepEqual(h.live(), ["s2"]);
});

test("passive: the core is never called and nothing is written", async (t) => {
  const h = setup(t, { passive: true });
  h.mine("a1", "claude"); await h.sync();
  await h.agent.ensure("claude"); await h.agent.restart("claude"); await h.agent.stop();
  await assert.rejects(h.agent.ask("x", { check: () => null }), { code: "gone" });
  await h.pass(120_000);
  assert.deepEqual([h.calls, h.status, fs.existsSync(h.store.dir)], [[], [], false]);
});

// ---- exits ----

test("the program exits: one restart; again within a minute: failed, with what it said", async (t) => {
  const h = setup(t); await h.up();
  await h.set("s1", { state: "finished" });
  assert.deepEqual([h.of("terminal.run").length, h.agent.status], [1, "starting"]);
  await h.is("idle"); await h.pass(59_000);
  h.screen = "loading\ncodex: not signed in\n\n";
  await h.set("s2", { state: "finished" });
  assert.equal(h.of("terminal.run").length, 1);
  assert.equal(h.agent.status, "failed");
  assert.match(h.agent.error, /not signed in/);
  await h.pass(600_000); await h.sync();
  assert.equal(h.of("terminal.run").length, 1, "no further try");
  await h.agent.ensure("claude");
  assert.equal(h.of("terminal.run").length, 2, "unless asked to");
});

test("an exit more than a minute after the restart is restarted again", async (t) => {
  const h = setup(t); await h.up();
  await h.set("s1", { state: "finished" }); await h.is("idle"); await h.pass(61_000);
  await h.set("s2", { state: "finished" });
  assert.equal(h.of("terminal.run").length, 2);
});

test("a live terminal that lost its status for 10 s has exited; a shorter blink has not", async (t) => {
  const h = setup(t); await h.up();
  await h.set("s1", { status: null }); await h.pass(9000); await h.is("idle"); await h.pass(60_000);
  assert.equal(h.of("terminal.run").length, 0);
  await h.set("s1", { status: null }); await h.pass(9999);
  assert.equal(h.of("terminal.run").length, 0);
  await h.pass(1);
  assert.deepEqual([h.of("terminal.run").length, h.live()], [1, ["s2"]]);
});

test("before giving a terminal up the core is asked: the world may lag, and the core may be away", async (t) => {
  const h = setup(t); await h.up();
  feedRaw(h.world, [{ ...h.terms.get("s1"), status: null }]); h.agent.observe(h.world.get());
  await h.pass(30_000);
  assert.equal(h.of("terminal.run").length, 0, "the core still has its status");
  await h.set("s1", { status: null });
  h.fail["terminal.list"] = () => { throw new Error("down"); };
  await h.pass(60_000);
  assert.equal(h.agent.status, "ready");
  h.fail = {}; await h.pass(10_000);
  assert.deepEqual(h.live(), ["s2"]);
});

test("an exit while the core is away: tried again every 10 s, and restarted once it is back", async (t) => {
  const h = setup(t); await h.up();
  h.fail["terminal.list"] = () => { throw Object.assign(new Error("core connection is down"), { kind: "down" }); };
  await h.set("s1", { state: "finished" });
  assert.deepEqual([h.agent.status, h.of("terminal.list").length], ["starting", 1]);
  await h.pass(20_000);
  assert.equal(h.of("terminal.list").length, 3);
  h.fail = {}; await h.pass(10_000); await h.sync();
  assert.deepEqual([h.live(), h.of("terminal.run").length], [["s2"], 1]);
});

test("waiting at a first-run question is not an exit; a shell in its place is", async (t) => {
  const h = setup(t); await h.agent.ensure("claude"); await h.sync();
  await h.pass(3600_000);
  assert.deepEqual([h.agent.status, h.live()], ["starting", ["s1"]]);
  await h.set("s1", { foreground: { pid: 6, name: "-zsh" } }); await h.pass(29_000);
  assert.deepEqual(h.live(), ["s1"], "a slow login shell may still be starting it");
  await h.pass(1000);
  assert.deepEqual(h.live(), ["s2"]);
});

test("what the secretary started ends with it, and never shows up as a person", async (t) => {
  for (const how of ["exit", "stop", "restart"]) {
    const h = setup(t); await h.up();
    const status = { app: "codex", state: "working" };
    h.add("c1", { parent: "s1", status }); h.add("c2", { parent: "s1", status, outlive: true });
    h.add("c3", { parent: "c1", status, outlive: true }); h.add("other", { status, labels: { "herdr.space": "sp1" } });
    let shown = [];
    const call = h.core.call;
    h.core.call = async (...a) => { const r = await call(...a); feedRaw(h.world, structuredClone([...h.terms.values()])); shown.push(...h.world.get().people.map((p) => p.address)); return r; };
    if (how === "exit") await h.set("s1", { state: "finished" }); else await h.agent[how]();
    assert.deepEqual([h.live(), [...new Set(shown)]], [how === "stop" ? ["other"] : ["other", "s2"], ["other"]], how);
  }
});

test("the secretary's record is removed: what it started is still known as its own, and ended", async (t) => {
  for (const how of ["exit", "stop"]) {
    const h = setup(t); await h.up();
    const status = { app: "codex", state: "working" };
    h.add("c1", { parent: "s1", status, outlive: true }); h.add("c2", { parent: "c1", status, outlive: true });
    await h.sync();
    h.terms.delete("s1"); h.terms.delete("c1");
    feedRaw(h.world, structuredClone([...h.terms.values()]));
    assert.deepEqual(h.world.get().people, [], how);
    if (how === "stop") await h.agent.stop(); else await h.sync();
    assert.deepEqual(h.live(), how === "stop" ? [] : ["s2"], how);
  }
});

test("a child that cannot be ended: stop says so, keeps the parent's record, and tries again", async (t) => {
  const h = setup(t); await h.up();
  h.add("c1", { parent: "s1", status: { app: "codex", state: "working" }, outlive: true }); await h.sync();
  h.fail["terminal.kill"] = (p) => { if (p.terminal === "c1") throw new Error("no"); };
  assert.equal(await h.agent.stop(), "failed");
  assert.deepEqual([h.live(), h.terms.get("s1")?.state, h.agent.error], [["c1"], "finished", "no"]);
  h.fail = {}; await h.pass(10_000);
  assert.deepEqual([h.live(), h.agent.status, h.terms.size], [[], "off", 0]);
});

test("an exit with a child that cannot be ended says why, and is tried again", async (t) => {
  const h = setup(t); await h.up();
  h.add("c1", { parent: "s1", outlive: true }); await h.sync();
  h.fail["terminal.kill"] = () => { throw new Error("no"); };
  await h.set("s1", { state: "finished" });
  assert.deepEqual([h.agent.status, h.agent.error, h.live()], ["failed", "no", ["c1"]]);
  h.fail = {}; await h.pass(10_000);
  assert.deepEqual([h.agent.status, h.live()], ["starting", ["s2"]]);
});

test("a kill that takes a moment is waited for", async (t) => {
  const h = setup(t); await h.up();
  const call = h.core.call; let slow = true;
  h.core.call = async (m, p) => {
    if (m !== "terminal.kill" || !slow) return call(m, p);
    h.calls.push([m, p]); h.timers.setTimeout(() => { h.terms.get(p.terminal).state = "finished"; }, 1000); slow = false; return {};
  };
  const done = h.agent.stop(); await flush(); await h.pass(1500);
  assert.equal(await done, "off");
  assert.deepEqual([h.live(), h.of("terminal.kill").length], [[], 1]);
});

test("stop while the core is away is kept until it is back; ensure cancels it", async (t) => {
  const down = () => { throw Object.assign(new Error("core connection is down"), { kind: "down" }); };
  const h = setup(t); await h.up();
  h.fail["terminal.list"] = down;
  assert.equal(await h.agent.stop(), "failed");
  await h.pass(25_000);
  assert.equal(h.of("terminal.list").length, 3);
  h.fail = {}; await h.pass(5000);
  assert.deepEqual([h.live(), h.agent.status, h.pending()], [[], "off", 0]);
  const o = setup(t); await o.up();
  o.fail["terminal.list"] = down; await o.agent.stop();
  o.fail = {}; await o.agent.ensure("claude"); await o.pass(60_000);
  assert.deepEqual([o.live(), o.agent.status, o.of("terminal.kill").length], [["s1"], "ready", 0]);
});

test("the office quits: no call and no timer is left", async (t) => {
  const h = setup(t); await h.up();
  const r = h.ask(() => null); await flush();
  h.calls.length = 0;
  h.agent.close(); await flush();
  await h.set("s1", { state: "finished" }); await h.agent.stop();
  assert.deepEqual([r.code, h.calls, h.pending()], ["gone", [], 0]);
});

// ---- a cleared session ----

test("a terminal from before the last clear is never reused; an unknown age counts as before", async (t) => {
  for (const [created_ms, reused] of [[4999, false], [5000, false], [undefined, false], [5001, true]]) {
    const h = setup(t, { freshSince: () => 5000 });
    h.mine("a1", "claude", { created_ms });
    await h.agent.ensure("claude");
    assert.deepEqual(h.live(), reused ? ["a1"] : ["s1"], String(created_ms));
  }
  const none = setup(t, { freshSince: () => 0 });
  none.mine("a1", "claude");
  await none.agent.ensure("claude");
  assert.deepEqual(none.live(), ["a1"], "nothing was ever cleared");
});

test("a terminal it started itself is reused whatever its age says; one overtaken by a clear is not remembered", async (t) => {
  let mine = null;
  const h = setup(t, { freshSince: () => 9e15, isOurs: (a) => a === mine, onStarted: (a) => { mine = a; } });
  await h.agent.ensure("claude");
  assert.equal(mine, "s1");
  await h.is("idle"); await h.agent.ensure("claude");
  assert.deepEqual(h.live(), ["s1"]);
  mine = null;
  let go; h.fail["terminal.run"] = () => new Promise((r) => { go = r; });
  const first = h.agent.restart("claude"); await flush();
  const off = h.agent.stop(), on = h.agent.ensure("claude"); h.fail = {}; go();
  await Promise.all([first, off, on]);
  assert.deepEqual([mine, h.live()], ["s3", ["s3"]]);
});

test("a start without an answer is found, also when the clock is behind the last clear", async (t) => {
  const h = setup(t, { freshSince: () => 9e15 });
  h.fail["terminal.run"] = (p) => { h.mine("late", "claude", { argv: p.argv, status: null, created_ms: 5 }); throw Object.assign(new Error("timed out"), { kind: "timeout" }); };
  await h.agent.ensure("claude");
  assert.deepEqual([h.live(), h.of("terminal.kill")], [["late"], []]);
});

test("a restart while the core is away is tried again every 10 s, and the old session gets no more work", async (t) => {
  const down = () => { throw Object.assign(new Error("core connection is down"), { kind: "down" }); };
  const h = setup(t); await h.up();
  h.fail["terminal.list"] = down;
  assert.equal(await h.agent.restart("claude"), "starting");
  assert.match(h.agent.error, /down/);
  const r = h.ask(() => ({ value: 1 })); await h.sync();
  await h.pass(20_000);
  assert.deepEqual([h.of("terminal.list").length, h.of("terminal.send"), h.live()], [3, [], ["s1"]]);
  h.fail = {}; await h.pass(10_000);
  assert.deepEqual(h.live(), ["s2"]);
  await h.is("idle");
  assert.deepEqual([h.agent.status, h.agent.error, h.of("terminal.send").map((p) => p.terminal), r.state], ["ready", null, ["s2"], "pending"]);
  h.agent.close();
});

test("a start while the core is away is tried again too; stop and close end the tries", async (t) => {
  const down = () => { throw Object.assign(new Error("core connection is down"), { kind: "down" }); };
  const h = setup(t); h.fail["terminal.run"] = down;
  assert.equal(await h.agent.ensure("claude"), "starting");
  h.fail = {}; await h.pass(10_000);
  assert.deepEqual(h.live(), ["s1"]);
  for (const end of ["stop", "close"]) {
    const o = setup(t); o.fail["terminal.run"] = down;
    await o.agent.ensure("claude"); o.fail = {}; await o.agent[end]();
    await o.pass(60_000);
    assert.deepEqual([o.live(), o.pending()], [[], 0], end);
  }
});

test("an old session that cannot be ended is shown, and ended as soon as it can be", async (t) => {
  for (const op of ["restart", "ensure"]) {
    const h = setup(t, op === "ensure" ? { freshSince: () => 5000 } : {});
    h.mine("a1", "claude"); h.fail["terminal.kill"] = () => { throw new Error("no"); };
    assert.deepEqual([await h.agent[op]("claude"), h.agent.error], ["failed", "no"], op);
    await h.pass(10_000);
    assert.deepEqual([h.agent.status, h.live()], ["failed", ["a1"]]);
    h.fail = {}; await h.pass(10_000);
    assert.deepEqual([h.agent.status, h.live()], ["starting", ["s1"]]);
  }
});

test("onEnded comes when the old terminal has ended and before the new one starts; if it fails nothing starts", async (t) => {
  let h, seen = [], broken = false;
  h = setup(t, { onEnded: () => { seen.push([h.live(), h.of("terminal.run").length]); if (broken) throw new Error("disk full"); } });
  await h.up();
  seen = [];
  await h.agent.restart("claude");
  assert.deepEqual([seen, h.live()], [[[[], 0]], ["s2"]]);
  await h.is("idle"); seen = [];
  await h.agent.ensure("claude");
  assert.deepEqual(seen, [], "not while it goes on with the same one");
  broken = true;
  assert.equal(await h.agent.restart("claude"), "failed");
  assert.deepEqual([h.agent.error, h.live()], ["disk full", []]);
  broken = false;
  await h.agent.ensure("claude");
  assert.deepEqual(h.live(), ["s3"]);
});

// ---- ask ----

test("ask waits while the agent is working, sends once, and resolves when the turn is over", async (t) => {
  const h = setup(t); await h.up(); await h.is("working");
  let file = null;
  const r = h.ask(() => file && { value: file });
  await h.pass(5000);
  assert.equal(h.of("terminal.send").length, 0);
  await h.is("idle", 1);
  assert.deepEqual(h.of("terminal.send"), [{ terminal: "s1", text: "do it" }]);
  await h.sync(); await h.is("working"); file = "x"; await h.sync();
  assert.equal(r.state, "pending", "not before the turn is over");
  await h.is("done", 2);
  assert.deepEqual([r.state, r.value, h.of("terminal.send").length], ["ok", "x", 1]);
});

test("ask: an agent that goes from done to done with a higher turn has finished one", async (t) => {
  const h = setup(t); await h.up("codex"); await h.is("done", 4);
  const r = h.ask(() => ({ value: 1 }));
  await h.sync(); await h.pass(1000);
  assert.equal(r.state, "pending");
  await h.is("done", 5);
  assert.equal(r.state, "ok");
});

test("ask sends errors back at most twice, then rejects with the last one", async (t) => {
  const h = setup(t); await h.up();
  let n = 0;
  const r = h.ask(() => (n < 0 ? { value: 1 } : { error: `bad ${n}` }), { file: "standup/a/items.json" });
  for (n = 1; n <= 3; n++) { await flush(); await h.is("working"); await h.is("idle", n); await h.pass(3000); }
  assert.deepEqual(h.of("terminal.send").map((p) => p.text), ["do it", fixPrompt("en", "standup/a/items.json", "bad 1"), fixPrompt("en", "standup/a/items.json", "bad 2")]);
  assert.deepEqual([r.state, r.code, r.detail], ["failed", "invalid", "bad 3"]);
});

test("ask: a turn that ends without the file is sent back too; a check that throws is an error", async (t) => {
  const h = setup(t); await h.up();
  let result = () => null;
  const r = h.ask(() => result());
  await h.is("working"); await h.is("idle", 1); await h.pass(2000);
  assert.equal(h.of("terminal.send").length, 1, "it may go on in a moment");
  await h.pass(1000);
  assert.equal(h.of("terminal.send")[1].text, fixPrompt("en", null, missingText("en")));
  result = () => { throw new Error("EIO"); };
  await h.is("working"); await h.is("idle", 2); await h.pass(3000);
  assert.match(h.of("terminal.send")[2].text, /EIO/);
  result = () => ({ value: 0 });
  await h.is("working"); await h.is("idle", 3);
  assert.deepEqual([r.state, r.value], ["ok", 0]);
});

test("ask stops at its limit, not counting the time an approval is waited for", async (t) => {
  const h = setup(t); await h.up();
  const r = h.ask(() => null, { limitMs: 10_000 });
  await h.is("working"); await h.pass(6000);
  await h.is("blocked", 1); await h.pass(3600_000);
  assert.equal(r.state, "pending");
  await h.is("working"); await h.pass(3999);
  assert.equal(r.state, "pending");
  await h.pass(1);
  assert.deepEqual([r.state, r.code], ["failed", "timeout"]);
});

test("ask: gone at once when the terminal goes, on stop and restart, and when there is none", async (t) => {
  for (const how of ["finished", "removed", "stop", "restart"]) {
    const h = setup(t); await h.up();
    const r = h.ask(() => null); await h.is("working");
    if (how === "finished") await h.set("s1", { state: "finished" });
    else if (how === "removed") { h.terms.delete("s1"); await h.sync(); } else { h.agent[how](); await flush(); }
    assert.equal(r.code, "gone", how);
  }
  await assert.rejects(setup(t).agent.ask("x", { check: () => null }), { code: "gone" });
});

test("ask right after a start waits for the agent; nothing is sent to a shell the agent left", async (t) => {
  const h = setup(t);
  h.agent.ensure("claude");
  const r = h.ask(() => ({ value: 1 }));
  await flush(); await h.sync();
  assert.equal(h.of("terminal.send").length, 0);
  await h.is("idle", 0);
  assert.equal(h.of("terminal.send").length, 1);
  await h.is("working"); await h.is("idle", 1);
  assert.equal(r.state, "ok");
  await h.set("s1", { status: null });
  assert.ok(h.world.get().secretary.person, "the world keeps the last status for a moment");
  h.ask(() => null); await h.pass(3000);
  assert.equal(h.of("terminal.send").length, 1);
});

test("ask: a refused text is sent again, one that got no answer is not", async (t) => {
  for (const [kind, sends] of [["blocked", 2], ["status_mismatch", 2], ["down", 1], ["timeout", 1], ["other", 1]]) {
    const h = setup(t); await h.up();
    h.fail["terminal.send"] = () => { throw Object.assign(new Error("x"), { kind }); };
    const r = h.ask(() => ({ value: 1 })); await flush();
    h.fail = {}; await h.pass(2000);
    assert.equal(h.of("terminal.send").length, sends, kind);
    await h.is("working"); await h.is("idle", 1);
    assert.equal(r.state, "ok", kind);
  }
});

test("ask: a text that never left the office is sent once the core is back", async (t) => {
  const h = setup(t); await h.up();
  h.fail["terminal.send"] = () => new CoreClient({ command: "none" }).call("terminal.send");   // not connected: the real client's own refusal
  const r = h.ask(() => ({ value: 1 })); await flush();
  h.fail = {}; await h.pass(2000);
  assert.equal(h.of("terminal.send").length, 2);
  await h.is("working"); await h.is("idle", 1);
  assert.equal(r.state, "ok");
});

test("ask: a dialog that refused the text stops the clock, and the text goes in after it", async (t) => {
  const h = setup(t); await h.up();
  h.fail["terminal.send"] = () => { throw Object.assign(new Error("x"), { kind: "blocked" }); };
  const r = h.ask(() => ({ value: 1 }), { limitMs: 10_000 }); await flush();
  await h.is("blocked"); h.fail = {}; await h.pass(3600_000);
  assert.deepEqual([r.state, h.of("terminal.send").length], ["pending", 1]);
  await h.is("idle"); assert.equal(h.of("terminal.send").length, 2);
  await h.is("working"); await h.is("idle", 1);
  assert.equal(r.state, "ok");
});

test("ask: a terminal the core no longer has is gone at once, and started again", async (t) => {
  for (const kind of ["finished", "not_found"]) {
    const h = setup(t); await h.up();
    h.fail["terminal.send"] = () => { h.terms.delete("s1"); throw Object.assign(new Error("x"), { kind }); };
    const r = h.ask(() => null); await flush();
    assert.deepEqual([r.code, h.live()], ["gone", ["s2"]], kind);
  }
});

test("ask: one limit for the whole task, corrections included", async (t) => {
  const h = setup(t); await h.up();
  const r = h.ask(() => ({ error: "bad" }), { limitMs: 10_000 });
  await h.is("working"); await h.pass(4000); await h.is("idle", 1); await h.pass(3000);
  assert.equal(h.of("terminal.send").length, 2);
  await h.is("working"); await h.pass(2999);
  assert.equal(r.state, "pending");
  await h.pass(1);
  assert.equal(r.code, "timeout");
});

test("ask right after an unawaited restart or change of type is for the new agent; one from before is gone", async (t) => {
  for (const [op, app] of [["restart", "claude"], ["ensure", "codex"]]) {
    const h = setup(t); await h.up();
    const old = h.ask(() => null); await h.is("working");
    h.agent[op](app); h.app = app;
    const r = h.ask(() => ({ value: 1 }));
    await flush();
    assert.deepEqual([old.code, r.state], ["gone", "pending"], op);
    await h.is("idle", 0); await h.is("working"); await h.is("idle", 1);
    assert.deepEqual([r.state, h.of("terminal.send").at(-1).terminal], ["ok", "s2"], op);
  }
  const h = setup(t);                                     // the start before it fails: not this task's
  h.fail["terminal.run"] = (p) => { if (p.argv.includes("claude")) throw new Error("no"); };
  h.agent.ensure("claude"); await Promise.resolve(); h.agent.ensure("codex");
  const r = h.ask(() => null); await flush();
  assert.deepEqual([r.state, h.agent.status], ["pending", "starting"]);
});

// ---- texts ----

test("texts: both languages name the files, the formats and the rules", () => {
  for (const lang of ["en", "zh"]) {
    for (const word of ["soul.md", "memory.md", "material.md", "items.json", "selection.json", "report.md", '"items"', '"room"', '"refs"', '"detail"', '"done"', '"open"']) assert.ok(jobText(lang).includes(word), `${lang} ${word}`);
    assert.ok(defaultSoul(lang).length > 0);
    assert.ok(listPrompt(lang, "id1").includes("standup/id1/material.md") && listPrompt(lang, "id1").includes("standup/id1/items.json"));
    for (const text of [listPrompt(lang, "id1"), jobText(lang)]) assert.match(text, lang === "zh" ? /至少.*"finished".*寒暄/s : /at least one.*"finished".*small talk/s);
    assert.ok(reportPrompt(lang, "id1").includes("standup/id1/selection.json") && reportPrompt(lang, "id1").includes("standup/id1/report.md"));
    assert.ok(fixPrompt(lang, "f.json", "why").includes("f.json") && fixPrompt(lang, "f.json", "why").includes("why"));
  }
  assert.notEqual(jobText("en"), jobText("zh"));
});

test("texts: one item for each piece of work, in the person's own words, in both languages", () => {
  assert.match(jobText("en"), /are one item[\s\S]*Never address the person as "you"/);
  assert.match(jobText("zh"), /合成一个条目[\s\S]*绝不用“你”称呼用户/);
  assert.match(jobText("en"), /starts with the project[\s\S]*Every bullet names its project/);
  assert.match(jobText("zh"), /以项目名开头[\s\S]*每条都要写明是哪个项目/);
  for (const [text, re] of [[listPrompt("en", "id1"), /start with the project's or product's name/], [listPrompt("zh", "id1"), /以项目或产品的名字开头/],
    [reportPrompt("en", "id1"), /each naming its project/], [reportPrompt("zh", "id1"), /每条都写明是哪个项目/]]) assert.match(text, re);
  // a secretary who is already running has read the old job text, so the prompts say it too
  assert.match(listPrompt("en", "id1"), /not for each turn or step.*all their records in refs.*never "you"/);
  assert.match(listPrompt("zh", "id1"), /不是一轮对话或一个步骤一个.*refs.*绝不用“你”/);
  assert.match(reportPrompt("en", "id1"), /One short bullet for each item.*never "you"/);
  assert.match(reportPrompt("zh", "id1"), /每个条目一条短要点.*绝不用“你”/);
});

test("texts: the list and the report follow the office's language, not the soul", () => {
  for (const f of [listPrompt, reportPrompt]) {
    assert.match(f("en", "id1"), /in English, the office's language, whatever language .*soul\.md/);
    assert.match(f("zh", "id1"), /用中文写，这是办公室设置的语言，不管.*soul\.md/);
  }
  assert.doesNotMatch(defaultSoul("en") + defaultSoul("zh"), /Language|English|语言|中文/);
  assert.match(jobText("en"), /`soul\.md` does not\s+change it/);
  assert.match(jobText("zh"), /`soul\.md` 不能改变它/);
});

test("texts: an item that goes on with a carried-over one has its id in refs, under the heading the material uses", () => {
  const carried = [{ id: "c1", status: "open", room: "r1", space: "azabu", title: "Rest", detail: "", refs: [] }];
  const heading = /^## (.+)$/m.exec(materialOf({ records: [], carried, dropped: [], agents: [], rooms: new Map() }).text)[1];
  for (const [lang, re] of [["en", /continues or finishes[^]*its id/], ["zh", /继续或完成[^]*id/]]) {
    const refs = jobText(lang).split("\n- `").find((x) => x.startsWith("refs`")).split("\n\n")[0];
    assert.ok(refs.includes(`"${heading}"`), `${lang}: ${heading}`);
    assert.match(refs, re);
  }
});
