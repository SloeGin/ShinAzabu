// F4 zones layout (pure plan) + desk-pod zones build/dispose under node (vendored three.js + a canvas stub).
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  plan, layoutKey, machineList, floorWorld, assignSeats, lanesFor, place, hash32, zoneColor, seatColor,
  FLOOR_STEPS, FLOOR_CAP, POD, ZONE_PALETTE, podLen, SIGN_YAW, planInputsKey, RETIRE, terminalMembers,
} from "./with-azabu.js";
import { planFloor, MIN_FLOOR, FLOOR } from "../renderer/themes/azabu/floorplan.js";
import { LightRegistry, Fader } from "../renderer/scene/style.js";

// ---------------------------------------------------------------- fixtures
const rooms = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, machine: null, name: `space-${i}`, online: true, ...extra }));
function people(counts, { states = ["working", "idle", "blocked", "done"] } = {}) {
  const out = []; let k = 0;
  counts.forEach((c, i) => { for (let j = 0; j < c; j++) { out.push({ address: `t${k}`, room: `r${i}`, state: states[k % states.length], parent: null }); k++; } });
  return out;
}
const BUSY = [4, 3, 2, 2, 1, 1, 1, 1];          // 15 agents across 8 zones
const EPS = 1e-6;
const inRect = (x0, x1, z0, z1, r) => x0 >= r.x0 - EPS && x1 <= r.x1 + EPS && z0 >= r.z0 - EPS && z1 <= r.z1 + EPS;
const gapOf = (a, b) => Math.hypot(Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1)), Math.max(0, Math.max(a.z0, b.z0) - Math.min(a.z1, b.z1)));

/** Every desk, chair, rug and sign lies inside its zone rect, every zone inside one zoneRect and the floor; zones keep an aisle apart. */
function assertInside(p) {
  const S = p.pod, half = { x: p.floor.w / 2, z: p.floor.d / 2 };
  const floor = { x0: p.center.x - half.x, x1: p.center.x + half.x, z0: p.center.z - half.z, z1: p.center.z + half.z };
  const ids = Object.keys(p.zones);
  const np = planFloor(p.floor.w, p.floor.d).plots.near;
  const near = { x0: np.x0 + p.center.x, x1: np.x1 + p.center.x, z0: np.z0 + p.center.z, z1: np.z1 + p.center.z };
  for (const id of ids) {
    const z = p.zones[id], r = z.rect;
    assert.ok(gapOf(r, near) >= FLOOR.aisle - EPS, `${id} only ${gapOf(r, near)} from the near plot`);
    assert.ok(inRect(r.x0, r.x1, r.z0, r.z1, floor), `${id} outside the floor`);
    assert.ok(p.zoneRects.some((zr) => inRect(r.x0, r.x1, r.z0, r.z1, zr)), `${id} not inside a zoneRect: ${JSON.stringify(r)}`);
    assert.ok(gapOf(r, p.hub) >= 0.3 - EPS, `${id} too close to the hub`);
    const [hw, hd] = z.axis === "z" ? [S.deskD / 2, S.deskW / 2] : [S.deskW / 2, S.deskD / 2];
    for (const dk of z.deskList) {
      assert.ok(inRect(dk.pos[0] - hw, dk.pos[0] + hw, dk.pos[1] - hd, dk.pos[1] + hd, r), `${id} desk ${dk.slot} outside its rug`);
      assert.ok(inRect(dk.chair[0] - 0.3, dk.chair[0] + 0.3, dk.chair[1] - 0.3, dk.chair[1] + 0.3, r), `${id} chair ${dk.slot} outside its rug`);
    }
    const sr = 0.37;   // sign base 0.84 × 0.2 turned 45°: half extent ≤ 0.37
    assert.ok(inRect(z.sign.pos[0] - sr, z.sign.pos[0] + sr, z.sign.pos[1] - sr, z.sign.pos[1] + sr, r), `${id} sign outside its rug`);
    assert.equal(z.sign.facing, SIGN_YAW);
  }
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const g = gapOf(p.zones[ids[i]].rect, p.zones[ids[j]].rect);
    assert.ok(g >= S.aisle - 1e-3, `${ids[i]} and ${ids[j]} only ${g} apart (aisle ${S.aisle})`);
  }
  for (const [a, s] of Object.entries(p.seats)) {
    const dk = p.zones[s.zone].deskList[s.slot];
    assert.equal(dk.occupant, a); assert.deepEqual(s.pos, dk.chair); assert.deepEqual(s.desk, dk.pos);
  }
}

/** 0.1 grid flood fill from the entrance; amenities, columns, the hub and every desk / sign / corner prop block. */
function reachable(p) {
  const P = planFloor(p.floor.w, p.floor.d), cx = p.center.x, cz = p.center.z, S = p.pod;
  const step = 0.1, nx = Math.round(p.floor.w / step), nz = Math.round(p.floor.d / step);
  const x0 = cx - p.floor.w / 2, z0 = cz - p.floor.d / 2, pad = 0.15;
  const blocked = new Uint8Array(nx * nz);
  const block = (a0, a1, b0, b1) => {
    for (let i = Math.max(0, Math.floor((a0 - pad - x0) / step)); i < Math.min(nx, Math.ceil((a1 + pad - x0) / step)); i++)
      for (let j = Math.max(0, Math.floor((b0 - pad - z0) / step)); j < Math.min(nz, Math.ceil((b1 + pad - z0) / step)); j++) blocked[i * nz + j] = 1;
  };
  for (const r of [...P.amenities, ...P.columns, P.hub]) block(r.x0 + cx, r.x1 + cx, r.z0 + cz, r.z1 + cz);
  for (const z of Object.values(p.zones)) {
    const [hw, hd] = z.axis === "z" ? [S.deskD / 2, S.deskW / 2] : [S.deskW / 2, S.deskD / 2];
    for (const dk of z.deskList) block(dk.pos[0] - hw, dk.pos[0] + hw, dk.pos[1] - hd, dk.pos[1] + hd);
    block(z.sign.pos[0] - 0.37, z.sign.pos[0] + 0.37, z.sign.pos[1] - 0.37, z.sign.pos[1] + 0.37);
  }
  const cell = ([x, z]) => [Math.floor((x - x0) / step), Math.floor((z - z0) / step)];
  const seen = new Uint8Array(nx * nz), [ei, ej] = cell(p.entrance), q = [[ei, ej]];
  assert.ok(!blocked[ei * nz + ej], "entrance blocked");
  seen[ei * nz + ej] = 1;
  while (q.length) {
    const [i, j] = q.pop();
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (a < 0 || b < 0 || a >= nx || b >= nz || seen[a * nz + b] || blocked[a * nz + b]) continue;
      seen[a * nz + b] = 1; q.push([a, b]);
    }
  }
  return (pt) => { const [i, j] = cell(pt); return !!seen[i * nz + j]; };
}

