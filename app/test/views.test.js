import { test } from "node:test";
import assert from "node:assert/strict";
import { AgentViews, VIEWS_KEY } from "../renderer/ui/views.js";

const store = (init = {}) => { const m = new Map(Object.entries(init)); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

test("views: a view set for an agent is read back and kept in storage", () => {
  const s = store(), v = new AgentViews({ storage: s });
  v.set("t1", "terminal");
  assert.equal(v.get("t1"), "terminal");
  assert.deepEqual(JSON.parse(s.m.get(VIEWS_KEY)), { t1: "terminal" });
  assert.equal(new AgentViews({ storage: s }).get("t1"), "terminal");
  assert.equal(v.get("t2"), null);
});

test("views: anything but chat / terminal is ignored", () => {
  const v = new AgentViews({ storage: store() });
  v.set("t1", "chat"); v.set("t1", "bogus"); v.set("t2", "conversation");
  assert.equal(v.get("t1"), "chat");
  assert.equal(v.get("t2"), null);
});

test("views: the most recent last, the oldest dropped past max", () => {
  const s = store(), v = new AgentViews({ storage: s, max: 3 });
  for (const a of ["a", "b", "c"]) v.set(a, "chat");
  v.set("a", "terminal");            // a moves to the end
  v.set("d", "chat");                // b, the oldest now, goes
  assert.deepEqual(Object.keys(JSON.parse(s.m.get(VIEWS_KEY))), ["c", "a", "d"]);
  assert.equal(v.get("b"), null);
});

test("views: viewFor falls back to the default, chat unless it is terminal", () => {
  const v = new AgentViews({ storage: store() });
  assert.equal(v.viewFor("tX", "terminal"), "terminal");
  assert.equal(v.viewFor("tX", undefined), "chat");
  assert.equal(v.viewFor("tX", "weird"), "chat");
  v.set("tX", "chat");
  assert.equal(v.viewFor("tX", "terminal"), "chat");
});

test("views: broken or blocked storage falls back without throwing", () => {
  for (const raw of ["not json", "[1]", "null", "{\"t1\":5}"]) {
    const v = new AgentViews({ storage: store({ [VIEWS_KEY]: raw }) });
    assert.equal(v.get("t1"), null, raw);
    assert.equal(v.viewFor("t1", "terminal"), "terminal");
  }
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  const v = new AgentViews({ storage: blocked });
  assert.equal(v.viewFor("t1", "chat"), "chat");
  v.set("t1", "terminal");           // kept for this session
  assert.equal(v.get("t1"), "terminal");
});

test("views: forget drops an agent from storage and from the session's copy", () => {
  const s = store(), v = new AgentViews({ storage: s });
  v.set("t1", "terminal"); v.set("t2", "chat");
  v.forget("t1");
  assert.equal(v.get("t1"), null);
  assert.deepEqual(JSON.parse(s.m.get(VIEWS_KEY)), { t2: "chat" });
  const blocked = new AgentViews({ storage: { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); } } });
  blocked.set("t1", "terminal"); blocked.forget("t1");
  assert.equal(blocked.get("t1"), null);
});
