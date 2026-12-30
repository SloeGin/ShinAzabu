// What a Claude bot asks, told by its hook through the hub, on the bot that asks (sources/orca).
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeOrca } from "./fake-orca.js";
import { orcaSource } from "../src/sources/orca/source.js";

const until = async (f, what, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end;) { const x = await f(); if (x) return x; await new Promise((r) => setTimeout(r, 20)); } assert.fail(`never: ${what}`); };
const G = "bot-group-member-1";
const ASK = (id, chat, more = {}) => ({ id, at: "office", kind: "approval", app: "claude-code", tool: "Bash", origin: { terminal: null, chat, pid: 5, cwd: "/w", session: "s" }, runs: [{ label: "command", text: `run ${id}` }], says: "", more: [], rules: [], cut: false, choices: ["allow", "deny"], questions: [], until: 9e15, ...more });
const Q = (id, chat, more = {}) => ASK(id, chat, { kind: "question", runs: [], questions: [{ header: "", question: "Which colour?", multi: false, freeText: true, options: [{ label: "Red", description: "" }] }], ...more });
class Client extends EventEmitter { released = []; confirmed = []; answers = []; taken = []; release(id) { this.released.push(id); } confirm(id) { this.confirmed.push(id); } take(id) { this.taken.push(id); } async answer(id, a) { this.answers.push([id, a]); return { ok: true }; } }
async function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orca-asks-")), hub = new Client(), called = [];
  const orca = makeOrca(dir, { running: true, bots: [{ id: "a", name: "Ada", agent: "claude" }, { id: "b", name: "Bo", agent: "codex" }], projects: [], agents: [{ orcaSessionId: "h", state: "working", updatedAt: 7 }, { orcaSessionId: "hb", state: "blocked", updatedAt: 7 }],
    chats: { a: [{ id: "h", title: "Home", home: true, lastActivityAt: 7 }, { id: G, title: "psv", lastActivityAt: 3 }], b: [{ id: "hb", title: "Home", home: true, lastActivityAt: 7 }] } });
  const s = orcaSource({ env: { ...process.env, SHINAZABU_ORCA: orca.bin }, config: {}, configDir: path.join(dir, "cfg"), passive: false, log() {}, hubClient: hub, onCalled: (a) => called.push(a), pace: { agents: 30, lists: 60, inner: 60, find: 50, inbox: 25 } });
  t.after(async () => { await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  s.start(); await s.ready;
  const who = (id) => s.board.get().people.find((p) => p.address === id), entry = (id) => s.board.get().inbox.find((e) => e.address === id);
  return { orca, s, ops: s.ops, hub, called, who, entry };
}

test("an ask in a chat makes its bot wait there, is shown whole, and is answered", async (t) => {
  const o = await setup(t);
  o.hub.emit("asks", [ASK("1", G)]);
  const e = await until(() => o.entry("a"), "the entry");
  assert.deepEqual([e.askId, e.readable, e.question, e.ask.id], ["1", true, "run 1", "1"]);
  assert.deepEqual([o.who("a").state, o.who("a").focus, o.who("a").at], ["blocked", G, "title:psv"], "it asks in the group, so that is where it is");
  o.ops.ask_shown({ ids: ["1"] }); assert.deepEqual(o.hub.confirmed, ["1"]);
  assert.deepEqual(await o.ops.ask_answer({ address: "b", id: "1", answer: { choice: "allow" } }), { ok: false, reason: "gone" });
  assert.deepEqual(await o.ops.ask_answer({ address: "a", id: "1", answer: { choice: "allow" } }), { ok: true });
  o.hub.emit("asks", []);
  await until(() => !o.entry("a") && o.who("a").state === "working", "back to work");
});

test("who is no bot here is let go at once: another program of a terminal, an ordinary Orca chat, an older hub", async (t) => {
  const o = await setup(t);
  o.hub.emit("asks", [ASK("1", null, { origin: { terminal: "t1", chat: null, pid: 5 } }), ASK("2", "some-chat"), ASK("3", undefined)]);
  await until(() => o.hub.released.length === 3, "all three");
  assert.equal(o.entry("a"), undefined);
});

test("a chat that began a moment ago is found", async (t) => {
  const o = await setup(t);
  o.orca.edit((s) => { s.chats.a.push({ id: "new", title: "New", lastActivityAt: 9 }); });
  o.hub.emit("asks", [ASK("1", "new")]);
  await until(() => o.entry("a")?.askId === "1", "the entry");
  assert.deepEqual(o.hub.released, []);
});

test("at the remote it says so; given back the person is called", async (t) => {
  const o = await setup(t);
  o.hub.emit("asks", [Q("1", "h", { at: "remote" })]);
  await until(() => o.entry("a")?.remote, "the remote");
  assert.equal(o.who("a").state, "blocked");
  o.ops.ask_here({ address: "a" }); assert.deepEqual(o.hub.taken, ["1"]);
  o.hub.emit("asks", [Q("2", "h", { at: "remote" })]); await until(() => o.entry("a")?.remote, "another");
  o.hub.emit("asks", [Q("2", "h", { at: "office" })]);
  await until(() => o.called.includes("a"), "the call");
});

test("a question given to Orca's own dialog stands there until the bot goes on", async (t) => {
  const o = await setup(t);
  o.hub.emit("asks", [Q("1", "h")]); await until(() => o.entry("a"), "the entry");
  o.ops.ask_release({ address: "a", id: "1" }); o.hub.emit("asks", []);
  o.orca.edit((s) => { s.agents[0].state = "blocked"; });
  await until(() => o.entry("a")?.terminal, "in Orca");
  await new Promise((r) => setTimeout(r, 150));
  o.orca.edit((s) => { s.agents[0].state = "working"; });
  await until(() => !o.entry("a") && o.who("a").state === "working", "it went on");
});

test("a bot that waits without telling us is in the inbox, to be answered in Orca", async (t) => {
  const o = await setup(t), e = await until(() => o.entry("b"), "the entry");
  assert.deepEqual([e.kind, e.readable, e.askId, e.options], ["ask", false, null, []]);
});

test("another chat of the bot goes on: what this one asks stays", async (t) => {
  const { HubAsks } = await import("../src/services/hub-asks.js"), hub = new Client(); let now = 0; const st = { h: "blocked", [G]: "blocked" };
  const asks = new HubAsks({ client: hub, now: () => now, people: { whose: async () => "a", state: (_a, ask) => st[ask.origin.chat] } });
  hub.emit("asks", [ASK("1", "h"), ASK("2", G)]); await until(() => asks.of("a").length === 2, "both");
  asks.seen("a"); st[G] = "working"; asks.seen("a"); now = 60000; asks.seen("a");
  assert.deepEqual(hub.released, ["2"]);
  const o = await setup(t); o.orca.edit((s) => { s.agents = [{ orcaSessionId: "h", state: "waiting", updatedAt: 7 }, { orcaSessionId: G, state: "working", updatedAt: 8 }]; });
  const { BotWorld } = await import("../src/sources/orca/world.js"); assert.equal(typeof BotWorld.prototype.state, "function");
  await until(() => o.s.board.state("a", "h") === "blocked" && o.s.board.state("a", G) === "working", "each chat's own state");
});
