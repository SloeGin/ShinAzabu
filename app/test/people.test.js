// F5 people: walk paths on the floor plan (pure) and the sticker layer under node (vendored three.js + a canvas
// stub; nothing is rendered): placement, walk-in / walk-out with the elevator, reconnects, states, picking, and
// dispose / rebuild without leaks.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { plan, floorWorld } from "../renderer/layout.js";
import { planFloor } from "../renderer/scene/floorplan.js";
import { busyWorld } from "../renderer/fakeworld.js";
import { walkGrid, findPath, elevatorDoors, waitingSpots, obstacles, isFree, pathLength } from "../renderer/walk.js";
import SYNCED_ALL from "../renderer/assets/characters/index.js";
// the walking people; the terminal robot (synced from art/characters/robot/) is added explicitly where a test wants it
const SYNCED = SYNCED_ALL.filter((e) => e.id !== "paper_robot");
const SYNCED_ROBOT = SYNCED_ALL.find((e) => e.id === "paper_robot") ?? null;

const rooms = (n) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, machine: null, name: `space-${i}`, online: true }));
function people(counts, states = ["working", "idle", "blocked", "done"]) {
  const out = []; let k = 0;
  counts.forEach((c, i) => { for (let j = 0; j < c; j++) { out.push({ address: `t${k}`, room: `r${i}`, state: states[k % states.length], parent: null, name: `p${k}` }); k++; } });
  return out;
}
const BUSY = [4, 3, 2, 2, 1, 1, 1, 1];
const inRect = (x, z, r) => x > r.x0 + 1e-6 && x < r.x1 - 1e-6 && z > r.z0 + 1e-6 && z < r.z1 - 1e-6;

/** Every point along the path (2 cm steps) is outside every obstacle rect, and inside the floor. */
function assertClear(p, path, label) {
  const rects = obstacles(p), hx = p.floor.w / 2, hz = p.floor.d / 2;
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1], [bx, bz] = path[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.02);
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / Math.max(1, n), z = az + ((bz - az) * k) / Math.max(1, n);
      const hit = rects.find((r) => inRect(x, z, r));
      assert.ok(!hit, `${label}: path crosses ${hit?.name} at (${x.toFixed(2)}, ${z.toFixed(2)})`);
      assert.ok(Math.abs(x - p.center.x) < hx && Math.abs(z - p.center.z) < hz, `${label}: off the floor`);
    }
  }
}

test("paths: from the elevator to every seat (and back) round desks and amenities, on small and grown floors", () => {
  for (const [label, p] of [
    ["busy 20×20", plan(rooms(8), people(BUSY))],
    ["14 zones", plan(rooms(14), people([4, 4, 3, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1]))],
    ["one big pod", plan(rooms(1), people([12]))],
  ]) {
    const g = walkGrid(p), doors = elevatorDoors(p);
    assert.equal(doors.length, 2);
    for (const d of doors) { assert.ok(isFree(g, d.outside[0], d.outside[1]), `${label}: door ${d.i} landing blocked`); assert.ok(!isFree(g, d.inside[0], d.inside[1]), "door inside is in the core"); }
    assert.ok(Math.hypot(doors[0].outside[0] - p.entrance[0], doors[0].outside[1] - p.entrance[1]) < 1.2, "doors open onto the entrance");
    for (const [a, s] of Object.entries(p.seats)) {
      for (const d of doors) {
        const path = findPath(g, d.outside, s.pos);
        assert.ok(path, `${label}: no path from door ${d.i} to ${a}`);
        assert.deepEqual(path[0], d.outside); assert.deepEqual(path[path.length - 1], s.pos);
        assertClear(p, path, `${label} ${a}`);
        assert.ok(pathLength(path) < 2.2 * Math.hypot(s.pos[0] - d.outside[0], s.pos[1] - d.outside[1]) + 4, `${label}: ${a} detours`);
        const back = findPath(g, s.pos, d.outside);
        assert.ok(back); assertClear(p, back, `${label} ${a} back`);
      }
    }
  }
  // overflow waiting spots: free, off the desks, distinct
  const p = plan(rooms(8), people(BUSY)), g = walkGrid(p), spots = waitingSpots(p, 6, g);
  assert.equal(spots.length, 6);
  for (const s of spots) { assert.ok(isFree(g, ...s.pos)); assert.ok(findPath(g, elevatorDoors(p)[0].outside, s.pos)); }
  assert.equal(new Set(spots.map((s) => s.pos.join())).size, 6);
});

// ---------------------------------------------------------------- three-backed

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
async function setup() {
  const T = await loadThree(); stubDocument();
  const P = await import("../renderer/scene/people.js");
  const made = [];
  const loader = (url) => { const t = new T.DataTexture(new Uint8Array(4), 1, 1); t.name = url; made.push(t); return t; };
  const camera = new T.PerspectiveCamera(30, 1.5, 0.5, 260);
  camera.position.set(27, 23, 31); camera.lookAt(0, 1.2, 0); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const doorLog = [];
  const floor = { setElevatorOpen: (i, open) => doorLog.push([i, open]) };
  return { T, P, made, loader, camera, doorLog, floor };
}
const run = (pp, secs, dt = 1 / 30) => { for (let t = 0; t < secs; t += dt) pp.update(dt); };

