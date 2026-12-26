// The script that asks an agent program for its limits, run in a real sh. The programs are stand-ins: no real one is ever called
// (PATH holds only the stand-ins and the system's tools, and $SHELL is a stand-in too).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const SCRIPT = fs.readFileSync(new URL("../src/services/usage-ask.sh", import.meta.url), "utf8");
const FILES = { claude: "claude", codex: "codex", antigravity: "agy", kiro: "kiro-cli" };
// what each stand-in answers to one line of input
const RPC = 'while IFS= read -r l; do printf "%s\\n" "$l" >>"$LOG/in"; case $l in ';

function office(t, programs, { late = {}, shell = "" } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "usage-ask-"))), dir = (n) => { const d = path.join(root, n); fs.mkdirSync(d); return d; };
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bin = dir("bin"), lateBin = dir("late"), log = dir("log"), tmp = dir("tmp"), home = dir("home");
  const put = (where, name, body) => fs.writeFileSync(path.join(where, name), `#!/bin/sh\nprintf '%s|' "$@" >>"$LOG/args"; echo >>"$LOG/args"; pwd -P >>"$LOG/cwd"\n${body}\n`, { mode: 0o755 });
  for (const [n, b] of Object.entries(programs)) put(bin, n, b);
  for (const [n, b] of Object.entries(late)) put(lateBin, n, b);
  fs.writeFileSync(path.join(root, "shell"), `#!/bin/sh\necho welcome\nPATH="${lateBin}:$PATH"; export PATH; ${shell || ":"}\nshift; eval "$@"\n`, { mode: 0o755 });
  const read = (n) => { try { return fs.readFileSync(path.join(log, n), "utf8").trim().split("\n"); } catch { return []; } };
  const ask = (app, deadline = 8, endWhen = null) => new Promise((done) => {
    const t0 = Date.now(), c = spawn(process.env.USAGE_TEST_SH ?? "/bin/sh", ["-c", SCRIPT, "shinazabu-usage", app, String(deadline)], { env: { PATH: `${bin}:/usr/bin:/bin`, HOME: home, TMPDIR: tmp, SHELL: path.join(root, "shell"), LOG: log }, stdio: ["ignore", "pipe", "pipe"] });
    if (endWhen) { const w = setInterval(() => { if (endWhen(read("in"))) { clearInterval(w); c.kill("SIGTERM"); } }, 50); c.on("close", () => clearInterval(w)); }
    let out = ""; c.stdout.on("data", (d) => { out += d; });
    c.on("close", (code) => done({ code, out: out.trim(), s: (Date.now() - t0) / 1000, args: read("args"), input: read("in"), cwd: read("cwd"), left: fs.readdirSync(tmp), tmp, pids: read("pids") }));
  });
  return { ask, put: (name, text) => fs.writeFileSync(path.join(lateBin, name), text, { mode: 0o755 }) };
}
const alive = (pid) => { try { process.kill(Number(pid), 0); return true; } catch { return false; } };
const clean = (r) => { assert.deepEqual(r.left, []); for (const d of r.cwd) assert.ok(d.startsWith(r.tmp + "/"), d); };

const CLAUDE = `cat >>"$LOG/in"; echo '{"type":"system"}'; echo '{"type":"control_response","n":1}'`;
const CODEX = `${RPC} *'"id":1'*) echo '{"id":1,"result":{}}';; *'"id":2'*) echo '{"id":2,"result":{"n":1}}';; esac; done`;
const AGY = (version) => `case $1 in --version) echo "agy ${version}";; -p) echo "{\\"status\\":\\"SUCCESS\\"}";; esac`;
const KIRO = (last) => `[ "$1" = acp ] || exit 0
${RPC} *'"id":1'*) echo '{"jsonrpc":"2.0","result":{},"id":1}';; *'"id":2'*) echo '{"method":"note","params":{"sessionId":"wrong"}}'; echo '{"jsonrpc":"2.0","result":{"sessionId":"ab-12"},"id":2}';; *'"id":3'*) echo '${last}';; esac; done`;

test("Claude: one control request, no session kept", async (t) => {
  const r = await office(t, { claude: CLAUDE }).ask("claude");
  assert.deepEqual([r.code, r.out], [0, '{"type":"control_response","n":1}']);
  assert.deepEqual(r.args, ["-p|--safe-mode|--no-session-persistence|--input-format|stream-json|--output-format|stream-json|--verbose|"]);
  const [q, ...more] = r.input.map((l) => JSON.parse(l));
  assert.deepEqual([q.type, q.request, more], ["control_request", { subtype: "get_usage", skip_behaviors: true }, []]);
  clean(r);
});

test("Codex: the app server's limits; it is ended afterwards", async (t) => {
  const r = await office(t, { codex: `echo $$ >"$LOG/pids"\n${CODEX}\nsleep 60` }).ask("codex");
  assert.deepEqual([r.code, r.out, r.args], [0, '{"id":2,"result":{"n":1}}', ["app-server|"]]);
  assert.deepEqual(r.input.map((l) => JSON.parse(l).method), ["initialize", "initialized", "account/rateLimits/read"]);
  assert.ok(r.s < 6 && !alive(r.pids[0]), `${r.s} s`); clean(r);
});