// ---------------------------------------------------------------- pure plan

test("plan: empty world → 20×20 floor, entrance and zone areas of that floor", () => {
  const p = plan([], []);
  assert.deepEqual([p.floor.w, p.floor.d], [20, 20]);
  const P = planFloor(20, 20);
  assert.deepEqual(p.entrance, P.entrance);
  assert.equal(p.zoneRects.length, 4);
  assert.deepEqual(p.zones, {}); assert.deepEqual(p.seats, {});
  assert.ok(FLOOR_STEPS.every((s) => s.w >= MIN_FLOOR.w && s.d >= MIN_FLOOR.d));
  assert.deepEqual(FLOOR_CAP, { w: 40, d: 30 });
});

test("plan is pure and deterministic (same input → same output; input not mutated)", () => {
  const rs = rooms(8), ps = people(BUSY);
  const snap = JSON.stringify([rs, ps]);
  const a = plan(rs, ps), b = plan(rs, ps);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify([rs, ps]), snap);
  assert.deepEqual(plan(rs, ps, a), plan(rs, ps, a));
});

test("15 agents across 8 zones: inside bounds, no overlaps, every seat reachable from the entrance", () => {
  const p = plan(rooms(8), people(BUSY));
  assert.equal(Object.keys(p.zones).length, 8);
  assert.equal(Object.keys(p.seats).length, 15);
  assert.equal(p.pages, 1); assert.deepEqual(p.overflow, []);
  assertInside(p);
  const ok = reachable(p);
  for (const [a, s] of Object.entries(p.seats)) assert.ok(ok(s.pos), `seat of ${a} not reachable`);
  // left / right first: the first two zones flank the hub, front / back only once those are busier
  assert.match(p.zones.r0.lane, /^left/); assert.match(p.zones.r1.lane, /^right/);
});

test("growth: more zones grow the floor in steps; the cap compresses, then paginates — always inside bounds", () => {
  const p14 = plan(rooms(14), people(Array(14).fill(2)));
  assert.ok(p14.floor.w > 20, `14 zones need a bigger floor, got ${p14.floor.w}×${p14.floor.d}`);
  assert.ok(FLOOR_STEPS.some((s) => s.w === p14.floor.w && s.d === p14.floor.d));
  assert.equal(p14.floor.compress, false); assertInside(p14);
  const ok = reachable(p14);
  for (const s of Object.values(p14.seats)) assert.ok(ok(s.pos));

  const p40 = plan(rooms(40), people(Array(40).fill(3)));
  assert.deepEqual([p40.floor.w, p40.floor.d], [40, 30]);
  assert.equal(p40.floor.compress, true, "past the cap the pods compress");
  assert.deepEqual(p40.pod, POD.compact);
  assertInside(p40);

  const p90 = plan(rooms(90), people(Array(90).fill(3)));
  assert.ok(p90.pages > 1, "past the cap and compressed: paginate");
  const all = new Set();
  for (let pg = 0; pg < p90.pages; pg++) {
    const q = plan(rooms(90), people(Array(90).fill(3)), null, { page: pg });
    assert.equal(q.page, pg); assertInside(q);
    for (const id of Object.keys(q.zones)) { assert.ok(!all.has(id), `${id} on two pages`); all.add(id); }
  }
  assert.equal(all.size, 90, "every zone is on exactly one page");
});

test("2 → 4 desks: pods grow by a pair; shrink only when two columns are spare", () => {
  const rs = rooms(1);
  let p = plan(rs, people([1]));
  assert.equal(p.zones.r0.desks, 2);
  p = plan(rs, people([2]), p); assert.equal(p.zones.r0.desks, 2);
  p = plan(rs, people([3]), p); assert.equal(p.zones.r0.desks, 4);
  p = plan(rs, people([4]), p); assert.equal(p.zones.r0.desks, 4);
  assert.equal(p.zones.r0.deskList.length, 4); assert.equal(p.zones.r0.cols, 2);
  p = plan(rs, people([5]), p); assert.equal(p.zones.r0.desks, 6);
  p = plan(rs, people([4]), p); assert.equal(p.zones.r0.desks, 6, "one spare column: keep (hysteresis)");
  p = plan(rs, people([1]), p, { now: 0 });
  assert.equal(p.zones.r0.desks, 6, "people who just left keep their desks reserved (retired memory)");
  p = plan(rs, people([1]), p, { now: RETIRE.ttlMs + 1 }); assert.ok(p.zones.r0.desks <= 4, "two spare columns once they expire: shrink");
  assert.equal(plan(rooms(1), []).zones.r0.desks, 2, "an empty space still has its pod");
});

test("stable seats: people keep zone, slot and position when others come and go", () => {
  const rs = rooms(5), ps = people([2, 2, 1, 1, 1]);
  const p1 = plan(rs, ps);
  // one more person in r0, a new person elsewhere, and t4 leaves
  const ps2 = [...ps.filter((x) => x.address !== "t4"), { address: "n1", room: "r0", state: "working" }, { address: "n2", room: "r2", state: "idle" }];
  const p2 = plan(rs, ps2, p1);
  assert.deepEqual([p2.floor.w, p2.floor.d], [p1.floor.w, p1.floor.d]);
  for (const x of ps2) {
    const a = p1.seats[x.address];
    if (!a) continue;
    const b = p2.seats[x.address];
    assert.equal(b.zone, a.zone); assert.equal(b.slot, a.slot);
    if (p2.zones[a.zone].desks === p1.zones[a.zone].desks) assert.deepEqual(b.pos, a.pos, `${x.address} moved`);
  }
  // zones whose pod did not grow keep their exact rect
  for (const id of ["r1", "r2", "r3", "r4"]) if (p2.zones[id].desks === p1.zones[id].desks) assert.deepEqual(p2.zones[id].rect, p1.zones[id].rect);
  // a new space appears: every existing zone keeps its rect, every existing person keeps the seat
  const rs3 = [...rs, { id: "r5", name: "new" }];
  const p3 = plan(rs3, ps2, p2);
  for (const id of Object.keys(p2.zones)) assert.deepEqual(p3.zones[id].rect, p2.zones[id].rect, `${id} moved when r5 arrived`);
  for (const [a, s] of Object.entries(p2.seats)) assert.deepEqual(p3.seats[a], s);
  // a space closes: the others stay put
  const p4 = plan(rs3.filter((r) => r.id !== "r1"), ps2.filter((x) => x.room !== "r1"), p3);
  for (const id of ["r0", "r2", "r3", "r4", "r5"]) assert.deepEqual(p4.zones[id].rect, p3.zones[id].rect);
  assert.ok(!p4.zones.r1);
  // the person who left frees the desk: the desk (chair, laptop) stays, unoccupied
  assert.equal(p2.zones.r2.deskList.length, p1.zones.r2.deskList.length);
  assert.ok(!p2.seats.t4);
});

