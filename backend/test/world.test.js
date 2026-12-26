import { test } from "node:test";
import assert from "node:assert/strict";
import { feedDoc, feedEvent, feedRaw, feedReread, newWorld } from "./over-herdr.js";
import fs from "node:fs";
import { toTerminal } from "../src/sources/herdr/records.js";
import { agentsIn } from "../src/model/world.js";

const fx = (n) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const M = "10.0.0.20";
const ready = () => {
  const w = newWorld();
  w.setMachines([{ name: M, state: "connected" }]);
  feedDoc(w, "", fx("doc-local.json").value, 1);
  feedDoc(w, M, fx("doc-remote.json").value, 1);
  feedRaw(w, fx("core-snapshot.json"));
  return w;
};

test("change is coalesced (two events within 100 ms -> one change)", async () => {
  const w = ready();
  await sleep(150);
  let n = 0;
  w.on("change", () => n++);
  feedEvent(w, { type: "status", terminal: "t7", seq: 1, data: { status: { app: "claude-code", state: "blocked" } } });
  feedEvent(w, { type: "turn", terminal: "t7", seq: 2, data: { turn: 32 } });
  assert.equal(n, 0);
  await sleep(180);
  assert.equal(n, 1);
  const p = w.get().people.find((x) => x.address === "t7");
  assert.equal(p.state, "blocked");
  assert.equal(p.turn, 32);
});

test("a turn event's state (the turn's, e.g. done) never replaces the terminal's life state", () => {
  const w = ready();
  feedEvent(w, { type: "turn", terminal: "t7", seq: 3, data: { state: "done", turn: 33 } });
  const p = w.get().people.find((x) => x.address === "t7");
  assert.ok(p, "the agent is still there");
  assert.equal(p.turn, 33);
  assert.equal(w.terminals.get("t7").life, "live");
});

test("a terminal that comes, changes, ends and goes", () => {
  const w = ready(), room = w.get().rooms.find((r) => !r.machine).id, person = () => w.get().people.find((p) => p.address === "t50");
  const t = toTerminal({ address: "t50", state: "live", labels: { "herdr.space": room }, status: { app: "x", state: "idle" }, status_ms: 5, title: "hi" });
  w.setTerminal("t50", t);
  assert.deepEqual([person().name, person().since], ["hi", 5]);
  w.setTerminal("t50", { ...t, name: "Zed" });
  assert.equal(person().name, "Zed");
  w.setTerminal("t50", { ...t, life: "finished" });
  assert.equal(person(), undefined);
  w.setTerminal("t50", null);
  assert.deepEqual([w.terminals.has("t50"), w.statusOf("t50")], [false, null]);
  w.setTerminals([]);
  assert.equal(w.get().people.length, 0);
});

test("rooms: an answer without a list has arrived but is not listed", () => {
  const w = newWorld();
  assert.deepEqual([w.roomsArrived("vps"), w.roomsListed("vps")], [false, false]);
  w.setRooms("vps", null, 0);
  assert.deepEqual([w.roomsArrived("vps"), w.roomsListed("vps")], [true, false]);
  w.setRooms("vps", [], 1);
  assert.deepEqual([w.roomsArrived("vps"), w.roomsListed("vps")], [true, true]);
});

