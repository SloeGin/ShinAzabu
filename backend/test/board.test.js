// The board: what every source publishes in the same way (model/board.js).
import test from "node:test";
import assert from "node:assert/strict";
import { Board } from "../src/model/board.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
class Small extends Board {
  scene() { return { rooms: [{ id: "r1" }], people: [{ address: "a", posts: this.postsVer.a ?? 0 }], shells: [], secretary: null, machines: [], forwards: {}, docVersions: {} }; }
}
const make = () => new Small({ source: { id: "orca", can: { hire: false } } });

test("changes within 100 ms are told once, with the whole state", async () => {
  const b = make(), told = [];
  b.on("change", (s) => told.push(s));
  b.setWeather({ kind: "rain" }); b.setUsage([{ app: "x" }]); b.setMods([{ id: "m" }]); b.setInbox([{ address: "a" }]); b.setPostsVersion("a", 3);
  assert.equal(told.length, 0);
  await wait(160);
  assert.equal(told.length, 1);
  assert.deepEqual(told[0], b.get());
  const { weather, usage, mods, inbox, rooms, people } = told[0];
  assert.deepEqual({ weather, usage, mods, inbox, rooms, people }, { weather: { kind: "rain" }, usage: [{ app: "x" }], mods: [{ id: "m" }], inbox: [{ address: "a" }], rooms: [{ id: "r1" }], people: [{ address: "a", posts: 3 }] });
});

test("the state says which source it is, what it can do and how it is", async () => {
  const b = make();
  assert.deepEqual(b.get().source, { id: "orca", can: { hire: false }, status: null });
  b.setStatus({ state: "stopped", text: "x" });
  assert.deepEqual(b.get().source.status, { state: "stopped", text: "x" });
  let n = 0; b.on("change", () => n++);
  await wait(160); assert.equal(n, 1);
  b.setStatus({ state: "stopped", text: "x" }); await wait(160);
  assert.equal(n, 1, "the same status again is no change");
});

test("what was published about the secretary does not change with the caller's object", () => {
  const b = make(), info = { enabled: true, spaces: { r1: 1 }, person: { address: "z" } };
  b.setSecretary(info); info.spaces.r1 = 2;
  assert.deepEqual(b.get().secretary, { enabled: true, spaces: { r1: 1 }, person: null });
});
