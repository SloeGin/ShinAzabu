import "./zh.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { feedRaw, newWorld, overHerdr } from "./over-herdr.js";
import { Conversations } from "../src/services/conversation.js";
import { transcriptScript, modelScript, planScript } from "../src/screen/reply.js";

const b64 = (s) => Buffer.from(s).toString("base64");
const mkWorld = (list) => { const w = newWorld(); feedRaw(w, list); return w; };
const T = (address, app, state, extra = {}) => ({ address, status: { app, state }, state: "live", turn: 5, labels: {}, foreground: { pid: 4242 }, ...extra });
const stubCore = (handlers) => {
  const calls = [];
  return { calls, async call(method, params) { calls.push({ method, params }); const h = handlers[method]; if (!h) throw new Error("no " + method); return typeof h === "function" ? h(params) : h; } };
};
const jsonl = [
  JSON.stringify({ type: "user", message: { content: "hi" } }),
  JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "你好 **world**" }] } }),
].join("\n");

test("tick reads working activity and idle model indicators", async () => {
  const w = mkWorld([T("t1", "claude-code", "working"), T("t2", "claude-code", "idle"), T("m/t3", "codex", "working")]);
  let codexFooter = "  GPT-6.3-Astra medium · ~/Workspace";
  const core = stubCore({ "terminal.read": ({ terminal }) => ({ text: terminal === "m/t3" ? codexFooter : "● Reading files\n" }) });
  const service = new Conversations({ terminals: overHerdr(core), world: w });
  await service.tick();
  assert.deepEqual(core.calls.filter((c) => c.method === "terminal.read").map((c) => c.params.terminal).sort(), ["m/t3", "t1", "t2"]);
  assert.equal(core.calls[0].params.lines, 80);
  assert.equal(w.get().people.find((p) => p.address === "t1").activity, "Reading files");
  const codex = w.get().people.find((p) => p.address === "m/t3");
  assert.equal(codex.model, "GPT-6.3-Astra");
  assert.equal(codex.effort, "Medium");
  codexFooter = "  GPT-6.3-Astra high · ~/Workspace";
  await service.tick();
  assert.equal(w.get().people.find((p) => p.address === "m/t3").effort, "High");
  codexFooter = "  GPT-6.3-Astra · ~/Workspace";
  await service.tick();
  assert.equal(w.get().people.find((p) => p.address === "m/t3").effort, undefined);
});

test("tick: Claude Code's model and effort come from its session log, read again as it works", async () => {
  const w = mkWorld([T("m/t1", "claude-code", "idle")]);
  let now = 1000, log = { model: "claude-opus-5-6", effort: "medium" }, screen = "Switched to branch 'main'\n";
  const line = () => JSON.stringify({ type: "assistant", effort: log.effort, message: { model: log.model, content: [] } });
  const core = stubCore({ "terminal.read": () => ({ text: screen }), "machine.exec": () => (log ? { code: 0, stdout: b64(line()) } : { code: 3, stdout: "" }) });
  const c = new Conversations({ terminals: overHerdr(core), world: w, now: () => now });
  const reads = () => core.calls.filter((x) => x.method === "machine.exec").length;
  const shown = () => { const p = w.get().people[0]; return [p.model, p.effort]; };
  await c.tick();
  assert.deepEqual(shown(), ["Opus 5.6", "Medium"]);
  const { params } = core.calls.find((x) => x.method === "machine.exec");
  assert.equal(params.on, "m");
  assert.deepEqual(params.argv, ["sh", "-c", modelScript, "x", "4242"]);
  now += 600_000; await c.tick();
  assert.equal(reads(), 1, "an idle agent's log is not read again");
  // /model while idle: the screen says so before the log does
  screen = "  ⎿  Set model to Sonnet 5.6 (default)\n"; await c.tick();
  assert.deepEqual(shown(), ["Sonnet 5.6", undefined]);
  // the next turn: the log is the truth again, and the old line on the screen does not come back
  log = { model: "claude-sonnet-5-6", effort: "high" };
  feedRaw(w, [T("m/t1", "claude-code", "working", { turn: 6 })]); await c.tick();
  assert.deepEqual(shown(), ["Sonnet 5.6", "High"]);
  assert.equal(reads(), 2);
  now += 3000; await c.tick();
  assert.equal(reads(), 2, "not on every tick");
  log = { model: "claude-sonnet-5-6", effort: "low" }; now += 15_000; await c.tick();
  assert.deepEqual(shown(), ["Sonnet 5.6", "Low"]);
  // a failed read keeps what is known
  log = null; feedRaw(w, [T("m/t1", "claude-code", "done", { turn: 6 })]); await c.tick();
  assert.deepEqual(shown(), ["Sonnet 5.6", "Low"]);
  // ... and is tried again, though the agent is idle now
  log = { model: "claude-opus-5-6", effort: "max" }; now += 60_000; await c.tick();
  assert.deepEqual(shown(), ["Opus 5.6", "Max"]);
});

