// What the backend asks of the core and what it publishes, over a run through most of what a person does, against a
// recording (fixtures/behaviour.json). It shows that a change behind the scenes changed nothing.
// After an intended change: UPDATE_BEHAVIOUR=1 node --test test/behaviour.test.js, and read the diff.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { applyPatch } from "../src/ws/diff.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const recording = path.join(here, "fixtures", "behaviour.json");
const until = async (f, what, ms = 12000) => {
  for (const end = Date.now() + ms; Date.now() < end;) { if (f()) return; await new Promise((r) => setTimeout(r, 25)); }
  assert.fail(`never: ${what}`);
};
const WRITES = new Set(["terminal.run", "terminal.label", "terminal.kill", "terminal.rm", "terminal.send", "terminal.keys", "terminal.interrupt", "doc.set"]);

const pane = (id, terminal) => ({ id, name: "", root: { type: "row", id, children: [{ type: "block", id: `p-${id}`, content: { terminal } }] } });
const agent = (address, space, tab, app, state, turn, more = {}) => ({ address, state: "live", labels: { "herdr.space": space, "herdr.tab": tab }, status: { app, state },
  status_ms: 1000 + turn, turn, created_ms: 500, parent: null, title: `${address} title`, cwd: "/w", pid: 10 + turn, foreground: { pid: 100 + turn, name: "node", cwd: "/w/deep" }, ...more });
const CORE = {
  version: 1,
  exec: "/home/u\n43117\t127.0.0.1\tnode\t7\t/srv/app\n",
  screen: fs.readFileSync(path.join(here, "fixtures", "ask-bash.txt"), "utf8"),
  machines: [{ name: "vps", target: "u@vps", state: "connected" }],
  doc: { spaces: [{ id: "sp1", name: "azabu", folder: "/w/azabu", tabs: [pane("tb1", "t1"), pane("tb2", "t2")] }] },
  docs: { vps: { spaces: [{ id: "sp9", name: "", folder: "/srv/app", tabs: [pane("tb9", "t9")] }] } },
  terminals: [
    agent("t1", "sp1", "tb1", "kiro-cli", "done", 3),
    agent("t2", "sp1", "tb2", "claude-code", "blocked", 4),
    agent("vps/t9", "sp9", "tb9", "codex", "working", 5, { cwd: "/srv/app", foreground: { pid: 105, name: "codex", cwd: "/srv/app" } }),
  ],
};