test("sub-agent sits next to its parent's desk", () => {
  const rs = rooms(2);
  const ps = [
    { address: "a", room: "r0", state: "working" }, { address: "b", room: "r0", state: "idle" },
    { address: "c", room: "r0", state: "working" },
    { address: "a.1", room: "r0", state: "working", parent: "a" },
    { address: "c.1", room: "r0", state: "working", parent: "c" },
    { address: "x", room: "r1", state: "working" }, { address: "x.1", room: "r1", state: "working", parent: "x" },
  ];
  const p = plan(rs, ps);
  const rc = (s) => ({ col: Math.floor(s / 2), row: s % 2 });
  for (const [kid, par] of [["a.1", "a"], ["c.1", "c"], ["x.1", "x"]]) {
    const k = p.seats[kid], q = p.seats[par];
    assert.equal(k.zone, q.zone);
    const A = rc(k.slot), B = rc(q.slot);
    const next = (A.row === B.row && Math.abs(A.col - B.col) === 1) || (A.col === B.col && A.row !== B.row);
    assert.ok(next, `${kid} (slot ${k.slot}) not next to ${par} (slot ${q.slot})`);
    assert.ok(Math.hypot(k.pos[0] - q.pos[0], k.pos[1] - q.pos[1]) <= POD.normal.deskW + 2 * (POD.normal.deskD + POD.normal.chairOff) + 1e-6);
  }
  // a parent arriving after the child still works (child first in the list)
  const p2 = plan(rooms(1), [{ address: "z.1", room: "r0", parent: "z" }, { address: "q", room: "r0" }, { address: "z", room: "r0" }]);
  const A = rc(p2.seats["z.1"].slot), B = rc(p2.seats.z.slot);
  assert.ok((A.row === B.row && Math.abs(A.col - B.col) === 1) || A.col === B.col);
  // seat assignment is geometry-free and deterministic
  const s = assignSeats("r0", [{ address: "p" }, { address: "p.1", parent: "p" }], null, null);
  assert.equal(s.desks, 2); assert.equal(s.slots.get("p"), 0); assert.equal(s.slots.get("p.1"), 1, "across the divider");
});

test("offline rooms stay (dimmed), also when their machine is disconnected", () => {
  const rs = [{ id: "a", name: "up" }, { id: "b", name: "down", online: false }];
  const p = plan(rs, [{ address: "t1", room: "a" }]);
  assert.ok(p.zones.b, "offline zone kept");
  assert.equal(p.zones.b.online, false); assert.equal(p.zones.a.online, true);
  // the offline room keeps its place while it is offline and when it comes back
  const p2 = plan([rs[0], { ...rs[1], online: true }], [{ address: "t1", room: "a" }], p);
  assert.deepEqual(p2.zones.b.rect, p.zones.b.rect);
  // floorWorld: rooms of a machine that is not connected count as offline
  const world = {
    rooms: [{ id: "vps/r", machine: "vps", name: "x", online: true }, { id: "l", machine: null, name: "y" }],
    people: [{ address: "vps/t1", room: "vps/r" }, { address: "t2", room: "l" }],
    machines: [{ name: "vps", state: "disconnected" }],
  };
  const fw = floorWorld(world, "vps");
  assert.equal(fw.rooms.length, 1); assert.equal(fw.rooms[0].online, false);
  assert.deepEqual(fw.people.map((x) => x.address), ["vps/t1"]);
  assert.equal(plan(fw.rooms, fw.people).zones["vps/r"].online, false);
});

test("zone and seat colours are deterministic hashes (Prompt v4 candy palette)", () => {
  assert.equal(hash32("abc"), hash32("abc")); assert.notEqual(hash32("abc"), hash32("abd"));
  assert.equal(hash32(""), 0x811c9dc5);
  const p1 = plan(rooms(8), people(BUSY)), p2 = plan([...rooms(8)].reverse(), people(BUSY).reverse());
  for (const id of Object.keys(p1.zones)) {
    assert.equal(p1.zones[id].color, p2.zones[id].color, "colour independent of order");
    assert.equal(p1.zones[id].color, zoneColor(id).sign); assert.equal(p1.zones[id].rug, zoneColor(id).rug);
    assert.ok(ZONE_PALETTE.some((c) => c.sign === p1.zones[id].color));
  }
  for (const [a, s] of Object.entries(p1.seats)) { assert.equal(s.color, p2.seats[a].color); assert.equal(s.color, seatColor(a)); }
  // a known value pins the hash (changing it would recolour everyone's office)
  assert.equal(zoneColor("sp8b54bcc8cf9f9b80031b0e06fc55fbdf").name, ZONE_PALETTE[hash32("sp8b54bcc8cf9f9b80031b0e06fc55fbdf") % 8].name);
  assert.ok(ZONE_PALETTE.every((c) => c.rug < 0xd9d2c4 && c.chair < c.rug), "rugs stay below the light-wall cap");
});

test("floor-size hysteresis: grow at once, shrink only when two steps smaller fits, no thrash", () => {
  const counts = (n) => Array(n).fill(2);
  // find the zone count where the floor first grows
  let n = 1; while (plan(rooms(n), people(counts(n))).floor.step === 0) n++;
  const big = plan(rooms(n), people(counts(n)));
  assert.equal(big.floor.step, 1, "grows by one step");
  // oscillating around the threshold keeps the bigger floor
  let p = big;
  for (let i = 0; i < 6; i++) {
    const k = i % 2 ? n : n - 1;
    p = plan(rooms(k), people(counts(k)), p);
    assert.equal(p.floor.step, 1, `thrash at ${k} zones`);
  }
  // only when the zones fit two steps smaller does it shrink, and then to one step above need
  let m = n; while (plan(rooms(m), people(counts(m))).floor.step < 3) m++;
  const huge = plan(rooms(m), people(counts(m)));
  const back = plan(rooms(2), people(counts(2)), huge);
  assert.equal(back.floor.step, 1, "shrinks, keeping one step of slack");
  assert.equal(plan(rooms(2), people(counts(2)), back).floor.step, 1, "then stays");
  // a fresh plan with a --floor minimum never goes below it
  const pf = plan(rooms(1), [], null, { minFloor: { w: 32, d: 24 } });
  assert.deepEqual([pf.floor.w, pf.floor.d], [32, 24]);
});

