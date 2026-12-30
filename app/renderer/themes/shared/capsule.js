// @ts-check
// A table for a group (pure): round for up to six, then longer and longer with round ends, one seat at each end and the rest along the
// two sides. The left end never moves and a seat keeps its number, so a table that grows only gets longer to the right.

/** @typedef {import("../../contracts/theme.d.ts").XZ} XZ */
const ROUND = 6, PI = Math.PI, r3 = (/** @type {number} */ v) => Math.round(v * 1000) / 1000;
/** Metres: from the middle of an end to its edge, to a seat, to a free point behind it, to the end of the place; between two seats at a side. */
export const TABLE = Object.freeze({ top: 0.8, seat: 1.13, behind: 1.55, half: 1.65, step: 0.8 });

/** Chairs at the table of a group: always an even number, at least four. */
export const chairs = (/** @type {number} */ members) => Math.max(4, 2 * Math.ceil(members / 2));
/** The straight part between the two round ends; 0 = a round table. */
export const straight = (/** @type {number} */ members, k = 1) => { const n = chairs(members); return n <= ROUND ? 0 : r3(((n - 2) / 2 - 1) * TABLE.step * k); };
/** How long the whole place is, chairs and the way round them included; it is 2 × TABLE.half wide. */
export const placeLength = (/** @type {number} */ members, k = 1) => r3(straight(members, k) + 2 * TABLE.half * k);

/**
 * The seats and what the drawing needs. (x, z): the middle of the left end; ry: how the table is turned (as rotation.y); k: its size.
 * plate: where a seat's name plate stands, out: the direction from the table to the seat.
 * @param {number} members @param {{ x: number, z: number, ry?: number, k?: number, seatY: number }} at
 */
export function capsule(members, { x, z, ry = 0, k = 1, seatY }) {
  const n = chairs(members), L = straight(members, k), c = Math.cos(ry), s = Math.sin(ry);
  const at = (/** @type {number} */ u, /** @type {number} */ v) => /** @type {XZ} */ ([r3(x + u * c + v * s), r3(z - u * s + v * c)]);
  // u: the middle of the round end (or the point of the side) the seat belongs to; a: its direction from there
  const seat = (/** @type {number} */ u, /** @type {number} */ a) => {
    const du = Math.sin(a), dv = Math.cos(a), out = a + ry, off = (/** @type {number} */ r, side = 0) => at(u + du * r * k + dv * side * k, dv * r * k - du * side * k);
    return { chair: off(TABLE.seat), facing: r3(out > 0 ? out - PI : out + PI), seatY, stand: off(TABLE.seat + 0.18, 0.4), approach: off(TABLE.behind), plate: off(TABLE.top - 0.25), out: r3(out) };
  };
  // a round table has a gap between two seats at the corner toward −x +z, however it is turned: room for its sign
  const seats = L === 0
    ? Array.from({ length: n }, (_, i) => seat(0, (n === 4 ? 0 : PI / 4 - ry) + (i / n) * 2 * PI))
    : [seat(0, -PI / 2), seat(L, PI / 2), ...Array.from({ length: n - 2 }, (_, i) => seat((i >> 1) * TABLE.step * k, i % 2 ? PI : 0))];
  return { seats, straight: L, k, ry: r3(ry), middle: at(L / 2, 0) };
}
