import "./zh.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { World } from "../src/model/world.js";
import { Conversations } from "../src/services/conversation.js";

const b64 = (s) => Buffer.from(s).toString("base64");
const mkWorld = (list) => { const w = new World(); w.applySnapshot(list); return w; };
const T = (address, app, state, extra = {}) => ({ address, status: { app, state }, state: "live", turn: 5, labels: {}, foreground: { pid: 4242 }, ...extra });
const stubCore = (handlers) => {
  const calls = [];
  return { calls, async call(method, params) { calls.push({ method, params }); const h = handlers[method]; if (!h) throw new Error("no " + method); return typeof h === "function" ? h(params) : h; } };
};
const jsonl = [
  JSON.stringify({ type: "user", message: { content: "hi" } }),
  JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "你好 **world**" }] } }),
].join("\n");

test("tick reads only working people", async () => {
  const w = mkWorld([T("t1", "claude-code", "working"), T("t2", "claude-code", "idle"), T("m/t3", "codex", "working")]);
  const core = stubCore({ "terminal.read": () => ({ text: "● Reading files\n" }) });
  await new Conversations({ core, world: w }).tick();
  assert.deepEqual(core.calls.map((c) => c.params.terminal).sort(), ["m/t3", "t1"]);
  assert.equal(core.calls[0].params.lines, 80);
  assert.equal(w.get().people.find((p) => p.address === "t1").activity, "Reading files");
});

test("reply prefers transcript for claude-code", async () => {
  const w = mkWorld([T("m/t5", "claude-code", "done")]);
  const core = stubCore({ "machine.exec": { code: 0, stdout: b64(jsonl) } });
  const r = await new Conversations({ core, world: w }).reply("m/t5");
  assert.equal(r.source, "transcript");
  assert.equal(r.markdown, "你好 **world**");
  const p = core.calls[0].params;
  assert.equal(p.on, "m");
  assert.deepEqual(p.argv.slice(0, 2), ["sh", "-c"]);
  assert.deepEqual(p.argv.slice(3), ["x", "4242"].slice(0));
  assert.equal(p.timeout, 15);
});

test("reply local: no 'on'; falls back to screen when exec fails", async () => {
  const w = mkWorld([T("t5", "claude-code", "done")]);
  const core = stubCore({ "machine.exec": () => { throw new Error("offline"); }, "terminal.read": { text: "● final answer\n" } });
  const r = await new Conversations({ core, world: w }).reply("t5");
  assert.equal(r.source, "screen");
  assert.equal(r.markdown, "final answer");
  assert.ok(!("on" in core.calls[0].params));
  assert.equal(core.calls[1].params.lines, 200);
});

test("reply falls back on non-zero code and for other agents skips exec", async () => {
  const w = mkWorld([T("t5", "claude-code", "done"), T("t6", "kiro", "done")]);
  const core = stubCore({ "machine.exec": { code: 3, stdout: "" }, "terminal.read": { text: "● ok\n" } });
  const c = new Conversations({ core, world: w });
  assert.equal((await c.reply("t5")).source, "screen");
  core.calls.length = 0;
  assert.equal((await c.reply("t6")).source, "screen");
  assert.ok(core.calls.every((x) => x.method !== "machine.exec"));
});

