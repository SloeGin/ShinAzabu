// Mod area models: box / budget checks, restyle into the office look, animation driver, size-capped loading.
// Built on THREE objects directly (no GLB, no GPU).
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

async function loadThree() {
  if (globalThis.THREE) return globalThis.THREE;
  const code = await readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8");
  new Function("window", "self", code + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
  return globalThis.THREE;
}
const T = await loadThree();
const { checkArea, checkGlb, restyle, AreaAnimator, loadArea, disposeArea, MOD_PALETTE, MAX_BYTES, MAX_TRIS, MAX_MESHES, MAX_NODES,
  MAX_DECODED, MAX_VERTICES, MAX_KEYS } = await import("../renderer/scene/modarea.js");
const { toon, PALETTE, outlineMaterial } = await import("../renderer/scene/style.js");
const { COLORS } = await import("../renderer/themes/azabu/props.js");

const AREA = { model: "area.glb", entry: "Printer", glass: false, states: { idle: { clip: "waiting" } }, events: {}, bindings: [] };
/** A root holding a Printer node and a box mesh spanning x/y/z ranges. */
function model({ x = [-0.5, 0.5], y = [0, 1], z = [-0.5, 0.5] } = {}, extra = []) {
  const root = new T.Group();
  const g = new T.BoxGeometry(x[1] - x[0], y[1] - y[0], z[1] - z[0]);
  const m = new T.Mesh(g, new T.MeshStandardMaterial({ color: 0xff0000 }));
  m.position.set((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2);
  const entry = new T.Object3D(); entry.name = "Printer";
  root.add(m, entry, ...extra);
  return root;
}
const clip = (name) => new T.AnimationClip(name, 1, [new T.NumberKeyframeTrack(".position[x]", [0, 1], [0, 1])]);

test("checkArea: a 1.0-tall model inside the box fits near and meeting", () => {
  const r = checkArea(model(), AREA, [clip("waiting")], 1000);
  assert.deepEqual(r, { ok: true, fits: ["near", "meeting"], tris: 12 });
});
test("checkArea: a 2.0-tall model fits the meeting room only", () => {
  const r = checkArea(model({ y: [0, 2] }), AREA, [clip("waiting")], 1000);
  assert.equal(r.ok, true);
  assert.deepEqual(r.fits, ["meeting"]);
});

const refused = [
  ["2.7 tall", () => model({ y: [0, 2.7] })],
  ["wider than 3.8", () => model({ x: [-2, 2] })],
  ["outside the box in z", () => model({ z: [-1.6, 0] })],
  ["below y 0", () => model({ y: [-0.5, 1] })],
  ["a light", () => model({}, [new T.PointLight()])],
  ["a camera", () => model({}, [new T.PerspectiveCamera()])],
  ["a skinned mesh", () => model({}, [new T.SkinnedMesh(new T.BoxGeometry(0.1, 0.1, 0.1), new T.MeshBasicMaterial())])],
  ["an instanced mesh", () => model({}, [new T.InstancedMesh(new T.BoxGeometry(0.1, 0.1, 0.1), new T.MeshBasicMaterial(), 4)])],
  ["points", () => model({}, [new T.Points(new T.BufferGeometry(), new T.PointsMaterial())])],
  ["a line", () => model({}, [new T.Line(new T.BufferGeometry(), new T.LineBasicMaterial())])],
  ["a sprite", () => model({}, [new T.Sprite()])],
  ["morph targets", () => {
    const r = model();
    r.children[0].geometry.morphAttributes.position = [r.children[0].geometry.attributes.position.clone()];
    return r;
  }],
  ["more than the mesh cap", () => {
    const r = model();
    for (let i = 0; i < MAX_MESHES; i++) r.add(new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial()));
    return r;
  }],
  ["more than the node cap", () => {
    const r = model();
    for (let i = 0; i < MAX_NODES; i++) r.add(new T.Object3D());
    return r;
  }],
  ["too many triangles", () => {
    const r = model();
    r.add(new T.Mesh(new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(new Float32Array(3 * 3 * MAX_TRIS), 3)), new T.MeshBasicMaterial()));
    return r;
  }],
];
for (const [what, build] of refused) {
  test(`checkArea refuses ${what}`, () => {
    const r = checkArea(build(), AREA, [clip("waiting")], 1000);
    assert.equal(r.ok, false);
    assert.match(r.reason, /\S/);
  });
}
test("checkArea: 20 001 triangles refused, 20 000 accepted", () => {
  const mk = (n) => {
    const r = model();
    r.children[0].geometry = new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(new Float32Array(9 * n), 3));
    r.children[0].geometry.boundingBox = null;
    return r;
  };
  assert.equal(checkArea(mk(20000), AREA, [clip("waiting")], 1).ok, true);
  assert.equal(checkArea(mk(20001), AREA, [clip("waiting")], 1).ok, false);
});
test("checkArea refuses a missing clip, a missing entry and a body over 5 MB", () => {
  assert.match(checkArea(model(), AREA, [], 1).reason, /waiting/);
  const noEntry = model(); noEntry.remove(noEntry.getObjectByName("Printer"));
  assert.match(checkArea(noEntry, AREA, [clip("waiting")], 1).reason, /Printer/);
  assert.equal(checkArea(model(), AREA, [clip("waiting")], MAX_BYTES + 1).ok, false);
});
test("checkArea: clips named by events and then are checked too", () => {
  const a = { ...AREA, events: { ping: { play: "print", then: "waiting" } } };
  assert.match(checkArea(model(), a, [clip("waiting")], 1).reason, /print/);
  assert.equal(checkArea(model(), a, [clip("waiting"), clip("print")], 1).ok, true);
});

