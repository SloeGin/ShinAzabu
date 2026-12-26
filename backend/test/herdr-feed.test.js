import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { HerdrFeed } from "../src/sources/herdr/feed.js";
import { HerdrTerminals } from "../src/sources/herdr/terminals.js";

// ---- the feed ----

const live = (address, more = {}) => ({ address, state: "live", labels: {}, ...more });
const agent = (address, state = "working", more = {}) => live(address, { status: { app: "claude-code", msg: "", state }, ...more });
const feedOf = (...list) => { const cleared = [], f = new HerdrFeed({ onCleared: (a) => cleared.push(a) }); f.snapshot(list); return { f, cleared }; };

test("feed: a turn event's state (the turn's, e.g. done) never replaces the terminal's life state", () => {
  const { f } = feedOf(agent("t7"));
  const r = f.event({ type: "turn", terminal: "t7", seq: 3, data: { state: "done", turn: 33 } });
  assert.deepEqual([r.address, r.terminal.life, r.terminal.turn], ["t7", "live", 33]);
  assert.equal(f.raw.get("t7").state, "live");
});

test("feed: created, labels (the whole set), title, finished, restarted, lost, removed", () => {
  const { f } = feedOf();
  const at = (type, data) => f.event({ type, terminal: "t5", data })?.terminal;
  assert.equal(at("created", agent("t5", "idle", { labels: { "herdr.space": "s" } })).room, "s");
  assert.equal(at("labels", { labels: { display: "Zed", a: "1" } }).name, "Zed");
  assert.equal(at("labels", { labels: { b: "2" } }).name, "");
  assert.deepEqual(f.raw.get("t5").labels, { b: "2" });
  assert.equal(at("title", { title: "new" }).title, "new");
  assert.equal(at("finished", { exit_code: 0 }).life, "finished");
  assert.equal(at("restarted", {}).life, "live");
  assert.equal(at("lost", {}).life, "lost");
  assert.equal(at("removed", {}), null);
  assert.equal(f.raw.size, 0);
});

test("feed: events that say nothing", () => {
  const { f } = feedOf(agent("t7"));
  for (const e of [null, {}, { type: "bogus", terminal: "t7", data: { x: 1 } }, { type: "title", terminal: "nope", data: { title: "q" } }, { type: "created", terminal: "t8", data: {} }]) assert.equal(f.event(e), null);
  for (const data of [undefined, null, "oops", 5]) assert.equal(f.event({ type: "status", terminal: "t7", data }).terminal.reported.state, "working");
  assert.equal(f.raw.size, 1);
});

test("feed: a bare status object replaces the status, and is not merged into the terminal", () => {
  const { f } = feedOf(agent("t7"));
  f.event({ type: "status", terminal: "t7", data: { app: "claude-code", msg: "x", state: "done" } });
  assert.deepEqual(f.raw.get("t7"), agent("t7", "done", { status: { app: "claude-code", msg: "x", state: "done" } }));
  assert.equal(f.event({ type: "status", terminal: "t7", data: { status: null } }).terminal.reported, null);
});

test("feed: reconcile corrects what the events left wrong, and says whether it did", () => {
  const t7 = agent("t7", "working", { cwd: "/x", foreground: { cwd: "/x/proj" } });
  const { f } = feedOf({ ...t7, foreground: null, status: null });
  assert.equal(f.reconcile([t7]), true);
  assert.deepEqual([f.list()[0].foreground.cwd, f.list()[0].reported.state], ["/x/proj", "working"]);
  assert.equal(f.reconcile([{ ...t7 }]), false);
  assert.equal(f.reconcile([{ ...t7, records: { a1: { state: "working" } } }]), true, "a subagent started");
  assert.equal(f.list()[0].reported.subagents, 1);
  assert.equal(f.reconcile([]), true, "one gone from the list is dropped");
});

test("feed: a live agent's cleared status is told once, however it came", () => {
  const { f, cleared } = feedOf(agent("a"), agent("b"), agent("c"));
  f.event({ type: "status", terminal: "a", data: { status: null } });
  f.event({ type: "status", terminal: "a", data: { status: null } });
  f.event({ type: "finished", terminal: "b", data: { status: null } });
  f.reconcile([live("a"), live("c")]);
  assert.deepEqual(cleared, ["a", "c"]);
});

