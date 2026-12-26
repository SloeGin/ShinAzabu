// What is left of the agent subscriptions, on three small TVs that hang from the ceiling band over the lounge, side by
// side: icon and ticker code, then a bar and the number for each window. Fewer than three subscriptions: the others are dark. None:
// no TVs. They are gone with the ceiling when one looks down from above.
import { bx, cy, ctex, FONT_SANS } from "../../scene/style.js";
import { TONES, tone, drawIcon } from "../../scene/usage.js";
import { free } from "../shared/shapes.js";
import { FLOOR } from "./floorplan.js";

export const TV = Object.freeze({ w: 1.24, h: 0.64, d: 0.05 });
/** The white line on a bar: how much of the window's time is left. A bar that ends before it is used up early at this pace. */
export const MARK = "#ffffff";
const PX = [640, 330], MOST = 3, CASE = 0x23262e, FRONT = 0.18, DROP = 0.14, STEP = 1.5, BLOCKS = 10, BAR = [146, 28, 23];

/** Where they hang, on the floor's own coordinates: over the lounge, a little to the right, as the first view looks past them to the left. */
export function tvSpots(P) {
  const mid = (P.lounge.x0 + P.lounge.x1) / 2 + 0.25;
  return Array.from({ length: MOST }, (_, k) => ({ x: mid + (k - 1) * STEP, y: FLOOR.ceilY - DROP - TV.h / 2, z: P.lounge.z0 + FLOOR.ceilBand - FRONT }));
}

/** entry: scene/usage.js, or null for a dark screen. */
export function drawTv(k, w, h, entry) {
  k.fillStyle = entry ? "#0e1522" : "#0a0c11"; k.fillRect(0, 0, w, h);
  if (!entry) return;
  drawIcon(k, entry.icon, entry.code, 66, 62, 84);
  k.fillStyle = "#eef3fa"; k.textAlign = "left"; k.textBaseline = "middle"; k.font = `800 80px ${FONT_SANS}`; k.fillText(entry.code, 128, 66);
  const one = entry.windows.length === 1;
  entry.windows.forEach((win, i) => {
    const y = one ? 220 : 170 + i * 98, tall = one ? 74 : 56, color = TONES[tone(win.left, entry.stale)];
    k.textAlign = "left"; k.fillStyle = "#a9b7c9"; k.font = `700 56px ${FONT_SANS}`; k.fillText(win.span, 24, y + 2);
    for (let b = 0; b < BLOCKS; b++) { k.fillStyle = "#26334a"; k.fillRect(BAR[0] + b * BAR[1], y - tall / 2, BAR[2], tall); }
    k.fillStyle = color;
    for (let b = 0; b < BLOCKS; b++) { const part = Math.max(0, Math.min(1, win.left / 100 * BLOCKS - b)); if (part > 0) k.fillRect(BAR[0] + b * BAR[1], y - tall / 2, BAR[2] * part, tall); }
    if (win.timeLeft != null) {
      const x = BAR[0] + (BLOCKS * BAR[1] - BAR[1] + BAR[2]) * win.timeLeft / 100, h2 = tall / 2 + 9;
      k.fillStyle = "#0e1522"; k.fillRect(x - 8, y - h2, 16, 2 * h2); k.fillStyle = MARK; k.fillRect(x - 4, y - h2, 8, 2 * h2);
    }
    k.fillStyle = color; k.textAlign = "right"; k.font = `800 72px ${FONT_SANS}`; k.fillText(`${win.left}%`, w - 18, y + 2);
  });
}

/** → { setUsage(list), dispose() } */
export function usageTvs(group, P, fader) {
  const T = globalThis.THREE; let tvs = null;
  function clear() { if (!tvs) return; fader?.delete(tvs); free(tvs); tvs = null; }
  function hang(entry, { x, y, z }) {
    const g = new T.Group(); g.name = "usage tv"; g.userData.app = entry?.app ?? null; g.position.set(x, y, z); tvs.add(g);
    bx(g, TV.w, TV.h, TV.d, CASE, 0, -TV.h / 2, 0, 0.012);
    for (const s of [-1, 1]) cy(g, 0.012, 0.012, DROP, CASE, s * TV.w * 0.32, TV.h / 2, 0, 0, 8);
    const map = ctex(...PX, (k, w, h) => drawTv(k, w, h, entry)); map.anisotropy = 8;
    const screen = new T.Mesh(new T.PlaneGeometry(TV.w - 0.06, TV.h - 0.06), new T.MeshBasicMaterial({ map, color: 0xd8d8d8 })); screen.name = "screen"; screen.position.z = TV.d / 2 + 0.016; g.add(screen);
  }
  return {
    setUsage(list) {
      clear(); if (!list.length) return;
      tvs = new T.Group(); tvs.name = "usage tvs"; group.add(tvs); fader?.hideWhenFaded(tvs);
      tvSpots(P).forEach((at, i) => hang(list[i] ?? null, at));
    },
    dispose: clear,
  };
}