test("lanes and placement: left/right lanes interleave, inner lane first; compact packs from the lane start", () => {
  const lanes = lanesFor(planFloor(28, 24), POD.normal);
  assert.deepEqual(lanes.slice(0, 4).map((l) => l.id), ["left0", "right0", "left1", "right1"]);
  const left0 = lanes.find((l) => l.id === "left0"), left1 = lanes.find((l) => l.id === "left1");
  assert.ok(left0.c0 > left1.c0, "left0 is the lane nearest the hub");
  const reqs = [{ id: "a", len: podLen(1, POD.normal) }, { id: "b", len: podLen(1, POD.normal) }];
  const c = place(reqs, lanes, POD.normal, "compact");
  assert.equal(c.at.a.lane, "left0"); assert.equal(c.at.a.u, left0.a0);
  assert.equal(c.at.b.u, +(left0.a0 + reqs[0].len + POD.normal.aisle).toFixed(3));
});

test("layoutKey changes with geometry, not with people states", () => {
  const rs = rooms(3), ps = people([2, 1, 1]);
  const a = plan(rs, ps);
  const b = plan(rs, ps.map((x) => ({ ...x, state: "blocked" })), a);
  assert.equal(layoutKey(a), layoutKey(b));
  const c = plan(rs, [...ps, { address: "z1", room: "r1" }, { address: "z2", room: "r1" }], a);
  assert.notEqual(layoutKey(a), layoutKey(c), "a pod that grows rebuilds");
  // fix round 1: online/offline is state (dimming via zones.setState), not geometry
  assert.equal(layoutKey(a), layoutKey(plan([{ ...rs[0], online: false }, rs[1], rs[2]], ps, a)));
});

test("machineList: local first, then machines by name (temporary ones left out)", () => {
  const w = { machines: [{ name: "zeta" }, { name: "alpha" }, { name: "tmp", temporary: true }], rooms: [{ id: "x/1", machine: "mid" }] };
  assert.deepEqual(machineList(w), [null, "alpha", "mid", "zeta"]);
  assert.deepEqual(machineList({}), [null]);
});

test("fixture world: one floor per machine, seats for every person", async () => {
  const w = JSON.parse(await readFile(new URL("./fixtures/world.json", import.meta.url), "utf8"));
  for (const m of machineList(w)) {
    const { rooms: rs, people: ps } = floorWorld(w, m);
    const p = plan(rs, ps);
    assert.equal(Object.keys(p.zones).length, rs.length);
    for (const x of ps) assert.ok(p.seats[x.address], `${x.address} has no seat`);
    assertInside(p);
  }
});

// ---------------------------------------------------------------- three-backed: build → dispose → rebuild

async function loadThree() {
  if (globalThis.THREE) return globalThis.THREE;
  const code = await readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8");
  new Function("window", "self", code + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
  return globalThis.THREE;
}
function stubDocument() {
  if (globalThis.document) return;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : k === "createLinearGradient" || k === "createRadialGradient" ? () => grad
      : k === "measureText" ? (s) => ({ width: String(s).length * 30 }) : () => {}),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
}

test("buildZones: no point lights, one lamp per desk + one per zone; dispose frees everything; rebuild; seat anchors", async () => {
  const T = await loadThree();
  stubDocument();
  const { buildZones, isZoneShared, SEAT_Y, screenFor, screens } = await import("../renderer/themes/azabu/zones.js");
  const { isSharedMaterial, isSharedTexture } = await import("../renderer/scene/style.js");
  const scene = new T.Scene(), lights = new LightRegistry({ random: () => 0.5 });
  const ctx = { scene, lights, fader: new Fader() };
  const ps = people(BUSY), p = plan(rooms(8), ps);
  const before = scene.children.length;

  const z = buildZones(ctx, p, { detail: 3 });
  const nDesks = Object.values(p.zones).reduce((s, x) => s + x.desks, 0);
  assert.equal(z.desks, nDesks);
  assert.equal(lights.pointCount, 0, "desk lamps are glow sprites + pools, no point lights");
  assert.equal(lights.lamps.length, nDesks + 8);
  z.setState(p, ps);
  assert.equal(lights.lamps.filter((l) => l.on).length, 15 + 8, "lamps on at every occupied desk and zone");
  for (let i = 0; i < 60; i++) z.update(1 / 60, i / 60);
  // seat anchor in world space
  const a = z.seatAnchor("t0");
  assert.ok(a.position.isVector3);
  assert.deepEqual([a.position.x, a.position.y, a.position.z], [p.seats.t0.pos[0], SEAT_Y, p.seats.t0.pos[1]]);
  assert.equal(a.facing, p.seats.t0.facing); assert.equal(a.zone, p.seats.t0.zone);
  assert.equal(z.seatAnchor("nobody"), null);
  // static: nothing in the layer updates its matrix every frame; instanced parts are batched
  z.group.traverse((o) => assert.equal(o.matrixAutoUpdate, false));
  const instanced = []; z.group.traverse((o) => { if (o.isInstancedMesh) instanced.push(o); });
  assert.ok(instanced.length <= 12 * 8, `${instanced.length} instanced meshes`);
  for (const u of z.units.values()) { let n = 0; u.group.traverse((o) => { if (o.isInstancedMesh) n++; }); assert.ok(n <= 12, `zone ${u.id}: ${n} instanced meshes`); }
  assert.ok(instanced.reduce((s, m) => s + m.count, 0) > 15 * 20, "hundreds of parts in a handful of draw calls");
  // monitor states: shared materials
  assert.equal(screenFor("working", "t0"), screenFor("working", "t0"));
  assert.equal(screenFor("idle", "t0"), screens().idle, "an assigned idle seat shows the still desktop");
  assert.notEqual(screens().idle, screens().off, "a vacant desk stays dark");
  assert.notEqual(screenFor("blocked", "x"), screenFor("done", "x"));

  // a person leaves: their lamp goes off, the desk stays
  const fewer = ps.filter((x) => x.address !== "t0");
  const p2 = plan(rooms(8), fewer, p);
  assert.equal(layoutKey(p2), layoutKey(p));
  const signTex = []; z.group.traverse((o) => { if (o.renderOrder === 3 && o.material?.map) signTex.push(o.material.map); });
  const v0 = signTex.map((t) => t.version), nTex = new Set(signTex).size;
  z.setState(p2, fewer);
  assert.equal(lights.lamps.filter((l) => l.on).length, 14 + 8);
  const sv = new Set(signTex); let bumped = 0; signTex.forEach((t, i) => { if (t.version !== v0[i]) bumped++; });
  assert.equal(bumped, 2, "only the left zone's sign (both faces, one texture) is redrawn in place");
  assert.equal(sv.size, nTex);
  assert.equal(z.desks, nDesks);

  // dispose frees geometries, materials and textures (except the shared caches), lamps and the group
  const geos = new Set(), mats = new Set(), texs = new Set();
  z.group.traverse((o) => {
    if (o.geometry && !o.isSprite) geos.add(o.geometry);
    for (const m of [o.material].flat()) if (m) { mats.add(m); for (const k of ["map", "emissiveMap", "alphaMap"]) if (m[k]) texs.add(m[k]); }
  });
  const freed = new Set();
  for (const x of [...geos, ...mats, ...texs]) x.addEventListener("dispose", () => freed.add(x));
  z.dispose();
  assert.equal(scene.children.length, before);
  assert.equal(lights.lamps.length, 0); assert.equal(lights.pointCount, 0);
  for (const g of geos) assert.ok(freed.has(g), "geometry not disposed");
  for (const m of mats) if (!isSharedMaterial(m) && !isZoneShared(m)) assert.ok(freed.has(m), `material not disposed: ${m.type}`);
  for (const t of texs) if (!isSharedTexture(t) && !isZoneShared(t)) assert.ok(freed.has(t), "texture not disposed");
  z.dispose();                                              // idempotent

  // rebuild (backend restart: a different world) — only the new zones' lamps are registered
  const p3 = plan(rooms(3), people([1, 0, 2]));
  const z3 = buildZones(ctx, p3, { detail: 2 });
  assert.equal(lights.lamps.length, Object.values(p3.zones).reduce((s, x) => s + x.desks, 0) + 3);
  z3.setState(p3, people([1, 0, 2]));
  z3.dispose();
  assert.equal(lights.lamps.length, 0); assert.equal(scene.children.length, before);

  // many build/dispose cycles do not accumulate anything in the scene or the registry
  for (let i = 0; i < 5; i++) { const zz = buildZones(ctx, i % 2 ? p : p3, { detail: 1 + (i % 3) }); zz.setState(i % 2 ? p : p3, ps); zz.dispose(); }
  assert.equal(lights.lamps.length, 0); assert.equal(scene.children.length, before);
});

