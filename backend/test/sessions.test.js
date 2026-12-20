import { test } from "node:test";
import assert from "node:assert/strict";
import { claudeDir, sessionScript, parseSessions, listSessions, resumeArgv, RESUME_ID } from "../src/services/sessions.js";

const J = (o) => JSON.stringify(o);
const cUser = (content, extra = {}) => J({ type: "user", message: { role: "user", content }, ...extra });
const ts = (iso) => J({ type: "assistant", timestamp: iso });

test("claudeDir: every non-alphanumeric char becomes '-'", () => {
  assert.equal(claudeDir("/Users/a/x.y"), "-Users-a-x-y");
  assert.equal(claudeDir("/Users/me/我的 项目"), "-Users-me------"); // "/", 我, 的, " ", 项, 目
});

test("claude: ai-title wins; tool results, commands and meta lines are skipped; newest first", () => {
  const out = [
    "@now 2000000000",
    "@@aaa.jsonl",
    cUser("<command-name>/clear</command-name>"),
    cUser([{ type: "tool_result", content: "x" }]),
    cUser("hidden", { isMeta: true }),
    cUser("  fix   the\nhire form  "),
    ts("2026-12-01T00:00:00Z"),
    "@@bbb.jsonl",
    J({ type: "ai-title", aiTitle: "App 静态网页发布", sessionId: "bbb" }),
    cUser("whatever"),
    ts("2026-12-05T00:00:00Z"),
  ].join("\n");
  assert.deepEqual(parseSessions("claude", "/f", out), [
    { id: "bbb", title: "App 静态网页发布", time: Date.parse("2026-12-05T00:00:00Z") },
    { id: "aaa", title: "fix the hire form", time: Date.parse("2026-12-01T00:00:00Z") },
  ]);
});

test("claude: a busy session is filtered out before taking three", () => {
  const block = (id, day) => [`@@${id}.jsonl`, cUser(`task ${id}`), ts(`2026-12-0${day}T00:00:00Z`)];
  const out = ["@now 1", "@busy s4", ...block("s1", 1), ...block("s2", 2), ...block("s3", 3), ...block("s4", 4)].join("\n");
  assert.deepEqual(parseSessions("claude", "/f", out).map((s) => s.id), ["s3", "s2", "s1"]);
});

test("claude: a truncated last line still gives the time; long titles are cut to 80", () => {
  const out = ["@@x.jsonl", cUser("a".repeat(200)), `{"type":"assistant","timestamp":"2026-12-02T00:00:00Z","message":{"content":"tru`].join("\n");
  const [s] = parseSessions("claude", "/f", out);
  assert.equal(s.time, Date.parse("2026-12-02T00:00:00Z"));
  assert.equal(s.title.length, 80);
});

const meta = (id, cwd, iso) => `{"timestamp":"${iso}","type":"session_meta","payload":{"session_id":"${id}","id":"${id}","timestamp":"${iso}","cwd":"${cwd}","base_instructions":"very lo`;
const cxUser = (text) => J({ type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text }] } });

test("codex: thread_name wins; otherwise injected context and AGENTS.md are skipped; other folders dropped", () => {
  const out = [
    "@now 1",
    "@@/h/.codex/sessions/2026/12/01/rollout-a.jsonl",
    meta("A", "/f", "2026-12-01T00:00:00Z"),
    cxUser("<environment_context>\n<cwd>/f</cwd>"),
    cxUser("# AGENTS.md instructions for /f"),
    cxUser("跑一下测试"),
    J({ timestamp: "2026-12-01T01:00:00Z", type: "event_msg" }),
    "@@/h/.codex/sessions/2026/12/02/rollout-b.jsonl",
    meta("B", "/f", "2026-12-02T00:00:00Z"),
    cxUser("first"),
    J({ timestamp: "2026-12-02T01:00:00Z", type: "event_msg" }),
    J({ id: "B", thread_name: "Fix the shader", updated_at: "x" }),
    "@@/h/.codex/sessions/2026/12/03/rollout-c.jsonl",
    meta("C", "/f/sub", "2026-12-03T00:00:00Z"),
    cxUser("elsewhere"),
  ].join("\n");
  assert.deepEqual(parseSessions("codex", "/f", out), [
    { id: "B", title: "Fix the shader", time: Date.parse("2026-12-02T01:00:00Z") },
    { id: "A", title: "跑一下测试", time: Date.parse("2026-12-01T01:00:00Z") },
  ]);
});

