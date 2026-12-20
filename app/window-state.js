// The main window's size and place (pure helpers; main.js does the Electron side).
// First launch: 85% of the work area of the display the pointer is on, centred, between the old 1100 × 760 and
// 2000 × 1300. After that: the size, place, maximized and fullscreen state it was last closed with, kept in
// window.json next to config.json (not in config.json: the backend rewrites that file whole). If the display it was
// on is gone, the first-launch size again. Screenshot / perf / capture runs keep a fixed 1100 × 760 window.
import fs from "node:fs";
import path from "node:path";

export const FIXED = Object.freeze({ width: 1100, height: 760 });
const SHARE = 0.85, MAX = { width: 2000, height: 1300 }, MIN_REAL = { width: 400, height: 300 };

/** { x, y, width, height } for a first launch on a display with this work area. */
export function defaultBounds(area) {
  const fit = (k) => Math.min(area[k], Math.max(FIXED[k], Math.min(MAX[k], Math.round(area[k] * SHARE))));
  const width = fit("width"), height = fit("height");
  return { x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2), width, height };
}

const finite = (b) => b && ["x", "y", "width", "height"].every((k) => Number.isFinite(b[k]));
const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
  * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/**
 * The saved bounds if they still sit on one of these work areas (at least a third of the window on it), shrunk and
 * moved onto that display if they no longer fit it; null when there is nothing usable (then: defaultBounds).
 */
export function restoreBounds(saved, areas) {
  if (!finite(saved) || saved.width < MIN_REAL.width || saved.height < MIN_REAL.height) return null;
  let best = null, most = 0;
  for (const a of areas ?? []) { const o = overlap(saved, a); if (o > most) { most = o; best = a; } }
  if (!best || most < (saved.width * saved.height) / 3) return null;
  const width = Math.min(saved.width, best.width), height = Math.min(saved.height, best.height);
  const x = Math.min(Math.max(saved.x, best.x), best.x + best.width - width);
  const y = Math.min(Math.max(saved.y, best.y), best.y + best.height - height);
  return { x, y, width, height };
}

/** window.json: in SHINAZABU_CONFIG_DIR or ~/.config/shinazabu, like config.json. */
export function windowStateFile(env, home) {
  return path.join(env.SHINAZABU_CONFIG_DIR || path.join(home, ".config", "shinazabu"), "window.json");
}

/** { bounds, fullscreen, maximized } or null (missing, unreadable, not an object). */
export function readWindowState(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    return s && typeof s === "object" ? { bounds: s.bounds ?? null, fullscreen: s.fullscreen === true, maximized: s.maximized === true } : null;
  } catch { return null; }
}

/** Write it (best effort: a read-only config dir only loses the remembered size). */
export function writeWindowState(file, { bounds, fullscreen, maximized }) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ bounds, fullscreen: !!fullscreen, maximized: !!maximized }) + "\n");
    fs.renameSync(tmp, file);
  } catch { /* not fatal */ }
}
