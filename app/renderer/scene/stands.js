/* =====================================================================
   Shin Azabu · Stands for office-terminal desks (office-terminal stands)
   ---------------------------------------------------------------------
   The paper robot at an office terminal's desk is short (≈ 60 % of a person), so it stands on something:
   a cardboard fruit box (a fruit logo and its name) or an upside-down beer crate (yellow / green / blue, each
   colour one made-up Japanese beer brand). Which one is fixed per terminal address (FNV-1a hash), so a terminal
   keeps its stand across reloads and floor switches.

   standFor(address) → { kind: "box", fruit, w, d, h } | { kind: "crate", beer, w, d, h }   (pure)
   standMesh(stand)  → THREE.Group (body + outline), resting on y = 0, its front (+z) toward the desk's −z side
   isStandShared(x)  → true for the module-cached geometry / materials / textures (never disposed by a zone)
   ===================================================================== */

import { hash32 } from "../layout.js";
import { ctex, toonMat, outlineMaterial, FONT_SANS } from "./style.js";

const R = () => globalThis.THREE;

/** Stand sizes (world units). The robot's feet go on top: people.js adds `h` to its foot height. */
export const STAND = Object.freeze({
  box: Object.freeze({ w: 0.46, d: 0.34, h: 0.3 }),
  crate: Object.freeze({ w: 0.48, d: 0.34, h: 0.27 }),
});

/** Fruit boxes: the logo drawn on the side and the fruit's name under it. */
export const FRUITS = Object.freeze([
  { id: "mikan", name: "みかん", color: "#f39a2b" },
  { id: "momo", name: "もも", color: "#f4a0a6" },
  { id: "budou", name: "ぶどう", color: "#7d5ba6" },
  { id: "banana", name: "バナナ", color: "#f2d04b" },
  { id: "sakuranbo", name: "さくらんぼ", color: "#d8343f" },
  { id: "suika", name: "すいか", color: "#3f9e4d" },
  { id: "nashi", name: "なし", color: "#d9c46a" },
].map((f) => Object.freeze(f)));

/** Beer crates: one made-up brand per colour (none is a real brewery's name). */
export const BEERS = Object.freeze([
  { id: "yellow", color: "#efbd2c", ink: "#8a5a08", name: "ひなた生", sub: "HINATA LAGER" },
  { id: "green", color: "#3d9a5c", ink: "#256b3c", name: "森乃ビール", sub: "MORINO DRAFT" },
  { id: "blue", color: "#3a6cb5", ink: "#24508f", name: "渚ドライ", sub: "NAGISA DRY" },
].map((b) => Object.freeze(b)));

/** The stand under this terminal's robot: deterministic per address. */
export function standFor(address) {
  const h = hash32(`stand:${address ?? ""}`);
  if (h % 2 === 0) return { kind: "box", fruit: FRUITS[(h >>> 1) % FRUITS.length], ...STAND.box };
  return { kind: "crate", beer: BEERS[(h >>> 1) % BEERS.length], ...STAND.crate };
}
/** How much higher the robot stands on this terminal's stand. */
export const standHeight = (address) => standFor(address).h;

// ---------------------------------------------------------------- drawing (module cache, shared by every zone)
let GEO = null;
const MATS = new Map();      // variant id → [6 face materials]
const SHARED = new Set();

const KRAFT = "#c99a5f", KRAFT_DARK = "#9a6f3e", TAPE = "#e2c896";

