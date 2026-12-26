// F3 office floor: pure plan geometry, light budget, leaf outlines, clock, skyline, window blinker,
// registry scale, Batches disposal, and a full buildFloor → dispose → rebuild cycle under node
// (vendored three.js + a no-op canvas stub; nothing is rendered).
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { planFloor, checkLightBudget, FLOOR_LIGHTS, FLOOR, MIN_FLOOR, overlaps, inside, gap, segments, rectW, rectD, modBox } from "../renderer/themes/azabu/floorplan.js";
import { monsteraOutline, fiddleOutline, snakeOutline, checkOutline, polyArea, LEAF_OUTLINES } from "../renderer/themes/shared/plants.js";
import { receptionChair, secretarySpot } from "../renderer/themes/azabu/reception.js";
import { clockAngles } from "../renderer/themes/azabu/props.js";
import { planSkyline, planTokyoTower, towerHalfWidth, TOKYO_TOWER, RING_GAP, WindowBlinker, CITY, WINDOW_SHARE, fogVeil } from "../renderer/themes/azabu/skyline.js";
import { LightRegistry, POINT_LIGHT_RULES, POINT_LIGHT_MAX, SHOP_TIMING, Fader, Batches } from "../renderer/scene/style.js";
import { PRESET_NAMES, DAYLIGHT_SCALE } from "../renderer/themes/azabu/look.js";

const SIZES = [[MIN_FLOOR.w, MIN_FLOOR.d], [20, 20], [32, 24], [40, 30], [24, 32]];

async function loadThree() {
  if (globalThis.THREE) return globalThis.THREE;
  const code = await readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8");
  new Function("window", "self", code + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
  return globalThis.THREE;
}
/** Minimal canvas for CanvasTexture builders: every 2D call is a no-op. */
function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : k === "createLinearGradient" || k === "createRadialGradient" ? () => grad : () => {}),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
}

// ---------------------------------------------------------------- floor plan

