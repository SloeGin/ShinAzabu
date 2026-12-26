// The plan as the tests of today's office know it: the azabu theme bound, and the theme's own floor data at the top.
import { plan as planWith } from "../renderer/layout.js";
import * as seating from "../renderer/seating.js";
import { SLOTS } from "../renderer/themes/azabu/arrange.js";
import { THEMES } from "../renderer/themes/index.js";

export const plan = (rooms = [], people = [], prev = null, opts = {}) => { const p = planWith(rooms, people, prev, { theme: THEMES.azabu, ...opts }); return { ...p, ...p.own }; };
export const assignSeats = (id, members, prevZone, prevSeats, max = Infinity, retired = null) => seating.assignSeats(id, members, prevZone?.desks, prevSeats, { ...SLOTS, max }, retired);
export { machineList, floorWorld, layoutKey, planInputsKey, terminalMembers, zoneColor, seatColor, hash32, ZONE_PALETTE } from "../renderer/layout.js";
export { RETIRE, takeOver } from "../renderer/seating.js";
export { FLOOR_STEPS, FLOOR_CAP, POD, SIGN_YAW, podLen, lanesFor, place } from "../renderer/themes/azabu/arrange.js";

// --time and --weather as office.js resolves them, before the look chooses
import { parseTime, presetName } from "../renderer/scene/weather.js";
import { look, pickPreset as pick } from "../renderer/themes/azabu/look.js";
export { PRESETS, PRESET_NAMES } from "../renderer/themes/azabu/look.js";
export const normalizePreset = (name) => presetName(look, name);
export const pickPreset = ({ minutes, flags, override = {} }) => normalizePreset(override.weather) ?? pick({ minutes: parseTime(override.time) ?? minutes, flags });
export const composeWeather = ({ minutes, real, override = {} }) => look.choose({ minutes: parseTime(override.time) ?? minutes, real, forced: normalizePreset(override.weather) });
