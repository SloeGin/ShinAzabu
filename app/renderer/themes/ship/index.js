// @ts-check
// The second theme: the work bay of a spaceship. Look and rules: docs/development.md, Themes.
import { arrange, SLOTS, GROUPS } from "./arrange.js";
import { look } from "./look.js";
import { buildShell } from "./shell.js";
import { buildDrones } from "./drones.js";
import { buildDesks } from "./desks.js";

/** @type {import("../../contracts/theme.d.ts").Theme} */
export default Object.freeze({
  id: "ship", name: { zh: "太空舱", en: "Spaceship" }, slotNames: { near: { zh: "植物区", en: "Plants" }, meeting: { zh: "睡眠舱", en: "Sleeping pods" } },
  weatherHint: { zh: "所在地下雨时窗外是流星雨，下雪是极光，起雾是宇宙尘埃；舱内光线不变", en: "Rain where you are is a meteor shower outside, snow an aurora, fog cosmic dust; the light on board stays the same" },
  slots: SLOTS, groups: GROUPS, arrange, look, shellKey: (/** @type {any} */ p) => `${p.floor.w}@${p.center.x},${p.center.z}`, buildShell, buildDesks, buildBuddies: buildDrones,
});
