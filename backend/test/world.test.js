import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { World } from "../src/model/world.js";

const fx = (n) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const M = "10.0.0.20";
const ready = () => {
  const w = new World();
  w.setMachines([{ name: M, state: "connected" }]);
  w.setDoc("", fx("doc-local.json").value, 1);
  w.setDoc(M, fx("doc-remote.json").value, 1);
  w.applySnapshot(fx("core-snapshot.json"));
  return w;
};

test("change is coalesced (two events within 100 ms -> one change)", async () => {
  const w = ready();
  await sleep(150);
  let n = 0;
  w.on("change", () => n++);
  w.applyEvent({ type: "status", terminal: "t7", seq: 1, data: { status: { app: "claude-code", state: "blocked" } } });
  w.applyEvent({ type: "turn", terminal: "t7", seq: 2, data: { turn: 32 } });
  assert.equal(n, 0);
  await sleep(180);
  assert.equal(n, 1);
  const p = w.get().people.find((x) => x.address === "t7");
  assert.equal(p.state, "blocked");
  assert.equal(p.turn, 32);
});

test("a turn event's state (the turn's, e.g. done) never replaces the terminal's life state", () => {
  const w = ready();
  w.applyEvent({ type: "turn", terminal: "t7", seq: 3, data: { state: "done", turn: 33 } });
  const p = w.get().people.find((x) => x.address === "t7");
  assert.ok(p, "the agent is still there");
  assert.equal(p.turn, 33);
  assert.equal(w.terminals.get("t7").state, "live");
});

test("events: created, labels merge, finished, removed; unknown ignored", async () => {
  const w = ready();
  const sp = Object.keys(w.get().rooms).length; // rooms is an array; just ensure get works
  assert.ok(sp >= 0);
  const t = { address: "t50", state: "live", labels: { "herdr.space": w.get().rooms.find((r) => !r.machine).id }, status: { app: "x", state: "idle" }, turn: 0, status_ms: 5, title: "hi" };
  w.applyEvent({ type: "created", terminal: "t50", seq: 1, data: t });
  assert.ok(w.get().people.find((p) => p.address === "t50"));
  w.applyEvent({ type: "labels", terminal: "t50", seq: 2, data: { labels: { ...t.labels, display: "Zed" } } });
  assert.equal(w.get().people.find((p) => p.address === "t50").name, "Zed");
  // full label set replaces: removed keys disappear
  w.applyEvent({ type: "labels", terminal: "t50", seq: 2, data: { labels: { a: "1", b: "2", ...t.labels } } });
  w.applyEvent({ type: "labels", terminal: "t50", seq: 2, data: { labels: { b: "2", ...t.labels } } });
  assert.equal(w.terminals.get("t50").labels.a, undefined);
  assert.equal(w.terminals.get("t50").labels.b, "2");
  assert.equal(w.terminals.get("t50").labels.display, undefined);
  w.applyEvent({ type: "title", terminal: "t50", seq: 2, data: { title: "new" } });
  assert.equal(w.terminals.get("t50").title, "new");
  w.applyEvent({ type: "bogus", terminal: "t50", seq: 3, data: { x: 1 } });
  w.applyEvent({ type: "title", terminal: "nope", seq: 4, data: { title: "q" } });
  w.applyEvent({ type: "finished", terminal: "t50", seq: 5, data: { exit_code: 0, finished_ms: 1, reason: "exit", signal: null } });
  assert.ok(!w.get().people.find((p) => p.address === "t50"));
  w.applyEvent({ type: "removed", terminal: "t50", seq: 6, data: {} });
  w.applySnapshot([]);
  assert.equal(w.get().people.length, 0);
});

test("machine offline: rooms kept, setters stored, activity/inbox/forwards in state", () => {
  const w = ready();
  w.setMachines([{ name: M, state: "unreachable" }]);
  const s = w.get();
  assert.ok(s.rooms.filter((r) => r.machine === M).every((r) => !r.online));
  w.setActivity("t7", "reading");
  w.setInbox([{ id: 1 }]);
  w.setForwards({ a: 1 });
  const g = w.get();
  assert.equal(g.people.find((p) => p.address === "t7").activity, "reading");
  assert.deepEqual(g.inbox, [{ id: 1 }]);
  assert.deepEqual(g.forwards, { a: 1 });
  assert.deepEqual(g.machines, [{ name: M, state: "unreachable" }]);
  assert.equal(g.docVersions[M], 1);
});

