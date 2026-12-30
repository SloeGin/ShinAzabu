import "./zh.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { feedDoc, feedRaw, newWorld, overHerdr } from "./over-herdr.js";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Actions, agentArgv } from "../src/services/actions.js";

// Keep default-mode cases independent of the developer's backend settings.
delete process.env.SHINAZABU_CODEX_SERVER;

const stubCore = (handlers) => {
  const calls = [];
  return { calls, async call(method, params) { calls.push({ method, params }); const h = handlers[method]; if (!h) throw new Error("no " + method); return typeof h === "function" ? h(params, calls) : h; } };
};
const room = (extra = {}) => ({ id: "sp1", machine: null, name: "R", folder: "/w", tabs: [{ id: "tb1", name: "" }], online: true, ...extra });
const mk = (core, extra = {}) => new Actions({ terminals: overHerdr(core), world: newWorld(), ...extra });
/** doc.get / doc.set for a herdr-app document holding space sp1 (tab tb1) */
const hireDoc = (extra = {}) => ({ "doc.get": { value: { spaces: [{ id: "sp1", name: "R", folder: "/w", tabs: [{ id: "tb1", name: "", root: { type: "row", id: "tb1", children: [] } }] }] }, version: 3 }, "doc.set": { version: 4 }, ...extra });
const spaceDoc = { spaces: [{ id: "spX", name: "", folder: "/x", future: 1, tabs: [] }], extra: { keep: "me" } };

test("send and interrupt", async () => {
  const core = stubCore({ "terminal.send": {}, "terminal.interrupt": {} });
  const a = mk(core);
  await a.send("m/t1", "hi");
  await a.interrupt("m/t1");
  assert.deepEqual(core.calls.map((c) => [c.method, c.params]), [["terminal.send", { terminal: "m/t1", text: "hi" }], ["terminal.interrupt", { terminal: "m/t1" }]]);
});

test("hire labels the terminal with ids without machine prefix", async () => {
  const core = stubCore({ "terminal.run": { address: "vps/t9" }, "terminal.send": {}, ...hireDoc() });
  const r = await mk(core).hire({ room: room({ id: "vps/sp1", machine: "vps", tabs: [{ id: "vps/tb1", name: "" }] }), app: "claude", task: "do it", name: "Ann" });
  assert.ok(!core.calls.some((c) => c.method === "terminal.send"), "no first task is sent any more");
  assert.equal(r.address, "vps/t9");
  const p = core.calls[0].params;
  assert.deepEqual(p.argv, agentArgv(["claude"]));
  assert.equal(p.cwd, "/w");
  assert.equal(p.on, "vps");
  assert.equal(p.labels["herdr.space"], "sp1");
  assert.match(p.labels["herdr.tab"], /^tb[0-9a-f]{32}$/, "a new tab, not the space's first one");
  assert.equal(p.labels["herdr.display"], "Ann");
  assert.equal(p.keep, true);
  assert.equal(p.no_parent, true);
});

test("hire shell: no argv, no on for local, no task send", async () => {
  const core = stubCore({ "terminal.run": { address: "t9" }, ...hireDoc() });
  await mk(core).hire({ room: room(), app: "shell" });
  const p = core.calls[0].params;
  assert.ok(!("argv" in p) && !("on" in p));
  assert.ok(!("herdr.display" in p.labels));
  assert.deepEqual(core.calls.map((c) => c.method), ["terminal.run", "doc.get", "doc.set"]);
  assert.ok(!("on" in core.calls[1].params) && !("on" in core.calls[2].params));
});

test("newRoom writes the doc with unknown fields preserved", async () => {
  let written;
  const core = stubCore({
    "terminal.run": { address: "t20" },
    "doc.get": { value: spaceDoc, version: 4 },
    "doc.set": (p) => { written = p; return { version: 5 }; },
  });
  const r = await mk(core).newRoom({ machine: null, folder: "/tmp/f", name: "New", app: "shell" });
  const run = core.calls[0];
  assert.equal(run.method, "terminal.run"); // terminal first
  assert.match(run.params.labels["herdr.space"], /^sp[0-9a-f]{32}$/);
  assert.match(run.params.labels["herdr.tab"], /^tb[0-9a-f]{32}$/);
  assert.equal(written.name, "herdr-app");
  assert.equal(written.version, 4);
  assert.deepEqual(written.value.extra, { keep: "me" });
  assert.equal(written.value.spaces[0].future, 1);
  assert.equal(written.value.spaces.length, 2);
  const sp = written.value.spaces[1];
  assert.equal(sp.id, run.params.labels["herdr.space"]);
  assert.equal(sp.name, "New");
  assert.equal(sp.folder, "/tmp/f");
  assert.equal(sp.tabs.length, 1);
  assert.equal(sp.tabs[0].id, run.params.labels["herdr.tab"]);
  assert.equal(sp.tabs[0].root.type, "row");
  assert.equal(sp.tabs[0].root.id, sp.tabs[0].id);
  assert.match(sp.tabs[0].root.children[0].id, /^p[0-9a-f]{32}$/);
  assert.deepEqual(sp.tabs[0].root.children[0].content, { terminal: "t20" });
  assert.equal(r.address, "t20");
  assert.equal(r.room, sp.id);
});