test("walk grid: the planter and bench along the front glass are obstacles", () => {
  const p = plan(rooms(1), people([1])), g = walkGrid(p);
  const P = planFloor(p.floor.w, p.floor.d);
  assert.equal(P.frontFill.length, 2);
  for (const r of P.frontFill) assert.equal(isFree(g, (r.x0 + r.x1) / 2 + p.center.x, (r.z0 + r.z1) / 2 + p.center.z), false, r.name);
});

test("people layer: placed at once on first show, walk in through the elevator, walk out, states and bubbles", async () => {
  const { T, P, loader, camera, doorLog, floor } = await setup();
  const scene = new T.Scene(), before = scene.children.length;
  const pp = P.createPeople({ scene, weather: { name: "night" } }, { camera, getFloor: () => floor, bodies: P.makeBodies(SYNCED, loader), wander: false });
  assert.equal(scene.children.length, before + 1);
  const ps = people(BUSY), p = plan(rooms(8), ps);
  pp.sync(p, ps);
  assert.equal(pp.count, 15);
  for (const r of pp.records.values()) { assert.equal(r.mode, "here", "first show: everyone already sitting"); assert.deepEqual([r.x, r.z], p.seats[r.address].pos); }
  pp.update(1 / 60);
  const drawn = pp.layers.reduce((s, L) => s + L.geometry.instanceCount, 0);
  assert.equal(drawn, 15); assert.equal(pp.shadow.geometry.instanceCount, 15);
  const flagged = ps.filter((x) => x.state === "blocked" || x.state === "done").length;
  assert.equal(pp.bubble.geometry.instanceCount, flagged, "a bubble over every blocked and done person");
  assert.ok(pp.layers.every((L) => L.geometry.instanceCount > 0), "both bodies in use");
  assert.equal(doorLog.length, 0, "no door opens for people already there");
  // seated people use the seat anchor (y = SEAT_Y) with sit poses; blocked ones stand and wave
  const { SEAT_Y } = await import("../renderer/scene/zones.js");
  const byState = (s) => [...pp.records.values()].find((r) => r.state === s);
  assert.equal(byState("working").pose, "sit_type"); assert.equal(pp.where(byState("working").address).y, SEAT_Y);
  assert.equal(byState("idle").pose, "sit_idle");
  assert.equal(byState("blocked").pose, "wave"); assert.ok(pp.where(byState("blocked").address).y < 0.1);

  // a new person walks in: the door opens, they wait for it, walk the path, sit; the door closes behind them
  const ps2 = [...ps, { address: "t99", room: "r1", state: "working", parent: null }], p2 = plan(rooms(8), ps2, p);
  pp.sync(p2, ps2);
  const nu = pp.records.get("t99");
  assert.equal(nu.mode, "door");
  pp.update(1 / 30);
  assert.ok(doorLog.some(([, o]) => o), "elevator door opened");
  run(pp, 0.5); assert.equal(nu.mode, "door", "waits while the door opens");
  run(pp, 0.5); assert.equal(nu.mode, "walk"); assert.equal(nu.pose, "walk");
  run(pp, 30);
  assert.equal(nu.mode, "here"); assert.deepEqual([nu.x, nu.z], p2.seats.t99.pos); assert.equal(nu.pose, "sit_type");
  assert.deepEqual(doorLog[doorLog.length - 1].slice(1), [false], "door closed again");
  // nobody else moved
  for (const r of pp.records.values()) assert.equal(r.mode, "here");

  // a person leaves: a brief gap changes nothing; a real leave walks to the elevator and is removed
  const gone = ps2.filter((x) => x.address !== "t0");
  pp.sync(plan(rooms(8), gone, p2), gone);
  run(pp, 0.5);
  pp.sync(p2, ps2);                                       // back within the grace
  run(pp, 3);
  assert.equal(pp.records.get("t0").mode, "here", "came back before the grace ended: never stood up");
  const p3 = plan(rooms(8), gone, p2);
  pp.sync(p3, gone);
  const t0 = pp.records.get("t0");
  run(pp, 2);
  assert.ok(t0.leaving); assert.equal(t0.mode, "walk");
  const opens = doorLog.length;
  run(pp, 40);
  assert.ok(!pp.records.has("t0"), "walked out and removed");
  assert.ok(doorLog.length > opens && doorLog[doorLog.length - 1][1] === false, "door opened for them, then closed");
  assert.equal(pp.count, 15);

  // done: keeps cheering (standing beside the chair) with the speech bubble until the state changes
  const working = [...pp.records.values()].find((r) => r.state === "working" && r.address !== "t99");
  const done = gone.map((x) => (x.address === working.address ? { ...x, state: "done" } : x));
  pp.sync(p3, done);
  pp.update(1 / 60);
  assert.equal(working.pose, "cheer");
  run(pp, 5);
  assert.equal(working.pose, "cheer", "a done agent keeps cheering");
  assert.notEqual(pp.where(working.address).y, SEAT_Y, "standing beside the chair");

  // backend restart / world replace: same people → same records, nobody walks; new arrivals sit down at once
  const recs = new Map(pp.records);
  pp.expectReplace();
  const copy = JSON.parse(JSON.stringify([...done, { address: "t77", room: "r4", state: "idle", parent: null }]));
  const p4 = plan(rooms(8), copy, p3);
  pp.sync(p4, copy);
  for (const [a, r] of recs) assert.equal(pp.records.get(a), r, `${a} kept its sticker`);
  for (const r of pp.records.values()) assert.equal(r.mode, "here", `${r.address} does not re-walk on reconnect`);
  assert.ok(pp.records.has("t77"));

  // floor switch: reset places everyone at once, drops the others
  const other = people([2]).map((x) => ({ ...x, address: `vps/${x.address}` })), po = plan(rooms(1), other);
  pp.sync(po, other, { reset: true });
  assert.deepEqual([...pp.records.keys()].sort(), ["vps/t0", "vps/t1"]);
  for (const r of pp.records.values()) assert.equal(r.mode, "here");
  pp.dispose();
  assert.equal(scene.children.length, before);
});

