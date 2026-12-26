import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { GRADIENT_DATA, Fader, LightRegistry, POINT_LIGHT_MAX, fireFactor, SHOP_TIMING, mulberry32 } from "../renderer/scene/style.js";
import { parseTime, overlayPreset, OVERCAST } from "../renderer/scene/weather.js";
import { PRESETS, PRESET_NAMES, pickPreset, normalizePreset, composeWeather } from "./with-azabu.js";
import { createCamera, clampTarget, portraitScale, CAMERA, ORBIT, MIN_POLAR, wheelIntent, wheelClassifier, zoomOffset, panDelta, VIEWS } from "../renderer/scene/camera.js";
import { RENDER } from "../renderer/scene/core.js";
import { deriveView, parseFloor, normBounds } from "../renderer/scene/bounds.js";

const at = (hh, mm = 0) => hh * 60 + mm;

test("gradient map data is exactly Prompt v4 §7", () => {
  assert.deepEqual([...GRADIENT_DATA], [0, 0, 0, 0, 130, 190, 255, 255]);
  assert.equal(GRADIENT_DATA.length, 8);
  assert.ok(GRADIENT_DATA.slice(0, 4).every((v) => v === 0), "first four cells must be 0");
});

test("preset selection by local hour (boundaries inclusive at start)", () => {
  const cases = [
    [at(5, 59), "night"], [at(6), "mist"], [at(8, 59), "mist"], [at(9), "day"],
    [at(16, 59), "day"], [at(17), "dusk"], [at(18, 59), "dusk"], [at(19), "night"],
    [at(23, 30), "night"], [at(0), "night"], [at(12), "day"],
  ];
  for (const [m, want] of cases) assert.equal(pickPreset({ minutes: m }), want, `minutes ${m}`);
});

test("rain / snow flags only replace the night preset", () => {
  assert.equal(pickPreset({ minutes: at(22), flags: { rain: true } }), "rainNight");
  assert.equal(pickPreset({ minutes: at(3), flags: { snow: true } }), "snowNight");
  assert.equal(pickPreset({ minutes: at(3), flags: { snow: true, rain: true } }), "snowNight");
  assert.equal(pickPreset({ minutes: at(12), flags: { rain: true } }), "day");
});

test("overrides: weather wins, time replaces the clock, junk is ignored", () => {
  assert.equal(pickPreset({ minutes: at(12), override: { weather: "rainNight" } }), "rainNight");
  assert.equal(pickPreset({ minutes: at(12), override: { weather: "dusk" } }), "dusk");
  assert.equal(pickPreset({ minutes: at(12), override: { time: "21:30" } }), "night");
  assert.equal(pickPreset({ minutes: at(12), override: { time: "07:05" } }), "mist");
  assert.equal(pickPreset({ minutes: at(22), override: { time: "21:30" }, flags: { rain: true } }), "rainNight");
  assert.equal(pickPreset({ minutes: at(12), override: { weather: "hail", time: "25:00" } }), "day");
  assert.equal(parseTime("24:00"), null); assert.equal(parseTime("7:5"), null); assert.equal(parseTime("07:05"), 425);
  assert.equal(normalizePreset("NIGHT"), "night"); assert.equal(normalizePreset(42), null);
});

test("presets carry the §4 table values", () => {
  assert.deepEqual(PRESET_NAMES, ["rainNight", "snowNight", "day", "dusk", "mist", "night"]);
  const d = PRESETS.day;
  assert.deepEqual(d.sky, ["#5b95cf", "#9fc3e3", "#d9cfbf"]);
  assert.deepEqual([d.fog.color, d.fog.density], [0xa9c4dc, 0.0045]);
  assert.deepEqual([d.ambient.color, d.ambient.intensity], [0xb8c4e2, 0.32]);
  assert.deepEqual([d.hemi.sky, d.hemi.ground, d.hemi.intensity], [0xbcd2f4, 0x7a6c5e, 0.2]);
  assert.deepEqual([d.dir.color, d.dir.intensity, d.dir.position, d.dir.shadow], [0xffeccc, 0.5, [-13, 17, 9], true]);
  assert.equal(PRESETS.dusk.skyMid, 0.55);
  assert.deepEqual(PRESETS.dusk.dir.position, [-15, 10, 13]);
  assert.deepEqual(PRESETS.mist.fog.levels, { light: 0.0075, medium: 0.0135, heavy: 0.018 });
  for (const n of ["snowNight", "night"]) {
    for (const k of ["sky", "fog", "ambient", "hemi"]) assert.deepEqual(PRESETS[n][k], PRESETS.rainNight[k], `${n}.${k} same as rainNight`);
    assert.equal(PRESETS[n].dir.shadow, false);
  }
});

const fakePoint = () => ({ intensity: 0, position: { set() {} } });
const P = { color: 0xffd9a0, intensity: 0.8, distance: 7, x: 0, y: 2, z: 0 };

