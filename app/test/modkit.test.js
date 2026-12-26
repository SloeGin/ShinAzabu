// The mod kit (tools/mod-kit): the Node library mod authors' agents build area models with, and its check / preview
// commands. Runs three.js r128 in Node (no GPU), as the kit does.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, mkdtemp, open, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);
const repo = fileURLToPath(new URL("../../", import.meta.url));
const kit = await import("../../tools/mod-kit/kit.mjs");
const T = await kit.loadThree();
const { checkGlb, checkArea } = await import("../renderer/scene/modarea.js");
const tmp = await mkdtemp(join(tmpdir(), "mod kit "));   // a space in the path, as a user's folder may have

const parse = (buf) => new Promise((ok, err) => new T.GLTFLoader().parse(buf, "", ok, err));
const bufOf = async (path) => { const b = await readFile(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

test("kit: every prop exports as plain meshes with pal: materials and passes the office's checks", async () => {
  const scene = new T.Scene();
  const { props: p } = kit;
  p.rug(scene, 0, 0, 2.0, 1.4, "terracotta", "offWhite");
  p.mug(scene, 0.2, 0.74, 0, "teal"); p.paperStack(scene, -0.2, 0.74, 0, 0.1, 4); p.books(scene, 0.5, 0.74, 0, 0.2, 3);
  p.cushion(scene, -0.6, 0.45, 0, 0.3, "mustard"); p.deskLamp(scene, 0.8, 0.74, 0, -0.4); p.stickyNote(scene, 0, 0.9, 0.3, 0, "candy2");
  const plant = p.plant(scene, -1.2, -0.8, 1.0, "offWhite");
  plant.rotation.y = 0.7; plant.scale.setScalar(0.9);                     // a prop turned and scaled stays plain meshes
  const out = join(tmp, "props.glb");
  const info = await kit.exportGlb(scene, [], out);
  assert.ok(info.bytes > 0 && info.size.length === 3);
  const buf = await bufOf(out);
  assert.deepEqual(checkGlb(buf), { ok: true });
  const gltf = await parse(buf);
  const r = checkArea(gltf.scene, { states: { idle: {} } }, [], buf.byteLength);
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(r.fits, ["near", "meeting"]);
  let meshes = 0;
  gltf.scene.traverse((o) => {
    assert.ok(!o.isInstancedMesh, `${o.name} instanced`);
    if (o.isMesh) { meshes++; assert.match(o.material.name, /^pal:/, `${o.name} material ${o.material.name}`); }
  });
  assert.ok(meshes >= 8, `${meshes} meshes`);
});

test("kit: every small prop stands on its surface (nothing below y)", () => {
  for (const k of ["mug", "paperStack", "books", "cushion", "deskLamp", "stickyNote"]) {
    const s = new T.Scene(); kit.props[k](s, 0, 0.45, 0); s.updateMatrixWorld(true);
    assert.ok(new T.Box3().setFromObject(s).min.y >= 0.45 - 1e-6, `${k} dips below its surface`);
  }
});
test("kit: a plant's h is its whole height, leaves included", () => {
  for (const h of [0.8, 1.0, 1.2]) {
    const s = new T.Scene(); kit.props.plant(s, 0, 0, h); s.updateMatrixWorld(true);
    const b = new T.Box3().setFromObject(s);
    assert.ok(Math.abs(b.max.y - h) < 1e-6 && b.min.y > -1e-6, `plant ${h}: ${b.min.y}..${b.max.y}`);
  }
});
test("kit: pal() refuses an unknown key", () => {
  assert.throws(() => kit.pal("purple"), /no MOD_PALETTE colour purple/);
});

test("kit: make-hello-fax still writes the same area.glb", async () => {
  const glb = join(repo, "examples/mods/hello-fax/area.glb");
  const before = await readFile(glb);
  await run(process.execPath, [join(repo, "tools/mod-sample/make-hello-fax.mjs")]);
  assert.ok(before.equals(await readFile(glb)), "area.glb changed");
});

test("kit: a model written again is never half there: the old file until the new one takes its place, no other file left", async () => {
  const dir = join(tmp, "again"), out = join(dir, "area.glb"), scene = (w) => { const s = new T.Scene(); kit.bx(s, w, 0.5, 0.5, "wood", 0, 0, 0); return s; };
  await mkdir(dir);
  await kit.exportGlb(scene(0.5), [], out);
  const before = await readFile(out), reader = await open(out);
  try {
    await kit.exportGlb(scene(1.5), [], out);
    assert.ok(before.equals(await reader.readFile()), "who had it open still reads the old one");
  } finally { await reader.close(); }
  assert.ok(!before.equals(await readFile(out)));
  assert.deepEqual(await readdir(dir), ["area.glb"]);
  await mkdir(join(dir, "folder.glb"));
  await assert.rejects(kit.exportGlb(scene(1), [], join(dir, "folder.glb")));
  assert.deepEqual((await readdir(dir)).sort(), ["area.glb", "folder.glb"]);
});

// ---- check
const { checkModFolder, glbChunks, glbFrom } = await import("../../tools/mod-kit/check.mjs");
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>';
/** A mod folder in tmp named id, with a mod.json (fields over the defaults) and, from build(scene), an area.glb. */
async function makeMod(id, build, fields = {}) {
  const dir = join(tmp, id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "icon.svg"), ICON);
  const manifest = { id, name: id, version: "0.0.1", icon: "icon.svg", area: { model: "area.glb", entry: "Thing", states: { idle: {} } }, ...fields };
  await writeFile(join(dir, "mod.json"), JSON.stringify(manifest));
  if (build) {
    const scene = new T.Scene();
    const thing = kit.group(scene, "Thing");
    build(thing);
    await kit.exportGlb(scene, [], join(dir, "area.glb"));
  }
  return dir;
}

test("check: hello-fax fits both areas (relative path)", async () => {
  const r = await checkModFolder("../examples/mods/hello-fax");
  assert.equal(r.ok, true, r.reason); assert.deepEqual(r.fits, ["near", "meeting"]); assert.ok(r.tris > 0);
});
test("check: a model taller than 1.2 fits only the meeting room; one outside the box is refused", async () => {
  const tall = await makeMod("tall", (g) => kit.bx(g, 0.5, 1.5, 0.5, "wood", 0, 0, 0));
  assert.deepEqual(await checkModFolder(tall).then((r) => r.fits), ["meeting"]);
  const out = await makeMod("outside", (g) => kit.bx(g, 0.5, 0.5, 0.5, "wood", 2.5, 0, 0));
  const r = await checkModFolder(out);
  assert.equal(r.ok, false); assert.match(r.reason, /outside the 3.8 x 3 m box/);
});
test("check: reports meshes; a model busier than the office gets a density note, hello-fax none", async () => {
  const { densityNote, DENSITY } = await import("../../tools/mod-kit/check.mjs");
  assert.deepEqual(DENSITY, { tris: 2000, meshes: 80 });
  const fax = await checkModFolder(join(repo, "examples/mods/hello-fax"));
  assert.ok(fax.meshes > 0 && fax.meshes <= 80, String(fax.meshes));
  assert.equal(densityNote(fax), null);
  const busy = await makeMod("busy-mod", (g) => { for (let i = 0; i < 90; i++) kit.props.mug(g, -1.5 + (i % 10) * 0.3, 0, -1.2 + Math.floor(i / 9) * 0.25); });
  const r = await checkModFolder(busy);
  assert.ok(r.ok && r.meshes === 90, String(r.meshes));
  assert.match(densityNote(r), /busier than the office: .*90 meshes \(at most 80\)/);
  assert.match(densityNote({ tris: 2500, meshes: 10 }), /2500 triangles \(at most 2000\)/);
});
test("kit: a mug is one cylinder, as the office's; cylinders default to the office's 12 segments", () => {
  const s = new T.Scene(); kit.props.mug(s, 0, 0, 0); let n = 0; s.traverse((o) => { if (o.isMesh) n++; });
  assert.equal(n, 1);
  const c = kit.cy(new T.Scene(), 0.1, 0.1, 0.2, "wood", 0, 0, 0);
  assert.equal(c.geometry.parameters.radialSegments, 12);
});
test("check CLI: an area within the office's density prints ok and nothing else", async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [join(repo, "tools/mod-kit/check.mjs"), join(repo, "examples/mods/hello-fax")]);
  assert.equal(stdout.trim(), "ok: fits near, meeting (364 triangles, 25 meshes)");
});
test("check: a screen: material with an embedded texture does not crash", async () => {
  // the exporter cannot write images in Node: add a PNG to the glb by hand, as a desktop tool would embed it
  const dir = await makeMod("screen", (g) => {
    kit.bx(g, 0.6, 0.4, 0.05, "charcoal", 0, 0.5, 0);
    const scr = new T.Mesh(new T.PlaneGeometry(0.5, 0.3), new T.MeshBasicMaterial({ name: "screen:chat" }));
    scr.position.set(0, 0.7, 0.03); g.add(scr);
  });
  const file = join(dir, "area.glb");
  const { json, bin } = glbChunks(await bufOf(file));
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const off = bin.length + ((4 - (bin.length % 4)) % 4);
  const merged = new Uint8Array(off + png.length); merged.set(bin); merged.set(png, off);
  json.buffers[0].byteLength = merged.length;
  json.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: png.length });
  json.images = [{ bufferView: json.bufferViews.length - 1, mimeType: "image/png" }];
  json.samplers = [{}]; json.textures = [{ source: 0, sampler: 0 }];
  const m = json.materials.find((x) => x.name === "screen:chat");
  m.pbrMetallicRoughness = { ...(m.pbrMetallicRoughness ?? {}), baseColorTexture: { index: 0 } };
  await writeFile(file, Buffer.from(glbFrom(json, merged)));
  const r = await checkModFolder(dir);
  assert.equal(r.ok, true, r.reason);
});
test("check: a bad mod.json gives its reason; a mod without an area is ok and fits nowhere", async () => {
  const bad = await makeMod("noname", null, { name: undefined });
  assert.deepEqual(await checkModFolder(bad), { ok: false, reason: "name must be a string" });
  const plain = await makeMod("plain", null, { area: undefined });
  assert.deepEqual(await checkModFolder(plain), { ok: true, fits: [], tris: 0, meshes: 0 });
});

