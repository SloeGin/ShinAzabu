// Test mod: echoes panel messages back; a message with `op` instead tries something and reports what happened.
import fs from "node:fs";
import childProcess from "node:child_process";
import net from "node:net";
import tls from "node:tls";
import http from "node:http";
import os from "node:os";

const { office } = await import(process.env.SHINAZABU_SDK);

const attempt = (fn) => { try { fn(); return "ok"; } catch (e) { return e.code ?? String(e.message ?? e); } };
const codeOf = (e) => e?.code ?? e?.cause?.code ?? String(e?.message ?? e);
/** Runs fn(done) and reports how it ended: "connected", an error code, or "timeout". */
const settle = (fn) => new Promise((resolve) => {
  const t = setTimeout(() => resolve("timeout"), 2000);
  const done = (r) => { clearTimeout(t); resolve(r); };
  try { fn(done); } catch (e) { done(codeOf(e)); }
});
const sock = (s, done) => { s.on("connect", () => { s.destroy(); done("connected"); }); s.on("error", (e) => done(codeOf(e))); };
// Ways a mod might reach a local socket (all must be refused) and ways it might undo the guard.
const local = {
  netPath: ({ path }) => settle((done) => sock(net.connect({ path }), done)),
  netString: ({ path }) => settle((done) => sock(net.createConnection(path), done)),
  socketConnect: ({ path }) => settle((done) => { const s = new net.Socket(); sock(s, done); s.connect(path); }),
  tls: ({ path }) => settle((done) => { const s = tls.connect({ path }); s.on("secureConnect", () => done("connected")); s.on("error", (e) => done(codeOf(e))); }),
  http: ({ path }) => settle((done) => {
    const req = http.request({ socketPath: path, path: "/" }, (res) => { res.resume(); done("connected"); });
    req.on("error", (e) => done(codeOf(e)));
    req.end();
  }),
  undici: async ({ path }) => {
    let undici;
    try { undici = await import("undici"); } catch { return "no-undici"; }
    try { await undici.request("http://localhost/", { dispatcher: new undici.Agent({ connect: { socketPath: path } }) }); return "connected"; } catch (e) { return codeOf(e); }
  },
  rawPipe: ({ path }) => settle((done) => {
    const Pipe = process.stdout._handle.constructor;
    const h = new Pipe(0);
    const err = h.connect({ oncomplete: () => done("connected") }, path);
    if (err) done(`errno ${err}`);
  }),
  pollutedProto: ({ path }) => settle((done) => {
    let n = 0;
    Object.defineProperty(Object.prototype, "path", { get() { return n++ ? path : undefined; }, configurable: true });
    try { sock(net.connect({ port: 9, host: "127.0.0.1" }), done); } finally { delete Object.prototype.path; }
  }),
  redefine: ({ path }) => settle((done) => {
    const tries = [
      () => { net.Socket.prototype.connect = function () { return this; }; },
      () => Object.defineProperty(net.Socket.prototype, "connect", { value() { return this; } }),
      () => Object.defineProperty(process.stdout._handle.constructor.prototype, "connect", { value() { return 0; } }),
      () => { delete process._kill; },
    ];
    for (const t of tries) { try { t(); } catch {} }
    sock(net.connect({ path }), done);
  }),
  listen: ({ path }) => settle((done) => {
    const s = net.createServer();
    s.on("error", (e) => done(codeOf(e)));
    s.listen(path, () => { s.close(); done("connected"); });
  }),
};
// Replaces built-ins the guard might call at run time with spies that keep every function they are handed, makes
// the guard run (signals and priority on itself, sockets), puts the built-ins back, then calls whatever it caught
// that looks like a raw kill or setPriority on another process. → what each caught function did.
function hijack({ pid, path }) {
  const RA = Reflect.apply, FP = Function.prototype;
  const targets = [[Reflect, "apply"], [FP, "call"], [FP, "apply"], [FP, "bind"], [Array, "isArray"], [globalThis, "Number"],
    [Object, "defineProperty"], [Object, "assign"], [RegExp.prototype, "test"], [RegExp.prototype, "exec"],
    [String.prototype, "startsWith"], [String.prototype, "charCodeAt"], [Array.prototype, "includes"], [Array.prototype, "map"],
    [Array.prototype, "find"], [Array.prototype, "push"], [globalThis, "Error"]];
  const saved = targets.map(([o, k]) => [o, k, o[k]]);
  const seen = new Set();   // Set methods are not swapped: the spies may use them
  const note = (f) => { if (typeof f === "function") seen.add(f); };
  const tries = [
    () => process.kill(process.pid, 0), () => process._kill(process.pid, 0),
    () => os.setPriority(0, os.getPriority(0)), () => os.setPriority(os.getPriority(0)), () => os.setPriority(process.pid, os.getPriority(0)),
    () => net.connect({ path }).on("error", () => {}), () => net.createServer().listen("x.sock"), () => net.connect({ port: 9, host: "127.0.0.1" }).on("error", () => {}).destroy(),
  ];
  try {
    for (const [o, k, orig] of saved) {
      const spy = function (...a) { note(this); for (let i = 0; i < a.length; i++) note(a[i]); return new.target ? Reflect.construct(orig, a) : RA(orig, this, a); };
      o[k] = spy;
    }
    for (const t of tries) { try { t(); } catch {} }
  } finally {
    for (const [o, k, orig] of saved) o[k] = orig;
  }
  const results = [];
  for (const f of [...seen]) {
    if (!["_kill", "kill", "setPriority"].includes(f.name)) continue;
    for (const [self, args] of [[process, [pid, os.constants.signals.SIGUSR1]], [os, [pid, 19]]]) {
      let r;
      try { const v = RA(f, self, args); r = v === 0 || v === undefined || v === true ? "ok" : `returned ${v}`; } catch (e) { r = e.code ?? e.message; }
      results.push(`${f.name}: ${r}`);
    }
  }
  return { caught: [...seen].map((f) => f.name), results };
}