test("checkArea: play \"arrive{count}\" needs arrive1..N, N the longest binding (1 with none)", () => {
  const a = { ...AREA, events: { m: { play: "arrive{count}" } }, bindings: [{ show: ["A", "B", "C"], count: "unread" }] };
  const some = [clip("waiting"), clip("arrive1"), clip("arrive2")];
  assert.match(checkArea(model(), a, some, 1).reason, /arrive3/);
  assert.equal(checkArea(model(), a, [...some, clip("arrive3")], 1).ok, true);
  const none = { ...a, bindings: [] };
  assert.equal(checkArea(model(), none, [clip("waiting"), clip("arrive1")], 1).ok, true);
});

test("MOD_PALETTE: the office furniture colours (props.js COLORS) by name, plus accent0..2 and candy0..7", () => {
  for (const [k, v] of Object.entries(COLORS)) assert.equal(MOD_PALETTE[k], v, k);
  PALETTE.accents.forEach((c, i) => assert.equal(MOD_PALETTE[`accent${i}`], c));
  PALETTE.candy.forEach((c, i) => assert.equal(MOD_PALETTE[`candy${i}`], parseInt(c.slice(1), 16)));
  assert.equal(Object.keys(MOD_PALETTE).length, Object.keys(COLORS).length + PALETTE.accents.length + PALETTE.candy.length);
  assert.equal(MOD_PALETTE.road, undefined, "the street colours are not the furniture's");
});
test("restyle: pal:wood / pal:charcoal / pal:accent1 / pal:candy0 by name, other colours snap to MOD_PALETTE, screen:tv keeps its map", () => {
  const root = new T.Group();
  const mk = (material) => { const m = new T.Mesh(new T.BoxGeometry(1, 1, 1), material); root.add(m); return m; };
  const named = ["wood", "charcoal", "accent1", "candy0"].map((k) => [k, mk(new T.MeshStandardMaterial({ name: `pal:${k}`, color: 0xffffff }))]);
  const near = mk(new T.MeshStandardMaterial({ color: 0xa27a52 }));        // a hair off COLORS.wood
  const street = mk(new T.MeshStandardMaterial({ name: "pal:road", color: 0x2f7b77 }));   // not a key: snapped (teal)
  const map = new T.Texture();
  const c = mk(new T.MeshStandardMaterial({ name: "screen:tv", map, color: 0xffffff }));
  const d = mk(new T.MeshStandardMaterial({ color: 0x9aa1ae, map: new T.Texture() }));
  restyle(root);
  for (const [k, m] of named) assert.equal(m.material, toon(MOD_PALETTE[k]), k);
  assert.equal(near.material, toon(COLORS.wood));
  assert.equal(street.material, toon(COLORS.teal));
  assert.equal(d.material, toon(COLORS.metal));
  assert.equal(d.material.map, null);                    // texture dropped
  assert.equal(c.material.map, map);
  assert.ok(c.material.isMeshBasicMaterial);             // unlit
  for (const m of [...named.map(([, x]) => x), near, c, d]) {
    const shells = m.children.filter((x) => x.userData.outline);
    assert.equal(shells.length, 1);
    assert.equal(shells[0].material, outlineMaterial());
    assert.equal(shells[0].geometry.attributes.position.count, m.geometry.attributes.position.count);
  }
});
test("docs/mods.md lists exactly the pal: keys of MOD_PALETTE, in order", async () => {
  const doc = await readFile(new URL("../../docs/mods.md", import.meta.url), "utf8");
  const para = doc.slice(doc.indexOf("The `pal:` keys are:"), doc.indexOf("\n\n", doc.indexOf("The `pal:` keys are:")));
  const listed = [...para.matchAll(/`([a-zA-Z0-9]+)`/g)].map((m) => m[1]);
  assert.deepEqual(listed, Object.keys(MOD_PALETTE));
});
test("restyle: outline shell is bigger than the mesh and a second restyle adds none", () => {
  const root = new T.Group();
  const m = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ color: 0xffffff }));
  root.add(m);
  restyle(root); restyle(root);
  const shells = m.children.filter((x) => x.userData.outline);
  assert.equal(shells.length, 1);
  shells[0].geometry.computeBoundingBox();
  assert.ok(shells[0].geometry.boundingBox.max.x > 0.5);
});

