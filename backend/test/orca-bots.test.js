// Bots → people, pods and groups (sources/orca/bots.js, pure) and what the person has seen (seen.js).
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sceneOf } from "../src/sources/orca/bots.js";
import { Seen } from "../src/sources/orca/seen.js";

const bot = (id, more = {}) => ({ id, name: id.toUpperCase(), agent: "claude", paused: false, specialty: "", ...more });
const chat = (id, title, more = {}) => ({ id, title, at: 1, home: false, closed: false, lastAsked: "", lastSaid: "", ...more });
const agent = (id, state, at) => ({ id, agent: "claude", state, at, said: "" });
const M = "bot-group-member-";
const scene = (x = {}) => sceneOf({ bots: [], chats: new Map(), agents: [], projects: [], projectOf: new Map(), groups: null, seen: {}, ...x });

test("a pod is a project; bots without one share the last pod", () => {
  const s = scene({ bots: [bot("a"), bot("b"), bot("c"), bot("d")], projects: [{ id: "p1", name: "Lasso", repos: [] }, { id: "p2", name: "empty", repos: [] }], projectOf: new Map([["b", "p1"], ["c", "p1"], ["d", "p-gone"]]) });
  assert.deepEqual(s.rooms.map((r) => [r.id, r.name, r.machine, r.online]), [["orca:p1", "Lasso", null, true], ["orca:none", "没有项目", null, true]]);
  assert.deepEqual(s.people.map((p) => [p.address, p.name, p.room, p.app]), [["a", "A", "orca:none", "claude-code"], ["b", "B", "orca:p1", "claude-code"], ["c", "C", "orca:p1", "claude-code"], ["d", "D", "orca:none", "claude-code"]]);
  assert.deepEqual(scene({ bots: [bot("a"), bot("b")] }).rooms.map((r) => r.id), ["orca:none"]);
  assert.deepEqual(scene().rooms, []);
});

test("the most urgent chat decides what a bot does; among equals the newest", () => {
  const chats = new Map([["a", [chat("h", "Home", { home: true }), chat("o1", "One"), chat("o2", "Two"), chat("x", "Closed", { closed: true }), chat("u", "unknown to agent list")]]]);
  const one = (agents, seen = {}) => scene({ bots: [bot("a")], chats, agents, seen }).people[0];
  assert.deepEqual([one([]).state, one([]).focus, one([]).turn], ["idle", "h", 0]);
  const p = one([agent("h", "done", 9), agent("o1", "working", 5), agent("o2", "working", 7), agent("x", "blocked", 99)]);
  assert.deepEqual([p.state, p.focus, p.turn, p.title, p.since], ["working", "o2", 9, "Two", 7]);
  assert.equal(one([agent("h", "working", 9), agent("o1", "blocked", 5)]).focus, "o1");
  assert.deepEqual(p.chats.map((c) => [c.id, c.kind, c.state]), [["h", "home", "done"], ["o2", "own", "working"], ["o1", "own", "working"], ["u", "own", "idle"]]);
  assert.equal(scene({ bots: [bot("a", { paused: true })], chats, agents: [agent("h", "working", 9)] }).people[0].state, "idle");
});

test("done until it was seen, and done again after a new turn", () => {
  const chats = new Map([["a", [chat("h", "Home", { home: true })]]]), one = (at, seen) => scene({ bots: [bot("a")], chats, agents: [agent("h", "done", at)], seen: { a: seen } }).people[0];
  assert.deepEqual([one(5, 0).state, one(5, 5).state, one(6, 5).state], ["done", "idle", "done"]);
  assert.deepEqual([one(5, 5).turn, one(5, 5).seenTurn], [5, 5]);
});

test("one body in every group: a member of each, never another room; at follows the chat that decides", () => {
  const chats = new Map([["a", [chat("h", "Home", { home: true }), chat(`${M}1`, "psv"), chat(`${M}2`, "psv"), chat(`${M}3`, "ops")]], ["b", [chat(`${M}4`, "psv")]]]);
  const groups = [{ id: "g1", name: "psv", members: [{ bot: "a", chat: `${M}1` }, { bot: "b", chat: `${M}4` }, { bot: "gone", chat: `${M}9` }] }, { id: "g2", name: "psv", members: [{ bot: "a", chat: `${M}2` }] },
    { id: "g3", name: "ops", members: [{ bot: "a", chat: `${M}3` }] }, { id: "g4", name: "nobody", members: [{ bot: "gone", chat: "z" }] }];
  const s = scene({ bots: [bot("a"), bot("b")], chats, groups, agents: [agent("h", "working", 9), agent(`${M}2`, "blocked", 5)] });
  assert.deepEqual(s.groups, [{ id: "g1", name: "psv", members: ["a", "b"] }, { id: "g2", name: "psv", members: ["a"] }, { id: "g3", name: "ops", members: ["a"] }]);
  const [a, b] = s.people;
  assert.equal(s.people.length, 2);
  assert.deepEqual([a.state, a.focus, a.at, a.room], ["blocked", `${M}2`, "g2", "orca:none"]);
  assert.deepEqual([b.state, b.at], ["idle", null]);
  assert.deepEqual(a.chats.find((c) => c.id === `${M}3`), { id: `${M}3`, title: "ops", kind: "group", group: "g3", state: "idle", at: 1 });
  const at = (state, seen = 0) => scene({ bots: [bot("a")], chats, groups, seen: { a: seen }, agents: [agent(`${M}1`, state, 5)] }).people[0].at;
  assert.deepEqual([at("working"), at("done"), at("done", 5), at("idle")], ["g1", "g1", null, null]);
});

test("when Orca does not tell its groups, the titles of the group chats have to do", () => {
  const chats = new Map([["a", [chat(`${M}1`, "psv")]], ["b", [chat(`${M}2`, "psv"), chat(`${M}3`, "old", { closed: true })]]]);
  const s = scene({ bots: [bot("a"), bot("b")], chats, agents: [agent(`${M}2`, "working", 2)] });
  assert.deepEqual(s.groups, [{ id: "title:psv", name: "psv", members: ["a", "b"] }]);
  assert.equal(s.people[1].at, "title:psv");
});

test("what was seen is kept in a file, never goes back, and a broken file is an empty one", (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "seen-")), f = path.join(d, "sub", "orca-seen.json"); t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  const s = new Seen(f);
  assert.equal(s.isNew, true);
  assert.deepEqual([s.mark("a", 5), s.mark("a", 4), s.mark("a", 5)], [true, false, false]);
  const again = new Seen(f);
  assert.deepEqual([again.all(), again.isNew], [{ a: 5 }, false]);
  fs.writeFileSync(f, "[1"); assert.deepEqual(new Seen(f).all(), {});
  fs.writeFileSync(f, '{"a":"x","b":3}'); assert.deepEqual(new Seen(f).all(), { b: 3 });
  assert.equal(new Seen(f, { passive: true }).mark("b", 9), true); assert.deepEqual(new Seen(f).all(), { b: 3 }, "a passive run writes nothing");
});