test("people layer: seat moves on the same floor walk; a floor size change snaps; overflow waits by reception", async () => {
  const { T, P, loader, camera, floor } = await setup();
  const scene = new T.Scene();
  const pp = P.createPeople({ scene }, { camera, getFloor: () => floor, bodies: P.makeBodies(SYNCED, loader), wander: false });
  const ps = people([4, 3, 2, 2]), p = plan(rooms(4), ps);
  pp.sync(p, ps);
  // a fifth person in r0: the pod grows a pair of desks; whoever's seat moved walks there
  const ps2 = [...ps, { address: "t50", room: "r0", state: "working", parent: null }], p2 = plan(rooms(4), ps2, p);
  pp.sync(p2, ps2);
  const moved = Object.keys(p.seats).filter((a) => p.seats[a].pos.join() !== p2.seats[a].pos.join());
  for (const a of moved) assert.equal(pp.records.get(a).mode, "walk", `${a} walks to the new seat`);
  run(pp, 30);
  for (const [a, s] of Object.entries(p2.seats)) { const r = pp.records.get(a); assert.equal(r.mode, "here"); assert.deepEqual([r.x, r.z], s.pos); }
  // many more spaces: the floor grows a step → everyone snaps to the new seats at once
  const big = [...ps2, ...people([0, 0, 0, 0, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2]).map((x) => ({ ...x, address: `n${x.address}` }))];
  const p3 = plan(rooms(14), big, p2);
  assert.notEqual(p3.floor.w, p2.floor.w, "fixture must grow the floor");
  pp.sync(p3, big);
  for (const [a, s] of Object.entries(p3.seats)) { const r = pp.records.get(a); assert.equal(r.mode, "here", `${a} snapped`); assert.deepEqual([r.x, r.z], s.pos); }
  // overflow: no desk → standing at the waiting spots, idle (or waving when blocked)
  const fake = { ...p3, overflow: ["o1", "o2"] };
  const withOv = [...big, { address: "o1", room: "r0", state: "idle" }, { address: "o2", room: "r0", state: "blocked" }];
  pp.sync(fake, withOv);
  run(pp, 40);
  const o1 = pp.records.get("o1"), o2 = pp.records.get("o2");
  assert.equal(o1.target.kind, "wait"); assert.equal(o1.mode, "here"); assert.equal(o1.pose, "idle"); assert.equal(o2.pose, "wave");
  assert.notDeepEqual(o1.target.pos, o2.target.pos);
  // a person on another page (in the world, no seat, not overflow) is not shown
  pp.sync({ ...fake, overflow: ["o1"] }, withOv);
  assert.ok(!pp.records.has("o2"));
  pp.dispose();
});

test("people layer: picking the billboard under the pointer, person-click, hover/selection", async () => {
  const { T, P, loader, camera, floor } = await setup();
  const scene = new T.Scene();
  const clicks = [];
  const pp = P.createPeople({ scene }, { camera, getFloor: () => floor, bodies: P.makeBodies(SYNCED, loader), onClick: (a, d) => clicks.push([a, d.name]) });
  const ps = people(BUSY), p = plan(rooms(8), ps);
  pp.sync(p, ps); pp.update(1 / 60);
  let hits = 0;
  for (const r of pp.records.values()) {
    const w = pp.where(r.address), v = new T.Vector3(w.x, w.y + (r.pose.startsWith("sit") ? 0.35 : 0.9), w.z).project(camera);
    const a = pp.pick(v.x, v.y);
    if (a === r.address) hits++;
    else assert.ok(a, `nothing picked over ${r.address}`);       // may hit someone standing in front
  }
  assert.ok(hits >= 12, `${hits}/15 picked themselves`);
  assert.equal(pp.pick(0.98, 0.98), null, "empty corner of the view");
  pp.emitClick("t1");
  assert.deepEqual(clicks, [["t1", "p1"]]);
  assert.equal(pp.select("t1"), "t1"); assert.equal(pp.select("nobody"), null);
  pp.dispose();
});

