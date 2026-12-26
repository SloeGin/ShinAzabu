// The spaceship's places (spec "Places stay"): which side, which column, how long the ship is, which page.
import test from "node:test";
import assert from "node:assert/strict";
import { placeAll, capacity, LENGTHS } from "../renderer/themes/ship/places.js";

const at = (page, side, u, cols) => ({ page, side, u, cols }), NEAR = 1, FAR = -1;
const need = (id, cols, own, present = !!own) => ({ id, cols, own, present });
const run = (needs, kept = [], opts) => placeAll(needs, kept.map((k) => ({ own: k })), opts);
const settle = (o) => Object.entries(o).map(([id, a]) => need(id, a.cols, a));

test("the seven lengths hold 1, 3, 6, 11, 16, 21 and 25 columns a side", () => { assert.deepEqual(LENGTHS, [22, 26, 30, 38, 46, 54, 62]); assert.deepEqual(LENGTHS.map(capacity), [1, 3, 6, 11, 16, 21, 25]); });
test("few spaces, a small ship: two small ones 22 m, four 26 m, five 30 m; it shrinks again once closed spaces are forgotten", () => {
  const small = (n) => run(Array.from({ length: n }, (_, i) => need(`s${i}`, 1))); assert.deepEqual([1, 2, 3, 4, 5].map((n) => small(n).length(0)), [22, 22, 26, 26, 30]);
  const at4 = small(4).at, two = { s0: at4.s0, s1: at4.s1 }; assert.equal(run(settle(two), [at4.s2, at4.s3]).length(0), 26); assert.equal(run(settle(two)).length(0), 22);
});
test("dealt afresh: furthest left first, near side on a tie", () => {
  const r = run(["a", "b", "c", "d"].map((id) => need(id, 1)));
  assert.deepEqual(r.at, { a: at(0, NEAR, 0, 1), b: at(0, FAR, 0, 1), c: at(0, NEAR, 2, 1), d: at(0, FAR, 2, 1) }); assert.equal(r.length(0), 26); assert.deepEqual(r.pages, [0]);
});
test("no spaces: one page, the shortest ship", () => { const r = run([]); assert.deepEqual(r.pages, [0]); assert.equal(r.length(0), 22); });
test("opening: free floor, then a kept place, then a longer ship, then another page", () => {
  const a = at(0, NEAR, 0, 6), b = at(0, FAR, 0, 3), kept = at(0, FAR, 4, 2);
  const open = (cols, live, k) => run([...settle(live), need("n", cols)], k);
  assert.deepEqual(open(2, { a, b: at(0, FAR, 0, 2) }, [at(0, FAR, 3, 1)]).at.n, at(0, FAR, 3, 2), "no gap beside the kept place: the kept place");
  assert.deepEqual(open(1, { a: at(0, NEAR, 0, 3), b }, [kept]).at.n, at(0, NEAR, 4, 1), "a gap elsewhere: the kept place stays free");
  assert.deepEqual(open(2, { a, b }, [kept]).at.n, at(0, FAR, 4, 2), "the kept place before a longer ship");
  const long = open(3, { a, b }, [kept]); assert.deepEqual(long.at.n, at(0, FAR, 4, 3)); assert.equal(long.length(0), 38);
  const full = { a: at(0, NEAR, 0, 12), b: at(0, NEAR, 13, 12), c: at(0, FAR, 0, 12), d: at(0, FAR, 13, 12) }, r = open(1, full);
  assert.deepEqual(r.at.n, at(1, NEAR, 0, 1)); assert.deepEqual(r.pages, [0, 1]); assert.deepEqual([r.length(0), r.length(1)], [62, 22]);
});
test("coming back: to its own place; if that was taken, like a new space, and nobody makes room", () => {
  const live = { a: at(0, NEAR, 0, 1), c: at(0, NEAR, 4, 1) }, b = at(0, NEAR, 2, 1);
  assert.deepEqual(run([...settle(live), need("b", 1, b, false)]).at.b, b);
  const r = run([need("b", 1, b, false), ...settle({ ...live, d: at(0, NEAR, 2, 1) })]); assert.deepEqual(r.at.d, at(0, NEAR, 2, 1)); assert.deepEqual(r.at.b, at(0, FAR, 0, 1));
});
test("growing: right, then left, then a longer ship, then it moves alone", () => {
  const grow = (own, cols, others, kept) => { const r = run([need("g", cols, own), ...settle(others)], kept); for (const [id, a] of Object.entries(others)) assert.deepEqual(r.at[id], a, `${id} stays`); return r; };
  assert.deepEqual(grow(at(0, NEAR, 0, 1), 2, { x: at(0, NEAR, 4, 1) }).at.g, at(0, NEAR, 0, 2));
  assert.deepEqual(grow(at(0, NEAR, 2, 1), 3, { x: at(0, NEAR, 4, 1) }).at.g, at(0, NEAR, 0, 3), "left");
  assert.deepEqual(grow(at(0, NEAR, 2, 1), 2, {}, [at(0, NEAR, 4, 1)]).at.g, at(0, NEAR, 2, 2));
  assert.deepEqual(grow(at(0, NEAR, 2, 1), 3, { x: at(0, NEAR, 0, 1) }, [at(0, NEAR, 4, 1)]).at.g, at(0, NEAR, 2, 3), "a kept place beside it is free floor");
  assert.deepEqual(grow(at(0, NEAR, 4, 2), 3, { x: at(0, NEAR, 0, 2) }).at.g, at(0, NEAR, 3, 3), "left before longer");
  const long = grow(at(0, NEAR, 4, 2), 4, { x: at(0, NEAR, 0, 3) }); assert.deepEqual(long.at.g, at(0, NEAR, 4, 4)); assert.equal(long.length(0), 38);
  assert.deepEqual(grow(at(0, NEAR, 2, 1), 2, { x: at(0, NEAR, 0, 1), y: at(0, NEAR, 4, 2) }).at.g, at(0, FAR, 0, 2), "alone, by the opening order");
});
test("shrinking: the left end stays", () => { assert.deepEqual(run([need("g", 2, at(0, FAR, 3, 4))]).at.g, at(0, FAR, 3, 2)); });
test("length: kept places count, so a brief absence changes nothing; later it is the shortest that holds what is open", () => {
  const a = at(0, NEAR, 0, 1), far = at(0, NEAR, 9, 1);
  assert.equal(run(settle({ a }), [far]).length(0), 38); assert.equal(run(settle({ a })).length(0), 22); assert.equal(run(settle({ far })).length(0), 38, "no packing");
  assert.equal(run(settle({ a, x: at(0, NEAR, 8, 2) }), [at(0, NEAR, 9, 6)]).length(0), 38, "a kept place that was taken is forgotten");
  assert.equal(run(settle({ a }), [], { least: 44 }).length(0), 46, "--floor");
});
test("pages: an empty one goes away, the later ones keep their spaces' places, and it is there again for one that comes back", () => {
  const b = at(1, FAR, 2, 2), gone = at(0, NEAR, 0, 3), r = run(settle({ b }), [gone]);
  assert.deepEqual(r.pages, [1]); assert.deepEqual(r.at.b, b);
  const back = run([...settle({ b }), need("a", 3, gone, false)]); assert.deepEqual(back.pages, [0, 1]); assert.deepEqual(back.at.a, gone);
  assert.deepEqual(run([], [b]).pages, [1], "nobody at all: the kept page");
});

