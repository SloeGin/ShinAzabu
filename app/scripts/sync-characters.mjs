#!/usr/bin/env node
// npm run sync-characters — pack the source characters (art/characters/) into the app for the GPU.
//
//   source: <repo>/art/characters/catalog.json → <outfit>/<hair>/character.json + frames/ + masks/
//           (source art, committed; this script only reads it)
//   output: app/renderer/assets/characters/<id>/character.json   (verbatim copy)
//           app/renderer/assets/characters/<id>/atlas.png        (every frame, trimmed, ½ size, straight alpha)
//           app/renderer/assets/characters/<id>/atlas-mask.png   (the recolour masks at the same rects, RGB)
//           app/renderer/assets/characters/index.js              (character.json + atlas rects, as an ES module:
//                                                                 the page's CSP has no connect-src for fetch)
// Frame counts come from character.json every
// run, so new walk frames only need a re-run. Both character.json schemas are read through renderer/characters.js.
//
// Why packed: 96 PNGs of 512×768 per body would be ~150 MB of RGBA textures uploaded naively. Each frame is
// trimmed to its alpha bounds (+ pad), halved (the art was upscaled ~2.4× from ~209×314 atlas cells, so ½ loses
// nothing visible) and shelf-packed into one atlas per body: one texture + one mask per body, shared by every
// person of that body (one instanced draw per body).
//
// Usage: node scripts/sync-characters.mjs [--src <dir>] [--out <dir>] [--scale 2] [--ids a,b]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decodePNG, encodePNG } from "./png.mjs";
import { normalizeCharacter, frameList } from "../renderer/characters.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const SRC = path.resolve(arg("--src", path.join(here, "..", "..", "art", "characters")));
const OUT = path.resolve(arg("--out", path.join(here, "..", "renderer", "assets", "characters")));
const DOWN = Math.max(1, Math.floor(Number(arg("--scale", 2)) || 2));    // integer downscale factor
// <SRC>/catalog.json (the walking people) plus any <SRC>/<group>/catalog.json one level down (e.g. robot/: the
// terminal-desk robot, which people.js never gives to an agent); a group's paths are relative to its folder
const readCatalog = (dir, prefix) => {
  const f = path.join(dir, "catalog.json");
  if (!fs.existsSync(f)) return null;
  return (JSON.parse(fs.readFileSync(f, "utf8")).characters ?? []).map((e) => ({ ...e, path: path.join(prefix, e.path ?? e.id) }));
};
const groups = fs.existsSync(SRC) ? fs.readdirSync(SRC).filter((d) => fs.statSync(path.join(SRC, d)).isDirectory()).sort() : [];
const subs = groups.flatMap((d) => readCatalog(path.join(SRC, d), d) ?? []);
const main = readCatalog(SRC, "");
const catalog = main || subs.length ? [...(main ?? []), ...subs] : null;
const sources = new Map((catalog ?? []).map((entry) => [entry.id, entry]));
const IDS = arg("--ids", catalog ? catalog.map((entry) => entry.id).join(",") : "paper_worker,paper_worker_female").split(",").filter(Boolean);
const PAD = 4, MAX_W = 2048;

// The walk sheets were drawn separately from idle. Lengthen the torso
// between collar and hem, keeping the cuff and hand at the hem intact.
// Use the same source intervals for the drawing and its recolour mask.
function sourceRow(y, fit) {
  if (!fit) return y;
  const [collar, hem, extra] = fit;
  // Keep the band around the hem at 1:1. Absorb the offset in the
  // trouser legs, returning to the source coordinates above the shoes.
  const cuff = hem - 24, hand = hem + 24, ankle = 640;
  if (y <= collar || y >= ankle) return y;
  if (y < cuff + extra) return collar + (y - collar) * (cuff - collar) / (cuff + extra - collar);
  if (y <= hand + extra) return y - extra;
  return ankle - (ankle - y) * (ankle - hand) / (ankle - hand - extra);
}

/** Box filter in source coordinates, weighting partial rows and straight alpha. */
function downscale(img, k, { weighted = true, fit } = {}) {
  if (k === 1 && !fit) return img;
  const w = Math.ceil(img.width / k), h = Math.ceil(img.height / k), out = new Uint8Array(w * h * 4), s = img.data;
  for (let y = 0; y < h; y++) {
    const top = sourceRow(y * k, fit), bottom = sourceRow(Math.min((y + 1) * k, img.height), fit);
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let sy = Math.floor(top); sy < bottom; sy++) {
        const area = Math.min(sy + 1, bottom) - Math.max(sy, top);
        for (let sx = x * k; sx < Math.min((x + 1) * k, img.width); sx++) {
          const i = (sy * img.width + sx) * 4, wa = area * (weighted ? s[i + 3] : 255);
          r += s[i] * wa; g += s[i + 1] * wa; b += s[i + 2] * wa; a += wa; n += area;
        }
      }
      const o = (y * w + x) * 4;
      if (a > 0) { out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a); }
      out[o + 3] = Math.round(a / n);
    }
  }
  return { width: w, height: h, data: out };
}
function bbox(img) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3] > 0) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? [0, 0, 1, 1] : [x0, y0, x1 + 1, y1 + 1];
}
function blit(dst, src, sx, sy, w, h, dx, dy) {
  for (let y = 0; y < h; y++) {
    const si = ((sy + y) * src.width + sx) * 4, di = ((dy + y) * dst.width + dx) * 4;
    dst.data.set(src.data.subarray(si, si + w * 4), di);
  }
}
/** Shelf packing (tallest first) into width ≤ MAX_W. → { W, H, at: Map(key → [x, y]) } */
function pack(items) {
  const order = [...items].sort((a, b) => b.h - a.h || a.key.localeCompare(b.key));
  let x = PAD, y = PAD, shelf = 0, W = 0;
  const at = new Map();
  for (const it of order) {
    if (x + it.w + PAD > MAX_W) { x = PAD; y += shelf + PAD; shelf = 0; }
    at.set(it.key, [x, y]);
    x += it.w + PAD; shelf = Math.max(shelf, it.h); W = Math.max(W, x);
  }
  const H = y + shelf + PAD;
  return { W: Math.ceil(W / 4) * 4, H: Math.ceil(H / 4) * 4, at };
}