// ---- preview
const { previewRuns, previewShot, preview } = await import("../../tools/mod-kit/preview.mjs");
test("preview: idle and unread runs; the unread shot falls back to idle when mod.json has no unread state", () => {
  assert.deepEqual(previewRuns({ area: { states: { idle: {}, unread: {} } } }),
    [{ name: "idle", state: "idle", unread: 0 }, { name: "unread", state: "unread", unread: 3 }]);
  assert.deepEqual(previewRuns({ area: { states: { idle: {} } } }),
    [{ name: "idle", state: "idle", unread: 0 }, { name: "unread", state: "idle", unread: 3 }]);
});
test("preview: a model that does not fit the near plot is refused before any shot (the plot would show its default)", async () => {
  const tall = await makeMod("tall-preview", (g) => kit.bx(g, 0.5, 1.5, 0.5, "wood", 0, 0, 0));
  await assert.rejects(preview(tall, join(tmp, "never")), /does not fit the near plot/);
  const bad = await makeMod("outside-preview", (g) => kit.bx(g, 0.5, 0.5, 0.5, "wood", 2.5, 0, 0));
  await assert.rejects(preview(bad, join(tmp, "never")), /check refused: model is outside/);
});
test("preview: a blank frame is retried, then refused; a real one is kept", async () => {
  const png = join(tmp, "shot.png");
  let tries = 0;
  const blank = async (path) => { tries++; await writeFile(path, Buffer.alloc(13012)); };
  await assert.rejects(previewShot(blank, png), /preview: blank screenshot/);
  assert.equal(tries, 3);
  let n = 0;
  const second = async (path) => { await writeFile(path, Buffer.alloc(++n === 1 ? 13012 : 200000)); };
  assert.equal(await previewShot(second, png), png);
  assert.equal(n, 2);
});

