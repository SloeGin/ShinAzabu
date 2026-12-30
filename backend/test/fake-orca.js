// A stand-in for Orca's command line: `fake-orca.js <state.json> <arguments…>`. It answers from the file, read anew at every call,
// and notes each call in <state.json>.log. makeOrca() lays it out like the app: bin/orca and the bundled client beside it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const self = fileURLToPath(import.meta.url);
const say = (x, code = 0) => { process.stdout.write(typeof x === "string" ? x : JSON.stringify(x), () => process.exit(code)); };

function main([file, ...argv]) {
  const state = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.appendFileSync(`${file}.log`, `${JSON.stringify(argv)}\n`);
  const words = [], flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { words.push(a); continue; }
    const eq = a.indexOf("=");
    if (eq > 0) flags[a.slice(2, eq)] = a.slice(eq + 1);
    else if (["--json", "--focus", "--now"].includes(a)) flags[a.slice(2)] = true;
    else flags[a.slice(2)] = argv[++i];
  }
  const name = words.slice(0, words[1] === "chats" && words[2] === "open" ? 3 : 2).join(" "), how = state.fail?.[name];
  if (how === "hang") { setInterval(() => {}, 1000); return; }
  if (how === "garbage") return say("not json at all");
  if (how) return say({ ok: false, error: typeof how === "object" ? how : { code: "runtime_error", message: how } }, 1);
  // serve: { after: ms until it answers, stubborn: it ignores SIGTERM, dies: "last words" }; it stays in front like the real one
  if (words[0] === "serve") {
    const how = state.serve ?? {}, change = (up) => { const s = JSON.parse(fs.readFileSync(file, "utf8")); s.running = up; fs.writeFileSync(`${file}.s`, JSON.stringify(s)); fs.renameSync(`${file}.s`, file); };
    fs.writeFileSync(`${file}.pid`, String(process.pid));
    if (how.dies) { process.stderr.write(`starting\n${how.dies}\n`, () => process.exit(3)); return; }
    process.on("SIGTERM", () => { if (how.stubborn) return; change(false); process.exit(0); });
    process.stdout.write("Orca is getting ready\n");
    if (how.after !== undefined) setTimeout(() => change(true), how.after);
    setInterval(() => {}, 1000); return;
  }
  const ok = (result) => say({ id: "x", ok: true, result });
  if (name.startsWith("status")) return ok({ app: { running: !!state.running, desktopWindowStatus: state.window ?? "available" }, runtime: { state: state.running ? "ready" : "stopped", reachable: !!state.running } });
  if (!state.running) return say({ ok: false, error: { code: "runtime_unavailable", message: "Orca is not running" } }, 1);
  if (name === "bot list") return ok(state.answers?.bots ?? { bots: state.bots ?? [], unreachable: [] });
  if (name === "bot chats") return state.bots.some((b) => b.id === flags.bot) ? ok({ bot: flags.bot, chats: state.chats?.[flags.bot] ?? [] }) : say({ ok: false, error: { code: "invalid_argument", message: `No bot named ${flags.bot}` } }, 1);
  if (name === "bot chats open") return ok({ opened: true });
  if (name === "agent list") return ok({ agents: state.agents ?? [], truncated: false });
  if (name === "repo list") return ok({ repos: state.repos ?? [] });
  if (name === "repo hide" || name === "repo unhide") {
    const s = JSON.parse(fs.readFileSync(file, "utf8")), r = (s.repos ?? []).find((x) => `id:${x.id}` === flags.repo);
    if (!r) return say({ ok: false, error: { code: "invalid_argument", message: "no such repo" } }, 1);
    if (s.refuseRepo === r.id) return say({ ok: false, error: { code: "runtime_error", message: "nein" } }, 1);
    if (name === "repo hide") r.hiddenAt = 5; else delete r.hiddenAt;
    fs.writeFileSync(`${file}.r`, JSON.stringify(s)); fs.renameSync(`${file}.r`, file); return ok({ repo: r });
  }
  if (name === "open") return ok({ opened: true });
  if (name === "project list") return ok({ projects: state.projects ?? [] });
  const id = String(flags.id ?? words[2] ?? "").replace("orca_session_id:", "");
  if (name === "agent read") return ok({ orcaSessionId: id, kind: "chat", source: "chat", entries: (state.reads?.[id] ?? []).slice(-Number(flags.limit ?? 20)), limited: false, state: "done" });
  if (name === "agent send") return ok({ receipt: { requestId: flags["retry-request"] ?? "req-1", orcaSessionId: id, delivery: "admitted" } });
  return say({ ok: false, error: { code: "invalid_argument", message: `Unknown command ${words.join(" ")}` } }, 1);
}

