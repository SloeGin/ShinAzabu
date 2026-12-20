import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { GRADIENT_DATA, Fader, LightRegistry, POINT_LIGHT_MAX, fireFactor, SHOP_TIMING, mulberry32 } from "../renderer/scene/style.js";
import { PRESETS, PRESET_NAMES, pickPreset, parseTime, normalizePreset, composeWeather, overlayPreset, OVERCAST } from "../renderer/scene/weather.js";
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