test("prompt: the build snippet in docs/mod-style-prompt.md runs as written and exports a model", async () => {
  const md = await readFile(join(repo, "docs/mod-style-prompt.md"), "utf8");
  const code = md.match(/```js\n([\s\S]*?)```/)[1].replace(/^ {2}/gm, "");
  const dir = await mkdtemp(join(tmp, "snippet-"));
  const src = code.replace(/"\.\.\/\.\.\/\.\.\/tools\/mod-kit\/kit\.mjs"/, JSON.stringify(join(repo, "tools/mod-kit/kit.mjs")));
  await writeFile(join(dir, "build.mjs"), src);
  await import(join(dir, "build.mjs"));
  assert.ok((await readFile(join(dir, "area.glb"))).length > 1000);
});

test("prompt: every kit signature the prompt lists is the kit's own", async () => {
  const md = await readFile(join(repo, "docs/mod-style-prompt.md"), "utf8");
  const block = md.match(/```text kit\n([\s\S]*?)```/)[1];
  const lines = block.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("kit."));
  assert.ok(lines.length >= 12, `only ${lines.length} signatures listed`);
  for (const l of lines) {
    const [, path, params] = l.match(/^kit\.([\w.]+)\(([^)]*)\)/);
    const fn = path.split(".").reduce((o, k) => o?.[k], kit);
    assert.equal(typeof fn, "function", `kit.${path} is not a function`);
    const own = fn.toString().match(/^[^(]*\(([^)]*)\)/)[1].replace(/\s+/g, " ").trim();
    assert.equal(params.replace(/\s+/g, " ").trim(), own, `kit.${path}`);
  }
});