test("newRoom retries on version conflict and keeps the other writer's change", async () => {
  let gets = 0, sets = 0, last;
  const conflict = () => Object.assign(new Error("conflict"), { kind: "conflict" });
  const core = stubCore({
    "terminal.run": { address: "t20" },
    "doc.get": () => (++gets === 1 ? { value: spaceDoc, version: 4 } : { value: { ...spaceDoc, spaces: [...spaceDoc.spaces, { id: "spOther", tabs: [] }] }, version: 5 }),
    "doc.set": (p) => { sets++; if (sets === 1) throw conflict(); last = p; return { version: 6 }; },
  });
  await mk(core).newRoom({ machine: "vps", folder: "/f", name: "N", app: "shell" });
  assert.equal(gets, 2);
  assert.equal(last.version, 5);
  assert.deepEqual(last.value.spaces.map((s) => s.id).slice(0, 2), ["spX", "spOther"]);
  assert.equal(last.value.spaces.length, 3);
  assert.equal(last.on, "vps");
  assert.equal(core.calls.filter((c) => c.method === "terminal.run").length, 1);
});

test("newRoom gives up after 5 conflicts; other errors are not retried", async () => {
  const conflict = Object.assign(new Error("conflict"), { kind: "conflict" });
  let sets = 0;
  const core = stubCore({ "terminal.run": { address: "t1" }, "doc.get": { value: { spaces: [] }, version: 1 }, "doc.set": () => { sets++; throw conflict; } });
  await assert.rejects(mk(core).newRoom({ folder: "/f", app: "shell" }), /conflict/);
  assert.equal(sets, 5);
  sets = 0;
  const core2 = stubCore({ "terminal.run": { address: "t1" }, "doc.get": { value: { spaces: [] }, version: 1 }, "doc.set": () => { sets++; throw new Error("boom"); } });
  await assert.rejects(mk(core2).newRoom({ folder: "/f", app: "shell" }), /boom/);
  assert.equal(sets, 1);
});

test("newRoom with an agent: plain argv, never a send (the first task is gone)", async () => {
  const core = stubCore({ "terminal.run": { address: "t1" }, "doc.get": { value: null, version: 0 }, "doc.set": { version: 1 }, "terminal.send": {} });
  await mk(core).newRoom({ folder: "/f", app: "codex", task: "go" });
  assert.deepEqual(core.calls[0].params.argv.slice(-5, -2), ["codex", "sh", "-c"]);
  assert.equal(core.calls[0].params.argv.at(-1), "shinazabu-codex-pane");
  await mk(core).newRoom({ folder: "/f", app: "kiro" });
  assert.deepEqual(core.calls.filter((c) => c.method === "terminal.run").at(-1).params.argv, agentArgv(["kiro-cli", "chat"]));
  assert.ok(!core.calls.some((c) => c.method === "terminal.send"));
  const set = core.calls.find((c) => c.method === "doc.set");
  assert.equal(set.params.value.spaces.length, 1);
});

test("newRoom and hire support antigravity (argv: ['agy'])", async () => {
  const core = stubCore({ "terminal.run": { address: "t1" }, "doc.get": { value: { spaces: [{ id: "sp1", tabs: [] }] }, version: 0 }, "doc.set": { version: 1 }, "terminal.send": {} });
  await mk(core).newRoom({ folder: "/f", app: "antigravity", task: "hello" });
  assert.deepEqual(core.calls[0].params.argv, agentArgv(["agy"]));
  core.calls.length = 0;
  await mk(core).hire({ room: { id: "sp1", folder: "/f", machine: null, tabs: [{ id: "tb1" }] }, app: "antigravity" });
  assert.deepEqual(core.calls[0].params.argv, agentArgv(["agy"]));
});

