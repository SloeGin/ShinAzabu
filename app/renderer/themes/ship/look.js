// @ts-check
// The ship's light: one cool white cabin, day and night. What the weather and the hour do is outside (outside.js), so the shared
// overlays and particles stay off. Just under the glow threshold (scene/core.js bloom): a little more and whole walls glow.
import { MOD_PALETTE } from "../../scene/modarea.js";

const cabin = Object.freeze({
  key: "cabin", sky: ["#04060f", "#090d1f", "#121a38"], skyMid: 0.5, fog: { color: 0x0a0f22, density: 0.0006 },
  ambient: { color: 0xf6f6f8, intensity: 0.56 }, hemi: { sky: 0xe6efff, ground: 0x7a84a0, intensity: 0.11 }, dir: { color: 0xfffdfa, intensity: 0.26, position: [-9, 20, 12], shadow: true },
  artificial: { indoor: "cool", outdoor: "off", note: "" }, ground: "dry", particles: null, farEvent: null,
});
/** Mods in the ship's materials: wood turns into plastic, the rest gets a little cooler. */
const modPalette = Object.freeze({
  ...MOD_PALETTE, wood: 0xcfc8ba, woodDark: 0x9a9da6, woodLight: 0xdcd6ca, white: 0xe6e2d8, offWhite: 0xd9d1c3, wall: 0xd0c9bb, metal: 0x9aa3b5, dark: 0x2e3242, charcoal: 0x262b3a, chair: 0x3c4660,
  teal: 0x2f7f9a, mustard: 0xe0973a, terracotta: 0xe0713a, navy: 0x2a56b0,
});
/** @type {import("../../contracts/theme.d.ts").Look} */
export const look = Object.freeze({
  presets: Object.freeze({ cabin }), aliases: Object.freeze({}), choose: () => ({ name: "cabin", overlay: null }),
  daylight: Object.freeze({ cabin: 1 }), sticker: Object.freeze({ cabin: /** @type {const} */ ([0.77, 0.77, 0.78]) }), modPalette,
});
