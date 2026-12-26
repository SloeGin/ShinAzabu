import { test } from "node:test";
import assert from "node:assert/strict";
import { overHerdr } from "./over-herdr.js";
import { ScreenAgents } from "../src/services/screen-agents.js";
import { Leftovers, CONFIRM_MS } from "../src/services/leftover.js";

// a fake core: terminal.list returns `listed`, terminal.label is recorded
function harness(listed = []) {
  const calls = [], q = new Map();
  let id = 0;
  const core = {
    listed,
    call: async (method, params) => { calls.push([method, params]); return method === "terminal.list" ? { terminals: core.listed } : {}; },
  };
  const timers = { setTimeout: (fn) => { const k = ++id; q.set(k, fn); return k; }, clearTimeout: (k) => q.delete(k) };
  const l = new Leftovers({ terminals: overHerdr(core), agents: new ScreenAgents({ terminals: null }), timers });
  const fire = async () => { for (const [k, fn] of [...q]) { q.delete(k); fn(); } await l.idle(); };
  return { core, calls, l, fire, pending: () => q.size };
}
const agent = (address, room = "sp1") => ({ address, room, tab: "tb1", state: "idle" });
const shell = (address, embedded = false, room = "sp1") => ({ address, room, tab: "tb1", title: "", embedded });
const st = (people, shells) => ({ people, shells });
const term = (address, { status = null, embedded = false } = {}) => ({ address, state: "live", status, labels: { "herdr.space": "sp1", ...(embedded ? { "shinazabu.embedded": "1" } : {}) } });
const labels = (calls) => calls.filter(([m]) => m === "terminal.label");

test("an agent that exits into its shell is labelled an office terminal once the core confirms it", async () => {
  const h = harness([term("t1")]);
  h.l.observe(st([agent("t1")], []));
  h.l.observe(st([], [shell("t1")]));
  assert.equal(labels(h.calls).length, 0, "not at once");
  await h.fire();
  assert.deepEqual(labels(h.calls), [["terminal.label", { terminal: "t1", labels: { "shinazabu.embedded": "1" } }]]);
});

test("a status that only blinked off (the agent is back before the confirm) is never labelled", async () => {
  const h = harness([term("t1", { status: { app: "claude-code", state: "done" } })]);
  h.l.observe(st([agent("t1")], []));
  h.l.observe(st([], [shell("t1")]));
  h.l.observe(st([agent("t1")], []));                     // back: the confirm is cancelled
  assert.equal(h.pending(), 0);
  h.l.observe(st([], [shell("t1")]));                     // blinks again; the core already has its status back
  await h.fire();
  assert.equal(labels(h.calls).length, 0);
});

test("remote addresses keep their machine prefix", async () => {
  const h = harness([{ ...term("vps/t7"), labels: { "herdr.space": "sp2" } }]);
  h.l.observe(st([agent("vps/t7", "vps/sp2")], []));
  h.l.observe(st([], [shell("vps/t7", false, "vps/sp2")]));
  await h.fire();
  assert.equal(labels(h.calls)[0][1].terminal, "vps/t7");
});

test("plain shells, already-embedded shells and the startup snapshot are left alone", async () => {
  const h = harness([term("t2"), term("t3", { embedded: true })]);
  h.l.observe(st([], [shell("t2"), shell("t3", true)]));    // never agents here
  h.l.observe(st([agent("t4")], [shell("t2"), shell("t3", true)]));
  h.l.observe(st([], [shell("t3", true)]));                 // t4 went away entirely
  await h.fire();
  assert.equal(labels(h.calls).length, 0);
});

test("one confirm per shell while it waits; a failed call is logged and does not throw", async () => {
  const h = harness([term("t1")]);
  h.l.observe(st([agent("t1")], []));
  h.l.observe(st([], [shell("t1")]));
  h.l.observe(st([], [shell("t1")]));
  assert.equal(h.pending(), 1);
  const logs = [];
  h.l.log = (m) => logs.push(m);
  h.core.call = async () => { throw new Error("nope"); };
  await h.fire();
  assert.match(logs[0], /t1.*nope/);
  assert.ok(CONFIRM_MS >= 5000, "longer than the world's status grace");
});

test("the secretary's shell never becomes an office terminal", async () => {
  const t = term("t1");
  t.labels["shinazabu.secretary"] = "k1";
  const h = harness([t]);
  h.l.observe(st([agent("t1")], []));
  h.l.observe(st([], [shell("t1")]));
  await h.fire();
  assert.equal(labels(h.calls).length, 0);
});
