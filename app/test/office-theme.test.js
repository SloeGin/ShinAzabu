// What the scene asks of a theme: when the shell is rebuilt, a floor's own scale and views, and mods in any theme's slots.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { shellFor, realWeather } from "../renderer/scene/office.js";
import { deriveView } from "../renderer/scene/bounds.js";
import { createCamera } from "../renderer/scene/camera.js";
import { createModPlots } from "../renderer/scene/modplots.js";
import { LightRegistry, Fader } from "../renderer/scene/style.js";
import { plan } from "../renderer/layout.js";
import { THEMES } from "../renderer/themes/index.js";

const code = await readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8");
new Function("window", "self", code + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
const T = globalThis.THREE;
const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : String(k).startsWith("create") ? () => ({ addColorStop() {} }) : k === "measureText" ? (s) => ({ width: String(s).length * 30 }) : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };
const around = (w, d) => ({ minX: -w / 2, maxX: w / 2, minZ: -d / 2, maxZ: d / 2 });

test("the shell is rebuilt only when the theme's key changes", () => {
  const theme = { shellKey: (p) => p.k };
  assert.deepEqual(shellFor(null, theme, { k: "a" }), { rebuild: true, key: "a" });
  assert.deepEqual(shellFor("a", theme, { k: "a", other: 1 }), { rebuild: false, key: "a" });
  assert.deepEqual(shellFor("a", theme, { k: "b" }), { rebuild: true, key: "b" });
});
test("without a scale the longer side sets everything, as before", () => {
  for (const [w, d, s] of [[18, 16, 0.9], [20, 20, 1], [40, 30, 2]]) {
    const v = deriveView(around(w, d));
    assert.deepEqual([v.s, v.minDistance, v.maxDistance, v.far, v.shadow.extent, v.fogScale], [s, 13 * s, 85 * s, 800 * s, 15 * s, 0.5 / s]);
    assert.deepEqual(deriveView(around(w, d), {}), v);
  }
});
test("a theme's scale: fog size, shadow area, distances, the first view and close-ups", () => {
  const scale = { size: 24, shadow: 31, minDistance: 9, maxDistance: 70, closeUp: 30, home: { position: [10, 12, 20], target: [-5, 1, 0] } };
  const v = deriveView(around(60, 14), scale);
  assert.equal(v.s, 1.2); assert.equal(v.shadow.extent, 31); assert.equal(v.minDistance, 9); assert.equal(v.maxDistance, 70); assert.equal(v.fogScale, 0.5 / 1.2);
  const cam = createCamera(1.5, around(60, 14), { scale, views: { planet: { az: 1, polar: 1.4, dist: 1 } } });
  assert.deepEqual(cam.camera.position.toArray(), [10, 12, 20]);
  const from = (x, y, z) => cam.camera.position.distanceTo(new T.Vector3(x, y, z));
  assert.ok(cam.setView("person", { x: 20, z: 3 })); assert.ok(Math.abs(from(20, 0.8, 3) - 9) < 1e-6, "0.3 × 30, wherever on the floor");
  assert.ok(cam.setView("person", { x: -20, z: 3 })); assert.ok(Math.abs(from(-20, 0.8, 3) - 9) < 1e-6);
  assert.ok(cam.setView("planet")); assert.equal(cam.setView("tower"), false, "another theme's view");
});
test("azabu keeps its two views of the city", () => {
  assert.deepEqual(Object.keys(THEMES.azabu.views).sort(), ["skyline", "tower"]);
});