test("people layer: dispose / rebuild and churn leak nothing (geometry, materials, textures, scene)", async () => {
  const { T, P, made, loader, camera, floor } = await setup();
  const scene = new T.Scene(), before = scene.children.length;
  const watch = (x, set) => x.addEventListener("dispose", () => set.add(x));
  for (let cycle = 0; cycle < 3; cycle++) {
    made.length = 0;
    const pp = P.createPeople({ scene }, { camera, getFloor: () => floor, bodies: P.makeBodies(SYNCED, loader), wander: false });
    const freed = new Set(), geos = new Set(), mats = new Set(), texs = new Set();
    const add = (set, x) => { if (!set.has(x)) { set.add(x); watch(x, freed); } };
    const collect = () => pp.group.traverse((o) => { if (o.geometry) add(geos, o.geometry); if (o.material) { add(mats, o.material); for (const u of Object.values(o.material.uniforms ?? {})) if (u.value?.isTexture) add(texs, u.value); } });
    collect();
    const sharedMeshes = SYNCED.length + 2; // one per registered body, plus shadows and bubbles
    assert.equal(geos.size, sharedMeshes, "one instanced geometry per body + shadows + bubbles");
    assert.equal(mats.size, sharedMeshes, "materials shared by everyone of a body");
    for (const t of made) assert.ok(texs.has(t), "atlas textures referenced");
    // churn: 60 people in, out, in again: still shared geometries / materials, no per-person objects
    const crowd = people([30, 30]), pc = plan(rooms(2), crowd);
    for (let k = 0; k < 3; k++) {
      pp.sync(pc, crowd); run(pp, 0.2);
      pp.sync(pc, []); run(pp, 60);
      assert.equal(pp.count, 0, "everyone walked out and was dropped");
    }
    collect();                                              // includes geometries replaced when capacity grew
    assert.equal(pp.group.children.length, sharedMeshes, "shared meshes, nothing per person");
    let live = 0; pp.group.traverse((o) => { if (o.geometry) live++; });
    assert.equal(live, sharedMeshes);
    assert.ok(geos.size > sharedMeshes, "capacity grew (new buffers) …");
    for (const g of geos) if (![...pp.group.children].some((m) => m.geometry === g)) assert.ok(freed.has(g), "… and the outgrown buffers were disposed at once");
    pp.dispose();
    for (const g of geos) assert.ok(freed.has(g), "geometry not disposed");
    for (const m of mats) assert.ok(freed.has(m), "material not disposed");
    for (const t of texs) if (!P.isPeopleShared(t)) assert.ok(freed.has(t), `texture not disposed: ${t.name}`);
    assert.equal(scene.children.length, before);
    pp.dispose();                                           // idempotent enough: nothing throws
  }
});

test("people layer: idle agents wander to free spots and back; work and summon call them to their desk; a computer click picks its person", async () => {
  const { T, P, loader, camera, floor } = await setup();
  const { SEAT_Y } = await import("../renderer/scene/zones.js");
  const scene = new T.Scene();
  let extra = null;
  const pp = P.createPeople({ scene }, { camera, getFloor: () => floor, bodies: P.makeBodies(SYNCED, loader), pickExtra: () => extra });
  const crowd = people([4, 4], ["idle"]);
  const p = plan(rooms(2), crowd);
  pp.sync(p, crowd);
  assert.ok(pp.spots.length >= 10, "spots on the floor");
  run(pp, 200);
  const out = pp.wandering;
  assert.ok(Object.keys(out).length >= 1, "someone went for a wander");
  const kinds = new Set(Object.values(out));
  for (const k of kinds) assert.ok(["printer", "sink", "coffee", "fridge", "vending", "bar", "sofa", "hub", "plant", "window"].includes(k));
  // never two at one spot
  const ids = [...pp.records.values()].filter((r) => r.target?.kind === "spot").map((r) => r.target.id);
  assert.equal(new Set(ids).size, ids.length);
  // work calls a wanderer back to their desk
  const a = Object.keys(pp.wandering)[0];
  pp.sync(p, crowd.map((x) => (x.address === a ? { ...x, state: "working" } : x)));
  assert.equal(pp.records.get(a).target.kind, "seat");
  run(pp, 30);
  assert.equal(pp.records.get(a).mode, "here"); assert.equal(pp.where(a).y, SEAT_Y);
  // summon: back to the desk and stays there for a while even when idle
  pp.sync(p, crowd);
  run(pp, 120);
  const b = Object.keys(pp.wandering)[0];
  if (b) {
    assert.equal(pp.summon(b), true);
    assert.equal(pp.records.get(b).target.kind, "seat");
    run(pp, 60);
    assert.equal(pp.records.get(b).target.kind, "seat", "a summoned agent stays put");
  }
  assert.equal(pp.inZone(p.seats[crowd[0].address].zone) > 0, true);
  // a click that hits no sticker falls back to pickExtra (the desk's computer)
  extra = crowd[0].address;
  assert.equal(pp.pick(0.99, 0.99), null, "no sticker in the far corner");
  pp.dispose();
});

test("people layer: an agent whose drawer is open stays at the desk; a wanderer heads back when it opens", async () => {
  const { T, P, loader, camera, floor } = await setup();
  const scene = new T.Scene();
  const pp = P.createPeople({ scene }, { camera, getFloor: () => floor, bodies: P.makeBodies(SYNCED, loader) });
  const crowd = people([4, 4], ["idle"]);
  const p = plan(rooms(2), crowd);
  pp.sync(p, crowd);
  const all = crowd.map((x) => x.address);
  pp.setOpen(all);
  run(pp, 300);
  assert.deepEqual(pp.wandering, {}, "nobody with an open drawer goes for a wander");
  pp.setOpen([]);
  run(pp, 300);
  const a = Object.keys(pp.wandering)[0];
  assert.ok(a, "with the drawers gone they wander again");
  pp.setOpen([a]);
  run(pp, 1);
  assert.equal(pp.records.get(a).target.kind, "seat", "opening the drawer calls the wanderer back");
  pp.dispose();
});

