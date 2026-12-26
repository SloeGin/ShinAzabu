import { test } from "node:test";
import assert from "node:assert/strict";
import { toTerminal } from "../src/sources/herdr/records.js";
import { REMOTE_SCAN, parseScan, forwardHost, splitPorts, localStart, forwardsFrom, toKill } from "../src/forward/logic.js";

const SCAN = [
  "/home/demo",
  "5173\t127.0.0.1\tnode\t100\t/home/demo/app",
  "5173\t[::1]\tnode\t100\t/home/demo/app",
  "8765\t0.0.0.0\tpython3\t101\t/home/demo/other",
  "43457\t127.0.0.1\tclaude\t102\t/home/demo/app",
  "45767\t127.0.0.1\tMainThread\t103\t/home/demo",
  "22\t0.0.0.0\tsshd\t104\t/",
  "9000\t10.0.0.20\tgo\t105\t",
  "garbage line",
].join("\n");

test("parseScan keeps user ports, dedups, drops noise", () => {
  const r = parseScan(SCAN);
  assert.equal(r.home, "/home/demo");
  assert.deepEqual(r.ports.map((p) => p.port), [5173, 8765, 9000, 45767]);
  assert.equal(r.ports[0].proc, "node");
  assert.equal(r.ports[2].cwd, "");
});

// Node 24 names its main thread MainThread, which is what ss reports for every node server (vite, next…)
test("parseScan keeps a MainThread port: it is a node dev server, not noise", () => {
  const r = parseScan("/home/demo\n5173\t[::1]\tMainThread\t7\t/home/demo/web");
  assert.deepEqual(r.ports.map((p) => [p.port, p.proc]), [[5173, "MainThread"]]);
});

test("REMOTE_SCAN names a MainThread socket after its executable", () => {
  assert.match(REMOTE_SCAN, /MainThread\)[^;]*readlink "?\/proc\/\$p\/exe/);
});

test("forwardHost: connect where the socket is bound", () => {
  for (const a of ["0.0.0.0", "*", "127.0.0.1"]) assert.equal(forwardHost(a), "127.0.0.1");
  for (const a of ["[::]", "[::1]", "::1"]) assert.equal(forwardHost(a), "[::1]");
  assert.equal(forwardHost("127.0.0.53%lo"), "127.0.0.53");
  assert.equal(forwardHost("10.0.0.20"), "10.0.0.20");
  assert.equal(forwardHost("[fe80::1%eth0]"), "[fe80::1]");
});

test("splitPorts: under a space folder is mine; home and / don't count as space folders", () => {
  const { ports } = parseScan(SCAN);
  const r = splitPorts(ports, ["/home/demo/app", "/home/demo", "/"], "/home/demo");
  assert.deepEqual(r.mine.map((p) => p.port), [5173]);
  assert.deepEqual(r.other.map((p) => p.port), [8765, 9000, 45767]);
  assert.deepEqual(splitPorts(ports, ["/home/demo/ap"], "/home/demo").mine, []);
});

test("localStart: same port, privileged ones move up by 8000", () => {
  assert.equal(localStart(5173), 5173);
  assert.equal(localStart(80), 8080);
  assert.equal(localStart(1024), 1024);
});

const T = (address, labels, state = "live") => toTerminal({ address, state, labels });
test("forwardsFrom reads labelled local terminals only", () => {
  const f = forwardsFrom([
    T("t9", { "office.forward": "m/sp1", "office.forward.machine": "m", "office.forward.port": "5173", "office.forward.local": "5174", "office.forward.boot": "b1" }),
    T("t10", { "office.forward": "m/sp1", "office.forward.port": "8765", "office.forward.local": "8765" }, "exited"),
    T("m/t3", { "office.forward": "x" }),
    T("t11", {}),
  ]);
  assert.deepEqual(f.map((x) => [x.address, x.port, x.local, x.live, x.boot]), [["t9", 5173, 5174, true, "b1"], ["t10", 8765, 8765, false, null]]);
  assert.equal(f[0].machine, "m");
});

test("toKill: other boots, closed spaces on ready machines, ports missing twice", () => {
  const fw = (address, o = {}) => ({ address, space: "m/sp1", machine: "m", port: 1, local: 1, boot: "b1", live: true, ...o });
  const r = toKill({
    forwards: [fw("a"), fw("b", { boot: "old" }), fw("c", { space: "m/gone" }), fw("d", { space: "n/gone", machine: "n" }), fw("e"), fw("f", { live: false })],
    spaceIds: new Set(["m/sp1"]), readyMachines: new Set(["m"]), boot: "b1", missing: { e: 2, a: 1 },
  });
  assert.deepEqual(r, [{ address: "b", reason: "boot" }, { address: "c", reason: "space" }, { address: "e", reason: "remote" }]);
});