test("buildZones + floor together: the zones never touch the frozen floor group; point budget unchanged", async () => {
  const T = await loadThree();
  stubDocument();
  const { buildFloor } = await import("../renderer/themes/azabu/floor.js");
  const { buildZones } = await import("../renderer/themes/azabu/zones.js");
  const scene = new T.Scene(), lights = new LightRegistry(), fader = new Fader();
  const ctx = { scene, lights, fader, weather: { name: "night", roofs: [] }, now: () => new Date(2026, 11, 4, 21, 30) };
  const p = plan(rooms(14), people(Array(14).fill(2)));
  const f = buildFloor(ctx, { w: p.floor.w, d: p.floor.d });
  assert.deepEqual(f.entrance, p.entrance, "plan entrance = built floor entrance");
  assert.deepEqual(f.zoneRects.map((r) => [r.x0, r.x1, r.z0, r.z1]), p.zoneRects.map((r) => [r.x0, r.x1, r.z0, r.z1]));
  const floorKids = f.group.children.length;
  const z = buildZones(ctx, p);
  assert.notEqual(z.group.parent, f.group); assert.equal(z.group.parent, scene);
  assert.equal(f.group.children.length, floorKids);
  assert.equal(lights.pointCount, 5, "F3's 5 point lights, F4 adds none");
  z.dispose(); f.dispose();
  assert.equal(lights.lamps.length, 0);
});

// ---------------------------------------------------------------- fix round 1

test("retired memory: a room that disappears and reappears comes back to the same place, its people to the same seats", () => {
  const rs = rooms(5), ps = people([2, 3, 1, 2, 1]);
  const p1 = plan(rs, ps, null, { now: 1000 });
  // partial world after a reconnect: r1 and its people are missing for a moment
  const p2 = plan(rs.filter((r) => r.id !== "r1"), ps.filter((x) => x.room !== "r1"), p1, { now: 2000 });
  assert.ok(!p2.zones.r1);
  assert.ok(p2.retired.rooms.r1, "r1 remembered");
  for (const x of ps.filter((y) => y.room === "r1")) assert.deepEqual(p2.retired.seats[x.address], { zone: "r1", slot: p1.seats[x.address].slot, t: 2000, gen: p2.gen });
  // a new space arrives meanwhile, then r1 comes back
  const p3 = plan([...rs.filter((r) => r.id !== "r1"), { id: "r9", name: "new" }], ps.filter((x) => x.room !== "r1"), p2, { now: 3000 });
  const p4 = plan([...rs, { id: "r9", name: "new" }], ps, p3, { now: 4000 });
  assert.deepEqual(p4.zones.r1.rect, p1.zones.r1.rect, "r1 back in the same place");
  for (const x of ps) assert.deepEqual(p4.seats[x.address].pos, p1.seats[x.address].pos, `${x.address} moved`);
  assert.ok(!p4.retired.rooms.r1, "no longer retired once back");
  assert.ok(!Object.keys(p4.retired.seats).length);
  assertInside(p4);
});

test("retired memory: a person who disappears and reappears gets the same seat, even if others came meanwhile", () => {
  const rs = rooms(1), ps = [{ address: "a", room: "r0" }, { address: "b", room: "r0" }, { address: "c", room: "r0" }];
  const p1 = plan(rs, ps);
  const bSeat = p1.seats.b;
  const p2 = plan(rs, ps.filter((x) => x.address !== "b"), p1);
  assert.ok(!p2.seats.b);
  const p3 = plan(rs, [...ps.filter((x) => x.address !== "b"), { address: "d", room: "r0" }], p2);   // d arrives first
  assert.notEqual(p3.seats.d.slot, bSeat.slot, "b's desk is kept free while b is retired");
  const p4 = plan(rs, [...ps, { address: "d", room: "r0" }], p3);
  assert.deepEqual(p4.seats.b, bSeat, "b back at the same desk");
  for (const a of ["a", "c", "d"]) assert.equal(p4.seats[a].slot, p3.seats[a].slot);
});