test("people layer: a click goes to whatever is nearest the camera: sticker, computer or space sign", async () => {
  const { T, P, loader, camera, floor } = await setup();
  const scene = new T.Scene();
  let sign = null, extra = null;
  const pp = P.createPeople({ scene }, { camera, getFloor: () => floor, bodies: P.makeBodies(SYNCED, loader), pickExtra: () => extra, pickSign: () => sign });
  const ps = people(BUSY), p = plan(rooms(8), ps);
  pp.sync(p, ps); pp.update(1 / 60);
  const r = [...pp.records.values()].find((x) => { const w = pp.where(x.address), v = new T.Vector3(w.x, w.y + 0.35, w.z).project(camera); return pp.pick(v.x, v.y) === x.address; });
  const w = pp.where(r.address), v = new T.Vector3(w.x, w.y + 0.35, w.z).project(camera);
  const d = camera.position.distanceTo(new T.Vector3(w.x, w.y + 0.35, w.z));
  assert.deepEqual(pp.target(v.x, v.y), { address: r.address, distance: pp.target(v.x, v.y).distance });
  sign = { room: "sp1", distance: d - 0.5 };
  assert.deepEqual(pp.target(v.x, v.y), sign, "a sign in front of the person wins");
  sign = { room: "sp1", distance: d + 0.5 };
  assert.equal(pp.target(v.x, v.y).address, r.address, "a sign behind the person loses");
  extra = { address: "t-other", distance: d + 1 };
  assert.equal(pp.target(v.x, v.y).address, r.address, "a computer behind the person loses too");
  assert.deepEqual(pp.target(0.99, 0.99), sign, "no sticker: the nearer of computer and sign");
  extra = "t-bare";
  assert.equal(pp.target(0.99, 0.99).room, "sp1", "a bare id from pickExtra counts as far away");
  pp.dispose();
});

test("people layer: done → idle with the panel open cheers a few plays first; not selected or new work sits at once", async () => {
  const { T, P, loader, camera, floor } = await setup();
  const scene = new T.Scene();
  const pp = P.createPeople({ scene }, { camera, getFloor: () => floor, bodies: P.makeBodies(SYNCED, loader), wander: false });
  const crowd = people([3, 3], ["working"]), p = plan(rooms(2), crowd);
  pp.sync(p, crowd); run(pp, 1);
  const as = (map) => crowd.map((x) => ({ ...x, state: map[x.address] ?? x.state }));
  pp.select("t0");
  pp.sync(p, as({ t0: "done", t1: "done", t2: "done" })); run(pp, 0.1);
  for (const a of ["t0", "t1", "t2"]) assert.equal(pp.records.get(a).pose, "cheer");
  pp.sync(p, as({ t0: "idle", t1: "idle", t2: "working" })); run(pp, 0.5);
  assert.equal(pp.records.get("t0").pose, "cheer", "panel open: still cheering after the reply is read");
  assert.equal(pp.records.get("t1").pose, "sit_idle", "panel not open: sits back down at once");
  assert.ok(pp.records.get("t2").pose.startsWith("sit_"), "new work: sits back down at once");
  run(pp, 0.5 * P.PERSON.cheerHold);
  assert.equal(pp.records.get("t0").pose, "sit_idle", "then sits back down");
  // a turn that ends working → idle straight (never done) is a finished turn too
  pp.sync(p, as({ t0: "working", t1: "idle", t2: "working" })); run(pp, 0.5);
  pp.sync(p, as({ t0: "idle" })); run(pp, 0.5);
  assert.equal(pp.records.get("t0").pose, "cheer", "working → idle with the panel open: cheers too");
  run(pp, 0.5 * P.PERSON.cheerHold);
  assert.equal(pp.records.get("t0").pose, "sit_idle");
  // anyone leaving done mid-play finishes that play (one play: 4 frames at 10 fps) before sitting
  pp.sync(p, as({ t0: "working", t1: "done", t2: "working" })); run(pp, 1.15);
  pp.sync(p, as({ t0: "working", t1: "idle", t2: "working" })); run(pp, 1 / 30);
  assert.equal(pp.records.get("t1").pose, "cheer", "mid-play: keeps cheering");
  run(pp, 0.4);
  assert.equal(pp.records.get("t1").pose, "sit_idle", "the play ended: sits");
  pp.dispose();
});

test("people layer: one outing visits 1–3 spots, one after another, then goes back to the desk", async () => {
  const { T, P, loader, camera, floor } = await setup();
  const scene = new T.Scene();
  const pp = P.createPeople({ scene }, { camera, getFloor: () => floor, bodies: P.makeBodies(SYNCED, loader) });
  const crowd = people([3, 3], ["idle"]);
  pp.sync(plan(rooms(2), crowd), crowd);
  const trips = new Map(), cur = new Map();   // address → spots visited in the outing now / finished outing lengths
  for (let t = 0; t < 900; t += 0.5) {
    run(pp, 0.5);
    for (const r of pp.records.values()) {
      const at = r.target?.kind === "spot" ? r.target.id : null;
      const c = cur.get(r.address) ?? { n: 0, last: null };
      if (at && at !== c.last) { c.n++; c.last = at; }
      if (!at && r.target?.kind === "seat" && c.n) { (trips.get(r.address) ?? trips.set(r.address, []).get(r.address)).push(c.n); c.n = 0; c.last = null; }
      cur.set(r.address, c);
    }
  }
  const lengths = [...trips.values()].flat();
  assert.ok(lengths.length >= 3, `outings seen: ${lengths.length}`);
  for (const n of lengths) assert.ok(n >= 1 && n <= 3, `outing of ${n} spots`);
  assert.ok(lengths.some((n) => n > 1), "some outings go from spot to spot");
  pp.dispose();
});