test("tick: a log read that ends after the agent was replaced is dropped", async () => {
  const w = mkWorld([T("t1", "claude-code", "idle")]);
  const core = stubCore({ "terminal.read": { text: "" }, "machine.exec": () => {
    feedRaw(w, [T("t1", "claude-code", "idle", { foreground: { pid: 7 } })]);
    return { code: 0, stdout: b64(JSON.stringify({ type: "assistant", effort: "max", message: { model: "claude-opus-5-6" } })) };
  } });
  await new Conversations({ terminals: overHerdr(core), world: w }).tick();
  assert.equal(w.get().people[0].model, undefined);
});

test("reply prefers transcript for claude-code", async () => {
  const w = mkWorld([T("m/t5", "claude-code", "done")]);
  const core = stubCore({ "machine.exec": { code: 0, stdout: b64(jsonl) } });
  const r = await new Conversations({ terminals: overHerdr(core), world: w }).reply("m/t5");
  assert.equal(r.source, "transcript");
  assert.equal(r.markdown, "你好 **world**");
  const p = core.calls[0].params;
  assert.equal(p.on, "m");
  assert.deepEqual(p.argv.slice(0, 2), ["sh", "-c"]);
  assert.deepEqual(p.argv.slice(3), ["x", "4242"].slice(0));
  assert.equal(p.timeout, 15);
});

test("reply gives the times a Claude Code turn's prompt was typed and its answer came", async () => {
  const lines = [{ type: "user", timestamp: "2026-01-01T00:00:00Z", message: { content: "go" } },
    { type: "assistant", timestamp: "2026-01-01T00:05:00Z", message: { content: [{ type: "text", text: "went" }] } }];
  const core = stubCore({ "machine.exec": { code: 0, stdout: b64(lines.map((o) => JSON.stringify(o)).join("\n")) } });
  const r = await new Conversations({ terminals: overHerdr(core), world: mkWorld([T("t5", "claude-code", "done")]) }).reply("t5");
  assert.deepEqual(r, { markdown: "went", source: "transcript", prompt: "go", promptAt: Date.parse("2026-01-01T00:00:00Z"), endedAt: Date.parse("2026-01-01T00:05:00Z") });
});

test("reply local: no 'on'; falls back to screen when exec fails", async () => {
  const w = mkWorld([T("t5", "claude-code", "done")]);
  const core = stubCore({ "machine.exec": () => { throw new Error("offline"); }, "terminal.read": { text: "● final answer\n" } });
  const r = await new Conversations({ terminals: overHerdr(core), world: w }).reply("t5");
  assert.equal(r.source, "screen");
  assert.equal(r.markdown, "final answer");
  assert.ok(!("on" in core.calls[0].params));
  assert.equal(core.calls[1].params.lines, 200);
});

test("reply falls back on non-zero code and for other agents skips exec", async () => {
  const w = mkWorld([T("t5", "claude-code", "done"), T("t6", "kiro", "done")]);
  const core = stubCore({ "machine.exec": { code: 3, stdout: "" }, "terminal.read": { text: "● ok\n" } });
  const c = new Conversations({ terminals: overHerdr(core), world: w });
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
  const c = new Conversations({ terminals: overHerdr(core), world: w });
  assert.deepEqual(await c.reply("t9"), {
    source: "transcript",
    prompt: "总结一下",
    promptAt: Date.parse("2026-01-01T00:00:00Z"),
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
  await new Conversations({ terminals: overHerdr(core), world: w }).markSeen("t7");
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
  const c = new Conversations({ terminals: overHerdr(core), world: w });
  await c.tick();
  const p1 = w.get().people.find((p) => p.address === "t1"), p2 = w.get().people.find((p) => p.address === "t2");
  assert.equal(p1.state, "done");
  assert.equal(p1.background, "1 shell still running");
  assert.equal(p2.state, "working", "a working agent without a background shell is never read");
  assert.equal(core.calls.filter((x) => x.method === "machine.exec" && x.params.argv[2] === transcriptScript).length, 1);
  // already seen: idle, like any finished turn
  feedRaw(w, [bg({ labels: { "herdr.seen": "5" } })]);
  assert.equal(w.get().people[0].state, "idle");
  // a new turn starts (the message changes): working again at the next tick
  feedRaw(w, [T("t1", "claude-code", "working", { status: { app: "claude-code", state: "working", msg: "Editing reply.js" } })]);
  await c.tick();
  assert.equal(w.get().people[0].state, "working");
  assert.equal(w.get().people[0].background ?? null, null);
});

test("tick: background shell but the turn is still open in the transcript → stays working", async () => {
  const open = [JSON.stringify({ type: "user", origin: { kind: "human" }, message: { content: "go" } }), JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "…" }] } })].join("\n");
  const w = mkWorld([T("t1", "claude-code", "working", { status: { app: "claude-code", state: "working", msg: "1 shell still running" } })]);
  const core = stubCore({ "machine.exec": { code: 0, stdout: b64(open) }, "terminal.read": () => ({ text: "● x\n" }) });
  await new Conversations({ terminals: overHerdr(core), world: w }).tick();
  assert.equal(w.get().people[0].state, "working");
});