test("agentArgv: on PATH it execs the agent; off PATH it goes through the login shell", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-argv-"));
  const bin = path.join(dir, "bin"), fake = path.join(dir, "fakeshell");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "myagent"), '#!/bin/sh\necho "agent:$*"\n', { mode: 0o755 });
  // a "login shell" that only knows myagent after login: adds bin to PATH, then runs -c's command
  fs.writeFileSync(fake, `#!/bin/sh\n[ "$1" = -lic ] || exit 9\nPATH="${bin}:$PATH" exec sh -c "$2"\n`, { mode: 0o755 });
  const run = (env) => {
    const [cmd, ...args] = agentArgv(["myagent", "--resume", "a b"]);
    return execFileSync(cmd, args, { env: { PATH: "/usr/bin:/bin", ...env } }).toString();
  };
  assert.equal(run({ PATH: `${bin}:/usr/bin:/bin` }), "agent:--resume a b\n");
  assert.equal(run({ SHELL: fake }), "agent:--resume a b\n");
  fs.rmSync(dir, { recursive: true, force: true });
});

const b64 = (s) => Buffer.from(s).toString("base64");
test("listDirs quotes the prefix and returns recents + git repos", async () => {
  const w = newWorld();
  feedRaw(w, [
    { address: "t1", state: "live", cwd: "/a/b", labels: {}, foreground: { cwd: "/a/b" } },
    { address: "m/t2", state: "live", cwd: "/r/x", labels: {}, foreground: { cwd: "/r/x" } },
  ]);
  const core = stubCore({
    "machine.exec": (p) => {
      const line = p.argv.join(" ");
      if (line.includes("find")) return { code: 0, stdout: b64("/h/workspace/a/.git\n/h/workspace/b/.git\n") };
      return { code: 0, stdout: b64("/tmp/a/\n/tmp/ab/\n") };
    },
  });
  const a = new Actions({ terminals: overHerdr(core, { world: w }), world: w });
  const r = await a.listDirs({ machine: null, prefix: "/tmp/it's " });
  assert.deepEqual(r.dirs, ["/tmp/a/", "/tmp/ab/"]);
  assert.deepEqual(r.recentFolders, ["/a/b", "/h/workspace/a", "/h/workspace/b"]);
  const ls = core.calls[0].params;
  assert.ok(!("on" in ls));
  assert.ok(ls.argv.join(" ").includes(`ls -1dp -- '/tmp/it'\\''s '*`));
  const rm = await a.listDirs({ machine: "m", prefix: "/r" });
  assert.equal(core.calls.at(-1).params.on, "m");
  assert.ok(rm.recentFolders.includes("/r/x") && !rm.recentFolders.includes("/a/b"));
});

test("listDirs leaves the secretary's folder, and what it started, out of the recent folders", async () => {
  const w = newWorld();
  feedRaw(w, [
    { address: "t1", state: "live", cwd: "/w", labels: {} },
    { address: "s1", state: "live", cwd: "/config/secretary/home", labels: { "shinazabu.secretary": "k1" } },
    { address: "c1", state: "live", cwd: "/config/secretary/home/standup", labels: {}, parent: "s1" },
  ]);
  const core = stubCore({ "machine.exec": { code: 0, stdout: "" } });
  assert.deepEqual((await new Actions({ terminals: overHerdr(core, { world: w }), world: w }).listDirs({ prefix: "/" })).recentFolders, ["/w"]);
});

test("listDirs: failing exec yields empty lists", async () => {
  const core = stubCore({ "machine.exec": () => { throw new Error("offline"); } });
  const r = await new Actions({ terminals: overHerdr(core), world: newWorld() }).listDirs({ machine: "m", prefix: "/" });
  assert.deepEqual(r, { dirs: [], recentFolders: [] });
});

test("hire a shell labels it as an office terminal; agents are not labelled", async () => {
  const core = stubCore({ "terminal.run": { address: "vps/t9" }, ...hireDoc() });
  const a = mk(core);
  await a.hire({ room: room({ id: "vps/sp1", machine: "vps", tabs: [{ id: "vps/tb1" }] }), app: "shell" });
  assert.equal(core.calls[0].params.labels["shinazabu.embedded"], "1");
  assert.equal(core.calls[0].params.on, "vps");
  core.calls.length = 0;
  await a.hire({ room: room(), app: "claude" });
  assert.ok(!("shinazabu.embedded" in core.calls[0].params.labels));
  const c2 = stubCore({ "terminal.run": { address: "t2" }, "doc.get": { value: { spaces: [] }, version: 1 }, "doc.set": {} });
  await mk(c2).newRoom({ folder: "/f", app: "shell" });
  assert.equal(c2.calls[0].params.labels["shinazabu.embedded"], "1");
});

