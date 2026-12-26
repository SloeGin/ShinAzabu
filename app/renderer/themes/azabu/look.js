// @ts-check
// Light, weather and colours of the Azabu office (pure): the Prompt v4 §4 weather presets (verbatim table), which one is on
// by local time and real weather, and what goes with each: indoor lamps, the light on paper people. See Look in
// contracts/theme.d.ts.
import { FOG_LEVELS } from "../../scene/weather.js";
import { MOD_PALETTE } from "../../scene/modarea.js";

/** §4 table. Values are final ("the values in the table are final"). */
export const PRESETS = Object.freeze({
  rainNight: {
    key: "rain", sky: ["#1b2448", "#0f1531", "#05070e"], skyMid: 0.5,
    fog: { color: 0x0e1430, density: 0.0075 },
    ambient: { color: 0x3a4677, intensity: 0.62 },
    hemi: { sky: 0x6f82d6, ground: 0x1c1a33, intensity: 0.38 },
    dir: { color: 0x9fb0ff, intensity: 0.45, position: [-6, 18, 12], shadow: false },
    artificial: { indoor: "warm", outdoor: "coolWhite", note: "indoor warm light + cool-white street lamps" },
    ground: "wet", particles: "rain", farEvent: null,
  },
  snowNight: {
    key: "snow", sky: ["#1b2448", "#0f1531", "#05070e"], skyMid: 0.5,
    fog: { color: 0x0e1430, density: 0.0075 },
    ambient: { color: 0x3a4677, intensity: 0.62 },
    hemi: { sky: 0x6f82d6, ground: 0x1c1a33, intensity: 0.38 },
    dir: { color: 0x9fb0ff, intensity: 0.45, position: [-6, 18, 12], shadow: false },
    artificial: { indoor: "warm", outdoor: "warm", sodium: 0xffb066, incandescent: 0xffd9a0, hearth: 0xff8a3a, note: "all warm" },
    ground: "meltOnly", particles: "snow", farEvent: null,
  },
  day: {
    key: "day", sky: ["#5b95cf", "#9fc3e3", "#d9cfbf"], skyMid: 0.5,
    fog: { color: 0xa9c4dc, density: 0.0045 },
    ambient: { color: 0xb8c4e2, intensity: 0.32 },
    hemi: { sky: 0xbcd2f4, ground: 0x7a6c5e, intensity: 0.2 },
    dir: { color: 0xffeccc, intensity: 0.5, position: [-13, 17, 9], shadow: true },
    artificial: { indoor: "warm", outdoor: "off", note: "indoor warm light, outdoor lights off" },
    ground: null, particles: "dust", farEvent: null,
  },
  dusk: {
    key: "dusk", sky: ["#2b2c63", "#9b5277", "#eda05d"], skyMid: 0.55,
    fog: { color: 0x8a5a76, density: 0.0075 },
    ambient: { color: 0x4c4a7e, intensity: 0.5 },
    hemi: { sky: 0x8f86c9, ground: 0x2a2034, intensity: 0.35 },
    dir: { color: 0xffb36b, intensity: 0.8, position: [-15, 10, 13], shadow: true },
    artificial: { indoor: "warm", outdoor: "lantern", lantern: 0xffb46a, note: "indoor warm light + lanterns, stone lanterns, votive lamps; no cool-white street lamps" },
    ground: null, particles: "dust", farEvent: null,
  },
  mist: {
    key: "mist", sky: ["#4d6190", "#8d98ba", "#c4aea6"], skyMid: 0.5,
    fog: { color: 0x9ea7c2, density: 0.0075, levels: { light: 0.0075, medium: 0.0135, heavy: 0.018 } },
    ambient: { color: 0x7f8bb5, intensity: 0.55 },
    hemi: { sky: 0xa8b8e8, ground: 0x3b3a52, intensity: 0.42 },
    dir: { color: 0xc9d4ff, intensity: 0.5, position: [-6, 18, 12], shadow: false },
    artificial: { indoor: "warm", outdoor: "lantern", note: "indoor warm light + lanterns, andon lamps, hearth fire; no cool-white street lamps" },
    ground: "dew", particles: "mist", farEvent: null,
  },
  night: {
    key: "night", sky: ["#1b2448", "#0f1531", "#05070e"], skyMid: 0.5,
    fog: { color: 0x0e1430, density: 0.0075 },
    ambient: { color: 0x3a4677, intensity: 0.62 },
    hemi: { sky: 0x6f82d6, ground: 0x1c1a33, intensity: 0.38 },
    dir: { color: 0x9fb0ff, intensity: 0.45, position: [-6, 18, 12], shadow: false },
    artificial: { indoor: "warm", outdoor: "festival", bulb: 0xffd7a6, string: 0xffc890, stone: 0xffc98a, big: 0xffc890, note: "stall bulbs, lantern strings, stone lanterns; no cool-white street lamps" },
    ground: "waterOnly", particles: "fireflies", farEvent: "fireworks",
  },
});
export const PRESET_NAMES = Object.freeze(Object.keys(PRESETS));
const ALIASES = {
  rain: "rainNight", rainy: "rainNight", "rain-night": "rainNight",
  snow: "snowNight", snowy: "snowNight", "snow-night": "snowNight",
  day: "day", sunny: "day", afternoon: "day",
  dusk: "dusk", evening: "dusk", sunset: "dusk",
  mist: "mist", dawn: "mist", morning: "mist",
  night: "night", "summer-night": "night", clear: "night",
};
/**
 * Pick by local time: mist 6–9, day 9–17, dusk 17–19, night 19–6.
 * Night is snowNight when flags.snow, rainNight when flags.rain, else night (original design: rain only replaces the night preset).
 * @param {{ minutes: number, flags?: { snow?: boolean, rain?: boolean } }} at
 */