test("reply for antigravity prefers its completed transcript and falls back to screen with • bullet lists", async () => {
  const rule = "─".repeat(40);
  const screen = [
    rule,
    "> 总结一下",
    "",
    "  总结如下：",
    "  • 第一条",
    "  • 第二条",
    rule,
    ">",
    rule,
  ].join("\n");
  const w = mkWorld([T("t9", "antigravity", "done")]);
  const lines = [
    JSON.stringify({ type: "USER_INPUT", source: "USER_EXPLICIT", created_at: "2026-01-01T00:00:00Z", content: "<USER_REQUEST>\n总结一下\n</USER_REQUEST>" }),
    JSON.stringify({ type: "PLANNER_RESPONSE", created_at: "2026-01-01T00:01:00Z", content: "**总结如下：**\n- 第一条\n- 第二条" }),
  ];
  let execOk = true;
  const core = stubCore({
    "machine.exec": () => (execOk ? { code: 0, stdout: b64("@session c9\n" + lines.join("\n")) } : { code: 3, stdout: "" }),
    "terminal.read": { text: screen },
  });
  const c = new Conversations({ core, world: w });
  assert.deepEqual(await c.reply("t9"), {
    source: "transcript",
    prompt: "总结一下",
    markdown: "**总结如下：**\n- 第一条\n- 第二条",
    at: Date.parse("2026-01-01T00:01:00Z"),
  });
  // incomplete latest turn or no conversation yet falls back to screen
  lines.push(JSON.stringify({ type: "USER_INPUT", source: "USER_EXPLICIT", created_at: "2026-01-01T00:02:00Z", content: "<USER_REQUEST>\n下一题\n</USER_REQUEST>" }));
  assert.deepEqual(await c.reply("t9"), { source: "screen", markdown: "总结如下：\n- 第一条\n- 第二条" });
  execOk = false;
  assert.deepEqual(await c.reply("t9"), { source: "screen", markdown: "总结如下：\n- 第一条\n- 第二条" });
});

test("markSeen writes herdr.seen = turn", async () => {
  const w = mkWorld([T("t7", "claude-code", "done", { turn: 31 })]);
  const core = stubCore({ "terminal.label": {} });
  await new Conversations({ core, world: w }).markSeen("t7");
  assert.deepEqual(core.calls, [{ method: "terminal.label", params: { terminal: "t7", labels: { "herdr.seen": "31" } } }]);
});

test("tick: a claude turn that ended while a background shell runs counts as done (inbox + notify follow the state)", async () => {
  const ended = [
    JSON.stringify({ type: "user", origin: { kind: "human" }, message: { content: "go" } }),
    JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "all set" }] } }),
    JSON.stringify({ type: "system", subtype: "turn_duration" }),
  ].join("\n");
  const bg = (extra = {}) => T("t1", "claude-code", "working", { status: { app: "claude-code", state: "working", msg: "1 shell still running" }, labels: { "herdr.seen": "4" }, ...extra });
  const w = mkWorld([bg(), T("t2", "claude-code", "working", { status: { app: "claude-code", state: "working", msg: "Reading files" } })]);
  const core = stubCore({ "machine.exec": { code: 0, stdout: b64(ended) }, "terminal.read": () => ({ text: "● x\n" }) });
  const c = new Conversations({ core, world: w });
  await c.tick();
  const p1 = w.get().people.find((p) => p.address === "t1"), p2 = w.get().people.find((p) => p.address === "t2");
  assert.equal(p1.state, "done");
  assert.equal(p1.background, "1 shell still running");
  assert.equal(p2.state, "working", "a working agent without a background shell is never read");
  assert.deepEqual(core.calls.filter((x) => x.method === "machine.exec").length, 1);
  // already seen: idle, like any finished turn
  w.applySnapshot([bg({ labels: { "herdr.seen": "5" } })]);
  assert.equal(w.get().people[0].state, "idle");
  // a new turn starts (the message changes): working again at the next tick
  w.applySnapshot([T("t1", "claude-code", "working", { status: { app: "claude-code", state: "working", msg: "Editing reply.js" } })]);
  await c.tick();
  assert.equal(w.get().people[0].state, "working");
  assert.equal(w.get().people[0].background ?? null, null);
});

test("tick: background shell but the turn is still open in the transcript → stays working", async () => {
  const open = [JSON.stringify({ type: "user", origin: { kind: "human" }, message: { content: "go" } }), JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "…" }] } })].join("\n");
  const w = mkWorld([T("t1", "claude-code", "working", { status: { app: "claude-code", state: "working", msg: "1 shell still running" } })]);
  const core = stubCore({ "machine.exec": { code: 0, stdout: b64(open) }, "terminal.read": () => ({ text: "● x\n" }) });
  await new Conversations({ core, world: w }).tick();
  assert.equal(w.get().people[0].state, "working");
});

