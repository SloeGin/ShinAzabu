// A group's room: what everybody said there, in order, and the person's word to all of them.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { makeOrca } from "./fake-orca.js";
import { orcaSource } from "../src/sources/orca/source.js";
const { roomOf } = createRequire(import.meta.url)("../src/sources/orca/room.cjs");

const LINK = "orca://pair?code=s3cret@127.0.0.1:6768", member = (b) => ({ botId: b, sessionId: `bot-group-member-g1-${b}` });
const turn = (b, more = {}) => ({ operationId: `op-${b}`, botId: b, botName: b.toUpperCase(), sessionId: `s-${b}`, agent: "claude", avatar: "data:secret", ...more });
const owner = (id, sequence, text, turns, more = {}) => ({ id, groupId: "g1", sequence, createdAt: sequence * 100, author: { kind: "owner" }, text, turns, ...more });
const GROUP = { id: "g1", name: "Launch", revision: 4, replyMode: { kind: "bot", botId: "a" }, members: [member("a"), member("b")] };

test("the room: everybody's words in the order they were said, and who is still to answer", () => {
  const r = roomOf({ group: GROUP, hasEarlier: true, messages: [
    owner("m1", 1, "Hello all", [turn("a", { reply: "Hi", endedAt: 160 }), turn("b", { operationId: "op-b1", reply: "Late", endedAt: 250 })]),
    owner("m2", 2, "And?", [turn("a", { operationId: "op-a2" }), turn("b", { operationId: "op-b2", error: "It is paused" })]),
    { id: "handoff:op-a2:b", sequence: 3, createdAt: 300, author: { kind: "bot", id: "a", name: "A" }, text: "A asked B", requester: { id: "a", name: "A" }, mentioned: true, rootRequestId: "m2", turns: [turn("b", { operationId: "op-b3" })] },
  ] });
  assert.deepEqual(r.items.map((x) => [x.kind, x.name ?? null, x.text]), [["me", null, "Hello all"], ["said", "A", "Hi"], ["me", null, "And?"], ["failed", "B", "It is paused"], ["said", "B", "Late"], ["asked", "A", "B"], ["waits", "A", ""], ["waits", "B", ""]]);
  assert.equal(r.earlier, 1); assert.equal(r.replies, "a"); assert.equal(r.items[1].at, 160); assert.equal(r.items[1].bot, "a"); assert.ok(r.items.every((x) => x.id)); assert.equal(new Set(r.items.map((x) => x.id)).size, r.items.length);
  assert.equal(JSON.stringify(r).includes("secret"), false, "no more than is shown");
});
test("the room: what is odd does not break it", () => {
  assert.deepEqual(roomOf({}), { items: [], earlier: null, replies: "all" }); assert.deepEqual(roomOf(null).items, []);
  const r = roomOf({ group: { replyMode: { kind: "mentions" } }, messages: [null, { id: "x" }, owner("m1", 1, "Run", [turn("a", { reply: null, endedAt: 120 }), turn("b", { stopped: true, revoked: true })], { memorySource: "x", images: [{}, {}] }), owner("m2", 2, "x".repeat(200_000), [], { remoteAsks: [{ requestId: "q", name: "Far", state: "sent", reply: { kind: "answer", text: "from afar" } }, { requestId: "q2", name: "Far2", state: "failed", error: "no" }] })] });
  assert.equal(r.replies, "mentions"); const by = (k) => r.items.filter((x) => x.kind === k);
  assert.equal(by("me")[0].auto, true); assert.equal(by("me")[0].images, 2); assert.deepEqual(by("said").map((x) => [x.name, x.text]), [["A", ""], ["Far", "from afar"]]); assert.deepEqual(by("failed").map((x) => x.name), ["B", "Far2"]);
  assert.ok(by("me")[1].text.length <= 60_000); assert.equal(by("me")[1].unasked, undefined, "somebody far away was asked");
  assert.equal(roomOf({ messages: [owner("m", 1, "hm", [])] }).items[0].unasked, true, "nobody was asked");
});