test("Antigravity: signed in and new enough, or /usage is never sent", async (t) => {
  const r = await office(t, { agy: AGY("1.1.11") }).ask("antigravity");
  assert.deepEqual([r.code, r.out], [0, '{"status":"SUCCESS"}']); clean(r);
  assert.deepEqual(r.args.map((a) => a.replace(/--log-file\|[^|]*\|/, "")), ["--version|", "models|", "-p|/usage|--output-format|json|"]);
  for (const agy of [AGY("1.1.10"), AGY("0.9.99"), "echo what", `case "$*" in *models) exit 1;; esac\n${AGY("2.0.0")}`]) {
    const o = await office(t, { agy }).ask("antigravity");
    assert.deepEqual([o.code, o.out], [3, ""]); assert.ok(!o.args.some((a) => a.includes("|/usage|")), o.args.join()); clean(o);
  }
});

test("Kiro: only the usage command, never a prompt; its session is deleted, also after an error", async (t) => {
  for (const last of ['{"jsonrpc":"2.0","result":{"success":true},"id":3}', '{"jsonrpc":"2.0","error":{"code":1},"id":3}']) {
    const r = await office(t, { "kiro-cli": KIRO(last) }).ask("kiro");
    assert.deepEqual([r.code, r.out], [0, last]);
    assert.deepEqual(r.args, ["acp|--agent-engine|v2|", "chat|--delete-session|ab-12|"]);
    const sent = r.input.map((l) => JSON.parse(l));
    assert.deepEqual(sent.map((m) => m.method), ["initialize", "session/new", "_kiro.dev/commands/execute"]);
    assert.deepEqual([sent[1].params, sent[2].params], [{ cwd: r.cwd[0], mcpServers: [] }, { sessionId: "ab-12", command: { command: "usage", args: {} } }]);
    clean(r);
  }
});

test("Kiro: silent after the session began: the session is deleted all the same", async (t) => {
  const r = await office(t, { "kiro-cli": KIRO("").replace(`echo ''`, ":") }).ask("kiro", 2);
  assert.equal(r.code, 1); assert.equal(r.args.at(-1), "chat|--delete-session|ab-12|"); clean(r);
});

test("not installed", async (t) => {
  await Promise.all(Object.keys(FILES).map(async (app) => { const r = await office(t, {}).ask(app); assert.deepEqual([app, r.code, r.out], [app, 127, ""]); clean(r); }));
});

test("a program that hangs is ended at the deadline, with what it started", async (t) => {
  const hang = `trap '' TERM; sleep 60 & echo $$ >>"$LOG/pids"; echo $! >>"$LOG/pids"; wait; sleep 60`;
  await Promise.all(Object.entries(FILES).map(async ([app, file]) => {
    const r = await office(t, { [file]: hang }).ask(app, 2);
    assert.ok([1, 3].includes(r.code) && r.out === "", `${app} ${r.code}`); assert.ok(r.s < 5, `${app} ${r.s} s`);
    assert.ok(r.pids.length >= 2); for (const p of r.pids) assert.ok(!alive(p), `${app}: ${p} still runs`); clean(r);
  }));
});

test("a program that ends without an answer", async (t) => {
  await Promise.all(Object.entries(FILES).map(async ([app, file]) => { const r = await office(t, { [file]: "exit 1" }).ask(app); assert.ok([1, 3].includes(r.code) && r.out === "" && r.s < 4, `${app} ${r.code} ${r.s}`); clean(r); }));
});

test("found only by the person's login shell", async (t) => {
  const r = await office(t, {}, { late: { claude: CLAUDE } }).ask("claude");
  assert.deepEqual([r.code, r.out], [0, '{"type":"control_response","n":1}']); clean(r);
});

test("the login shell's whole PATH counts: an alias, or a program whose interpreter is elsewhere", async (t) => {
  const o = office(t, {}, { late: { codex: CODEX, interp: 'exec /bin/sh "$@"' }, shell: 'alias codex="codex --mine"; command() { [ "$1" = -v ] && echo "alias codex=mine"; }' });
  assert.equal((await o.ask("codex")).code, 0);
  const w = office(t, {}, { late: { interp: 'exec /bin/sh "$@"' } }); w.put("claude", `#!/usr/bin/env interp\n${CLAUDE}\n`);
  assert.equal((await w.ask("claude")).code, 0);
});

test("a login shell that is too slow says nothing about what is installed", async (t) => {
  const r = await office(t, {}, { shell: "sleep 30" }).ask("codex", 2);
  assert.equal(r.code, 1); assert.ok(r.s < 6); clean(r);
});

test("Kiro: ended from outside while it is asked, the session is deleted all the same", async (t) => {
  const r = await office(t, { "kiro-cli": KIRO("").replace("echo ''", "sleep 30") }).ask("kiro", 20, (l) => l.some((x) => x.includes("commands/execute")));
  assert.equal(r.code, 1); assert.deepEqual(r.args.at(-1), "chat|--delete-session|ab-12|"); assert.ok(r.s < 10); clean(r);
});

test("Antigravity: an old one that announces a new version stays old", async (t) => {
  const r = await office(t, { agy: AGY("1.1.5").replace('echo "agy', 'echo "A new version 1.2.0 is available"; echo "agy') }).ask("antigravity");
  assert.equal(r.code, 3); assert.ok(!r.args.some((a) => a.includes("/usage")));
});
