import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { drawLabels, WINDOW } from "../renderer/themes/ship/tanks.js";
import { THEMES } from "../renderer/themes/index.js";
import { plan } from "../renderer/layout.js";
import { fakeUsage } from "../renderer/fakeworld.js";
import { TONES } from "../renderer/scene/usage.js";
import { Fader, LightRegistry } from "../renderer/scene/style.js";
import { three } from "../../tools/theme-kit/rules.mjs";

const T = await three();
/** What is printed on the tank, and in which colours. */
function printed(entry) {
  const text = [], fills = new Set(), k = new Proxy({}, { get: (t, n) => (n === "fillText" ? (s) => { text.push(String(s)); fills.add(t.fillStyle); } : t[n] ?? (() => {})), set: (t, n, v) => { t[n] = v; return true; } });
  drawLabels(k, 560, 1264, entry && { ...entry, icon: null }); return { text, fills: [...fills] };
}
const [claude, , kiro] = fakeUsage("3");
const ctx = () => ({ scene: new T.Scene(), lights: new LightRegistry(), fader: new Fader(), weather: { name: "day", roofs: [] } });
const ship = () => plan([{ id: "r", name: "s", machine: null, online: true }], [], null, { theme: THEMES.ship, now: 1 });

/** The liquid one sees in each tank: where it stands and how high, in the shell's metres. */
function columns(scene) {
  const l = []; scene.updateMatrixWorld(true);
  scene.traverse((m) => { if (m.name !== "liquid" || !m.visible) return; m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld); l.push({ app: m.parent.userData.app, y0: b.min.y, h: b.max.y - b.min.y, wide: b.max.z - b.min.z, x1: b.max.x, tone: `#${m.material.color.getHexString()}` }); });
  return l;
}
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-3, `${what}: ${a}, not ${b}`);

