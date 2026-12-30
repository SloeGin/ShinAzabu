// The sea train's patterns, drawn here: kumiko in the hemp-leaf pattern (counter, partitions, door), bands of haze (over the windows),
// the sayagata (signs, headrest cloths), and the milk glass with yellow. One kit for each shell or set of desks; it frees what it made.
import { bx, basic, ctex, toonMat } from "../../scene/style.js";
import { add } from "./kit.js";

const WOOD = "#c79c62", LINE = "#5a3920", GROUND = "#3a241a", FRAME = 0xa87a48, PI = Math.PI;

// The sayagata, on a slant: lines along and across a square grid, as [line, from, to] in line distances. One repeat is 6 × 6, and the
// same again moved by (3, 3). Measured from the person's picture.
export const ALONG = Object.freeze([[1, 3, 8], [0, 0, 1], [0, 4, 5], [2, 0, 1], [2, 4, 5]]), ACROSS = Object.freeze([[0, 2, 6], [5, 2, 6], [1, 2, 3], [1, 5, 6], [4, 2, 3], [4, 5, 6]]);
/** Draw it in the box x, y, w, h; one repeat is `wide` pixels wide and three quarters of that high. */
export function sayagata(g, x, y, w, h, wide, color) {
  const a = wide / 6, b = a * 0.75, n = Math.ceil((w + h) / wide) + 2, e = 0.25;
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); g.transform(a, b, a, -b, 0, 0); g.fillStyle = color;
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (const s of [0, 3]) {
    const p = i * 6 + s, q = j * 6 + s;
    for (const [v, c, d] of ALONG) g.fillRect(p + c - e, q + v - e, d - c + 2 * e, 2 * e);
    for (const [v, c, d] of ACROSS) g.fillRect(p + v - e, q + c - e, 2 * e, d - c + 2 * e);
  }
  g.restore();
}

/** Bands of haze: bars with round ends, some joined by a narrow waist. bars: [row, from, to], joins: [upper row, from, to], in bar heights t. */
function haze(g, x, y, t, bars, joins, wood = WOOD, ground = GROUND) {
  const Y = (r) => y + r * 2 * t;
  for (const [r, a, b] of joins) { g.fillStyle = wood; g.fillRect(x + a * t, Y(r) + t / 2, (b - a) * t, 2 * t); g.fillStyle = ground; for (const e of [a, b]) { g.beginPath(); g.arc(x + e * t, Y(r) + 1.5 * t, t / 2, 0, 7); g.fill(); } }
  g.fillStyle = wood;
  for (const [r, a, b] of bars) { g.beginPath(); g.moveTo(x + (a + 0.5) * t, Y(r)); g.arc(x + (b - 0.5) * t, Y(r) + t / 2, t / 2, -PI / 2, PI / 2); g.arc(x + (a + 0.5) * t, Y(r) + t / 2, t / 2, PI / 2, PI * 1.5); g.fill(); }
}
/** Three panels: two bands left or right, and one alone for a narrow panel. */
const HAZES = [
  [[90, 101, [[0, 0, 6], [0, 6.6, 8.8], [1, 1.2, 10]], [[0, 2.6, 4.4]]], [450, 76, [[0, 6, 18], [1, 0.6, 15], [2, 2, 10], [2, 10.6, 13.6]], [[0, 8.4, 10.2], [1, 3.4, 5.2]]]],
  [[90, 76, [[0, 9, 19], [1, 4, 15], [1, 15.6, 18], [2, 6, 13]], [[0, 11, 13], [1, 8, 10]]], [640, 101, [[0, 0, 7], [1, 2, 11]], [[0, 3.6, 5.4]]]],
  [[372, 84, [[0, 0, 7], [1, 2, 11]], [[0, 3.6, 5.4]]]],
];
const HW = 1024, HH = 242, KW = 256, KH = 444;

/** One tile of the hemp leaf: two rows of triangles, in each three strips from its middle to its corners. */
function leafTile(ground) {
  const m = ctex(KW, KH, (g) => {
    g.fillStyle = ground; g.fillRect(0, 0, KW, KH); const h = KH / 2, lines = [];
    for (let r = -1; r <= 2; r++) for (let c = -1; c <= 2; c++) {
      const x = c * KW + (r & 1 ? KW / 2 : 0), y = r * h, a = [x, y], b = [x + KW, y], d = [x + KW / 2, y + h], e = [x - KW / 2, y + h];
      for (const t of [[a, b, d], [a, d, e]]) { const mid = [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3]; t.forEach((p, i) => lines.push([p, t[(i + 1) % 3], 17], [p, mid, 11])); }
    }
    g.lineCap = "round"; for (const [col, more] of [[LINE, 9], [WOOD, 0]]) for (const [p, q, w] of lines) { g.strokeStyle = col; g.lineWidth = w + more; g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); }
  });
  m.wrapS = m.wrapT = globalThis.THREE.RepeatWrapping; m.anisotropy = 8; return m;
}

