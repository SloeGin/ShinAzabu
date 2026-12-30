// The sea train's places (design "More than one carriage"): which carriage, where in it, how long the carriages are, which page.
import test from "node:test";
import assert from "node:assert/strict";
import { placeAll, room, deskUnits, salonUnits, LENGTHS, FIRST, EVERY } from "../renderer/themes/train/places.js";

const at = (page, car, u, n) => ({ page, car, u, n });
const need = (id, n, own, present = !!own) => ({ id, n, own, present });
const group = (id, members, own) => ({ id, n: salonUnits(members), own, present: true, every: true });
const run = (needs, kept = [], opts) => placeAll(needs, kept.map((k) => ({ own: k })), opts);
const settle = (o) => Object.entries(o).map(([id, a]) => ({ ...need(id, a.n, a), every: a.page === EVERY }));

test("a table for four is 3 m, half of it 2 m; a salon grows with every second member; what a carriage holds", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 12, 20].map(deskUnits), [10, 10, 15, 15, 30, 45, 75]);
  assert.deepEqual([1, 4, 5, 6, 12].map(salonUnits), [21, 21, 29, 29, 53]);
  assert.deepEqual([FIRST, ...LENGTHS.map(room)], [48, 64, 89, 113]);
});
test("no spaces, or few: one carriage; a group opens the second", () => {
  const none = run([]); assert.deepEqual(none.pages, [0]); assert.deepEqual(none.length(0), [23.8]);
  const few = run([need("a", 15), need("b", 10), need("c", 15)]); assert.deepEqual(few.at, { a: at(0, 0, 0, 15), b: at(0, 0, 16, 10), c: at(0, 0, 27, 15) }); assert.deepEqual(few.length(0), [23.8]);
  const g = run([need("a", 15), group("g", 3)]); assert.deepEqual(g.at.g, at(EVERY, 1, 0, 21)); assert.deepEqual(g.at.a, at(0, 0, 0, 15)); assert.deepEqual(g.length(0), [23.8, 14]);
});
test("a full first carriage: the second, as long as it must be; then the third, then the next page", () => {
  const n = (k) => run(Array.from({ length: k }, (_, i) => need(`s${i}`, 15)));
  assert.deepEqual([3, 4, 7, 8, 9, 10, 11, 17, 18].map((k) => n(k).length(0)), [[23.8], [23.8, 14], [23.8, 14], [23.8, 19], [23.8, 23.8], [23.8, 23.8], [23.8, 23.8, 14], [23.8, 23.8, 23.8], [23.8, 23.8, 23.8]]);
  assert.deepEqual(n(17).pages, [0]); const more = n(18); assert.deepEqual(more.pages, [0, 1]); assert.deepEqual(more.at.s17, at(1, 0, 0, 15)); assert.deepEqual(more.length(1), [23.8]);
});
test("a space of 20 desks never fits into the first carriage", () => { assert.deepEqual(run([need("a", 75), need("b", 10)]).at, { a: at(0, 1, 0, 75), b: at(0, 0, 0, 10) }); });
test("four groups of twelve: two in the second and two in the third carriage; desks in the first, the rest on the next page", () => {
  const r = run([...Array.from({ length: 4 }, (_, i) => need(`s${i}`, 15)), ...Array.from({ length: 4 }, (_, i) => group(`g${i}`, 12))]);
  assert.deepEqual([0, 1, 2, 3].map((i) => r.at[`g${i}`]), [at(EVERY, 1, 0, 53), at(EVERY, 1, 54, 53), at(EVERY, 2, 0, 53), at(EVERY, 2, 54, 53)]);
  assert.deepEqual(r.at.s3, at(1, 0, 0, 15)); assert.deepEqual(r.length(1), [23.8, 23.8, 23.8]);
});
test("a space of more than twelve desks beside four large groups: people first, the groups lose their places", () => {
  const groups = Array.from({ length: 4 }, (_, i) => group(`g${i}`, 12)), r = run([need("a", 75), ...groups]); assert.deepEqual(Object.keys(r.at), ["a"]);
  const calm = run([need("a", 45), ...groups]).at, grown = run([need("a", 60, calm.a), ...groups.map((g) => ({ ...g, own: calm[g.id] }))]); assert.deepEqual(Object.keys(grown.at), ["a"]); assert.equal(grown.at.a.n, 60);
});
test("opening: free room, then a kept place, then a longer or new carriage, then another page", () => {
  const a = at(0, 0, 0, 30), kept = at(0, 0, 31, 15);
  assert.deepEqual(run([...settle({ a: at(0, 0, 0, 15) }), need("n", 10)], [kept]).at.n, at(0, 0, 16, 10), "free room beside the kept place");
  assert.deepEqual(run([...settle({ a }), need("n", 10)], [kept]).at.n, at(0, 0, 31, 10), "the kept place before a new carriage");
  assert.deepEqual(run([...settle({ a, b: kept }), need("n", 10)]).at.n, at(0, 1, 0, 10));
  assert.deepEqual(run([...settle({ a, b: kept, c: at(0, 1, 0, 45) }), need("n", 30)]).at.n, at(0, 1, 46, 30), "a longer second carriage before a third");
});
test("growing: right, then left, then a longer carriage, else it moves alone", () => {
  const grow = (own, n, others = {}, kept) => { const r = run([need("g", n, own), ...settle(others)], kept); for (const [id, a] of Object.entries(others)) assert.deepEqual(r.at[id], a, `${id} stays`); return r; };
  assert.deepEqual(grow(at(0, 0, 0, 10), 15, { x: at(0, 0, 16, 10) }).at.g, at(0, 0, 0, 15));
  assert.deepEqual(grow(at(0, 0, 16, 15), 30, { x: at(0, 0, 32, 15) }).at.g, at(0, 0, 1, 30), "left");
  assert.deepEqual(grow(at(0, 1, 40, 15), 45, { x: at(0, 1, 0, 39) }).at.g, at(0, 1, 40, 45), "a longer carriage");
  assert.deepEqual(grow(at(0, 0, 11, 10), 15, { x: at(0, 0, 0, 10), y: at(0, 0, 22, 15) }).at.g, at(0, 1, 0, 15), "alone");
});
test("shrinking: the left end stays, and the carriage gets shorter only when closed spaces are forgotten", () => {
  assert.deepEqual(run([need("g", 10, at(0, 0, 16, 30))]).at.g, at(0, 0, 16, 10));
  const a = at(0, 0, 0, 15), far = at(0, 1, 70, 30); assert.deepEqual(run(settle({ a }), [far]).length(0), [23.8, 23.8]); assert.deepEqual(run(settle({ a })).length(0), [23.8]);
});
test("coming back after its carriage got shorter: its own place, and the carriage is long again; if it was taken, like a new space", () => {
  const a = at(0, 1, 0, 15), b = at(0, 1, 80, 15), r = run([...settle({ a }), need("b", 15, b, false)]); assert.deepEqual(r.at.b, b); assert.deepEqual(r.length(0), [23.8, 23.8]);
  assert.deepEqual(run([need("b", 15, b, false), ...settle({ c: at(0, 1, 75, 15) })]).at.b, at(0, 0, 0, 15));
});
test("an empty page goes away, the later ones keep their number; --floor asks for a longer train", () => {
  const b = at(1, 0, 0, 15); assert.deepEqual(run(settle({ b })).pages, [1]); assert.deepEqual(run([], [], { least: 60 }).length(0), [23.8, 23.8, 14]); assert.deepEqual(run([], [], { least: 500 }).length(0), [23.8, 23.8, 23.8]);
});
test("1,000 random openings, closings, returns, hires and groups: nobody overlaps, nobody is moved by another", () => {
  let x = 12345; const rnd = (n) => (x = (x * 1103515245 + 12345) % 2147483648) % n;
  let live = {}, sizes = {}, kept = [], next = 0;
  for (let step = 0; step < 1000; step++) {
    const ids = Object.keys(sizes), id = ids[rnd(ids.length || 1)], what = rnd(6); let changed = null, back = null; const before = { ...live };
    if (what < 2 || !id) { changed = rnd(5) ? `s${next++}` : `g${next++}`; if (changed[0] === "g" && ids.filter((k) => k[0] === "g").length >= 4) continue; if (changed[0] === "s" && ids.length > 45) continue; sizes[changed] = changed[0] === "g" ? 1 + rnd(12) : 1 + rnd(20); }
    else if (what === 2) { delete sizes[id]; if (live[id] && id[0] === "s") kept = [...kept, { id, own: live[id] }].slice(-3); delete live[id]; changed = id; }
    else if (what === 3 && kept.length) { const k = kept.pop(); back = k; sizes[k.id] = Math.max(1, Math.floor(k.own.n / 15) * 4 || 2); changed = k.id; }
    else { sizes[id] = id[0] === "g" ? 1 + rnd(12) : 1 + rnd(20); changed = id; }
    const needs = Object.entries(sizes).map(([k, n]) => ({ id: k, n: k[0] === "g" ? salonUnits(n) : deskUnits(n), own: live[k] ?? (back?.id === k ? back.own : undefined), present: !!live[k], every: k[0] === "g" }));
    const r = placeAll(needs, kept);
    for (const k of Object.keys(sizes)) assert.ok(r.at[k] || k[0] === "g", `step ${step}: ${k} has no place`);
    const all = Object.entries(r.at); for (const [i, [k, a]] of all.entries()) {
      const end = a.car ? 113 : 48; assert.ok(a.u >= 0 && a.u + a.n <= end && a.car >= 0 && a.car < 3, `step ${step}: ${k} leaves its carriage`);
      for (const p of a.page === EVERY ? r.pages : [a.page]) { const l = r.length(p); assert.ok(l.length > a.car && a.u + a.n <= (a.car ? room(l[a.car]) : FIRST), `step ${step}: ${k} past the end of a carriage of ${l}`); }
      for (const [m, b] of all.slice(i + 1)) assert.ok(!((a.page === b.page || a.page === EVERY || b.page === EVERY) && a.car === b.car && a.u < b.u + b.n + 1 && b.u < a.u + a.n + 1), `step ${step}: ${k} and ${m} overlap`);
      if (k !== changed && before[k] && k[0] === "s") assert.deepEqual(a, before[k], `step ${step}: ${changed} moved ${k}`);
    }
    live = r.at;
  }
});
test("while there is a third carriage the second is the longest: else its growing would push everybody in the third", () => {
  assert.deepEqual(run(settle({ a: at(0, 1, 0, 15), b: at(0, 2, 0, 15) })).length(0), [23.8, 23.8, 14]); assert.deepEqual(run(settle({ b: at(0, 2, 40, 45) })).length(0), [23.8, 23.8, 19]);
});
