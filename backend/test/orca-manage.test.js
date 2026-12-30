// Groups and projects of Orca, changed from the office: groups through a link the person made for this computer only.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeOrca } from "./fake-orca.js";
import { orcaSource } from "../src/sources/orca/source.js";

const LINK = "orca://pair?code=s3cret@127.0.0.1:6768", until = async (f, what) => { for (const end = Date.now() + 6000; Date.now() < end;) { const x = await f(); if (x) return x; await new Promise((r) => setTimeout(r, 20)); } assert.fail(what); };
const member = (b, g = "g1") => ({ botId: b, sessionId: `bot-group-member-${g}-${b}` });
async function setup(t, more = {}, { linked = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orca-manage-")), cfg = path.join(dir, "cfg"), log = []; fs.mkdirSync(cfg);
  const bot = (id) => ({ id, name: id.toUpperCase(), agent: "claude" });
  const orca = makeOrca(dir, { running: true, bots: ["a", "b", "c"].map(bot), chats: {}, agents: [], projects: [{ id: "p", displayName: "Shop", sourceRepoIds: ["r1", "r2"] }], repos: [{ id: "r1" }, { id: "r2" }],
    inner: { "bots.list": { bots: [{ id: "a", projectId: "p" }] }, "bots.groups.list": { groups: [{ id: "g1", name: "Launch", revision: 4, members: [member("a"), member("b")] }] } }, ...more });
  const s = orcaSource({ env: { ...process.env, SHINAZABU_ORCA: orca.bin }, config: {}, configDir: cfg, passive: false, log: (...a) => log.push(a.join(" ")), pace: { agents: 30, lists: 60, inner: 60, find: 50 } });
  t.after(async () => { await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  s.start(); await s.ready;
  if (linked) assert.deepEqual(await s.ops.orca_link({ link: LINK }), { ok: true });
  const members = (id = "g1") => s.board.get().groups.find((g) => g.id === id)?.members.join();
  return { dir, cfg, orca, s, ops: s.ops, log, members, file: path.join(cfg, "orca-link.json"), changes: () => orca.calls().filter((c) => c[0] === "internal" && /create|update|delete/.test(c[1])) };
}

test("a link for this computer is tried, kept for the person alone, and forgotten on demand", async (t) => {
  const o = await setup(t, {}, { linked: false });
  assert.equal(o.s.board.get().source.link, "none");
  for (const bad of ["", "hello", "orca://pair?code=x@192.168.1.4:6768", 7]) assert.equal((await o.ops.orca_link({ link: bad })).ok, false);
  assert.match((await o.ops.orca_link({ link: "orca://pair?code=x@192.168.1.4:6768" })).error, /Local-only/); assert.equal(fs.existsSync(o.file), false);
  assert.deepEqual(await o.ops.orca_link({ link: ` ${LINK}\n` }), { ok: true });
  assert.equal(o.s.board.get().source.link, "ok"); assert.equal(fs.statSync(o.file).mode & 0o777, 0o600);
  assert.equal(JSON.stringify([o.log, o.orca.calls(), o.s.board.get()]).includes("s3cret"), false, "in no log, command line or state");
  await o.ops.orca_unlink({}); assert.equal(fs.existsSync(o.file), false); assert.equal(o.s.board.get().source.link, "none");
});

test("join, leave, a new group, and its end", async (t) => {
  const o = await setup(t);
  assert.deepEqual(await o.ops.group_join({ group: "g1", address: "c" }), { ok: true }); await until(() => o.members() === "a,b,c", "joined");
  assert.deepEqual(await o.ops.group_leave({ group: "g1", address: "a" }), { ok: true }); await until(() => o.members() === "b,c", "left");
  assert.deepEqual(await o.ops.group_join({ group: "g1", address: "c" }), { ok: true }, "there already: nothing to do");
  const r = await o.ops.group_new({ name: " Prices ", members: ["a", "b", "a"] }); assert.deepEqual(r, { ok: true, group: "new" }); await until(() => o.members("new") === "a,b", "the new one");
  assert.deepEqual(await o.ops.group_close({ group: "new" }), { ok: true }); await until(() => o.members("new") === undefined, "gone");
  assert.equal(o.members(), "b,c");
});

test("what cannot be done is said, and nothing is tried twice", async (t) => {
  const o = await setup(t);
  await o.ops.group_leave({ group: "g1", address: "a" }); await until(() => o.members() === "b", "left"); const n = o.changes().length;
  assert.match((await o.ops.group_leave({ group: "g1", address: "b" })).error, /最后/);
  assert.equal((await o.ops.group_join({ group: "g1", address: "nobody" })).ok, false); assert.equal((await o.ops.group_join({ group: "nope", address: "a" })).ok, false);
  assert.equal((await o.ops.group_new({ name: "", members: ["a", "b"] })).ok, false); assert.equal((await o.ops.group_new({ name: "x", members: ["a", "nobody"] })).ok, false);
  assert.equal(o.changes().length, n);
  o.orca.edit((s) => { s.failGroup = "The group changed. Reopen this dialog and try again."; });
  assert.match((await o.ops.group_join({ group: "g1", address: "c" })).error, /The group changed/); assert.equal(o.changes().length, n + 1);
});

test("two changes at once: one after the other, both hold", async (t) => {
  const o = await setup(t);
  assert.deepEqual(await Promise.all([o.ops.group_join({ group: "g1", address: "c" }), o.ops.group_leave({ group: "g1", address: "a" })]), [{ ok: true }, { ok: true }]);
  await until(() => o.members() === "b,c", "both");
});

test("a group with members on other computers is left to Orca", async (t) => {
  const o = await setup(t, { inner: { "bots.groups.list": { groups: [{ id: "g1", name: "Launch", revision: 1, members: [member("a"), member("b")], remoteMembers: [{ x: 1 }] }] } } });
  assert.match((await o.ops.group_join({ group: "g1", address: "c" })).error, /别的电脑/); assert.equal(o.changes().length, 0);
});

test("without a link nothing is tried; one that was taken back is said to be", async (t) => {
  const o = await setup(t, {}, { linked: false });
  assert.equal((await o.ops.group_close({ group: "g1" })).reason, "link"); assert.equal(o.changes().length, 0);
  await o.ops.orca_link({ link: LINK }); o.orca.edit((s) => { s.revoked = true; });
  assert.equal((await o.ops.group_close({ group: "g1" })).reason, "link"); assert.equal(o.s.board.get().source.link, "broken"); assert.equal(o.members(), "a,b");
});

test("a project is hidden and shown again; its bots sit without one, and none is lost", async (t) => {
  const o = await setup(t, {}, { linked: false }), rooms = () => o.s.board.get().rooms.map((r) => r.id).join();
  await until(() => rooms() === "orca:p,orca:none", "the project");
  assert.deepEqual(await o.ops.project_close({ room: "orca:p" }), { ok: true }); await until(() => rooms() === "orca:none", "closed");
  assert.equal(o.s.board.get().people.length, 3); assert.deepEqual(o.s.board.get().closed, [{ id: "orca:p", name: "Shop" }]);
  assert.deepEqual(o.orca.calls().filter((c) => c[1] === "hide").map((c) => c[2]), ["--repo=id:r1", "--repo=id:r2"]);
  assert.deepEqual(await o.ops.project_open({ room: "orca:p" }), { ok: true }); await until(() => rooms() === "orca:p,orca:none", "open again"); assert.deepEqual(o.s.board.get().closed, []);
  assert.equal((await o.ops.project_close({ room: "orca:none" })).ok, false);
});

test("while Orca is away none of it runs a command", async (t) => {
  const o = await setup(t); o.orca.edit((s) => { s.running = false; }); await until(() => o.s.board.get().source.status, "away");
  const n = o.orca.calls().filter((c) => c[0] !== "status").length;
  for (const [op, a] of [["group_join", { group: "g1", address: "c" }], ["group_close", { group: "g1" }], ["project_close", { room: "orca:p" }], ["orca_link", { link: LINK }]]) assert.equal((await o.ops[op](a)).ok, false, op);
  assert.equal(o.orca.calls().filter((c) => c[0] !== "status").length, n);
});

test("Orca's window is opened on demand, for what only Orca does", async (t) => {
  const o = await setup(t, {}, { linked: false });
  assert.deepEqual(await o.ops.orca_open({}), { ok: true }); assert.ok(o.orca.calls().some((c) => c[0] === "open"));
});

test("a project of which only a part could be hidden is said to be half done", async (t) => {
  const o = await setup(t, { refuseRepo: "r2" }, { linked: false }); await until(() => o.s.board.get().rooms.length === 2, "the project");
  assert.match((await o.ops.project_close({ room: "orca:p" })).error, /一部分.*nein/);
  o.orca.edit((s) => { delete s.refuseRepo; }); assert.deepEqual(await o.ops.project_close({ room: "orca:p" }), { ok: true });
  const p = await setup(t, { refuseRepo: "r1" }, { linked: false }); await until(() => p.s.board.get().rooms.length === 2, "the project"); assert.doesNotMatch((await p.ops.project_close({ room: "orca:p" })).error, /一部分/);
});

test("groups that cannot be read for a moment stay as they were; never read, they are not said to be gone", async (t) => {
  const o = await setup(t); let list; o.orca.edit((s) => { list = s.inner["bots.groups.list"]; delete s.inner["bots.groups.list"]; });
  const n = o.orca.calls().length; await until(() => o.orca.calls().slice(n).filter((c) => c[1] === "bots.groups.list").length > 2, "read again"); assert.equal(o.members(), "a,b");
  o.orca.edit((s) => { s.inner["bots.groups.list"] = list; }); assert.deepEqual(await o.ops.group_join({ group: "g1", address: "c" }), { ok: true });
  const p = await setup(t, { inner: { "bots.list": { bots: [] } }, chats: { a: [{ id: "bot-group-member-x", title: "Launch", lastActivityAt: 1 }] } }); await until(() => p.members("title:Launch"), "by its title");
  assert.match((await p.ops.group_join({ group: "title:Launch", address: "c" })).error, /过一会儿/); assert.equal(p.changes().length, 0);
});

test("a change that waited too long for another is not begun", async () => {
  let now = 0, free; const { Manage } = await import("../src/sources/orca/manage.js"), begun = [];
  const world = { source: {}, changed() {}, soon() {}, reachable: async () => true, scene: () => ({ groups: [], people: [] }), reposOf: (r) => [r], cli: { show: (r) => { begun.push(r); return new Promise((done) => { free = done; }); } } };
  const m = new Manage({ world, file: "/nowhere/link.json", env: {}, now: () => now }), a = m.ops.project_close({ room: "one" }), b = m.ops.project_close({ room: "two" });
  await until(() => free, "the first"); now = 60_000; free(); assert.deepEqual(await a, { ok: true }); assert.match((await b).error, /没有开始/); assert.deepEqual(begun, ["one"]);
});
