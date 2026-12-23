import { test } from "node:test";
import assert from "node:assert/strict";
import { createPacer } from "../../examples/mods/google-chat/lib/pacer.mjs";

/** Manual timers that fire everything due, in order, also what is set on the way. */
function clock() {
  let now = 0;
  const q = [];
  return {
    setTimeout: (fn, d) => { const h = { fn, at: now + d }; q.push(h); return h; },
    clearTimeout: (h) => { const i = q.indexOf(h); if (i >= 0) q.splice(i, 1); },
    to(t) {
      for (;;) {
        const h = q.filter((x) => x.at <= t).sort((a, b) => a.at - b.at)[0];
        if (!h) break;
        q.splice(q.indexOf(h), 1);
        now = h.at;
        h.fn();
      }
      now = t;
    },
    count: () => q.length,
  };
}

test("pacer: 14 a second at most, the first at once, all in the end", () => {
  const timers = clock();
  const p = createPacer({ timers });
  const ran = [];
  for (let i = 0; i < 30; i++) p.push(() => ran.push(i), { tag: "a" });
  assert.ok(ran.length >= 1);
  timers.to(999);
  assert.equal(ran.length, 14);
  timers.to(5000);
  assert.deepEqual(ran, Array.from({ length: 30 }, (_, i) => i));
  assert.equal(timers.count(), 0, "no timer is left running when there is nothing to do");
});

test("pacer: first goes ahead of what waits; drop removes one tag; clear empties it", () => {
  const timers = clock();
  const p = createPacer({ timers });
  const ran = [];
  for (let i = 0; i < 8; i++) p.push(() => ran.push(`img${i}`), { tag: "img" });
  const already = ran.length;
  p.push(() => ran.push("face"), { tag: "avatar", first: true });
  p.push(() => ran.push("late"), { tag: "avatar" });
  timers.to(200);
  assert.equal(ran[already], "face");
  p.drop("img");
  timers.to(2000);
  assert.equal(ran.at(-1), "late");
  assert.ok(!ran.includes("img7"));
  for (let i = 0; i < 9; i++) p.push(() => ran.push("x"), { tag: "x" });
  const n = ran.length;
  p.clear();
  timers.to(9000);
  assert.equal(ran.length, n);
});