test("tick: a claude turn that ended while a subagent still runs counts as done, once per turn, though the core's turn stands still", async () => {
  const at1 = "2026-12-22T21:59:20.192Z", at2 = "2026-12-22T22:20:00.000Z";
  const turn = (at) => [
    JSON.stringify({ type: "user", origin: { kind: "human" }, message: { content: "go" } }),
    JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "all set" }] } }),
    JSON.stringify({ type: "system", subtype: "turn_duration", pendingBackgroundAgentCount: 1, timestamp: at }),
    JSON.stringify({ type: "queue-operation", operation: "enqueue" }),
  ].join("\n");
  let log = turn(at1);
  // what the core says then: working without a message, the subagent in its records; the last turn was seen
  const rec = (state) => ({ a1: { app: "claude-code", state, title: "Review" } });
  const t1 = (labels = {}, records = rec("working")) => T("t1", "claude-code", "working", { turn: 7, status_ms: 1000, records, labels: { "herdr.seen": "7", ...labels } });
  const w = mkWorld([t1()]);
  const core = stubCore({ "machine.exec": () => ({ code: 0, stdout: b64(log) }), "terminal.read": () => ({ text: "● x\n" }), "terminal.label": {} });
  const c = new Conversations({ terminals: overHerdr(core), world: w });
  const me = () => w.get().people[0];
  await c.tick();
  assert.equal(me().state, "done");
  assert.equal(me().since, Date.parse(at1), "the turn's end, not when the core's status last changed");
  assert.equal(me().background, "1 agent still running");
  // seen: this turn's end is noted, as the core's turn number does not tell it from the one before
  await c.markSeen("t1");
  const labels = core.calls.find((x) => x.method === "terminal.label").params.labels;
  assert.deepEqual(labels, { "herdr.seen": "7", "shinazabu.seen_end": String(Date.parse(at1)) });
  feedRaw(w, [t1(labels)]);
  assert.equal(me().state, "idle");
  // the agent goes on by itself, then ends another turn while the core says working all along
  log = turn(at1) + "\n" + JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use" }] } });
  await c.tick();
  assert.equal(me().state, "working");
  log = turn(at1) + "\n" + turn(at2);
  await c.tick();
  assert.equal(me().state, "done", "a new turn's end is news again");
  // no subagent runs any more: the core's word counts
  feedRaw(w, [t1(labels, rec("done"))]);
  await c.tick();
  assert.equal(me().state, "working");
});