for (const [w, d] of SIZES) {
  test(`plan ${w}×${d}: everything inside the floor, amenities never overlap, freeRect is clear`, () => {
    const p = planFloor(w, d);
    const floor = { x0: -w / 2, x1: w / 2, z0: -d / 2, z1: d / 2 };
    for (const r of [...p.amenities, p.freeRect, p.hub, ...p.zoneRects, ...p.ceilings, ...p.columns, p.landing])
      assert.ok(inside(r, floor), `${r.name} outside the floor: ${JSON.stringify(r)}`);
    for (let i = 0; i < p.amenities.length; i++)
      for (let j = i + 1; j < p.amenities.length; j++)
        assert.ok(!overlaps(p.amenities[i], p.amenities[j]), `${p.amenities[i].name} overlaps ${p.amenities[j].name}`);
    for (const a of p.amenities) {
      assert.ok(!overlaps(a, p.freeRect), `${a.name} intrudes into freeRect`);
      assert.ok(gap(a, p.freeRect) >= 0.3 - 1e-9, `${a.name} too close to freeRect (${gap(a, p.freeRect)})`);
    }
    // the bands keep the Prompt v4 §13 main aisle of 0.9 to the free area
    assert.ok(p.freeRect.x0 - (p.L + FLOOR.left) >= 0.9 - 1e-9 && p.R - FLOOR.right - p.freeRect.x1 >= 0.9 - 1e-9);
    assert.ok(p.freeRect.z0 - (p.B + FLOOR.back) >= 0.9 - 1e-9 && p.N - FLOOR.front - p.freeRect.z1 >= 0.9 - 1e-9);
    assert.ok(p.freeRect.x1 - p.freeRect.x0 >= 10 && p.freeRect.z1 - p.freeRect.z0 >= 7, "free area big enough for zones");
  });

  test(`plan ${w}×${d}: hub centred in freeRect, zone rects beside it, entrance and door clearances`, () => {
    const p = planFloor(w, d);
    assert.ok(inside(p.hub, p.freeRect), "hub inside freeRect");
    const fc = [(p.freeRect.x0 + p.freeRect.x1) / 2, (p.freeRect.z0 + p.freeRect.z1) / 2];
    assert.deepEqual([(p.hub.x0 + p.hub.x1) / 2, (p.hub.z0 + p.hub.z1) / 2].map((v) => +v.toFixed(3)), fc.map((v) => +v.toFixed(3)));
    for (const z of p.zoneRects) {
      assert.ok(inside(z, p.freeRect) && !overlaps(z, p.hub), `${z.name} inside freeRect, clear of the hub`);
      assert.ok(z.x1 - z.x0 >= 3.3 - 1e-9, `${z.name} wide enough for a 2×2 pod (${z.x1 - z.x0})`);
    }
    // entrance: on the empty landing in front of the elevator doors, between them
    const [ex, ez] = p.entrance;
    assert.ok(ex > p.core.x1 + 0.5 && ex < p.landing.x1, "entrance in front of the core");
    assert.ok(ez > p.doors[0].z0 && ez < p.doors[1].z1, "entrance between the two doors");
    for (const a of p.amenities) if (a.name !== "core") assert.ok(!overlaps(a, p.landing), `${a.name} on the elevator landing`);
    for (const dr of p.doors) {
      const clear = { x0: dr.x, x1: dr.x + FLOOR.doorClear, z0: dr.z0, z1: dr.z1 };
      for (const a of p.amenities) assert.ok(!overlaps(a, clear), `${a.name} blocks elevator door ${dr.i}`);
      assert.ok(!overlaps(clear, p.freeRect), "door clearance outside freeRect");
    }
    // meeting-room door: 0.8 clear outside the partition, never inside the free area or another amenity
    const md = p.meeting.door, out = { x0: md.x0, x1: md.x1, z0: md.z, z1: md.z + FLOOR.doorClear };
    for (const a of p.amenities) assert.ok(!overlaps(a, out), `${a.name} blocks the meeting-room door`);
    assert.ok(!overlaps(out, p.freeRect));
  });

  test(`plan ${w}×${d}: near plot is 4.2 along the front and 3.4 deep (the mod box plus a 0.2 rim) in the +x/+z corner, and an amenity`, () => {
    const p = planFloor(w, d);
    assert.deepEqual([p.plots.near.x0, p.plots.near.x1, p.plots.near.z0, p.plots.near.z1], [w / 2 - 4.2, w / 2, d / 2 - 3.4, d / 2]);
    assert.ok(p.amenities.includes(p.plots.near));
    assert.equal(p.plots.meeting, p.meeting);
    assert.equal(p.nearCorner, undefined);
  });

  test(`plan ${w}×${d}: the long planter and the bench stand along the front glass between waiting and the plot when they fit, else in the plot`, () => {
    const p = planFloor(w, d), near = p.plots.near;
    const kinds = p.frontFill.map((r) => r.kind);
    assert.deepEqual([...kinds, ...p.nearKeeps].sort(), ["bench", "planter"], "each piece is either outside or in the plot");
    for (const r of p.frontFill) {
      assert.ok(p.amenities.includes(r), `${r.name} is an amenity`);
      assert.ok(gap(r, p.waiting) >= 0.4 - 1e-6 && r.x0 >= p.waiting.x1 + 0.4 - 1e-6, `${r.name} ${gap(r, p.waiting)} from waiting`);
      assert.ok(r.x1 <= near.x0 + 1e-6, `${r.name} does not enter the plot`);
      assert.ok(r.z0 >= p.N - FLOOR.front - 1e-6 && r.z1 <= p.N, `${r.name} in the front band`);
    }
    for (let i = 1; i < p.frontFill.length; i++) assert.ok(p.frontFill[i].x0 - p.frontFill[i - 1].x1 >= 0.4 - 1e-6);
    // the bench goes out before the planter: the planter never stands outside without it
    if (kinds.includes("planter")) assert.ok(kinds.includes("bench"));
    // the run butts against the plot's edge (the plot keeps its own 0.2 rim), so the last piece is the bench, flush
    if (p.frontFill.length) { const last = p.frontFill.at(-1); assert.equal(last.kind, "bench"); assert.ok(near.x0 - last.x1 <= 0.02 + 1e-6, "bench flush with the plot"); }
  });

  test(`plan ${w}×${d}: near plot keeps ≥ 0.4 from the waiting area and rightFill ends 0.4 before it`, () => {
    const p = planFloor(w, d);
    assert.ok(gap(p.waiting, p.plots.near) >= 0.4 - 1e-6, `gap ${gap(p.waiting, p.plots.near)}`);
    for (const r of p.rightFill) assert.ok(r.z1 <= p.plots.near.z0 - 0.4 + 1e-6, `${r.name} reaches the plot`);
    assert.ok(p.rightFill.length >= 3, `rightFill has ${p.rightFill.length} segments`);
    // waiting never moves for the plot: it keeps its place beside reception at every width
    assert.equal(p.waiting.x0, +(p.reception.x1 + 0.6).toFixed(3));
  });

  test(`plan ${w}×${d}: every zone rect keeps the 0.9 aisle from the near plot`, () => {
    const p = planFloor(w, d), near = p.plots.near;
    for (const z of p.zoneRects) assert.ok(!overlaps(z, near) && gap(z, near) >= FLOOR.aisle - 1e-6, `${z.name} ${gap(z, near)} from the plot`);
    assert.ok(inside(near, { x0: p.L, x1: p.R, z0: p.N - FLOOR.front, z1: p.N }), "the plot stays in the front band");
  });

  test(`plan ${w}×${d}: modBox 3.8 × 3.0 in both plots (the near plot inset 0.2), heights 1.2 / 2.6`, () => {
    const p = planFloor(w, d), near = p.plots.near;
    const m = modBox(p.plots.meeting, "meeting"), n = modBox(near, "near");
    assert.equal(+rectW(m).toFixed(3), 3.8); assert.equal(+rectD(m).toFixed(3), 3.0); assert.equal(m.h, 2.6);
    assert.equal(+rectW(n).toFixed(3), 3.8); assert.equal(+rectD(n).toFixed(3), 3.0); assert.equal(n.h, 1.2);
    assert.equal(m.x0, +(p.meeting.x0 + 0.6).toFixed(3));
    assert.ok(inside(n, near), "near box inside the plot");
    // the near plot is its box plus a 0.2 rim on every side
    assert.deepEqual([n.x0 - near.x0, near.x1 - n.x1, near.z1 - n.z1, n.z0 - near.z0].map((v) => +v.toFixed(3)), [0.2, 0.2, 0.2, 0.2]);
  });

  test(`plan ${w}×${d}: modBox(meeting) clears the corner column and the door lane`, () => {
    const p = planFloor(w, d), box = modBox(p.plots.meeting, "meeting");
    assert.ok(!overlaps(box, p.columns.find((c) => c.name === "col-corner")));
    assert.ok(box.x1 <= p.meeting.door.x0 - 0.1 + 1e-6, `box.x1 ${box.x1} vs door ${p.meeting.door.x0}`);
  });

  test(`plan ${w}×${d}: the secretary sits on reception's chair and stands clear of counter, desk and chair`, () => {
    const p = planFloor(w, d), r = p.reception, c = receptionChair(r), center = { x: 3, z: -2 };
    const s = secretarySpot({ floor: { w, d }, center });
    assert.ok(Math.abs(s.pos[0] - c.x - 3) < 1e-9 && Math.abs(s.pos[1] - c.z + 2) < 1e-9, "on the chair, in world coordinates");
    assert.equal(s.facing, c.ry);
    const x = s.stand[0] - 3 - r.x0, z = s.stand[1] + 2 - r.z0, feet = 0.17;   // reception-local, as props.reception builds it
    assert.ok(x >= feet && x <= rectW(r) - feet && z >= feet && z <= rectD(r) - feet, `inside: ${x}, ${z}`);
    const from = (q) => Math.hypot(Math.max(q.x0 - x, 0, x - q.x1), Math.max(q.z0 - z, 0, z - q.z1));
    for (const q of [{ name: "counter", x0: 0, x1: 0.58, z0: 0, z1: 2.4 }, { name: "return", x0: 0, x1: 2.27, z0: 0, z1: 0.58 }, { name: "desk", x0: 0.55, x1: 1.95, z0: 0.5, z1: 1.1 }]) assert.ok(from(q) >= feet, `${q.name} ${from(q)}`);
    assert.ok(Math.hypot(s.stand[0] - s.pos[0], s.stand[1] - s.pos[1]) >= 0.33 + feet, "the chair's turned corners");
  });

  test(`plan ${w}×${d}: columns only in gaps, heights ≤ 7, four corners filled`, () => {
    const p = planFloor(w, d);
    for (const c of p.columns) for (const a of p.amenities) {
      if (c.name === "col-corner" && a.name === "meeting") continue;    // the corner column stands inside the meeting room's corner
      assert.ok(!overlaps(c, a), `${c.name} inside ${a.name}`);
    }
    for (const r of [...p.amenities, ...p.ceilings, ...p.columns]) assert.ok(r.h <= 7, `${r.name} taller than 7`);
    assert.ok(FLOOR.ceilY + FLOOR.ceilT <= 7 && FLOOR.coreH <= 7);
    const corners = [[p.L, p.B], [p.R, p.B], [p.L, p.N], [p.R, p.N]];
    for (const [x, z] of corners) {
      const near = p.amenities.some((a) => Math.hypot(Math.max(a.x0 - x, 0, x - a.x1), Math.max(a.z0 - z, 0, z - a.z1)) < 0.6);
      assert.ok(near, `corner (${x}, ${z}) empty`);
    }
  });
}

