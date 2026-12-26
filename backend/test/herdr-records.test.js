import test from "node:test";
import assert from "node:assert/strict";
import { bare, toLabels, toRooms, toTerminal } from "../src/sources/herdr/records.js";

const LABELS = { "herdr.space": "sp1", "herdr.tab": "tb1", "herdr.display": "Ada", "herdr.seen": "4", "shinazabu.seen_end": "99",
  "shinazabu.embedded": "1", "shinazabu.secretary": "k", "office.forward": "vps/sp1", "office.forward.machine": "vps",
  "office.forward.port": "3000", "office.forward.local": "3001", "office.forward.boot": "b" };

test("labels written by earlier versions are read, and marks are written under the same names", () => {
  const t = toTerminal({ address: "vps/t1", state: "live", labels: LABELS });
  const marks = { seenTurn: 4, seenEnd: 99, embedded: true, secretary: "k", forward: { room: "vps/sp1", machine: "vps", port: 3000, local: 3001, boot: "b" } };
  assert.deepEqual([t.room, t.tab, t.name, t.marks], ["vps/sp1", "vps/tb1", "Ada", marks]);
  const { "herdr.space": _s, "herdr.tab": _t, "herdr.display": _d, ...own } = LABELS;
  assert.deepEqual(toLabels(marks), own);
});

test("the name: the older label display when there is no herdr.display", () => {
  const name = (labels) => toTerminal({ address: "t", labels }).name;
  assert.deepEqual([name({ display: "Old" }), name({ display: "Old", "herdr.display": "New" }), name({ display: "Old", "herdr.display": "" }), name({})], ["Old", "New", "Old", ""]);
});

test("a record without the usual fields is no live terminal and has no agent", () => {
  const t = toTerminal({ address: "t1" });
  assert.deepEqual([t.life, t.reported, t.turn, t.room, t.parent, t.marks], ["lost", null, 0, null, null, {}]);
});

test("a status: the agent as the core reports it, with its subagents at work", () => {
  const t = toTerminal({ address: "t1", state: "live", turn: 7, status_ms: 5, status: { app: "claude-code", state: "working", msg: "1 shell still running", model: "m" },
    records: { a: { state: "working" }, b: { state: "done" } } });
  assert.deepEqual(t.reported, { app: "claude-code", state: "working", msg: "1 shell still running", model: "m", since: 5, turn: 7, subagents: 1 });
  assert.equal(toTerminal({ address: "t1", status: "odd" }).reported, null);
});

test("a parent on the same machine gets that machine's name", () => {
  assert.equal(toTerminal({ address: "vps/t2", parent: "t1" }).parent, "vps/t1");
  assert.equal(toTerminal({ address: "t2", parent: "lab/t1" }).parent, "lab/t1");
});

test("a document without a list of spaces is told from an empty one", () => {
  assert.deepEqual([toRooms("", {}), toRooms("", undefined), toRooms("", { spaces: [] })], [null, null, []]);
});

test("rooms: ids with their machine; tabs list their terminals in layout order", () => {
  const root = { children: [{ content: { terminal: "a" } }, { children: [{ content: { terminal: "b" } }] }] };
  assert.deepEqual(toRooms("vps", { spaces: [{ id: "s", name: "n", folder: "/f", tabs: [{ id: "t", root }, { id: "u", name: "x" }] }, { id: "e" }] }), [
    { id: "vps/s", machine: "vps", name: "n", folder: "/f", tabs: [{ id: "vps/t", name: "", terminals: ["vps/a", "vps/b"] }, { id: "vps/u", name: "x", terminals: [] }] },
    { id: "vps/e", machine: "vps", name: "", folder: "", tabs: [] },
  ]);
  assert.equal(toRooms("", { spaces: [{ id: "s" }] })[0].machine, null);
});

test("bare: an id without its machine", () => assert.deepEqual([bare("vps/t1"), bare("t1")], ["t1", "t1"]));