test("retired memory is bounded: TTL with opts.now, LRU caps, and plan stays pure", () => {
  const rs = rooms(2), ps = people([1, 1]);
  const p1 = plan(rs, ps, null, { now: 0 });
  const p2 = plan(rs.slice(0, 1), ps.slice(0, 1), p1, { now: 1000 });
  assert.ok(p2.retired.rooms.r1 && p2.retired.seats.t1);
  const keep = plan(rs.slice(0, 1), ps.slice(0, 1), p2, { now: 1000 + RETIRE.ttlMs - 1 });
  assert.ok(keep.retired.rooms.r1, "inside the TTL");
  const gone = plan(rs.slice(0, 1), ps.slice(0, 1), keep, { now: 1000 + RETIRE.ttlMs + 1 });
  assert.ok(!gone.retired.rooms.r1 && !gone.retired.seats.t1, "past the TTL");
  // after expiry the room comes back as new (allowed to move)
  assert.ok(plan(rs, ps, gone, { now: 1000 + RETIRE.ttlMs + 2 }).zones.r1);
  // LRU caps
  let p = plan(rooms(RETIRE.rooms + 10), []);
  p = plan([], [], p);
  assert.equal(Object.keys(p.retired.rooms).length, RETIRE.rooms);
  const many = Object.fromEntries(Array.from({ length: RETIRE.seats + 44 }, (_, i) => [`s${i}`, { zone: "gone", slot: 0, t: null, gen: i }]));
  const q = plan(rooms(1), [], { gen: 400, retired: { rooms: {}, seats: many } });
  assert.equal(Object.keys(q.retired.seats).length, RETIRE.seats);
  assert.ok(q.retired.seats[`s${RETIRE.seats + 43}`] && !q.retired.seats.s0, "the most recent entries are kept");
  // pure: same inputs (including now) → same output
  assert.deepEqual(plan(rs.slice(0, 1), ps.slice(0, 1), p1, { now: 1000 }), p2);
});

test("remote addresses: vps/t7 with parent vps/t3 sits next to its parent", () => {
  const rs = [{ id: "vps/sp1", machine: "vps", name: "remote" }];
  const ps = [
    { address: "vps/t1", room: "vps/sp1" }, { address: "vps/t3", room: "vps/sp1" }, { address: "vps/t5", room: "vps/sp1" },
    { address: "vps/t7", room: "vps/sp1", parent: "vps/t3" },
  ];
  const p = plan(rs, ps);
  const rc = (s) => ({ col: Math.floor(s / 2), row: s % 2 });
  const A = rc(p.seats["vps/t7"].slot), B = rc(p.seats["vps/t3"].slot);
  assert.ok((A.row === B.row && Math.abs(A.col - B.col) === 1) || (A.col === B.col && A.row !== B.row), JSON.stringify([A, B]));
});

test("Floors: a state-only patch replans nothing; layout inputs replan only that machine", async () => {
  const { Floors } = await import("../renderer/floors.js");
  const applied = [];
  const office = { applyPlan: (p, people, o) => { applied.push({ p, n: people.length, o }); return { built: [], removed: [] }; } };
  const f = new Floors({ office, host: null });
  const w = {
    rooms: [{ id: "a", name: "a" }, { id: "vps/b", machine: "vps", name: "b" }],
    people: [{ address: "t1", room: "a", state: "working" }, { address: "vps/t2", room: "vps/b", state: "idle" }],
    machines: [{ name: "vps", state: "connected" }],
  };
  f.setWorld(w);
  assert.equal(f.replans, 2);
  const local = f.plans.get(null), remote = f.plans.get("vps");
  f.setWorld({ ...w, people: w.people.map((x) => ({ ...x, state: "blocked" })) });
  assert.equal(f.replans, 2, "states only: no replan");
  assert.equal(f.plans.get(null), local); assert.equal(f.plans.get("vps"), remote);
  f.setWorld({ ...w, people: [...w.people, { address: "vps/t9", room: "vps/b", parent: "vps/t2" }] });
  assert.equal(f.replans, 3, "only the remote floor replans");
  assert.equal(f.plans.get(null), local);
  assert.equal(planInputsKey(w.rooms, w.people), planInputsKey(w.rooms, w.people.map((x) => ({ ...x, state: "done" }))));
});

test("zones per zone: online flip and unchanged states rebuild nothing; one changed zone is rebuilt alone, leak-free", async () => {
  const T = await loadThree();
  stubDocument();
  const { buildZones, zoneKey, isZoneShared } = await import("../renderer/themes/azabu/zones.js");
  const { isSharedMaterial, isSharedTexture } = await import("../renderer/scene/style.js");
  const scene = new T.Scene(), lights = new LightRegistry({ random: () => 0.5 });
  const ctx = { scene, lights };
  const rs = rooms(4), ps = people([2, 1, 1, 1]);
  const p = plan(rs, ps);
  const z = buildZones(ctx, p);
  z.setState(p, ps);
  const groups = new Map([...z.units].map(([id, u]) => [id, u.group]));
  // unchanged → early return
  assert.equal(z.setState(p, ps).unchanged, true);
  // online flip: state, not geometry — same groups, colours dimmed in place, lamps off
  const p2 = plan([{ ...rs[0], online: false }, ...rs.slice(1)], ps, p);
  assert.equal(zoneKey(p2, "r0"), zoneKey(p, "r0"));
  const im = []; z.units.get("r0").group.traverse((o) => { if (o.isInstancedMesh && o.userData.baseColor) im.push(o); });
  const before = Float32Array.from(im[0].instanceColor.array);
  const r2 = z.setState(p2, ps);
  assert.deepEqual([r2.built, r2.removed], [[], []]);
  for (const [id, g] of groups) assert.equal(z.units.get(id).group, g);
  assert.notDeepEqual(Float32Array.from(im[0].instanceColor.array), before, "dimmed");
  assert.equal(z.units.get("r0").online, false);
  z.setState(p, ps);
  assert.deepEqual(Float32Array.from(im[0].instanceColor.array), before, "back to full colour");
  // r1's pod grows: only r1 is rebuilt; its old resources are all freed; the others are the same objects
  const grown = [...ps, { address: "x1", room: "r1" }, { address: "x2", room: "r1" }];
  const p3 = plan(rs, grown, p);
  assert.notEqual(zoneKey(p3, "r1"), zoneKey(p, "r1"));
  const old = z.units.get("r1");
  const geos = new Set(), mats = new Set(), texs = new Set();
  old.group.traverse((o) => {
    if (o.geometry && !o.isSprite) geos.add(o.geometry);
    for (const m of [o.material].flat()) if (m) { mats.add(m); for (const k of ["map", "emissiveMap"]) if (m[k]) texs.add(m[k]); }
  });
  const freed = new Set();
  for (const x of [...geos, ...mats, ...texs]) x.addEventListener("dispose", () => freed.add(x));
  const lampsBefore = lights.lamps.length, oldDesks = old.desks.length;
  const r3 = z.setState(p3, grown);
  assert.deepEqual(r3.removed, ["r1"]); assert.deepEqual(r3.built, ["r1"]);
  for (const [id, g] of groups) if (id !== "r1") assert.equal(z.units.get(id).group, g, `${id} rebuilt`);
  assert.equal(old.group.parent, null);
  const kept = [];
  for (const u of z.units.values()) u.group.traverse((o) => { if (o.geometry) kept.push(o.geometry); for (const m of [o.material].flat()) if (m) { kept.push(m); if (m.map) kept.push(m.map); } });
  const stillUsed = new Set(kept);
  for (const g of geos) if (!stillUsed.has(g)) assert.ok(freed.has(g), "zone geometry not disposed");
  for (const m of mats) if (!isSharedMaterial(m) && !isZoneShared(m) && !stillUsed.has(m)) assert.ok(freed.has(m), `zone material not disposed: ${m.type}`);
  for (const t of texs) if (!isSharedTexture(t) && !isZoneShared(t) && !stillUsed.has(t)) assert.ok(freed.has(t), "zone texture not disposed");
  assert.equal(lights.lamps.length, lampsBefore - oldDesks + p3.zones.r1.desks, "only r1's lamps replaced");
  // a zone that vanishes is disposed alone
  const p4 = plan(rs.slice(1), grown.filter((x) => x.room !== "r0"), p3);
  const r4 = z.setState(p4, grown);
  assert.deepEqual(r4.removed, ["r0"]); assert.ok(!z.units.has("r0"));
  z.dispose();
  assert.equal(lights.lamps.length, 0); assert.equal(scene.children.length, 0);
});

