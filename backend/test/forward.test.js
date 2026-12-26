import "./zh.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { feedDoc, feedRaw, newWorld, overHerdr } from "./over-herdr.js";
import { Forwards } from "../src/services/forward.js";

const b64 = (s) => Buffer.from(s).toString("base64");
const SCAN_OK = (ports) => ({ code: 0, stdout: b64(["/home/u", ...ports.map((p) => `${p}\t127.0.0.1\tnode\t1\t/w/app`)].join("\n")), stderr: "" });

function setup({ scans = [], terminals = [], machines, docs, passive = false } = {}) {
  const calls = [];
  const state = { scans: [...scans], terminals };
  const core = {
    calls,
    async call(method, params) {
      calls.push({ method, params });
      if (method === "machine.list") return { machines: [{ name: "vps", target: "u@vps", via: null, state: "connected" }, { name: "jump", target: "x", via: "vps", state: "connected" }] };
      if (method === "machine.exec") { const s = state.scans.length > 1 ? state.scans.shift() : state.scans[0]; if (s instanceof Error) throw s; return s; }
      if (method === "terminal.run") return { address: "t90" };
      if (method === "terminal.kill" || method === "terminal.rm") return {};
      throw new Error("no " + method);
    },
  };
  const world = newWorld();
  world.setMachines(machines ?? [{ name: "vps", state: "connected" }]);
  feedDoc(world, "vps", docs ?? { spaces: [{ id: "sp1", folder: "/w", tabs: [] }] }, 1);
  feedRaw(world, state.terminals);
  const toasts = [];
  const f = new Forwards({ terminals: overHerdr(core), world, boot: "B1", platform: "darwin", notify: (t) => toasts.push(t), freePort: async () => true, passive });
  return { core, world, f, calls, toasts, state };
}
const fwd = (addr, extra = {}) => ({ address: addr, state: "live", labels: { "office.forward": "vps/sp1", "office.forward.machine": "vps", "office.forward.port": "5173", "office.forward.local": "5173", "office.forward.boot": "B1", ...extra } });
const kills = (calls) => calls.filter((c) => c.method === "terminal.kill").map((c) => c.params.terminal);

test("ignores herdr.forward terminals", async () => {
  const { f, calls } = setup({ scans: [SCAN_OK([])], terminals: [{ address: "t5", state: "live", labels: { "herdr.forward": "vps/sp1", "herdr.forward.machine": "vps", "herdr.forward.port": "1", "herdr.forward.boot": "OLD" } }] });
  f.setShown("vps/sp1");
  await f.tick(); await f.tick(); await f.tick();
  assert.deepEqual(kills(calls), []);
});

test("ports(): before the machine's first scan it says not scanned yet; a failed scan says scanned", async () => {
  const { f } = setup({ scans: [new Error("timeout")], terminals: [] });
  assert.deepEqual(f.ports("vps/sp1"), { mine: [], other: [], ok: false, scanned: false });
  f.setShown("vps/sp1");
  await f.tick();
  assert.deepEqual(f.ports("vps/sp1"), { mine: [], other: [], ok: false, scanned: true });
});

test("offline machine (failed scan) doesn't kill forwards", async () => {
  const { f, calls } = setup({ scans: [new Error("timeout")], terminals: [fwd("t7")] });
  for (let i = 0; i < 5; i++) await f.tick();
  assert.deepEqual(kills(calls), []);
  assert.equal(f.ports("vps/sp1").ok, false);
});

test("non-zero exec code is a failed scan too", async () => {
  const { f, calls } = setup({ scans: [{ code: 255, stdout: "", stderr: "" }], terminals: [fwd("t7")] });
  for (let i = 0; i < 4; i++) await f.tick();
  assert.deepEqual(kills(calls), []);
});

test("two missing scans kill and toast", async () => {
  const { f, calls, toasts } = setup({ scans: [SCAN_OK([])], terminals: [fwd("t7")] });
  await f.tick();
  assert.deepEqual(kills(calls), []);
  await f.tick();
  assert.deepEqual(kills(calls), ["t7"]);
  assert.ok(calls.some((c) => c.method === "terminal.rm" && c.params.terminal === "t7"));
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].title, /5173/);
});