test("codex: @busy drops a resumed id; @proc drops only the session that started right after the process", () => {
  const now = Date.parse("2026-12-05T12:00:00Z") / 1000;
  const blk = (id, iso) => [`@@/s/rollout-${id}.jsonl`, meta(id, "/f", iso), cxUser(`t ${id}`)];
  const out = [
    `@now ${now}`,
    "@busy R",
    "@proc 01:00:00", // started 11:00:00
    ...blk("OLD", "2026-12-05T10:00:00Z"),
    ...blk("R", "2026-12-05T10:30:00Z"),
    ...blk("LIVE", "2026-12-05T11:00:03Z"),
    ...blk("LATER", "2026-12-05T11:30:00Z"),
  ].join("\n");
  assert.deepEqual(parseSessions("codex", "/f", out).map((s) => s.id).sort(), ["LATER", "OLD"]);
});

test("antigravity: sessions of the folder from the metadata cache; busy = STATUS not idle", () => {
  const md = { conversations: {
    a: { summary: { ID: "a1", Title: "", Preview: "编写说明", UpdatedAt: "2026-12-01T00:00:00Z", WorkspaceURIs: ["file:///Users/me/%E6%88%91%20x"] } },
    b: { summary: { ID: "b2", Title: "Plan review", Preview: "p", UpdatedAt: "2026-12-03T00:00:00Z", WorkspaceURIs: ["file:///Users/me/我 x"] } },
    c: { summary: { ID: "c3", Title: "Running", Preview: "p", UpdatedAt: "2026-12-04T00:00:00Z", WorkspaceURIs: ["file:///Users/me/我 x"] } },
    d: { summary: { ID: "d4", Title: "Other", Preview: "p", UpdatedAt: "2026-12-05T00:00:00Z", WorkspaceURIs: ["file:///Users/me/other"] } },
  } };
  const out = [
    "@now 1", "@@meta", JSON.stringify(md, null, 2), "@@status",
    "Saved conversations: 3 (total 1 MB)", "",
    "ID                                    SIZE      MODIFIED          STATUS  TITLE",
    "b2                                    448.0 KB  2026-10-21 15:30  idle    Plan review",
    "c3                                    448.0 KB  2026-10-21 15:30  running Running",
  ].join("\n");
  assert.deepEqual(parseSessions("antigravity", "/Users/me/我 x", out), [
    { id: "b2", title: "Plan review", time: Date.parse("2026-12-03T00:00:00Z") },
    { id: "a1", title: "编写说明", time: Date.parse("2026-12-01T00:00:00Z") },
  ]);
});

test("kiro: local sessions of the folder from --list-sessions; not idle → in use; \"New Session\" is no title", () => {
  const list = [{ cwd: "/f", complete: true, sessions: [
    { sessionId: "sess_a", source: "v3", title: "Fix the build", updatedAt: "2026-12-01T00:00:00Z", executionTarget: "local", status: "idle" },
    { sessionId: "sess_b", source: "v3", title: "New Session", updatedAt: "2026-12-03T00:00:00Z", executionTarget: "local", status: "idle" },
    { sessionId: "sess_c", source: "v3", title: "Busy", updatedAt: "2026-12-04T00:00:00Z", executionTarget: "local", status: "running" },
    { sessionId: "sess_d", source: "v3", title: "Cloud", updatedAt: "2026-12-05T00:00:00Z", executionTarget: "cloud", status: "idle" },
    { sessionId: "-x", title: "flag", updatedAt: "2026-12-06T00:00:00Z", status: "idle" },
    { sessionId: "v2-old", source: "v2", title: "Older", updatedAt: "2026-11-01T00:00:00Z" },
  ] }];
  const out = ["@now 1", "@@list", "warning: something", JSON.stringify(list, null, 2)].join("\n");
  assert.deepEqual(parseSessions("kiro", "/f", out), [
    { id: "sess_b", title: "", time: Date.parse("2026-12-03T00:00:00Z") },
    { id: "sess_a", title: "Fix the build", time: Date.parse("2026-12-01T00:00:00Z") },
    { id: "v2-old", title: "Older", time: Date.parse("2026-11-01T00:00:00Z") },
  ]);
  assert.deepEqual(parseSessions("kiro", "/f", "@now 1\n@@list\nerror: not logged in"), []);
});

