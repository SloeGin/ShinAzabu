// The office on Orca's bots, over a stand-in for Orca's command line (fake-orca.js).
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeOrca } from "./fake-orca.js";
import { orcaSource } from "../src/sources/orca/source.js";

export const until = async (f, what, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end;) { const x = await f(); if (x) return x; await new Promise((r) => setTimeout(r, 20)); } assert.fail(`never: ${what}`); };
const bot = (id, more = {}) => ({ id, name: id.toUpperCase(), agent: "claude", paused: false, specialty: null, chats: { count: 1, home: true }, ...more });
const chat = (id, title, more = {}) => ({ id, title, lastActivityAt: 1, lastAsked: null, lastSaid: null, home: false, closed: false, ...more });
const agent = (id, state, at) => ({ orcaSessionId: id, kind: "chat", agent: "claude", state, updatedAt: at });
const STATE = () => ({
  running: true, bots: [bot("a"), bot("b")], chats: { a: [chat("ha", "Home", { home: true })], b: [chat("hb", "Home", { home: true })] },
  agents: [agent("ha", "working", 5), agent("hb", "done", 3)], projects: [{ id: "p1", displayName: "Lasso" }, { id: "p2", displayName: "PSV" }],
  inner: { "bots.list": { bots: [{ id: "a", projectId: "p1" }] }, "bots.groups.list": { groups: [] } },
});
function setup(t, state = STATE(), { find, ...more } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orca-src-")), orca = makeOrca(dir, state), said = [];
  const source = orcaSource({ env: { ...process.env, SHINAZABU_ORCA: orca.bin }, config: {}, configDir: path.join(dir, "cfg"), passive: false, log: (...a) => said.push(a.join(" ")), onRecord() {}, onCalled() {}, hubClient: null, toast() {}, pace: { agents: 40, lists: 80, inner: 80, find: 40, inbox: 30 }, ...(find && { find }), ...more });
  t.after(async () => { await source.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  source.start();
  return { dir, orca, source, said, get: () => source.board.get(), who: (id) => source.board.get().people.find((p) => p.address === id) };
}

test("the first scene is whole: people, pods, no status", async (t) => {
  const o = setup(t);
  await o.source.ready;
  const w = o.get();
  assert.deepEqual(w.people.map((p) => [p.address, p.state, p.room]), [["a", "working", "orca:p1"], ["b", "idle", "orca:none"]], "what was done before the office first looked is no news");
  assert.equal(w.source.status, null); assert.deepEqual(w.groups, []);
  assert.deepEqual(o.orca.calls()[0], ["status", "--json"]);
});

test("Orca is not installed: said, and nothing runs; found later it goes on", async (t) => {
  let there = null; const o = setup(t, STATE(), { find: () => there });
  await o.source.ready;
  assert.equal(o.get().source.status.state, "missing"); assert.deepEqual(o.orca.calls(), []);
  there = o.orca.bin;
  await until(() => o.get().people.length === 2 && !o.get().source.status, "the bots");
});

test("Orca does not run: only its status is asked, until it does", async (t) => {
  const o = setup(t, { ...STATE(), running: false });
  await o.source.ready;
  assert.equal(o.get().source.status.state, "stopped");
  await until(() => o.orca.calls().length > 3, "asked again");
  assert.ok(o.orca.calls().every((c) => c[0] === "status"));
  o.orca.edit((s) => { s.running = true; });
  await until(() => o.get().people.length === 2 && !o.get().source.status, "the bots");
});

test("Orca goes away while the office is open: everybody stays, and it goes on by itself", async (t) => {
  const o = setup(t); await o.source.ready;
  o.orca.edit((s) => { s.running = false; });
  await until(() => o.get().source.status?.state === "away", "away");
  assert.equal(o.get().people.length, 2);
  o.orca.edit((s) => { s.running = true; s.agents[0] = agent("ha", "done", 9); });
  await until(() => !o.get().source.status && o.who("a").state === "done", "back");
});

test("a bot that is deleted leaves; one with another project changes its room and stays itself", async (t) => {
  const o = setup(t); await o.source.ready;
  o.orca.edit((s) => { s.bots = [{ ...s.bots[0], name: "New name" }]; s.inner["bots.list"].bots[0].projectId = "p2"; });
  await until(() => o.get().people.length === 1 && o.who("a").room === "orca:p2" && o.who("a").name === "New name", "the change");
});

test("an answer without its list keeps everybody; it is said once", async (t) => {
  const o = setup(t); await o.source.ready;
  o.orca.edit((s) => { s.answers = { bots: { something: "else" } }; s.agents[1] = agent("hb", "working", 8); });
  await until(() => o.who("b")?.state === "working", "the other questions go on");
  const n = o.said.length;
  await until(() => o.orca.calls().filter((c) => c[0] === "bot" && c[1] === "list").length > 6, "asked more");
  assert.equal(o.get().people.length, 2); assert.ok(n <= 1 && o.said.length <= 1, o.said.join("\n"));
});

test("since is when it began, not when Orca last heard of it", async (t) => {
  const o = setup(t); await o.source.ready;
  o.orca.edit((s) => { s.agents[0] = agent("ha", "working", 50); });
  await until(() => o.who("a").turn === 50, "the new time");
  assert.equal(o.who("a").since, 5);
});

test("nothing changed: nothing is published", async (t) => {
  const o = setup(t); await o.source.ready;
  await new Promise((r) => setTimeout(r, 250));
  let n = 0; o.source.board.on("change", () => n++);
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(n, 0);
});

test("any failure asks for the status first: an Orca that is gone is said to be away whatever its error was", async (t) => {
  const o = setup(t); await o.source.ready;
  o.orca.edit((s) => { s.running = false; s.fail = { "agent list": { code: "something_new", message: "x" }, "bot list": "garbage", "project list": { code: "something_new", message: "x" }, "bot chats": "garbage" }; });
  await until(() => o.get().source.status?.state === "away", "away", 3000); assert.equal(o.get().people.length, 2);
  const n = o.orca.calls().length; await new Promise((r) => setTimeout(r, 300)); assert.ok(o.orca.calls().slice(n).every((c) => c[0] === "status"));
});