function animated() {
  const area = {
    ...AREA,
    states: { idle: { clip: "waiting" }, unread: { enter: "print", then: "waiting" } },
    events: { fax: { play: "print", then: "waiting" } },
    bindings: [{ show: ["Paper1", "Paper2", "Paper3", "Paper4"], count: "unread" }],
  };
  const root = model();
  for (const n of area.bindings[0].show) { const o = new T.Object3D(); o.name = n; root.add(o); }
  const clips = [clip("waiting"), clip("print")];
  return { an: new AreaAnimator(root, clips, area), root };
}
const playing = (an, name) => an.mixer.clipAction(an.clips.find((c) => c.name === name)).isRunning();
test("AreaAnimator: unread plays print once, then loops waiting", () => {
  const { an } = animated();
  an.setState("unread");
  an.update(0.1);
  assert.ok(playing(an, "print")); assert.ok(!playing(an, "waiting"));
  an.update(1.2);
  an.update(0.1);
  assert.ok(!playing(an, "print")); assert.ok(playing(an, "waiting"));
  assert.equal(an.mixer.clipAction(an.clips[0]).loop, T.LoopRepeat);
});
test("AreaAnimator: idle loops; trigger replays print then returns to waiting", () => {
  const { an } = animated();
  an.setState("idle"); an.update(0.1);
  assert.ok(playing(an, "waiting"));
  an.trigger("fax"); an.update(0.1);
  assert.ok(playing(an, "print"));
  an.update(1.5); an.update(0.1);
  assert.ok(playing(an, "waiting") && !playing(an, "print"));
  an.trigger("fax"); an.update(0.1);
  assert.ok(playing(an, "print"));
  an.setState("nope"); an.trigger("nope"); an.update(0.1); // unknown names are ignored
});
test("AreaAnimator: trigger(event, count) plays arrive{count}, count held to 1..N", () => {
  const area = {
    ...AREA, states: { idle: { clip: "waiting" } }, events: { m: { play: "arrive{count}" } },
    bindings: [{ show: ["P1", "P2", "P3"], count: "unread" }],
  };
  const clips = [clip("waiting"), clip("arrive1"), clip("arrive2"), clip("arrive3")];
  const an = new AreaAnimator(model(), clips, area);
  const only = (name) => clips.filter((c) => c.name.startsWith("arrive")).every((c) => playing(an, c.name) === (c.name === name));
  an.trigger("m", 2); an.update(0.1); assert.ok(only("arrive2"));
  an.trigger("m", 7); an.update(0.1); assert.ok(only("arrive3"), "over N: the last one");
  an.trigger("m", 0); an.update(0.1); assert.ok(only("arrive1"), "under 1: the first one");
  an.trigger("m"); an.update(0.1); assert.ok(only("arrive1"), "no count: the first one");
});
test("AreaAnimator: setCount(3) shows Paper1-3 only", () => {
  const { an, root } = animated();
  an.setCount("unread", 3);
  const vis = ["Paper1", "Paper2", "Paper3", "Paper4"].map((n) => root.getObjectByName(n).visible);
  assert.deepEqual(vis, [true, true, true, false]);
  an.setCount("unread", 9);
  assert.ok(root.getObjectByName("Paper4").visible);
  an.setCount("unread", 0);
  assert.ok(!root.getObjectByName("Paper1").visible);
  an.dispose();
});

