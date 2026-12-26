import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CoreClient } from "../src/sources/herdr/client.js";
import { AttachStream } from "../src/sources/herdr/attach.js";
import { HerdrTerminals } from "../src/sources/herdr/terminals.js";
import { contract } from "./terminals-contract.js";
import { FakeTerminals } from "./fake-terminals.js";
import { memoryCore, overHerdr } from "./over-herdr.js";

const framed = path.join(path.dirname(fileURLToPath(import.meta.url)), "fake-hc-framed.js");
const bare = (id) => id.split("/").pop();

/** The contract's rooms as herdr's documents and terminals. */
function records(rooms) {
  const terminals = [], docs = {};
  for (const { id, machine, tabs } of rooms) {
    const list = tabs.map((addresses, i) => ({ id: `tb${i}`, name: "", root: { type: "row", children: addresses.map((a) => ({ type: "block", content: { terminal: bare(a) } })) } }));
    (docs[machine ?? ""] ??= { spaces: [] }).spaces.push({ id: bare(id), folder: "/w", tabs: list });
    tabs.forEach((addresses, i) => addresses.forEach((address) => terminals.push({ address, state: "live", labels: { "herdr.space": bare(id), "herdr.tab": `tb${i}` } })));
  }
  return { terminals, docs };
}

contract("herdr", async ({ rooms = [], gone = [], refuse = false, down = false }) => {
  if (down) return { terminals: overHerdr(new CoreClient({ command: "/nonexistent" })) };
  const { terminals, docs } = records(rooms);
  const core = memoryCore({ terminals: [...terminals, ...gone.map((address) => ({ address, state: "finished", labels: {} }))], docs, sendAnswer: refuse ? { ok: false, reason: "draft" } : null });
  return { terminals: overHerdr(core, { raw: core.raw }), rooms: () => Object.entries(core.docs).flatMap(([m, d]) => d.spaces.map((s) => (m ? `${m}/${s.id}` : s.id))) };
}, () => overHerdr({}, { openStream: () => new AttachStream({ command: process.execPath, args: [framed, "basic"] }) }), ({ rooms, unlisted }) => {
  const core = memoryCore({ ...records(rooms), machines: ["vps", unlisted].map((name) => ({ name, state: "connected" })) });
  const client = () => Object.assign(new EventEmitter(), { async start() {}, stop() {}, async subscribe() { this.emit("snapshot", structuredClone([...core.raw.values()])); } });
  const clients = { events: client(), docs: client(), local: client() };
  core.onEvent = (e) => clients.events.emit("event", e);
  return new HerdrTerminals({ rpc: core, hc: "/bin/hc", clients });
});

contract("in memory", async (seed) => { const terminals = new FakeTerminals(seed); return { terminals, rooms: () => [...terminals.rooms.keys()] }; }, () => new FakeTerminals(), (seed) => new FakeTerminals(seed));

const asked = (core, method) => core.calls.filter((c) => c.method === method);

test("herdr: a document that changed meanwhile is read and written again, five times at most", async () => {
  const core = memoryCore({ docs: { "": { spaces: [{ id: "s", tabs: [] }], other: 1 } } }), call = core.call;
  let conflicts = 4;
  core.call = async (m, p, o) => { if (m === "doc.set" && conflicts-- > 0) core.versions[""] = (core.versions[""] ?? 1) + 1; return call(m, p, o); };
  await overHerdr(core).addToRoom("s", { cwd: "/w" });
  assert.equal(asked(core, "doc.set").length, 5);
  assert.equal(core.docs[""].other, 1);
  conflicts = 5;
  await assert.rejects(overHerdr(core).addToRoom("s", { cwd: "/w" }), (e) => e.kind === "conflict");
  assert.deepEqual(core.calls.slice(-2).map((c) => [c.method, c.params]), [["terminal.kill", { terminal: "n2" }], ["terminal.rm", { terminal: "n2" }]], "no orphan");
});

test("herdr: run never has a parent, and is kept only when asked", async () => {
  const core = memoryCore(), t = overHerdr(core);
  await t.run({ argv: ["a"] });
  await t.run({ argv: ["b"], cwd: "/w", keep: true, marks: { embedded: true } });
  assert.deepEqual(asked(core, "terminal.run").map((c) => c.params), [
    { argv: ["a"], labels: {}, no_parent: true }, { argv: ["b"], cwd: "/w", labels: { "shinazabu.embedded": "1" }, keep: true, no_parent: true }]);
});

test("herdr: exec decodes the output, and passes both limits on", async () => {
  const calls = [], core = { call: async (...a) => { calls.push(a); return { code: 0, stdout: Buffer.from("héllo").toString("base64") }; } };
  assert.deepEqual(await overHerdr(core).exec("vps", ["ls"], { timeoutS: 5, waitMs: 8000 }), { code: 0, stdout: "héllo" });
  await overHerdr(core).exec(null, ["ls"], { timeoutS: 10 });
  assert.deepEqual(calls, [["machine.exec", { argv: ["ls"], on: "vps", timeout: 5 }, { timeoutMs: 8000, line: "exec" }], ["machine.exec", { argv: ["ls"], timeout: 10 }, { line: "exec" }]]);
});

test("herdr: a machine that can't be added: why, and what to run by hand", async () => {
  const run = async () => ({ code: 1, stdout: "", stderr: "Permission denied (publickey).\n" });
  await assert.rejects(overHerdr({}, { run }).addMachine({ target: "box", name: "lab" }), (e) => /Permission denied/.test(e.message) && e.command === "hc machine add --name lab box");
});

test("herdr: a file goes over with hc put; when it does not, the last line says why", async () => {
  const calls = []; let reply = { code: 0, stdout: '{"path":"/there/a"}', stderr: "" };
  const t = overHerdr({}, { run: async (...a) => { calls.push(a); return reply; } });
  assert.equal(await t.putFile("vps/t1", "/here/a"), "/there/a");
  assert.deepEqual(calls[0].slice(0, 2), ["/bin/hc", ["put", "--json", "vps/t1", "/here/a"]]);
  reply = { code: 1, stdout: "", stderr: "copying\nno space left\n" };
  await assert.rejects(t.putFile("vps/t1", "/here/a"), { message: "no space left" });
});

test("herdr: the ssh target of a machine; none through a jump host", async () => {
  const t = overHerdr({ call: async () => ({ machines: [{ name: "vps", target: "u@vps" }, { name: "far", target: "x", via: "vps" }, { name: "odd" }] }) });
  assert.equal(await t.sshTarget("vps"), "u@vps");
  for (const [m, why] of [["far", /跳板机/], ["odd", /不是 ssh/], ["nope", /未知机器/]]) await assert.rejects(t.sshTarget(m), why);
});