test("port present resets the missing counter", async () => {
  const { f, calls } = setup({ scans: [SCAN_OK([]), SCAN_OK([5173]), SCAN_OK([]), SCAN_OK([5173])], terminals: [fwd("t7")] });
  for (let i = 0; i < 4; i++) await f.tick();
  assert.deepEqual(kills(calls), []);
});

test("stopAll kills only this boot", async () => {
  const { f, calls } = setup({ scans: [SCAN_OK([5173])], terminals: [fwd("t7"), fwd("t8", { "office.forward.boot": "B0" }), { address: "t9", state: "live", labels: {} }] });
  await f.stopAll();
  assert.deepEqual(kills(calls), ["t7"]);
});

test("leftover from another boot is killed on tick", async () => {
  const { f, calls } = setup({ scans: [SCAN_OK([5173])], terminals: [fwd("t8", { "office.forward.boot": "B0" })] });
  await f.tick();
  assert.deepEqual(kills(calls), ["t8"]);
});

test("space gone kills only when machine is online", async () => {
  const a = setup({ scans: [SCAN_OK([5173])], terminals: [fwd("t7", { "office.forward": "vps/spGone" })] });
  await a.f.tick();
  assert.deepEqual(kills(a.calls), ["t7"]);
  const b = setup({ scans: [SCAN_OK([5173])], machines: [{ name: "vps", state: "disconnected" }], terminals: [fwd("t7", { "office.forward": "vps/spGone" })] });
  await b.f.tick();
  assert.deepEqual(kills(b.calls), []);
});

test("scan only shown room's machine and machines with forwards", async () => {
  const { f, calls } = setup({ scans: [SCAN_OK([])], terminals: [] });
  await f.tick();
  assert.equal(calls.filter((c) => c.method === "machine.exec").length, 0);
  f.setShown("vps/sp1");
  await f.tick();
  const e = calls.find((c) => c.method === "machine.exec");
  assert.equal(e.params.on, "vps");
  assert.deepEqual(e.params.argv.slice(0, 2), ["sh", "-c"]);
  assert.equal(e.params.timeout, 10);
});

test("ports() splits mine/other and publishes to world", async () => {
  const { f, world } = setup({ scans: [{ code: 0, stdout: b64("/home/u\n5173\t127.0.0.1\tnode\t1\t/w/app\n8000\t0.0.0.0\tpy\t2\t/other\n"), stderr: "" }] });
  f.setShown("vps/sp1");
  await f.tick();
  const p = f.ports("vps/sp1");
  assert.equal(p.ok, true);
  assert.deepEqual(p.mine.map((x) => x.port), [5173]);
  assert.deepEqual(p.other.map((x) => x.port), [8000]);
  assert.deepEqual(world.forwards["vps/sp1"].mine.map((x) => x.port), [5173]);
});

test("start runs local ssh with labels; rejects via machines", async () => {
  const { f, calls } = setup({ scans: [SCAN_OK([5173])], docs: { spaces: [{ id: "sp1", folder: "/w", tabs: [] }, { id: "sp2", folder: "/w", tabs: [] }] }, machines: [{ name: "vps", state: "connected" }, { name: "jump", state: "connected" }] });
  f.setShown("vps/sp1");
  await f.tick();
  await f.start("vps/sp1", 5173);
  const r = calls.find((c) => c.method === "terminal.run");
  assert.ok(!("on" in r.params));
  assert.equal(r.params.no_parent, true);
  assert.deepEqual(r.params.argv, ["ssh", "-N", "-o", "ExitOnForwardFailure=yes", "-o", "BatchMode=yes", "-o", "ServerAliveInterval=30", "-o", "ServerAliveCountMax=3", "-L", "127.0.0.1:5173:127.0.0.1:5173", "u@vps"]);
  assert.deepEqual(r.params.labels, { "office.forward": "vps/sp1", "office.forward.machine": "vps", "office.forward.port": "5173", "office.forward.local": "5173", "office.forward.boot": "B1" });
});

test("start refuses a machine reached via another", async () => {
  const { f, world } = setup({ docs: { spaces: [] } });
  feedDoc(world, "jump", { spaces: [{ id: "sj", folder: "/", tabs: [] }] }, 1);
  await assert.rejects(f.start("jump/sj", 80), /via|不支持/);
});

