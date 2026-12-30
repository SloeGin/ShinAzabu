// Orca's command line, read with care (sources/orca/cli.js, find.js, shapes.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeOrca } from "./fake-orca.js";
import { findOrca } from "../src/sources/orca/find.js";
import { OrcaCli } from "../src/sources/orca/cli.js";
import * as shapes from "../src/sources/orca/shapes.js";

const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "orca-")); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const BOT = { id: "b1", name: "Ada", agent: "claude", paused: false, linked: [], specialty: null, chats: { count: 1, home: true } };
const CHAT = { id: "c1", title: "Home", lastActivityAt: 5, lastAsked: "hi", lastSaid: "yo", home: true, closed: false };
function setup(t, state = {}, opts = {}) {
  const orca = makeOrca(tmp(t), { running: true, bots: [BOT], chats: { b1: [CHAT] }, ...state }), said = [];
  return { orca, said, cli: new OrcaCli({ bin: orca.bin, log: (...a) => said.push(a.join(" ")), ...opts }) };
}

test("where orca is: named, in the app, on the PATH; a program written in python is the screen reader and never taken", (t) => {
  const d = tmp(t), put = (rel, head) => { const p = path.join(d, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, `${head}\n`, { mode: 0o755 }); return p; };
  const reader = put("a/orca", "#!/usr/bin/python3"), real = put("b/orca", "#!/usr/bin/env bash\nexec node /opt/Orca/resources/app.asar.unpacked/out/cli/index.js");
  assert.equal(findOrca({ SHINAZABU_ORCA: real }, "darwin", d), real);
  assert.equal(findOrca({ SHINAZABU_ORCA: path.join(d, "nothing") }, "darwin", d), null, "named and not there: no other is taken");
  assert.equal(findOrca({ PATH: path.dirname(reader) }, "linux", d), null);
  assert.equal(findOrca({ PATH: `${path.dirname(reader)}:${path.dirname(real)}` }, "linux", d), real);
  const own = put("Applications/Orca.app/Contents/Resources/bin/orca", "#!/usr/bin/env bash");
  assert.ok([own, "/Applications/Orca.app/Contents/Resources/bin/orca"].includes(findOrca({ PATH: "" }, "darwin", d)));
});

test("each question is its command, and nothing else", async (t) => {
  const { orca, cli } = setup(t, { projects: [{ id: "p1", displayName: "Lasso" }], agents: [{ orcaSessionId: "c1", kind: "chat", agent: "claude", state: "working", updatedAt: 9 }], reads: { c1: [{ kind: "message", role: "user", text: "hi" }] } });
  assert.equal(await cli.status(), "ready");
  assert.deepEqual(await cli.bots(), [{ id: "b1", name: "Ada", agent: "claude", paused: false, specialty: "" }]);
  assert.deepEqual(await cli.chats("b1"), [{ id: "c1", title: "Home", at: 5, home: true, closed: false, lastAsked: "hi", lastSaid: "yo" }]);
  assert.deepEqual(await cli.agents(), [{ id: "c1", agent: "claude", state: "working", at: 9, said: "" }]);
  assert.deepEqual(await cli.projects(), [{ id: "p1", name: "Lasso", repos: [] }]);
  assert.deepEqual(await cli.read("c1", 7), { entries: [{ kind: "message", role: "user", text: "hi" }], limited: false });
  assert.deepEqual(await cli.send("c1", "--now rm=1\n第二行"), { requestId: "req-1", queued: false });
  await cli.open("c1", "b1");
  assert.deepEqual(orca.calls(), [
    ["status", "--json"], ["bot", "list", "--json"], ["bot", "chats", "--bot=b1", "--json"], ["agent", "list", "--json"], ["project", "list", "--json"],
    ["agent", "read", "orca_session_id:c1", "--limit=7", "--json"], ["agent", "send", "--id=orca_session_id:c1", "--text=--now rm=1\n第二行", "--json"],
    ["bot", "chats", "open", "c1", "--bot=b1", "--focus", "--json"],
  ]);
});

test("a stopped Orca is no error", async (t) => {
  const { cli } = setup(t, { running: false });
  assert.equal(await cli.status(), "stopped");
  await assert.rejects(cli.bots(), { kind: "stopped" });
});

test("what cannot be used is left out; a missing list is an error of shape", () => {
  assert.deepEqual(shapes.chats({ chats: [{ title: "no id" }, null, 5, CHAT] }).map((c) => c.id), ["c1"]);
  assert.deepEqual(shapes.bots({ bots: [{ id: "x" }, { id: 5, name: "n" }] }), [{ id: "x", name: "x", agent: "", paused: false, specialty: "" }]);
  assert.deepEqual(shapes.agents({ agents: [{ orcaSessionId: "a", state: "levitating", updatedAt: "soon" }] }), [{ id: "a", agent: "", state: "idle", at: 0, said: "" }]);
  for (const f of [shapes.bots, shapes.chats, shapes.agents, shapes.projects, shapes.read]) for (const x of [null, {}, { bots: 5 }, []]) assert.throws(() => f(x), { kind: "shape" });
});