test("Floors tab bar: rebuilt only when what it shows changes (a patch mid-click keeps the button)", async () => {
  const { Floors } = await import("../renderer/floors.js");
  const saved = globalThis.document;
  const el = () => ({ className: "", textContent: "", title: "", append() {}, addEventListener() {} });
  globalThis.document = { createElement: el, createDocumentFragment: () => ({ append() {} }) };
  try {
    let rebuilds = 0;
    const host = { replaceChildren() { rebuilds++; } };
    const f = new Floors({ office: { applyPlan() { return {}; } }, host });
    const w = { rooms: [{ id: "a" }], people: [{ address: "t1", room: "a", state: "working" }], machines: [] };
    f.setWorld(w); assert.equal(rebuilds, 1);
    f.setWorld({ ...w, people: [{ ...w.people[0], state: "idle" }] });       // same dot class (busy), same counts
    f.setWorld({ ...w });
    assert.equal(rebuilds, 1, "unchanged tabs are not rebuilt");
    f.setWorld({ ...w, people: [{ ...w.people[0], state: "blocked" }] });    // the dot changes
    assert.equal(rebuilds, 2);
    f.setWorld({ ...w, people: [...w.people, { address: "t2", room: "a" }] }); // the count changes
    assert.equal(rebuilds, 3);
  } finally { globalThis.document = saved; }
});

// ---------------------------------------------------------------- office terminals (embedded shells) take a desk
test("floorWorld: office terminals become seat members of kind terminal; plain shells don't", () => {
  const w = {
    rooms: [{ id: "a", machine: null }, { id: "b", machine: "vps" }],
    people: [{ address: "t1", room: "a", state: "idle" }],
    shells: [
      { address: "ts1", room: "a", tab: "tb", title: "zsh", embedded: true },
      { address: "ts2", room: "a", tab: "tb", title: "bash", embedded: false },
      { address: "ts3", room: "a", tab: "tb", title: "", embedded: true },
      { address: "vps/ts4", room: "b", tab: "tb", title: "fish", embedded: true },
    ],
    machines: [{ name: "vps", state: "connected" }],
  };
  const fw = floorWorld(w, null);
  assert.deepEqual(fw.people.map((p) => p.address), ["t1"], "people stay agents only");
  assert.deepEqual(fw.terminals.map((s) => s.address), ["ts1", "ts3"]);
  assert.deepEqual(floorWorld(w, "vps").terminals.map((s) => s.address), ["vps/ts4"]);
  assert.deepEqual(floorWorld({ rooms: [{ id: "a" }] }, null).terminals, []);
  assert.deepEqual(terminalMembers(fw.terminals), [
    { address: "ts1", room: "a", tab: "tb", name: "zsh", kind: "terminal", state: "working" },
    { address: "ts3", room: "a", tab: "tb", name: "ts3", kind: "terminal", state: "working" },
  ]);
  assert.deepEqual(terminalMembers(undefined), []);
});

test("plan: a terminal gets a desk in its room like an agent", () => {
  const ag = people([1, 1]);
  const term = terminalMembers([{ address: "ts1", room: "r1", tab: "tb", title: "zsh", embedded: true }]);
  const p = plan(rooms(2), [...ag, ...term]);
  assert.ok(p.seats.ts1, "the terminal has a seat");
  assert.equal(p.seats.ts1.zone, p.seats.t1.zone);
  assert.notEqual(p.seats.ts1.slot, p.seats.t1.slot);
});