test("a cleared status: the rooms keep it for the grace, statusOf does not", () => {
  const w = newWorld(), t = toTerminal({ address: "t1", state: "live", status: { app: "codex", state: "done" }, labels: { "herdr.space": "s" } });
  w.setTerminal("t1", t); w.setTerminal("t1", { ...t, reported: null });
  assert.equal(w.get().people.length, 1);
  assert.equal(w.statusOf("t1"), null);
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

test("a re-read that brings nothing new redraws nothing; one that does, once", async () => {
  const w = newWorld();
  const t7 = { address: "t7", state: "live", labels: { "herdr.space": "sp1" }, status: { state: "working", app: "claude-code" } };
  feedRaw(w, [{ ...t7, status: null }]);
  let changes = 0; w.on("change", () => changes++);
  await sleep(150); changes = 0;
  feedReread(w, [t7]);
  assert.equal(w.statusOf("t7").state, "working");
  await sleep(150);
  assert.equal(changes, 1);
  feedReread(w, [{ ...t7 }]);
  await sleep(150);
  assert.equal(changes, 1);
});

test("a status that clears for a moment (the shell briefly in the foreground) keeps the agent; past the grace it is a shell", async () => {
  let t = 1000;
  const w = newWorld({ now: () => t, statusGraceMs: 4000 });
  w.setMachines([{ name: M, state: "connected" }]);
  feedDoc(w, "", fx("doc-local.json").value, 1);
  feedDoc(w, M, fx("doc-remote.json").value, 1);
  feedRaw(w, fx("core-snapshot.json"));
  const isAgent = () => w.get().people.some((x) => x.address === "t7");
  assert.ok(isAgent());
  feedEvent(w, { type: "status", terminal: "t7", seq: 1, data: { status: null } });
  assert.ok(isAgent(), "still an agent right after the clear");
  assert.ok(!w.get().shells.some((s) => s.address === "t7"));
  // the core reports it again (here through a re-read): nothing ever changed for the people
  t += 1500;
  const back = fx("core-snapshot.json").find((x) => x.address === "t7");
  feedReread(w, fx("core-snapshot.json"));
  assert.ok(isAgent());
  assert.equal(w.get().people.find((x) => x.address === "t7").state, back.status.state);
  // a clear that lasts: an agent for the grace, then a shell
  feedEvent(w, { type: "status", terminal: "t7", seq: 2, data: { status: null } });
  t += 3999; assert.ok(isAgent());
  t += 2; assert.ok(!isAgent(), "past the grace: no longer an agent");
  const left = () => w.get().shells.find((s) => s.address === "t7");
  assert.equal(left().embedded, false, "held back until the core confirms the agent left");
  w.setTerminal("t7", { ...w.terminals.get("t7"), marks: { embedded: true } });
  assert.equal(left().embedded, true);
  await sleep(150);
});

test("get() includes mods", async () => {
  const w = newWorld();
  assert.deepEqual(w.get().mods, []);
  let changes = 0;
  w.on("change", () => changes++);
  w.setMods([{ id: "alpha", status: "running" }]);
  assert.deepEqual(w.get().mods, [{ id: "alpha", status: "running" }]);
  await sleep(150);
  assert.equal(changes, 1);
});

const SEC = { address: "s1", state: "live", labels: { "shinazabu.secretary": "k1" }, status: { app: "claude-code", state: "working" }, turn: 1, status_ms: 1, title: "x", foreground: { pid: 9 } };
const OFF = { enabled: false, app: null, spaces: {}, status: "off", error: null, person: null, standup: null };

test("secretary: off before anything is set; the person carries activity, posts and model as people do", () => {
  const w = ready();
  assert.deepEqual(w.get().secretary, OFF);
  assert.deepEqual(agentsIn(w.get()), w.get().people);
  feedEvent(w, { type: "created", terminal: "s1", data: SEC });
  assert.equal(w.get().secretary.person, null, "no key yet: not known to be this office's");
  w.setSecretaryKey("k1");
  w.setActivity("s1", "reading"); w.setPostsVersion("s1", 3); w.setModel("s1", { model: "Opus 5.6", effort: "High" });
  const { person } = w.get().secretary;
  assert.deepEqual([person.name, person.kind, person.activity, person.posts, person.model, person.effort], ["Secretary", "secretary", "reading", 3, "Opus 5.6", "High"]);
  assert.ok(!w.get().people.some((p) => p.address === "s1"));
  assert.deepEqual(agentsIn(w.get()).at(-1), person);
  assert.deepEqual(agentsIn(undefined), []);
});

test("secretary: setSecretary replaces what is published; the person always comes from the terminals", async () => {
  const w = ready();
  w.setSecretaryKey("k1");
  feedEvent(w, { type: "created", terminal: "s1", data: SEC });
  await sleep(150);
  let got = null;
  w.on("change", (s) => (got = s));
  const info = { enabled: true, app: "claude", spaces: { a: 5 }, status: "ready", error: null, person: { address: "fake" }, standup: null };
  w.setSecretary(info);
  info.spaces.b = 6;   // the caller's object goes on being edited: what was published stays
  await sleep(180);
  assert.equal(got.secretary.person.address, "s1");
  assert.deepEqual([got.secretary.enabled, got.secretary.status, got.secretary.spaces], [true, "ready", { a: 5 }]);
  feedEvent(w, { type: "removed", terminal: "s1", data: {} });
  assert.equal(w.get().secretary.person, null);
  w.setSecretary({ enabled: false, app: null, spaces: {}, status: "off", error: null, standup: null });
  assert.deepEqual(w.get().secretary, OFF);
});

test("secretary: a status blink keeps it, as it keeps anyone", () => {
  const w = ready();
  w.setSecretaryKey("k1");
  feedEvent(w, { type: "created", terminal: "s1", data: SEC });
  feedEvent(w, { type: "status", terminal: "s1", data: { status: null } });
  assert.equal(w.get().secretary.person?.address, "s1");
});