test("plan: below the minimum size throws; segments() keep the last segment inside the run", () => {
  assert.throws(() => planFloor(MIN_FLOOR.w - 1, MIN_FLOOR.d), RangeError);
  assert.throws(() => planFloor(MIN_FLOOR.w, MIN_FLOOR.d - 1), RangeError);
  for (const [a, b] of [[0, 10], [2.4, 7.3], [-6, 5.2], [0, 1]]) {
    const s = segments(a, b, 1.4, 0.45);
    for (const [s0, s1] of s) assert.ok(s0 >= a - 1e-9 && s1 <= b + 1e-9);
  }
  assert.deepEqual(segments(0, 1, 1.4, 0.45), []);
});

test("front fill: at 20 × 20 both pieces stand outside the plot, the bench flush with it; at 18 × 16 only the bench fits (strip 1.4), so the planter stays in the plot", () => {
  const a = planFloor(20, 20), b = planFloor(MIN_FLOOR.w, MIN_FLOOR.d);
  assert.deepEqual(a.frontFill.map((r) => r.kind), ["planter", "bench"]); assert.deepEqual(a.nearKeeps, []);
  assert.deepEqual(b.frontFill.map((r) => r.kind), ["bench"]); assert.deepEqual(b.nearKeeps, ["planter"]);
});

test("plan grows with the floor: 32×24 freeRect is the 20×20 one widened, amenities keep their size", () => {
  const a = planFloor(20, 20), b = planFloor(32, 24);
  assert.deepEqual([a.freeRect.x0, a.freeRect.x1, a.freeRect.z0, a.freeRect.z1], [-6.5, 7.5, -5.7, 5.7]);
  assert.deepEqual([b.freeRect.x0, b.freeRect.x1, b.freeRect.z0, b.freeRect.z1], [-12.5, 13.5, -7.7, 7.7]);
  for (const k of ["meeting", "pantry", "core", "reception"]) {
    assert.equal(+(a[k].x1 - a[k].x0).toFixed(3), +(b[k].x1 - b[k].x0).toFixed(3));
    assert.equal(+(a[k].z1 - a[k].z0).toFixed(3), +(b[k].z1 - b[k].z0).toFixed(3));
  }
  assert.ok(b.backFill.length + b.leftFill.length + b.rightFill.length > a.backFill.length + a.leftFill.length + a.rightFill.length);
  assert.deepEqual(a.entrance, [-6.1, 7.85]);
});

// ---------------------------------------------------------------- light budget

test("light budget: 5 floor point lights within §7 ranges, ≥ 4 left for F4, 7 left in total", () => {
  const r = checkLightBudget();
  assert.equal(r.used, 5); assert.equal(r.left, 7); assert.ok(r.ok, JSON.stringify(r.bad));
  for (const l of FLOOR_LIGHTS) {
    assert.equal(POINT_LIGHT_RULES.decay, 1.6);
    assert.ok(l.intensity >= 0.5 && l.intensity <= 1.2 && l.distance >= 4 && l.distance <= 9, l.id);
  }
  assert.ok(!checkLightBudget([...FLOOR_LIGHTS, ...FLOOR_LIGHTS]).ok, "10 floor lights would not leave 4");
  // the registry accepts the floor's 5 plus F4's 4 and still has 3 slots
  const reg = new LightRegistry({ makePoint: (c, i, d) => ({ color: c, intensity: i, distance: d, position: { set() {} } }), random: () => 0.5 });
  for (const l of FLOOR_LIGHTS) reg.add({ type: "shop", cycle: false, point: { color: l.color, intensity: l.intensity, distance: l.distance } });
  for (let i = 0; i < 4; i++) reg.add({ type: "shop", point: { color: 0xffd9a0, intensity: 0.8, distance: 5 } });
  assert.equal(reg.pointCount, 9);
  assert.equal(POINT_LIGHT_MAX - reg.pointCount, 3);
  // plan positions sit inside the floor and under the ceiling
  for (const [w, d] of SIZES) for (const l of planFloor(w, d).lights) {
    assert.ok(Math.abs(l.x) < w / 2 && Math.abs(l.z) < d / 2 && l.y <= FLOOR.ceilY, `${l.id} at ${w}×${d}`);
  }
});

test("daylight scale: every preset has one, and scaled floor lights stay ≥ 0.5 (§7 range)", () => {
  for (const n of PRESET_NAMES) assert.ok(DAYLIGHT_SCALE[n] > 0 && DAYLIGHT_SCALE[n] <= 1, n);
  const minI = Math.min(...FLOOR_LIGHTS.map((l) => l.intensity)), minK = Math.min(...Object.values(DAYLIGHT_SCALE));
  assert.ok(minI * minK >= 0.5 - 1e-9, `${minI} × ${minK}`);
});

