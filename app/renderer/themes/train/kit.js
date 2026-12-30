// The sea train's colours and the small furniture that is used in several places. Its shapes are the shared ones.
import { bx, cy, rod } from "../../scene/style.js";
import { group, slab, upright, rrect } from "../shared/shapes.js";

export const C = Object.freeze({
  maroon: 0x6f2a2c, cream: 0xb8ab8b, gold: 0xa58240, brass: 0xb98f45, wood: 0x6b3f28, woodDark: 0x4c2b1d, woodLight: 0x8f5b38, floor: 0x7d5233, runner: 0x7f2f33, runnerEdge: 0xc09a4e,
  velvet: 0x8a2f35, velvetDark: 0x6b2329, green: 0x2f5a4a, greenDark: 0x234437, wall: 0xcdb98e, linen: 0xb3a98f, white: 0xb8b09c, black: 0x2a2624, metal: 0x55565c, steel: 0x8f9298, indigo: 0x35507a, red: 0xc23b2c,
  leather: 0x8a5730, torii: 0xd2402a,
});
/** Outlines: small things, large ones. */
export const T1 = 0.014, T2 = 0.022;
export { box, group, add, rrect, extr, slab, upright, flat, bake, free } from "../shared/shapes.js";

export const cup = (p, x, y, z, m = C.white) => cy(p, 0.045, 0.035, 0.075, m, x, y, z, 0.007, 10);
/** A velvet back on a seat whose front edge is at z = 0. */
const back = (g, w, h, color) => { upright(group(g, 0, 0.48, -0.53), (q) => rrect(w + 2 * q, 0.14 + 2 * q, 0.06), h, color, 0, 0, 0, T1); bx(g, w + 0.04, 0.06, 0.18, C.woodLight, 0, 0.48 + h + 0.005, -0.53, T1); };
/** A single seat that looks along +z; its cushion ends at z = 0 and is 0.5 high. */
export function viewSeat(p, x, z) {
  const g = group(p, x, 0, z);
  cy(g, 0.22, 0.25, 0.05, C.brass, 0, 0.02, -0.3, T1, 14); cy(g, 0.05, 0.05, 0.24, C.brass, 0, 0.07, -0.3, 0, 10);
  slab(g, 0.74, 0.2, 0.56, 0.08, C.velvet, 0, 0.3, -0.28, T1); back(g, 0.74, 0.42, C.velvet);
  for (const s of [-1, 1]) { bx(g, 0.07, 0.05, 0.4, C.woodLight, s * 0.36, 0.63, -0.24, T1); bx(g, 0.05, 0.13, 0.05, C.woodDark, s * 0.36, 0.495, -0.1, 0); }
}
export function armchair(p, x, z, facing) {
  const c = group(p, x, 0, z, facing);
  bx(c, 0.62, 0.26, 0.5, C.woodDark, 0, 0.03, -0.3, T1); slab(c, 0.7, 0.2, 0.56, 0.08, C.velvet, 0, 0.3, -0.28, T1); back(c, 0.72, 0.46, C.velvet);
  for (const e of [-1, 1]) slab(c, 0.1, 0.28, 0.44, 0.04, C.velvetDark, e * 0.39, 0.4, -0.22, T1);
}
/** A small round table with a cup. */
export function sideTable(p, x, z, color) { cy(p, 0.17, 0.17, 0.03, C.woodLight, x, 0.6, z, 0.008, 16); cy(p, 0.025, 0.025, 0.57, C.brass, x, 0.03, z, 0, 8); cy(p, 0.1, 0.12, 0.02, C.woodDark, x, 0.02, z, 0.006, 14); cup(p, x, 0.642, z, color); }
/** A lamp with a paper shade on a table whose top is at y. */
export function tableLamp(p, x, y, z, shade) { cy(p, 0.055, 0.07, 0.02, C.brass, x, y + 0.006, z, 0.006, 12); rod(p, [x, y + 0.03, z], [x, y + 0.24, z], 0.012, C.brass, 0); cy(p, 0.05, 0.12, 0.12, shade, x, y + 0.2, z, 0.01, 12); }