test("loadArea refuses a body over 5 MB without parsing", async () => {
  const saved = [globalThis.fetch, T.GLTFLoader];
  let parsed = false;
  T.GLTFLoader = class { parse() { parsed = true; } };
  globalThis.fetch = async () => ({ ok: true, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(MAX_BYTES + 1) });
  try {
    const r = await loadArea("shinazabu-mod://x/area.glb", AREA);
    assert.match(r.error, /5 MB/);
    assert.equal(parsed, false);
  } finally { [globalThis.fetch, T.GLTFLoader] = saved; }
});
// ---- what a GLB may decode to, read from its JSON chunk before the loader sees it
/** A GLB: the JSON chunk (padded with spaces), then a BIN chunk of `bin` bytes when given. */
function glb(json, bin = 0) {
  let j = Buffer.from(JSON.stringify({ asset: { version: "2.0" }, ...json }));
  j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 0x20)]);
  const parts = [Buffer.alloc(12), Buffer.alloc(8), j];
  if (bin) parts.push(Buffer.alloc(8), Buffer.alloc(bin));
  const out = Buffer.concat(parts);
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(j.length, 12); out.writeUInt32LE(0x4e4f534a, 16);
  if (bin) { out.writeUInt32LE(bin, 20 + j.length); out.writeUInt32LE(0x004e4942, 24 + j.length); }
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.length);
}
const acc = (count, type = "VEC3", componentType = 5126, extra = {}) => ({ count, type, componentType, ...extra });
test("checkGlb: a small embedded GLB passes", () => {
  assert.deepEqual(checkGlb(glb({ buffers: [{ byteLength: 36 }], bufferViews: [{ buffer: 0, byteLength: 36 }], accessors: [acc(3, "VEC3", 5126, { bufferView: 0 })] }, 36)), { ok: true });
});
test("checkGlb: refuses what is not a GLB, external buffers or images, required extensions, sparse accessors", () => {
  const cases = [
    [new TextEncoder().encode(JSON.stringify({ asset: { version: "2.0" } })).buffer, /not a binary glTF/],
    [glb({ buffers: [{ byteLength: 4, uri: "data.bin" }] }), /external|uri/],
    [glb({ buffers: [{ byteLength: 4, uri: "data:application/octet-stream;base64,AAAAAA==" }] }), /external|uri/],
    [glb({ images: [{ uri: "file:///etc/passwd" }] }), /external|uri/],
    [glb({ extensionsRequired: ["KHR_draco_mesh_compression"] }), /extension/],
    [glb({ accessors: [acc(3, "VEC3", 5126, { sparse: { count: 1, indices: { bufferView: 0, componentType: 5123 }, values: { bufferView: 0 } } })] }), /sparse/],
    [glb({ accessors: [acc(-1)] }), /accessor/],
  ];
  for (const [buf, re] of cases) { const r = checkGlb(buf); assert.equal(r.ok, false, String(re)); assert.match(r.reason, re); }
});
test("checkGlb: refuses accessors that decode to more than 16 MB in all, with or without a buffer view", () => {
  assert.equal(MAX_DECODED, 16 * 1024 * 1024);
  const n = Math.floor(MAX_DECODED / 12);   // VEC3 float: 12 bytes each
  assert.equal(checkGlb(glb({ accessors: [acc(n)] })).ok, true);
  const r = checkGlb(glb({ accessors: [acc(n), acc(1)] }));
  assert.equal(r.ok, false);
  assert.match(r.reason, /16 MB/);
  assert.equal(checkGlb(glb({ accessors: [acc(1e9, "MAT4")] })).ok, false, "one huge accessor without a buffer view");
});
test("checkArea: at most 60 000 vertices in all, even behind a 3-index geometry; at most 20 000 animation keys", () => {
  assert.equal(MAX_VERTICES, 60000);
  assert.equal(MAX_KEYS, 20000);
  const root = model();
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(new Float32Array((MAX_VERTICES + 1) * 3), 3));
  g.setIndex([0, 1, 2]);
  root.add(new T.Mesh(g, new T.MeshStandardMaterial()));
  assert.match(checkArea(root, AREA, [clip("waiting")], 1).reason, /vertices/);
  const times = Array.from({ length: MAX_KEYS + 1 }, (_, i) => i / MAX_KEYS);
  const long = new T.AnimationClip("long", 1, [new T.NumberKeyframeTrack(".position[x]", times, times.map(() => 0))]);
  assert.match(checkArea(model(), AREA, [clip("waiting"), long], 1).reason, /keyframes/);
});
test("loadArea refuses a GLB that fails checkGlb without parsing it", async () => {
  const saved = [globalThis.fetch, T.GLTFLoader];
  let parsed = false;
  T.GLTFLoader = class { parse(b, path, ok, err) { parsed = true; err(new Error("parsed")); } };
  const body = glb({ buffers: [{ byteLength: 4, uri: "x.bin" }] });
  globalThis.fetch = async () => ({ ok: true, headers: { get: () => null }, arrayBuffer: async () => body });
  try {
    assert.match((await loadArea("shinazabu-mod://x/area.glb", AREA)).error, /uri|external/);
    assert.equal(parsed, false);
  } finally { [globalThis.fetch, T.GLTFLoader] = saved; }
});
test("loadArea reports a failed fetch", async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 404 });
  try { assert.ok((await loadArea("shinazabu-mod://x/area.glb", AREA)).error); } finally { globalThis.fetch = saved; }
});

