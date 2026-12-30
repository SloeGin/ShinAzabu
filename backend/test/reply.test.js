import "./zh.js";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { lastReply, lastPrompt, turnEnded, extract, transcriptScript, historyScript, history, codexHistory, codexTranscriptScript, agyHistory, agyTranscriptScript, sessionOf, answeredPrompt, claudeModel, modelScript } from "../src/screen/reply.js";

const L = (o) => JSON.stringify(o);
test("lastReply: text -> tool_use -> text returns the last texts only", () => {
  const j = [
    L({ type: "user", message: { content: "hi" } }),
    L({ type: "assistant", message: { content: [{ type: "text", text: "first" }] } }),
    L({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash" }] } }),
    L({ type: "assistant", message: { content: [{ type: "text", text: "你好 **done**" }] } }),
    L({ type: "assistant", message: { content: [{ type: "text", text: "second" }] } }),
  ].join("\n");
  assert.equal(lastReply(j), "你好 **done**\n\nsecond");
});
test("lastReply tolerates a cut first line and empty input", () => {
  assert.equal(lastReply('{"type":"ass\n' + L({ type: "assistant", message: { content: [{ type: "text", text: "x" }] } })), "x");
  assert.equal(lastReply(""), "");
});
test("extract done: last message from last bullet, input box dropped", () => {
  const s = "● Read(a)\n● All fixed.\n  Second line.\n\n" + "─".repeat(30) + "\n❯ \n" + "─".repeat(30) + "\n";
  assert.equal(extract(s, "done"), "All fixed.\nSecond line.");
});
test("extract done (antigravity): keeps full multi-section reply with nested • bullets, drops chrome and input box", () => {
  const rule = "─".repeat(60);
  const s = [
    rule,
    "> 旧问题",
    "",
    "  旧回复第一行",
    "  • 旧列表项",
    "",
    rule,
    "> 你看这个是东京塔和周围建筑的真实尺寸关系",
    "  ▸ 📎 1 image(s) (560 KB)  (ctrl+o to expand)",
    "",
    "○ Thought for 3m 22s (Visual comparison...)",
    "● Ran 4 commands (python3 -c '...')",
    "● Edited 1 file (skyline.js)",
    "… 4 more actions (1 read, 3 commands) …",
    "● Explored 1 file (v7_night.png)",
    "",
    "▸ Thought for 8s, 268 tokens",
    "",
    "  参照实景图重新校准了东京塔：",
    "",
    "  1. 修长真实的塔身轮廓：",
    "      • 底部四脚外展宽阔；",
    "      • 大展望台改为利落修长的比例。",
    "  2. 面数与验证：",
    "      • 总面数 3,020 个三角形。",
    "      • 最新日夜景截图：v7_day.png。",
    "",
    "└ Tip: Press ctrl+r to review pending artifacts.",
    rule,
    ">",
    rule,
    "? for shortcuts                         auto · Gemini 4 Neon · high",
  ].join("\n");
  const out = extract(s, "done", { app: "antigravity" });
  assert.equal(out, [
    "参照实景图重新校准了东京塔：",
    "",
    "1. 修长真实的塔身轮廓：",
    "    - 底部四脚外展宽阔；",
    "    - 大展望台改为利落修长的比例。",
    "2. 面数与验证：",
    "    - 总面数 3,020 个三角形。",
    "    - 最新日夜景截图：v7_day.png。",
  ].join("\n"));
  // auto-detection works even without passing { app }
  assert.equal(extract(s, "done"), out);
});
test("extract done (antigravity): short reply right after turn divider and direct reply with attachment", () => {
  const rule = "─".repeat(60);
  const shortTurn = [
    rule,
    "> 修复",
    "",
    "▸ Thought for 2s",
    "",
    "  修好了。",
    rule,
    ">",
    rule,
    "esc to cancel   auto · Gemini 4 Neon · high",
  ].join("\n");
  assert.equal(extract(shortTurn, "done", { app: "antigravity" }), "修好了。");

  const direct = [
    rule,
    "> 这是什么？",
    "  ▸ 📎 1 image(s) (120 KB)  (ctrl+o to expand)",
    "",
    "  东京塔实景图：",
    "  • 高度 333 米",
    "  • 国际橙与白色涂装",
    rule,
    ">",
    rule,
  ].join("\n");
  assert.equal(extract(direct, "done", { app: "antigravity" }), "东京塔实景图：\n- 高度 333 米\n- 国际橙与白色涂装");

  const welcome = [
    "    ████           Antigravity CLI 1.6.1",
    "   ██████          user@example.com (Google AI Pro)",
    "  ███  ███         Gemini Neon (High)",
    " ████  ████        ~/Workspace/shinazabu",
    "",
    " │ Introducing Gemini Helium",
    " │ esc to dismiss",
    rule,
    "> Auto mode: edits & safe commands auto-approved (shift+tab to cycle)",
    rule,
    "? for shortcuts                         auto · Gemini Neon · high",
  ].join("\n");
  assert.equal(extract(welcome, "done", { app: "antigravity" }), "");
});
test("transcriptScript is a sh script taking pid as $1", () => {
  assert.equal(typeof transcriptScript, "string");
  assert.match(transcriptScript, /\.claude\/sessions\/\$1\.json/);
  assert.match(transcriptScript, /tail -c "\$\{2:-600000\}"/);
});

test("history: the last n turns newest first, each its prompt and the reply after its last tool use", () => {
  const U = (text, ts) => L({ type: "user", timestamp: ts, message: { content: text } });
  const A = (content, ts) => L({ type: "assistant", timestamp: ts, message: { content } });
  const R = L({ type: "user", message: { content: [{ type: "tool_result", content: "ok" }] } });
  const j = [
    '{"type":"assis',                                                       // a cut first line
    A([{ type: "text", text: "tail of an older turn" }], "2026-01-01T00:00:00Z"),
    U("first", "2026-01-01T00:01:00Z"),
    A([{ type: "text", text: "looking" }, { type: "tool_use", name: "Read" }]), R,
    A([{ type: "text", text: "answer one" }], "2026-01-01T00:02:00Z"),
    U("<command-name>/model</command-name>"),                               // not a typed prompt
    U("second", "2026-01-01T00:03:00Z"),
    A([{ type: "tool_use", name: "Bash" }]), R,                             // no reply text: skipped
    U("third", "2026-01-01T00:04:00Z"),
    A([{ type: "text", text: "answer three" }], "2026-01-01T00:05:00Z"),
  ].join("\n");
  const h = history(j, 5);
  assert.deepEqual(h.map((x) => [x.prompt, x.reply, x.last]), [["third", "answer three", true], ["first", "answer one", false], ["", "tail of an older turn", false]]);
  assert.equal(h[0].at, Date.parse("2026-01-01T00:05:00Z"));
  assert.equal(h[0].promptAt, Date.parse("2026-01-01T00:04:00Z"));
  assert.equal(history(j, 1).length, 1);
  assert.deepEqual(history("", 3), []);
});

test("lastReply: a notice that arrives after the reply (subagent finished, peer message, meta) is skipped, not a turn boundary", () => {
  const A = (text) => L({ type: "assistant", message: { content: [{ type: "text", text }] } });
  const j = [
    L({ type: "user", origin: { kind: "human" }, message: { content: "问题" } }),
    A("the real answer"),
    L({ type: "system", subtype: "turn_duration" }),
    L({ type: "user", origin: { kind: "task-notification" }, message: { content: "<task-notification>\n<task-id>a1</task-id>" } }),
    L({ type: "user", origin: { kind: "peer" }, isMeta: true, message: { content: "Another Claude session sent a message" } }),
    L({ type: "user", isMeta: true, message: { content: "<system-reminder>x</system-reminder>" } }),
  ].join("\n");
  assert.equal(lastReply(j), "the real answer");
});

test("lastReply: a notice that started a new turn still ends the walk (the earlier turn is not mixed in)", () => {
  const A = (text) => L({ type: "assistant", message: { content: [{ type: "text", text }] } });
  const j = [
    L({ type: "user", origin: { kind: "human" }, message: { content: "问题" } }),
    A("older answer"),
    L({ type: "user", origin: { kind: "task-notification" }, message: { content: "<task-notification>…" } }),
    A("reaction to the notice"),
  ].join("\n");
  assert.equal(lastReply(j), "reaction to the notice");
});

test("lastPrompt: notices (task-notification, peer, coordinator) are never the person's prompt", () => {
  const j = [
    L({ type: "user", origin: { kind: "human" }, message: { content: "如果我同时有两个 hook？" } }),
    L({ type: "assistant", message: { content: [{ type: "text", text: "answer" }] } }),
    L({ type: "user", origin: { kind: "task-notification" }, message: { content: "<task-notification>\n<task-id>a1</task-id>" } }),
    L({ type: "user", origin: { kind: "coordinator" }, message: { content: "The coordinator says hi" } }),
  ].join("\n");
  assert.equal(lastPrompt(j), "如果我同时有两个 hook？");
});

test("turnEnded: the transcript closed the turn (turn_duration) after the last prompt / tool activity", () => {
  const U = (content, extra = {}) => L({ type: "user", origin: { kind: "human" }, message: { content }, ...extra });
  const A = (text) => L({ type: "assistant", message: { content: [{ type: "text", text }] } });
  const S = (subtype) => L({ type: "system", subtype });
  const ended = [U("go"), A("done it"), S("stop_hook_summary"), S("turn_duration"), L({ type: "ai-title", aiTitle: "x" }), L({ type: "last-prompt" })];
  assert.equal(turnEnded(ended.join("\n")), true);
  // a notice after the end (subagent finished) does not reopen the turn
  assert.equal(turnEnded([...ended, L({ type: "user", origin: { kind: "task-notification" }, message: { content: "<task-notification>" } })].join("\n")), true);
  // a new prompt, or the agent at work again, means the turn is open
  assert.equal(turnEnded([...ended, U("next")].join("\n")), false);
  assert.equal(turnEnded([...ended, U("next"), A("on it")].join("\n")), false);
  assert.equal(turnEnded([U("go"), A("working…")].join("\n")), false);
  assert.equal(turnEnded(""), false);
});

test("codexHistory: user_message → task_complete turns newest first; a running last turn and a cut-off prompt", () => {
  const E = (type, extra, ts) => L({ timestamp: ts, type: "event_msg", payload: { type, ...extra } });
  const j = [
    E("task_complete", { last_agent_message: "older reply" }, "2026-01-01T00:00:00Z"),   // its prompt was cut off
    E("user_message", { message: "commit\n" }, "2026-01-01T00:01:00Z"),
    L({ type: "response_item", payload: { type: "message", role: "assistant", content: [] } }),
    E("task_complete", { last_agent_message: "committed" }, "2026-01-01T00:02:00Z"),
    E("user_message", { message: "commit" }, "2026-01-01T00:03:00Z"),
    E("task_complete", { last_agent_message: "committed again" }, "2026-01-01T00:04:00Z"),
    E("user_message", { message: "still going" }, "2026-01-01T00:05:00Z"),
  ].join("\n");
  assert.deepEqual(codexHistory(j, 5).map((x) => [x.prompt, x.reply, x.last]), [["commit", "committed again", false], ["commit", "committed", false], ["", "older reply", false]]);
  assert.equal(codexHistory(j, 1)[0].at, Date.parse("2026-01-01T00:04:00Z"));
  assert.deepEqual(codexHistory("", 3), []);
});
test("Codex rollout lookup isolates agents sharing a folder and rejects ambiguous matches", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "office-rollouts-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, ".codex/sessions/2026/12/19");
  fs.mkdirSync(dir, { recursive: true });
  const files = ["one", "two"].map((id) => path.join(dir, "rollout-2026-12-19T10-00-00-" + id + ".jsonl"));
  for (const file of files) fs.writeFileSync(file, [
    L({ payload: { cwd: home } }), L({ type: "response_item", payload: { type: "message", role: "user", content: [{type: "input_text", text: "hello"}] } }),
    L({ type: "event_msg", payload: { type: "task_complete", last_agent_message: file } }),
  ].join("\n") + "\n");
  for (const [cmd, body] of Object.entries({ pgrep: "exit 1", lsof: 'echo "$OPEN"', ps: 'echo "$ARGS"', readlink: 'echo "$HOME"' }))
    fs.writeFileSync(path.join(home, cmd), "#!/bin/sh\n" + body, { mode: 0o755 });
  const run = (OPEN = "", ARGS = "codex") => spawnSync("sh", ["-c", codexTranscriptScript, "x", "123"], {
    env: { HOME: home, PATH: home + ":/usr/bin:/bin", OPEN, ARGS }, encoding: "utf8",
  });
  assert.equal(run().stdout, "");
  assert.equal(run("n" + files.join("\nn")).stdout, "");
  assert.equal(run("", "codex resume missing").stdout, "");
  assert.equal(run("", "codex resume ne").stdout, "");
  assert.equal(sessionOf(run("", "codex resume one").stdout), files[0]);
  const match = run("n" + files[1]).stdout;
  assert.equal(sessionOf(match), files[1]);
  assert.equal(codexHistory(match, 1)[0].prompt, "hello");

  // TUI -> guardian -> Node wrapper -> native server. A tool has another rollout open.
  const server = "codex app-server -c check_for_update_on_startup=false --listen unix:///tmp/pane.test/control.sock";
  for (const [cmd, body] of Object.entries({
    pgrep: 'case "$2" in 123) echo 124;; 124) echo 125;; 125) echo "126 127";; esac',
    ps: `for pid do :; done
case "$pid" in
  124) echo "sh -c shinazabu-codex-pane";;
  125) echo "node ${server}";;
  126) echo "${server}";;
  127) echo "tool resume one";;
esac`,
    lsof: 'case "$2" in 125) echo "$OPEN";; 126) echo "n' + files[1] + '";; 127) echo "n' + files[0] + '";; esac',
  })) fs.writeFileSync(path.join(home, cmd), "#!/bin/sh\n" + body);
  assert.equal(sessionOf(run().stdout), files[1]);
  assert.equal(sessionOf(run("n" + files[1]).stdout), files[1]);
  assert.equal(run("n" + files[0]).stdout, "");
});

test("agyHistory: USER_INPUT → last PLANNER_RESPONSE with content, newest first; tool-call steps and an unanswered turn skipped", () => {
  const S = (o) => L(o);
  const j = [
    S({ type: "PLANNER_RESPONSE", created_at: "2026-01-01T00:00:00Z", content: "older reply" }),       // its prompt was cut off
    S({ type: "USER_INPUT", source: "USER_EXPLICIT", created_at: "2026-01-01T00:01:00Z", content: "<USER_REQUEST>\n修复\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nlocal time\n</ADDITIONAL_METADATA>" }),
    S({ type: "PLANNER_RESPONSE", created_at: "2026-01-01T00:02:00Z", tool_calls: [{ name: "run_command" }] }),
    S({ type: "PLANNER_RESPONSE", created_at: "2026-01-01T00:03:00Z", content: "first look" }),
    S({ type: "SYSTEM_MESSAGE", source: "SYSTEM", content: "task finished" }),
    S({ type: "PLANNER_RESPONSE", created_at: "2026-01-01T00:04:00Z", content: "已修复" }),
    S({ type: "USER_INPUT", source: "USER_EXPLICIT", created_at: "2026-01-01T00:05:00Z", content: "<USER_REQUEST>\ninterrupted\n</USER_REQUEST>" }),
    S({ type: "PLANNER_RESPONSE", tool_calls: [{ name: "view_file" }] }),
  ].join("\n");
  assert.deepEqual(agyHistory(j, 5).map((x) => [x.prompt, x.reply, x.last]), [["修复", "已修复", false], ["", "older reply", false]]);
  assert.equal(agyHistory(j, 5)[0].at, Date.parse("2026-01-01T00:04:00Z"));
  assert.equal(agyHistory(j, 5)[0].promptAt, Date.parse("2026-01-01T00:01:00Z"));
  assert.deepEqual(agyHistory("", 3), []);
});
test("agyTranscriptScript: uses the process's open presence lock / conversation db or explicit CLI flag, never folder-wide last_conversations.json", async () => {
  assert.match(agyTranscriptScript, /presence\\\/\\\(\[\^\/\]\*\\\)\\\.lock/);
  assert.match(agyTranscriptScript, /conversations\\\/\\\(\[\^\/\]\*\\\)\\\.db/);
  assert.match(agyTranscriptScript, /--conversation --resume -r/);
  assert.doesNotMatch(agyTranscriptScript, /last_conversations\.json/, "a fresh agent must not inherit another agent's conversation");
  assert.match(agyTranscriptScript, /transcript_full\.jsonl/);
  assert.match(agyTranscriptScript, /\*\[!A-Za-z0-9._-\]\*\) exit 3/, "an id is checked before it names a path");
  assert.ok(agyTranscriptScript.indexOf("presence") < agyTranscriptScript.indexOf("--conversation"), "live open conversation wins over startup CLI args");

  const { mkdtempSync, mkdirSync, writeFileSync, chmodSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { spawnSync } = await import("node:child_process");
  const dir = mkdtempSync(join(tmpdir(), "ho-agy-"));
  const bin = join(dir, "bin"), home = join(dir, "home");
  try {
    mkdirSync(bin, { recursive: true });
    mkdirSync(join(home, ".gemini/antigravity-cli/cache"), { recursive: true });
    writeFileSync(join(home, ".gemini/antigravity-cli/cache/last_conversations.json"), JSON.stringify({ [process.cwd()]: "prev-1" }));
    for (const [id, msg] of [["prev-1", "old reply"], ["live-2", "live reply"], ["arg-3", "arg reply"]]) {
      mkdirSync(join(home, `.gemini/antigravity-cli/brain/${id}/.system_generated/logs`), { recursive: true });
      writeFileSync(join(home, `.gemini/antigravity-cli/brain/${id}/.system_generated/logs/transcript_full.jsonl`),
        L({ type: "USER_INPUT", source: "USER_EXPLICIT", content: `<USER_REQUEST>\nask ${id}\n</USER_REQUEST>` }) + "\n" +
        L({ type: "PLANNER_RESPONSE", content: msg }) + "\n");
    }
    const stub = (name, body) => { const p = join(bin, name); writeFileSync(p, "#!/bin/sh\n" + body + "\n"); chmodSync(p, 0o755); };
    stub("pgrep", "exit 1");
    stub("lsof", 'printf "%s" "$FAKE_LSOF"');
    stub("ps", 'printf "%s\\n" "$FAKE_PS"');
    const run = (lsof, ps) => spawnSync("sh", ["-c", agyTranscriptScript, "x", "999999"], {
      env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}`, FAKE_LSOF: lsof, FAKE_PS: ps }, encoding: "utf8",
    });
    // 1. Fresh agy (no open lock/db, no CLI flag): must exit 3, never fall back to last_conversations.json.
    const fresh = run("n/Users/me/ws\nn/Users/me/.gemini/antigravity-cli/conversation_summaries.db\n", "agy");
    assert.equal(fresh.status, 3);
    assert.equal(fresh.stdout, "");
    // 2. Open presence lock wins over startup --conversation flag (e.g. switched conversation in terminal).
    const live = run("n/Users/me/.gemini/antigravity-cli/presence/live-2.lock\n", "agy --conversation prev-1");
    assert.equal(live.status, 0);
    assert.equal(sessionOf(live.stdout), "live-2");
    assert.equal(agyHistory(live.stdout, 5)[0].reply, "live reply");
    // 3. Open conversations/<id>.db works when no presence lock is open.
    const db = run("n/Users/me/.gemini/antigravity-cli/conversations/live-2.db\n", "agy");
    assert.equal(db.status, 0);
    assert.equal(sessionOf(db.stdout), "live-2");
    // 4. Explicit --conversation flag works before .db/.lock is open.
    const arg = run("", "agy --conversation arg-3");
    assert.equal(arg.status, 0);
    assert.equal(sessionOf(arg.stdout), "arg-3");
    assert.equal(agyHistory(arg.stdout, 5)[0].reply, "arg reply");
    // 5. Bare --resume followed by another flag is not treated as a conversation id.
    assert.equal(run("", "agy --resume --model neon").status, 3);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("sessionOf: the @session line a transcript script prints first; every script prints one", () => {
  assert.equal(sessionOf("@session abc-1\n{\"type\":\"user\"}"), "abc-1");
  assert.equal(sessionOf('{"type":"user"}'), null);
  assert.equal(sessionOf(""), null);
  for (const s of [transcriptScript, codexTranscriptScript, agyTranscriptScript]) assert.match(s, /echo "@session \$(id|f)"/);
  // the jsonl readers skip the line
  assert.equal(lastReply('@session x\n' + L({ type: "assistant", message: { content: [{ type: "text", text: "ok" }] } })), "ok");
});

test("historyScript: pictures do not push the older turns out of the tail", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const home = mkdtempSync(join(tmpdir(), "sz-home-"));
  try {
    mkdirSync(join(home, ".claude/sessions"), { recursive: true });
    mkdirSync(join(home, ".claude/projects/-w"), { recursive: true });
    writeFileSync(join(home, ".claude/sessions/77.json"), '{"pid":77,"sessionId":"s1","cwd":"/w"}');
    const L = JSON.stringify, pic = "iVBO/+9".repeat(3000) + "==";
    const turn = (n) => [
      L({ type: "user", message: { content: [{ type: "text", text: `ask ${n}` }, { type: "image", source: { type: "base64", data: pic } }] } }),
      L({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read" }] } }),
      L({ type: "user", message: { content: [{ type: "tool_result", content: [{ type: "image", source: { type: "base64", data: pic } }] }] }, toolUseResult: { file: { base64: pic } } }),
      L({ type: "attachment", attachment: { stdout: pic } }),
      L({ type: "assistant", message: { content: [{ type: "text", text: `answer ${n}` }] } }),
      L({ type: "system", subtype: "turn_duration" }),
    ];
    writeFileSync(join(home, ".claude/projects/-w/s1.jsonl"), [1, 2, 3].flatMap(turn).join("\n") + "\n");
    const out = execFileSync("sh", ["-c", historyScript, "x", "77", "20000"], { env: { ...process.env, HOME: home } }).toString();
    assert.equal(sessionOf(out), "s1");
    assert.deepEqual(history(out, 5).map((t) => [t.prompt, t.reply]), [3, 2, 1].map((n) => [`ask ${n}`, `answer ${n}`]));
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("transcriptScript reads the current session, not one in formerNames (later on the same json line)", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const home = mkdtempSync(join(tmpdir(), "ho-transcript-"));
  try {
    mkdirSync(join(home, ".claude/sessions"), { recursive: true });
    mkdirSync(join(home, ".claude/projects/-w-app"), { recursive: true });
    writeFileSync(join(home, ".claude/sessions/77.json"), JSON.stringify({ pid: 77, sessionId: "now-1", cwd: "/w/app", formerNames: [{ name: "old", sessionId: "old-0" }] }));
    for (const id of ["now-1", "old-0"]) writeFileSync(join(home, `.claude/projects/-w-app/${id}.jsonl`), L({ type: "assistant", message: { content: [{ type: "text", text: `from ${id}` }] } }) + "\n");
    const out = execFileSync("sh", ["-c", transcriptScript, "x", "77"], { env: { ...process.env, HOME: home } }).toString();
    assert.equal(sessionOf(out), "now-1");
    assert.equal(lastReply(out), "from now-1");
  } finally { rmSync(home, { recursive: true, force: true }); }
});

// a quiz played through AskUserQuestion: the turns after the first typed prompt have none, each ends with turn_duration
const quiz = () => {
  const U = (content, extra = {}) => L({ type: "user", timestamp: extra.ts, message: { content }, ...extra });
  const A = (content, ts) => L({ type: "assistant", timestamp: ts, message: { content } });
  const END = L({ type: "system", subtype: "turn_duration" });
  const ask = (q, a, ts) => [A([{ type: "tool_use", name: "AskUserQuestion" }]), U([{ type: "tool_result", content: `answered "${q}"="${a}"` }], { ts, toolUseResult: { answers: { [q]: a } } })];
  return [
    U("tell me a joke", { ts: "2026-12-07T03:04:00Z" }), A([{ type: "text", text: "a joke" }], "2026-12-07T03:04:05Z"), END,
    U("再问一题", { ts: "2026-12-07T03:11:00Z" }), ...ask("哺乳动物？", "鲸鱼, 蝙蝠", "2026-12-07T03:11:30Z"), A([{ type: "text", text: "全对！" }], "2026-12-07T03:11:46Z"), END,
    U("<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>", { origin: { kind: "task-notification" } }),
    ...ask("行星？", "海王星", "2026-12-07T03:12:10Z"), A([{ type: "text", text: "又是全对！" }], "2026-12-07T03:12:14Z"), END,
  ].join("\n");
};
test("history: a turn also ends at turn_duration; the person's answers to the agent's questions are their side of it", () => {
  assert.deepEqual(history(quiz(), 10).map((x) => [x.prompt, x.reply]), [
    ["行星？ → 海王星", "又是全对！"],
    ["再问一题\n\n哺乳动物？ → 鲸鱼, 蝙蝠", "全对！"],
    ["tell me a joke", "a joke"],
  ]);
  assert.equal(history(quiz(), 1)[0].promptAt, Date.parse("2026-12-07T03:12:10Z"), "an answer-only turn is timed by the answer");
});
test("lastPrompt: the last turn's own prompt only (its typed text and answers); a turn with neither has none", () => {
  assert.equal(lastPrompt(quiz()), "行星？ → 海王星");
  const tail = quiz() + "\n" + [L({ type: "user", origin: { kind: "task-notification" }, message: { content: "<task-notification>x</task-notification>" } }), L({ type: "assistant", message: { content: [{ type: "text", text: "done again" }] } })].join("\n");
  assert.equal(lastPrompt(tail), "", "a stop-hook turn without a question: not the turn before's prompt");
});
test("answeredPrompt: AskUserQuestion answers as question → answer lines; anything else is empty", () => {
  assert.equal(answeredPrompt({ type: "user", toolUseResult: { answers: { "Q1？": "A, B", "Q2？": "C" } } }), "Q1？ → A, B\nQ2？ → C");
  assert.equal(answeredPrompt({ type: "user", toolUseResult: { stdout: "x" } }), "");
  assert.equal(answeredPrompt({ type: "assistant" }), "");
});

// Claude Code's plan panel (cc-plugin-plan): the plan is a file under plans/<session>-drafts/, the reply only says that it is open
const DRAFT = "/home/me/.claude/plans/07e5407e-b8be-4db6-a2d7-7bfefc0a4fef-drafts/plan-for-review.md";
const planTurns = () => {
  const user = (content, extra = {}) => L({ type: "user", message: { content }, ...extra });
  const text = (t) => L({ type: "assistant", message: { content: [{ type: "text", text: t }] } });
  const tool = (name, toolUseResult) => [L({ type: "assistant", message: { content: [{ type: "tool_use", name }] } }), user([{ type: "tool_result", content: "ok" }], { toolUseResult })];
  const END = L({ type: "system", subtype: "turn_duration" });
  return {
    write: [user("plan it"), ...tool("Write", { type: "create", filePath: DRAFT, content: "# Plan\n\n1. use dense\n", originalFile: null }), text("The draft is open in the sidebar."), END],
    ask: [user("what is dense?"), text("A grid mode."), END],
    edit: [user("drop it"), ...tool("Edit", { filePath: DRAFT, oldString: "use dense", newString: "no dense, $& kept", originalFile: "# Plan\n\n1. use dense\n", replaceAll: false }), text("Changed."), END],
    other: [user("fix"), ...tool("Write", { type: "create", filePath: "/home/me/app/docs/plans/a.md", content: "# Not a draft" }), text("Fixed."), END],
    notice: [user("<task-notification>x</task-notification>", { origin: { kind: "task-notification" } })],
    text,
  };
};
test("lastReply: a plan drafted for the plan panel follows the reply that says it is open", () => {
  const t = planTurns();
  const shown = "The draft is open in the sidebar.\n\n---\n\n# Plan\n\n1. use dense";
  assert.equal(lastReply(t.write.join("\n")), shown);
  assert.equal(lastReply([...t.write, ...t.notice].join("\n")), shown, "a notice after the turn leaves it");
  assert.equal(lastReply([...t.write, ...t.edit].join("\n")), "Changed.\n\n---\n\n# Plan\n\n1. no dense, $& kept", "an edited plan is shown whole, as it is now");
});
test("lastReply: the plan belongs to the turn that wrote it, and only drafts count", () => {
  const t = planTurns();
  assert.equal(lastReply([...t.write, ...t.ask].join("\n")), "A grid mode.");
  assert.equal(lastReply([...t.write, ...t.notice, t.text("The task finished.")].join("\n")), "The task finished.", "a turn a notice started");
  assert.equal(lastReply(t.other.join("\n")), "Fixed.");
});
test("history: each turn that wrote or changed the plan carries it", () => {
  const t = planTurns();
  assert.deepEqual(history([...t.write, ...t.ask, ...t.edit].join("\n"), 10).map((x) => x.reply), [
    "Changed.\n\n---\n\n# Plan\n\n1. no dense, $& kept",
    "A grid mode.",
    "The draft is open in the sidebar.\n\n---\n\n# Plan\n\n1. use dense",
  ]);
});

test("lastReply: a compaction's summary after the reply is no turn boundary — the reply is still the transcript's, not the screen's", () => {
  const J = (o) => JSON.stringify(o);
  const jsonl = [
    J({ type: "user", message: { role: "user", content: "draw the table" } }),
    J({ type: "assistant", message: { content: [{ type: "text", text: "| a | b |\n|---|---|\n| 1 | 2 |" }] } }),
    J({ type: "system", subtype: "turn_duration" }),
    J({ type: "user", isCompactSummary: true, isVisibleInTranscriptOnly: true, message: { role: "user", content: "This session is being continued from a previous conversation…" } }),
    J({ type: "permission-mode" }),
  ].join("\n");
  assert.equal(lastReply(jsonl), "| a | b |\n|---|---|\n| 1 | 2 |");
  assert.equal(turnEnded(jsonl), true);
  assert.equal(history(jsonl, 5).length, 1, "the summary starts no turn");
});

test("Codex screen keeps nested bullets, table and code, without the composer or wrapped footer", () => {
  const screen = [
    "✨ Update available! 0.178.0 -> 0.179.0", "• 上一条回复", "› 支持图片吗？", "▸ Worked for 26s • 8:51 PM",
    "• 支持！", "", "  功能          支持情况", "  ────────────  ────────────", "  接收图片      ✅",
    "", "      {", '        "input": []', "      }", "", "  • △ 拍照", "  • × 发送 — 文字和照片一起发送",
    "", "  无需额外接入 OpenAI API。", "", "› Ask Codex to do anything", "", "  GPT-6.3-Astra medium · ~/Workspace",
    "  ← for agents · ? for shortcuts",
  ].join("\n");
  assert.equal(extract(screen, "done", { app: "codex" }), [
    "支持！", "", "功能          支持情况", "────────────  ────────────", "接收图片      ✅",
    "", "    {", '      "input": []', "    }", "", "- △ 拍照", "- × 发送 — 文字和照片一起发送", "", "无需额外接入 OpenAI API。",
  ].join("\n"));
  assert.equal(extract("OpenAI Codex\n› Ask Codex to do anything", "done", { app: "codex" }), "");
});

test("Codex composer and status stay out of chat even during a partial redraw", () => {
  const input = "› Ask Codex to do anything";
  const status = "GPT-6.3-Astra medium · ~/Workspace/shinazabu · 修复升级状态与截图误读 ← for agents · ? for shortcuts";
  const answer = "保留正文里的 GPT-6.3-Astra 和项目路径。";
  for (const tail of [input + "\n\n" + status, "  " + input + "\n" + status, status, status.replace("←", "\n←")]) {
    assert.equal(extract("• " + answer + "\n\n" + tail, "done", { app: "codex" }), answer);
  }
  assert.equal(extract("• " + answer + "\n" + input + "\n\n" + status, "done"), answer);
  assert.equal(extract(input + "\n\n" + status, "done", { app: "codex" }), "");
});

test("Codex rollout pairs response_item inputs with replies and skips injected context and duplicate events", () => {
  const user = (...parts) => L({ timestamp: "2026-12-18T20:00:00Z", type: "response_item", payload: {
    type: "message", role: "user", content: parts.map((text) => ({ type: "input_text", text })),
  } });
  const event = (type, extra) => L({ type: "event_msg", payload: { type, ...extra } });
  const turns = codexHistory([
    event("task_started"), user("# AGENTS.md instructions for /f"), user("<environment_context>cwd</environment_context>"),
    user("第一问", "第二行"), event("task_complete", { last_agent_message: "第一答" }),
    event("task_started"), user("取消的问题"), event("turn_aborted"),
    event("task_started"), user("第二问"), event("user_message", { message: "第二问" }), user("补充"),
    event("task_complete", { last_agent_message: "第二答" }),
  ].join("\n"), 5);
  assert.deepEqual(turns.map((t) => [t.prompt, t.reply, t.last]), [
    ["第二问\n\n补充", "第二答", true], ["第一问\n第二行", "第一答", false],
  ]);
  assert.equal(turns[1].promptAt, Date.parse("2026-12-18T20:00:00Z"));
});

test("screen fallback keeps the final message before a trailing tool and skips the draft", () => {
  const text = ["● earlier", "● Read(foo)", "● final", "  next line", "● Bash(ls)", "  output", "─".repeat(30), "❯ draft"].join("\n");
  assert.equal(extract(text, "done"), "final\nnext line");
  assert.equal(extract("● no tools\n  ✻ Thinking…\n  ⎿  Tip: something", "done"), "no tools");
});

test("Claude reply stops at a tool result but survives an unfinished trailing tool call", () => {
  const assistant = (block) => L({ type: "assistant", message: { content: [block] } });
  const first = assistant({ type: "text", text: "before" }) + "\n" + assistant({ type: "tool_use" });
  assert.equal(lastReply(first), "before");
  assert.equal(lastReply(first + "\n" + assistant({ type: "text", text: "after" })), "after");
  assert.equal(lastReply(first + "\n" + L({ type: "user", message: { content: [{ type: "tool_result" }] } })), "");
});

test("claudeModel: the newest answer's model and effort; not a subagent's or the client's own lines", () => {
  const a = (model, effort, extra = {}) => L({ type: "assistant", effort, message: { model, content: [] }, ...extra });
  assert.deepEqual(claudeModel([a("claude-opus-5-5", "medium"), a("claude-opus-5-6", "xhigh"), L({ type: "user", message: { content: "hi" } }),
    a("claude-haiku-5-5", "low", { isSidechain: true }), a("<synthetic>")].join("\n")), { model: "Opus 5.6", effort: "Xhigh" });
  const name = (id) => claudeModel(a(id)).model;
  assert.equal(name("claude-haiku-4-5-20251001"), "Haiku 4.5");
  assert.equal(name("claude-sonnet-4-20250514"), "Sonnet 4");
  assert.equal(name("us.anthropic.claude-opus-5-6-v1:0"), "Opus 5.6");
  assert.equal(name("glm-5"), "glm-5");
  assert.equal(claudeModel(a("claude-opus-5-6")).effort, null, "an older log without effort");
  assert.equal(claudeModel(""), null);
});

test("modelScript prints the session's last answers only", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "office-model-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const run = () => spawnSync("sh", ["-c", modelScript, "x", "77"], { env: { ...process.env, HOME: home }, encoding: "utf8" });
  assert.equal(run().status, 3);
  fs.mkdirSync(path.join(home, ".claude/sessions"), { recursive: true });
  fs.mkdirSync(path.join(home, ".claude/projects/-w-my-app"), { recursive: true });
  fs.writeFileSync(path.join(home, ".claude/sessions/77.json"), L({ pid: 77, sessionId: "s1", cwd: "/w/my.app" }));
  assert.equal(run().status, 3);
  const a = (model, extra = {}) => L({ type: "assistant", effort: "high", message: { model, content: [] }, ...extra });
  fs.writeFileSync(path.join(home, ".claude/projects/-w-my-app/s1.jsonl"), [
    a("claude-opus-5-6"), L({ type: "user", message: { content: "a \"type\":\"assistant\" quote" } }),
    ...Array(5).fill(a("claude-haiku-5-5", { isSidechain: true })), ...Array(5).fill(a("<synthetic>")),
  ].join("\n") + "\n");
  const out = run();
  assert.equal(out.status, 0);
  assert.equal(out.stdout.trim().split("\n").length, 1);
  assert.deepEqual(claudeModel(out.stdout), { model: "Opus 5.6", effort: "High" });
});

test("codexHistory: a question Codex does not wait for is the turn's reply, after its words", () => {
  const E = (type, extra, ts) => L({ timestamp: ts, type: "event_msg", payload: { type, ...extra } });
  const Q = E("item_completed", { item: { type: "AgentMessage", content: [{ type: "Text", text: "Which food?\n- Sushi\n- Ramen" }], delivery: "async", questions: [{ title: "Which food?", options: ["Sushi", "Ramen"] }] } }, "2026-01-01T00:01:30Z");
  const j = [E("user_message", { message: "ask me" }, "2026-01-01T00:01:00Z"), Q, E("task_complete", { last_agent_message: null }, "2026-01-01T00:02:00Z"),
    E("user_message", { message: "again" }, "2026-01-01T00:03:00Z"), Q, E("task_complete", { last_agent_message: "I looked." }, "2026-01-01T00:04:00Z")].join("\n");
  assert.deepEqual(codexHistory(j, 5).map((x) => [x.prompt, x.reply, x.last]), [["again", "I looked.\n\nWhich food?\n- Sushi\n- Ramen", true], ["ask me", "Which food?\n- Sushi\n- Ramen", false]]);
  assert.match(codexTranscriptScript, /"delivery":"async"/);
});