test("light registry refuses the 13th point light", () => {
  const reg = new LightRegistry({ makePoint: (c, i) => ({ ...fakePoint(), intensity: i }) });
  for (let i = 0; i < POINT_LIGHT_MAX; i++) reg.add({ type: "stall", name: `l${i}`, point: { ...P } });
  assert.equal(reg.pointCount, 12);
  assert.throws(() => reg.add({ type: "stall", name: "l12", point: { ...P } }), RangeError);
  assert.equal(reg.pointCount, 12);
  reg.add({ type: "stall", name: "glow-only" }); // emissive-only lamps are always allowed
  assert.throws(() => new LightRegistry({ max: 20, makePoint: fakePoint }).add({ type: "fire", point: { ...P, intensity: 2 } }), RangeError);
  assert.throws(() => new LightRegistry({ makePoint: fakePoint }).add({ type: "fire", point: { ...P, distance: 12 } }), RangeError);
  assert.throws(() => new LightRegistry({ makePoint: fakePoint }).add({ type: "flicker" }), /explicit/);
  assert.throws(() => new LightRegistry({ makePoint: fakePoint }).add({ type: "neon" }), /unknown/);
});

test("fire breathing stays within ±4%; shop lamps fade 2.2 s and keep 8% point light", () => {
  for (let t = 0; t < 60; t += 0.013) { const k = fireFactor(t, 1.234); assert.ok(k >= 0.96 && k <= 1.04, `k=${k}`); }
  const reg = new LightRegistry({ makePoint: (c, i) => ({ ...fakePoint(), intensity: i }), random: mulberry32(1) });
  const lamp = reg.add({ type: "shop", point: { ...P }, cycle: false });
  assert.equal(lamp.light.intensity, 0.8);
  reg.setOn(lamp, false);
  reg.update(1.1, 1.1);
  assert.ok(lamp.light.intensity < 0.8 && lamp.light.intensity > 0.8 * SHOP_TIMING.offPoint);
  reg.update(1.2, 2.3);
  assert.ok(Math.abs(lamp.light.intensity - 0.8 * SHOP_TIMING.offPoint) < 1e-9);
  for (let i = 0; i < 100; i++) reg.update(0.5, 3 + i);  // cycle:false never switches itself
  assert.ok(Math.abs(lamp.light.intensity - 0.8 * SHOP_TIMING.offPoint) < 1e-9);
  const stall = reg.add({ type: "stall", point: { ...P } });
  for (let i = 0; i < 50; i++) reg.update(0.05, i * 0.05);
  assert.equal(stall.light.intensity, 0.8);
});

test("camera and renderer constants match Prompt v4 §3–§4", () => {
  assert.deepEqual(CAMERA, { fov: 30, near: 0.5, far: 800, position: [27, 23, 31], target: [0, 1.2, 0] });
  assert.deepEqual({ ...ORBIT }, { dampingFactor: 0.07, minDistance: 13, maxDistance: 85, maxPolarAngle: 0.48 * Math.PI, rotateSpeed: 0.6, zoomSpeed: 0.8, panSpeed: 0.6 });
  assert.deepEqual({ ...RENDER.bloom }, { strength: 0.7, radius: 0.5, threshold: 0.78 });
  assert.equal(portraitScale(1.5), 1); assert.ok(Math.abs(portraitScale(0.5) - 1.55) < 1e-12);
  const tgt = { x: 9, y: -1, z: 0 }, cam = { x: 30, y: 20, z: 30 };
  assert.equal(clampTarget(tgt, cam), true);
  assert.deepEqual([tgt, cam], [{ x: 7, y: 0, z: 0 }, { x: 28, y: 21, z: 30 }]);
  assert.equal(clampTarget(tgt, cam), false);
});

test("camera pitch: at most 45° above the floor; the default view is inside it", () => {
  assert.equal(MIN_POLAR, Math.PI / 4);
  const off = [CAMERA.position[0] - CAMERA.target[0], CAMERA.position[1] - CAMERA.target[1], CAMERA.position[2] - CAMERA.target[2]];
  const polar = Math.acos(off[1] / Math.hypot(...off));
  assert.ok(polar > MIN_POLAR && polar < ORBIT.maxPolarAngle);
  for (const [k, v] of Object.entries(VIEWS)) if (v.polar != null) assert.ok(v.polar >= MIN_POLAR, `view ${k} within the cap`);
});

test("wheel bursts keep their first intent: no zoom mid-swipe, no pan mid-notches; pinch per event", () => {
  const c = wheelClassifier(150);
  const tp = (dy, dx = 0) => ({ ctrlKey: false, deltaY: dy, deltaX: dx, wheelDeltaY: -3 * dy, deltaMode: 0 });
  assert.equal(c(tp(2), 0), "pan");
  assert.equal(c(tp(40), 16), "pan", "a 40 px trackpad delta inside a swipe stays a pan");
  assert.equal(c(tp(120), 32), "pan");
  assert.equal(c(tp(40), 400), "wheel", "a lone notch after a pause is a mouse");
  assert.equal(c(tp(60), 420), "wheel", "an accelerated notch in the same run keeps zooming");
  assert.equal(c(tp(10, 3), 440), "pan", "a sideways part makes it a pan");
  assert.equal(c({ ctrlKey: true, deltaY: 3, deltaX: 0 }, 450), "pinch");
});

