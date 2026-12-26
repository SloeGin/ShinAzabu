// The mod kit: build a mod's area model in Node with the office's own shapes and props, then export it as a .glb the
// office accepts (docs/mod-style-prompt.md, docs/mods.md).
//
//     import * as kit from "<shinazabu>/tools/mod-kit/kit.mjs";
//     const T = await kit.loadThree();
//     const scene = new T.Scene();
//     kit.bx(scene, 1.2, 0.74, 0.6, kit.pal("woodLight"), 0, 0, 0);       // a desk top's mass, y is the bottom
//     kit.props.mug(scene, 0.3, 0.74, 0.1, "teal");
//     await kit.exportGlb(scene, [], "area.glb");
//
// Every mesh is plain (no instancing, no outline shell) with a `pal:<key>` material: the office redraws each mesh in
// its cel-shaded look and adds the outline itself, taking the colour from the key.

import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

const repo = new URL("../../", import.meta.url);
const vendor = new URL("app/renderer/vendor/three/", repo);

let three = null;
/** three.js r128 with GLTFExporter and GLTFLoader, as globalThis.THREE (loaded once). */
export async function loadThree() {
  if (three) return three.T;
  if (!globalThis.THREE) {
    const code = await readFile(new URL("three.min.js", vendor), "utf8");
    new Function("window", "self", `${code}\n;globalThis.THREE = THREE;`).call(globalThis, undefined, undefined);
  }
  const T = globalThis.THREE;
  /** The exporter reads blobs with FileReader (browser only): the same through Blob.arrayBuffer(). */
  class FileReader {
    readAsArrayBuffer(blob) { blob.arrayBuffer().then((b) => { this.result = b; this.onloadend?.(); }); }
  }
  if (!T.GLTFExporter) new Function("THREE", "window", await readFile(new URL("GLTFExporter.js", vendor), "utf8"))(T, { TextEncoder, FileReader });
  if (!T.GLTFLoader) new Function("THREE", await readFile(new URL("GLTFLoader.js", vendor), "utf8"))(T);
  const style = await import(new URL("app/renderer/scene/style.js", repo).href);
  const plants = await import(new URL("app/renderer/themes/shared/plants.js", repo).href);
  const { MOD_PALETTE } = await import(new URL("app/renderer/scene/modarea.js", repo).href);
  three = { T, style, plants, MOD_PALETTE };
  return T;
}
const need = () => { if (!three) throw new Error("call loadThree() first"); return three; };

const mats = new Map();
/** One shared material per palette key, named `pal:<key>` so the office's restyle picks the colour. */
export function pal(key) {
  const { T, MOD_PALETTE } = need();
  if (typeof MOD_PALETTE[key] !== "number") throw new Error(`no MOD_PALETTE colour ${key}`);
  if (!mats.has(key)) mats.set(key, new T.MeshStandardMaterial({ name: `pal:${key}`, color: MOD_PALETTE[key], roughness: 0.8 }));
  return mats.get(key);
}
/** A palette key or a material: keys become pal() materials. */
const M = (m) => (typeof m === "string" ? pal(m) : m);

