// The fake world's mods (shots, the mod kit's preview).
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { fakeMods } from "../renderer/fakeworld.js";

test("fakeMods: a preview mod in the near plot with its state and unread entries; no opts keeps hello-fax", () => {
  const [m, ...rest] = fakeMods({ id: "google-chat", state: "unread", unread: 3 });
  assert.equal(rest.length, 0);
  assert.equal(m.id, "google-chat"); assert.equal(m.area, "near"); assert.equal(m.state, "unread");
  assert.equal(m.unread, 3); assert.equal(m.entries.length, 3);
  assert.equal(m.enabled, true); assert.equal(m.status, "running");
  assert.deepEqual(fakeMods({ id: "x", state: "idle", unread: 0 })[0].entries, []);
  assert.deepEqual(fakeMods().map((x) => x.id), ["hello-fax"]);
});