test("kiro script: runs kiro-cli from inside the folder; a missing folder prints nothing", async () => {
  const { execFileSync } = await import("node:child_process");
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sess-")));
  const folder = path.join(dir, "it's here");
  fs.mkdirSync(folder); fs.mkdirSync(path.join(dir, "bin"));
  fs.writeFileSync(path.join(dir, "bin", "kiro-cli"), `#!/bin/sh\necho "[{\\"cwd\\":\\"$(pwd)\\",\\"args\\":\\"$*\\"}]"\n`, { mode: 0o755 });
  const run = (f) => execFileSync("sh", ["-c", sessionScript("kiro"), "x", f], { env: { PATH: `${path.join(dir, "bin")}:/usr/bin:/bin`, HOME: dir }, encoding: "utf8" });
  const out = run(folder).split("\n");
  assert.equal(out[1], "@@list");
  assert.deepEqual(JSON.parse(out[2]), [{ cwd: folder, args: "chat --list-sessions -f json" }]);
  assert.equal(run(path.join(dir, "nope")), "");
  fs.rmSync(dir, { recursive: true });
});

test("sessionScript: null for other apps; the folder is passed as an argument, never inside the script", () => {
  assert.equal(sessionScript("shell"), null);
  for (const app of ["claude", "codex", "antigravity", "kiro"]) assert.equal(typeof sessionScript(app), "string");
});

test("listSessions: argv carries the folder (claude: its project dir); failures and other apps → []", async () => {
  const calls = [];
  const exec = async (machine, argv) => { calls.push([machine, argv]); return ["@@x.jsonl", cUser("hi"), ts("2026-12-01T00:00:00Z")].join("\n"); };
  const r = await listSessions({ machine: "vps", folder: "/it's here", app: "claude" }, exec);
  assert.deepEqual(r.sessions.map((s) => s.id), ["x"]);
  assert.deepEqual(calls[0][1].slice(0, 2), ["sh", "-c"]);
  assert.deepEqual(calls[0][1].slice(3), ["x", "-it-s-here"]);
  assert.equal(calls[0][0], "vps");
  await listSessions({ machine: null, folder: "/f", app: "codex" }, exec);
  assert.deepEqual(calls[1][1].slice(3), ["x", "/f"]);
  assert.deepEqual(await listSessions({ machine: null, folder: "/f", app: "claude" }, async () => { throw new Error("offline"); }), { sessions: [] });
  let called = false;
  assert.deepEqual(await listSessions({ machine: null, folder: "/f", app: "shell" }, async () => { called = true; return ""; }), { sessions: [] });
  assert.equal(called, false);
  assert.deepEqual(await listSessions({ machine: null, folder: "rel", app: "claude" }, exec), { sessions: [] });
});

test("resumeArgv and RESUME_ID", () => {
  assert.deepEqual(resumeArgv("claude", "abc"), ["claude", "--resume", "abc"]);
  assert.deepEqual(resumeArgv("codex", "abc-1"), ["codex", "--no-daemon", "-c", "check_for_update_on_startup=false", "resume", "abc-1"]);
  assert.deepEqual(resumeArgv("antigravity", "a.b_c"), ["agy", "--conversation", "a.b_c"]);
  assert.deepEqual(resumeArgv("kiro", "sess_1"), ["kiro-cli", "chat", "--resume-id", "sess_1"]);
  assert.equal(resumeArgv("shell", "abc"), null);
  assert.equal(RESUME_ID.test("a;rm"), false);
  assert.equal(RESUME_ID.test("a b"), false);
  assert.equal(RESUME_ID.test(""), false);
});

