import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { applyPatch } from "../../backend/src/ws/diff.js";
import { Store } from "../renderer/store.js";

const fx = (n) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8"));

test("store applies every fixture case identically to applyPatch", () => {
  for (const c of fx("patch_cases.json")) {
    const store = new Store();
    store.setWorld(JSON.parse(JSON.stringify(c.prev)));
    store.apply(c.ops);
    assert.deepEqual(store.state, c.next, c.name);
    assert.deepEqual(store.state, applyPatch(JSON.parse(JSON.stringify(c.prev)), c.ops), c.name);
  }
});

test("setWorld replaces state and emits change; apply emits changed paths", () => {
  const store = new Store();
  const seen = [];
  store.on("change", (p) => seen.push(p));
  store.setWorld(fx("world.json"));
  assert.equal(store.state.rooms.length, fx("world.json").rooms.length);
  store.apply([{ path: ["forwards", "x"], value: 1 }]);
  assert.equal(store.state.forwards.x, 1);
  assert.equal(seen.length, 2);
  assert.deepEqual(seen[1], [["forwards", "x"]]);
});

test("off removes listener; empty ops emit nothing", () => {
  const store = new Store();
  let n = 0;
  const f = () => n++;
  store.on("change", f);
  store.apply([]);
  assert.equal(n, 0);
  store.off("change", f);
  store.setWorld({});
  assert.equal(n, 0);
});
