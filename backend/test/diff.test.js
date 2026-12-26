import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { diff, applyPatch } from "../src/ws/diff.js";
import { roomsFromRaw as roomsFrom } from "./over-herdr.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (n) => JSON.parse(fs.readFileSync(path.join(here, "fixtures", n), "utf8"));

const base = () => ({
  rooms: [{ id: "a", name: "A", tabs: [] }, { id: "b", name: "B", tabs: [] }],
  people: [{ address: "t1", state: "idle", activity: null }, { address: "t2", state: "working", activity: "x" }],
  shells: [], machines: [{ name: "vps", state: "connected" }], inbox: [],
  forwards: { a: { ok: true, forwards: [] } }, docVersions: { "": 3 },
});
const clone = (x) => JSON.parse(JSON.stringify(x));
const roundTrip = (prev, next) => {
  const ops = diff(prev, next);
  assert.deepEqual(applyPatch(clone(prev), ops), next);
  return ops;
};

test("identical states produce no ops", () => assert.deepEqual(diff(base(), base()), []));

test("changed person replaces only that item", () => {
  const next = base(); next.people[1].state = "blocked";
  const ops = roundTrip(base(), next);
  assert.equal(ops.length, 1);
  assert.deepEqual(ops[0].path, ["people", "t2"]);
});

test("null inside an item round-trips (activity cleared)", () => {
  const next = base(); next.people[1].activity = null;
  roundTrip(base(), next);
});

test("add and remove keyed items", () => {
  const next = base();
  next.rooms.push({ id: "c", name: "C", tabs: [] });
  next.people.shift();
  const ops = roundTrip(base(), next);
  assert.ok(ops.some((o) => o.path.join("/") === "people/t1" && o.value === null));
});

test("reorder falls back to whole-collection replace", () => {
  const next = base(); next.rooms.reverse();
  const ops = roundTrip(base(), next);
  assert.deepEqual(ops[0].path, ["rooms"]);
});

test("nested object keys (forwards, docVersions) diff by key path", () => {
  const next = base();
  next.forwards.a.ok = false; next.forwards.z = { ok: true }; next.docVersions["vps"] = 1;
  roundTrip(base(), next);
  const gone = base(); delete gone.forwards.a;
  roundTrip(base(), gone);
});

test("null in a plain object falls back to replacing the top-level key", () => {
  const next = base(); next.forwards.a.err = null;
  roundTrip(base(), next);
});

test("round-trips real fixtures incl. CJK", () => {
  const s = roomsFrom({ docs: { "": fx("doc-local.json").value, vps: fx("doc-remote.json").value }, terminals: fx("core-snapshot.json"), machines: fx("machines.json").machines });
  const full = { ...s, secretary: { enabled: false, app: null, spaces: {}, status: "off", error: null, person: s.secretary, standup: null }, machines: fx("machines.json").machines, inbox: [], forwards: {}, docVersions: {} };
  const next = clone(full);
  if (next.rooms[0]) next.rooms[0].name = "房间 一";
  roundTrip(full, next);
  roundTrip({ rooms: [], people: [], shells: [], machines: [], inbox: [], forwards: {}, docVersions: {} }, full);
});

test("the secretary's changes round-trip, its person coming and going", () => {
  const person = { address: "s1", room: null, kind: "secretary", state: "idle", activity: null };
  const mk = (over = {}) => ({ ...base(), secretary: { enabled: true, app: "claude", spaces: { a: 1 }, status: "ready", error: null, person: null, standup: null, ...over } });
  roundTrip(base(), mk());                                             // first sight, with its nulls
  roundTrip(mk(), mk({ person }));
  roundTrip(mk({ person }), mk());
  roundTrip(mk({ person }), mk({ person: { ...person, activity: "reading" } }));
  roundTrip(mk({ person: { ...person, activity: "reading" } }), mk({ person }));
  roundTrip(mk(), mk({ spaces: {}, status: "failed", error: "x" }));
  roundTrip(mk({ error: "x" }), mk({ standup: { id: "1", phase: "idle", error: null, empty: null } }));
});
