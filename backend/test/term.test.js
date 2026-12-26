import "./zh.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { TermSessions } from "../src/services/term.js";

class FakeStream extends EventEmitter {
  constructor() { super(); this.opened = null; this.credits = []; this.closed = 0; this.written = []; this.resized = []; this.focused = []; this.failOpen = null; }
  async open(a) { if (this.failOpen) throw this.failOpen; this.opened = a; return {}; }
  write(d) { this.written.push(d); }
  resize(c, r) { this.resized.push([c, r]); }
  focus(on) { this.focused.push(on); }
  credit(n) { this.credits.push(n); }
  close() { this.closed++; }
}
const mk = () => {
  const streams = [];
  const world = { get: () => ({
    people: [{ address: "t1", room: "sp1" }, { address: "vps/t2", room: "vps/sp1" }],
    shells: [{ address: "vps/t9", room: "vps/sp1", embedded: true }, { address: "t3", room: "sp1", embedded: false }],
  }) };
  const ts = new TermSessions({ world, terminals: { openStream: () => { const s = new FakeStream(); streams.push(s); return s; } } });
  return { ts, streams };
};
const client = (id = 1) => { const c = { id, sent: [], closers: [], send: (m) => c.sent.push(m), onClose: (f) => c.closers.push(f) }; return c; };

test("term: attach opens a stream on a live office terminal with the drawer's size", async () => {
  const { ts, streams } = mk();
  const r = await ts.attach({ address: "vps/t9", cols: 100, rows: 30 }, client());
  assert.deepEqual(r, { session: "s1" });
  assert.deepEqual(streams[0].opened, { address: "vps/t9", cols: 100, rows: 30, display: { bg: "#11151c", fg: "#d8dee9", cursor: "#e6e1d7" } });
  assert.deepEqual(await ts.attach({ address: "vps/t9", cols: 80, rows: 24 }, client()), { session: "s2" });
});

test("term: attach opens a stream on an agent too, local or on another machine", async () => {
  const { ts, streams } = mk();
  assert.deepEqual(await ts.attach({ address: "t1", cols: 80, rows: 24 }, client()), { session: "s1" });
  assert.deepEqual(await ts.attach({ address: "vps/t2", cols: 90, rows: 20 }, client()), { session: "s2" });
  assert.deepEqual(streams.map((x) => x.opened.address), ["t1", "vps/t2"]);
});

test("term: attaching to anything else is refused", async () => {
  const { ts, streams } = mk();
  for (const address of ["t3", "t8"]) await assert.rejects(ts.attach({ address, cols: 80, rows: 24 }, client()));
  for (const [cols, rows] of [[0, 24], [80, 1.5], [1001, 24], ["80", 24]]) await assert.rejects(ts.attach({ address: "vps/t9", cols, rows }, client()));
  assert.equal(streams.length, 0);
});

test("term: a failed open registers nothing", async () => {
  const { ts, streams } = mk();
  const orig = ts.attach.bind(ts);
  ts.terminals.openStream = () => { const s = new FakeStream(); s.failOpen = Object.assign(new Error("nf"), { kind: "not_found" }); streams.push(s); return s; };
  await assert.rejects(orig({ address: "vps/t9", cols: 80, rows: 24 }, client()), /nf/);
  assert.equal(streams[0].closed, 0);
});

test("term: output goes to the attaching client as base64 and is credited", async () => {
  const { ts, streams } = mk();
  const c = client();
  const { session } = await ts.attach({ address: "vps/t9", cols: 80, rows: 24 }, c);
  streams[0].emit("data", Buffer.from("你好"));
  assert.deepEqual(c.sent, [{ type: "term", session, data: "5L2g5aW9" }]);
  assert.deepEqual(streams[0].credits, [6]);
});

test("term: input, resize and focus reach the stream", async () => {
  const { ts, streams } = mk();
  const c = client();
  const { session } = await ts.attach({ address: "vps/t9", cols: 80, rows: 24 }, c);
  assert.equal(ts.input({ session, data: "ls\r" }, c), null);
  assert.equal(ts.resize({ session, cols: 90, rows: 40 }, c), null);
  assert.equal(ts.focus({ session, on: true }, c), null);
  assert.deepEqual([streams[0].written, streams[0].resized, streams[0].focused], [["ls\r"], [[90, 40]], [true]]);
  assert.throws(() => ts.resize({ session, cols: 0, rows: 40 }, c));
  assert.throws(() => ts.input({ session, data: 5 }, c));
});

test("term: detach closes the stream and never kills", async () => {
  const { ts, streams } = mk();
  const c = client();
  const { session } = await ts.attach({ address: "vps/t9", cols: 80, rows: 24 }, c);
  assert.equal(ts.detach({ session }, c), null);
  assert.equal(streams[0].closed, 1);
  assert.ok(!("core" in ts));
  assert.throws(() => ts.input({ session, data: "x" }, c));
});

test("term: a shell that exits ends the session with its reason", async () => {
  const { ts, streams } = mk();
  const c = client();
  const { session } = await ts.attach({ address: "vps/t9", cols: 80, rows: 24 }, c);
  streams[0].emit("end", { reason: "exited", exit_code: 0 });
  assert.deepEqual(c.sent, [{ type: "term_end", session, reason: "exited" }]);
  assert.throws(() => ts.input({ session, data: "x" }, c));
});

test("term: the client going away detaches all its sessions", async () => {
  const { ts, streams } = mk();
  const c = client();
  await ts.attach({ address: "vps/t9", cols: 80, rows: 24 }, c);
  await ts.attach({ address: "vps/t9", cols: 80, rows: 24 }, c);
  c.closers.forEach((f) => f());
  assert.deepEqual(streams.map((s) => s.closed), [1, 1]);
  streams[0].emit("end", { reason: "detached" });
  assert.deepEqual(c.sent, []);
});

test("term: another client's session is refused", async () => {
  const { ts, streams } = mk();
  const { session } = await ts.attach({ address: "vps/t9", cols: 80, rows: 24 }, client(1));
  const other = client(2);
  for (const op of ["input", "resize", "focus", "detach"]) assert.throws(() => ts[op]({ session, data: "x", cols: 80, rows: 24, on: true }, other));
  assert.equal(streams[0].closed, 0);
});

test("term: output that arrives before open resolves is delivered and credited", async () => {
  const { ts, streams } = mk();
  ts.terminals.openStream = () => {
    const s = new FakeStream();
    s.open = async (a) => { s.opened = a; s.emit("data", Buffer.from("hi")); return {}; };
    streams.push(s);
    return s;
  };
  const c = client();
  const { session } = await ts.attach({ address: "vps/t9", cols: 80, rows: 24 }, c);
  assert.deepEqual(c.sent, [{ type: "term", session, data: "aGk=" }]);
  assert.deepEqual(streams[0].credits, [2]);
});

test("term: the secretary's terminal attaches as an agent's", async () => {
  const world = { get: () => ({ people: [], shells: [], secretary: { person: { address: "s1", room: null, kind: "secretary" } } }) };
  const ts = new TermSessions({ world, terminals: { openStream: () => new FakeStream() } });
  assert.deepEqual(await ts.attach({ address: "s1", cols: 80, rows: 24 }, client()), { session: "s1" });
});
