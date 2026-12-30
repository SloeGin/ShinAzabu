// @ts-check
// A group at the long table in the middle of the office (pure). The shell draws the table, its eight chairs and the whiteboard;
// tables.js puts the group's name on the board and its name plates on the table.
import { CHAIR_SEAT_Y } from "./places.js";

/** The table's middle from the hub's, and how far from it people sit. */
export const LONG_TABLE = Object.freeze({ seats: 8, z: 0.15, chair: 0.85, top: 0.74 });
/** Chair column and side (1: toward the camera) of seat 0 … 7: nobody beside or right behind another while the group is small. */
const SEATS = Object.freeze([[1, 1], [3, -1], [2, 1], [0, -1], [0, 1], [2, -1], [3, 1], [1, -1]]);
const r3 = (/** @type {number} */ v) => Math.round(v * 1000) / 1000;

/** @param {import("../../contracts/theme.d.ts").Rect} hub @param {{ x: number, z: number }} center @param {number} facing the sign's */
export function atLongTable(hub, center, facing) {
  const cx = (hub.x0 + hub.x1) / 2 + center.x, cz = (hub.z0 + hub.z1) / 2 + center.z, half = (hub.x1 - hub.x0) / 2, front = (hub.z1 - hub.z0) / 2;
  const at = (/** @type {number} */ u, /** @type {number} */ v) => /** @type {[number, number]} */ ([r3(cx + u), r3(cz + v)]);
  const seats = SEATS.map(([col, side]) => {
    const u = -1.2 + col * 0.8, z = LONG_TABLE.z + side * LONG_TABLE.chair, end = col < 2 ? -1 : 1;
    // behind the far row stands the whiteboard: in from the nearer end of the table, behind the chairs
    return { chair: at(u, z), facing: side > 0 ? r3(Math.PI) : 0, seatY: CHAIR_SEAT_Y, stand: at(u + 0.4 * (side > 0 ? 1 : end), z + side * 0.2), approach: side > 0 ? at(u, front + 0.3) : at(end * (half + 0.3), z - 0.35), plate: at(u, LONG_TABLE.z + side * 0.13), out: side > 0 ? 0 : r3(Math.PI) };
  });
  const [x0, z0] = at(-half, -front), [x1, z1] = at(half, front);
  return { rect: { x0, x1, z0, z1 }, sign: { pos: at(0.35 - half, front - 0.2), facing }, seats, middle: at(0, 0) };
}