test("dismiss kills a known agent or office terminal and refuses anything else", async () => {
  const core = stubCore({ "terminal.kill": {} });
  const world = newWorld();
  world.get = () => ({
    rooms: [{ id: "sp1" }, { id: "vps/sp1" }],
    people: [{ address: "t1", room: "sp1" }],
    shells: [{ address: "vps/t9", room: "vps/sp1", embedded: true }, { address: "t3", room: "sp1", embedded: false }],
  });
  const a = new Actions({ terminals: overHerdr(core, { world }), world });
  await a.dismiss("t1");
  await a.dismiss("vps/t9");
  assert.deepEqual(core.calls.map((c) => c.params), [{ terminal: "t1" }, { terminal: "vps/t9" }]);
  for (const x of ["t3", "t8"]) await assert.rejects(a.dismiss(x), /t[38]/);
  assert.equal(core.calls.length, 2);
});

test("dismissCheck: a working / blocked agent is busy; a shell is busy while another program is in its foreground", async () => {
  const core = stubCore({ "terminal.get": (p) => {
    if (p.terminal === "s1") return { pid: 10, foreground: { pid: 10, name: "zsh" } };
    if (p.terminal === "vps/s2") return { pid: 20, foreground: { pid: 21, name: "node", argv: ["node", "server.js"] } };
    throw new Error("gone");
  } });
  const world = newWorld();
  world.get = () => ({
    rooms: [{ id: "sp1" }, { id: "vps/sp1" }],
    people: ["working", "blocked", "idle", "done"].map((state, i) => ({ address: `t${i}`, room: "sp1", state })),
    shells: [{ address: "s1", room: "sp1", embedded: true }, { address: "vps/s2", room: "vps/sp1", embedded: true },
      { address: "s3", room: "sp1", embedded: true }, { address: "t9", room: "sp1", embedded: false }],
  });
  const a = new Actions({ terminals: overHerdr(core, { world }), world });
  assert.deepEqual(await a.dismissCheck("t0"), { busy: true, what: null });
  assert.deepEqual(await a.dismissCheck("t1"), { busy: true, what: null });
  assert.deepEqual(await a.dismissCheck("t2"), { busy: false, what: null });
  assert.deepEqual(await a.dismissCheck("t3"), { busy: false, what: null });
  assert.deepEqual(await a.dismissCheck("s1"), { busy: false, what: null });
  assert.deepEqual(await a.dismissCheck("vps/s2"), { busy: true, what: "node" });
  assert.deepEqual(await a.dismissCheck("s3"), { busy: true, what: null }, "can't tell: counted as busy");
  await assert.rejects(a.dismissCheck("t9"), /t9/);
  assert.deepEqual(core.calls.map((c) => c.params), [{ terminal: "s1" }, { terminal: "vps/s2" }, { terminal: "s3" }], "agents need no round trip");
});

test("hire opens the terminal in a new tab of its space (named after the agent), other spaces and fields kept", async () => {
  let written;
  const doc = { spaces: [{ id: "spX", tabs: [] }, { id: "sp1", name: "R", folder: "/w", future: 1, tabs: [{ id: "tb1", name: "", root: { type: "row", id: "tb1", children: [] } }] }], extra: { keep: "me" } };
  const core = stubCore({ "terminal.run": { address: "vps/t9" }, "doc.get": { value: doc, version: 7 }, "doc.set": (p) => { written = p; return { version: 8 }; } });
  await mk(core).hire({ room: room({ id: "vps/sp1", machine: "vps" }), app: "claude", name: "Ann" });
  const tab = core.calls[0].params.labels["herdr.tab"];
  assert.deepEqual(core.calls[1].params, { name: "herdr-app", on: "vps" });
  assert.equal(written.on, "vps"); assert.equal(written.version, 7); assert.equal(written.name, "herdr-app");
  assert.deepEqual(written.value.extra, { keep: "me" });
  assert.deepEqual(written.value.spaces[0], { id: "spX", tabs: [] });
  const sp = written.value.spaces[1];
  assert.equal(sp.future, 1);
  assert.equal(sp.tabs.length, 2); assert.equal(sp.tabs[0].id, "tb1", "the existing tab is untouched");
  const nt = sp.tabs[1];
  assert.equal(nt.id, tab); assert.equal(nt.name, "Ann");
  assert.equal(nt.root.type, "row"); assert.equal(nt.root.id, tab);
  assert.equal(nt.root.children.length, 1);
  assert.equal(nt.root.children[0].type, "block"); assert.match(nt.root.children[0].id, /^p[0-9a-f]{32}$/);
  assert.deepEqual(nt.root.children[0].content, { terminal: "t9" }, "a machine's own document names its terminals without the machine");
  assert.equal(doc.spaces[1].tabs.length, 1, "the document read is not modified in place");
});