test("history: Claude Code reads its transcript, Codex its rollout, Antigravity its transcript_full, others nothing", async () => {
  const E = (type, extra, ts) => JSON.stringify({ timestamp: ts, type: "event_msg", payload: { type, ...extra } });
  const rollout = [E("user_message", { message: "fix it\n" }, "2026-01-01T00:00:00Z"), E("task_complete", { last_agent_message: "fixed" }, "2026-01-01T00:01:00Z")].join("\n");
  const agy = [JSON.stringify({ type: "USER_INPUT", source: "USER_EXPLICIT", created_at: "2026-01-01T00:00:00Z", content: "<USER_REQUEST>\nlook\n</USER_REQUEST>" }),
    JSON.stringify({ type: "PLANNER_RESPONSE", created_at: "2026-01-01T00:01:00Z", content: "seen" })].join("\n");
  const w = mkWorld([T("t1", "claude-code", "idle"), T("m/t2", "codex", "idle"), T("t3", "antigravity", "idle"), T("t4", "kiro", "idle")]);
  const core = stubCore({ "machine.exec": (p) => ({ code: 0, stdout: b64(p.argv[2].includes("rollout") ? "@session /r/rollout-1.jsonl\n" + rollout : p.argv[2].includes("antigravity-cli") ? agy : "@session s1\n" + jsonl) }) });
  const c = new Conversations({ terminals: overHerdr(core), world: w });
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
  const c = new Conversations({ terminals: overHerdr(core), world });
  assert.deepEqual(await c.reply("m/t"), { source: "transcript", prompt: "支持图片吗？", promptAt: null, markdown: "**支持**\n\n- 拍照\n- 发送", at: null });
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
  const c = new Conversations({ terminals: overHerdr(core), world });
  const activity = () => world.get().people[0].activity;
  await c.tick();
  assert.equal(activity(), null);
  screen = "• Checking files\n  ▸ 2 tool calls · Running ls";
  await c.tick();
  assert.equal(activity(), "Checking files\nRunning ls");
  feedRaw(world, [pane("done", 2)]);
  feedRaw(world, [pane("working", 2)]);
  assert.equal(activity(), null);
});

test("the secretary's activity, reply and history are read as an agent's", async () => {
  const w = mkWorld([T("s1", "claude-code", "working", { labels: { "shinazabu.secretary": "k1" } })]);
  w.setSecretaryKey("k1");
  const core = stubCore({ "terminal.read": () => ({ text: "● Reading files\n" }), "machine.exec": () => ({ code: 0, stdout: b64(jsonl) }) });
  const c = new Conversations({ terminals: overHerdr(core), world: w });
  await c.tick();
  assert.equal(w.get().secretary.person.activity, "Reading files");
  const r = await c.reply("s1");
  assert.deepEqual([r.source, r.markdown], ["transcript", "你好 **world**"]);
  assert.equal((await c.history("s1", 5)).turns[0].reply, "你好 **world**");
});

const PANEL = "● The draft is open.\n│  1. No change │\n│ [ Start ]  enter to start · → to comment · esc to close │\n";
const kept = (value) => JSON.stringify({ type: "system", subtype: "informational", pluginRow: { plugin: "cc-plugin-plan", name: "state:kept", data: { key: "isWaiting", value } } });
test("tick: a plan waiting in Claude's plan panel is a blocked agent, seen or not, until the panel closes or a turn runs", async () => {
  const pane = (state, turn = 5, labels = {}) => T("m/t1", "claude-code", state, { turn, labels });
  const w = mkWorld([pane("done")]);
  let screen = PANEL, log = kept(false), now = 1000;
  const core = stubCore({ "terminal.read": () => ({ text: screen }), "machine.exec": ({ argv }) => (argv[2] === planScript ? { code: 0, stdout: b64(log) } : { code: 3, stdout: "" }) });
  const c = new Conversations({ terminals: overHerdr(core), world: w, now: () => now });
  const me = () => w.get().people[0], asked = () => core.calls.filter((x) => x.params.argv?.[2] === planScript);
  await c.tick();
  assert.equal(me().state, "done", "the panel's words on the screen alone are not enough");
  assert.equal(asked()[0].params.on, "m");
  now += 3000; await c.tick();
  assert.equal(asked().length, 1, "not asked again at every tick");
  log = kept(true); now += 60_000; await c.tick();
  assert.deepEqual([me().state, me().plan], ["blocked", true]);
  feedRaw(w, [pane("done", 5, { "herdr.seen": "5" })]);
  assert.equal(me().state, "blocked", "looking at it is no answer");
  now += 60_000; await c.tick();
  assert.equal(asked().length, 2, "while the panel stays open the log is left alone");
  feedRaw(w, [pane("working", 5)]);
  assert.deepEqual([me().state, me().plan], ["working", undefined]);
  await c.tick();
  feedRaw(w, [pane("done", 6)]);
  assert.equal(me().state, "done");
  await c.tick();
  assert.equal(me().state, "blocked", "still waiting after a turn that answered a question");
  screen = "● The draft is open.\n❯ \n"; await c.tick();
  assert.equal(me().state, "done", "the panel was closed");
});
test("tick: no panel on the screen, no look into the log", async () => {
  const w = mkWorld([T("t1", "claude-code", "idle")]);
  const core = stubCore({ "terminal.read": () => ({ text: "● hi\n" }), "machine.exec": { code: 3, stdout: "" } });
  await new Conversations({ terminals: overHerdr(core), world: w }).tick();
  assert.equal(core.calls.filter((x) => x.params.argv?.[2] === planScript).length, 0);
});
