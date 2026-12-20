import crypto from "node:crypto";
import { WebSocketServer } from "ws";
import { diff } from "./diff.js";

const AUTH_TIMEOUT_MS = 5000;

/**
 * Loopback WebSocket server. First client message must be {type:"auth",token}.
 * getState() -> current world state; handle(op, args, client) -> value (throw = error result).
 * client = { id, send(msg), onClose(fn) }: id is unique per connection (1, 2, ... per server), send reaches only that
 * socket (a no-op once it closed), onClose callbacks run once when it closes (run at once if it already has).
 * Ops and their args live in main.js `handlers` (e.g. hire {roomId, app, task?, name?}).
 * ready: optional promise; an authed client gets hello/world (and patches) only once it settles, so a client that
 * connects right after a backend restart never sees an empty world first (main.js caps the wait).
 */
export async function createServer({ token, getState, handle, ready = null, log = (...a) => console.error(...a) }) {
  const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await new Promise((r, j) => { wss.once("listening", r); wss.once("error", j); });
  const port = wss.address().port;
  let last = JSON.parse(JSON.stringify(getState()));
  const authed = new Set();
  const clients = new WeakMap(); // ws -> client handed to handle()
  let nextId = 1;
  const waiting = new Map(); // token ok, waiting for `ready` -> requests that came early (answered after hello)
  let isReady = !ready;
  const serve = (ws, msg) => {
    if (msg.type !== "req") return;
    const client = clients.get(ws);
    Promise.resolve().then(() => handle(msg.op, msg.args ?? {}, client))
      .then((value) => send(ws, { type: "result", id: msg.id, ok: true, ...(value === undefined || value === null ? {} : { value }) }))
      .catch((e) => send(ws, { type: "result", id: msg.id, ok: false, error: String(e?.message ?? e) }));
  };
  const greet = (ws) => {
    const early = waiting.get(ws) ?? [];
    waiting.delete(ws);
    if (ws.readyState !== 1) return;
    authed.add(ws);
    send(ws, { type: "hello", version: 1 });
    send(ws, { type: "world", state: getState() });
    for (const m of early) serve(ws, m);
  };
  if (ready) Promise.resolve(ready).catch(() => {}).then(() => { isReady = true; for (const ws of [...waiting.keys()]) greet(ws); });

  const send = (ws, msg) => { try { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); } catch (e) { log("ws send failed:", e.message); } };
  const tokenOk = (t) => {
    const a = Buffer.from(String(t ?? "")), b = Buffer.from(token);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  wss.on("connection", (ws) => {
    const timer = setTimeout(() => ws.close(4401, "auth timeout"), AUTH_TIMEOUT_MS);
    let closedNow = false;
    const closers = [];
    clients.set(ws, {
      id: nextId++,
      send: (msg) => send(ws, msg),
      onClose(fn) { if (closedNow) fn(); else closers.push(fn); },
    });
    ws.on("error", () => {});
    ws.on("close", () => {
      clearTimeout(timer); authed.delete(ws); waiting.delete(ws);
      closedNow = true;
      for (const fn of closers.splice(0)) { try { fn(); } catch (e) { log("ws onClose failed:", e.message); } }
    });
    ws.on("message", (data) => {
      let msg;
      try { msg = JSON.parse(data.toString()); } catch { return; }
      if (!msg || typeof msg !== "object") return;
      if (waiting.has(ws)) { waiting.get(ws).push(msg); return; } // nothing is answered before hello
      if (!authed.has(ws)) {
        if (msg.type === "auth" && tokenOk(msg.token)) {
          clearTimeout(timer);
          if (isReady) greet(ws); else waiting.set(ws, []);
        } else ws.close(4401, "unauthorized");
        return;
      }
      serve(ws, msg);
    });
  });

  return {
    port,
    update(state) {
      const ops = diff(last, state);
      last = JSON.parse(JSON.stringify(state));
      if (!ops.length) return;
      for (const ws of authed) send(ws, { type: "patch", ops });
    },
    broadcast(msg) { for (const ws of authed) send(ws, msg); },
    close() {
      for (const ws of wss.clients) ws.terminate();
      return new Promise((r) => wss.close(() => r()));
    },
  };
}