test("checkArea samples clips: a clip that moves the model out of the box is refused, naming the clip; rest pose restored", () => {
  const root = model();
  const mesh = root.children[0];
  const moveOut = new T.AnimationClip("escape", 2, [new T.VectorKeyframeTrack(`${mesh.name || "m"}.position`, [0, 2], [0, 0.5, 0, 5, 0.5, 0])]);
  mesh.name = "m";
  const rest = mesh.position.clone();
  const r = checkArea(root, AREA, [clip("waiting"), moveOut], 1);
  assert.equal(r.ok, false);
  assert.match(r.reason, /escape/);
  assert.deepEqual(mesh.position.toArray(), rest.toArray());
  const stay = new T.AnimationClip("stay", 2, [new T.VectorKeyframeTrack("m.position", [0, 2], [0, 0.5, 0, 0.5, 0.5, 0])]);
  assert.equal(checkArea(root, AREA, [clip("waiting"), stay], 1).ok, true);
  const tall = new T.AnimationClip("grow", 2, [new T.VectorKeyframeTrack("m.scale", [0, 2], [1, 1, 1, 1, 4, 1])]);
  assert.match(checkArea(root, AREA, [clip("waiting"), tall], 1).reason, /grow/);
});

test("disposeArea disposes geometries, screen material and maps, never the cached toon / outline materials", () => {
  const root = new T.Group();
  const map = new T.Texture();
  const a = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ color: 0xffffff }));
  const b = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ name: "screen:tv", map }));
  root.add(a, b);
  restyle(root);
  const log = [];
  const spy = (o, n) => { const f = o.dispose; o.dispose = (...x) => { log.push(n); return f.apply(o, x); }; };
  const geos = [a.geometry, b.geometry, ...[a, b].map((m) => m.children[0].geometry)];
  geos.forEach((g, i) => spy(g, "geo" + i));
  spy(b.material, "screen"); spy(map, "map");
  spy(toon(COLORS.white), "toon"); spy(outlineMaterial(), "outline"); spy(a.material, "atoon");
  disposeArea(root);
  for (const n of ["geo0", "geo1", "geo2", "geo3", "screen", "map"]) assert.ok(log.includes(n), n);
  assert.ok(!log.includes("toon") && !log.includes("outline") && !log.includes("atoon"));
});