// ---- the connections ----

/** Timers by hand. */
function clock() {
  let now = 0, n = 0;
  const q = new Map(), add = (fn, ms, every) => { q.set(++n, { fn, at: now + ms, every }); return { id: n, unref() {} }; };
  const clear = (x) => q.delete(x?.id);
  return {
    setTimeout: (fn, ms) => add(fn, ms, 0), setInterval: (fn, ms) => add(fn, ms, ms), clearTimeout: clear, clearInterval: clear, size: () => q.size,
    async pass(ms) {
      const end = now + ms;
      for (;;) {
        await settled();
        const next = [...q].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        const [id, x] = next;
        now = x.at;
        if (x.every) x.at += x.every; else q.delete(id);
        x.fn();
      }
      now = end;
    },
  };
}
const settled = () => new Promise((r) => setTimeout(r, 1));

class Client extends EventEmitter {
  subscribed = 0; stopped = 0; failing = 0; list = [];
  async start() {}
  stop() { this.stopped++; }
  async subscribe() { this.subscribed++; if (this.failing-- > 0) throw new Error("no"); this.emit("snapshot", this.list); }
}
const never = new Promise(() => {});

async function connected({ answers = {}, list = [agent("t1")], before = () => {} } = {}) {
  const events = new Client(), docs = new Client(), local = new Client(), timers = clock(), calls = [], heard = [], logs = [];
  events.list = list;
  const all = { "machine.list": { machines: ["vps", "lab"].map((name) => ({ name, state: "connected" })) }, "terminal.list": { terminals: list }, "terminal.kill": {},
    "doc.get": (p) => ({ value: { spaces: [{ id: `s-${p.on ?? "here"}` }] }, version: 1 }), "doc.set": {}, ...answers };
  const rpc = { stop() {}, async call(method, params) { calls.push([method, params]); const a = all[method]; return typeof a === "function" ? a(params) : a; } };
  const t = new HerdrTerminals({ rpc, hc: "/bin/hc", clients: { events, docs, local }, timers, log: (...a) => logs.push(a.join(" ")), run: async () => ({ code: 0, stdout: "{}", stderr: "" }) });
  for (const what of ["terminals", "terminal", "rooms", "machines"]) t.on(what, (...a) => heard.push([what, ...a]));
  let ready = false;
  t.ready.then(() => { ready = true; });
  before({ events, docs, local });
  t.start();
  await settled(); await settled();
  return { t, events, docs, local, timers, calls, heard, logs, all, isReady: () => ready,
    asked: (method, on) => calls.filter(([m, p]) => m === method && (on === undefined || (p.on ?? null) === on)).length,
    told: (what, first) => heard.filter((h) => h[0] === what && (first === undefined || h[1] === first)) };
}

test("connection: the first state, as office records", async () => {
  const h = await connected();
  assert.deepEqual(h.told("terminals")[0][1].map((x) => [x.address, x.life]), [["t1", "live"]]);
  assert.deepEqual(h.told("rooms").map((r) => [r[1], r[2].map((x) => x.id), r[3]]).sort(), [[null, ["s-here"], 1], ["lab", ["lab/s-lab"], 1], ["vps", ["vps/s-vps"], 1]]);
  assert.deepEqual(h.told("machines")[0][1].map((m) => m.name), ["vps", "lab"]);
  h.t.stop();
  assert.equal(h.timers.size(), 0);
  assert.deepEqual([h.events, h.docs, h.local].map((c) => c.stopped), [1, 1, 1]);
});

test("connection: a machine that never answers holds back only itself", async () => {
  const h = await connected({ answers: { "doc.get": (p) => (p.on === "vps" ? never : { value: { spaces: [] }, version: 1 }) } });
  const before = h.told("rooms", "lab").length;
  h.events.emit("event", { type: "created", terminal: "lab/t9", data: live("lab/t9") });
  await h.timers.pass(11000);
  assert.ok(h.told("rooms", "lab").length > before);
  assert.equal(h.asked("doc.get", "vps"), 1, "no second request while the first is open");
  assert.equal(h.told("rooms", "vps").length, 0);
});