/** Milk glass over a window: yellow in the narrow border and in a diamond on every upright. */
function glass(g, w, h) {
  const milk = "#cfc8b4", yellow = "#e0a020", bar = "#4a2f1e", e = 26, n = 4, c = (w - 2 * e) / n, r = 27;
  g.clearRect(0, 0, w, h); g.globalAlpha = 0.9; g.fillStyle = milk; g.fillRect(0, 0, w, h); g.globalAlpha = 1;
  const diamond = (x) => { g.moveTo(x, h / 2 - r); g.lineTo(x + r, h / 2); g.lineTo(x, h / 2 + r); g.lineTo(x - r, h / 2); g.closePath(); }, line = (a, b, x, y) => { g.beginPath(); g.moveTo(a, b); g.lineTo(x, y); g.stroke(); };
  const tint = (path) => { g.save(); g.beginPath(); path(); g.clip(); g.clearRect(0, 0, w, h); g.globalAlpha = 0.86; g.fillStyle = yellow; g.fillRect(0, 0, w, h); g.restore(); };
  tint(() => { g.rect(0, 0, e, h); g.rect(w - e, 0, e, h); }); g.strokeStyle = bar; g.lineWidth = 6;
  for (const y of [e, h - e]) line(0, y, w, y); for (const x of [e, w - e]) line(x, 0, x, h); line(e, h / 2, w - e, h / 2);
  for (let i = 1; i < n; i++) { const x = e + i * c; line(x, 0, x, h); tint(() => diamond(x)); g.beginPath(); diamond(x); g.stroke(); }
  g.lineWidth = 8; g.strokeRect(3, 3, w - 6, h - 6);
}

export function patternKit() {
  const T = globalThis.THREE, own = [], gilded = [], made = {}, keep = (x) => (own.push(x), x), once = (k, make) => (made[k] ??= make());
  const material = {
    lit: () => keep(new T.MeshBasicMaterial({ map: keep(leafTile("#f0d9a4")), color: 0xc2b6a2 })), dark: () => keep(toonMat({ map: keep(leafTile(GROUND)) })),
    ...Object.fromEntries(HAZES.map((parts, i) => [`haze${i}`, () => {
      const draw = (wood, ground) => keep(ctex(HW, HH, (g, w, h) => { g.fillStyle = ground; g.fillRect(0, 0, w, h); for (const [x, y, bars, joins] of parts) haze(g, x, y, 25, bars, joins, wood, ground); }));
      const m = keep(toonMat({ map: draw(WOOD, GROUND), emissive: 0xff6a10, emissiveMap: draw("#ffffff", "#000000"), emissiveIntensity: 0 })); gilded.push(m); return m;
    }])),
  };
  return {
    keep,
    /** How strongly the haze shines golden: 0 is plain wood. */
    gild(k) { for (const m of gilded) m.emissiveIntensity = k; },
    /** A framed panel, w × h, its middle at (x, y, z), its front to the group's +z. kind: lit (paper behind it), dark (wood behind it), haze0 … haze2. */
    panel(p, w, h, x, y, z, kind = "dark", cell = 0.2) {
      const bar = 0.035, geo = new T.PlaneGeometry(w, h), U = geo.attributes.uv, P = geo.attributes.position;
      for (let i = 0; i < U.count; i++) if (kind.startsWith("haze")) U.setX(i, 0.5 + P.getX(i) / (h * HW / HH)); else U.setXY(i, P.getX(i) / cell + 0.5, P.getY(i) / (cell * KH / KW) + 0.5);
      add(p, geo, once(kind, material[kind]), false).position.set(x, y, z);
      for (const s of [-1, 1]) { bx(p, w + 2 * bar, bar, 0.03, FRAME, x, y + s * (h + bar) / 2 - bar / 2, z + 0.004, 0.006); bx(p, bar - 0.002, h, 0.028, FRAME, x + s * (w + bar) / 2, y - h / 2, z + 0.003, 0); }
    },
    cloth: () => once("cloth", () => keep(toonMat({ map: keep(ctex(640, 256, (g, w, h) => { g.fillStyle = "#33564a"; g.fillRect(0, 0, w, h); sayagata(g, 0, 0, w, h, 168, "#93a78a"); })) }))),
    milkGlass: () => once("glass", () => keep(new T.MeshBasicMaterial({ map: keep(ctex(760, 160, glass)), side: T.DoubleSide, transparent: true, depthWrite: false }))),
    /** A paper lamp in a wooden frame; (x, y): the middle of its bottom. */
    andon(p, x, y, z, w = 0.17, h = 0.27) {
      bx(p, w - 0.02, h, w - 0.02, basic(0xefcf92), x, y, z);
      for (const a of [-1, 1]) for (const b of [-1, 1]) bx(p, 0.022, h + 0.03, 0.022, 0x4c2b1d, x + a * w / 2, y - 0.015, z + b * w / 2);
      for (const e of [0, 0.36, 0.7, 1]) bx(p, w + 0.012, e % 1 ? 0.01 : 0.024, w + 0.012, 0x4c2b1d, x, y + e * h - 0.012, z);
    },
    dispose() { for (const x of own) x.dispose(); own.length = 0; },
  };
}