// ---- the hello-fax sample (examples/mods/hello-fax): its committed area.glb, through the real GLTFLoader
const SAMPLE = new URL("../../examples/mods/hello-fax/", import.meta.url);
async function loadSample() {
  if (!T.GLTFLoader) {
    const code = await readFile(new URL("../renderer/vendor/three/GLTFLoader.js", import.meta.url), "utf8");
    new Function("THREE", code)(T);
  }
  const buf = await readFile(new URL("area.glb", SAMPLE));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf = await new Promise((ok, err) => new T.GLTFLoader().parse(ab, "", ok, err));
  const area = JSON.parse(await readFile(new URL("mod.json", SAMPLE), "utf8")).area;
  return { gltf, area, bytes: buf.byteLength, ab };
}
test("hello-fax sample: area.glb passes checkArea, fits the near plot, ≤ 1.0 tall", async () => {
  const { gltf, area, bytes, ab } = await loadSample();
  assert.deepEqual(checkGlb(ab), { ok: true });
  const r = checkArea(gltf.scene, area, gltf.animations, bytes);
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(r.fits, ["near", "meeting"]);
  const box = new T.Box3().setFromObject(gltf.scene);
  assert.ok(box.max.y <= 1.0 + 1e-6, `height ${box.max.y}`);
  assert.ok(box.min.y >= -1e-6, `bottom ${box.min.y}`);
});
test("hello-fax sample: Fax entry, Paper1-5, clips idle / print / waiting, every material pal:<MOD_PALETTE key>", async () => {
  const { gltf } = await loadSample();
  const root = gltf.scene;
  for (const n of ["Fax", "Paper1", "Paper2", "Paper3", "Paper4", "Paper5"]) assert.ok(root.getObjectByName(n), n);
  assert.deepEqual(gltf.animations.map((c) => c.name).sort(), ["idle", "print", "waiting"]);
  const mats = new Set();
  root.traverse((o) => { if (o.isMesh) mats.add(o.material.name); });
  assert.ok(mats.size >= 2);
  for (const name of mats) {
    assert.match(name, /^pal:/);
    assert.equal(typeof MOD_PALETTE[name.slice(4)], "number", name);
  }
});
test("hello-fax sample: setCount(n) shows the first n papers", async () => {
  const { gltf, area } = await loadSample();
  const a = new AreaAnimator(gltf.scene, gltf.animations, area);
  a.setCount("unread", 2);
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => gltf.scene.getObjectByName(`Paper${i}`).visible), [true, true, false, false, false]);
  a.dispose();
});

test("restyle: a flat mesh (a leaf, a sheet) is drawn from both sides and gets no outline shell", () => {
  const root = new T.Group();
  const leaf = new T.Mesh(new T.PlaneGeometry(0.3, 0.5), new T.MeshStandardMaterial({ name: "pal:sage" }));
  const box = new T.Mesh(new T.BoxGeometry(0.3, 0.3, 0.3), new T.MeshStandardMaterial({ name: "pal:sage" }));
  root.add(leaf, box);
  restyle(root);
  assert.equal(leaf.material.side, T.DoubleSide);
  assert.equal(leaf.children.filter((c) => c.userData.outline).length, 0);
  assert.equal(box.material.side, T.FrontSide);
  assert.equal(box.children.filter((c) => c.userData.outline).length, 1);
  assert.equal(leaf.material.color.getHex(), box.material.color.getHex());
});