test("codex script: only a codex CLI counts (not ChatGPT helpers or files under ~/.codex); resume <id> marks it busy", async () => {
  const { execFileSync } = await import("node:child_process");
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sess-"));
  fs.mkdirSync(path.join(dir, "bin"));
  fs.writeFileSync(path.join(dir, "bin", "ps"), `#!/bin/sh
cat <<'X'
  101 01:00 /opt/homebrew/bin/codex --no-daemon resume aaa-1
  102 01:00 node /usr/local/lib/node_modules/@openai/codex/bin/codex.js resume bbb-2 fix it
  103 01:00 /Users/me/.codex/plugins/cache/host resume zzz-9
  104 01:00 /Applications/ChatGPT.app/Contents/Updater com.openai.codex resume yyy-8
  105 01:00 codex resume ccc-3
X
`, { mode: 0o755 });
  const out = execFileSync("sh", ["-c", sessionScript("codex"), "x", "/nowhere"], { env: { PATH: `${path.join(dir, "bin")}:/usr/bin:/bin`, HOME: dir }, encoding: "utf8" });
  assert.deepEqual(out.split("\n").filter((l) => l.startsWith("@busy")).sort(), ["@busy aaa-1", "@busy bbb-2", "@busy ccc-3"]);
  fs.rmSync(dir, { recursive: true });
});

test("codex script: a fresh codex process whose cwd is the folder shows up as @proc", async () => {
  const { execFileSync, spawn } = await import("node:child_process");
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sess-")));
  const folder = path.join(dir, "my dir");
  fs.mkdirSync(folder); fs.mkdirSync(path.join(dir, "bin"));
  const proc = spawn("sleep", ["30"], { cwd: folder });
  try {
    fs.writeFileSync(path.join(dir, "bin", "ps"), `#!/bin/sh\necho "  ${proc.pid} 00:07 /opt/homebrew/bin/codex --no-daemon"\n`, { mode: 0o755 });
    const out = execFileSync("sh", ["-c", sessionScript("codex"), "x", folder], { env: { PATH: `${path.join(dir, "bin")}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: dir }, encoding: "utf8" });
    assert.deepEqual(out.split("\n").filter((l) => l.startsWith("@proc")), ["@proc 00:07"]);
  } finally { proc.kill(); fs.rmSync(dir, { recursive: true }); }
});

test("claude: a session that ended with a cost-state line (no timestamp) still gets its last activity time", () => {
  const out = [
    "@@a.jsonl", cUser("first"), J({ type: "user", timestamp: "2026-12-01T00:00:00Z", message: { content: "x" } }),
    "@last 2026-12-08T02:17:00Z", J({ type: "cost-state" }),
  ].join("\n");
  assert.equal(parseSessions("claude", "/f", out)[0].time, Date.parse("2026-12-08T02:17:00Z"));
});

test("RESUME_ID: an id never starts with '-' (it would read as a flag)", () => {
  assert.equal(RESUME_ID.test("--dangerously-skip-permissions"), false);
  assert.equal(RESUME_ID.test("-x"), false);
  assert.equal(RESUME_ID.test("0a-b"), true);
});

test("claude script: a live process's busy session is its current one, not one in formerNames", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const home = mkdtempSync(join(tmpdir(), "ho-sessions-"));
  try {
    mkdirSync(join(home, ".claude/sessions"), { recursive: true });
    // this test's own pid: alive for kill -0
    writeFileSync(join(home, `.claude/sessions/${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: "now-1", cwd: "/w", formerNames: [{ name: "old", sessionId: "old-0" }] }));
    const out = execFileSync("sh", ["-c", sessionScript("claude"), "x", claudeDir("/w")], { env: { ...process.env, HOME: home } }).toString();
    assert.match(out, /^@busy now-1$/m);
    assert.doesNotMatch(out, /@busy old-0/);
  } finally { rmSync(home, { recursive: true, force: true }); }
});