// ---------------------------------------------------------------- office terminals: a standing paper robot (when its art exists)
const ROBOT_ENTRY = { ...SYNCED[0], id: "paper_robot", json: { ...SYNCED[0].json, id: "paper_robot", name: "Paper Robot" } };
const termMember = (address, room) => ({ address, room, tab: "tb", name: "zsh", kind: "terminal", state: "working" });

test("agents never get the robot body", async () => {
  const { P, loader } = await setup();
  const bodies = P.makeBodies([...SYNCED, ROBOT_ENTRY], loader);
  for (let i = 0; i < 400; i++) {
    const bi = P.bodyIndexFor({ address: `t${i}` }, bodies);
    assert.ok(bi >= 0 && bodies[bi].id !== P.ROBOT_BODY, `t${i} got ${bodies[bi]?.id}`);
  }
});

test("the synced terminal robot is picked for terminals and never for agents", { skip: !SYNCED_ROBOT && "no robot art synced" }, async () => {
  const { P, loader } = await setup();
  const bodies = P.makeBodies(SYNCED_ALL, loader);
  const ri = bodies.findIndex((b) => b.id === "paper_robot");
  assert.ok(ri >= 0);
  assert.equal(P.bodyIndexFor({ address: "ts1", kind: "terminal" }, bodies), ri);
  for (const a of ["t1", "t2", "t3", "vps/t9", "a-long-address-42"]) assert.notEqual(P.bodyIndexFor({ address: a }, bodies), ri);
  assert.ok(bodies[ri].table.idle && bodies[ri].table.type, "robot has idle and type poses");
});

test("terminalLean: base-centre height × horizontal / vertical camera distance, capped; none from straight above or below", async () => {
  const { P } = await setup();
  assert.equal(P.terminalLean(0.05, 4, 4), 0.05);                 // 45°: as far forward as the base centre is up
  assert.ok(Math.abs(P.terminalLean(0.05, 4, 8) - 0.025) < 1e-12); // steeper camera: less
  assert.equal(P.terminalLean(0.05, 40, 1), 0.25);                // grazing: capped
  assert.equal(P.terminalLean(0.05, 0, 5), 0); assert.equal(P.terminalLean(0.05, 4, 0), 0);
});

test("a terminal member never wanders and uses the robot body only when loaded", async () => {
  const { T, P, loader, camera, floor } = await setup();
  assert.equal(P.terminalPose(null, 10), "idle");
  assert.equal(P.terminalPose(9, 10), "type"); assert.equal(P.terminalPose(7.9, 10), "idle");
  const crowd = [...people([1], ["idle"]), termMember("ts1", "r0")];
  const p = plan(rooms(1), crowd);
  // no robot art: the terminal is not drawn (no sticker, no shadow) and setActive is harmless
  {
    const scene = new T.Scene();
    const pp = P.createPeople({ scene }, { camera, getFloor: () => floor, bodies: P.makeBodies(SYNCED, loader) });
    assert.equal(P.bodyIndexFor({ address: "ts1", kind: "terminal" }, pp.bodies), -1);
    pp.sync(p, crowd);
    pp.setActive("ts1");
    pp.update(1 / 60);
    const drawn = pp.layers.reduce((s, L) => s + L.geometry.instanceCount, 0);
    assert.equal(drawn, 1, "only the agent is drawn"); assert.equal(pp.shadow.geometry.instanceCount, 1);
    assert.equal(pp.bubble.geometry.instanceCount, 0);
    assert.equal(pp.records.get("ts1").drawn, false);
    pp.dispose();
  }
  // robot art loaded: stands at the seat (foot anchor), types after output, idles 2 s later, never wanders or bubbles
  const scene = new T.Scene();
  const pp = P.createPeople({ scene }, { camera, getFloor: () => floor, bodies: P.makeBodies([...SYNCED, ROBOT_ENTRY], loader) });
  pp.sync(p, crowd);
  const r = pp.records.get("ts1");
  assert.equal(pp.bodies[r.bi].id, P.ROBOT_BODY);
  assert.notEqual(pp.bodies[pp.records.get("t0").bi].id, P.ROBOT_BODY);
  pp.update(1 / 60);
  assert.equal(r.pose, "idle");
  {
    // the billboard leans toward the camera so the drawn base centre sits over the stand's centre
    const w = pp.where("ts1"), [sx, sz] = p.seats.ts1.pos;
    const off = Math.hypot(w.x - sx, w.z - sz), cx = camera.position.x - sx, cz = camera.position.z - sz;
    assert.ok(off > 0.01 && off <= 0.25, `leans a little (${off})`);
    assert.ok(((w.x - sx) * cx + (w.z - sz) * cz) / (off * Math.hypot(cx, cz)) > 0.999, "toward the camera");
  }
  const { standHeight } = await import("../renderer/scene/stands.js");
  assert.ok(Math.abs(pp.where("ts1").y - (P.PERSON.footY + standHeight("ts1"))) < 1e-6, "standing on its box / crate, not on a seat");
  pp.setActive("ts1", true);
  pp.update(1 / 60);
  assert.equal(r.pose, "type");
  run(pp, 2.2);
  assert.equal(r.pose, "idle");
  // even an idle-looking terminal never goes for a wander
  pp.sync(p, crowd.map((x) => ({ ...x, state: "idle" })));
  run(pp, 300);
  assert.ok(!("ts1" in pp.wandering), "the terminal never wanders");
  assert.equal(r.target.kind, "seat");
  assert.equal(pp.bubble.geometry.instanceCount, 0);
  pp.dispose();
});