test("LightRegistry.setDaylight scales every lamp, including lamps added later, within §7 floors", () => {
  const reg = new LightRegistry({ makePoint: (c, i) => ({ intensity: i, position: { set() {} } }), random: () => 0.5 });
  const mk = (o) => ({ material: { opacity: o } });
  const glowColor = () => ({ v: 1, clone() { return { ...this }; }, copy(o) { this.v = o.v; return this; }, multiplyScalar(k) { this.v *= k; return this; } });
  const add = (I, sp, pool, glow) => reg.add({ type: "shop", cycle: false, point: { color: 1, intensity: I, distance: 6 }, sprites: [sp], pools: [pool], glows: [{ color: glow }] });
  const sp1 = mk(0.5), pool1 = mk(0.3), g1 = glowColor();
  const a = add(1.0, sp1, pool1, g1);
  assert.equal(reg.setDaylight(0.6), 0.6);
  assert.ok(Math.abs(a.light.intensity - 0.6) < 1e-9 && Math.abs(sp1.material.opacity - 0.3) < 1e-9 && Math.abs(pool1.material.opacity - 0.18) < 1e-9);
  assert.equal(g1.v, 1, "glows untouched");
  // a lamp added after setDaylight (an F4 desk lamp) is scaled on add, and the §7 floors hold
  const sp2 = mk(0.6), pool2 = mk(0.2);
  const b = add(0.7, sp2, pool2, glowColor());
  assert.ok(Math.abs(b.light.intensity - 0.5) < 1e-9, `floored at 0.5: ${b.light.intensity}`);
  assert.ok(Math.abs(pool2.material.opacity - 0.15) < 1e-9, "pool floored at 0.15");
  assert.ok(Math.abs(sp2.material.opacity - 0.36) < 1e-9);
  // every scaled lit value stays within Prompt v4 §7 ranges across all presets
  for (const k of Object.values(DAYLIGHT_SCALE)) {
    reg.setDaylight(k);
    for (const l of reg.lamps) {
      assert.ok(l.light.intensity >= POINT_LIGHT_RULES.intensity[0] - 1e-9 && l.light.intensity <= POINT_LIGHT_RULES.intensity[1] + 1e-9);
      for (const p of l.pools) assert.ok(p.o.material.opacity >= 0.15 - 1e-9 && p.o.material.opacity <= 0.32 + 1e-9);
    }
  }
  reg.update(1, 1);
  reg.setDaylight(1);
  assert.ok(Math.abs(a.light.intensity - 1) < 1e-9 && Math.abs(b.light.intensity - 0.7) < 1e-9, "night restores the registered values");
  // off lamps keep 8 % of the scaled value
  reg.setOn(b, false); for (let t = 0; t < 3; t += 0.1) reg.update(0.1, t);
  assert.ok(Math.abs(b.light.intensity - 0.7 * SHOP_TIMING.offPoint) < 1e-9);
});

for (const [w, d] of [[MIN_FLOOR.w, MIN_FLOOR.d], [20, 20], [32, 24]]) {
  test(`zone rects ${w}×${d}: tile freeRect around the hub, disjoint, all reachable from the entrance`, () => {
    const p = planFloor(w, d), Z = p.zoneRects;
    assert.equal(p.freeRect.hubInside, true);
    assert.deepEqual(Z.map((z) => z.name), ["zones-left", "zones-right", "zones-front", "zones-back"]);
    for (const z of Z) {
      assert.ok(inside(z, p.freeRect), `${z.name} inside freeRect`);
      assert.ok(!overlaps(z, p.hub) && gap(z, p.hub) >= 0.3 - 1e-9, `${z.name} clear of the hub`);
      assert.ok(z.x1 - z.x0 > 1 && z.z1 - z.z0 > 1, `${z.name} usable`);
    }
    for (let i = 0; i < Z.length; i++) for (let j = i + 1; j < Z.length; j++) assert.ok(!overlaps(Z[i], Z[j]), `${Z[i].name} overlaps ${Z[j].name}`);
    // area: zones + hub ring (hub grown by 0.3) = freeRect
    const area = (r) => (r.x1 - r.x0) * (r.z1 - r.z0);
    const ring = { x0: p.hub.x0 - 0.3, x1: p.hub.x1 + 0.3, z0: p.hub.z0 - 0.3, z1: p.hub.z1 + 0.3 };
    assert.ok(Math.abs(Z.reduce((a, z) => a + area(z), 0) + area(ring) - area(p.freeRect)) < 1e-6, "no usable area left out");
    // reachability: 0.25 grid over the floor; amenities, columns and the hub block; flood from the entrance
    const h = 0.25, nx = Math.round(w / h), nz = Math.round(d / h);
    const blocks = [...p.amenities, ...p.columns, p.hub];
    const free = (i, k) => { const x = -w / 2 + (i + 0.5) * h, z = -d / 2 + (k + 0.5) * h; return !blocks.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1); };
    const seen = new Uint8Array(nx * nz), q = [];
    const cell = ([x, z]) => [Math.floor((x + w / 2) / h), Math.floor((z + d / 2) / h)];
    const [ei, ek] = cell(p.entrance);
    assert.ok(free(ei, ek), "entrance is walkable");
    seen[ek * nx + ei] = 1; q.push([ei, ek]);
    while (q.length) {
      const [i, k] = q.pop();
      for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = k + dk;
        if (a < 0 || b < 0 || a >= nx || b >= nz || seen[b * nx + a] || !free(a, b)) continue;
        seen[b * nx + a] = 1; q.push([a, b]);
      }
    }
    for (const z of Z) { const [i, k] = cell([(z.x0 + z.x1) / 2, (z.z0 + z.z1) / 2]); assert.ok(seen[k * nx + i], `${z.name} unreachable from the entrance`); }
  });
}

// ---------------------------------------------------------------- leaves, clock