test("what the core is asked and what is published are as recorded", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "office-behaviour-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "core.json"), hc = path.join(dir, "hc"), log = path.join(dir, "calls.log");
  fs.writeFileSync(file, JSON.stringify(CORE));
  fs.writeFileSync(hc, `#!/bin/sh\nexec node ${JSON.stringify(path.join(here, "fake-hc.js"))} ${JSON.stringify(`office:${file}`)}\n`, { mode: 0o755 });
  fs.mkdirSync(path.join(dir, "cfg"));
  fs.writeFileSync(path.join(dir, "cfg", "config.json"), JSON.stringify({ language: "en" }));
  const child = spawn(process.execPath, [path.join(here, "..", "src", "main.js")], { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, SHINAZABU_HC: hc, FAKE_HC_LOG: log,
    SHINAZABU_BOOT: "boot", SHINAZABU_CONFIG_DIR: path.join(dir, "cfg"), SHINAZABU_NO_NET: "1", SHINAZABU_RECONCILE_MS: "100", SHINAZABU_HOST: "electron" } });
  t.after(() => { try { child.kill("SIGKILL"); } catch { /* gone */ } });
  const { port, token } = JSON.parse(await new Promise((r) => { let b = ""; child.stdout.on("data", (d) => { b += d; if (b.includes("\n")) r(b.split("\n")[0]); }); }));
  const ws = new WebSocket(`ws://127.0.0.1:${port}`), answers = new Map();
  t.after(() => ws.close());
  let state = null, changed = 0, id = 0;
  ws.on("message", (d) => {
    const m = JSON.parse(d.toString());
    if (m.type === "world") state = m.state; else if (m.type === "patch") applyPatch(state, m.ops); else { if (m.type === "result") answers.set(m.id, m); return; }
    changed = Date.now();
  });
  await new Promise((r) => ws.on("open", r));
  ws.send(JSON.stringify({ type: "auth", token }));
  const calls = () => fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)).map((c) => [c.method, c.params ?? {}]);
  const edit = (fn) => { const s = JSON.parse(fs.readFileSync(file, "utf8")); fn(s); fs.writeFileSync(`${file}.t`, JSON.stringify(s)); fs.renameSync(`${file}.t`, file); };

  const states = [], results = [];
  const settled = async (name, f = () => true) => {
    await until(f, `the world after ${name}`);
    await until(() => Date.now() - changed > 450, "a quiet world");
    const w = structuredClone(state);
    w.rooms.sort((a, b) => (a.machine ?? "").localeCompare(b.machine ?? ""));   // each machine's rooms come where its document landed first
    states.push([name, w]);
  };
  const op = async (name, args) => {
    const n = ++id;
    ws.send(JSON.stringify({ type: "req", id: n, op: name, args }));
    await until(() => answers.has(n), name);
    const { id: _id, type: _type, ...r } = answers.get(n);
    results.push([name, r]);
    return r;
  };
  const person = (a) => state.people.find((p) => p.address === a), room = (r) => state.rooms.find((x) => x.id === r);

  // every kind of periodic read has happened once before anything is done
  await until(() => state?.people?.length === 3 && state.inbox.some((e) => e.address === "t2" && e.readable), "the first world");
  await op("set_shown", { room: "vps/sp9" });
  await until(() => state.forwards["vps/sp9"]?.ok && calls().some(([m, p]) => m === "terminal.read" && p.terminal === "vps/t9"), "the first ticks");
  await settled("start");

  const hired = (await op("hire", { roomId: "sp1", app: "shell" })).value.address;
  await settled("hire", () => state.shells.some((s) => s.address === hired) && room("sp1").tabs.length === 3);
  await op("hire", { roomId: "vps/sp9", app: "claude", name: "Bob" });
  await settled("hire remote", () => room("vps/sp9").tabs.length === 2);
  const made = (await op("new_room", { machine: null, folder: "/w/new", name: "new one", app: "codex" })).value.room;
  await settled("new_room", () => room(made));
  await op("rename", { address: "t1", name: "Ada" });
  await settled("rename", () => person("t1").name === "Ada" && room("sp1").tabs[0].name === "Ada");
  await op("send", { address: "t1", text: "hello" });
  await settled("send");
  await op("interrupt", { address: "vps/t9" });
  await op("approve", { address: "t2", want: "yes", askId: state.inbox.find((e) => e.address === "t2").askId });
  edit((s) => Object.assign(s.terminals.find((x) => x.address === "t2"), { status: { app: "claude-code", state: "working" }, status_ms: 2000 }));
  await settled("approve", () => person("t2").state === "working" && person("t2").activity && !state.inbox.some((e) => e.address === "t2"));
  await op("mark_seen", { address: "t1" });
  await settled("mark_seen", () => person("t1").state === "idle" && !state.inbox.some((e) => e.address === "t1"));   // the inbox follows at its own tick
  await op("dismiss_check", { address: hired });
  const fwd = (await op("forward_start", { roomId: "vps/sp9", port: 43117 })).value.address;
  await settled("forward_start", () => state.forwards["vps/sp9"].forwards.length === 1);
  await op("forward_stop", { address: fwd });
  await settled("forward_stop", () => state.forwards["vps/sp9"].forwards.length === 0);
  await op("dismiss", { address: "t1" });
  await settled("dismiss", () => !person("t1"));
  await op("close_room", { roomId: made });
  await settled("close_room", () => !room(made));
  await op("hire", { roomId: "gone", app: "shell" });

  const all = calls(), local = String(results.find(([n]) => n === "forward_start")[1].value.local);
  const names = new Map();
  const plain = (x) => JSON.parse(JSON.stringify(x, (k, v) => (typeof v === "string" && v.length > 300 ? `sha1:${createHash("sha1").update(v).digest("hex")}` : v))
    .replaceAll(dir, "<dir>").replaceAll(os.homedir(), "<home>").replaceAll(`"${local}"`, '"<local>"').replaceAll(`127.0.0.1:${local}:`, "127.0.0.1:<local>:").replaceAll(`"local":${local}`, '"local":"<local>"')
    .replace(/\b(sp|tb|p)[0-9a-f]{32}\b/g, (s, kind) => { if (!names.has(s)) names.set(s, `<${kind}${names.size + 1}>`); return names.get(s); }));
  const seen = {
    writes: plain(all.filter(([m]) => WRITES.has(m))),
    results: plain(results),
    states: plain(states),
    reads: [...new Set(all.filter(([m]) => !WRITES.has(m)).map((c) => JSON.stringify(plain(c))))].sort().map((s) => JSON.parse(s)),
  };
  ws.close(); child.stdin.end();
  if (process.env.UPDATE_BEHAVIOUR) { fs.writeFileSync(recording, `${JSON.stringify(seen, null, 1)}\n`); return; }
  const golden = JSON.parse(fs.readFileSync(recording, "utf8"));
  for (const k of ["writes", "results", "reads", "states"]) assert.deepEqual(seen[k], golden[k], k);
});