test("an agent that exits into its shell is swapped for the robot at its desk (and back), no elevator walk", async () => {
  const { T, P, loader, camera, floor, doorLog } = await setup();
  const scene = new T.Scene();
  const pp = P.createPeople({ scene }, { camera, getFloor: () => floor, bodies: P.makeBodies([...SYNCED, ROBOT_ENTRY], loader), wander: false });
  const agentCrowd = [...people([1], ["working"]), { address: "ts1", room: "r0", tab: "tb", name: "claude", state: "idle", parent: null }];
  const p1 = plan(rooms(1), agentCrowd);
  pp.sync(p1, agentCrowd);
  run(pp, 1);
  const before = pp.records.get("ts1");
  assert.notEqual(pp.bodies[before.bi].id, P.ROBOT_BODY);
  // the status goes (agent gone), then the label lands (an office terminal, same address) within the leave grace
  const gone = agentCrowd.filter((x) => x.address !== "ts1");
  pp.sync(plan(rooms(1), gone, p1), gone);
  run(pp, 0.3);
  const termCrowd = [...gone, termMember("ts1", "r0")], p2 = plan(rooms(1), termCrowd, p1);
  assert.deepEqual(p2.seats.ts1.pos, p1.seats.ts1.pos, "same desk");
  doorLog.length = 0;
  pp.sync(p2, termCrowd);
  const robot = pp.records.get("ts1");
  assert.equal(robot.kind, "terminal"); assert.equal(pp.bodies[robot.bi].id, P.ROBOT_BODY);
  assert.equal(robot.mode, "here"); assert.deepEqual([robot.x, robot.z], p2.seats.ts1.pos);
  run(pp, 3);
  assert.equal(pp.records.get("ts1"), robot, "stays (no leave after the grace)");
  // and a shell that starts an agent again: the agent takes the desk at once
  pp.sync(p1, agentCrowd);
  const back = pp.records.get("ts1");
  assert.equal(back.kind, "agent"); assert.equal(back.mode, "here"); assert.deepEqual([back.x, back.z], p1.seats.ts1.pos);
  run(pp, 1);
  assert.ok(!doorLog.some(([, o]) => o), "nobody used the elevator");
  pp.dispose();
});

test("outline: the four world corners of the sticker as last drawn (seated, standing, terminal robot with its stand)", async () => {
  const { T, P, loader, camera, floor } = await setup();
  const scene = new T.Scene();
  const { SEAT_Y } = await import("../renderer/scene/zones.js");
  const { standHeight } = await import("../renderer/scene/stands.js");
  const crowd = [...people([2], ["working", "blocked"]), termMember("ts1", "r0")];
  const p = plan(rooms(1), crowd);
  const pp = P.createPeople({ scene }, { camera, getFloor: () => floor, bodies: P.makeBodies([...SYNCED, ROBOT_ENTRY], loader), wander: false });
  assert.equal(pp.outline("t0"), null, "not drawn yet");
  pp.sync(p, crowd); pp.update(1 / 60);
  const ys = (q) => q.map((c) => c.y), span = (q) => [Math.min(...ys(q)), Math.max(...ys(q))];
  const seated = pp.outline("t0"), r0 = pp.records.get("t0");
  assert.equal(seated.length, 4);
  const [s0, s1] = span(seated);
  assert.ok(Math.abs(s0 - (SEAT_Y + r0.b0)) < 1e-9 && Math.abs(s1 - (SEAT_Y + r0.b1)) < 1e-9, "from the drawn frame's bottom to its top");
  assert.ok(s0 < SEAT_Y, "a seated sticker reaches below the seat"); assert.ok(s1 < SEAT_Y + 1.2, "and is shorter than a standing one");
  // the corners lie in the billboard plane: along the camera's right on the ground, through the anchor
  const w = pp.where("t0"), right = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
  for (const c of seated) {
    const d = new T.Vector3(c.x - w.x, 0, c.z - w.z);
    assert.ok(d.clone().cross(right).length() < 1e-6, "lateral only along the camera's right");
  }
  const [b0, b1] = span(pp.outline("t1"));
  assert.ok(b0 < 0.1 && b1 > 1.3, "a standing one from the feet to the head");
  const [t0, t1] = span(pp.outline("ts1"));
  assert.ok(Math.abs(t0 - 0) < 0.05, "the robot's box reaches down over its stand to the floor");
  assert.ok(t1 > standHeight("ts1") + 0.5);
  assert.equal(pp.outline("nobody"), null);
  pp.dispose();
});