test("leaf outlines pass the §12 check and triangulate to the shoelace area within 1%", async () => {
  const T = await loadThree();
  const { leafGeometry } = await import("../renderer/themes/shared/plants.js");
  for (const [k, f] of Object.entries(LEAF_OUTLINES)) {
    const pts = f();
    assert.deepEqual(checkOutline(pts), [], k);
    const { area, shoelace, geo } = leafGeometry(pts);
    assert.ok(shoelace > 0 && Math.abs(area - shoelace) / shoelace < 0.01, `${k}: ${area} vs ${shoelace}`);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)));
    geo.dispose();
    assert.ok(T);
  }
  // shape sanity: monstera is symmetric with 5 slits a side; snake is long and narrow; fiddle is widest above its middle
  const m = monsteraOutline();
  const xs = m.map((p) => p[0]);
  assert.ok(Math.abs(Math.max(...xs) + Math.min(...xs)) < 1e-9, "monstera symmetric");
  const s = snakeOutline(), sw = Math.max(...s.map((p) => p[0])) * 2, sh = Math.max(...s.map((p) => p[1]));
  assert.ok(sh / sw > 5, "snake leaf is a sword");
  const fo = fiddleOutline(), widest = fo.reduce((a, p) => (p[0] > a[0] ? p : a));
  assert.ok(widest[1] > 0.5, "fiddle leaf widest toward the tip");
  assert.ok(polyArea([[0, 0], [1, 0], [1, 1], [0, 1]]) === 1);
  assert.deepEqual(checkOutline([[0, 0], [1, 0], [1, 0], [0, 1]]).length, 1);
  assert.ok(checkOutline([[0, 0], [NaN, 0], [0, 1]]).some((e) => e.includes("finite")));
});

test("clock angles follow local time (all clocks share one time)", () => {
  const at = (h, m, s = 0) => clockAngles(new Date(2026, 11, 4, h, m, s));
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  assert.ok(near(at(3, 0).h, Math.PI / 2) && near(at(3, 0).m, 0));
  assert.ok(near(at(15, 0).h, Math.PI / 2), "12-hour face");
  assert.ok(near(at(6, 30).h, (6.5 / 12) * 2 * Math.PI) && near(at(6, 30).m, Math.PI));
  assert.ok(near(at(0, 0, 15).s, Math.PI / 2));
});

// ---------------------------------------------------------------- skyline + far windows

test("skyline: seeded, outside the floor, below our floor near by, low all around, ring at its radius", () => {
  for (const [w, d] of [[20, 20], [32, 24]]) {
    const hx = w / 2, hz = d / 2, s = Math.max(w, d) / 20;
    const a = planSkyline({ hx, hz, s }), b = planSkyline({ hx, hz, s });
    assert.deepEqual(a, b, "fixed seed");
    assert.ok(a.near.length >= 8 && a.mid.length > 30 && a.ring.length < CITY.ringN && a.ring.length >= CITY.ringN - 10, "a full ring but for the gap in front of Tokyo Tower");
    for (const bl of [...a.near, ...a.mid]) {
      const ox = Math.max(0, -hx - (bl.x + bl.w / 2), bl.x - bl.w / 2 - hx), oz = Math.max(0, -hz - (bl.z + bl.d / 2), bl.z - bl.d / 2 - hz);
      assert.ok(Math.hypot(ox, oz) >= CITY.nearOut[0] * s - 1e-6, "keeps its distance from the floor");
      if (bl.top >= 0) assert.ok(bl.layer === "mid" && bl.out >= 0.65 * CITY.midOut[1] * s - 1e-6, "only far towers rise above our floor");
      if (bl.layer === "around") assert.ok(bl.out >= CITY.aroundOut[0] * s - 1e-6 && bl.top <= CITY.aroundTop[1] * s + 1e-9);
      assert.ok(bl.faces.length >= 1);
    }
    for (const bl of [...a.near, ...a.mid.filter((m) => m.layer === "around")]) assert.ok(bl.top < 0, "near and surrounding tops below our floor (we are high up)");
    for (const bl of a.near) assert.ok(bl.top <= CITY.nearTop[1] * s + 1e-9 && bl.faces.every((f) => f === "+z" || f === "+x"), "near layer only beyond −z / −x");
    for (const r of a.ring) { const rad = Math.hypot(r.x, r.z); assert.ok(rad >= CITY.ringR[0] * s - 1e-6 && rad <= CITY.ringR[1] * s + 1e-6); }
    // no near/mid building crowds the distant Tokyo Tower footprint, and no far-ring block stands in front of it
    const tw = planTokyoTower({ s });
    const twA = Math.atan2(tw.x, -tw.z);
    for (const r of a.ring) assert.ok(Math.abs(Math.atan2(Math.sin(r.ry - twA), Math.cos(r.ry - twA))) >= RING_GAP - 1e-9, "ring block in front of Tokyo Tower");
    for (const bl of [...a.near, ...a.mid]) {
      assert.ok(Math.hypot(bl.x - tw.x, bl.z - tw.z) >= tw.clearance - 1e-6, "skyline building inside Tokyo Tower clearance");
    }
  }
});

test("Tokyo Tower: 7 equal orange/white bands above Main Deck, Top Deck in white band 4, low-poly geometry", async () => {
  const tw = planTokyoTower({ s: 1 });
  assert.equal(tw.bands.length, 7);
  assert.deepEqual(tw.bands.map((b) => b.color), ["orange", "white", "orange", "white", "orange", "white", "orange"]);
  const bw = tw.bands[0].u1 - tw.bands[0].u0;
  for (const b of tw.bands) assert.ok(Math.abs((b.u1 - b.u0) - bw) < 1e-9, "equal band height");
  assert.ok(tw.topDeck[0] >= tw.bands[3].u0 && tw.topDeck[1] <= tw.bands[3].u1, "Top Deck sits in white band 4");
  assert.ok(towerHalfWidth(0) > towerHalfWidth(0.25) && towerHalfWidth(0.25) > towerHalfWidth(0.45) && towerHalfWidth(0.45) > towerHalfWidth(0.75));
  const T = await loadThree();
  stubDocument();
  const { buildTokyoTower } = await import("../renderer/themes/azabu/skyline.js");
  const root = new T.Group();
  const built = buildTokyoTower(root, { s: 1, detail: 3 });
  const tris = built.meshes.reduce((a, m) => a + m.geometry.index.count / 3, 0);
  assert.ok(tris > 500 && tris < 4000, `low-poly triangle budget: ${tris}`);
  for (const m of built.meshes) {
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)));
  }
  for (const p of PRESET_NAMES) built.setPreset(p);
  built.update(0.5);
  built.dispose();
  assert.equal(root.children.length, 0);
});