test("history: Claude Code reads its transcript, Codex its rollout, Antigravity its transcript_full, others nothing", async () => {
  const E = (type, extra, ts) => JSON.stringify({ timestamp: ts, type: "event_msg", payload: { type, ...extra } });
  const rollout = [E("user_message", { message: "fix it\n" }, "2026-01-01T00:00:00Z"), E("task_complete", { last_agent_message: "fixed" }, "2026-01-01T00:01:00Z")].join("\n");
  const agy = [JSON.stringify({ type: "USER_INPUT", source: "USER_EXPLICIT", created_at: "2026-01-01T00:00:00Z", content: "<USER_REQUEST>\nlook\n</USER_REQUEST>" }),
    JSON.stringify({ type: "PLANNER_RESPONSE", created_at: "2026-01-01T00:01:00Z", content: "seen" })].join("\n");
  const w = mkWorld([T("t1", "claude-code", "idle"), T("m/t2", "codex", "idle"), T("t3", "antigravity", "idle"), T("t4", "kiro", "idle")]);
  const core = stubCore({ "machine.exec": (p) => ({ code: 0, stdout: b64(p.argv[2].includes("rollout") ? "@session /r/rollout-1.jsonl\n" + rollout : p.argv[2].includes("antigravity-cli") ? agy : "@session s1\n" + jsonl) }) });
  const c = new Conversations({ core, world: w });
  const h1 = await c.history("t1", 5);
  assert.deepEqual(h1.turns.map((x) => [x.prompt, x.reply]), [["hi", "你好 **world**"]]);
  assert.equal(h1.session, "s1", "the session line the script prints first");
  const h2 = await c.history("m/t2", 5);
  assert.deepEqual(h2.turns.map((x) => [x.prompt, x.reply]), [["fix it", "fixed"]]);
  assert.equal(h2.session, "/r/rollout-1.jsonl");
  assert.equal(core.calls[1].params.on, "m", "a remote codex is read on its machine");
  assert.deepEqual(core.calls[1].params.argv.slice(3), ["x", "4242", "400"]);
  const h3 = await c.history("t3", 5);
  assert.deepEqual(h3.turns.map((x) => [x.prompt, x.reply]), [["look", "seen"]]);
  assert.equal(h3.session, null, "no session line: unknown");
  assert.equal(await c.history("t4", 5), null);
  assert.equal(core.calls.length, 3);
});

test("Codex reply uses the completed rollout with original Markdown, otherwise the screen", async () => {
  const world = mkWorld([T("m/t", "codex", "done")]);
  const events = [{ type: "user_message", message: "支持图片吗？" },
    { type: "task_complete", last_agent_message: "**支持**\n\n- 拍照\n- 发送" }];
  const core = stubCore({
    "machine.exec": () => ({ code: 0, stdout: b64(events.map((payload) => JSON.stringify({ type: "event_msg", payload })).join("\n")) }),
    "terminal.read": { text: "• 更新的回复\n› Ask Codex to do anything" },
  });
  const c = new Conversations({ core, world });
  assert.deepEqual(await c.reply("m/t"), { source: "transcript", prompt: "支持图片吗？", markdown: "**支持**\n\n- 拍照\n- 发送", at: null });
  assert.equal(core.calls.length, 1);
  assert.equal(core.calls[0].params.on, "m");
  events.push({ type: "user_message", message: "下一题" });
  assert.deepEqual(await c.reply("m/t"), { source: "screen", markdown: "更新的回复" });
});

test("Codex activity is scoped to the working turn and never falls back to the session title", async () => {
  const pane = (state, turn) => T("m/t", "codex", state, { turn, title: "old topic | project" });
  const world = mkWorld([pane("working", 1)]);
  let screen = "• Working (2s • esc to interrupt)";
  const core = stubCore({ "terminal.read": () => ({ text: screen }) });
  const c = new Conversations({ core, world });
  const activity = () => world.get().people[0].activity;
  await c.tick();
  assert.equal(activity(), null);
  screen = "• Checking files\n  ▸ 2 tool calls · Running ls";
  await c.tick();
  assert.equal(activity(), "Checking files\nRunning ls");
  world.applySnapshot([pane("done", 2)]);
  world.applySnapshot([pane("working", 2)]);
  assert.equal(activity(), null);
});
