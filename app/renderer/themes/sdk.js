// What a theme from outside the app gets: its index.js exports (sdk) => theme (contracts/theme.d.ts) and imports nothing but its own
// files, so it does not depend on where ours are. Everything here is described in docs/theme-prompt.md; what is listed stays, and
// `api` rises when something a theme relies on changes.
import * as style from "../scene/style.js";
import { LOGOS, drawMark } from "../scene/logo.js";
import { MOD_BOX } from "../scene/modbox.js";
import { MOD_PALETTE } from "../scene/modarea.js";
import { standFor, standMesh, isStandShared } from "../scene/stands.js";
import { TONES, tone, drawIcon } from "../scene/usage.js";
import * as shapes from "./shared/shapes.js";
import { makeLeafKit, pot, monstera, fiddleFig, snakePlant, tinyPlant } from "./shared/plants.js";
import { look } from "./azabu/look.js";

export const SDK_API = 1;
const pick = (from, names) => Object.freeze(Object.fromEntries(names.map((n) => { if (!(n in from)) throw new Error(`sdk: no ${n}`); return [n, from[n]]; })));
const STYLE = ["PALETTE", "OUTLINE_T", "FONT_SANS", "FONT_SERIF", "mulberry32", "clamp", "smoothstep", "ctex", "glowTexture", "streakTexture", "toon", "basic", "toonMat", "outlineMaterial", "glassMaterial",
  "isSharedMaterial", "isSharedTexture", "decal", "bx", "cy", "cn", "ic", "rod", "vplane", "fplane", "glowSprite", "lightPool"];
const SHAPES = ["group", "add", "rrect", "extr", "sector", "upright", "slab", "flat", "inward", "bake", "free"];

/** texture(path): a THREE.Texture of a picture in the theme's folder. */
export function createSdk({ texture }) {
  return Object.freeze({
    api: SDK_API,
    get THREE() { return globalThis.THREE; },
    style: pick(style, STYLE), shapes: pick(shapes, SHAPES), plants: Object.freeze({ makeLeafKit, pot, monstera, fiddleFig, snakePlant, tinyPlant }),
    logo: Object.freeze({ LOGOS, drawMark }), stands: Object.freeze({ standFor, standMesh, isStandShared }),
    usage: Object.freeze({ TONES, tone, drawIcon }),
    MOD_BOX, MOD_PALETTE,
    /** Today's office through the day: mist from 6, day from 9, dusk from 17, night from 19; rain, snow and fog on top. */
    dayLook: look,
    texture,
  });
}
/** The theme an outside index.js makes, under the id and name of its theme.json. */
export function makeTheme(make, manifest, sdk) {
  if (typeof make !== "function") throw new Error("index.js must export default a function: (sdk) => theme");
  const theme = make(sdk);
  if (!theme || typeof theme !== "object") throw new Error("index.js: the function must return the theme");
  for (const k of ["arrange", "shellKey", "buildShell", "buildDesks"]) if (typeof theme[k] !== "function") throw new Error(`the theme has no ${k}()`);
  for (const k of ["slots", "look", "slotNames", "weatherHint"]) if (!theme[k] || typeof theme[k] !== "object") throw new Error(`the theme has no ${k}`);
  return Object.freeze({ ...theme, id: manifest.id, name: manifest.name });
}