// the far ring and Tokyo Tower take no scene fog (it would swallow them whole at any density): fog weather veils them
test("fogVeil: none without fog, growing with the level; the tower (further out) a little more than the ring", () => {
  for (const layer of ["ring", "tower"]) {
    assert.equal(fogVeil(layer, null), 0);
    assert.equal(fogVeil(layer, "nonsense"), 0);
    const [l, m, h] = ["light", "medium", "heavy"].map((x) => fogVeil(layer, x));
    assert.ok(0 < l && l < m && m < h && h < 1, `${layer}: ${l} ${m} ${h}`);
  }
  for (const x of ["light", "medium", "heavy"]) assert.ok(fogVeil("tower", x) > fogVeil("ring", x), x);
});

test("Tokyo Tower: setFog veils it and dims its night lights; clearing the fog brings them back", async () => {
  const T = await loadThree();
  stubDocument();
  const { buildTokyoTower } = await import("../renderer/themes/azabu/skyline.js");
  const built = buildTokyoTower(new T.Group(), { s: 1, detail: 3 });
  built.setPreset("night");
  const ops = () => built.lights.map((x) => x.mat.opacity);
  const clear = ops();
  built.setFog("heavy", 0x9ea7c2);
  assert.equal(built.veil.value, fogVeil("tower", "heavy"));
  ops().forEach((o, i) => assert.ok(o < clear[i] * 0.5, `light ${i} dims: ${o} vs ${clear[i]}`));
  built.setPreset("day"); built.setPreset("night");
  ops().forEach((o, i) => assert.ok(o < clear[i] * 0.5, "a preset change keeps the fog"));
  built.setFog(null);
  assert.equal(built.veil.value, 0);
  assert.deepEqual(ops(), clear);
  built.dispose();
});

test("far windows: share per preset, §11 shop timing for cycling windows, steady ones never change", () => {
  const n = 3000, bl = new WindowBlinker(n, { seed: 7 });
  bl.setShare(WINDOW_SHARE.night, { instant: true });
  const lit = bl.level.reduce((a, v) => a + v, 0) / n;
  assert.ok(Math.abs(lit - 0.72) < 0.03, `lit share ${lit}`);
  assert.ok([...bl.level].every((v) => v === 0 || v === 1));
  const steady = [...Array(n).keys()].filter((i) => bl.thr[i] < 0.72 && !bl.cyc[i]);
  const cyc = [...Array(n).keys()].filter((i) => bl.thr[i] < 0.72 && bl.cyc[i]);
  assert.ok(cyc.length / (steady.length + cyc.length) > 0.3 && cyc.length / (steady.length + cyc.length) < 0.4);
  // simulate 240 s: record on/off hold times and fade lengths of the cycling windows
  const dt = 0.05, last = new Map(), holds = { on: [], off: [] };
  const state = new Map(cyc.map((i) => [i, { on: bl.on[i], since: null, fadeStart: null }]));
  for (let t = 0; t < 240; t += dt) {
    bl.update(dt);
    for (const i of steady) assert.equal(bl.level[i], 1, "steady window changed");
    for (const i of cyc) {
      const st = state.get(i);
      if (bl.fading[i] && st.fadeStart == null) {
        if (st.since != null) holds[st.on ? "on" : "off"].push(t - st.since);
        st.fadeStart = t; st.on = bl.on[i];
      }
      if (!bl.fading[i] && st.fadeStart != null) {
        last.set(i, t - st.fadeStart);
        st.fadeStart = null; st.since = t;
      }
    }
  }
  for (const f of last.values()) assert.ok(Math.abs(f - SHOP_TIMING.fade) <= 2 * dt + 1e-9, `fade ${f}`);
  assert.ok(holds.on.length > 5 && holds.off.length > 5, "windows actually toggled");
  for (const h of holds.on) assert.ok(h >= SHOP_TIMING.on[0] - 2 * dt && h <= SHOP_TIMING.on[1] + 2 * dt, `on ${h}`);
  for (const h of holds.off) assert.ok(h >= SHOP_TIMING.off[0] - 2 * dt && h <= SHOP_TIMING.off[1] + 2 * dt, `off ${h}`);
  // daytime: everything fades out within one fade
  bl.setShare(WINDOW_SHARE.day);
  for (let t = 0; t <= SHOP_TIMING.fade + dt; t += dt) bl.update(dt);
  assert.ok([...bl.level].every((v) => v === 0));
});

// ---------------------------------------------------------------- three-backed: Batches + full build / dispose

test("Batches.dispose removes and frees every InstancedMesh it built", async () => {
  const T = await loadThree();
  const root = new T.Group(), p = new T.Group(); root.add(p); p.position.set(1, 0, 2);
  const b = new Batches();
  b.I("box", p, 0, 0.5, 0, 1, 1, 1, 0xff0000); b.I("cyl", p, 1, 0.5, 0, 1, 1, 1, 0x00ff00); b.I("box", p, 2, 0.5, 0, 1, 1, 1, 0x0000ff);
  const built = b.build(root);
  assert.equal(built.length, 2); assert.equal(root.children.length, 3);
  let freed = 0;
  for (const im of built) { im.geometry.addEventListener("dispose", () => freed++); im.material.addEventListener("dispose", () => freed++); }
  b.dispose();
  assert.equal(root.children.length, 1); assert.equal(freed, 4); assert.equal(b.built.length, 0);
});