test("a status event whose data is the bare status object replaces status (not merged into the terminal)", () => {
  const w = new World();
  w.applySnapshot([{ address: "t7", state: "live", status: { app: "claude-code", msg: "", state: "working" }, turn: 3 }]);
  w.applyEvent({ type: "status", terminal: "t7", seq: 1, data: { app: "claude-code", msg: "x", state: "done" } });
  const t = w.terminals.get("t7");
  assert.deepEqual(t.status, { app: "claude-code", msg: "x", state: "done" });
  assert.equal(t.state, "live");
  assert.equal("app" in t, false);
  w.applyEvent({ type: "status", terminal: "t7", seq: 2, data: { status: null } });
  assert.equal(w.terminals.get("t7").status, null);
});

test("status events with missing or non-object data do not throw", () => {
  const w = new World();
  w.applySnapshot([{ address: "t7", state: "live", status: { app: "a", state: "idle" } }]);
  for (const data of [undefined, null, "oops", 5]) w.applyEvent({ type: "status", terminal: "t7", seq: 1, data });
  assert.deepEqual(w.terminals.get("t7").status, { app: "a", state: "idle" });
});

test("reconcile: a terminal the events left wrong is corrected from terminal.list; no change → not dirty", async () => {
  const { World } = await import("../src/model/world.js");
  const w = new World();
  const t7 = { address: "t7", state: "live", cwd: "/Users/x", foreground: { cwd: "/Users/x/proj" }, labels: { "herdr.space": "sp1" }, status: { state: "working", app: "claude-code" } };
  w.applySnapshot([{ ...t7, foreground: null, status: null }]);   // stale: no foreground, status lost
  let changes = 0; w.on("change", () => changes++);
  await new Promise((r) => setTimeout(r, 150)); changes = 0;
  assert.equal(w.reconcile([t7]), true);
  assert.deepEqual(w.terminals.get("t7").foreground, { cwd: "/Users/x/proj" });
  assert.equal(w.terminals.get("t7").status.state, "working");
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(changes, 1);
  assert.equal(w.reconcile([{ ...t7 }]), false, "same content: nothing redrawn");
  const helped = { ...t7, records: { a1: { state: "working" } } };
  assert.equal(w.reconcile([helped]), true, "a subagent started");
  assert.equal(w.terminals.get("t7").records, helped.records);
  assert.equal(w.reconcile([]), true, "a terminal gone from the list is dropped");
});

test("a status that clears for a moment (the shell briefly in the foreground) keeps the agent; past the grace it is a shell", async () => {
  let t = 1000;
  const w = new World({ now: () => t, statusGraceMs: 4000 });
  w.setMachines([{ name: M, state: "connected" }]);
  w.setDoc("", fx("doc-local.json").value, 1);
  w.setDoc(M, fx("doc-remote.json").value, 1);
  w.applySnapshot(fx("core-snapshot.json"));
  const cleared = [];
  w.on("status-cleared", (a) => cleared.push(a));
  const isAgent = () => w.get().people.some((x) => x.address === "t7");
  assert.ok(isAgent());
  w.applyEvent({ type: "status", terminal: "t7", seq: 1, data: { status: null } });
  assert.deepEqual(cleared, ["t7"], "the clear is announced (main re-reads the core)");
  assert.ok(isAgent(), "still an agent right after the clear");
  assert.ok(!w.get().shells.some((s) => s.address === "t7"));
  // the core reports it again (here through a re-read): nothing ever changed for the people
  t += 1500;
  const back = fx("core-snapshot.json").find((x) => x.address === "t7");
  w.reconcile(fx("core-snapshot.json"));
  assert.ok(isAgent());
  assert.equal(w.get().people.find((x) => x.address === "t7").state, back.status.state);
  // a clear that lasts: an agent for the grace, then a shell
  w.applyEvent({ type: "status", terminal: "t7", seq: 2, data: { status: null } });
  t += 3999; assert.ok(isAgent());
  t += 2; assert.ok(!isAgent(), "past the grace: no longer an agent");
  const left = () => w.get().shells.find((s) => s.address === "t7");
  assert.equal(left().embedded, false, "held back until the core confirms the agent left");
  w.applyEvent({ type: "labels", terminal: "t7", seq: 3, data: { labels: { ...w.terminals.get("t7").labels, "shinazabu.embedded": "1" } } });
  assert.equal(left().embedded, true);
  await sleep(150);
});

test("get() includes mods", async () => {
  const w = new World();
  assert.deepEqual(w.get().mods, []);
  let changes = 0;
  w.on("change", () => changes++);
  w.setMods([{ id: "alpha", status: "running" }]);
  assert.deepEqual(w.get().mods, [{ id: "alpha", status: "running" }]);
  await sleep(150);
  assert.equal(changes, 1);
});