test("hire retries a doc conflict; a failed write or a space missing from the doc ends the new terminal", async () => {
  const conflict = Object.assign(new Error("conflict"), { kind: "conflict" });
  let n = 0;
  const ok = stubCore({ "terminal.run": { address: "t9" }, ...hireDoc({ "doc.set": () => { if (n++ < 2) throw conflict; return { version: 9 }; } }) });
  await mk(ok).hire({ room: room(), app: "shell" });
  assert.equal(ok.calls.filter((c) => c.method === "doc.set").length, 3);
  for (const extra of [{ "doc.set": () => { throw new Error("boom"); } }, { "doc.get": { value: { spaces: [] }, version: 1 } }]) {
    const core = stubCore({ "terminal.run": { address: "t7" }, ...hireDoc(extra), "terminal.kill": {}, "terminal.rm": {} });
    await assert.rejects(mk(core).hire({ room: room(), app: "shell" }));
    assert.deepEqual(core.calls.slice(-2).map((c) => [c.method, c.params]), [["terminal.kill", { terminal: "t7" }], ["terminal.rm", { terminal: "t7" }]]);
  }
});

test("newRoom on another machine: its document names the terminal without the machine; the caller gets the full address", async () => {
  let written;
  const core = stubCore({ "terminal.run": { address: "vps/t9" }, "doc.get": { value: { spaces: [] }, version: 1 }, "doc.set": (p) => { written = p; return { version: 2 }; } });
  const r = await mk(core).newRoom({ machine: "vps", folder: "/f", app: "claude" });
  assert.equal(r.address, "vps/t9");
  assert.equal(written.on, "vps");
  assert.deepEqual(written.value.spaces[0].tabs[0].root.children[0].content, { terminal: "t9" });
});

test("newRoom kills and removes its terminal when the doc write fails", async () => {
  const conflict = Object.assign(new Error("conflict"), { kind: "conflict" });
  for (const err of [new Error("boom"), conflict]) {
    const core = stubCore({ "terminal.run": { address: "t7" }, "doc.get": { value: { spaces: [] }, version: 1 }, "doc.set": () => { throw err; }, "terminal.kill": () => { throw new Error("ignored"); }, "terminal.rm": {} });
    await assert.rejects(mk(core).newRoom({ folder: "/f", app: "shell" }), /boom|conflict/);
    const tail = core.calls.slice(-2);
    assert.deepEqual(tail.map((c) => [c.method, c.params]), [["terminal.kill", { terminal: "t7" }], ["terminal.rm", { terminal: "t7" }]]);
  }
});

test("newRoom / hire with resume: the agent's resume argv; shell ignores it; a bad id is refused before anything runs", async () => {
  let docValue = null;
  const core = stubCore({ "terminal.run": { address: "t1" }, "doc.get": () => ({ value: docValue, version: 0 }), "doc.set": (p) => { docValue = p.value; return { version: 1 }; } });
  const a = mk(core);
  docValue = { spaces: [{ id: "sp1", name: "R", folder: "/w", tabs: [] }] };
  await a.newRoom({ folder: "/f", app: "claude", resume: "abc-1" });
  assert.deepEqual(core.calls[0].params.argv, agentArgv(["claude", "--resume", "abc-1"]));
  core.calls.length = 0;
  await a.hire({ room: room(), app: "codex", resume: "x1" });
  assert.equal(core.calls[0].params.argv.at(-3), "shinazabu-codex-pane");
  assert.deepEqual(core.calls[0].params.argv.slice(-2), ["resume", "x1"]);
  const localArgv = core.calls[0].params.argv;
  core.calls.length = 0;
  await a.hire({ room: room({ id: "remote/sp1", machine: "remote" }), app: "codex", resume: "x1" });
  assert.equal(core.calls[0].method, "terminal.run");
  assert.equal(core.calls[0].params.on, "remote");
  assert.deepEqual(core.calls[0].params.argv, localArgv);
  core.calls.length = 0;
  await a.hire({ room: room(), app: "antigravity", resume: "c3" });
  assert.deepEqual(core.calls[0].params.argv, agentArgv(["agy", "--conversation", "c3"]));
  core.calls.length = 0;
  await a.hire({ room: room(), app: "shell", resume: "x1" });
  assert.ok(!("argv" in core.calls[0].params));
  core.calls.length = 0;
  await assert.rejects(a.newRoom({ folder: "/f", app: "claude", resume: "a b; rm" }), /会话/);
  await assert.rejects(a.hire({ room: room(), app: "codex", resume: "$(x)" }), /会话/);
  assert.equal(core.calls.length, 0);
});