test("buildFloor: 5 point lights, world-space interface; dispose frees everything; rebuild at 32×24", async () => {
  const T = await loadThree();
  stubDocument();
  const { buildFloor } = await import("../renderer/themes/azabu/floor.js");
  const scene = new T.Scene();
  const lights = new LightRegistry(), fader = new Fader();
  const weather = { name: "rainNight", roofs: [] };
  const ctx = { scene, lights, fader, weather, now: () => new Date(2026, 11, 4, 21, 30) };
  const before = { children: scene.children.length, mats: fader.mats.size, hide: fader.hide.size };

  const f = buildFloor(ctx, { w: 20, d: 20, center: { x: 1, z: -2 } });
  assert.equal(lights.pointCount, 5);
  assert.ok(lights.lamps.length >= 6, "5 lit amenities + the interior group");
  assert.ok(fader.mats.size > before.mats && fader.hide.size > before.hide);
  assert.equal(weather.roofs.length, 3);
  assert.deepEqual(f.freeRect, { name: "free", x0: -5.5, x1: 8.5, z0: -7.7, z1: 3.7, hubInside: true }, "world coordinates (centre offset)");
  assert.deepEqual(f.minFloor, MIN_FLOOR);
  assert.deepEqual(f.entrance, [-5.1, 5.85]);
  assert.equal(f.zoneRects.length, 4); assert.equal(f.doors.length, 2); assert.equal(f.floorY, 0);
  assert.ok(f.glassRain.active, "glass rain on rainNight");
  assert.ok(f.outdoor.rects.every((r) => r.x1 <= 1 - 10 - 0.3 + 1e-9 || r.z1 <= -2 - 10 - 0.3 + 1e-9), "outdoor band outside the glass");
  // every interior object stays ≤ 7 high
  f.group.updateMatrixWorld(true);
  const box = new T.Box3();
  for (const o of f.group.children) if (o.name !== "backdrop" && o.name !== "glass-rain" && !o.isSprite) { box.setFromObject(o); if (!box.isEmpty()) assert.ok(box.max.y <= 7 + 1e-6, `${o.type} ${box.max.y}`); }
  f.update(0.016, 1);
  f.setDoorOpen(0, true); for (let i = 0; i < 80; i++) f.update(0.016, 1 + i * 0.016);

  // collect every resource the build made, spy on dispose
  const geos = new Set(), mats = new Set(), texs = new Set();
  const added = scene.children.slice(before.children);
  for (const root of added) root.traverse((o) => {
    if (o.geometry && !o.isSprite) geos.add(o.geometry);
    for (const m of [o.material].flat()) if (m) { mats.add(m); for (const k of ["map", "alphaMap"]) if (m[k]) texs.add(m[k]); }
  });
  const { isSharedMaterial, isSharedTexture } = await import("../renderer/scene/style.js");
  const freed = new Set();
  for (const x of [...geos, ...mats, ...texs]) x.addEventListener("dispose", () => freed.add(x));
  f.dispose();
  assert.equal(scene.children.length, before.children, "scene back to how it was");
  assert.equal(lights.pointCount, 0); assert.equal(lights.lamps.length, 0);
  assert.equal(fader.mats.size, before.mats); assert.equal(fader.hide.size, before.hide);
  assert.equal(weather.roofs.length, 0);
  for (const g of geos) assert.ok(freed.has(g), "geometry not disposed");
  for (const m of mats) if (!isSharedMaterial(m)) assert.ok(freed.has(m), `material not disposed: ${m.type}`);
  for (const t of texs) if (!isSharedTexture(t)) assert.ok(freed.has(t), "texture not disposed");
  f.dispose();                                            // idempotent

  const g = buildFloor(ctx, { w: 32, d: 24, detail: 2 });
  assert.equal(lights.pointCount, 5);
  assert.deepEqual(g.freeRect, { name: "free", x0: -12.5, x1: 13.5, z0: -7.7, z1: 7.7, hubInside: true });
  g.dispose();
  assert.equal(lights.pointCount, 0);
  const tiny = buildFloor(ctx, { w: 10, d: 8, detail: 1 });   // clamped up to the minimum floor
  assert.equal(tiny.w, MIN_FLOOR.w); assert.equal(tiny.d, MIN_FLOOR.d);
  tiny.dispose();
});

// ---------------------------------------------------------------- swappable plots (setModSlot)

async function plotFloor(opts = {}) {
  const T = await loadThree();
  stubDocument();
  const { buildFloor } = await import("../renderer/themes/azabu/floor.js");
  const scene = new T.Scene();
  const lights = new LightRegistry(), fader = new Fader();
  const weather = { name: "clear", roofs: [] };
  const center = { x: 1, z: -2 };
  const f = buildFloor({ scene, lights, fader, weather, now: () => new Date(2026, 11, 4, 12, 0) }, { w: 20, d: 20, center, ...opts });
  return { T, f, scene, lights, weather, center };
}
const meshesOf = (root) => { const out = []; root.traverse((o) => { if (o.isMesh && !o.userData.outline) out.push(o); }); return out; };
const topOf = (T, m) => { m.updateWorldMatrix(true, false); return new T.Box3().setFromObject(m).max.y; };