function drawFruit(g, f, cx, cy, r) {
  const leaf = (x, y, a) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = "#4f9a3c"; g.beginPath(); g.ellipse(0, 0, r * 0.38, r * 0.17, 0, 0, Math.PI * 2); g.fill(); g.restore(); };
  g.fillStyle = f.color; g.strokeStyle = "#3a2a1a"; g.lineWidth = 3;
  const disc = (x, y, rr) => { g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill(); g.stroke(); };
  if (f.id === "budou") {
    for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-0.5, 0], [0.5, 0], [0, 1]]) disc(cx + dx * r * 0.42, cy + dy * r * 0.4, r * 0.26);
    leaf(cx + r * 0.3, cy - r * 0.78, -0.4);
  } else if (f.id === "sakuranbo") {
    g.strokeStyle = "#4f7a2c"; g.lineWidth = 4;
    g.beginPath(); g.moveTo(cx - r * 0.35, cy + r * 0.2); g.quadraticCurveTo(cx, cy - r * 0.9, cx + r * 0.1, cy - r * 0.85); g.stroke();
    g.beginPath(); g.moveTo(cx + r * 0.4, cy + r * 0.25); g.quadraticCurveTo(cx + r * 0.15, cy - r * 0.6, cx + r * 0.1, cy - r * 0.85); g.stroke();
    g.strokeStyle = "#3a2a1a"; g.lineWidth = 3;
    disc(cx - r * 0.35, cy + r * 0.35, r * 0.34); disc(cx + r * 0.4, cy + r * 0.4, r * 0.34);
    leaf(cx + r * 0.32, cy - r * 0.82, 0.5);
  } else if (f.id === "banana") {
    g.lineWidth = r * 0.42; g.lineCap = "round"; g.strokeStyle = "#3a2a1a";
    g.beginPath(); g.arc(cx, cy - r * 0.55, r * 0.9, Math.PI * 0.18, Math.PI * 0.82); g.stroke();
    g.lineWidth = r * 0.3; g.strokeStyle = f.color;
    g.beginPath(); g.arc(cx, cy - r * 0.55, r * 0.9, Math.PI * 0.18, Math.PI * 0.82); g.stroke();
    g.lineCap = "butt";
  } else if (f.id === "suika") {
    g.beginPath(); g.moveTo(cx - r, cy - r * 0.2); g.arc(cx, cy - r * 0.2, r, 0, Math.PI); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "#e8484f"; g.beginPath(); g.moveTo(cx - r * 0.8, cy - r * 0.2); g.arc(cx, cy - r * 0.2, r * 0.8, 0, Math.PI); g.closePath(); g.fill();
    g.fillStyle = "#2a1c14"; for (const dx of [-0.4, 0, 0.4]) { g.beginPath(); g.ellipse(cx + dx * r, cy + r * 0.15, 3, 5, 0, 0, Math.PI * 2); g.fill(); }
  } else if (f.id === "nashi" || f.id === "momo") {
    disc(cx, cy + r * 0.1, r * 0.85);
    if (f.id === "momo") { g.strokeStyle = "rgba(160,60,70,0.6)"; g.beginPath(); g.moveTo(cx, cy - r * 0.6); g.quadraticCurveTo(cx - r * 0.25, cy + r * 0.1, cx, cy + r * 0.8); g.stroke(); }
    leaf(cx + r * 0.3, cy - r * 0.78, -0.5);
  } else {                                                      // mikan
    disc(cx, cy + r * 0.1, r * 0.85);
    g.fillStyle = "#4f9a3c"; g.beginPath(); g.arc(cx, cy - r * 0.7, r * 0.12, 0, Math.PI * 2); g.fill();
    leaf(cx + r * 0.28, cy - r * 0.8, -0.35);
  }
}

/** A cardboard side: kraft, flap seam, the fruit logo and its name. */
function boxSide(fruit, wide) {
  return ctex(wide ? 256 : 192, 168, (g, w, h) => {
    g.fillStyle = KRAFT; g.fillRect(0, 0, w, h);
    g.fillStyle = KRAFT_DARK; g.fillRect(0, 0, w, 6); g.fillRect(0, h - 6, w, 6);
    g.strokeStyle = "rgba(90,60,30,0.35)"; g.lineWidth = 2; g.strokeRect(5, 10, w - 10, h - 20);
    drawFruit(g, fruit, w / 2, h * 0.4, 34);
    g.fillStyle = "#4a3018"; g.font = `bold ${wide ? 30 : 26}px ${FONT_SANS}`; g.textAlign = "center"; g.textBaseline = "alphabetic";
    g.fillText(fruit.name, w / 2, h - 22);
  });
}
function boxTop() {
  return ctex(192, 144, (g, w, h) => {
    g.fillStyle = KRAFT; g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(90,60,30,0.35)"; g.fillRect(0, h / 2 - 1, w, 2);      // the two flaps meet
    g.fillStyle = TAPE; g.fillRect(w / 2 - 18, 0, 36, h);                      // packing tape across
  });
}
/**
 * A crate side, like a real bottle crate: a rim band with a big hand hole, a wide window across the middle, and (on the
 * long sides) the brand on a white plate along the base. The holes are transparent (alphaTest): through them you see
 * the dividers inside and the far wall. Drawn upright, then turned over — the crate stands upside down, so the plate
 * and the brand are on their head at the top and the hand holes are at the floor.
 */