test("listSessions runs the app's script on the machine (on for remote) with the folder as an argument", async () => {
  const out = ["@@x.jsonl", JSON.stringify({ type: "user", message: { content: "hi" } }), JSON.stringify({ timestamp: "2026-12-01T00:00:00Z" })].join("\n");
  const core = stubCore({ "machine.exec": { stdout: b64(out) } });
  const r = await mk(core).listSessions({ machine: "vps", folder: "/w", app: "claude" });
  assert.deepEqual(r.sessions.map((s) => [s.id, s.title]), [["x", "hi"]]);
  const p = core.calls[0].params;
  assert.equal(p.on, "vps");
  assert.deepEqual([p.argv[0], p.argv[1], ...p.argv.slice(3)], ["sh", "-c", "x", "-w"]);
  assert.deepEqual(await mk(stubCore({})).listSessions({ machine: null, folder: "/w", app: "codex" }), { sessions: [] });
});

test("hireRoom resolves the room from the world by id, never from args; unknown / offline rooms are rejected", async () => {
  const core = stubCore({ "terminal.run": { address: "t9" }, ...hireDoc() });
  const world = newWorld();
  feedDoc(world, null, { spaces: [{ id: "sp1", name: "R", folder: "/w", tabs: [{ id: "tb1", name: "" }] }] }, 1);
  feedDoc(world, "vps", { spaces: [{ id: "sp2", name: "V", folder: "/v", tabs: [{ id: "tb2", name: "" }] }] }, 1);
  world.setMachines([{ name: "vps", state: "disconnected" }]);
  const a = new Actions({ terminals: overHerdr(core, { world }), world });
  await a.hireRoom({ roomId: "sp1", app: "claude", room: { id: "sp1", folder: "/evil", machine: "x", tabs: [{ id: "tbX" }] } });
  const p = core.calls[0].params;
  assert.equal(p.cwd, "/w");
  assert.ok(!("on" in p));
  assert.equal(p.labels["herdr.space"], "sp1");
  await assert.rejects(a.hireRoom({ roomId: "nope", app: "claude" }), /未知房间/);
  await assert.rejects(a.hireRoom({ app: "claude", room: { id: "sp1", folder: "/w", tabs: [{ id: "tb1" }] } }), /未知房间/);
  await assert.rejects(a.hireRoom({ roomId: "vps/sp2", app: "claude" }), /离线/);
  assert.equal(core.calls.filter((c) => c.method === "terminal.run").length, 1);
  clearTimeout(world.timer);
});

