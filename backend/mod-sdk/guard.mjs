// Loaded into every mod process with --import, before the mod's main. Node 24's permission model (the one in Electron
// 45) does not gate the network, and a local socket is a network target: herdr-core listens on a Unix socket in the
// user's home, so without this a mod could drive the agents. Nor does it gate signals: SIGUSR1 to another Node process
// (the backend is the mod's parent) opens that process's inspector, which a mod could then use over TCP.
//
// So this closes, in the mod's own process (it is not an OS sandbox):
// - every Unix socket and Windows named pipe, to connect or to listen: at the handle (Pipe.prototype.connect / bind,
//   the one place every net, tls, http and fetch path ends up) and, for a clear error first, net.Socket.prototype.connect
//   and net.Server.prototype.listen;
// - signals to any process but the mod itself (process.kill, process._kill, process._debugProcess), and changing
//   another process's priority (os.setPriority);
// - process.binding and process._linkedBinding (the latter reaches Electron's own bindings, shell.openPath included);
// - node:sqlite, which opens and creates database files anywhere, without the permission model's file checks.
// TCP and UDP stay open. Each replaced property is non-writable and non-configurable, and the originals live only in
// this module's closure.
//
// The mod runs after this module and may replace any built-in (Reflect.apply, Function.prototype.call, Array.isArray,
// Number, RegExp.prototype.test, Error, ...). So nothing below looks up a built-in at run time: every one it uses is
// captured here at load, and the wrappers use only operators (typeof, ===, string indexing) besides those. An original
// is only ever called through the captured `apply`, never handed to anything the mod can replace.

import net from "node:net";
import os from "node:os";
import { createRequire, syncBuiltinESMExports } from "node:module";

// ---- built-ins, captured before the mod runs -------------------------------------------------------------------
const { apply } = Reflect;
const { defineProperty } = Object;
const { isArray } = Array;
const ErrorCtor = Error;
const proc = process;   // the global `process` can be replaced; this cannot
const PID = proc.pid;

function denied(what) {
  const e = new ErrorCtor(`${what}: not allowed in a mod (local sockets, pipes and signals to other processes are blocked)`);
  defineProperty(e, "code", { value: "ERR_ACCESS_DENIED", writable: true, configurable: true, enumerable: true });
  return e;
}
const lock = (obj, key, value) => defineProperty(obj, key, { value, writable: false, configurable: false, enumerable: false });
const fail = (msg) => { process.stderr.write(`office guard: ${msg}; not running\n`); process.exit(70); };
/** A local-socket path as Node reads one: anything but undefined, null, false and "". */
const isPath = (p) => p !== undefined && p !== null && p !== false && p !== "";
/** "8080": a string of digits only (a port, not a pipe name). No String / RegExp methods: string indexing only. */
function isDigits(s) {
  if (s === "") return false;
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (c < "0" || c > "9") return false; }
  return true;
}
/** A process id the mod may name: a number (or numeric string, as process.kill takes) equal to its own. */
const isSelf = (pid) => (typeof pid === "number" || typeof pid === "string") && +pid === PID;

// ---- the handle: every pipe connect or bind goes through Pipe.prototype -------------------------------------------
// The class is not exported; the host always gives the mod pipes for stdio, so it comes from those handles.
const Pipe = [process.stdout, process.stderr, process.stdin].map((s) => s?._handle?.constructor).find((c) => c?.name === "Pipe");
if (!Pipe) fail("stdio is not a pipe, so local sockets cannot be locked");
for (const key of ["connect", "bind"]) {
  if (typeof Pipe.prototype[key] !== "function") fail(`Pipe.prototype.${key} not found`);
  lock(Pipe.prototype, key, function () { throw denied(`a local socket (${key})`); });
}

// ---- net: refuse early with a clear error --------------------------------------------------------------------------
const normalize = net._normalizeArgs;
if (typeof normalize !== "function") fail("net._normalizeArgs not found");

// The options are read once and copied, with `path` pinned on the copy: a getter, a Proxy or Object.prototype.path
// cannot answer differently when Node reads them again.
function tcpOnly(args, what) {
  const norm = isArray(args[0]) ? args[0] : apply(normalize, undefined, [args]);
  const src = norm[0];
  const cb = norm[1];
  if (src === null || typeof src !== "object") throw denied(what);
  if (isPath(src.path)) throw denied(`${what} to a local socket`);
  const opts = { ...src };
  defineProperty(opts, "path", { value: undefined, writable: false, enumerable: true, configurable: false });
  return typeof cb === "function" ? [opts, cb] : [opts];
}

const connect = net.Socket.prototype.connect;
lock(net.Socket.prototype, "connect", function (...args) { return apply(connect, this, tcpOnly(args, "connect")); });

const listen = net.Server.prototype.listen;
lock(net.Server.prototype, "listen", function (...args) {
  const first = args[0];
  if (typeof first === "string" && !isDigits(first)) throw denied("listen on a local socket");
  if (first !== null && typeof first === "object" && isPath(first.path)) throw denied("listen on a local socket");
  return apply(listen, this, args);
});

// ---- signals and raw bindings ----------------------------------------------------------------------------------------
// Only the mod's own pid passes, as a number primitive (+pid of a string; an object pid is refused, so no valueOf can
// answer twice). Signals and priorities must be primitives too: no mod code (valueOf) runs while an original does.
const prim = (v) => v === undefined || typeof v === "number" || typeof v === "string";
const rawKill = process._kill;
if (typeof rawKill !== "function") fail("process._kill not found");
lock(process, "_kill", function kill(pid, sig) {
  if (!isSelf(pid) || typeof sig !== "number") throw denied("a signal to another process");
  return apply(rawKill, proc, [PID, sig]);
});
const publicKill = process.kill;
lock(process, "kill", function kill(pid, sig) {
  if (!isSelf(pid) || !prim(sig)) throw denied("a signal to another process");
  return apply(publicKill, proc, [PID, sig]);
});
const setPriority = os.setPriority;
lock(os, "setPriority", function setPriority_(pid, priority) {
  if (priority === undefined) {                                      // setPriority(priority): this process
    if (typeof pid !== "number") throw denied("os.setPriority with a priority that is not a number");
    return apply(setPriority, os, [pid]);
  }
  if ((pid !== 0 && !isSelf(pid)) || typeof priority !== "number") throw denied("changing another process's priority");
  return apply(setPriority, os, [pid === 0 ? 0 : PID, priority]);
});
for (const key of ["_debugProcess", "binding", "_linkedBinding"]) lock(process, key, function () { throw denied(`process.${key}`); });

// ---- node:sqlite --------------------------------------------------------------------------------------------------
// The builtin's exports object is shared by require() and import (synced below); Node 24 warns that it is
// experimental, which would be a line in every mod's log, so that one warning is held back while it loads.
const emitWarning = process.emitWarning;
let sqlite = null;
process.emitWarning = () => {};
try { sqlite = createRequire(import.meta.url)("node:sqlite"); } catch { /* a Node without it */ } finally { process.emitWarning = emitWarning; }
if (sqlite) {
  for (const key of ["DatabaseSync", "Database", "backup"]) {
    if (key in sqlite) lock(sqlite, key, function () { throw denied("node:sqlite"); });
  }
}
// `import { setPriority } from "node:os"` and the like read the builtins' ESM exports: bring them in line with the above.
syncBuiltinESMExports();