/** A canvas stand-in that keeps the pointer listeners, and a window that records CustomEvents. */
function clickRig() {
  const on = {};
  const canvas = { style: {}, addEventListener: (k, f) => { on[k] = f; }, removeEventListener: () => {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 200 }) };
  const events = [];
  const hadWindow = "window" in globalThis, oldWindow = globalThis.window;
  globalThis.window = { dispatchEvent: (e) => { events.push({ type: e.type, detail: e.detail }); return true; } };
  const at = (nx, ny) => ({ clientX: ((nx + 1) / 2) * 300, clientY: ((1 - ny) / 2) * 200, button: 0 });
  const click = (nx, ny) => { on.pointerdown(at(nx, ny)); on.pointerup(at(nx, ny)); };
  const move = (nx, ny) => on.pointermove(at(nx, ny));
  const restore = () => { if (hadWindow) globalThis.window = oldWindow; else delete globalThis.window; };
  return { canvas, events, click, move, restore };
}

test("pickThing beats a sticker that is further away; a click emits thing-click with mod:<id>", async () => {
  const { T, P, loader, camera, floor } = await setup();
  const rig = clickRig();
  try {
    const scene = new T.Scene();
    let thing = null; const hovers = [];
    const pp = P.createPeople({ scene }, { camera, canvas: rig.canvas, getFloor: () => floor, bodies: P.makeBodies(SYNCED, loader), wander: false, pickThing: () => thing, onThingHover: (t) => hovers.push(t) });
    const ps = people(BUSY), p = plan(rooms(8), ps);
    pp.sync(p, ps); pp.update(1 / 60);
    const r = [...pp.records.values()].find((x) => { const w = pp.where(x.address), v = new T.Vector3(w.x, w.y + 0.35, w.z).project(camera); return pp.pick(v.x, v.y) === x.address; });
    const w = pp.where(r.address), v = new T.Vector3(w.x, w.y + 0.35, w.z).project(camera);
    const d = camera.position.distanceTo(new T.Vector3(w.x, w.y + 0.35, w.z));
    thing = { thing: "mod:printer", distance: d + 0.5 };
    assert.equal(pp.target(v.x, v.y).address, r.address, "a mod behind the person loses");
    thing = { thing: "mod:printer", distance: d - 0.5 };
    assert.deepEqual(pp.target(v.x, v.y), thing, "a mod in front of the person wins");
    rig.move(v.x, v.y); pp.update(1 / 60);
    assert.deepEqual(hovers, ["mod:printer"], "hover reported");
    assert.equal(rig.canvas.style.cursor, "pointer");
    rig.click(v.x, v.y);
    const ev = rig.events.filter((e) => e.type === "thing-click");
    assert.equal(ev.length, 1);
    assert.equal(ev[0].detail.thing, "mod:printer");
    assert.ok(Number.isFinite(ev[0].detail.x) && Number.isFinite(ev[0].detail.y));
    assert.equal(rig.events.filter((e) => e.type === "person-click").length, 0, "the person behind is not clicked");
    thing = null; rig.move(v.x, v.y); pp.update(1 / 60);
    assert.deepEqual(hovers, ["mod:printer", null], "hover cleared");
    pp.dispose();
  } finally { rig.restore(); }
});

test("the reception monitor's pick box emits thing-click reception", async () => {
  const { T, P, loader, camera } = await setup();
  const { buildFloor } = await import("../renderer/scene/floor.js");
  const { LightRegistry, Fader } = await import("../renderer/scene/style.js");
  const { nearestThing } = await import("../renderer/scene/modplots.js");
  const rig = clickRig();
  try {
    const scene = new T.Scene();
    const fl = buildFloor({ scene, lights: new LightRegistry(), fader: new Fader(), weather: { name: "day", roofs: [] }, now: () => new Date(2026, 11, 4, 12) }, { w: 20, d: 20 });
    const box = fl.group.getObjectByName("reception-pick");
    assert.ok(box, "a pick box on the reception monitor");
    assert.equal(box.material.visible, false, "never drawn");
    const c = box.getWorldPosition(new T.Vector3());
    const ray = new T.Raycaster(); ray.setFromCamera(new T.Vector2(...(() => { const v = c.clone().project(camera); return [v.x, v.y]; })()), camera);
    const hit = fl.pickReception(ray);
    assert.ok(hit && hit.distance > 0 && Math.abs(hit.distance - camera.position.distanceTo(c)) < 1, JSON.stringify(hit));
    ray.set(new T.Vector3(0, 10, -8), new T.Vector3(0, -1, 0));
    assert.equal(fl.pickReception(ray), null, "elsewhere: no hit");
    const pickThing = (r) => { const h = fl.pickReception(r); return nearestThing(h ? { thing: "reception", distance: h.distance } : null); };
    const pp = P.createPeople({ scene }, { camera, canvas: rig.canvas, getFloor: () => fl, bodies: P.makeBodies(SYNCED, loader), wander: false, pickThing });
    const v = c.clone().project(camera);
    rig.click(v.x, v.y);
    assert.deepEqual(rig.events.filter((e) => e.type === "thing-click").map((e) => e.detail.thing), ["reception"]);
    pp.dispose(); fl.dispose();
  } finally { rig.restore(); }
});
