import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { drawTv, tvSpots, TV, MARK } from "../renderer/themes/azabu/usage-tvs.js";
import { buildFloor } from "../renderer/themes/azabu/floor.js";
import { planFloor, FLOOR } from "../renderer/themes/azabu/floorplan.js";
import { THEMES } from "../renderer/themes/index.js";
import { plan } from "../renderer/layout.js";
import { TONES } from "../renderer/scene/usage.js";
import { fakeUsage } from "../renderer/fakeworld.js";
import { Fader, LightRegistry } from "../renderer/scene/style.js";
import { firstView, three } from "../../tools/theme-kit/rules.mjs";

const T = await three();
/** What is written, and the colours used. */
function drawn(entry) {
  const text = [], fills = [], k = new Proxy({}, { get: (t, n) => (n === "fillText" ? (s) => { text.push(String(s)); fills.push(t.fillStyle); } : n === "fillRect" ? () => fills.push(t.fillStyle) : n === "measureText" ? (s) => ({ width: String(s).length * 30 }) : t[n] ?? (() => {})), set: (t, n, v) => { t[n] = v; return true; } });
  drawTv(k, 640, 330, entry); return { text, fills };
}
const [claude, codex, kiro] = fakeUsage("3");

test("a TV shows the code, never the name, and each window's number", () => {
  const { text } = drawn({ ...claude, icon: { naturalWidth: 1, naturalHeight: 1 } });
  assert.deepEqual(text, ["CLDE", "5H", "72%", "WK", "38%"]);
  assert.deepEqual(drawn({ ...kiro, icon: { naturalWidth: 1 } }).text, ["KIRO", "MO", "98%"]);
  assert.ok(!drawn({ ...codex, icon: null }).text.join(" ").includes("Codex"));
  const colours = (left, stale = false) => drawn({ ...kiro, stale, windows: [{ span: "MO", left, resetsAt: null }] }).fills;
  for (const [left, stale, tone] of [[72, false, "good"], [38, false, "low"], [8, false, "out"], [72, true, "stale"]]) assert.ok(colours(left, stale).includes(TONES[tone]), tone);
});

test("three TVs side by side over the lounge, between the columns, high enough to walk under", () => {
  for (const [w, d] of [[18, 16], [20, 20], [26, 20], [32, 24], [40, 30]]) {
    const P = planFloor(w, d), at = tvSpots(P), mid = (P.lounge.x0 + P.lounge.x1) / 2, [a, b] = ["col-back-a", "col-back-b"].map((n) => P.columns.find((c) => c.name === n));
    for (const { y, z } of at) {
      assert.ok(y - TV.h / 2 >= 2.0 && y + TV.h / 2 < FLOOR.ceilY, `${w}: ${y}`);
      assert.ok(z > P.lounge.z0 && z + TV.d / 2 < P.lounge.z0 + FLOOR.ceilBand, "under the ceiling band it hangs from");
    }
    const [x0, x1, x2] = at.map((t) => t.x); assert.ok(Math.abs(x1 - x0 - (x2 - x1)) < 1e-9 && x1 - x0 - TV.w >= 0.15, `${w}: ${x0}, ${x1}, ${x2}`);
    // the first view looks past them to the left: a little to the right of the lounge they are seen over it, clear of the left column
    assert.ok(x1 > mid && x1 - mid < 0.6 && x0 - TV.w / 2 > a.x1 + 0.3 && x2 + TV.w / 2 < b.x0, `${w}: ${x0 - TV.w / 2 - a.x1}, ${b.x0 - x2 - TV.w / 2}`);
  }
});

test("no reading: nothing hangs there; one: three TVs, two of them dark; none again: all of it is freed", () => {
  const ctx = { scene: new T.Scene(), lights: new LightRegistry(), fader: new Fader(), weather: { name: "day", roofs: [] } }, floor = buildFloor(ctx, { w: 20, d: 20 });
  const count = () => { let n = 0; ctx.scene.traverse(() => { n++; }); return n; }, tvs = () => { const l = []; ctx.scene.traverse((o) => { if (o.name === "usage tv") l.push(o); }); return l; };
  const none = count(), hide = ctx.fader.hide.size; floor.setUsage([]); assert.equal(count(), none);
  floor.setUsage([{ ...claude, icon: null }]); assert.deepEqual(tvs().map((o) => o.userData.app), ["claude", null, null]);
  const maps = tvs().map((o) => o.getObjectByName("screen").material.map), gone = new Set(); maps.forEach((m) => m.addEventListener("dispose", () => gone.add(m)));
  ctx.fader.op = 0.1; ctx.fader.update(0.01, 0); assert.ok(!tvs()[0].parent.visible, "gone with the ceiling, from above");
  floor.setUsage([]); assert.deepEqual([count(), gone.size, ctx.fader.hide.size], [none, 3, hide]);
  floor.setUsage([claude, codex, kiro].map((e) => ({ ...e, icon: null }))); floor.dispose(); assert.equal(ctx.fader.hide.size, 0);
  floor.setUsage([claude]); assert.equal(ctx.scene.children.length, 0, "disposed: deaf");
});

test("from the first view no TV covers somebody sitting in the lounge", () => {
  for (const n of [1, 5, 20]) {
    const rooms = Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `s${i}`, machine: null, online: true })), people = rooms.map((r, i) => ({ address: `t${i}`, room: r.id, state: "idle", parent: null }));
    const p = plan(rooms, people, null, { theme: THEMES.azabu, now: 1 }), cam = firstView(T, p), P = planFloor(p.floor.w, p.floor.d), { lounge } = P;
    const boxes = tvSpots(P).map((s) => new T.Box3().setFromCenterAndSize(new T.Vector3(s.x + p.center.x, s.y, s.z + p.center.z), new T.Vector3(TV.w, TV.h, TV.d)));
    const seats = p.spots.filter((s) => s.sit && s.pos[0] - p.center.x > lounge.x0 && s.pos[0] - p.center.x < lounge.x1 && s.pos[1] - p.center.z < lounge.z1); assert.ok(seats.length);
    for (const s of seats) for (const y of [0.4, 0.8, 1.2]) {
      const to = new T.Vector3(s.pos[0], (s.seatY ?? 0.4) + y, s.pos[1]), ray = new T.Ray(cam.position, to.clone().sub(cam.position).normalize());
      for (const b of boxes) { const h = ray.intersectBox(b, new T.Vector3()); assert.ok(!h || h.distanceTo(cam.position) > to.distanceTo(cam.position), `${n} spaces: ${s.id}`); }
    }
  }
});

test("a white line across each bar marks how much of the time is left", () => {
  const lines = (timeLeft) => { const l = [], k = new Proxy({}, { get: (t, n) => (n === "fillRect" ? (x, y, w, h) => { if (t.fillStyle === MARK) l.push({ mid: x + w / 2, h }); } : t[n] ?? (() => {})), set: (t, n, v) => { t[n] = v; return true; } });
    drawTv(k, 640, 330, { ...claude, icon: { naturalWidth: 1 }, windows: claude.windows.map((w) => ({ ...w, timeLeft })) }); return l; };
  const [none, all, half] = [0, 100, 50].map((t) => lines(t)); for (const l of [none, all, half]) assert.equal(l.length, 2);
  assert.ok(Math.abs((none[0].mid + all[0].mid) / 2 - half[0].mid) < 1e-9 && all[0].mid > none[0].mid + 200); assert.ok(half[0].h > 56, "longer than the bar is high");
  assert.deepEqual(lines(null), []);
});
