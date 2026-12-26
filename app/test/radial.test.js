import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const tick = () => new Promise((r) => setImmediate(r));
const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
Object.assign(globalThis, { document: dom.window.document, innerWidth: 1200, innerHeight: 800 });
globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
const { radialPage, sliceAngle, QuickRadial, RADIAL_MAX } = await import("../renderer/ui/radial.js");

test("radial pages: up to 6 fit; more → 5 per page plus next at the bottom, wrapping to the first page", () => {
  const items = (n) => Array.from({ length: n }, (_, i) => ({ address: `t${i}` }));
  assert.equal(RADIAL_MAX, 6);
  assert.deepEqual(radialPage(items(6), 0), { slots: items(6), next: false, page: 0, pages: 1 });
  const p0 = radialPage(items(12), 0);
  assert.equal(p0.slots.length, 5); assert.equal(p0.next, true); assert.equal(p0.pages, 3);
  assert.deepEqual(radialPage(items(12), 2).slots.map((x) => x.address), ["t10", "t11"]);
  assert.equal(radialPage(items(12), 3).page, 0, "after the last page comes the first");
  // the next slice (the last of n) sits at the bottom (π/2); without one, the first slice is at the top
  const n = 6, bottom = sliceAngle(n - 1, n, true) % (2 * Math.PI);
  assert.ok(Math.abs(bottom - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(sliceAngle(0, 3, false) + Math.PI / 2) < 1e-9);
});

const world = (n = 3) => ({
  rooms: [{ id: "r1", name: "api", machine: null }],
  people: Array.from({ length: n }, (_, i) => ({ address: `t${i}`, room: "r1", name: `A${i}`, app: "claude-code", state: "idle" })),
  shells: [{ address: "s1", room: "r1", title: "zsh", embedded: true }],
});
const clock = { t: 1000 };
const later = (ms) => { clock.t += ms; };
const make = (state, calls = [], { request, timers, actions = {} } = {}) => {
  const pins = [];
  const r = new QuickRadial({
    host: document.getElementById("ui"), getState: () => state, connected: () => true, now: () => clock.t, ...(timers ? { timers } : {}),
    request: request ?? (async (op, args) => { calls.push([op, args]); return {}; }),
    tags: { pin: (a) => pins.push(a), anchor: () => ({ x: 10, y: 20 }) },
    actions: { hire: (id) => calls.push(["hire", id]), forget: (a) => calls.push(["forget", a]), ...actions },
  });
  return { r, pins, calls };
};
const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
const enter = (el) => el.dispatchEvent(new dom.window.Event("pointerenter"));

test("radial: Find top, Hire left, Dismiss right, Close bottom; hire opens the form for that space", () => {
  const { r, calls } = make(world());
  r.open("r1", 600, 400);
  assert.equal(r.isOpen, true);
  assert.deepEqual(r.slices.map((s) => s.kind), ["find", "fire", "close", "hire"]);
  assert.deepEqual(r.slices.map((s) => s.a), [-Math.PI / 2, 0, Math.PI / 2, Math.PI]);
  assert.equal(r.ring.querySelectorAll(".radial-icon").length, 4);
  click(r.slices[3].path);
  assert.equal(r.isOpen, false);
  assert.deepEqual(calls, [["hire", "r1"]]);
});

test("radial: close asks in place, the second click closes the space", async () => {
  const { r, calls } = make(world());
  r.open("r1", 600, 400);
  click(r.slices[2].path);
  assert.equal(r.isOpen, true);
  assert.equal(r.confirm, "close");
  assert.ok(r.slices[2].lab.classList.contains("danger"));
  click(r.slices[2].path);
  await tick();
  assert.equal(r.isOpen, true, "a double click is not a yes");
  assert.deepEqual(calls, []);
  later(1499); click(r.slices[2].path); await tick();
  assert.deepEqual(calls, [], "still inside the 1.5 s guard");
  later(1); click(r.slices[2].path); await tick();
  assert.equal(r.isOpen, false);
  assert.deepEqual(calls, [["close_room", { roomId: "r1" }]]);
});

test("radial: a closed space reports its agents and terminals (taken before the close) so their memory goes; a failed close reports nothing", async () => {
  const st = world(2), closed = [];
  const { r } = make(st, [], { request: async () => { st.people = []; st.shells = []; return {}; }, actions: { roomClosed: (a) => closed.push(a) } });
  r.open("r1", 600, 400);
  click(r.slices[2].path); later(1500); click(r.slices[2].path); await tick();
  assert.deepEqual(closed, [["t0", "t1", "s1"]]);
  const bad = make(world(2), [], { request: async () => { throw new Error("nope"); }, actions: { roomClosed: (a) => closed.push(a), toast() {} } });
  bad.r.open("r1", 600, 400);
  click(bad.r.slices[2].path); later(1500); click(bad.r.slices[2].path); await tick();
  assert.equal(closed.length, 1);
});

test("radial: the dismiss ring shows logos only, a hover pins the person's tag and draws the line, two clicks dismiss", async () => {
  const { r, pins, calls } = make(world(2));
  r.open("r1", 600, 400);
  click(r.slices[1].path);
  assert.equal(r.level, 2);
  assert.deepEqual(r.slices.map((s) => s.key), ["t0", "t1", "s1"], "agents, then office terminals");
  assert.equal(r.ring.querySelector(".radial-labels").textContent, "", "no names in the ring");
  r.slices[1].path.dispatchEvent(new dom.window.MouseEvent("pointerenter", { clientX: 640, clientY: 380 }));
  assert.equal(pins.at(-1), "t1");
  assert.ok(r.lines.classList.contains("on"));
  later(400); r._line();
  assert.match(r.line.getAttribute("d"), /^M 640\.0 380\.0 .* L 10\.0 20\.0$/, "the link runs from the pointer to the tag");
  assert.ok(r.lines.classList.contains("landed"));
  click(r.slices[1].path);
  assert.equal(r.confirm, "t1");
  assert.match(r.centerEl.textContent, /确认解雇/);
  r._line();
  assert.ok(r.lines.classList.contains("danger"), "the link turns red while it asks");
  click(r.slices[1].path); await tick();
  assert.deepEqual(calls, [["dismiss_check", { address: "t1" }]], "too soon");
  later(1500);
  click(r.slices[1].path);
  await tick();
  assert.deepEqual(calls.slice(1), [["dismiss", { address: "t1" }], ["forget", "t1"]]);
  assert.equal(pins.at(-1), null, "the tag is let go");
});

test("radial: a working agent warns and is dismissed only by a 1.5 s hold after the 1.5 s wait", async () => {
  const st = world(2), calls = [], q = [];
  st.people[1].state = "working";
  const timers = { set: (f, ms) => { q.push({ f, ms }); return q.length; }, clear: (id) => { if (q[id - 1]) q[id - 1].f = null; } };
  const fire = () => { const h = q.filter((x) => x.ms === 1500 && x.f); q.length = 0; for (const x of h) x.f(); };
  const { r } = make(st, calls, { timers, request: async (op, a) => { calls.push([op, a]); return op === "dismiss_check" ? { busy: a.address === "t1", what: null } : {}; } });
  const pd = (el) => el.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
  const up = () => dom.window.dispatchEvent(new dom.window.Event("pointerup"));
  r.open("r1", 600, 400);
  click(r.slices[1].path);
  click(r.slices[1].path); await tick();
  enter(r.slices[1].path);
  assert.match(r.centerEl.textContent, /正在干活/); assert.match(r.centerEl.textContent, /按住/);
  pd(r.slices[1].path); assert.equal(r.holding, null, "not within the first 1.5 s");
  later(1500);
  click(r.slices[1].path); await tick();
  assert.ok(!calls.some((c) => c[0] === "dismiss"), "a click is not enough");
  pd(r.slices[1].path); assert.equal(r.holding?.key, "t1");
  up(); assert.equal(r.holding, null);
  fire(); await tick();
  assert.ok(!calls.some((c) => c[0] === "dismiss"), "let go early: nothing");
  pd(r.slices[1].path); fire(); await tick();
  assert.deepEqual(calls.filter((c) => c[0] !== "dismiss_check"), [["dismiss", { address: "t1" }], ["forget", "t1"]]);
  assert.equal(r.isOpen, false);
  // an idle one stays a click
  r.open("r1", 600, 400); click(r.slices[1].path);
  click(r.slices[0].path); await tick();
  assert.doesNotMatch(r.centerEl.textContent, /按住/);
});

test("radial: more than six people page with next at the bottom; Esc goes back, then closes", () => {
  const { r } = make(world(9));   // 9 agents + 1 terminal = 10 → pages of 5
  r.open("r1", 600, 400);
  click(r.slices[1].path);
  assert.equal(r.slices.length, 6);
  assert.equal(r.slices.at(-1).kind, "next");
  click(r.slices.at(-1).path);
  assert.deepEqual(r.slices.slice(0, 5).map((s) => s.key), ["t5", "t6", "t7", "t8", "s1"]);
  click(r.slices.at(-1).path);
  assert.equal(r.slices[0].key, "t0", "wraps to the first page");
  const esc = { key: "Escape" };
  assert.equal(r.handleKey(esc), true); assert.equal(r.level, 1);
  assert.equal(r.handleKey(esc), true); assert.equal(r.isOpen, false);
});

test("radial: dismiss is off for an empty space; the second ring falls back when everyone is gone", () => {
  const st = world(1);
  const { r } = make(st);
  r.open("r1", 600, 400);
  click(r.slices[1].path);
  assert.equal(r.level, 2);
  st.people = []; st.shells = [];
  r.update();
  assert.equal(r.level, 1);
  assert.equal(r.slices[1].disabled, true);
});

test("space list: Close and Dismiss ignore the confirming click for 1.5 s", async () => {
  const { Dock } = await import("../renderer/ui/dock.js");
  const st = world(1), calls = [];
  const dock = new Dock({ host: document.getElementById("ui"), getState: () => st, getFloor: () => null, request: async (op, a) => { calls.push([op, a]); },
    now: () => clock.t, actions: { forget: () => {} } });
  dock.toggleList(true);
  const btn = (q) => dock.list.querySelector(q);
  click(btn('[data-act="close"]'));
  assert.equal(dock.confirmClose, "r1");
  assert.ok(btn('[data-act="close"]').classList.contains("arming"));
  click(btn('[data-act="close"]')); await tick();
  assert.deepEqual(calls, []);
  later(1500);
  click(btn('[data-act="close"]')); await tick();
  assert.deepEqual(calls, [["close_room", { roomId: "r1" }]]);
  click(btn('[data-act="manage"]'));
  click(btn('[data-act="end"]')); click(btn('[data-act="end"]')); await tick();
  assert.ok(!calls.some((c) => c[0] === "dismiss"), "a double click does not dismiss");
  later(1600); click(btn('[data-act="end"]')); await tick();
  assert.deepEqual(calls.at(-1), ["dismiss", { address: "t0" }]);
});

test("space colours never use the close / dismiss red", async () => {
  const { ZONE_PALETTE } = await import("../renderer/layout.js");
  for (const p of ZONE_PALETTE) {
    const r = ((p.sign >> 16) & 255) / 255, g = ((p.sign >> 8) & 255) / 255, b = (p.sign & 255) / 255;
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    let h = d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    assert.ok(d < 0.15 || (h > 20 && h < 330), `${p.name} looks red (hue ${h.toFixed(0)})`);
  }
});

test("seekPoint: someone on screen and clear of the ring stays put; off-screen or under the ring is brought into view", async () => {
  const { seekPoint } = await import("../renderer/ui/radial.js");
  const ring = { x: 600, y: 400 };
  assert.equal(seekPoint({ x: 200, y: 300 }, ring, 1200, 800), null);
  const p = seekPoint({ x: 1500, y: 300 }, ring, 1200, 800);
  assert.ok(p && p.x > 0 && p.x < 1200 && p.y > 0 && p.y < 800);
  assert.ok(Math.hypot(p.x - ring.x, p.y - ring.y) > 96 + 24, "clear of the ring");
  assert.ok(seekPoint({ x: 610, y: 410 }, ring, 1200, 800), "under the ring");
  assert.ok(seekPoint(null, ring, 1200, 800), "behind the camera");
  const q = seekPoint(null, { x: 200, y: 600 }, 1200, 800);
  assert.ok(q.x > 200 && q.y < 600, "toward the middle of the window");
});

test("radial: a hover on someone out of view slides the camera to them (after a short dwell); someone in view does not", async () => {
  // fake camera: project() maps world (x, z) to NDC (x/10, -z/10); unproject() gives a straight-down ray
  class V {
    constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
    set(x, y, z) { Object.assign(this, { x, y, z }); return this; }
    project() { return this.set(this.x / 10, -this.z / 10, 0.5); }
    unproject() { return this.set(this.x * 10, this.z === -1 ? 10 : -10, -this.y * 10); }
    sub(o) { return this.set(this.x - o.x, this.y - o.y, this.z - o.z); }
  }
  const glides = [];
  const heads = [{ address: "t0", x: 30, y: 1.5, z: 0 }, { address: "t1", x: -4, y: 1.5, z: -2 }];
  const office = { camera: {}, core: { canvas: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 800, right: 1200, bottom: 800 }) } },
    people: { heads: () => heads, where: () => null }, glideBy: (dx, dz) => { glides.push([dx, dz]); return true; } };
  const st = world(2);
  const r = new QuickRadial({ host: document.getElementById("ui"), getState: () => st, request: async () => ({}), now: () => clock.t,
    tags: { pin() {}, anchor: () => null }, getOffice: () => office, THREE: { Vector3: V }, actions: {} });
  r.open("r1", 900, 400);
  click(r.slices[1].path);
  enter(r.slices[0].path);                       // t0 is at NDC x 3: far off to the right
  enter(r.slices[1].path); enter(r.slices[0].path);
  await new Promise((res) => setTimeout(res, 220));
  assert.equal(glides.length, 1, "one slide, after the dwell");
  const [dx] = glides[0];
  assert.ok(dx > 20, `slides right toward them (${dx})`);
  enter(r.slices[1].path);                       // t1 is on screen, left of the ring
  await new Promise((res) => setTimeout(res, 220));
  assert.equal(glides.length, 1, "nothing to find");
  r.close();
});

