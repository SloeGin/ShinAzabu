// The ship's colours, chair and lines; its shapes are the shared ones (themes/shared/shapes.js).
import { basic, bx, cy, rod } from "../../scene/style.js";
import { group, sector, upright } from "../shared/shapes.js";

const PI = Math.PI;
/** shell, shell2, floor: large surfaces, never lighter than PALETTE.lightWallMax. white: furniture. as white as can be without
 * glowing. sofa: a hair above, so that it glows a little and its edges stay. */
export const C = Object.freeze({ shell: 0xd9d1c3, shell2: 0xc9c2b4, floor: 0xcbc8c2, white: 0xdad9d7, sofa: 0xdedee0, grey: 0x9a9da6, dark: 0x2e3242, seam: 0x8d8f98, orange: 0xe0713a, blue: 0x2f6fe0, soil: 0x5a4636 });
/** Light lines: pure white and a cooler one. */
export const LIT = 0xffffff, COOL = 0xdcebff;

export { box, group, add, rrect, extr, sector, upright, slab, flat, inward, bake, free } from "../shared/shapes.js";

/** A white chair with a low round back; c is where one sits, facing as people do. */
export function chair(p, x, z, facing, color) {
  const c = group(p, x, 0, z, facing);
  cy(c, 0.22, 0.24, 0.04, C.white, 0, 0, 0, 0.01, 20); cy(c, 0.035, 0.045, 0.34, C.grey, 0, 0.04, 0, 0, 8);
  cy(c, 0.27, 0.2, 0.06, C.white, 0, 0.37, 0, 0.012, 22); cy(c, 0.25, 0.26, 0.06, color, 0, 0.43, 0, 0.01, 22);
  upright(c, (q) => sector(0.23 - q, 0.3 + q, PI / 2 - 0.95 - q, PI / 2 + 0.95 + q), 0.36, C.white, 0, 0.5, 0, 0.014, 8);
  rod(c, [0, 0.4, -0.22], [0, 0.56, -0.315], 0.025, C.grey);
  return c;
}

export const line = (p, w, h, d, x, y, z, c = COOL) => bx(p, w, h, d, basic(c), x, y, z);