test("closeRoom: ends the space's live terminals first, then removes only that space from its machine's doc (retrying a conflict)", async () => {
  const conflict = () => Object.assign(new Error("conflict"), { kind: "conflict" });
  const doc = { spaces: [{ id: "sp1", name: "", folder: "/w", tabs: [] }, { id: "sp2", name: "", folder: "/v", tabs: [] }], other: { keep: 1 } };
  let sets = 0, last;
  const core = stubCore({
    "terminal.kill": {},
    "doc.get": () => ({ value: doc, version: 7 + sets }),
    "doc.set": (p) => { sets++; if (sets === 1) throw conflict(); last = p; return { version: 9 }; },
  });
  const world = newWorld();
  world.setMachines([{ name: "vps", state: "connected" }]);
  feedDoc(world, "vps", doc, 7);
  feedRaw(world, [
    { address: "vps/t1", state: "live", labels: { "herdr.space": "sp1", "herdr.tab": "tb" }, status: { state: "idle", app: "claude-code" } },
    { address: "vps/t2", state: "live", labels: { "herdr.space": "sp1" } },
    { address: "vps/t3", state: "live", labels: { "herdr.space": "sp2" } },
    { address: "t4", state: "live", labels: { "herdr.space": "sp1" } },          // same id on another machine: untouched
    { address: "vps/t5", state: "finished", labels: { "herdr.space": "sp1" } },
  ]);
  const a = new Actions({ terminals: overHerdr(core, { world }), world });
  assert.deepEqual(await a.closeRoom({ roomId: "vps/sp1" }), { closed: 2 });
  const order = core.calls.map((c) => c.method);
  assert.deepEqual(core.calls.filter((c) => c.method === "terminal.kill").map((c) => c.params.terminal), ["vps/t1", "vps/t2"]);
  assert.ok(order.indexOf("doc.set") > order.lastIndexOf("terminal.kill"), "terminals end before the doc changes");
  assert.deepEqual(last.value.spaces.map((s) => s.id), ["sp2"]);
  assert.deepEqual(last.value.other, { keep: 1 });
  assert.equal(last.on, "vps");
  await assert.rejects(a.closeRoom({ roomId: "nope" }), /未知房间/);
});

test("rename: sets herdr.display, renames the agent's own tab in its machine's doc (retrying a conflict), \"\" clears", async () => {
  const world = newWorld();
  feedRaw(world, [
    { address: "vps/t7", state: "live", labels: { "herdr.space": "sp1", "herdr.tab": "tb1" } },
    { address: "vps/t8", state: "live", labels: { "herdr.space": "sp1", "herdr.tab": "tb1" } },
  ]);
  const doc = { spaces: [{ id: "sp1", name: "S", tabs: [{ id: "tb1", name: "", root: { type: "row", children: [{ type: "block", content: { terminal: "t7" } }] } }], keep: 1 }], other: 2 };
  let version = 3, conflicts = 1, written = null;
  const core = stubCore({
    "terminal.label": {},
    "doc.get": () => ({ value: structuredClone(written ?? doc), version }),
    "doc.set": (p) => { if (conflicts-- > 0) { version++; throw Object.assign(new Error("conflict"), { kind: "conflict" }); } written = p.value; return {}; },
  });
  const a = new Actions({ terminals: overHerdr(core, { world }), world });
  assert.deepEqual(await a.rename({ address: "vps/t7", name: "  Ann   Lee " }), { name: "Ann Lee", tab: true });
  assert.deepEqual(core.calls[0], { method: "terminal.label", params: { terminal: "vps/t7", labels: { "herdr.display": "Ann Lee" } } });
  const sets = core.calls.filter((c) => c.method === "doc.set");
  assert.equal(sets.length, 2);
  assert.equal(sets[1].params.on, "vps");
  assert.equal(sets[1].params.version, 4);
  assert.equal(written.spaces[0].tabs[0].name, "Ann Lee");
  assert.equal(written.other, 2); assert.equal(written.spaces[0].keep, 1);
  // a second agent in the same tab: only its label
  const before = core.calls.filter((c) => c.method === "doc.set").length;
  assert.deepEqual(await a.rename({ address: "vps/t8", name: "Bo" }), { name: "Bo", tab: false });
  assert.equal(core.calls.filter((c) => c.method === "doc.set").length, before);
  // clearing
  await a.rename({ address: "vps/t7", name: "" });
  assert.deepEqual(core.calls.filter((c) => c.method === "terminal.label").at(-1).params.labels, { "herdr.display": "" });
  assert.equal(written.spaces[0].tabs[0].name, "");
  await assert.rejects(a.rename({ address: "vps/t7", name: "x".repeat(61) }), /太长/);
  await assert.rejects(a.rename({ address: "nobody", name: "x" }), /离开/);
});

