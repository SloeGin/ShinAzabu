// Working buddies: what a source says of them reaches the page as it is, and a change of them is a change.
import test from "node:test";
import assert from "node:assert/strict";
import { Board } from "../src/model/board.js";
import { diff } from "../src/ws/diff.js";

test("a source's buddies are published, and a new count is told", () => {
  let working = 23;
  class Some extends Board { scene() { return { rooms: [], people: [{ address: "a", room: "r", state: "idle", buddies: { working, failed: 1 } }], shells: [], secretary: null, machines: [], forwards: {}, docVersions: {} }; } }
  const b = new Some({ source: { id: "orca", can: {} } }), was = structuredClone(b.get()); assert.deepEqual(was.people[0].buddies, { working: 23, failed: 1 });
  working = 22; assert.match(JSON.stringify(diff(was, b.get())), /"working":22/);
});