function syncOne(id) {
  const entry = sources.get(id);
  const src = path.join(SRC, entry?.path ?? id), out = path.join(OUT, id);
  if (!fs.existsSync(path.join(src, "character.json"))) throw new Error(`missing ${path.join(src, "character.json")}`);
  const raw = JSON.parse(fs.readFileSync(path.join(src, "character.json"), "utf8"));
  const ch = normalizeCharacter(raw, { id });
  const frames = frameList(ch);
  if (!frames.length) throw new Error(`${id}: character.json lists no frames`);
  const items = [];
  for (const f of frames) {
    const file = path.join(src, f.file);
    if (!fs.existsSync(file)) { console.warn(`${id}: missing ${f.file} (the loader falls back)`); continue; }
    const base = decodePNG(fs.readFileSync(file));
    if (base.width !== ch.canvas[0] || base.height !== ch.canvas[1]) console.warn(`${id}: ${f.file} is ${base.width}×${base.height}, canvas ${ch.canvas}`);
    let mask = null;
    if (f.mask && fs.existsSync(path.join(src, f.mask))) mask = decodePNG(fs.readFileSync(path.join(src, f.mask)));
    else if (f.mask) console.warn(`${id}: missing mask ${f.mask}`);
    // masks: the region weight, averaged (not alpha-weighted) so the colour edge stays where the art puts it
    const fit = f.pose === "walk" ? entry?.walkFit?.[f.facing] : null;
    const b = downscale(base, DOWN, { fit });
    const m = mask ? downscale(mask, DOWN, { weighted: false, fit }) : null;
    const [x0, y0, x1, y1] = bbox(b);
    const tx0 = Math.max(0, x0 - 1), ty0 = Math.max(0, y0 - 1), tx1 = Math.min(b.width, x1 + 1), ty1 = Math.min(b.height, y1 + 1);
    items.push({ key: f.key, b, m, x: tx0, y: ty0, w: tx1 - tx0, h: ty1 - ty0 });
  }
  const { W, H, at } = pack(items);
  const atlas = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  const matlas = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  const rects = {};
  for (const it of items) {
    const [ax, ay] = at.get(it.key);
    blit(atlas, it.b, it.x, it.y, it.w, it.h, ax, ay);
    if (it.m) blit(matlas, it.m, it.x, it.y, it.w, it.h, ax, ay);
    // a: atlas px rect; c: the same rect in full-size canvas px (x0, y0, x1, y1)
    rects[it.key] = { a: [ax, ay, it.w, it.h], c: [it.x * DOWN, it.y * DOWN, (it.x + it.w) * DOWN, (it.y + it.h) * DOWN] };
  }
  fs.mkdirSync(out, { recursive: true });
  for (const f of fs.readdirSync(out)) if (/\.png$/i.test(f) || f === "character.json") fs.rmSync(path.join(out, f));
  fs.copyFileSync(path.join(src, "character.json"), path.join(out, "character.json"));
  fs.writeFileSync(path.join(out, "atlas.png"), encodePNG(atlas, 4));
  const hasMask = items.some((i) => i.m);
  if (hasMask) fs.writeFileSync(path.join(out, "atlas-mask.png"), encodePNG(matlas, 3));
  const kb = (f) => Math.round(fs.statSync(path.join(out, f)).size / 1024);
  console.log(`${id}: ${items.length} frames → atlas ${W}×${H} (${kb("atlas.png")} KB${hasMask ? `, mask ${kb("atlas-mask.png")} KB` : ""}), ` +
    `GPU ≈ ${((W * H * 4 * (hasMask ? 2 : 1) * 4) / 3 / 1048576).toFixed(1)} MB with mipmaps`);
  return { id, json: raw, atlas: { file: "atlas.png", mask: hasMask ? "atlas-mask.png" : null, size: [W, H], scale: 1 / DOWN, frames: rects } };
}
const done = [];
for (const id of IDS) done.push(syncOne(id));
const mod = `// Generated by \`npm run sync-characters\` (app/scripts/sync-characters.mjs) — do not edit; re-run it instead.\n` +
  `// Each entry: the body's character.json (verbatim) and where its frames sit in atlas.png / atlas-mask.png.\n` +
  `export default ${JSON.stringify(done.map(({ id, json, atlas }) => ({ id, dir: `assets/characters/${id}/`, json, atlas })))};\n`;
fs.writeFileSync(path.join(OUT, "index.js"), mod);
// leftovers from bodies that are no longer synced
for (const d of fs.readdirSync(OUT)) if (fs.statSync(path.join(OUT, d)).isDirectory() && !IDS.includes(d)) console.warn(`note: ${d}/ is not in --ids (left as is)`);
console.log(`wrote ${path.relative(process.cwd(), path.join(OUT, "index.js"))}`);
