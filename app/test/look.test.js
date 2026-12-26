// The look a theme brings: light presets and which one is on, and the colours mods are drawn in.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { THEMES } from "../renderer/themes/index.js";
import { Weather, presetName } from "../renderer/scene/weather.js";
import { restyle, MOD_PALETTE } from "../renderer/scene/modarea.js";

const code = await readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8");
new Function("window", "self", code + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
const T = globalThis.THREE, look = THEMES.azabu.look;
const ctx2d = new Proxy({}, { get: (t, k) => (String(k).startsWith("create") ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };

test("azabu: the time of day, real weather on top, a forced preset alone", () => {
  const at = (h, real = null, forced = null) => look.choose({ minutes: h * 60, real, forced });
  const byHour = (h) => (h < 6 || h >= 19 ? "night" : h < 9 ? "mist" : h < 17 ? "day" : "dusk");
  for (let h = 0; h < 24; h++) {
    const n = byHour(h), night = n === "night";
    assert.deepEqual(at(h), { name: n, overlay: null });
    assert.deepEqual(at(h, { kind: "rain" }), night ? { name: "rainNight", overlay: null } : { name: n, overlay: { precip: "rain", fog: null } });
    assert.deepEqual(at(h, { kind: "snow" }), night ? { name: "snowNight", overlay: null } : { name: n, overlay: { precip: "snow", fog: null } });
    for (const fog of ["light", "medium", "heavy"]) assert.deepEqual(at(h, { kind: "fog", fog }), { name: n, overlay: { precip: null, fog } });
    for (const p of Object.keys(look.presets)) assert.deepEqual(at(h, { kind: "rain" }, p), { name: p, overlay: null });
  }
});
test("every table of azabu's look covers every preset", () => {
  const names = Object.keys(look.presets).sort();
  assert.deepEqual(Object.keys(look.daylight).sort(), names); assert.deepEqual(Object.keys(look.sticker).sort(), names);
  for (const a of Object.values(look.aliases)) assert.ok(look.presets[a], a);
  assert.deepEqual(Object.keys(look.modPalette).sort(), Object.keys(MOD_PALETTE).sort());
});
test("preset names and aliases are the look's own", () => {
  const ship = { presets: { cabin: {} }, aliases: { day: "cabin" } };
  assert.equal(presetName(ship, "cabin"), "cabin"); assert.equal(presetName(ship, "DAY"), "cabin");
  assert.equal(presetName(ship, "night"), null); assert.equal(presetName(ship, 4), null);
});
test("Weather works with a look of one preset that is called like none of today's", () => {
  const cabin = { ...look.presets.day, sky: ["#000011", "#000022", "#000033"], particles: null };
  const scene = new T.Scene(), w = new Weather({ scene, renderer: { shadowMap: {} }, presets: { cabin } });
  w.apply("cabin"); assert.equal(w.name, "cabin");
  w.setFloorBounds({ minX: -15, maxX: 15, minZ: -10, maxZ: 10 }); assert.equal(w.name, "cabin");
  w.apply("cabin", { precip: null, fog: "heavy" }); assert.equal(w.preset.fog.density, 0.018);
  assert.throws(() => w.apply("day"), /unknown/);
  w.dispose();
});
test("a mod's colours, named or only near one of the office's, become the theme's", () => {
  const box = (material) => new T.Mesh(new T.BoxGeometry(1, 1, 1), material), root = new T.Group();
  const near = MOD_PALETTE.wood + 1;
  root.add(box(new T.MeshStandardMaterial({ name: "pal:wood" })), box(new T.MeshStandardMaterial({ color: near })), box(new T.MeshStandardMaterial({ name: "pal:teal" })));
  restyle(root, { ...MOD_PALETTE, wood: 0x123456 });
  assert.deepEqual(root.children.map((m) => m.material.color.getHex()), [0x123456, 0x123456, MOD_PALETTE.teal]);
});
