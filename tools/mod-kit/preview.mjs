#!/usr/bin/env node
// The mod in the real office: the app's fake world with this mod alone in the near plot, camera close on it, saved as
// two screenshots: idle, and unread (3 messages, the mod's `unread` state if it has one).
//
//     node tools/mod-kit/preview.mjs <mod folder> [out prefix]
//     → <prefix>-idle.png, <prefix>-unread.png       (default prefix: <mod folder>/preview)
//
// Shots are at 14:00 (daylight), so two runs compare. Needs a display (Electron renders with the GPU). The mod
// folder's name must be its id (as when installed).

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, stat, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkModFolder } from "./check.mjs";

const run = promisify(execFile);
const app = fileURLToPath(new URL("../../app/", import.meta.url));
/** A real frame of the office is ~1.5 MB; a blank (dark) one is ~13 kB. */
const BLANK_BYTES = 100_000, TRIES = 3;

/** The two shots for a parsed mod.json. */
export function previewRuns(manifest) {
  const unread = manifest?.area?.states && Object.hasOwn(manifest.area.states, "unread") ? "unread" : "idle";
  return [{ name: "idle", state: "idle", unread: 0 }, { name: "unread", state: unread, unread: 3 }];
}

/** shoot(path) writes a screenshot to path; retried while it comes out blank. → path. */
export async function previewShot(shoot, path) {
  for (let i = 0; i < TRIES; i++) {
    await rm(path, { force: true });
    await shoot(path);
    const st = await stat(path).catch(() => null);
    if (st && st.size >= BLANK_BYTES) return path;
  }
  throw new Error(`preview: blank screenshot (${path}) after ${TRIES} tries`);
}

/** Both shots of the mod in dir; → { idle, unread } paths. */
export async function preview(dir, outPrefix = join(dir, "preview")) {
  const modDir = resolve(dir), prefix = resolve(outPrefix);
  // a model the near plot refuses would leave its default plants in the shots: say why instead
  const c = await checkModFolder(modDir);
  if (!c.ok) throw new Error(`preview: check refused: ${c.reason}`);
  if (!c.fits.includes("near")) throw new Error("preview: the model does not fit the near plot (taller than 1.2 m, or no area)");
  const manifest = JSON.parse(await readFile(join(modDir, "mod.json"), "utf8"));
  const out = {};
  for (const r of previewRuns(manifest)) {
    const png = `${prefix}-${r.name}.png`;
    out[r.name] = await previewShot((path) => run("npx", ["electron", ".", "--world", "demo", "--time", "14:00", "--mod-dir", modDir,
      "--mod-state", r.state, "--mod-unread", String(r.unread), "--focus", "plot:near", "--shot", path],
      { cwd: app, timeout: 120_000 }), png);
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, prefix] = process.argv.slice(2);
  if (!dir) { console.error("usage: node tools/mod-kit/preview.mjs <mod folder> [out prefix]"); process.exit(2); }
  try {
    const r = await preview(dir, prefix);
    console.log(`idle:   ${r.idle}\nunread: ${r.unread}`);
  } catch (e) { console.error(e.message); process.exit(1); }
}