export const named = (o, name) => { o.name = name; return o; };
export function group(parent, name, x = 0, y = 0, z = 0) {
  const { T } = need();
  const g = named(new T.Group(), name);
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

// The office's shapes (app/renderer/scene/style.js), always without an outline shell. y is the bottom of the shape;
// m is a pal() material or a palette key.
export const bx = (p, w, h, d, m, x, y, z) => need().style.bx(p, w, h, d, M(m), x, y, z, 0);
export const cy = (p, rt, rb, h, m, x, y, z, seg = 12) => need().style.cy(p, rt, rb, h, M(m), x, y, z, 0, seg);
export const rod = (p, a, b, r, m, seg = 8) => need().style.rod(p, a, b, r, M(m), 0, seg);
/** An icosahedron ball (fruit, a cat's head); y is its centre. */
export const ball = (p, r, m, x, y, z) => need().style.ic(p, r, M(m), x, y, z, 0);

/** Small deterministic random, so a prop looks the same every export. */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** A group at (x, y, z) turned ry about y: props build in their own frame, front +z. */
function at(p, name, x, y, z, ry = 0) { const g = group(p, name, x, y, z); g.rotation.y = ry; return g; }

// Small props at the office's sizes (app/renderer/themes/azabu/props.js). y is the surface the prop stands on. Each returns
// its group, which may be moved, turned or scaled.
export const props = {
  /** A mug, 0.1 tall: one cylinder, as the office draws it. */
  mug(p, x, y, z, key = "white") {
    const g = at(p, "Mug", x, y, z);
    cy(g, 0.035, 0.035, 0.1, key, 0, 0, 0, 12);                          // the office's mug: one cylinder, seen from afar
    return g;
  },
  /** A stack of n A4 sheets (0.21 × 0.29), each turned a little more. */
  paperStack(p, x, y, z, ry = 0, n = 3) {
    const g = at(p, "Papers", x, y, z, ry);
    for (let i = 0; i < n; i++) bx(g, 0.21, 0.006, 0.29, i % 2 ? "white" : "offWhite", 0, i * 0.008, 0).rotation.y = i * 0.08;
    return g;
  },
  /** n books lying in a stack, 0.15–0.25 long, mixed colours. */
  books(p, x, y, z, ry = 0, n = 3, seed = 1) {
    const g = at(p, "Books", x, y, z, ry), r = rng(seed);
    const keys = ["terracotta", "navy", "teal", "mustard", "sage", "rose"];
    let h = 0;
    for (let i = 0; i < n; i++) {
      const t = 0.025 + r() * 0.02, w = 0.15 + r() * 0.1;
      const b = bx(g, w, t, w * 0.72, keys[Math.floor(r() * keys.length)], (r() - 0.5) * 0.02, h, (r() - 0.5) * 0.02);
      b.rotation.y = (r() - 0.5) * 0.3;
      bx(g, w - 0.01, t - 0.008, 0.005, "offWhite", b.position.x, h + 0.004, b.position.z + w * 0.36);   // page edge
      h += t;
    }
    return g;
  },
  /** A cushion 0.34 × 0.3 × 0.1, leaning back as on the office sofa. */
  cushion(p, x, y, z, ry = 0, key = "mustard") {
    const g = at(p, "Cushion", x, y, z, ry);
    // lean back about the bottom's back edge, so the bottom never dips under the seat
    const lean = group(g, "Lean", 0, 0, -0.05);
    lean.rotation.x = -0.25;
    bx(lean, 0.34, 0.3, 0.1, key, 0, 0, 0.05);
    return g;
  },
  /** A desk lamp, about 0.42 tall (on a 0.74 desk it stays under the near plot's 1.2): base, two arms, a shade facing +z. */
  deskLamp(p, x, y, z, ry = 0) {
    const g = at(p, "DeskLamp", x, y, z, ry);
    cy(g, 0.07, 0.08, 0.025, "charcoal", 0, 0, 0, 14);
    rod(g, [0, 0.025, 0], [0, 0.23, -0.06], 0.01, "charcoal");
    rod(g, [0, 0.23, -0.06], [0, 0.35, 0.08], 0.01, "charcoal");
    const shade = cy(g, 0.03, 0.07, 0.1, "mustard", 0, 0.29, 0.1, 14);
    shade.rotation.x = 0.6;
    return g;
  },
  /** A sticky note 0.076 square, lying on a surface (stick it on a wall by turning the group). */
  stickyNote(p, x, y, z, ry = 0, key = "candy2") {
    const g = at(p, "Sticky", x, y, z, ry);
    bx(g, 0.076, 0.003, 0.076, key, 0, 0, 0);
    return g;
  },
  /** A potted monstera exactly h tall, leaves included (flat leaf colours: the office drops textures). */
  plant(p, x, z, h = 1.0, potKey = "offWhite", seed = 3) {
    const { plants } = need();
    const g = at(p, "Plant", x, 0, z), r = rng(seed), s = h / 1.3;
    const top = 0.42 * s;
    cy(g, 0.24 * s, 0.19 * s, top, potKey, 0, 0, 0, 16);
    cy(g, 0.22 * s, 0.22 * s, 0.02, "woodDark", 0, top - 0.03, 0, 12);    // soil
    const geo = plants.leafGeometry(plants.monsteraOutline()).geo;
    geo.computeBoundingBox();
    const lh = geo.boundingBox.max.y - geo.boundingBox.min.y || 1;
    const n = 9;
    for (let i = 0; i < n; i++) {
      const yaw = (i / n) * Math.PI * 2 + r() * 0.5;
      const reach = (0.18 + r() * 0.22) * s, hgt = top + (0.35 + r() * 0.45) * s;
      const ex = Math.sin(yaw) * reach, ez = Math.cos(yaw) * reach;
      rod(g, [Math.sin(yaw) * 0.04, top, Math.cos(yaw) * 0.04], [ex, hgt, ez], 0.012 * s, "sage", 6);
      const leaf = new (need().T.Mesh)(geo, pal(i % 3 ? "sage" : "teal"));
      leaf.name = "Leaf";
      const ls = ((0.32 + r() * 0.12) * s) / lh;
      leaf.scale.set(ls, ls, ls);
      leaf.position.set(ex, hgt - 0.02, ez);
      leaf.rotation.set(0.6 + r() * 0.55, yaw, (r() - 0.5) * 0.4, "YXZ");   // as the office's monstera: tipped outward
      g.add(leaf);
    }
    // h is the whole height, leaves included: scale the built plant to it (the pot stays on the floor)
    const inner = new (need().T.Group)();
    while (g.children.length) inner.add(g.children[0]);
    g.add(inner);
    g.updateMatrixWorld(true);
    const box = new (need().T.Box3)().setFromObject(inner);
    inner.scale.setScalar(h / (box.max.y || h));
    return g;
  },
  /** A rug w × d with a border, lying on the floor (1.2 cm and 1.4 cm thick). */
  rug(p, x, z, w, d, key = "terracotta", borderKey = "offWhite") {
    const g = at(p, "Rug", x, 0, z);
    bx(g, w, 0.012, d, borderKey, 0, 0, 0);
    bx(g, w - 0.16, 0.014, d - 0.16, key, 0, 0, 0);
    return g;
  },
};
/** Write scene (and its clips) to outPath as a binary glTF, whole or not at all: someone may be reading the old one; → its byte size and the scene's size in metres. */
export async function exportGlb(scene, clips, outPath) {
  const { T } = need();
  const glb = await new Promise((done, fail) => {
    try { new T.GLTFExporter().parse(scene, done, { binary: true, animations: clips ?? [] }); } catch (e) { fail(e); }
  });
  const out = outPath instanceof URL ? fileURLToPath(outPath) : outPath, part = `${out}.${randomBytes(4).toString("hex")}.tmp`;
  try { await writeFile(part, Buffer.from(glb)); await rename(part, out); } catch (e) { await rm(part, { force: true }); throw e; }
  const size = new T.Box3().setFromObject(scene).getSize(new T.Vector3());
  return { bytes: glb.byteLength, size: [size.x, size.y, size.z] };
}
