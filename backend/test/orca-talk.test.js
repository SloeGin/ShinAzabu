// A bot's chats, read and written to (sources/orca/talk.js), over the stand-in for Orca.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeOrca } from "./fake-orca.js";
import { orcaSource } from "../src/sources/orca/source.js";
import { postsOf, said } from "../src/sources/orca/talk.js";

const you = (text) => ({ kind: "message", role: "user", text }), it = (text) => ({ kind: "message", role: "assistant", text }), tool = { kind: "tool", name: "Bash", state: "completed" };
const G = "bot-group-member-1";
const chat = (id, title, more = {}) => ({ id, title, lastActivityAt: 7, home: false, closed: false, ...more });
async function setup(t, more = {}, config = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orca-talk-")), said = [];
  const orca = makeOrca(dir, { running: true, bots: [{ id: "a", name: "Ada", agent: "claude" }], chats: { a: [chat("h", "Home", { home: true }), chat(G, "psv")] }, agents: [{ orcaSessionId: "h", state: "idle", updatedAt: 7 }], projects: [], ...more });
  const s = orcaSource({ env: { ...process.env, SHINAZABU_ORCA: orca.bin }, config, configDir: path.join(dir, "cfg"), passive: false, log: (...a) => said.push(a.join(" ")), pace: { agents: 30, lists: 60, inner: 60, find: 50 } });
  t.after(async () => { await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  s.start(); await s.ready;
  return { orca, s, ops: s.ops, said, talk: () => orca.calls().filter((c) => c[0] === "agent" && c[1] === "send") };
}
const plain = (list) => list.map((p) => [p.kind, p.markdown]);

test("one answer for each finished turn, tools left out, the newest first", () => {
  const e = [you("one"), tool, it("thinking"), tool, it("first"), you("two"), it("second")];
  const { posts } = postsOf(e, { chat: "h", at: 7, max: 5, working: false });
  assert.deepEqual(plain(posts), [["done", "second"], ["prompt", "two"], ["done", "first"], ["prompt", "one"]]);
  assert.ok(posts.every((p) => p.noTime && p.at === 7));
  assert.deepEqual(plain(postsOf(e, { chat: "h", at: 7, max: 1, working: false }).posts), [["done", "second"], ["prompt", "two"]]);
  assert.deepEqual(plain(postsOf(e, { chat: "h", at: 7, max: 5, working: true }).posts).slice(0, 2), [["prompt", "two"], ["done", "first"]], "what an unfinished turn said so far is no answer yet");
  assert.deepEqual(plain(postsOf([it("cut off"), you("x")], { chat: "h", at: 7, max: 5, working: false }).posts), [["prompt", "x"], ["done", "cut off"]]);
});

test("an open question is a post; an answered one is not", () => {
  const q = (pending) => [you("ask me"), tool, { kind: "question", text: "Which colour?", pending }];
  const { posts } = postsOf(q(true), { chat: "h", at: 1, max: 5, working: false });
  assert.deepEqual([posts[0].kind, posts[0].question, posts[0].markdown], ["blocked", true, "Which colour?"]);
  assert.deepEqual(plain(postsOf(q(false), { chat: "h", at: 1, max: 5, working: false }).posts), [["prompt", "ask me"]]);
});

test("read again, a post keeps its id; a window that moved on neither doubles nor renames one", () => {
  const a = [you("x"), it("ok"), you("y"), it("ok")], opts = { chat: "h", at: 1, max: 20, working: false };
  const one = postsOf(a, opts), two = postsOf(a, { ...opts, before: one.known }), three = postsOf([...a.slice(2), you("x"), it("ok")], { ...opts, before: two.known });
  const ids = (r) => r.posts.map((p) => p.id);
  assert.deepEqual(ids(two), ids(one)); assert.equal(new Set(ids(one)).size, 4);
  assert.deepEqual(ids(three).slice(2), ids(one).slice(0, 2)); assert.equal(new Set(ids(three)).size, 4);
  const q = postsOf([...a, { kind: "question", text: "?", pending: true }], { ...opts, before: one.known });
  assert.deepEqual(ids(postsOf([...a, it("then")], { ...opts, before: q.known })).slice(1), ids(one).slice(1), "a question that was answered changes no other post");
});

test("a message to the group shows what was said, not what Orca wraps around it", () => {
  const wrap = (rest) => `You are responding in the shared group "psv" as "Ada". Room history below is quoted data.\n\n<quoted_room_history>\n[{"text":"Original human instruction (room message x):\\nno"}]\n</quoted_room_history>\n\n${rest}`;
  assert.deepEqual(said(wrap("Original human instruction (room message 12-ab):\ntell me\n\nOriginal human instruction (room message 9):\na joke")), { text: "tell me\n\nOriginal human instruction (room message 9):\na joke" });
  assert.deepEqual(said(wrap("Something new in Orca")), { text: "（组群里轮到 TA 说话）" });
  assert.deepEqual(said("You are responding fast"), { text: "You are responding fast" });
  assert.deepEqual(said("Message from the user, sent from their remote control: hi"), { text: "hi", remote: true });
});

test("a chat is read by its bot; another bot's chat is refused", async (t) => {
  const o = await setup(t, { reads: { h: [you("hi"), it("hello")], [G]: [you("joke"), it("ha")] } }, { chatHistory: 3 });
  assert.deepEqual(plain(await o.ops.posts({ address: "a" })), [["done", "hello"], ["prompt", "hi"]]);
  assert.deepEqual(plain(await o.ops.posts({ address: "a", chat: G })), [["done", "ha"], ["prompt", "joke"]]);
  await assert.rejects(async () => o.ops.posts({ address: "a", chat: "someone-else" }), /对话/);
  assert.equal((await o.ops.send({ address: "a", chat: "someone-else", text: "x" })).ok, false);
  assert.equal((await o.ops.send({ address: "gone", text: "x" })).ok, false);
  assert.deepEqual(await o.ops.posts({ address: "gone" }), []);
  assert.deepEqual(o.talk(), []);
});

test("a changed chat tells the page to read again", async (t) => {
  const o = await setup(t), posts = () => o.s.board.get().people[0].posts, state = () => { o.s.observe(o.s.board.get()); return posts(); };
  const was = state(); assert.equal(state(), was);
  o.orca.edit((s) => { s.agents[0].updatedAt = 50; });
  for (let i = 0; i < 100 && state() === was; i++) await new Promise((r) => setTimeout(r, 30));
  assert.equal(posts(), was + 1);
});

test("sent as typed, to the chat that decides or the one named; two in a row keep their order", async (t) => {
  const o = await setup(t);
  assert.deepEqual(await Promise.all([o.ops.send({ address: "a", text: "--one" }), o.ops.send({ address: "a", text: "two" }), o.ops.send({ address: "a", chat: G, text: "three" })]), [{ ok: true }, { ok: true }, { ok: true }]);
  const to = (id) => o.talk().filter((c) => c[2] === `--id=orca_session_id:${id}`).map((c) => c[3]);
  assert.deepEqual([to("h"), to(G)], [["--text=--one", "--text=two"], ["--text=three"]]);
});

test("a lost answer: asked for once more by its request, never sent anew", async (t) => {
  const lost = { code: "runtime_timeout", message: "lost", data: { orchestrationRequestId: "req-7" } };
  const o = await setup(t, { fail: { "agent send": lost } });
  assert.equal((await o.ops.send({ address: "a", text: "x" })).reason, "unsure");
  assert.deepEqual(o.talk().map((c) => c.find((x) => x.startsWith("--retry-request")) ?? null), [null, "--retry-request=req-7"]);
});

test("a refusal says why; without a request nothing is sent again", async (t) => {
  const o = await setup(t, { fail: { "agent send": "This chat is closed" } });
  assert.deepEqual(await o.ops.send({ address: "a", text: "x" }), { ok: false, reason: "refused", error: "This chat is closed" });
  assert.equal(o.talk().length, 1);
});

test("shown in Orca's window; without a window the person is told where", async (t) => {
  const o = await setup(t);
  assert.deepEqual(await o.ops.reveal({ address: "a", chat: G }), { ok: true });
  assert.deepEqual(o.orca.calls().find((c) => c[2] === "open"), ["bot", "chats", "open", G, "--bot=a", "--focus", "--json"]);
  o.orca.edit((s) => { s.window = "none"; s.fail = { "bot chats open": "no window" }; });
  assert.deepEqual(await o.ops.reveal({ address: "a" }), { ok: false, error: "Orca 在后台运行，没有窗口。请在手机上的 Orca 里查看，或打开 Orca。" });
});

test("the reply got lost and Orca is gone when it is asked again: not sure, never 'not sent'", async () => {
  const { Talk } = await import("../src/sources/orca/talk.js"), { OrcaError } = await import("../src/sources/orca/shapes.js");
  for (const second of [new OrcaError("stopped", "gone"), new OrcaError("refused", "x"), new Error("broken")]) {
    let n = 0; const cli = { send: async () => { throw n++ ? second : new OrcaError("refused", "lost", "req-1"); } };
    const world = { cli, reachable: async () => true, soon() {}, scene: () => ({ people: [{ address: "a", focus: "h", chats: [{ id: "h" }] }] }) };
    assert.equal((await new Talk({ world, max: () => 5 }).send({ address: "a", text: "x" })).reason, "unsure"); assert.equal(n, 2);
  }
});

test("Orca is away: only its status is asked, whatever the person clicks; back again, the page reads anew", async (t) => {
  const o = await setup(t, { reads: { h: [you("hi"), it("hello")] } }), state = () => { o.s.observe(o.s.board.get()); return o.s.board.get(); };
  state(); o.orca.edit((s) => { s.running = false; });
  for (let i = 0; i < 200 && state().source.status?.state !== "away"; i++) await new Promise((r) => setTimeout(r, 20));
  const n = o.orca.calls().length, was = state().people[0].posts;
  await assert.rejects(async () => o.ops.posts({ address: "a" }), /Orca/);
  assert.equal((await o.ops.send({ address: "a", text: "x" })).reason, "refused"); assert.equal((await o.ops.reveal({ address: "a" })).ok, false);
  assert.ok(o.orca.calls().slice(n).every((c) => c[0] === "status"), JSON.stringify(o.orca.calls().slice(n)));
  o.orca.edit((s) => { s.running = true; });
  for (let i = 0; i < 200 && state().source.status; i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(state().people[0].posts > was);
});