test("local Codex uses a private server, cleans up and falls back only before launch", async (t) => {
  const home = fs.mkdtempSync("/tmp/azabu-test-");
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const fake = path.join(home, "codex");
  fs.writeFileSync(fake, `#!${process.execPath}
const fs = require("node:fs"), net = require("node:net");
const args = process.argv.slice(2);
if (args[0] === "app-server") {
  if (process.env.FAIL_SERVER) process.exit(1);
  if (process.env.STALL_SERVER) {
    process.on("SIGTERM", () => fs.writeFileSync(process.env.HOME + "/term", String(process.pid)));
    setTimeout(() => process.exit(1), 15000);
    return;
  }
  const socket = args[args.indexOf("--listen") + 1].slice(7);
  net.createServer(c => c.end("connected")).listen(socket);
} else {
  console.log(JSON.stringify(args));
  if (process.env.FAIL_TUI && args[0] === "--remote") process.exit(7);
  if (args[0] === "--remote") net.connect(args[1].slice(7)).pipe(process.stdout);
}`, { mode: 0o755 });
  const core = stubCore({ "terminal.run": { address: "t1" }, ...hireDoc() });
  await mk(core).hire({ room: room(), app: "codex", resume: "abc-1" });
  const [cmd, ...args] = core.calls[0].params.argv;
  const run = (extra) => execFileSync(cmd, args, {
    env: { HOME: home, PATH: home + ":/usr/bin:/bin", ...extra }, timeout: 40000, encoding: "utf8",   // a server that stalls takes the launcher most of 10 s by itself
    stdio: ["ignore", "pipe", "pipe"],
  }).split("\n");
  const [line, result] = run({});
  const argv = JSON.parse(line);
  assert.equal(result, "connected");
  assert.equal(argv[0], "--remote");
  assert.ok(argv[1].startsWith("unix://" + home + "/.cache/agent-remote/codex/pane."));
  assert.deepEqual(argv.slice(-2), ["resume", "abc-1"]);
  assert.ok(!argv.includes("--no-daemon"));
  const pane = path.dirname(argv[1].slice(7));
  for (let i = 0; i < 40 && fs.existsSync(pane); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(!fs.existsSync(pane));
  const standalone = ["--no-daemon", "-c", "check_for_update_on_startup=false", "resume", "abc-1"];
  assert.deepEqual(JSON.parse(run({ FAIL_SERVER: "1" })[0]), standalone);
  assert.throws(() => run({ FAIL_TUI: "1" }), { status: 7 });
  assert.deepEqual(JSON.parse(run({ STALL_SERVER: "1" })[0]), standalone);
  const pid = Number(fs.readFileSync(path.join(home, "term"), "utf8"));
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  assert.deepEqual(fs.readdirSync(path.dirname(pane)), []);
});

test("Codex opt-out keeps standalone resume on SSH", async (t) => {
  process.env.SHINAZABU_CODEX_SERVER = "0";
  t.after(() => { delete process.env.SHINAZABU_CODEX_SERVER; });
  const core = stubCore({ "terminal.run": { address: "t1" }, ...hireDoc() });
  await mk(core).hire({ room: room({ id: "remote/sp1", machine: "remote" }), app: "codex", resume: "abc-1" });
  assert.deepEqual(core.calls[0].params.argv,
    agentArgv(["codex", "--no-daemon", "-c", "check_for_update_on_startup=false", "resume", "abc-1"]));
});

test("theme_review: a Claude that can only read, in a space of its own, and only in a folder the office prepared", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shinazabu-checks-")), checks = path.join(dir, "theme-checks"), folder = path.join(checks, "bamboo-0123abcd"); fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(path.join(folder, "REVIEW.md"), "x");
  fs.mkdirSync(path.join(dir, "elsewhere-0123abcd")); fs.writeFileSync(path.join(dir, "elsewhere-0123abcd", "REVIEW.md"), "x"); fs.symlinkSync(path.join(dir, "elsewhere-0123abcd"), path.join(checks, "linked-0123abcd"));
  const made = [], a = new Actions({ terminals: { createRoom: async (r) => { made.push(r); return { room: "sp9", address: "t9" }; } }, world: newWorld(), checksDir: checks });
  assert.deepEqual(await a.reviewTheme({ folder }), { room: "sp9", address: "t9" }); assert.equal(made[0].folder, folder); assert.equal(made[0].machine, null); assert.match(made[0].name, /bamboo/);
  assert.deepEqual(made[0].argv, agentArgv(["claude", "Read REVIEW.md in this folder and follow it.", "--restricted", "--strict-mcp-config", "--tools", "Read,Glob,Grep"])); assert.deepEqual(made[0].marks, {});
  for (const bad of [checks, path.join(checks, ".."), path.join(dir, "elsewhere-0123abcd"), path.join(folder, "x-0123abcd"), `${checks}/../elsewhere-0123abcd`, path.join(checks, "linked-0123abcd"), path.join(checks, "none-0123abcd"), "", null, 5]) await assert.rejects(async () => a.reviewTheme({ folder: bad }), undefined, String(bad));
  assert.equal(made.length, 1); fs.rmSync(dir, { recursive: true });
});