test("searchTurn: the smallest turn first (left or right), a tilt only when no plain turn will do", async () => {
  const { searchTurn } = await import("../renderer/ui/radial.js");
  const deg = (r) => Math.round((r * 180) / Math.PI);
  let t = searchTurn((yaw, pitch) => pitch === 0 && yaw <= -Math.PI / 5);
  assert.deepEqual([deg(t.yaw), deg(t.pitch)], [-36, 0]);
  t = searchTurn((yaw, pitch) => pitch < 0 && yaw === 0);
  assert.deepEqual([deg(t.yaw), deg(t.pitch)], [0, -4], "a tilt alone when only that works");
  t = searchTurn((yaw, pitch) => (pitch === 0 && deg(yaw) === 6) || pitch !== 0);
  assert.deepEqual([deg(t.yaw), deg(t.pitch)], [6, 0], "a small turn beats a tilt");
  assert.equal(searchTurn(() => false), null);
});

test("camera turnPose / turnInPlace: the camera stays where it is and looks yaw further round; out-of-bounds turns are refused", async () => {
  const { readFile } = await import("node:fs/promises");
  if (!globalThis.THREE) {
    const code = await readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8");
    new Function("window", "self", code + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
  }
  const { createCamera } = await import("../renderer/scene/camera.js");
  const cam = createCamera(1.5);
  const C = cam.camera.position.clone();
  const az = (v) => Math.atan2(v.x - C.x, v.z - C.z);
  const look0 = az({ x: 0, y: 1.2, z: 0 });
  const pose = cam.turnPose(0.15, 0);
  assert.ok(pose.ok, "a small turn stays inside the limits");
  assert.ok(Math.abs(az(pose.target) - look0 - 0.15) < 1e-9, "looks 0.15 rad further round");
  assert.ok(Math.abs(pose.target.y - 1.2) < 1e-9, "the look-at point stays at the target's height");
  assert.equal(cam.turnPose(1.3, 0).ok, false, "a turn that looks off the floor is refused");
  assert.equal(cam.turnPose(0, 0.5).ok, false, "so is a tilt up to the horizon");
});

test("radial: Find opens the people ring; its hub returns; one click on a person opens their drawer", async () => {
  const opened = [];
  const { r, pins, calls } = make(world(2), [], { actions: { open: (a) => opened.push(a) } });
  r.open("r1", 600, 400);
  assert.equal(r.centerEl.textContent, "", "the first hub is empty at rest");
  const hub = r.ring.querySelector(".radial-hub");
  assert.ok(hub.classList.contains("still"));
  enter(hub);
  click(hub);
  assert.equal(r.level, 1, "the first hub does nothing");
  enter(r.slices[0].path);
  assert.match(r.centerEl.textContent, /找人/);
  click(r.slices[0].path);
  assert.equal(r.isOpen, true);
  assert.equal(r.level, 2);
  assert.deepEqual(r.slices.map((s) => s.key), ["t0", "t1", "s1"], "agents, then office terminals");
  assert.match(r.centerEl.textContent, /返回/);
  enter(r.slices[2].path);
  assert.equal(pins.at(-1), "s1", "a hover pins the tag as when dismissing");
  assert.match(r.centerEl.textContent, /zsh/, "the centre names who it is");
  click(r.ring.querySelector(".radial-hub"));
  assert.equal(r.level, 1, "its hub goes back");
  click(r.slices[0].path);
  click(r.slices[2].path);
  await tick();
  assert.equal(r.isOpen, false);
  assert.deepEqual(opened, ["s1"]);
  assert.deepEqual(calls, [], "no dismiss_check, no dismiss");
  // the Dismiss slice still dismisses after a Find
  r.open("r1", 600, 400);
  click(r.slices[1].path);
  click(r.slices[0].path); await tick();
  assert.equal(r.confirm, "t0");
  assert.deepEqual(opened, ["s1"]);
  click(r.ring.querySelector(".radial-hub"));
  assert.equal(r.level, 1);
  assert.equal(r.confirm, null);
});

test("radial: Find in an empty space says nobody and stays on the first ring", () => {
  const st = world(0); st.shells = [];
  const { r } = make(st);
  r.open("r1", 600, 400);
  const find = r.slices[0];
  assert.equal(find.disabled, true);
  assert.ok(find.lab.classList.contains("disabled"));
  enter(find.path);
  assert.match(r.centerEl.textContent, /没有人/);
  click(find.path);
  assert.equal(r.isOpen, true);
  assert.equal(r.level, 1);
});

test("radial mods ring: a mod whose id is \"manage\" or \"next\" has its own slice key; hovering Manage lights only Manage", () => {
  const mod = (id) => ({ id, name: id.toUpperCase(), icon: "icon.svg", area: null, enabled: true, status: "running" });
  const st = { rooms: [], people: [], mods: [mod("manage"), mod("next")] };
  const calls = [];
  const { r } = make(st, calls, { actions: { openMod: (id) => calls.push(["openMod", id]), manageMods: () => calls.push(["manage"]) } });
  r.openMods(600, 400);
  const keys = r.slices.map((s) => s.key);
  assert.deepEqual(keys, ["mod:manage", "mod:next", "manage"]);
  assert.equal(new Set(keys).size, keys.length);
  const manage = r.slices.find((s) => s.kind === "manage");
  enter(manage.path);
  assert.deepEqual(r.slices.map((s) => s.path.classList.contains("hover")), [false, false, true]);
  click(r.slices[0].path);
  assert.deepEqual(calls, [["openMod", "manage"]]);
});

test("radial mods ring: only area-less enabled mods plus Manage; Manage alone with no mods; 7 mods page like people", () => {
  const mod = (id, extra = {}) => ({ id, name: id.toUpperCase(), icon: "icon.svg", area: null, enabled: true, status: "running", ...extra });
  const st = { rooms: [], people: [], mods: [mod("a"), mod("b", { area: "near" }), mod("c", { enabled: false }), mod("d", { status: "invalid" }), mod("e")] };
  const calls = [];
  const { r } = make(st, calls, { actions: { openMod: (id) => calls.push(["openMod", id]), manageMods: () => calls.push(["manage"]) } });
  r.openMods(600, 400);
  assert.equal(r.isOpen, true);
  assert.deepEqual(r.slices.map((s) => s.key), ["mod:a", "mod:e", "manage"]);
  assert.equal(r.ring.querySelector("img").getAttribute("src"), "shinazabu-mod://a/icon.svg");
  click(r.slices[1].path);
  assert.equal(r.isOpen, false);
  r.openMods(600, 400); click(r.slices[2].path);
  assert.deepEqual(calls, [["openMod", "e"], ["manage"]]);
  st.mods = [];
  r.openMods(600, 400);
  assert.deepEqual(r.slices.map((s) => s.key), ["manage"]);
  r.close();
  st.mods = Array.from({ length: 7 }, (_, i) => mod(`m${i}`));
  r.openMods(600, 400);
  assert.deepEqual(r.slices.map((s) => s.key), ["mod:m0", "mod:m1", "mod:m2", "mod:m3", "mod:m4", "next"]);
  click(r.slices[5].path);
  assert.deepEqual(r.slices.map((s) => s.key), ["mod:m5", "mod:m6", "manage", "next"]);
  r.handleKey({ key: "Escape" });
  assert.equal(r.isOpen, false);
});

const unreadMod = (id, unread = 0, extra = {}) => ({ id, name: id.toUpperCase(), icon: "icon.svg", area: null, enabled: true, status: "running", unread, ...extra });

test("radial mods ring: mods with unread come first, each with its count; the order holds while the ring is open", () => {
  const st = { rooms: [], people: [], mods: [...Array.from({ length: 7 }, (_, i) => unreadMod(`m${i}`)), unreadMod("chat", 4), unreadMod("mail", 120)] };
  const { r } = make(st);
  r.openMods(600, 400);
  assert.deepEqual(r.slices.map((s) => s.key), ["mod:mail", "mod:chat", "mod:m0", "mod:m1", "mod:m2", "next"]);
  assert.deepEqual(r.slices.map((s) => s.lab.querySelector(".radial-count")?.textContent ?? null), ["99+", "4", null, null, null, null]);
  enter(r.slices[1].path);
  assert.match(r.centerEl.textContent, /CHAT.*4 条未读/);
  st.mods.find((m) => m.id === "m2").unread = 500; st.mods.find((m) => m.id === "chat").unread = 0;
  r.update();
  assert.deepEqual(r.slices.map((s) => s.key), ["mod:mail", "mod:chat", "mod:m0", "mod:m1", "mod:m2", "next"], "nothing moves under the pointer");
  assert.deepEqual(r.slices.map((s) => s.lab.querySelector(".radial-count")?.textContent ?? null), ["99+", null, null, null, "99+", null]);
  r.close(); r.openMods(600, 400);
  assert.deepEqual(r.slices.slice(0, 2).map((s) => s.key), ["mod:m2", "mod:mail"]);
  r.close();
});

test("radial mods ring: its centre is not Find: it says Mods, hovered too, and a click there does nothing", () => {
  const { r } = make({ ...world(2), mods: [unreadMod("chat", 4)] });
  r.openMods(600, 400);
  const hub = r.ring.querySelector(".radial-hub");
  assert.match(r.centerEl.textContent, /模组/);
  enter(hub);
  assert.match(r.centerEl.textContent, /模组/);
  assert.doesNotMatch(r.centerEl.textContent, /找人|没有人/);
  click(hub);
  assert.equal(r.isOpen, true); assert.equal(r.level, 1);
  assert.deepEqual(r.slices.map((s) => s.key), ["mod:chat", "manage"]);
  r.close();
});