test("wheel: pinch (ctrl) and mouse notches zoom; two-finger drags pan", () => {
  assert.equal(wheelIntent({ ctrlKey: true, deltaY: 3, deltaX: 0 }), "pinch");
  assert.equal(wheelIntent({ ctrlKey: false, deltaY: 100, deltaX: 0, wheelDeltaY: -120, deltaMode: 0 }), "wheel");
  assert.equal(wheelIntent({ ctrlKey: false, deltaY: 3, deltaX: 0, deltaMode: 1 }), "wheel", "line mode is a mouse");
  assert.equal(wheelIntent({ ctrlKey: false, deltaY: 7, deltaX: 0, wheelDeltaY: -21, deltaMode: 0 }), "pan");
  assert.equal(wheelIntent({ ctrlKey: false, deltaY: 0, deltaX: 12, wheelDeltaY: 0, deltaMode: 0 }), "pan");
  assert.equal(wheelIntent({ ctrlKey: false, deltaY: 40, deltaX: 4, wheelDeltaY: -120, deltaMode: 0 }), "pan", "a sideways part means a trackpad");
});

test("zoomOffset keeps the direction and the distance limits", () => {
  const o = zoomOffset({ x: 0, y: 30, z: 40 }, 0.5, 13, 85);
  assert.ok(Math.abs(Math.hypot(o.x, o.y, o.z) - 25) < 1e-9); assert.ok(Math.abs(o.y / o.z - 0.75) < 1e-12);
  assert.ok(Math.abs(Math.hypot(...Object.values(zoomOffset({ x: 0, y: 30, z: 40 }, 0.01, 13, 85))) - 13) < 1e-9);
  assert.ok(Math.abs(Math.hypot(...Object.values(zoomOffset({ x: 0, y: 30, z: 40 }, 99, 13, 85))) - 85) < 1e-9);
});

test("panDelta: the floor follows the fingers (page-scroll deltas) whatever the azimuth", () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
  // camera on +z looking at −z (az = 0): deltaX > 0 → view moves right (+x); deltaY > 0 → view moves toward the camera (+z)
  let d = panDelta(10, 0, 0, 0.1); near(d.x, 1); near(d.z, 0);
  d = panDelta(0, 10, 0, 0.1); near(d.x, 0); near(d.z, 1);
  // camera on +x (az = π/2): screen right is −z, toward the camera is +x
  d = panDelta(10, 0, Math.PI / 2, 0.1); near(d.x, 0); near(d.z, -1);
  d = panDelta(0, 10, Math.PI / 2, 0.1); near(d.x, 1); near(d.z, 0);
  // tilted camera: a vertical drag covers 1/sin(elevation) on the floor so the floor keeps up with the fingers
  d = panDelta(0, 10, 0, 0.1, Math.PI / 6); near(d.z, 2);
});

test("floor bounds: 20×20 reproduces Prompt v4 (target clamp widened to ±13); larger floors scale by max(w,d)/20", () => {
  const v = deriveView({ minX: -10, maxX: 10, minZ: -10, maxZ: 10 });
  assert.equal(v.s, 1);
  assert.deepEqual(v.clamp, { x: [-13, 13], y: [0, 4], z: [-13, 13] });   // ±13, wider than Prompt v4's ±7 (two drawers open)
  assert.deepEqual([v.minDistance, v.maxDistance, v.far], [13, 85, 800]);
  assert.deepEqual(v.shadow, { extent: 15, near: 1, far: 60 });
  assert.equal(v.fogScale, 0.5); assert.equal(v.skyR, 120);
  assert.deepEqual(v.mist, { x: [-6.5, 6.5], z: [-6.5, 6.5] });

  const w = deriveView(parseFloor("32x24"));
  assert.equal(w.s, 1.6);
  assert.deepEqual(w.clamp.x.map((x) => +x.toFixed(9)), [-20.8, 20.8]);
  assert.deepEqual(w.clamp.z.map((x) => +x.toFixed(9)), [-15.6, 15.6]);
  assert.deepEqual(w.clamp.y, [0, 4]);
  assert.deepEqual([w.minDistance, w.maxDistance, w.shadow.extent, w.shadow.far].map((x) => +x.toFixed(9)), [20.8, 136, 24, 96]);
  assert.equal(w.fogScale, 0.5 / 1.6);

  const off = deriveView({ minX: 0, maxX: 20, minZ: -4, maxZ: 16 });  // off-centre floor: clamp follows its centre
  assert.deepEqual(off.center, { x: 10, z: 6 });
  assert.deepEqual(off.clamp.x, [-3, 23]);
  assert.equal(parseFloor("3x3"), null); assert.equal(parseFloor("abc"), null);
  assert.deepEqual(normBounds({ minX: 1, maxX: 1, minZ: 0, maxZ: 10 }), { minX: -1, maxX: 3, minZ: 0, maxZ: 10 });
});