test("connection: a document that can't be read says nothing, so the last rooms stay", async () => {
  const h = await connected(), before = h.told("rooms").length;
  h.all["doc.get"] = () => { throw new Error("offline"); };
  h.docs.emit("event", { type: "doc", data: { name: "herdr-app" } });
  await h.timers.pass(6000);
  assert.equal(h.told("rooms").length, before);
});

test("connection: a changed herdr-app document is read again, another one is not", async () => {
  const h = await connected(), n = h.asked("doc.get", null);
  h.docs.emit("event", { type: "doc", data: { name: "else" } }); await settled();
  assert.equal(h.asked("doc.get", null), n);
  h.docs.emit("event", { type: "doc", data: { name: "herdr-app" } }); await settled();
  assert.equal(h.asked("doc.get", null), n + 1);
});

test("connection: back after a drop: the terminals and the local rooms at once, the machines by their 15 s timer", async () => {
  const h = await connected(), docs = h.asked("doc.get", null);
  // a client that reconnects subscribes by itself: a new snapshot, then up (client.js)
  for (const c of [h.events, h.docs, h.local]) c.emit("down");
  h.events.emit("snapshot", [agent("t2")]); h.docs.emit("snapshot", []);
  for (const c of [h.events, h.docs, h.local]) c.emit("up");
  await settled();
  assert.deepEqual(h.told("terminals").at(-1)[1].map((x) => x.address), ["t2"]);
  assert.equal(h.asked("doc.get", null), docs + 1);
  const machines = h.asked("machine.list");
  await h.timers.pass(15000);
  assert.equal(h.asked("machine.list"), machines + 1);
});

test("connection: missed events: one new subscription at a time, until it works", async () => {
  const h = await connected();
  h.events.failing = 2;
  h.events.emit("missed"); h.events.emit("missed");
  await h.timers.pass(5000);
  assert.equal(h.events.subscribed, 1 + 3);
});

test("connection: the first subscription is tried until it works", async () => {
  const h = await connected({ before: ({ events }) => { events.failing = 1; } });
  assert.equal(h.isReady(), false);
  await h.timers.pass(2000);
  assert.equal(h.isReady(), true);
});

test("connection: cleared statuses: the terminals are read again after 1.2 s and 3 s, once for several", async () => {
  const h = await connected({ list: [agent("t1"), agent("t2")] });
  for (const terminal of ["t1", "t2"]) h.events.emit("event", { type: "status", terminal, data: { status: null } });
  assert.equal(h.told("terminal").at(-1)[2].reported, null);
  await h.timers.pass(1100); assert.equal(h.asked("terminal.list"), 0);
  await h.timers.pass(200); assert.equal(h.asked("terminal.list"), 1);
  assert.equal(h.told("terminals").at(-1)[1][0].reported.state, "working");
  await h.timers.pass(1800); assert.equal(h.asked("terminal.list"), 2);
  assert.equal(h.told("terminals").length, 2, "the second list was no different");
});

test("connection: closing a room right after a terminal came up in it ends that one too", async () => {
  const h = await connected();
  h.events.emit("event", { type: "created", terminal: "t9", data: live("t9", { labels: { "herdr.space": "s-here" } }) });
  assert.deepEqual(await h.t.closeRoom("s-here"), { closed: 1 });
  assert.deepEqual(h.calls.find(([m]) => m === "terminal.kill")[1], { terminal: "t9" });
});

test("connection: ready needs the machines, the first terminals and the local rooms", async () => {
  for (const missing of ["machine.list", "doc.get", "events"]) {
    const h = await connected(missing === "events" ? { before: ({ events }) => { events.failing = 1e9; } } : { answers: { [missing]: () => never } });
    assert.equal(h.isReady(), false, missing);
  }
  assert.equal((await connected()).isReady(), true);
});

test("connection: a machine just added shows at once", async () => {
  const h = await connected(), n = h.asked("machine.list");
  await h.t.addMachine({ target: "box", name: null });
  await settled();
  assert.equal(h.asked("machine.list"), n + 1);
});