async function setup(t, { linked = true, ...more } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orca-room-")), cfg = path.join(dir, "cfg"), log = []; fs.mkdirSync(cfg);
  const orca = makeOrca(dir, { running: true, bots: ["a", "b"].map((id) => ({ id, name: id.toUpperCase(), agent: "claude" })), chats: {}, agents: [], projects: [], repos: [], inner: { "bots.list": { bots: [] }, "bots.groups.list": { groups: [GROUP] } }, ...more });
  const s = orcaSource({ env: { ...process.env, SHINAZABU_ORCA: orca.bin }, config: {}, configDir: cfg, passive: false, log: (...a) => log.push(a.join(" ")), pace: { agents: 30, lists: 60, inner: 60, find: 50 } });
  t.after(async () => { await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  s.start(); await s.ready; if (linked) await s.ops.orca_link({ link: LINK });
  return { orca, ops: s.ops, log, sent: () => orca.calls().filter((c) => c[1] === "bots.groups.send").length, passive: s.passiveOps };
}
test("one message to the whole group, once, and the room read again", async (t) => {
  const o = await setup(t), id = crypto.randomUUID();
  assert.deepEqual((await o.ops.group_room({ group: "g1" })).room.items, []);
  assert.deepEqual(await o.ops.group_send({ group: "g1", text: "Hi @everyone", id }), { ok: true });
  const { room } = await o.ops.group_room({ group: "g1" }); assert.deepEqual(room.items.map((x) => [x.kind, x.name ?? x.text]), [["me", "Hi @everyone"], ["waits", "A"], ["waits", "B"]]);
  assert.deepEqual(await o.ops.group_send({ group: "g1", text: "Hi @everyone", id }), { ok: true }); assert.equal((await o.ops.group_room({ group: "g1" })).room.items.length, 3, "the same message is never there twice");
  assert.equal(JSON.stringify([o.log, o.orca.calls()]).includes("@everyone"), false, "in no log or command line"); assert.ok(o.passive.includes("group_room")); assert.ok(!o.passive.includes("group_send"));
});
test("an answer that got lost is asked for once more, with the same message", async (t) => {
  const o = await setup(t, { loseSend: 1 }); assert.deepEqual(await o.ops.group_send({ group: "g1", text: "x", id: crypto.randomUUID() }), { ok: true }); assert.equal(o.sent(), 2);
  o.orca.edit((s) => { s.rooms = {}; s.loseSend = 0; }); assert.equal((await o.ops.group_room({ group: "g1" })).room.items.length, 0);
});
test("who answers when nobody is named: all, only those named, or one", async (t) => {
  const o = await setup(t); assert.equal((await o.ops.group_room({ group: "g1" })).room.replies, "a");
  for (const to of ["all", "mentions", "b"]) { assert.deepEqual(await o.ops.group_replies({ group: "g1", to }), { ok: true }); assert.equal((await o.ops.group_room({ group: "g1" })).room.replies, to); }
  assert.equal((await o.ops.group_replies({ group: "g1", to: "nobody" })).ok, false);
});
test("without the link, without a text, without the group: said, and Orca is not asked", async (t) => {
  const o = await setup(t, { linked: false }), id = crypto.randomUUID(); const r = await o.ops.group_send({ group: "g1", text: "x", id }); assert.equal(r.ok, false); assert.equal(r.reason, "link"); assert.equal((await o.ops.group_room({ group: "g1" })).reason, "link");
  await o.ops.orca_link({ link: LINK });
  for (const a of [{ text: "  ", id }, { text: "x", id: "7" }, { text: "x".repeat(100_001), id }, { group: "no", text: "x", id }]) assert.equal((await o.ops.group_send({ group: "g1", ...a })).ok, false);
  assert.equal(o.sent(), 0);
});
