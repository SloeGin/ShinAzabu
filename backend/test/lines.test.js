import { test } from "node:test";
import assert from "node:assert/strict";
import { CoreLines } from "../src/sources/herdr/lines.js";
import { HerdrTerminals } from "../src/sources/herdr/terminals.js";

/** Like the core: one request at a time per connection; a request to `silent` never returns. */
function stub(name, log, { fail = () => false } = {}) {
  let tail = Promise.resolve();
  return {
    established: true, stopped: false,
    async start() { log.push(`start ${name}`); if (fail()) throw new Error("no core"); },
    stop() { this.stopped = true; },
    call(method, params) {
      const r = tail.then(() => (params.on === "silent" ? new Promise(() => {}) : `${name}:${method}`));
      tail = r;
      return r;
    },
  };
}
const setup = (opts) => {
  const log = [], made = [], main = stub("main", log);
  const lines = new CoreLines({ main, make: () => { const c = stub(`line${made.length + 1}`, log, opts); made.push(c); return c; } });
  return { lines, main, made, log };
};
const soon = (p) => Promise.race([p, new Promise((_, rej) => { setTimeout(() => rej(new Error("held back")), 200); })]);

test("a silent machine holds back neither local requests nor another machine's", async () => {
  const { lines } = setup();
  lines.call("doc.get", { on: "silent" });
  assert.equal(await soon(lines.call("terminal.list", {})), "main:terminal.list");
  assert.equal(await soon(lines.call("machine.list")), "main:machine.list");
  assert.equal(await soon(lines.call("terminal.read", { terminal: "vps/t1" })), "line2:terminal.read");
});

test("one connection per machine, by `on` or the terminal's address; local terminals use the main one", async () => {
  const { lines, made, log } = setup();
  const r = await Promise.all([
    lines.call("doc.get", { on: "vps" }), lines.call("terminal.kill", { terminal: "vps/t1" }), lines.call("terminal.kill", { terminal: "t1" }),
  ]);
  assert.deepEqual(r, ["line1:doc.get", "line1:terminal.kill", "main:terminal.kill"]);
  assert.deepEqual(log, ["start line1"]);
  lines.stop(); await new Promise((x) => setImmediate(x));
  assert.ok(made[0].stopped);
});

test("a connection that can't start is tried afresh next time; none is opened while the core is down", async () => {
  let bad = true;
  const { lines, main, made } = setup({ fail: () => bad });
  await assert.rejects(lines.call("doc.get", { on: "vps" }), /no core/);
  assert.ok(made[0].stopped);
  bad = false;
  assert.equal(await lines.call("doc.get", { on: "vps" }), "line2:doc.get");
  main.established = false;
  await lines.call("doc.get", { on: "other" });
  assert.equal(made.length, 2);
});

test("a slow command on this machine holds back neither a message nor the other commands", async () => {
  const { lines, log, made } = setup(), terminals = new HerdrTerminals({ rpc: lines, hc: "/bin/hc" });
  terminals.exec(null, ["usage"], { line: "usage" }); await new Promise((r) => setImmediate(r));
  const usage = made[0]; usage.call("machine.exec", { on: "silent" });   // one that never ends
  terminals.exec(null, ["usage"], { line: "usage" }).catch(() => {});
  assert.match(await soon(terminals.send("t1", "hi")), /terminal\.send$/);
  assert.equal(await soon(lines.call("terminal.list", {})), "main:terminal.list");
  await soon(terminals.exec(null, ["cat"])); await soon(terminals.exec(null, ["cat"]));
  assert.deepEqual(log, ["start line1", "start line2", "start line3"], "the slow one, the message, the other commands");
});

test("commands on an ssh machine leave the line its messages use; the line's name does not reach the core", async () => {
  const { lines, made } = setup(), seen = [], terminals = new HerdrTerminals({ rpc: lines, hc: "/bin/hc" });
  await terminals.look("vps/t1"); const call = made[0].call; made[0].call = (...a) => { seen.push(a); return call(...a); };
  await terminals.exec("vps", ["ls"], { waitMs: 8000 }); assert.equal(made.length, 2); assert.deepEqual(seen, []);
  made[1].call = (...a) => { seen.push(a); return Promise.resolve({}); };
  await terminals.exec("vps", ["ls"], { waitMs: 8000 }); assert.deepEqual(seen, [["machine.exec", { argv: ["ls"], on: "vps" }, { timeoutMs: 8000 }]]);
});

test("a message herdr holds back (a draft in that terminal) holds back nothing else: not another terminal's message, not a key", async () => {
  const { lines, made } = setup(), terminals = new HerdrTerminals({ rpc: lines, hc: "/bin/hc" });
  await terminals.send("t1", "one"); made[0].call("terminal.send", { on: "silent" });   // the next one waits behind it
  terminals.send("t1", "two").catch(() => {});
  await soon(terminals.send("t2", "hi")); await soon(terminals.keys("t1", ["esc"]));
  assert.equal(await soon(lines.call("terminal.list", {})), "main:terminal.list"); assert.equal(await soon(lines.call("machine.list")), "main:machine.list");
});

test("a line of its own is closed once nothing has used it for a while, never while something waits on it; a machine's stays", async () => {
  const log = [], made = [], timers = new Map(); let n = 0;
  const lines = new CoreLines({ main: stub("main", log), make: () => { const c = stub(`line${made.length + 1}`, log); made.push(c); return c; }, timers: { setTimeout: (fn) => { timers.set(++n, fn); return n; }, clearTimeout: (id) => timers.delete(id) } });
  const fire = async () => { for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } await new Promise((r) => setImmediate(r)); };
  await lines.call("doc.get", { on: "vps" }); await fire(); assert.equal(made[0].stopped, false);
  await lines.call("terminal.send", { terminal: "t1" }, { line: "send t1" }); lines.call("machine.exec", { on: "silent" }, { line: "x" }).catch(() => {}); await new Promise((r) => setImmediate(r));
  await fire(); assert.deepEqual(made.map((c) => c.stopped), [false, true, false]);
  await lines.call("terminal.send", { terminal: "t1" }, { line: "send t1" }); assert.equal(made.length, 4, "opened again");
});

test("a line that cannot be opened: what should have gone over it was surely not sent", async () => {
  const { lines } = setup({ fail: () => true });
  await assert.rejects(lines.call("terminal.send", { terminal: "t1" }, { line: "send t1" }), (e) => e.unsent === true);
});
