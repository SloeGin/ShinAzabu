#!/usr/bin/env node
// The office's own checks on a mod folder, in Node: mod.json as the backend reads it, the model as the office loads it
// (app/renderer/scene/modarea.js checkGlb / checkArea), and which areas it fits.
//
//     node tools/mod-kit/check.mjs <mod folder>
//     → ok: fits near, meeting (1234 triangles)        exit 0
//     → refused: <reason>                               exit 1
//
// Images cannot be decoded in Node, so the model is parsed without its images and textures (a `screen:` material's
// picture); geometry, nodes and clips, which the checks measure, are untouched.

import { readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadThree } from "./kit.mjs";

const repo = new URL("../../", import.meta.url);
const { readManifest } = await import(new URL("backend/src/mods/manifest.js", repo).href);
const { checkGlb, checkArea } = await import(new URL("app/renderer/scene/modarea.js", repo).href);

const JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942;
/** A .glb's JSON (parsed) and its BIN chunk (or null). Assumes checkGlb passed. */
export function glbChunks(buf) {
  const dv = new DataView(buf);
  const len = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, len)));
  let bin = null, at = 20 + len;
  if (at + 8 <= buf.byteLength && dv.getUint32(at + 4, true) === BIN_CHUNK) bin = new Uint8Array(buf, at + 8, dv.getUint32(at, true));
  return { json, bin };
}
/** A .glb from its JSON and BIN chunk. */
export function glbFrom(json, bin) {
  const pad = (n) => (4 - (n % 4)) % 4;
  const js = new TextEncoder().encode(JSON.stringify(json));
  const jl = js.length + pad(js.length), bl = bin ? bin.length + pad(bin.length) : 0;
  const out = new Uint8Array(12 + 8 + jl + (bin ? 8 + bl : 0));
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, JSON_CHUNK, true);
  out.set(js, 20); out.fill(0x20, 20 + js.length, 20 + jl);
  if (bin) { dv.setUint32(20 + jl, bl, true); dv.setUint32(24 + jl, BIN_CHUNK, true); out.set(bin, 28 + jl); }
  return out.buffer;
}
/** The model without images, textures and samplers, and without material references to them. */
function withoutImages(buf) {
  const { json, bin } = glbChunks(buf);
  if (!json.images?.length && !json.textures?.length) return buf;
  delete json.images; delete json.textures; delete json.samplers;
  const strip = (o) => {
    if (!o || typeof o !== "object") return;
    for (const k of Object.keys(o)) {
      if (/Texture$/.test(k) && o[k] && typeof o[k] === "object" && "index" in o[k]) delete o[k];
      else strip(o[k]);
    }
  };
  for (const m of json.materials ?? []) strip(m);
  return glbFrom(json, bin);
}

/** The office's own density for an area the size of the mod box (its pantry and lounge measure 900–1 500 triangles and
 * 40–50 meshes over 11.4 m²), with headroom on meshes: triangles are what look busy from afar. Not a refusal: a note that the area will look busier than the office. */
export const DENSITY = { tris: 2000, meshes: 80 };
/** → a note when a checked area is busier than the office, or null. */
export function densityNote({ tris = 0, meshes = 0 }) {
  const over = [];
  if (tris > DENSITY.tris) over.push(`${tris} triangles (at most ${DENSITY.tris})`);
  if (meshes > DENSITY.meshes) over.push(`${meshes} meshes (at most ${DENSITY.meshes})`);
  return over.length ? `busier than the office: ${over.join(", ")}. Simplify: fewer small things, one or two parts each` : null;
}

/** → { ok: true, fits, tris, meshes } or { ok: false, reason }. A mod without an area fits nowhere and is ok. */
export async function checkModFolder(dir) {
  const read = await readManifest(resolve(dir));
  if (!read.ok) return { ok: false, reason: read.reason };
  const { area } = read.mod;
  if (!area) return { ok: true, fits: [], tris: 0, meshes: 0 };
  let file;
  try { file = await readFile(join(read.mod.dir, area.model)); } catch { return { ok: false, reason: `model ${area.model} not found` }; }
  const buf = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const pre = checkGlb(buf);
  if (!pre.ok) return { ok: false, reason: pre.reason };
  const T = await loadThree();
  let gltf;
  try { gltf = await new Promise((ok, err) => new T.GLTFLoader().parse(withoutImages(buf), "", ok, err)); }
  catch (e) { return { ok: false, reason: `model does not parse: ${e?.message ?? e}` }; }
  const r = checkArea(gltf.scene, area, gltf.animations ?? [], buf.byteLength);
  if (!r.ok) return { ok: false, reason: r.reason };
  let meshes = 0;
  gltf.scene.traverse((o) => { if (o.isMesh) meshes++; });
  return { ok: true, fits: r.fits, tris: r.tris, meshes };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) { console.error("usage: node tools/mod-kit/check.mjs <mod folder>"); process.exit(2); }
  const r = await checkModFolder(dir);
  if (r.ok) {
    console.log(r.fits.length ? `ok: fits ${r.fits.join(", ")} (${r.tris} triangles, ${r.meshes} meshes)` : "ok: no area");
    if (densityNote(r)) console.log(`note: ${densityNote(r)}`);
  } else console.log(`refused: ${r.reason}`);
  process.exit(r.ok ? 0 : 1);
}