test("1,000 random openings, closings, returns and hires keep the rules", () => {
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor((seed / 0x7fffffff) * n) % n; };
  const live = new Map(), kept = new Map(); let next = 0, clock = 0; const seen = { grown: 0, left: 0, alone: 0, back: 0, elsewhere: 0, pages: 0, shorter: 0 };
  const hit = (a, b) => a.page === b.page && a.side === b.side && a.u < b.u + b.cols + 1 && b.u < a.u + a.cols + 1;
  let lengths = {};
  for (let step = 0; step < 1000; step++) {
    clock++; const was = new Map([...live].map(([id, s]) => [id, { ...s }])), kind = rnd(10), ids = [...live.keys()], back = new Set();
    const crowd = step % 400 < 200;                                  // fill up, then empty
    if (kind < (crowd ? 5 : 2) || !ids.length) live.set(`s${next++}`, { cols: 1 + rnd(rnd(4) ? 3 : 12) });
    else if (kind < (crowd ? 6 : 6)) { const id = ids[rnd(ids.length)]; kept.set(id, { ...live.get(id), t: clock }); live.delete(id); }
    else if (kind < 8 && kept.size) { const id = [...kept.keys()][rnd(kept.size)]; live.set(id, { ...kept.get(id) }); back.add(id); }
    else { const s = live.get(ids[rnd(ids.length)]); s.cols = Math.max(1, Math.min(12, s.cols + (rnd(3) ? 1 + rnd(2) : -1))); }
    for (const [id, k] of kept) if (back.has(id) || clock - k.t > 12) kept.delete(id);
    const r = placeAll([...live].map(([id, s]) => ({ id, cols: s.cols, own: s.at, present: was.has(id) })), [...kept.values()].map((k) => ({ own: k.at })));
    const all = Object.entries(r.at); assert.equal(all.length, live.size);
    all.forEach(([id, a], i) => { assert.equal(a.cols, live.get(id).cols); assert.ok(a.u >= 0 && a.u + a.cols <= capacity(r.length(a.page)), `${step}: ${id} on the ship`); for (const [o, b] of all.slice(i + 1)) assert.ok(!hit(a, b), `${step}: ${id} on ${o}`); });
    for (const [id, a] of all) {
      const old = was.get(id)?.at, others = all.filter(([o]) => o !== id && was.has(o)).map(([, b]) => b), free = (b) => b.u >= 0 && b.u + b.cols <= 25 && !others.some((o) => hit(b, o));
      if (old) {
        if (a.cols <= old.cols) { assert.deepEqual([a.page, a.side, a.u], [old.page, old.side, old.u], `${step}: ${id} stays`); continue; }
        seen.grown++;
        if (a.page === old.page && a.side === old.side && a.u <= old.u && a.u + a.cols >= old.u + old.cols) { if (a.u < old.u) seen.left++; }
        else { seen.alone++; for (let d = 0; d <= a.cols - old.cols; d++) assert.ok(!free({ ...old, cols: a.cols, u: old.u - d }), `${step}: ${id} moved though it could grow`); }
      } else if (back.has(id)) {
        const k = live.get(id).at; if (JSON.stringify(k) === JSON.stringify(a)) seen.back++; else { seen.elsewhere++; assert.ok(!free({ ...k, cols: a.cols }), `${step}: ${id} could have come back`); }
      }
    }
    for (const p of r.pages) {
      const holds = [...all.map(([, a]) => a), ...[...kept.values()].map((k) => k.at).filter((k) => !all.some(([, a]) => hit(a, k)))].filter((a) => a.page === p), end = Math.max(0, ...holds.map((a) => a.u + a.cols));
      assert.equal(r.length(p), LENGTHS.find((l) => capacity(l) >= end), `${step}: the shortest that holds page ${p}`);
      if (lengths[p] > r.length(p)) seen.shorter++; lengths[p] = r.length(p);
    }
    seen.pages = Math.max(seen.pages, r.pages.length); assert.deepEqual(r.pages, [...new Set(all.map(([, a]) => a.page))].sort((a, b) => a - b).concat(all.length ? [] : r.pages));
    for (const [id, a] of all) live.get(id).at = a;
  }
  for (const [what, n] of Object.entries(seen)) assert.ok(n > (what === "pages" ? 1 : 0), `the run never tried: ${what} (${JSON.stringify(seen)})`);
});
test("the first deal: when larger spaces first makes a shorter ship, that is the deal", () => {
  const cols = { a: 2, b: 1, c: 1, d: 1, e: 1, f: 2 }, r = placeAll(Object.entries(cols).map(([id, n]) => ({ id, cols: n })), []);
  assert.equal(r.length(r.pages[0]), 30); assert.equal(r.pages.length, 1);
  const seen = placeAll([{ id: "a", cols: 2, own: { page: 0, side: 1, u: 0, cols: 2 }, present: true }, { id: "g", cols: 1 }], []); assert.equal(seen.at.a.u, 0);
});
