import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { Backend } from "../renderer/backend.js";

class FakeWS {
  static last;
  constructor(url) { this.url = url; this.sent = []; this.readyState = 0; FakeWS.last = this; }
  send(s) { this.sent.push(JSON.parse(s)); }
  close() { this.readyState = 3; this.onclose?.({}); }
  open() { this.readyState = 1; this.onopen?.({}); }
  recv(m) { this.onmessage?.({ data: JSON.stringify(m) }); }
}

const mk = (opts = {}) => new Backend({ WebSocketImpl: FakeWS, getBackend: async () => ({ port: 1234, token: "tok" }), ...opts });
const tick = () => new Promise((r) => setImmediate(r));

async function connected(b) {
  b.connect(); await tick();
  const ws = FakeWS.last; ws.open();
  assert.deepEqual(ws.sent[0], { type: "auth", token: "tok" });
  assert.equal(ws.url, "ws://127.0.0.1:1234");
  ws.recv({ type: "hello", version: 1 });
  return ws;
}

test("auth first, then events world/patch/toast/status", async () => {
  const b = mk(); const ev = [];
  for (const k of ["world", "patch", "toast", "status"]) b.on(k, (v) => ev.push([k, v]));
  const ws = await connected(b);
  ws.recv({ type: "world", state: { rooms: [] } });
  ws.recv({ type: "patch", ops: [1] });
  ws.recv({ type: "toast", text: "hi" });
  assert.deepEqual(ev.filter((e) => e[0] !== "status").map((e) => e[0]), ["world", "patch", "toast"]);
  assert.equal(ev.find((e) => e[0] === "status" && e[1] === "connected") !== undefined, true);
});

test("backend: term and term_end messages are emitted as events", async () => {
  const b = mk(); const ev = [];
  b.on("term", (v) => ev.push(["term", v]));
  b.on("term_end", (v) => ev.push(["term_end", v]));
  const ws = await connected(b);
  ws.recv({ type: "term", session: "s1", data: "hello" });
  ws.recv({ type: "term_end", session: "s1", reason: "exit" });
  assert.deepEqual(ev, [
    ["term", { type: "term", session: "s1", data: "hello" }],
    ["term_end", { type: "term_end", session: "s1", reason: "exit" }],
  ]);
});

test("backend: mod_event messages are emitted as events", async () => {
  const b = mk(); const ev = [];
  b.on("mod_event", (v) => ev.push(v));
  const ws = await connected(b);
  ws.recv({ type: "mod_event", id: "printer", event: "ping" });
  assert.deepEqual(ev, [{ type: "mod_event", id: "printer", event: "ping" }]);
});

test("backend: mod_panel messages are emitted as events", async () => {
  const b = mk(); const ev = [];
  b.on("mod_panel", (v) => ev.push(v));
  const ws = await connected(b);
  ws.recv({ type: "mod_panel", id: "fax", msg: { page: 2 } });
  assert.deepEqual(ev, [{ type: "mod_panel", id: "fax", msg: { page: 2 } }]);
});

test("request matches results by id; errors reject", async () => {
  const b = mk(); const ws = await connected(b);
  const p1 = b.request("send", { a: 1 });
  const p2 = b.request("hire", {});
  const [r1, r2] = ws.sent.slice(1);
  assert.notEqual(r1.id, r2.id);
  assert.equal(r1.type, "req"); assert.equal(r1.op, "send"); assert.deepEqual(r1.args, { a: 1 });
  ws.recv({ type: "result", id: r2.id, ok: false, error: "boom" });
  ws.recv({ type: "result", id: r1.id, ok: true, value: 42 });
  assert.equal(await p1, 42);
  await assert.rejects(p2, /boom/);
});

test("request times out after 30 s", async () => {
  const b = mk({ timeoutMs: 20 }); await connected(b);
  await assert.rejects(b.request("hire", {}), /timeout: hire/);
  let over = false; const sent = b.request("send", {}).catch((e) => { over = true; return e; }); await new Promise((r) => setTimeout(r, 35)); assert.equal(over, false, "a message may be held back by herdr");
  assert.match((await sent).message, /timeout: send/);
});

test("request while disconnected rejects; close rejects pending and emits status", async () => {
  const b = mk();
  await assert.rejects(b.request("x"), /not connected/);
  const ws = await connected(b);
  const p = b.request("x");
  const st = []; b.on("status", (s) => st.push(s));
  ws.close();
  await assert.rejects(p, /closed/);
  assert.equal(st.at(-1), "disconnected");
});

test("reconnect to new port on restart", async () => {
  let port = 1;
  const b = new Backend({ WebSocketImpl: FakeWS, getBackend: async () => ({ port: port++, token: "t" }) });
  b.connect(); await tick(); const a = FakeWS.last;
  b.reconnect(); await tick();
  assert.notEqual(FakeWS.last, a);
  assert.equal(FakeWS.last.url, "ws://127.0.0.1:2");
});