/** A shell with nothing but what the contract names. */
function bareShell() {
  const groups = {};
  return {
    modEntry: null, groups,
    setModSlot(which, spec) { groups[which] = spec ? groups[which] ?? new T.Group() : null; return groups[which]; },
    modSlotGroup: (which) => groups[which] ?? null,
  };
}
test("a mod in a slot survives a rebuilt shell, with its count and its entry still clickable", async () => {
  const load = async (_url, _area, { modPalette }) => { const root = new T.Group(), m = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({ color: modPalette.wood })); m.name = "Box"; root.add(m); return { root, animator: null, fits: ["near", "meeting"] }; };
  const plots = createModPlots({ load, modPalette: { wood: 0x123456 } });
  const mod = { id: "m", version: "1", enabled: true, area: "near", status: "running", state: "idle", unread: 3, manifestArea: { model: "a.glb", entry: "Box", states: { idle: {} }, events: {}, bindings: [] } };
  const a = bareShell(); plots.attach(a); plots.setMods([mod]); await plots.settled();
  assert.equal(a.groups.near.children.length, 1);
  plots.detach(a);
  const b = bareShell(); plots.attach(b);
  assert.equal(b.groups.near.children.length, 1); assert.deepEqual(plots.marker(b, "near"), { visible: true, text: "3" });
  b.groups.near.updateMatrixWorld(true);
  const hit = plots.pick(new T.Raycaster(new T.Vector3(0, 0, 5), new T.Vector3(0, 0, -1)));
  assert.equal(hit.thing, "mod:m");
  plots.dispose();
});
test("a shell that shows the mods itself gets them all, with icons as they load, and no marker floats there", async () => {
  let give; const icon = new Promise((r) => { give = r; }), seen = [];
  const plots = createModPlots({ load: async () => ({ error: "none" }), loadIcon: (url) => (url.includes("chat") ? icon : Promise.reject(new Error("gone"))) });
  const m = (id, unread, more = {}) => ({ id, name: id.toUpperCase(), version: "1", enabled: true, area: null, status: "running", icon: "i.png", unread, ...more });
  const shell = { ...bareShell(), modEntry: new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial()), showMods: (list) => seen.push(list) };
  plots.setMods([m("chat", 0), m("fax", 2), m("off", 9, { enabled: false }), m("placed", 1, { area: "near" })]);
  plots.attach(shell);
  assert.deepEqual(seen, [[{ id: "fax", name: "FAX", icon: null, unread: 2 }, { id: "chat", name: "CHAT", icon: null, unread: 0 }]]);
  assert.equal(plots.receptionMarker(shell), null);
  const img = { width: 1 }; give(img); await plots.settled();
  assert.equal(seen.length, 2, "once more when the icon is there"); assert.equal(seen[1][1].icon, img); assert.equal(seen[1][0].icon, null);
  plots.setMods([m("chat", 0), m("fax", 2)]); assert.equal(seen.length, 2, "nothing new to show");
  plots.setMods([m("chat", 1), m("fax", 2)]); assert.equal(seen.length, 3);
  plots.setMods([]); assert.deepEqual(seen.at(-1), []);
  plots.dispose();
});
test("real weather reaches the shell that stands, a newly built one, and the light, once per change", () => {
  const told = [], shell = (n) => ({ setWeather: (w) => told.push([n, w]) });
  let lit = 0, stands = shell("a"); const w = realWeather({ shell: () => stands, changed: () => { lit++; } });
  w.set({ kind: "rain", fog: null, place: "x" }); w.set({ kind: "rain", place: "y" });
  assert.deepEqual(told, [["a", { kind: "rain", fog: null }]]); assert.equal(lit, 1);
  stands = shell("b"); w.built(stands); assert.deepEqual(told[1], ["b", { kind: "rain", fog: null }]);
  w.set(null); assert.deepEqual([told.length, told[2], w.now, lit], [3, ["b", null], null, 2]);
  stands = {}; w.built(stands); w.set({ kind: "snow" }); assert.deepEqual(w.now, { kind: "snow", fog: null });
});
test("the azabu shell stands before the first world: an empty floor", () => {
  const theme = THEMES.azabu, p = plan([], [], null, { theme });
  const ctx = { scene: new T.Scene(), lights: new LightRegistry(), fader: new Fader(), weather: { name: "day", roofs: [] }, now: () => new Date(2026, 11, 4) };
  const shell = theme.buildShell(ctx, p, { detail: 3 }), desks = theme.buildDesks(ctx, p, { detail: 3 });
  desks.setState(p, []); shell.update(0.1, 0.1); shell.setDoorOpen(0, true);
  assert.ok(shell.modEntry); assert.equal(desks.desks, 0);
  desks.dispose(); shell.dispose(); assert.equal(ctx.scene.children.length, 0);
});

test("a shell built during rain is told so before it is shown (the ship grows, a floor is switched)", async () => {
  const { standShell } = await import("../renderer/scene/office.js"), told = [], outdoor = { rects: [] };
  const real = realWeather({ shell: () => null, changed() {} }), order = []; real.set({ kind: "rain", fog: "light" });
  const theme = { buildShell: (ctx, p, o) => { order.push([ctx, p, o]); return { outdoor, setWeather: (w) => told.push(w) }; } };
  const s = standShell(theme, "ctx", "plan", { real, weather: { setOutdoor: (x) => order.push(x) } });
  assert.deepEqual(told, [{ kind: "rain", fog: "light" }]); assert.deepEqual(order, [["ctx", "plan", { detail: 3 }], outdoor]); assert.equal(s.outdoor, outdoor);
});
