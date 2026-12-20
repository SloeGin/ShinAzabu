import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { createServer } from "../src/ws/server.js";

const TOKEN = "ab".repeat(16);
const connect = (port) => new Promise((resolve, reject) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  ws.msgs = [];
  ws.waiters = [];
  ws.on("message", (d) => {
    const m = JSON.parse(d.toString());
    const w = ws.waiters.shift();
    if (w) w(m); else ws.msgs.push(m);
  });
  ws.next = () => new Promise((r) => { const m = ws.msgs.shift(); if (m) r(m); else ws.waiters.push(r); });
  ws.on("open", () => resolve(ws));
  ws.on("error", reject);
});
const closed = (ws) => new Promise((r) => ws.on("close", (code) => r(code)));

async function setup(handlers = {}, state = { rooms: [] }) {
  const srv = await createServer({ token: TOKEN, getState: () => state, handle: async (op, args, client) => handlers[op]?.(args, client) ?? null });
  return srv;
}

test("server rejects a client without the token", async () => {
  const srv = await setup();
  const ws = await connect(srv.port);
  const c = closed(ws);
  ws.send(JSON.stringify({ type: "auth", token: "wrong" }));
  assert.equal(await c, 4401);
  const ws2 = await connect(srv.port);
  const c2 = closed(ws2);
  ws2.send(JSON.stringify({ type: "req", id: 1, op: "send", args: {} }));
  assert.equal(await c2, 4401);
  await srv.close();
});

test("auth gives hello then world; req gets result with same id", async () => {
  const srv = await setup({ send: async (a) => ({ echoed: a }), boom: async () => { throw new Error("nope"); } }, { rooms: [{ id: "a" }] });
  const ws = await connect(srv.port);
  ws.send(JSON.stringify({ type: "auth", token: TOKEN }));
  assert.deepEqual(await ws.next(), { type: "hello", version: 1 });
  assert.deepEqual(await ws.next(), { type: "world", state: { rooms: [{ id: "a" }] } });
  ws.send(JSON.stringify({ type: "req", id: "r7", op: "send", args: { text: "你好" } }));
  assert.deepEqual(await ws.next(), { type: "result", id: "r7", ok: true, value: { echoed: { text: "你好" } } });
  ws.send(JSON.stringify({ type: "req", id: 8, op: "boom", args: {} }));
  assert.deepEqual(await ws.next(), { type: "result", id: 8, ok: false, error: "nope" });
  ws.close();
  await srv.close();
});

test("update sends a patch to authed clients; broadcast sends toasts; bad JSON is ignored", async () => {
  let state = { rooms: [{ id: "a", name: "A" }], people: [] };
  const srv = await createServer({ token: TOKEN, getState: () => state, handle: async () => null });
  const ws = await connect(srv.port);
  ws.send(JSON.stringify({ type: "auth", token: TOKEN }));
  await ws.next(); await ws.next();
  ws.send("not json");
  state = { rooms: [{ id: "a", name: "B" }], people: [] };
  srv.update(state);
  assert.deepEqual(await ws.next(), { type: "patch", ops: [{ path: ["rooms", "a"], value: { id: "a", name: "B" } }] });
  srv.broadcast({ type: "toast", level: "info", title: "t", body: "b" });
  assert.deepEqual(await ws.next(), { type: "toast", level: "info", title: "t", body: "b" });
  ws.close();
  await srv.close();
});

test("ready: an authed client gets no hello/world (and no patches) until ready settles", async () => {
  let state = { rooms: [] };
  let go;
  const ready = new Promise((r) => { go = r; });
  const srv = await createServer({ token: TOKEN, getState: () => state, handle: async () => null, ready });
  const ws = await connect(srv.port);
  ws.send(JSON.stringify({ type: "auth", token: TOKEN }));
  ws.send(JSON.stringify({ type: "req", id: 5, op: "x", args: {} })); // early: answered after hello, never dropped
  await new Promise((r) => setTimeout(r, 200));
  state = { rooms: [{ id: "a" }] };
  srv.update(state);
  srv.broadcast({ type: "toast", level: "info", title: "t", body: "b" });
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(ws.msgs, [], "nothing before ready");
  go();
  assert.deepEqual(await ws.next(), { type: "hello", version: 1 });
  assert.deepEqual(await ws.next(), { type: "world", state: { rooms: [{ id: "a" }] } });
  assert.deepEqual(await ws.next(), { type: "result", id: 5, ok: true });
  // a client connecting after ready is greeted at once
  const ws2 = await connect(srv.port);
  ws2.send(JSON.stringify({ type: "auth", token: TOKEN }));
  assert.deepEqual(await ws2.next(), { type: "hello", version: 1 });
  ws.close(); ws2.close();
  await srv.close();
});

test("server: handlers get the calling client; send reaches only it; onClose fires when it goes", async () => {
  const closedIds = [];
  const srv = await setup({
    who(_args, client) {
      client.send({ type: "term", session: "s1", data: "eA==" });
      client.onClose(() => closedIds.push(client.id));
      return client.id;
    },
  });
  const tick = (ms = 100) => new Promise((r) => setTimeout(r, ms));
  const a = await connect(srv.port);
  const b = await connect(srv.port);
  a.send(JSON.stringify({ type: "auth", token: TOKEN }));
  b.send(JSON.stringify({ type: "auth", token: TOKEN }));
  await a.next(); await a.next(); await b.next(); await b.next();

  a.send(JSON.stringify({ type: "req", id: 1, op: "who", args: {} }));
  assert.deepEqual(await a.next(), { type: "term", session: "s1", data: "eA==" });
  const resA = await a.next();
  assert.equal(resA.type, "result");
  assert.equal(resA.ok, true);
  const idA = resA.value;
  assert.equal(typeof idA, "number");
  await tick();
  assert.deepEqual(b.msgs, [], "B gets nothing from A's send");

  b.send(JSON.stringify({ type: "req", id: 2, op: "who", args: {} }));
  assert.deepEqual(await b.next(), { type: "term", session: "s1", data: "eA==" });
  const resB = await b.next();
  assert.notEqual(resB.value, idA, "ids differ per connection");
  assert.deepEqual(a.msgs, [], "A gets nothing from B's send");

  a.close();
  await closed(a);
  await tick();
  assert.deepEqual(closedIds, [idA]);
  b.close();
  await srv.close();
});