test("light registry remove/clear free point-light slots and dispose resources", () => {
  const disposed = [];
  const parent = { kids: new Set(), add(o) { this.kids.add(o); }, remove(o) { this.kids.delete(o); } };
  const mk = () => ({ intensity: 0, position: { set() {} }, parent: null, dispose() { disposed.push("light"); } });
  const reg = new LightRegistry({ makePoint: (c, i) => { const l = mk(); l.intensity = i; return l; } });
  const sprite = () => { const o = { material: { opacity: 1, dispose() { disposed.push("mat"); } }, parent }; parent.add(o); return o; };
  const pt = () => ({ ...P, parent: { add(l) { l.parent = parent; parent.add(l); } } });
  const lamps = [];
  const pool = () => { const o = { material: { opacity: 1, dispose() { disposed.push("poolmat"); } }, geometry: { dispose() { disposed.push("poolgeo"); } }, parent }; parent.add(o); return o; };
  for (let i = 0; i < POINT_LIGHT_MAX; i++) lamps.push(reg.add({ type: "stall", point: pt(), sprites: [sprite()], pools: [pool()] }));
  assert.throws(() => reg.add({ type: "stall", point: pt() }), RangeError);
  assert.equal(reg.remove(lamps[0]), true);
  assert.equal(reg.remove(lamps[0]), false);
  assert.equal(reg.pointCount, 11);
  assert.equal(reg.lamps.length, 11);
  assert.equal(parent.kids.has(lamps[0].light), false);
  assert.equal(parent.kids.size, 11 * 3);
  assert.ok(disposed.includes("poolgeo") && disposed.includes("poolmat"), "pool geometry and material disposed");
  assert.ok(disposed.includes("mat") && disposed.includes("light"));
  reg.add({ type: "stall", point: pt() });
  assert.equal(reg.pointCount, 12);
  reg.clear();
  assert.equal(reg.pointCount, 0);
  assert.equal(reg.lamps.length, 0);
  for (let i = 0; i < POINT_LIGHT_MAX; i++) reg.add({ type: "stall", point: pt() });
  assert.equal(reg.pointCount, 12);
});

test("fader delete/clear drop references", () => {
  const f = new Fader();
  const m = { transparent: false, opacity: 1 }, o = { visible: true };
  f.material(m); f.hideWhenFaded(o);
  f.delete(m); f.delete(o);
  assert.equal(f.mats.size + f.hide.size, 0);
  f.material(m); f.hideWhenFaded(o); f.clear();
  assert.equal(f.mats.size + f.hide.size, 0);
  f.update(1, 0.3); // nothing left to touch
  assert.equal(o.visible, true);
});

