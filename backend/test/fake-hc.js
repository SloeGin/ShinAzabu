// Fake `hc connect` for tests. Usage: node fake-hc.js <scenario>
// scenarios: basic | ooo (answers id 2 before id 1) | exit-once:<markerFile>
// hold-snapshot (events snapshot after 1.2 s) | slow-machines (machine.list never answers)
import fs from "node:fs";
import readline from "node:readline";

const scenario = process.argv[2] || "basic";
const send = (m) => process.stdout.write(JSON.stringify(m) + "\n");
const rl = readline.createInterface({ input: process.stdin });
let first = true;
let held = null;
const log = process.env.FAKE_HC_LOG;
if (process.env.FAKE_HC_SPAWNS) fs.appendFileSync(process.env.FAKE_HC_SPAWNS, "x\n");
// exit-always: never works. need-marker:<file>: exits until <file> exists.
// die-after-first:<file>: first spawn works (creates file), later spawns exit at once.
if (scenario === "exit-always") process.exit(1);
if (scenario.startsWith("need-marker:") && !fs.existsSync(scenario.slice(12))) process.exit(1);
if (scenario.startsWith("die-after-first:")) {
  const f = scenario.slice(16);
  if (fs.existsSync(f)) process.exit(1);
  fs.writeFileSync(f, "1");
}

rl.on("line", (line) => {
  const msg = JSON.parse(line);
  if (log) fs.appendFileSync(log, line + "\n");
  if (first) {
    first = false;
    if (msg.method !== "hello" || msg.params?.generation !== 1) {
      send({ jsonrpc: "2.0", id: msg.id, error: { code: -1, message: "bad hello", data: { kind: "bad_hello" } } });
      return;
    }
  }
  const ok = (result) => send({ jsonrpc: "2.0", id: msg.id, result });
  switch (msg.method) {
    case "hello":
      return ok({ core: "fake", features: [], methods: [], framed: false, generation: 1 });
    case "machine.list":
      if (scenario === "slow-machines") return; // never answers: readiness waits for the cap
      return ok(null);
    case "terminal.list": // the backend's periodic re-read: the same terminals the subscription started with
      return ok({ terminals: scenario === "forward-boot"
        ? [{ address: "t9", state: "live", labels: { "office.forward": "sp1", "office.forward.machine": "vps", "office.forward.port": "3000", "office.forward.local": "3000", "office.forward.boot": process.env.FAKE_BOOT } }]
        : scenario.startsWith("resub-fail:") ? [{ address: "t1", state: "live" }, { address: "t2", state: "live" }]
        : scenario === "hold-snapshot" ? [{ address: "t1" }] : [{ address: "t1" }, { address: "t2" }] });
    case "events.subscribe":
      if (scenario === "hold-snapshot" && !msg.params?.docs) {
        setTimeout(() => ok({ channel: "c1", seq: 1, terminals: [{ address: "t1" }] }), 1200);
        return;
      }
      if (scenario.startsWith("resub-fail:") && !msg.params?.docs) {
        // 1st {}-subscribe ok + missed; 2nd fails; later ones ok
        const f = scenario.slice(11);
        const n = fs.existsSync(f) ? fs.readFileSync(f, "utf8").length : 0;
        fs.appendFileSync(f, "x");
        if (n === 0) { ok({ channel: "c1", seq: 1, terminals: [{ address: "t1", state: "live" }] }); send({ jsonrpc: "2.0", method: "missed", params: {} }); return; }
        if (n === 1) return send({ jsonrpc: "2.0", id: msg.id, error: { code: -1, message: "busy", data: { kind: "busy" } } });
        return ok({ channel: "c1", seq: 1, terminals: [{ address: "t1", state: "live" }, { address: "t2", state: "live" }] });
      }
      ok({ channel: "c1", seq: 1, terminals: scenario === "forward-boot"
        ? [{ address: "t9", state: "live", labels: { "office.forward": "sp1", "office.forward.machine": "vps", "office.forward.port": "3000", "office.forward.local": "3000", "office.forward.boot": process.env.FAKE_BOOT } }]
        : [{ address: "t1" }, { address: "t2" }] });
      send({ jsonrpc: "2.0", method: "event", params: { address: "t1", seq: 2 } });
      send({ jsonrpc: "2.0", method: "heartbeat", params: { seq: 3 } });
      send({ jsonrpc: "2.0", method: "missed", params: {} });
      return;
    case "fail":
      return send({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: "nope", data: { kind: "not_found" } } });
    case "slow":
      return; // never answers
    case "echo":
      if (scenario === "ooo") {
        if (!held) { held = msg; return; }
        send({ jsonrpc: "2.0", id: msg.id, result: msg.params });
        send({ jsonrpc: "2.0", id: held.id, result: held.params });
        held = null;
        return;
      }
      return ok(msg.params);
    case "die":
      process.exit(1);
    default:
      return ok(null);
  }
});