test("ssh that died on its own toasts; stop by user does not", async () => {
  const { f, world, toasts, state } = setup({ scans: [SCAN_OK([5173])], terminals: [fwd("t7"), fwd("t8", { "office.forward.port": "9" })] });
  f.setShown("vps/sp1");
  await f.tick();
  await f.stop("t8");
  feedRaw(world, [{ ...fwd("t7"), state: "finished" }]);
  await f.tick();
  assert.equal(toasts.filter((t) => /断开/.test(t.title)).length, 1);
});

test("passive: never reaps (leftovers, remote-stopped, gone spaces) or stops on exit, but still publishes ports", async () => {
  const { f, calls, toasts, world } = setup({ passive: true, scans: [SCAN_OK([])], terminals: [fwd("t7"), fwd("t8", { "office.forward.boot": "B0" }), fwd("t6", { "office.forward": "vps/spGone" })] });
  f.setShown("vps/sp1");
  for (let i = 0; i < 4; i++) await f.tick();
  await f.stopAll();
  assert.deepEqual(kills(calls), []);
  assert.equal(calls.filter((c) => c.method === "terminal.rm").length, 0);
  assert.deepEqual(toasts, []);
  assert.equal(world.get().forwards["vps/sp1"].ok, true);
  assert.deepEqual(world.get().forwards["vps/sp1"].forwards.map((x) => x.address).sort(), ["t7", "t8"]);
});

test("ports(): the space's live folder and its agents count; a shell parked in a parent folder does not claim other projects", async () => {
  const tab = (id, term) => ({ id, name: "", root: { type: "row", id, children: [{ type: "block", id: "p" + id, content: { terminal: term } }] } });
  const docs = { spaces: [
    { id: "sp1", folder: "/home/u/ws/old-name", tabs: [tab("tb1", "t5"), tab("tb2", "t1c")] },   // made elsewhere, moved on since
    { id: "sp2", folder: "/home/u/ws/sim", tabs: [tab("tb3", "t9")] },
  ] };
  const terminals = [
    { address: "vps/t5", state: "live", cwd: "/home/u/ws/orbit", foreground: { cwd: "/home/u/ws/orbit" }, status: { state: "idle", app: "claude-code" }, labels: { "herdr.space": "sp1", "herdr.tab": "tb1" } },
    { address: "vps/t1c", state: "live", cwd: "/home/u/ws", foreground: { cwd: "/home/u/ws" }, labels: { "herdr.space": "sp1", "herdr.tab": "tb2" } },
    { address: "vps/t9", state: "live", cwd: "/home/u/ws/sim", foreground: { cwd: "/home/u/ws/sim" }, status: { state: "idle", app: "claude-code" }, labels: { "herdr.space": "sp2", "herdr.tab": "tb3" } },
  ];
  const scan = { code: 0, stdout: b64("/home/u\n8767\t127.0.0.1\tpython3\t1\t/home/u/ws/sim\n5173\t127.0.0.1\tnode\t2\t/home/u/ws/orbit/web\n"), stderr: "" };
  const { f, world } = setup({ scans: [scan], docs, terminals });
  assert.equal(world.get().rooms.find((r) => r.id === "vps/sp1").folder, "/home/u/ws/orbit", "a space is where its first terminal is now");
  f.setShown("vps/sp1");
  await f.tick();
  const p = f.ports("vps/sp1");
  assert.deepEqual(p.mine.map((x) => x.port), [5173]);
  assert.deepEqual(p.other.map((x) => x.port), [8767], "sim_drive's port belongs to its own space");
  assert.deepEqual(f.ports("vps/sp2").mine.map((x) => x.port), [8767]);
});

test("a brief scan failure keeps the last port list; three in a row say it cannot scan, and the cause is logged", async () => {
  const down = new Error("machine.exec timed out"), logged = [];
  const { f, calls } = setup({ scans: [SCAN_OK([5173]), down, down, down, SCAN_OK([5173])], terminals: [fwd("t1")] });
  f.log = (m) => logged.push(m);
  const ok = () => f.ports("vps/sp1").ok;
  f.setShown("vps/sp1");
  await f.tick(); assert.equal(ok(), true);
  await f.tick(); await f.tick();
  assert.equal(ok(), true, "two failures: still the last list");
  await f.tick(); assert.equal(ok(), false);
  await f.tick(); assert.equal(ok(), true);
  assert.deepEqual(kills(calls), [], "a failed scan never stops a forward");
  assert.equal(logged.length, 2);
  assert.match(logged[0], /vps failed \(1 in a row\): machine\.exec timed out/);
});