export function pickPreset({ minutes, flags = {} }) {
  const h = minutes / 60;
  if (h >= 6 && h < 9) return "mist";
  if (h >= 9 && h < 17) return "day";
  if (h >= 17 && h < 19) return "dusk";
  if (flags.snow) return "snowNight";
  if (flags.rain) return "rainNight";
  return "night";
}
const NIGHT = "night";

/**
 * Time-of-day preset + real weather → { name, overlay }. overlay = { precip: "rain"|"snow"|null, fog: "light"|"medium"|"heavy"|null } | null.
 * A forced preset wins outright (no overlay). Night rain/snow use the rainNight/snowNight presets as they are.
 * @type {import("../../contracts/theme.d.ts").Look["choose"]}
 */
export function choose({ minutes, real = null, forced = null }) {
  if (forced) return { name: forced, overlay: null };
  let name = pickPreset({ minutes });
  if (!real || typeof real !== "object") return { name, overlay: null };
  let precip = real.kind === "rain" || real.kind === "snow" ? real.kind : null;
  const fog = FOG_LEVELS[real.fog] ? real.fog : real.kind === "fog" ? "light" : null;
  if (name === NIGHT && precip) { name = precip === "rain" ? "rainNight" : "snowNight"; precip = null; }
  return { name, overlay: precip || fog ? { precip, fog } : null };
}

/** Daylight scale of indoor lamps per weather preset (point intensity, sprites, pools). Registered values are night values. */
export const DAYLIGHT_SCALE = Object.freeze({ day: 0.62, dusk: 0.85, mist: 0.75, night: 1, rainNight: 1, snowNight: 1 });
/** Sticker brightness per weather preset (F5-2): the paper edge stays ≤ the bloom threshold .78. */
export const STICKER = Object.freeze({
  day: [0.78, 0.77, 0.74], mist: [0.73, 0.74, 0.77], dusk: [0.78, 0.7, 0.63],
  night: [0.72, 0.68, 0.65], rainNight: [0.68, 0.66, 0.67], snowNight: [0.72, 0.71, 0.73],
});

/** Mods are drawn in the office's own colours. */
export const look = Object.freeze({ presets: PRESETS, aliases: ALIASES, choose, daylight: DAYLIGHT_SCALE, sticker: STICKER, modPalette: MOD_PALETTE });