function crateSide(beer, wide) {
  const W = wide ? 256 : 192, H = 192;
  return ctex(W, H, (g, w, h) => {
    g.translate(w / 2, h / 2); g.rotate(Math.PI); g.translate(-w / 2, -h / 2);
    g.fillStyle = beer.color; g.fillRect(0, 0, w, h);
    const edge = "rgba(30,24,30,0.55)";
    const hole = (x0, y0, x1, y1, r) => {
      const x = x0 * w, y = y0 * h, ww = (x1 - x0) * w, hh = (y1 - y0) * h;
      g.save(); g.beginPath(); g.roundRect ? g.roundRect(x, y, ww, hh, r) : g.rect(x, y, ww, hh);
      g.globalCompositeOperation = "destination-out"; g.fillStyle = "#000"; g.fill(); g.restore();   // opaque: cut all the way
      g.save(); g.beginPath(); g.roundRect ? g.roundRect(x, y, ww, hh, r) : g.rect(x, y, ww, hh);
      g.strokeStyle = edge; g.lineWidth = 3; g.stroke(); g.restore();                // the moulded lip round each hole
    };
    // bands and corner posts (a shade darker), then the holes cut through
    g.fillStyle = "rgba(0,0,0,0.10)";
    g.fillRect(0, 0, w, h * 0.04); g.fillRect(0, h * 0.29, w, h * 0.03); g.fillRect(0, h * 0.67, w, h * 0.02); g.fillRect(0, h * 0.96, w, h * 0.04);
    g.fillRect(0, 0, w * 0.06, h); g.fillRect(w * 0.94, 0, w * 0.06, h);
    hole(wide ? 0.16 : 0.2, 0.07, wide ? 0.84 : 0.8, 0.27, 14);                       // hand hole in the rim
    hole(0.08, 0.33, 0.92, 0.66, 16);                                                  // the big window
    if (wide) {                                                                        // logo plate on the base band
      g.fillStyle = "#f6f3ea"; g.beginPath();
      g.roundRect ? g.roundRect(w * 0.13, h * 0.7, w * 0.74, h * 0.24, 6) : g.rect(w * 0.13, h * 0.7, w * 0.74, h * 0.24); g.fill();
      g.strokeStyle = edge; g.lineWidth = 2; g.stroke();
      g.fillStyle = beer.ink; g.textAlign = "center"; g.textBaseline = "alphabetic";
      g.font = `900 30px ${FONT_SANS}`; g.fillText(beer.name, w / 2, h * 0.85);
      g.font = `bold 12px ${FONT_SANS}`; g.fillText(beer.sub, w / 2, h * 0.915);
    }
    g.strokeStyle = edge; g.lineWidth = 4; g.strokeRect(0, 0, w, h);                  // the crate's own edges (no outline shell)
  });
}
function crateTop(beer) {
  return ctex(192, 144, (g, w, h) => {                                         // the crate's bottom, now on top
    g.fillStyle = beer.color; g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(0,0,0,0.22)";
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) g.fillRect(14 + i * 44, 14 + j * 42, 32, 30);
  });
}

function faceMats(stand) {
  const key = stand.kind === "box" ? `box:${stand.fruit.id}` : `crate:${stand.beer.id}`;
  if (MATS.has(key)) return MATS.get(key);
  const T = R();
  const wide = stand.kind === "box" ? boxSide(stand.fruit, true) : crateSide(stand.beer, true);
  const narrow = stand.kind === "box" ? boxSide(stand.fruit, false) : crateSide(stand.beer, false);
  const top = stand.kind === "box" ? boxTop() : crateTop(stand.beer);
  const base = stand.kind === "box" ? KRAFT_DARK : stand.beer.color;
  const crate = stand.kind === "crate";
  const m = (map) => toonMat(crate ? { map, alphaTest: 0.5, side: T.DoubleSide } : { map });
  const bottom = crate ? toonMat({ visible: false }) : toonMat({ color: new T.Color(base) });   // a crate's open mouth is on the floor
  // BoxGeometry face order: +x, −x, +y, −y, +z, −z
  const mats = [m(narrow), m(narrow), crate ? toonMat({ map: top, side: T.DoubleSide }) : m(top), bottom, m(wide), m(wide)];
  for (const x of [...mats, wide, narrow, top]) SHARED.add(x);
  MATS.set(key, mats);
  return mats;
}

const DIV = new Map();
function dividerMat(beer) {
  if (!DIV.has(beer.id)) { const m = toonMat({ color: new (R().Color)(beer.color).multiplyScalar(0.82) }); SHARED.add(m); DIV.set(beer.id, m); }
  return DIV.get(beer.id);
}

/** One stand, resting on y = 0, centred on its origin; rotate it to the desk's facing. */
export function standMesh(stand) {
  const T = R();
  if (!GEO) { GEO = new T.BoxGeometry(1, 1, 1); SHARED.add(GEO); SHARED.add(outlineMaterial()); }
  const g = new T.Group();
  g.name = "terminal-stand";
  g.userData.stand = stand;
  const body = new T.Mesh(GEO, faceMats(stand));
  body.scale.set(stand.w, stand.h, stand.d); body.position.y = stand.h / 2;
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  if (stand.kind === "crate") {
    // the bottle dividers, hanging from the crate's bottom (now its top): seen through the window and the hand holes
    const dm = dividerMat(stand.beer);
    const wall = (x, z, sx, sz) => { const d = new T.Mesh(GEO, dm); d.scale.set(sx, stand.h * 0.62, sz); d.position.set(x, stand.h * 0.69, z); g.add(d); };
    for (const z of [-1, 0, 1]) wall(0, z * stand.d / 4, stand.w - 0.02, 0.008);
    for (const x of [-2, -1, 0, 1, 2]) wall(x * stand.w / 6, 0, 0.008, stand.d - 0.02);
  } else {
    const t = 0.014;                                                           // outline shell, like the desk parts
    const ol = new T.Mesh(GEO, outlineMaterial());
    ol.scale.set(stand.w + 2 * t, stand.h + 2 * t, stand.d + 2 * t); ol.position.y = stand.h / 2;
    g.add(ol);
  }
  return g;
}

/** Module-cached stand resources: shared by every zone build, never disposed by one. */
export const isStandShared = (x) => !!x && SHARED.has(x);
