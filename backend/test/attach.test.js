import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { AttachStream } from "../src/core/attach.js";

const fake = path.join(path.dirname(fileURLToPath(import.meta.url)), "fake-hc-framed.js");

function setup(scenario = "basic") {
  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "attach-")), "log");
  process.env.FAKE_HC_LOG = log;
  const s = new AttachStream({ command: process.execPath, args: [fake, scenario] });
  const datas = [];
  s.on("data", (d) => datas.push(d.toString()));
  const ends = [];
  s.on("end", (e) => ends.push(e));
  const lines = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  return { s, datas, ends, lines };
}
const until = async (fn) => { for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(fn(), "condition not met"); };
const exited = (s) => until(() => s.proc.exitCode !== null || s.proc.signalCode !== null);

test("attach: hello framed, attach with size, paint arrives as data", async () => {
  const { s, datas, lines } = setup();
  const r = await s.open({ terminal: "t9", cols: 100, rows: 30, display: { bg: "#101418" } });
  assert.equal(r.channel, 5);
  await until(() => datas.length);
  assert.equal(datas[0], "$ ");
  const attach = lines().filter((l) => l.channel === 0).map((l) => JSON.parse(l.payload)).find((m) => m.method === "terminal.attach");
  assert.deepEqual(attach.params, { terminal: "t9", cols: 100, rows: 30, display: { bg: "#101418" } });
  assert.equal(lines()[0].hello.framed, true);
  s.close();
  await exited(s);
});

test("attach: input is echoed; resize, focus and credit go out as their frames", async () => {
  const { s, datas, lines } = setup();
  await s.open({ terminal: "t9", cols: 100, rows: 30 });
  s.write("ls\r");
  await until(() => datas.includes("ls\r"));
  s.resize(120, 40); s.focus(true); s.credit(2);
  await until(() => lines().some((l) => l.kind === 1));
  const by = (k) => lines().find((l) => l.kind === k && l.channel === 5)?.payload;
  assert.equal(by(3), "78002800");
  assert.equal(by(4), "01");
  assert.equal(by(1), "02000000");
  s.close();
  await exited(s);
});

test("attach: the shell exiting ends the stream with its reason", async () => {
  const { s, ends } = setup();
  await s.open({ terminal: "t9", cols: 100, rows: 30 });
  s.write("exit\r");
  await until(() => ends.length);
  await exited(s);
  assert.deepEqual(ends, [{ reason: "exited", exit_code: 0, signal: null }]);
});

test("attach: close() detaches", async () => {
  const { s, ends } = setup();
  await s.open({ terminal: "t9", cols: 100, rows: 30 });
  s.close();
  await until(() => ends.length);
  await exited(s);
  assert.deepEqual(ends, [{ reason: "detached" }]);
});

test("attach: a missing terminal rejects with its kind", async () => {
  const { s } = setup("missing");
  await assert.rejects(s.open({ terminal: "nope", cols: 80, rows: 24 }), (e) => e.kind === "not_found");
  s.close();
  await exited(s);
});

test("attach: a child that exits before the reply rejects as down", async () => {
  const s = new AttachStream({ command: process.execPath, args: ["-e", "process.exit(1)"] });
  await assert.rejects(s.open({ terminal: "t1", cols: 80, rows: 24 }), (e) => e.kind === "down");
});

test("attach: a corrupt frame before the reply rejects as down and kills the child", async () => {
  const { s } = setup("oversize");
  await assert.rejects(s.open({ terminal: "t1", cols: 80, rows: 24 }), (e) => e.kind === "down");
  await exited(s);
});

test("attach: close arriving with the process exit still ends with the core's reason", async () => {
  for (let i = 0; i < 5; i++) {
    const { s, ends, datas } = setup();
    await s.open({ terminal: "t9", cols: 100, rows: 30 });
    s.write("exit\r");
    await until(() => ends.length);
    assert.deepEqual(ends, [{ reason: "exited", exit_code: 0, signal: null }]);
    await exited(s);
  }
});

test("attach: a malformed attach reply rejects as a protocol error and kills the child", async () => {
  const { s } = setup("malformed");
  await assert.rejects(s.open({ terminal: "t9", cols: 80, rows: 24 }), (e) => e.kind === "protocol");
  await exited(s);
});

test("attach: a core that does not speak framed is refused as unsupported", async () => {
  const { s } = setup("old");
  await assert.rejects(s.open({ terminal: "t9", cols: 80, rows: 24 }), (e) => e.kind === "unsupported" && /too old/.test(e.message));
  await exited(s);
});

test("attach: an unanswered attach times out and kills the child", async () => {
  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "attach-")), "log");
  process.env.FAKE_HC_LOG = log;
  const s = new AttachStream({ command: process.execPath, args: [fake, "silent"], openTimeoutMs: 200 });
  await assert.rejects(s.open({ terminal: "t9", cols: 80, rows: 24 }), (e) => e.kind === "timeout");
  await exited(s);
});

test("attach: the child exiting after our close still ends as detached", async () => {
  const { s, ends } = setup("closeexit");
  await s.open({ terminal: "t9", cols: 100, rows: 30 });
  s.close();
  await until(() => ends.length);
  await exited(s);
  assert.deepEqual(ends, [{ reason: "detached" }]);
});
