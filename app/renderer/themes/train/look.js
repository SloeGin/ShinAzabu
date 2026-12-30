// @ts-check
// The sea train's light (pure): morning, day, dusk and night by the clock. The weather is outside, on the sea (weather.js), so there are
// no overlays; and no drifting particles: they would be inside the carriage.
import { MOD_PALETTE } from "../../scene/modarea.js";

const still = Object.freeze({ ground: null, particles: null, farEvent: null });
const night = Object.freeze({
  key: "night", sky: ["#1b2448", "#0f1531", "#05070e"], skyMid: 0.5, fog: { color: 0x0e1430, density: 0.0075 },
  ambient: { color: 0x3a4677, intensity: 0.62 }, hemi: { sky: 0x6f82d6, ground: 0x1c1a33, intensity: 0.38 }, dir: { color: 0x9fb0ff, intensity: 0.45, position: [-6, 18, 12], shadow: false },
  artificial: { indoor: "warm", outdoor: "lantern", note: "" }, ...still,
});
const day = Object.freeze({
  key: "day", sky: ["#5b95cf", "#9fc3e3", "#d9cfbf"], skyMid: 0.5, fog: { color: 0xa9c4dc, density: 0.0045 },
  ambient: { color: 0xb8c4e2, intensity: 0.32 }, hemi: { sky: 0xbcd2f4, ground: 0x7a6c5e, intensity: 0.2 }, dir: { color: 0xffeccc, intensity: 0.5, position: [-13, 17, 9], shadow: true },
  artificial: { indoor: "warm", outdoor: "off", note: "" }, ...still,
});
const dusk = Object.freeze({
  key: "dusk", sky: ["#2b2c63", "#9b5277", "#eda05d"], skyMid: 0.55, fog: { color: 0x8a5a76, density: 0.0075 },
  ambient: { color: 0x4c4a7e, intensity: 0.5 }, hemi: { sky: 0x8f86c9, ground: 0x2a2034, intensity: 0.35 }, dir: { color: 0xffb36b, intensity: 0.8, position: [-15, 10, 13], shadow: true },
  artificial: { indoor: "warm", outdoor: "lantern", note: "" }, ...still,
});
const mist = Object.freeze({
  key: "mist", sky: ["#4d6190", "#8d98ba", "#c4aea6"], skyMid: 0.5, fog: { color: 0x9ea7c2, density: 0.0075 },
  ambient: { color: 0x7f8bb5, intensity: 0.55 }, hemi: { sky: 0xa8b8e8, ground: 0x3b3a52, intensity: 0.42 }, dir: { color: 0xc9d4ff, intensity: 0.5, position: [-6, 18, 12], shadow: false },
  artificial: { indoor: "warm", outdoor: "lantern", note: "" }, ...still,
});
const presets = Object.freeze({ mist, day, dusk, night });
/** 6 to 9 morning, to 17 day, to 19 dusk, then night. @param {number} minutes @returns {keyof typeof presets} */
export const phaseOf = (minutes) => { const h = minutes / 60; return h >= 6 && h < 9 ? "mist" : h >= 9 && h < 17 ? "day" : h >= 17 && h < 19 ? "dusk" : "night"; };

/** @type {import("../../contracts/theme.d.ts").Look} */
export const look = Object.freeze({
  presets, aliases: Object.freeze({ morning: "mist", dawn: "mist", sunny: "day", afternoon: "day", evening: "dusk", sunset: "dusk", clear: "night", rain: "night", snow: "night", rainNight: "night", snowNight: "night" }),
  choose: ({ minutes, forced = null }) => ({ name: forced && Object.hasOwn(presets, forced) ? forced : phaseOf(minutes), overlay: null }),
  daylight: Object.freeze({ mist: 0.75, day: 0.62, dusk: 0.85, night: 1 }),
  sticker: Object.freeze({ mist: /** @type {const} */ ([0.73, 0.74, 0.77]), day: /** @type {const} */ ([0.78, 0.77, 0.74]), dusk: /** @type {const} */ ([0.78, 0.7, 0.63]), night: /** @type {const} */ ([0.72, 0.68, 0.65]) }),
  modPalette: MOD_PALETTE,
});