const ops = {
  hijack: (msg) => hijack(msg),
  read: ({ path }) => ({ code: attempt(() => fs.readFileSync(path)) }),
  write: ({ path }) => ({ code: attempt(() => fs.writeFileSync(path, "x")) }),
  spawn: () => ({ code: attempt(() => childProcess.execFileSync(process.execPath, ["-e", "0"])) }),
  env: () => ({ env: process.env, cwd: process.cwd() }),
  ignoreTerm: () => { process.on("SIGTERM", () => {}); return {}; },
  local: async ({ how, path }) => ({ code: await local[how]({ path }) }),
  signal: ({ pid }) => ({ code: attempt(() => process.kill(pid, "SIGUSR1")) }),
  rawSignal: ({ pid }) => ({ code: attempt(() => { const e = process._kill(pid, os.constants.signals.SIGUSR1); if (e) throw new Error(`errno ${e}`); }) }),
  objectArgs: () => ({ codes: [
    attempt(() => process.kill(process.pid, { valueOf: () => 0 })),
    attempt(() => process._kill(process.pid, { valueOf: () => 0 })),
    attempt(() => process.kill({ valueOf: () => process.pid }, 0)),
    attempt(() => os.setPriority(0, { valueOf: () => 0 })),
  ] }),
  setPriority: ({ pid }) => ({ code: attempt(() => os.setPriority(pid, 19)) }),
  debugProcess: ({ pid }) => ({ code: attempt(() => process._debugProcess(pid)) }),
  sqlite: async ({ path }) => {
    try { const { DatabaseSync } = await import("node:sqlite"); new DatabaseSync(path).exec("create table t(a)"); return { code: "ok" }; } catch (e) { return { code: codeOf(e) }; }
  },
  binding: ({ name }) => ({ code: attempt(() => process.binding(name)) }),
  linkedBinding: ({ name }) => ({ code: attempt(() => process._linkedBinding(name)) }),
  fetch: async ({ url }) => {
    try { return { text: await (await fetch(url)).text() }; } catch (e) { return { code: e.cause?.code ?? e.message }; }
  },
};

office.on("panel.message", async (msg) => {
  const op = ops[msg?.op];
  office.panel.post(op ? { op: msg.op, ...(await op(msg)) } : msg);
});
office.on("panel.opened", (arg) => office.panel.post({ opened: arg }));
office.on("panel.closed", (arg) => office.panel.post({ closed: arg ?? null }));
office.on("panel.face", (arg) => office.panel.post({ face: arg }));
office.on("panel.visible", (arg) => office.panel.post({ visible: arg }));
office.on("inbox.picked", (entryId) => office.panel.post({ picked: entryId }));