/** Lays a fake Orca out in `dir`. */
export function makeOrca(dir, state) {
  const file = path.join(dir, "orca.json"), bin = path.join(dir, "Resources", "bin", "orca"), client = path.join(dir, "Resources", "app.asar.unpacked", "out", "cli", "runtime", "client.js");
  const set = (next) => { fs.writeFileSync(`${file}.t`, JSON.stringify(next)); fs.renameSync(`${file}.t`, file); };
  set(state);
  fs.mkdirSync(path.dirname(bin), { recursive: true }); fs.mkdirSync(path.dirname(client), { recursive: true });
  fs.writeFileSync(bin, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(self)} ${JSON.stringify(file)} "$@"\n`, { mode: 0o755 });
  const pairing = path.join(dir, "Resources", "app.asar.unpacked", "out", "shared", "remote-runtime", "pairing", "pairing.js");
  fs.mkdirSync(path.dirname(pairing), { recursive: true });
  fs.writeFileSync(pairing, `exports.parsePairingCode = (s) => { const m = /^orca:\\/\\/pair\\?code=(\\w+)@(.+)$/.exec(s); return m ? { deviceToken: m[1], endpoint: "ws://" + m[2] } : null; };\n`);
  // a paired one (its third argument is the link) may change groups, as in Orca 1.4.324; state.revoked: the link was taken back
  fs.writeFileSync(client, `exports.RuntimeClient = class { constructor(_dir, _ms, link) { this.link = link; } async call(method, args) {
  const fs = require("node:fs"), file = ${JSON.stringify(file)}, s = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.appendFileSync(file + ".log", JSON.stringify(["internal", method]) + "\\n");
  const no = (code, message) => { throw Object.assign(new Error(message), { code }); }, save = () => { fs.writeFileSync(file + ".g", JSON.stringify(s)); fs.renameSync(file + ".g", file); };
  if (this.link && s.revoked) no("unauthorized", "refused");
  if (method === "status.get" && s.running) return { result: { runtimeId: "r" } };
  const how = s.failGroup; if (how && /^bots.groups.(create|update|delete)$/.test(method)) { if (how === "hang") await new Promise((r) => setTimeout(r, 60000)); no("runtime_error", how); }
  const list = s.inner?.["bots.groups.list"]?.groups ?? [];
  if (/^bots.groups.(create|update|delete)$/.test(method)) {
    if (!this.link) no("runtime_error", "Use the group chat as its human owner.");
    if (method === "bots.groups.create") { const g = { id: "new", name: args.name, revision: 1, members: args.botIds.map((b) => ({ botId: b, sessionId: "bot-group-member-new-" + b })) }; list.push(g); save(); return { result: { group: g } }; }
    const g = list.find((x) => x.id === args.groupId); if (!g) no("runtime_error", "no such group");
    if (method === "bots.groups.delete") { s.inner["bots.groups.list"].groups = list.filter((x) => x !== g); save(); return { result: { deleted: true } }; }
    if (args.revision !== g.revision) no("runtime_error", "The group changed. Reopen this dialog and try again.");
    g.revision++; if (args.replyMode) g.replyMode = args.replyMode; if (args.botIds) g.members = args.botIds.map((b) => g.members.find((m) => m.botId === b) ?? { botId: b, sessionId: "bot-group-member-" + g.id + "-" + b }); save(); return { result: { group: g } };
  }
  // the room of a group: only its owner reads it and writes to it; a message id that is there already gives that message back
  if (/^bots.groups.(read|send)$/.test(method)) {
    if (!this.link) no("runtime_error", "Use the group chat as its human owner.");
    const g = list.find((x) => x.id === args.groupId); if (!g) no("runtime_error", "no such group");
    const room = ((s.rooms ??= {})[g.id] ??= []);
    if (method === "bots.groups.read") { const l = room.filter((m) => !(args.beforeSequence <= m.sequence)); return { result: { group: g, messages: l.slice(-40), hasEarlier: l.length > 40 } }; }
    const old = room.find((m) => m.id === args.messageId); if (old) return { result: { message: old } };
    if (args.revision !== g.revision) no("runtime_error", "The group changed.");
    const mode = g.replyMode ?? { kind: "all" }, asked = g.members.filter((m) => args.text.includes("@everyone") || args.text.includes("@" + m.botId.toUpperCase()) || (!args.text.includes("@") && (mode.kind === "all" || mode.botId === m.botId)));
    const message = { id: args.messageId, groupId: g.id, author: { kind: "owner" }, text: args.text, createdAt: Date.now(), sequence: room.length + 1, turns: asked.map((m) => ({ operationId: "op-" + args.messageId + m.botId, botId: m.botId, botName: m.botId.toUpperCase(), sessionId: m.sessionId })) };
    room.push(message); save();
    if (s.loseSend) { s.loseSend--; save(); throw Object.assign(new Error("timed out"), { code: "runtime_timeout" }); }
    return { result: { message } };
  }
  if (!s.running || !s.inner || s.inner[method] === undefined) throw new Error("no such method");
  return { result: s.inner[method] };
} };\n`);
  return {
    bin, file, set,
    edit: (fn) => { const s = JSON.parse(fs.readFileSync(file, "utf8")); fn(s); set(s); },
    servePid: () => { try { return Number(fs.readFileSync(`${file}.pid`, "utf8")); } catch { return 0; } },
    calls: () => { try { return fs.readFileSync(`${file}.log`, "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } },
  };
}

if (process.argv[1] === self) main(process.argv.slice(2));
