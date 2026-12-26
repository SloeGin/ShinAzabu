// @ts-check
// The office's logo, drawn on a canvas: the folded S (vector master: art/signage/shin-azabu.svg) and the names, in three
// layouts of different proportions. A theme picks one layout, its colours and its place, and shows it once (Shell.logo).

/** @typedef {{ mid: string, hi: string, lo: string }} MarkInk  the S: its folds, its lit ends, its front */
/** @typedef {MarkInk & { name: string, jp: string, line: string }} Ink  with SHIN AZABU, 新麻布 and the line between them */

const LATIN = '"Helvetica Neue", Arial, sans-serif', JP = '"Hiragino Mincho ProN", "Yu Mincho", serif';
/** The S on its 64 × 76 grid. @type {[keyof MarkInk, number[][]][]} */
const FACES = [
  ["mid", [[0, 18], [32, 0], [64, 18], [50, 26], [32, 16], [21, 22], [64, 46], [64, 58], [32, 76], [0, 58], [14, 50], [32, 60], [43, 54], [0, 30]]],
  ["hi", [[0, 18], [32, 0], [32, 16], [21, 22]]],
  ["hi", [[64, 58], [32, 76], [32, 60], [43, 54]]],
  ["lo", [[0, 18], [21, 22], [64, 46], [64, 58], [43, 54], [0, 30]]],
];

/** The S, h high, its top left corner at (x, y). @param {any} k @param {number} x @param {number} y @param {number} h @param {MarkInk} ink */
export function drawMark(k, x, y, h, ink) {
  k.save(); k.translate(x, y); k.scale(h / 76, h / 76);
  for (const [part, points] of FACES) {
    k.fillStyle = ink[part]; k.beginPath();
    for (const [a, b] of points) k.lineTo(a, b);
    k.closePath(); k.fill();
  }
  k.restore();
}
/** Text spaced out to exactly `width`: x is its left edge, y its middle. @param {any} k @param {string} s @param {number[]} at @param {string} font @param {string} color */
function word(k, s, [x, y, width], font, color) {
  k.font = font; k.textBaseline = "alphabetic"; k.textAlign = "left"; k.fillStyle = color; k.letterSpacing = "0px";
  const m = k.measureText(s);
  k.letterSpacing = `${(width - m.width) / (s.length - 1)}px`;
  k.fillText(s, x, y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  k.letterSpacing = "0px";
}
/** A layout on a grid 100 high: the S [x, y, h], both names [x, y, width, size], the line [x, y, w, h]. */
const layout = (/** @type {number} */ ratio, /** @type {number[]} */ mark, /** @type {number[]} */ name, /** @type {number[]} */ jp, /** @type {number[] | null} */ line = null) => Object.freeze({
  /** width : height */
  ratio,
  /** Fill a canvas of w = ratio × h; the ground stays as it is. */
  draw(/** @type {any} */ k, /** @type {number} */ w, /** @type {number} */ h, /** @type {Ink} */ ink) {
    const u = h / 100, [mx, my, mh] = mark.map((v) => v * u), n = name.map((v) => v * u), j = jp.map((v) => v * u);
    drawMark(k, mx, my, mh, ink);
    word(k, "SHIN AZABU", n, `600 ${n[3]}px ${LATIN}`, ink.name);
    if (line) { const [x, y, a, b] = line.map((v) => v * u); k.fillStyle = ink.line; k.fillRect(x, y, a, b); }
    word(k, "新麻布", j, `bold ${j[3]}px ${JP}`, ink.jp);
  },
});
export const LOGOS = Object.freeze({
  /** One line: over a door, along an edge. */
  wide: layout(8, [14, 12, 76], [104, 50, 440, 66], [604, 50, 182, 56], [574, 24, 2.5, 52]),
  /** The S beside both names: a wall sign. */
  standard: layout(3, [10, 12, 76], [92, 36, 196, 32], [92, 76, 100, 29], [92, 56, 196, 1.4]),
  /** The S over both names: a square sign, a floor, a screen. */
  stacked: layout(1, [28, 8, 52], [9, 73, 82, 12.6], [32, 90, 36, 9.6]),
});