test("setFloorBounds does not reframe by default", async () => {
  if (!globalThis.THREE) {
    const code = await (await import("node:fs/promises")).readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8");
    new Function("window", "self", code + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
  }
  const cam = createCamera(1.5);
  const calls = [];
  const orig = cam.setView; // api.setView is looked up on api at call time
  cam.setView = (n) => { calls.push(n); return orig(n); };
  cam.setFloorBounds({ minX: -16, maxX: 16, minZ: -12, maxZ: 12 });
  assert.deepEqual(calls, []);
  cam.setFloorBounds({ minX: -16, maxX: 16, minZ: -12, maxZ: 12 }, { reframe: true });
  assert.deepEqual(calls, ["default"]);
});

test("real weather: compose time-of-day preset with rain / snow / fog", () => {
  const c = (h, real, override) => composeWeather({ minutes: at(h), real, override });
  assert.deepEqual(c(22, null), { name: "night", overlay: null });
  assert.deepEqual(c(22, { kind: "rain", fog: null }), { name: "rainNight", overlay: null }, "night rain = the rainNight preset as is");
  assert.deepEqual(c(2, { kind: "snow", fog: "medium" }), { name: "snowNight", overlay: { precip: null, fog: "medium" } });
  assert.deepEqual(c(12, { kind: "snow", fog: null }), { name: "day", overlay: { precip: "snow", fog: null } });
  assert.deepEqual(c(18, { kind: "rain", fog: "light" }), { name: "dusk", overlay: { precip: "rain", fog: "light" } });
  assert.deepEqual(c(22, { kind: "fog", fog: "heavy" }), { name: "night", overlay: { precip: null, fog: "heavy" } });
  assert.deepEqual(c(12, { kind: "fog", fog: null }), { name: "day", overlay: { precip: null, fog: "light" } }, "fog is at least light");
  assert.deepEqual(c(12, { kind: null, fog: null }), { name: "day", overlay: null });
  assert.deepEqual(c(12, { kind: "rain" }, { weather: "dusk" }), { name: "dusk", overlay: null }, "--weather wins outright");
  assert.deepEqual(c(12, { kind: "rain" }, { time: "23:00" }), { name: "rainNight", overlay: null }, "--time only replaces the clock");
});

test("overlayPreset: overcast rain/snow and fog levels; PRESETS untouched", () => {
  const day = PRESETS.day, before = JSON.stringify(day);
  assert.equal(overlayPreset(day, null), day);
  const r = overlayPreset(day, { precip: "rain", fog: null });
  assert.equal(r.particles, "rain"); assert.equal(r.dir.shadow, false);
  assert.ok(Math.abs(r.dir.intensity - day.dir.intensity * OVERCAST.sun) < 1e-12);
  assert.notEqual(r.sky[0], day.sky[0]); assert.match(r.sky[0], /^#[0-9a-f]{6}$/);
  assert.equal(r.fog.density, day.fog.density, "rain alone keeps the fog density");
  const f = overlayPreset(PRESETS.night, { precip: null, fog: "heavy" });
  assert.equal(f.fog.density, PRESETS.mist.fog.levels.heavy); assert.equal(f.particles, "mist"); assert.equal(f.farEvent, null);
  assert.equal(f.dir.shadow, PRESETS.night.dir.shadow, "fog alone keeps the light");
  assert.notEqual(f.sky[0], PRESETS.night.sky[0], "the sky fades into the fog");
  const sf = overlayPreset(day, { precip: "snow", fog: "medium" });
  assert.equal(sf.particles, "snow"); assert.equal(sf.fog.density, PRESETS.mist.fog.levels.medium);
  assert.equal(JSON.stringify(day), before);
});

test("a wheel burst is one user gesture: start, a change per event, end after the burst (the tour's camera lesson)", async () => {
  if (!globalThis.THREE) {
    const code = await (await import("node:fs/promises")).readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8");
    new Function("window", "self", code + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
  }
  const T = globalThis.THREE, saved = T.OrbitControls;
  T.OrbitControls = class extends T.EventDispatcher {
    constructor(object) { super(); this.object = object; this.target = new T.Vector3(); this.enabled = true; }
    update() {} dispose() {} getPolarAngle() { return 1; }
  };
  try {
    const cam = createCamera(1.5);
    let wheel = null;
    const dom = { clientHeight: 800, addEventListener: (type, fn) => { if (type === "wheel") wheel = fn; }, removeEventListener() {} };
    const c = cam.attach(dom), seen = [];
    for (const type of ["start", "change", "end"]) c.addEventListener(type, () => seen.push(type));
    const ev = (dy) => ({ ctrlKey: false, deltaY: dy, deltaX: 0, wheelDeltaY: -120, deltaMode: 0, preventDefault() {}, stopImmediatePropagation() {} });
    wheel(ev(100)); wheel(ev(100));
    assert.deepEqual(seen, ["start", "change", "change"]);
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(seen, ["start", "change", "change", "end"]);
    cam.dispose();
  } finally { T.OrbitControls = saved; }
});

// ---------------------------------------------------------------- mod areas on the floors (modplots.js)

async function modSetup() {
  if (!globalThis.THREE) {
    const code = await (await import("node:fs/promises")).readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8");
    new Function("window", "self", code + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
  }
  if (!globalThis.document) {
    const grad = { addColorStop() {} };
    const ctx = new Proxy({}, {
      get: (t, k) => (k in t ? t[k] : k === "createLinearGradient" || k === "createRadialGradient" ? () => grad : () => {}),
      set: (t, k, v) => { t[k] = v; return true; },
    });
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  }
  const T = globalThis.THREE;
  const { buildFloor } = await import("../renderer/themes/azabu/floor.js");
  const { createModPlots, nearestThing } = await import("../renderer/scene/modplots.js");
  const { AreaAnimator } = await import("../renderer/scene/modarea.js");
  const { toon } = await import("../renderer/scene/style.js");
  const scene = new T.Scene();
  const floor = (center) => buildFloor({ scene, lights: new LightRegistry(), fader: new Fader(), weather: { name: "day", roofs: [] }, now: () => new Date(2026, 11, 4, 12) }, { w: 20, d: 20, center });
  const AREA = { model: "area.glb", entry: "Printer", glass: true, states: { idle: { clip: "wait" }, busy: { clip: "work" } }, events: { ping: { play: "beep" } }, bindings: [{ count: "unread", show: ["Paper1", "Paper2"] }] };
  /** A 0.8 m model: a base box and a Printer node holding its own box; two paper sheets for the unread binding. */
  const model = () => {
    const root = new T.Group();
    const base = new T.Mesh(new T.BoxGeometry(1.2, 0.4, 0.8), toon(0x6c7a89)); base.position.y = 0.2; base.name = "Base";
    const entry = new T.Group(); entry.name = "Printer"; entry.position.set(0.3, 0.4, 0);
    const body = new T.Mesh(new T.BoxGeometry(0.4, 0.4, 0.4), toon(0xd8d2c6)); body.position.y = 0.2; entry.add(body);
    const p1 = new T.Object3D(); p1.name = "Paper1"; const p2 = new T.Object3D(); p2.name = "Paper2";
    root.add(base, entry, p1, p2);
    return root;
  };
  const clip = (name) => new T.AnimationClip(name, 1, [new T.NumberKeyframeTrack("Base.position[x]", [0, 1], [0, 0.1])]);
  const clips = ["wait", "work", "beep"].map(clip);
  const loads = [], results = [];
  let answer = (url, area) => { const root = model(); return { root, animator: new AreaAnimator(root, clips, area), fits: ["near", "meeting"] }; };
  const load = async (url, area) => { loads.push(url); return answer(url, area); };
  const plots = createModPlots({ load, onResult: (r) => results.push(r) });
  const mod = (o = {}) => ({ id: "printer", name: "Printer", version: "1.0.0", icon: null, area: "near", glass: true, manifestArea: AREA, enabled: true, consented: true, status: "running", reason: null, log: [], unread: 0, state: "idle", entries: [], ...o });
  const tall = (f) => { let hi = 0; f.group.getObjectByName("plot-near").traverse((o) => { if (o.isMesh && !o.userData.outline) { o.updateWorldMatrix(true, false); hi = Math.max(hi, new T.Box3().setFromObject(o).max.y); } }); return hi > 1; };
  return { T, scene, floor, plots, mod, loads, results, tall, nearestThing, setAnswer: (f) => { answer = f; }, model, clips, AREA };
}

test("setMods puts the model in both floors' near plot and restores plants when the mod is disabled", async () => {
  const { floor, plots, mod, loads, results, tall } = await modSetup();
  const a = floor({ x: 0, z: 0 }), b = floor({ x: 40, z: 0 });
  plots.attach(a); plots.attach(b);
  assert.ok(tall(a) && tall(b), "default plants");
  plots.setMods([mod()]);
  await plots.settled();
  plots.setMods([mod()]);                                  // the same world again: nothing reloads
  await plots.settled();
  assert.deepEqual(loads, ["shinazabu-mod://printer/area.glb"], "loaded once for both floors");
  assert.deepEqual(results, [{ id: "printer", fits: ["near", "meeting"] }]);
  const ga = a.modSlotGroup("near"), gb = b.modSlotGroup("near");
  assert.ok(ga && gb && ga !== gb);
  assert.equal(ga.children.length, 1); assert.equal(gb.children.length, 1);
  const ma = ga.children[0].getObjectByName("Base"), mb = gb.children[0].getObjectByName("Base");
  assert.notEqual(ma, mb, "a clone per floor");
  assert.equal(ma.geometry, mb.geometry, "clones share geometry");
  assert.ok(!tall(a) && !tall(b), "plants gone");
  assert.equal(a.modSlotGroup("meeting"), null);
  let freed = false; ma.geometry.addEventListener("dispose", () => { freed = true; });
  plots.setMods([mod({ enabled: false })]);
  assert.equal(a.modSlotGroup("near"), null); assert.equal(b.modSlotGroup("near"), null);
  assert.ok(tall(a) && tall(b), "plants back");
  assert.equal(freed, true, "the model is freed when no longer used");
  // a floor rebuilt later (attach) gets the area again
  plots.setMods([mod()]); await plots.settled();
  const c = floor({ x: 80, z: 0 }); plots.attach(c);
  assert.equal(c.modSlotGroup("near").children.length, 1);
  assert.equal(loads.length, 2, "re-enabled: loaded again");
  plots.detach(c); c.dispose();
  plots.dispose(); a.dispose(); b.dispose();
});

test("a box-sized model fills either plot's mod box exactly; its front (+z) faces where people come from: the office (-z) on the near plot, the door (+z) in the meeting room", async () => {
  const { T, floor, plots, mod, setAnswer, clips } = await modSetup();
  const { AreaAnimator } = await import("../renderer/scene/modarea.js");
  const { planFloor, modBox } = await import("../renderer/themes/azabu/floorplan.js"), { MOD_BOX } = await import("../renderer/scene/modbox.js");
  const { toon } = await import("../renderer/scene/style.js");
  // a model exactly the box's size (3.8 along its x, 3.0 along its front axis z), 1.0 high, its origin at the box centre
  const big = () => {
    const root = new T.Group();
    const m = new T.Mesh(new T.BoxGeometry(MOD_BOX.w, 1, MOD_BOX.d), toon(0x6c7a89)); m.position.y = 0.5; m.name = "Printer";
    root.add(m);
    return root;
  };
  setAnswer((url, area) => { const root = big(); return { root, animator: new AreaAnimator(root, clips, area), fits: ["near", "meeting"] }; });
  const center = { x: 3, z: -5 }, f = floor(center); plots.attach(f);
  const P = planFloor(20, 20);
  const worldBox = (which) => { const b = modBox(P.plots[which], which); return { x0: b.x0 + center.x, x1: b.x1 + center.x, z0: b.z0 + center.z, z1: b.z1 + center.z }; };
  const fitsIn = (root, b) => {
    root.updateWorldMatrix(true, true);
    const bb = new T.Box3().setFromObject(root), e = 1e-6;
    assert.ok(bb.min.x >= b.x0 - e && bb.max.x <= b.x1 + e && bb.min.z >= b.z0 - e && bb.max.z <= b.z1 + e, `${JSON.stringify([bb.min, bb.max])} vs ${JSON.stringify(b)}`);
    return bb;
  };
  for (const which of ["near", "meeting"]) {
    plots.setMods([mod({ area: which, version: `1.0.${which.length}` })]); await plots.settled();
    const g = f.modSlotGroup(which), root = g.children[0];
    assert.ok(Math.abs(g.rotation.y - (which === "near" ? Math.PI : 0)) < 1e-9, which);
    const bb = fitsIn(root, worldBox(which));
    assert.ok(Math.abs(bb.max.x - bb.min.x - 3.8) < 1e-6 && Math.abs(bb.max.z - bb.min.z - 3.0) < 1e-6, `${which}: filled edge to edge`);
    const front = new T.Vector3(0, 0, 1).applyQuaternion(root.getWorldQuaternion(new T.Quaternion()));
    assert.ok(which === "near" ? front.z < -0.999 : front.z > 0.999, `${which} front ${front.toArray()}`);
  }
  // the unread marker sits above the entry object
  plots.setMods([mod({ area: "near", version: "1.0.4", unread: 3 })]); await plots.settled();
  const root = f.modSlotGroup("near").children[0], sp = root.getObjectByProperty("isSprite", true);
  root.updateWorldMatrix(true, true);
  const eb = new T.Box3().setFromObject(root.getObjectByName("Printer")), sw = sp.getWorldPosition(new T.Vector3());
  assert.ok(sw.y > eb.max.y && Math.abs(sw.x - (eb.min.x + eb.max.x) / 2) < 1e-6 && Math.abs(sw.z - (eb.min.z + eb.max.z) / 2) < 1e-6, "marker centred above the entry");
  plots.dispose(); f.dispose();
});

test("a model that does not fit near is not placed there and reports fits", async () => {
  const { floor, plots, mod, results, setAnswer, model, clips, tall } = await modSetup();
  const { AreaAnimator } = await import("../renderer/scene/modarea.js");
  setAnswer((url, area) => { const root = model(); return { root, animator: new AreaAnimator(root, clips, area), fits: ["meeting"] }; });
  const f = floor({ x: 0, z: 0 }); plots.attach(f);
  plots.setMods([mod()]); await plots.settled();
  assert.equal(f.modSlotGroup("near"), null, "too tall for near");
  assert.ok(tall(f));
  assert.deepEqual(results, [{ id: "printer", fits: ["meeting"] }]);
  plots.setMods([mod({ area: "meeting", glass: false })]); await plots.settled();
  assert.equal(f.modSlotGroup("meeting").children.length, 1, "fits the meeting room");
  assert.equal(results.length, 1, "same version: not reloaded");
  plots.setMods([mod({ area: "meeting", status: "invalid" })]);
  assert.equal(f.modSlotGroup("meeting"), null, "an invalid mod is never placed");
  plots.dispose(); f.dispose();
});

test("a load error leaves the default content and reports the error", async () => {
  const { floor, plots, mod, results, setAnswer, tall } = await modSetup();
  setAnswer(() => ({ error: "model is taller than 2.6 m" }));
  const f = floor({ x: 0, z: 0 }); plots.attach(f);
  plots.setMods([mod()]); await plots.settled();
  assert.equal(f.modSlotGroup("near"), null);
  assert.ok(tall(f));
  assert.deepEqual(results, [{ id: "printer", error: "model is taller than 2.6 m" }]);
  setAnswer(() => { throw new Error("boom"); });
  plots.setMods([mod({ version: "1.0.1" })]); await plots.settled();
  assert.deepEqual(results[1], { id: "printer", error: "boom" }, "a new version loads again; a throw is an error too");
  plots.dispose(); f.dispose();
});

test("unread marker appears at 1, shows 99+ over 99, hides at 0; state, events and unread drive the animator", async () => {
  const { floor, plots, mod } = await modSetup();
  const f = floor({ x: 0, z: 0 }); plots.attach(f);
  plots.setMods([mod()]); await plots.settled();
  assert.equal(plots.marker(f, "near"), null, "no marker at 0");
  const root = f.modSlotGroup("near").children[0];
  const shown = () => ["Paper1", "Paper2"].map((n) => root.getObjectByName(n).visible);
  assert.deepEqual(shown(), [false, false], "a fresh placement at 0 unread hides the binding nodes (authored visible)");
  plots.setMods([mod({ unread: 1 })]);
  assert.deepEqual(plots.marker(f, "near"), { visible: true, text: "1" });
  assert.deepEqual(shown(), [true, false], "setCount(unread)");
  const sp = root.getObjectByProperty("isSprite", true);
  root.updateWorldMatrix(true, true);
  const top = new globalThis.THREE.Box3().setFromObject(root.getObjectByName("Printer")).max.y;
  assert.ok(sp.getWorldPosition(new globalThis.THREE.Vector3()).y > top, "above the entry object");
  plots.setMods([mod({ unread: 150 })]);
  assert.deepEqual(plots.marker(f, "near"), { visible: true, text: "99+" });
  plots.setMods([mod({ unread: 0 })]);
  assert.deepEqual(plots.marker(f, "near"), { visible: false, text: "99+" });
  assert.deepEqual(shown(), [false, false]);
  const anim = plots.placement(f, "near").animator;
  assert.equal(anim.state, "idle");
  plots.setMods([mod({ state: "busy" })]);
  assert.equal(anim.state, "busy");
  plots.setMods([mod({ state: "busy", status: "stopped" })]);
  assert.equal(anim.state, "idle", "a mod that is not running shows idle");
  let ev = null; const orig = anim.trigger.bind(anim); anim.trigger = (e) => { ev = e; orig(e); };
  plots.modEvent("printer", "ping"); plots.modEvent("other", "x");
  assert.equal(ev, "ping");
  // a fresh placement (another floor attached) at 2 unread shows exactly two sheets
  plots.setMods([mod({ unread: 2 })]);
  const g = floor({ x: 40, z: 0 }); plots.attach(g);
  const r2 = g.modSlotGroup("near").children[0];
  assert.deepEqual(["Paper1", "Paper2"].map((n) => r2.getObjectByName(n).visible), [true, true]);
  assert.deepEqual(plots.marker(g, "near"), { visible: true, text: "2" });
  plots.detach(g); g.dispose();
  plots.update(0.1);
  plots.dispose(); f.dispose();
});

test("the entry object is picked by ray and lit on hover; nearestThing picks the closest", async () => {
  const { T, floor, plots, mod, nearestThing } = await modSetup();
  const f = floor({ x: 0, z: 0 }); plots.attach(f);
  plots.setMods([mod()]); await plots.settled();
  const root = f.modSlotGroup("near").children[0];
  root.updateWorldMatrix(true, true);
  const body = root.getObjectByName("Printer").children[0], base = root.getObjectByName("Base");
  const at = (o) => new T.Box3().setFromObject(o).getCenter(new T.Vector3());
  const ray = new T.Raycaster();
  ray.set(at(body).add(new T.Vector3(0, 5, 0)), new T.Vector3(0, -1, 0));
  const hit = plots.pick(ray);
  assert.equal(hit.thing, "mod:printer"); assert.ok(Math.abs(hit.distance - (5 - 0.2)) < 1e-6, String(hit.distance));
  // 0.4 to the model's own -x (the near plot turns the model half round)
  const side = new T.Vector3(-0.4, 0, 0).applyQuaternion(root.getWorldQuaternion(new T.Quaternion()));
  ray.set(at(base).add(side).add(new T.Vector3(0, 5, 0)), new T.Vector3(0, -1, 0));
  assert.equal(plots.pick(ray), null, "the rest of the model is not the entry");
  const before = body.material, e0 = before.emissive.getHex(), baseMat = base.material;
  plots.hover("mod:printer");
  assert.notEqual(body.material, before);
  assert.ok(body.material.emissive.r > before.emissive.r, "emissive lift");
  assert.equal(before.emissive.getHex(), e0, "the shared toon material is untouched");
  assert.equal(base.material, baseMat, "only the entry is lit");
  plots.hover(null);
  assert.equal(body.material, before);
  assert.deepEqual(nearestThing(null, { thing: "a", distance: 3 }, { thing: "b", distance: 2 }), { thing: "b", distance: 2 });
  assert.equal(nearestThing(null, null), null);
  plots.dispose(); f.dispose();
});

test("the reception computer says which enabled mods without an area have unread, most first, on every floor", async () => {
  const { T, floor, plots, mod } = await modSetup();
  const a = floor({ x: 0, z: 0 }), b = floor({ x: 40, z: 0 });
  plots.attach(a); plots.attach(b);
  const bare = (id, unread, o = {}) => mod({ id, area: null, unread, ...o });
  assert.equal(plots.receptionMarker(a), null, "nothing unread: none is made");
  plots.setMods([bare("chat", 2), bare("mail", 3), bare("off", 7, { enabled: false }), bare("bad", 7, { status: "invalid" }), mod({ unread: 9 })]);
  await plots.settled();
  for (const f of [a, b]) assert.deepEqual(plots.receptionMarker(f), { visible: true, text: "mail 3 · chat 2" });
  assert.deepEqual(plots.marker(a, "near"), { visible: true, text: "9" }, "a mod with an area keeps its own");
  const pick = b.group.getObjectByName("reception-pick"), sprite = b.group.getObjectByName("reception-unread");
  sprite.updateWorldMatrix(true, false); pick.updateWorldMatrix(true, false);
  const box = new T.Box3().setFromObject(pick), at = sprite.getWorldPosition(new T.Vector3());
  assert.ok(at.y > box.max.y && Math.abs(at.x - (box.min.x + box.max.x) / 2) < 1e-6 && Math.abs(at.z - (box.min.z + box.max.z) / 2) < 1e-6, "centred above the computer");
  plots.setMods([bare("chat", 120)]);
  assert.deepEqual(plots.receptionMarker(a), { visible: true, text: "chat 99+" });
  plots.setMods([bare("a", 1), bare("b", 2), bare("c", 3), bare("d", 4)]);
  assert.deepEqual(plots.receptionMarker(a), { visible: true, text: "d 4 · c 3 · b 2 · …" }, "three at most, then …");
  plots.setMods([bare("chat", 0)]);
  assert.equal(plots.receptionMarker(a).visible, false);
  plots.setMods([bare("chat", 4)]);
  plots.detach(b); b.dispose();
  const c = floor({ x: 80, z: 0 }); plots.attach(c);         // a floor rebuilt later
  assert.deepEqual(plots.receptionMarker(c), { visible: true, text: "chat 4" });
  plots.setMods([mod({ id: "chat", area: "near", unread: 4 })]);
  assert.equal(plots.receptionMarker(a).visible, false, "given an area: it counts there");
  plots.dispose(); a.dispose(); c.dispose();
});

test("the reception bubble loads each mod's icon once and draws it when it comes; without one, the name's first letter", async () => {
  const { floor, mod } = await modSetup();
  const { createModPlots } = await import("../renderer/scene/modplots.js");
  const asked = [], g = globalThis.document.createElement("canvas").getContext("2d");
  const drawn = [], letters = [], before = { drawImage: g.drawImage, fillText: g.fillText };
  g.drawImage = (img) => drawn.push(img.name); g.fillText = (t) => letters.push(t);
  try {
    const plots = createModPlots({ load: async () => ({ error: "none" }), loadIcon: async (url) => { asked.push(url); return url.includes("mail") ? null : { name: "chat-icon" }; } });
    const f = floor({ x: 0, z: 0 });
    plots.attach(f);
    const list = (n) => [mod({ id: "chat", name: "Chat", icon: "icon.svg", area: null, unread: n }), mod({ id: "mail", name: "Mail", icon: "m.png", area: null, unread: 1 }), mod({ id: "quiet", icon: "q.svg", area: null, unread: 0 })];
    plots.setMods(list(2)); await plots.settled();
    assert.deepEqual(asked, ["shinazabu-mod://chat/icon.svg", "shinazabu-mod://mail/m.png"], "only those with something unread");
    assert.ok(drawn.includes("chat-icon"));
    assert.ok(letters.includes("M"));
    plots.setMods(list(3)); await plots.settled();
    assert.equal(asked.length, 2);
    plots.dispose(); f.dispose();
  } finally { Object.assign(g, before); }
});