test("printed on the tank: the code, never the name, and each window's number, dark on white", () => {
  const one = printed(claude); assert.deepEqual([...one.text].sort(), ["38%", "5H", "72%", "C", "CLDE", "WK"]); // C: the icon while it loads
  assert.ok(!one.fills.some((c) => /^#f/i.test(c)), `nothing white on white: ${one.fills}`);
  assert.deepEqual([...printed(kiro).text].sort(), ["98%", "K", "KIRO", "MO"]); assert.deepEqual(printed(null).text, []);
});

test("behind the window stands a column of liquid for each number, as high as what is left", () => {
  const c = ctx(), shell = THEMES.ship.buildShell(c, ship(), { detail: 3 }), set = (left, stale = false) => { shell.setUsage([{ ...kiro, icon: null, stale, windows: [{ span: "MO", left, resetsAt: null }] }]); return columns(c.scene); };
  assert.deepEqual(columns(c.scene), []);
  shell.setUsage([claude, kiro].map((e) => ({ ...e, icon: null }))); const [a, b, k] = columns(c.scene);
  for (const [col, left] of [[a, 72], [b, 38], [k, 98]]) { near(col.h, WINDOW.h * left / 100, "height"); near(col.y0, WINDOW.y, "stands on the window's bottom"); }
  assert.deepEqual([a.app, b.app, k.app], ["claude", "claude", "kiro"]); assert.ok(k.wide > a.wide * 1.8, "one number: one wide column");
  near(set(100)[0].h, WINDOW.h, "full"); assert.deepEqual(set(0), []);
  for (const [left, stale, tone] of [[72, false, "good"], [38, false, "low"], [8, false, "out"], [72, true, "stale"]]) assert.equal(set(left, stale)[0].tone, TONES[tone]);
  // seen through a window in the wall, not stuck on it
  const front = fronts(c.scene)[0].getWorldPosition(new T.Vector3()).x; assert.ok(set(50)[0].x1 < front - 0.01);
  shell.setUsage([]); assert.deepEqual(columns(c.scene), []);
});

const fronts = (scene) => { const l = []; scene.updateMatrixWorld(true); scene.traverse((m) => { if (m.name === "tank front") l.push(m); }); return l; };
test("three tanks stand where the lockers stood and face the airlock, with and without readings", () => {
  const c = ctx(), p = ship(), shell = THEMES.ship.buildShell(c, p, { detail: 3 }), o = p.obstacles.find((x) => x.name === "tanks");
  assert.deepEqual([o.x0, o.x1, o.z0, o.z1].map((v) => +v.toFixed(2)), [p.own.tail + 5.4, p.own.tail + 6.05, p.center.z + 3.0, p.center.z + 5.7].map((v) => +v.toFixed(2)));
  const lit = () => fronts(c.scene).map((m) => m.parent.userData.app);
  assert.equal(fronts(c.scene).length, 3); assert.deepEqual(lit(), [null, null, null]);
  for (const m of fronts(c.scene)) {
    const at = m.getWorldPosition(new T.Vector3()), to = new T.Vector3(0, 0, 1).transformDirection(m.matrixWorld);
    assert.ok(to.x > 0.999, "faces the airlock"); assert.ok(at.z > o.z0 && at.z < o.z1 && at.x > o.x0 && at.x < o.x1 + 0.05);
  }
  shell.setUsage([claude, kiro].map((e) => ({ ...e, icon: null }))); assert.deepEqual(lit(), ["claude", "kiro", null]);
  shell.setUsage([]); assert.deepEqual(lit(), [null, null, null]);
  let freed = 0; for (const m of fronts(c.scene)) m.material.map.addEventListener("dispose", () => freed++);
  shell.dispose(); assert.equal(freed, 3); shell.setUsage([claude]); assert.equal(c.scene.children.length, 0);
});

test("with liquid in them the tanks have no two faces in one plane, and changing readings leaves nothing behind", async () => {
  const { coplanar } = await import("../../tools/theme-kit/coplanar.mjs"), c = ctx(), shell = THEMES.ship.buildShell(c, ship(), { detail: 3 });
  const count = () => { const s = new Set(); c.scene.traverse((o) => { s.add(o.geometry); for (const m of [o.material].flat()) s.add(m).add(m?.map); }); return s.size; }, before = count();
  for (const u of ["3", "low", "1", "stale", "0", "3"]) {
    shell.setUsage(fakeUsage(u).map((e) => ({ ...e, icon: null }))); assert.equal(count(), before);
    assert.deepEqual(coplanar(T, shell.group).map((b) => `${b.materials} ${b.at}`), [], u);
  }
  shell.dispose();
});

test("a red mark across each window shows how much of the time is left", () => {
  const c = ctx(), shell = THEMES.ship.buildShell(c, ship(), { detail: 3 });
  const marks = () => { const l = []; c.scene.updateMatrixWorld(true); c.scene.traverse((m) => { if (m.name === "time left" && m.visible) l.push(m.getWorldPosition(new T.Vector3())); }); return l; };
  const show = (...times) => { shell.setUsage([{ ...claude, icon: null, windows: claude.windows.map((w, i) => ({ ...w, timeLeft: times[i] })) }]); return marks(); };
  assert.deepEqual(marks(), []); const [a, b] = show(50, 0); near(a.y, WINDOW.y + WINDOW.h / 2, "half the time"); assert.ok(b.y > WINDOW.y && b.y < WINDOW.y + 0.02, "no time: at the bottom, still whole");
  const glass = fronts(c.scene)[0].getWorldPosition(new T.Vector3()).x; c.scene.traverse((m) => {
    if (m.name !== "time left" || !m.visible) return; const box = new T.Box3().setFromObject(m), liquid = columns(c.scene)[0];
    assert.ok(box.max.x < glass - 0.005 && box.min.x > liquid.x1, "inside the tank, between the glass and the liquid"); assert.ok(box.max.z - box.min.z < WINDOW.w / 2, "no wider than its window");
  });
  assert.equal(show(100, null).length, 1); shell.setUsage([{ ...kiro, icon: null }]); assert.equal(marks().length, 1); shell.setUsage([]); assert.deepEqual(marks(), []);
});

test("the mark is green while the use keeps to the time, red when it runs ahead", () => {
  const c = ctx(), shell = THEMES.ship.buildShell(c, ship(), { detail: 3 });
  const color = (left, timeLeft) => { shell.setUsage([{ ...kiro, icon: null, windows: [{ span: "MO", left, timeLeft, resetsAt: null }] }]); let m; c.scene.traverse((o) => { if (o.name === "time left" && o.visible) m = o; }); return m.material.color; };
  const green = (k) => k.g > k.r * 2, red = (k) => k.r > k.g * 2;
  assert.ok(green(color(60, 40))); assert.ok(red(color(40, 60))); assert.ok(green(color(50, 50)), "just in step"); assert.ok(red(color(0, 1)));
});
