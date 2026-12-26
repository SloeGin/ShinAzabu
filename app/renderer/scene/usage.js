// @ts-check
// What is left of the agent subscriptions (backend state.usage), on its way to the theme's shell: with loaded icons, told only when
// something shown has changed. The colours and the icon are shared, so that every theme means the same by them.
import { agentFor } from "../agents.js";
import { loadImage } from "./modplots.js";
import { FONT_SANS } from "./style.js";

/** @typedef {import("../contracts/theme.d.ts").Usage} Usage */

export const TONES = Object.freeze({ good: "#4fd68a", low: "#ffab4a", out: "#ff6257", stale: "#9aa3ad" });
/** Of `left` percent: the name of its colour in TONES. @param {number} left @param {boolean} stale @returns {keyof typeof TONES} */
export const tone = (left, stale) => (stale ? "stale" : left >= 50 ? "good" : left >= 20 ? "low" : "out");

/** Draw an entry's icon with its middle at (x, y); its name's first letter while there is none. @param {any} k a canvas context @param {any} icon @param {string} name @param {number} x @param {number} y @param {number} size @param {string} [ink] the letter's colour */
export function drawIcon(k, icon, name, x, y, size, ink = "#ffffff") {
  if (!icon) { k.fillStyle = ink; k.textAlign = "center"; k.textBaseline = "middle"; k.font = `800 ${Math.round(size * 0.8)}px ${FONT_SANS}`; k.fillText([...name][0]?.toUpperCase() ?? "?", x, y); return; }
  const w = icon.naturalWidth || 1, h = icon.naturalHeight || 1, q = size / Math.max(w, h);
  k.drawImage(icon, x - (w * q) / 2, y - (h * q) / 2, w * q, h * q);
}

/**
 * set(state.usage): tells the shell that stands, once per change; built(shell): a new shell hears what it is now.
 * @param {{ shell: () => any, loadIcon?: (url: string) => Promise<any> }} opts
 */
export function usageFeed({ shell, loadIcon = loadImage }) {
  /** @type {Map<string, any>} */ const icons = new Map();
  /** @type {Usage[]} */ let list = [];
  let shown = "[]";
  /** @type {any[]} */ let entries = [];
  /** @param {string} app */
  function iconOf(app) {
    if (!icons.has(app)) { icons.set(app, null); Promise.resolve(loadIcon(agentFor(app).icon)).catch(() => null).then((img) => { if (img) { icons.set(app, img); refresh(); } }); }
    return icons.get(app);
  }
  function refresh() {
    list = entries.map(({ app, name, code, icon, windows, stale }) => ({ app, name, code, icon: iconOf(icon), windows, stale }));
    const now = JSON.stringify(list.map((e) => ({ ...e, icon: !!e.icon })));
    if (now === shown) return;
    shown = now; shell()?.setUsage?.(list);
  }
  return {
    /** @param {any} next */
    set(next) { entries = Array.isArray(next) ? next : []; refresh(); },
    /** @param {any} s */
    built(s) { s?.setUsage?.(list); },
  };
}
