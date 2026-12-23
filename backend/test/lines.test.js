import { test } from "node:test";
import assert from "node:assert/strict";
import { CoreLines } from "../src/core/lines.js";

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