test("setModSlot: near taken → tiles + empty group at the mod box centre; null → plants back", async () => {
  const { T, f, center } = await plotFloor();
  const P = planFloor(20, 20), box = modBox(P.plots.near, "near");
  const tall = () => meshesOf(f.group.getObjectByName("plot-near")).some((m) => topOf(T, m) > 1);
  assert.ok(tall(), "default content has plants");
  const np = P.plots.near;
  // pots and trunks stand inside the plot; leaves may lean out over the glass line as they always did on main (1.0 slack)
  for (const m of meshesOf(f.group.getObjectByName("plot-near"))) {
    m.updateWorldMatrix(true, false);
    const bb = new T.Box3().setFromObject(m), e = 1.0;
    assert.ok(bb.min.x >= np.x0 + center.x - e && bb.max.x <= np.x1 + center.x + e && bb.min.z >= np.z0 + center.z - e && bb.max.z <= np.z1 + center.z + e, `default content outside the plot: ${JSON.stringify([bb.min, bb.max])}`);
  }
  const g = f.setModSlot("near", { glass: true });
  assert.equal(f.modSlotGroup("near"), g);
  assert.equal(g.children.length, 0);
  g.updateWorldMatrix(true, false);
  const wp = new T.Vector3().setFromMatrixPosition(g.matrixWorld);
  assert.ok(Math.abs(wp.x - ((box.x0 + box.x1) / 2 + center.x)) < 1e-9 && Math.abs(wp.z - ((box.z0 + box.z1) / 2 + center.z)) < 1e-9 && Math.abs(wp.y - 0.012) < 1e-9, `${wp.x},${wp.y},${wp.z}`);
  assert.ok(Math.abs(g.rotation.y - Math.PI) < 1e-9, "turned half round: the model's +z (where people walk up) faces the office, -z");
  assert.ok(Math.abs(g.position.y - 0.012) < 1e-9, "stands on the tiles (1.2 cm), so flat things at y 0 are not buried in them");
  const ff = f.group.getObjectByName("front-fill");
  assert.ok(ff && ff.parent === f.group && meshesOf(ff).length > 0, "the planter and bench outside the plot stay when a mod takes it");
  const fb = new T.Box3().setFromObject(ff);
  assert.ok(fb.max.x <= P.plots.near.x0 + center.x + 1e-6, `and stand outside it (${fb.max.x - P.plots.near.x0 - center.x})`);
  const plot = f.group.getObjectByName("plot-near");
  const ms = meshesOf(plot);
  assert.ok(ms.length >= 1, "tiles");
  for (const m of ms) assert.ok(topOf(T, m) <= 0.02 + 1e-9, `mesh top ${topOf(T, m)}`);
  assert.equal(f.setModSlot("near", null), null);
  assert.equal(f.modSlotGroup("near"), null);
  assert.ok(meshesOf(f.group.getObjectByName("plot-near")).some((m) => topOf(T, m) > 1), "plants are back");
  f.dispose();
});

test("setModSlot: meeting taken keeps glass by default, glass:false removes it, point light count unchanged", async () => {
  const { T, f, lights, weather } = await plotFloor();
  const { glassMaterial } = await import("../renderer/scene/style.js");
  const gm = glassMaterial();
  const count = () => { let n = 0; f.group.traverse((o) => { if (o.isMesh && o.material === gm) n++; }); return n; };
  const c0 = count();
  assert.equal(lights.pointCount, 5); assert.equal(weather.roofs.length, 3);
  const g = f.setModSlot("meeting", { glass: true });
  assert.equal(g.children.length, 0);
  assert.equal(g.rotation.y, 0, "the meeting room's door is on +z: not turned");
  assert.ok(Math.abs(g.position.y - 0.012) < 1e-9, "stands on the tiles too");
  assert.equal(count(), c0, "glass kept");
  assert.equal(lights.pointCount, 5); assert.equal(weather.roofs.length, 3);
  const plot = f.group.getObjectByName("plot-meeting");
  for (const m of meshesOf(plot)) if (m.material !== gm && !(m.material.transparent)) assert.ok(topOf(T, m) <= 3.4, "no furniture over the frame");
  f.setModSlot("meeting", { glass: false });
  assert.ok(count() < c0 && count() > 0, `curtain wall glass stays: ${count()} of ${c0}`);
  assert.equal(lights.pointCount, 5); assert.equal(weather.roofs.length, 2);
  assert.equal(f.modSlotGroup("meeting"), g, "the mod's group survives a glass change");
  assert.equal(f.group.getObjectByName("ceil-meeting")?.parent ?? null, null, "ceiling gone");
  for (const m of meshesOf(f.group.getObjectByName("plot-meeting"))) assert.ok(topOf(T, m) <= 0.02 + 1e-9, "only tiles remain");
  f.setModSlot("meeting", null);
  assert.equal(count(), c0); assert.equal(weather.roofs.length, 3); assert.equal(lights.pointCount, 5);
  assert.ok(f.group.getObjectByName("ceil-meeting"));
  f.dispose();
});

test("setModSlot frees what it replaces and nothing the rest of the floor still uses", async () => {
  const { f, scene } = await plotFloor();
  const { isSharedMaterial, isSharedTexture } = await import("../renderer/scene/style.js");
  const resOf = (o, geos, mats, texs) => {
    if (o.geometry && !o.isSprite) geos.add(o.geometry);
    for (const m of [o.material].flat()) if (m && !isSharedMaterial(m)) { mats.add(m); for (const k of ["map", "alphaMap"]) if (m[k] && !isSharedTexture(m[k])) texs.add(m[k]); }
  };
  for (const which of ["near", "meeting"]) {
    const root = f.group.getObjectByName(`plot-${which}`);
    const geos = new Set(), mats = new Set(), texs = new Set();
    root.traverse((o) => resOf(o, geos, mats, texs));
    // everything outside this plot (leaf kit via the other plants, warm materials, the other plot)
    const og = new Set(), om = new Set(), ot = new Set();
    f.group.traverse((o) => { if (!root.getObjectById(o.id)) resOf(o, og, om, ot); });
    const ownGeos = [...geos].filter((x) => !og.has(x)), ownTexs = [...texs].filter((x) => !ot.has(x));
    const disposed = new Set();
    for (const x of [...geos, ...mats, ...texs, ...og, ...om, ...ot]) x.addEventListener("dispose", () => disposed.add(x));
    const batchesBefore = scene.children.filter((c) => c.isInstancedMesh).length;
    f.setModSlot(which, { glass: true });
    assert.ok(ownGeos.length > 0);
    for (const x of ownGeos) assert.ok(disposed.has(x), `${which}: own geometry not disposed`);
    for (const t of ownTexs) assert.ok(disposed.has(t), `${which}: own texture not disposed`);
    for (const x of [...og, ...om, ...ot]) assert.ok(!disposed.has(x), `${which}: freed a resource the floor still uses`);
    for (const x of geos) if (og.has(x)) assert.ok(!disposed.has(x), `${which}: freed a shared leaf geometry`);
    for (const m of mats) if (om.has(m)) assert.ok(!disposed.has(m), `${which}: freed a shared material`);
    assert.notEqual(f.group.getObjectByName(`plot-${which}`), root, "content replaced");
    assert.ok(scene.children.filter((c) => c.isInstancedMesh).length <= batchesBefore, "instanced parts freed");
  }
  f.dispose();
});
