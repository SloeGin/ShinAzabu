// Fake `hc connect` for tests. Usage: node fake-hc.js <scenario>
// scenarios: basic | ooo (answers id 2 before id 1) | exit-once:<markerFile>
// office:<file>: keeps its terminals and the local document in <file> ({ terminals, doc, screen? }), which the test edits too;
// it may also hold machines (machine.list), docs (by machine), version (then doc.set works, tells who watches documents, and
// refuses an old version) and exec (what every machine.exec prints);
// a framed connection (a terminal drawer) is answered by fake-hc-framed.js
// hold-snapshot (events snapshot after 1.2 s) | slow-machines (machine.list never answers)
import fs from "node:fs";
import readline from "node:readline";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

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

const officeFile = scenario.startsWith("office:") ? scenario.slice(7) : null;
/** The answer of the office scenario, or undefined for a method it does not know. */
function office({ method, params: p = {} }) {
  const s = JSON.parse(fs.readFileSync(officeFile, "utf8")), x = s.terminals.find((y) => y.address === p.terminal);
  const save = (result) => { fs.writeFileSync(`${officeFile}.tmp`, JSON.stringify(s)); fs.renameSync(`${officeFile}.tmp`, officeFile); return result; };
  switch (method) {
    case "events.subscribe": return { channel: "c1", seq: 1, terminals: s.terminals };
    case "terminal.list": return { terminals: s.terminals.filter((y) => p.all || y.state === "live") };
    case "doc.get": return { value: p.on ? s.docs?.[p.on] : s.doc, version: (p.on ? s.versions?.[p.on] : s.version) ?? 1 };
    case "doc.set": {
      if (s.version == null) return undefined;
      const now = p.on ? (s.versions ??= {})[p.on] ?? 1 : s.version;
      if (p.version !== now) return { error: { code: -1, message: "version conflict", data: { kind: "conflict" } } };
      if (p.on) { s.docs[p.on] = p.value; s.versions[p.on] = now + 1; } else { s.doc = p.value; s.version = now + 1; }
      return save({ version: now + 1 });
    }
    case "machine.list": return s.machines ? { machines: s.machines } : undefined;
    case "terminal.get": return s.version == null ? undefined : x;
    case "terminal.run": {
      const address = `${p.on ? `${p.on}/` : ""}new${s.terminals.length + 1}`;
      s.terminals.push({ address, state: "live", labels: p.labels ?? {}, argv: p.argv, cwd: p.cwd, parent: null, status: null, turn: 0, foreground: { pid: 1, name: "node", cwd: p.cwd }, created_ms: Date.now() });
      return save({ address });
    }
    case "terminal.kill": x.state = "finished"; return save({});
    case "terminal.rm": s.terminals = s.terminals.filter((y) => y !== x); return save({});
    case "terminal.label": Object.assign(x.labels, p.labels); return save({});
    case "terminal.send": return { turn: x.turn, status: x.status?.state };
    case "terminal.read": return { text: s.screen ?? "" };
    case "machine.exec": return s.exec == null ? { code: 1, stdout: "" } : { code: 0, stdout: Buffer.from(s.exec).toString("base64") };
  }
}

/** An event for each change of the document, as the core sends to whoever subscribed to it. */
function watchDoc() {
  const version = () => JSON.parse(fs.readFileSync(officeFile, "utf8")).version;
  let last = version();
  if (last == null) return;
  setInterval(() => {
    const now = version();
    if (now !== last) { last = now; send({ jsonrpc: "2.0", method: "event", params: { type: "doc", data: { name: "herdr-app" } } }); }
  }, 30).unref();
}

rl.on("line", (line) => {
  const msg = JSON.parse(line);
  if (first && officeFile && msg.params?.framed) {
    rl.close();   // nothing more is in it: the client waits for the hello's answer
    const framed = spawn(process.execPath, [fileURLToPath(new URL("./fake-hc-framed.js", import.meta.url)), "basic"], { stdio: ["pipe", "inherit", "inherit"] });
    framed.stdin.write(line + "\n");
    process.stdin.pipe(framed.stdin);
    framed.on("exit", () => process.exit(0));
    return;
  }
  if (log) fs.appendFileSync(log, line + "\n");
  if (first) {
    first = false;
    if (msg.method !== "hello" || msg.params?.generation !== 1) {
      send({ jsonrpc: "2.0", id: msg.id, error: { code: -1, message: "bad hello", data: { kind: "bad_hello" } } });
      return;
    }
  }
  const ok = (result) => send({ jsonrpc: "2.0", id: msg.id, result });
  const known = officeFile ? office(msg) : undefined;
  if (known?.error) return send({ jsonrpc: "2.0", id: msg.id, error: known.error });
  if (known !== undefined) {
    if (msg.method === "events.subscribe" && msg.params?.docs) watchDoc();
    return ok(known);
  }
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