test("a terminal's desk has no chair and a working screen", async () => {
  const T = await loadThree();
  stubDocument();
  const { buildZones, screens } = await import("../renderer/themes/azabu/zones.js");
  const scene = new T.Scene(), lights = new LightRegistry({ random: () => 0.5 });
  const ag = people([1], { states: ["idle"] });
  const term = terminalMembers([{ address: "ts1", room: "r0", tab: "tb", title: "zsh", embedded: true }]);
  const all = [...ag, ...term];
  const p = plan(rooms(1), all);
  const z = buildZones({ scene, lights, fader: new Fader() }, p, { detail: 3 });
  z.setState(p, all);
  const u = z.units.get("r0");
  const desk = (a) => u.desks.find((d) => d.slot === p.seats[a].slot);
  const scale = (ref) => { const m = new T.Matrix4(); ref.im.getMatrixAt(ref.i, m); return new T.Vector3().setFromMatrixScale(m).length(); };
  const dt = desk("ts1"), da = desk("t0");
  assert.ok(dt.chair.length >= 4 && da.chair.length >= 4, "chair parts are tracked per desk");
  assert.ok(dt.chair.every((r) => scale(r) === 0), "the terminal's chair is hidden");
  assert.ok(da.chair.every((r) => scale(r) > 0), "the agent keeps its chair");
  assert.ok(screens().code.includes(dt.screen.material), "the terminal's monitor shows code");
  assert.equal(dt.screen.userData.address, "ts1"); assert.equal(dt.screen.userData.pick.userData.address, "ts1");
  assert.equal(u.working, 0, "terminals don't count as working agents");
  // the robot's stand (fruit box / beer crate, fixed per address) stands at the chair spot; agents' desks have none
  const { standFor, isStandShared } = await import("../renderer/scene/stands.js");
  assert.ok(dt.stand && dt.stand.name === "terminal-stand" && u.group.children.includes(dt.stand), "the terminal's desk has a stand");
  assert.deepEqual(dt.stand.userData.stand, standFor("ts1"));
  assert.deepEqual([dt.stand.position.x, dt.stand.position.z], p.seats.ts1.pos);
  assert.equal(da.stand, null, "an agent's desk has no stand");
  const standGeo = dt.stand.children[0].geometry;
  // the terminal leaves: its desk gets its chair back
  z.setState(p, ag);
  assert.equal(dt.stand, null, "the stand goes with the terminal");
  assert.ok(!u.group.children.some((o) => o.name === "terminal-stand"));
  assert.ok(dt.chair.every((r) => scale(r) > 0), "chair back once the terminal is gone");
  assert.equal(dt.screen.material, screens().off);
  z.setState(p, all);                                  // back again, then the layer goes: shared stand resources stay
  z.dispose();
  assert.ok(isStandShared(standGeo) && standGeo.attributes.position, "the shared stand geometry is never disposed by a zone");
});

test("stands: fixed per terminal, both kinds, every crate colour with its own brand", async () => {
  const { standFor, standHeight, STAND, BEERS, FRUITS } = await import("../renderer/scene/stands.js");
  assert.deepEqual(standFor("vps/t9"), standFor("vps/t9"), "same address, same stand");
  const all = Array.from({ length: 400 }, (_, i) => standFor(`t${i}`));
  assert.deepEqual(new Set(all.map((s) => s.kind)), new Set(["box", "crate"]));
  assert.deepEqual(new Set(all.filter((s) => s.kind === "crate").map((s) => s.beer.id)), new Set(["yellow", "green", "blue"]));
  assert.equal(new Set(all.filter((s) => s.kind === "box").map((s) => s.fruit.id)).size, FRUITS.length);
  assert.equal(new Set(BEERS.map((b) => b.name)).size, 3, "one brand per colour");
  for (const s of all) assert.equal(s.h, STAND[s.kind].h);
  assert.equal(standHeight("t7"), standFor("t7").h);
});

test("desks shrink when the people at the front leave: the ones at the back move up (not held by their old slot)", () => {
  const rs = rooms(1), six = people([6]);
  let p = plan(rs, six, null, { now: 0 });
  assert.equal(p.zones.r0.desks, 6);
  const back = six.filter((x) => p.seats[x.address].slot >= 4);           // the two at the last column
  // everyone else is dismissed: their seats are forgotten at once (opts.forget), so nothing is reserved
  const gone = six.filter((x) => !back.includes(x)).map((x) => x.address);
  p = plan(rs, back, p, { now: 1000, forget: gone });
  assert.equal(p.zones.r0.desks, 2, "two people: one column");
  assert.deepEqual(back.map((x) => p.seats[x.address].slot).sort(), [0, 1], "the back two moved up");
  for (const a of gone) assert.ok(!(a in (p.retired?.seats ?? {})), `${a} not remembered`);
  // without forget the seats stay reserved for a while (a brief absence), then the same shrink happens
  let q = plan(rs, six, null, { now: 0 });
  q = plan(rs, back, q, { now: 1000 });
  assert.equal(q.zones.r0.desks, 6, "reserved while they may come back");
  q = plan(rs, back, q, { now: RETIRE.ttlMs + 2000 });
  assert.equal(q.zones.r0.desks, 2, "once the memory expires");
});

test("zones outline: a sign's and a computer's world corners frame the real meshes", async () => {
  const T = await loadThree();
  stubDocument();
  const { buildZones } = await import("../renderer/themes/azabu/zones.js");
  const scene = new T.Scene(), lights = new LightRegistry({ random: () => 0.5 });
  const ps = people([2], { states: ["working"] }), p = plan(rooms(1), ps);
  const z = buildZones({ scene, lights, fader: new Fader() }, p, { detail: 3 });
  z.setState(p, ps);
  const span = (q, k) => [Math.min(...q.map((c) => c[k])), Math.max(...q.map((c) => c[k]))];
  const sign = z.outline({ sign: "r0" });
  assert.equal(sign.length, 8);
  const [y0, y1] = span(sign, "y");
  assert.ok(y0 < 0.05 && y1 > 1.25 && y1 < 1.4, `the sign from its base to the top bar: ${y0}…${y1}`);
  const at = p.zones.r0.sign.pos, [x0, x1] = span(sign, "x"), [z0, z1] = span(sign, "z");
  assert.ok(Math.abs((x0 + x1) / 2 - at[0]) < 1e-6 && Math.abs((z0 + z1) / 2 - at[1]) < 1e-6, "centred on the sign");
  const wide = Math.max(...sign.flatMap((a) => sign.map((b) => Math.hypot(a.x - b.x, a.z - b.z))));
  assert.ok(wide > 1 && wide < 1.15, `about the panel's width, whichever way it turns: ${wide}`);
  const pc = z.outline({ computer: "t0" });
  assert.equal(pc.length, 8);
  const [c0, c1] = span(pc, "y");
  assert.ok(Math.abs(c0 - 0.74) < 0.02 && c1 > 1.25 && c1 < 1.3, `the monitor from the desk top to its top edge: ${c0}…${c1}`);
  const desk = p.seats.t0.desk ?? p.seats.t0.pos, [cx0, cx1] = span(pc, "x"), [cz0, cz1] = span(pc, "z");
  assert.ok(Math.hypot((cx0 + cx1) / 2 - desk[0], (cz0 + cz1) / 2 - desk[1]) < 0.4, "at the person's desk");
  assert.equal(z.outline({ sign: "nope" }), null);
  assert.equal(z.outline({ computer: "nobody" }), null);
  z.dispose();
});

test("--floor wide and shallow: a space too long for it is still shown, on a floor that holds it", () => {
  for (const n of [10, 24, 40]) {
    const ps = Array.from({ length: n }, (_, i) => ({ address: `a${i}`, room: "r1", parent: null }));
    const p = plan([{ id: "r1", name: "one", machine: null }], ps, null, { minFloor: { w: 44, d: 20 } });
    assert.ok(p.zones.r1, `${n} people`); assert.equal(Object.keys(p.seats).length, n);
  }
});