test("a refusal keeps Orca's words; no JSON is an error of shape; both leave the next call alone", async (t) => {
  const { orca, cli } = setup(t, { fail: { "bot list": "Not today", "agent list": "garbage" } });
  await assert.rejects(cli.bots(), { kind: "refused", message: "Not today" });
  await assert.rejects(cli.agents(), { kind: "shape" });
  orca.edit((s) => { s.fail = {}; });
  assert.equal((await cli.bots()).length, 1);
});

test("no answer in time: the process is ended, and a sent message is known by its request", async (t) => {
  const { orca, cli } = setup(t, { fail: { "agent list": "hang", "agent send": { code: "runtime_timeout", message: "lost", data: { orchestrationRequestId: "req-7" } } } }, { timeoutMs: 700, sendMs: 10000 });
  const t0 = Date.now();
  await assert.rejects(cli.agents(), { kind: "timeout" });
  assert.ok(Date.now() - t0 < 3000);
  await assert.rejects(cli.send("c1", "x"), { kind: "refused", requestId: "req-7" });
  orca.edit((s) => { s.fail = { "agent send": "hang" }; }); cli.sendMs = 700;
  await assert.rejects(cli.send("c1", "x"), { kind: "timeout" });
});

test("the same question asked twice at once is one process", async (t) => {
  const { orca, cli } = setup(t);
  await Promise.all([cli.agents(), cli.agents(), cli.chats("b1"), cli.chats("b1")]);
  assert.equal(orca.calls().length, 2);
});

test("a text too long is refused before anything runs", async (t) => {
  const { orca, cli } = setup(t);
  await assert.rejects(cli.send("c1", "字".repeat(70000)), { kind: "refused" });
  await assert.rejects(cli.send("c1", "a\0b"), { kind: "refused" });
  assert.deepEqual(orca.calls(), []);
});

test("projects and groups come from inside Orca; only what is needed leaves that process", async (t) => {
  const inner = { "bots.list": { bots: [{ id: "b1", projectId: "p1", secret: "s" }, { id: "b2" }] }, "bots.groups.list": { groups: [
    { id: "g1", name: "psv", members: [{ botId: "b1", sessionId: "bot-group-member-1" }, { botId: 5 }], latest: "text" }, { name: "no id" }, { id: "g2", name: "psv", members: [] }] } };
  const { orca, cli } = setup(t, { inner });
  assert.deepEqual(await cli.inner(), { projects: new Map([["b1", "p1"]]), groups: [{ id: "g1", name: "psv", members: [{ bot: "b1", chat: "bot-group-member-1" }] }, { id: "g2", name: "psv", members: [] }] });
  assert.deepEqual(orca.calls(), [["internal", "bots.list"], ["internal", "bots.groups.list"]]);
});

test("each inner answer can be missing on its own, and that is said once", async (t) => {
  const { orca, cli, said } = setup(t, { inner: { "bots.list": { bots: [{ id: "b1", projectId: "p1" }] } } });
  for (let i = 0; i < 2; i++) assert.deepEqual(await cli.inner(), { projects: new Map([["b1", "p1"]]), groups: null });
  assert.equal(said.length, 1);
  orca.edit((s) => { delete s.inner; });
  assert.deepEqual(await cli.inner(), { projects: new Map(), groups: null });
  fs.rmSync(path.join(path.dirname(orca.bin), "..", "app.asar.unpacked"), { recursive: true });
  assert.deepEqual(await cli.inner(), { projects: new Map(), groups: null });
});

test("a paired Orca named in the environment is not asked", async (t) => {
  let env; const { cli } = setup(t, {}, { env: { ...process.env, ORCA_ENVIRONMENT: "elsewhere", ORCA_PAIRING_CODE: "x", ORCA_CLI_COMMAND: "/x" }, spawn: (a, o) => { env = o.env; return Promise.resolve({ code: 0, stdout: '{"ok":true,"result":{"bots":[]}}' }); } });
  await cli.bots();
  assert.deepEqual(Object.keys(env).filter((k) => k.startsWith("ORCA_") && !(k in process.env)), []);
  assert.equal(env.ORCA_ENVIRONMENT, undefined);
});

test("on the PATH only what is plainly Orca is taken: a shell script around the screen reader is not", (t) => {
  const d = tmp(t), put = (p, text) => { const f = path.join(d, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `${text}\n`, { mode: 0o755 }); return f; };
  const reader = put("reader/orca", "#!/bin/sh\nexec /usr/lib/.orca-wrapped \"$@\""), binary = put("bin2/orca", "\x7fELF"), real = put("app/resources/bin/orca", "#!/bin/sh");
  fs.mkdirSync(path.join(d, "app/resources/app.asar.unpacked/out/cli"), { recursive: true }); fs.mkdirSync(path.join(d, "links")); fs.symlinkSync(real, path.join(d, "links/orca"));
  const script = put("script/orca", "#!/bin/sh\nexec node /opt/Orca/resources/app.asar.unpacked/out/cli/index.js \"$@\"");
  for (const f of [reader, binary]) { assert.equal(findOrca({ PATH: path.dirname(f) }, "linux", d), null, f); assert.equal(findOrca({ PATH: path.dirname(f) }, "darwin", path.join(d, "x")) === f, false); }
  assert.equal(findOrca({ PATH: path.join(d, "links") }, "linux", d), path.join(d, "links/orca")); assert.equal(findOrca({ PATH: path.dirname(script) }, "linux", d), script);
});
