// "You": the person at the keyboard as a figure (renderer/you.js, scene/people.js setYou, Settings → You).
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { plan } from "./with-azabu.js";
import { CHARACTERS_OF_YOU, HATS, youId } from "../renderer/you.js";
import BODIES from "../renderer/assets/characters/index.js";
import HEADS from "../renderer/assets/characters/heads.js";
import { decodePNG } from "../scripts/png.mjs";
import { isFree } from "../renderer/walk.js";
import { SECRETARY } from "../renderer/secretary.js";

const rooms = (n) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, machine: null, name: `space-${i}`, online: true }));
const people = (counts) => counts.flatMap((c, i) => Array.from({ length: c }, (_, j) => ({ address: `t${i}-${j}`, room: `r${i}`, state: "working", parent: null, name: "p" })));

test("every character has a body that is packed, a hat that is drawn, both names, colours, and a picture in the sheet", async () => {
  assert.equal(new Set(CHARACTERS_OF_YOU.map((c) => c.id)).size, CHARACTERS_OF_YOU.length);
  for (const c of CHARACTERS_OF_YOU) {
    assert.ok(BODIES.some((b) => b.id === c.body && b.atlas.mask), c.id); assert.ok(HATS.includes(c.hat), c.id);
    assert.ok(c.name.zh && c.name.en); for (const h of [c.hair, c.clothes]) assert.match(h, /^#[0-9a-f]{6}$/);
  }
  const png = decodePNG(await readFile(new URL("../renderer/assets/characters/you.png", import.meta.url)));
  assert.deepEqual([png.width, png.height], [256 * CHARACTERS_OF_YOU.length, 384], "npm run sync-characters after a change to the list");
});
test("every frame of those bodies says where the head is, inside the frame", () => {
  for (const id of new Set(CHARACTERS_OF_YOU.map((c) => c.body))) for (const [key, { c: [x0, y0, x1, y1] }] of Object.entries(BODIES.find((b) => b.id === id).atlas.frames)) {
    const [x, y] = HEADS[id][key]; assert.ok(x > x0 && x < x1 && y >= y0 && y < (y0 + y1) / 2, `${id} ${key}`);
  }
});
test("config: only a known id is a character", () => {
  assert.equal(youId("wizard"), "wizard"); for (const v of [undefined, null, "", "nobody", 3, {}, "constructor"]) assert.equal(youId(v), "");
});

async function layer() {
  const vm = await import("node:vm");
  const src = await readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8");
  if (!globalThis.THREE) { vm.runInThisContext(src); }
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }) };
  const { createPeople, makeBodies } = await import("../renderer/scene/people.js"), T = globalThis.THREE;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(40, 1.5, 0.1, 500); camera.position.set(20, 20, 24); camera.lookAt(0, 0, 0);
  const pp = createPeople({ scene }, { camera, bodies: makeBodies(BODIES, () => new T.Texture()), wander: false });
  const run = (s) => { for (let t = 0; t < s; t += 1 / 30) pp.update(1 / 30); };
  return { pp, scene, run };
}
test("the figure is on the floor, is nobody's agent, walks to whoever is selected and back, and leaves nothing behind", async () => {
  const { pp, scene, run } = await layer(), ps = people([3, 2, 4]), p = plan(rooms(3), ps);
  pp.sync(p, ps, { reset: true }); run(0.1); const meshes = pp.group.children.length;
  assert.equal(pp.you, null);
  pp.setYou("nobody"); assert.equal(pp.you, null);
  pp.setYou("wizard"); run(0.1);
  assert.equal(pp.you.character, "wizard"); assert.equal(pp.group.children.length, meshes + 1, "one more layer: what it wears");
  assert.equal(pp.count, 9); assert.equal(pp.heads().length, 9); assert.equal(pp.records.has("you"), false); assert.equal(pp.select("you"), null);
  const home = { ...pp.you }; assert.ok(isFree(pp.grid, home.x, home.z));

  for (const a of ["t2-3", "t0-0", SECRETARY]) {
    if (a === SECRETARY) pp.setSecretary({ state: "idle", attention: false });
    pp.select(a); run(0.2); assert.equal(pp.you.mode, "walk", a); run(12);
    const at = a === SECRETARY ? p.secretary.pos : p.seats[a].pos, y = pp.you;
    assert.equal(y.mode, "here"); assert.equal(y.beside, a); assert.ok(Math.hypot(y.x - at[0], y.z - at[1]) < 2, `${a}: beside them`); assert.ok(isFree(pp.grid, y.x, y.z));
    for (const s of Object.values(p.seats)) assert.ok(Math.hypot(y.x - s.pos[0], y.z - s.pos[1]) >= 0.6, "on nobody's chair");
  }
  const stood = { ...pp.you }; pp.setYou("fox"); run(0.1); assert.equal(pp.you.character, "fox"); assert.deepEqual([pp.you.x, pp.you.z], [stood.x, stood.z], "another character takes over where it stands");
  pp.select(null); run(12); assert.deepEqual([pp.you.x, pp.you.z], [home.x, home.z], "back to its own place");

  const more = people([3, 2, 4, 4, 4, 4, 4]), big = plan(rooms(7), more); pp.sync(big, more, { reset: true }); run(0.05);
  assert.equal(pp.you.mode, "here", "another floor: there at once"); assert.ok(isFree(pp.grid, pp.you.x, pp.you.z));
  pp.setYou(null); run(0.1); assert.equal(pp.you, null); assert.ok(pp.group.children.every((m) => m.name !== "people:you-hats" || m.geometry.instanceCount === 0));
  pp.dispose(); assert.equal(scene.children.length, 0);
});
test("Settings → You: a card for each and one for nobody; the pick is saved with the rest", async () => {
  const dom = new JSDOM("<body></body>"); globalThis.document = dom.window.document; globalThis.window = dom.window;
  const { youPicker } = await import("../renderer/ui/you-picker.js"), picks = [], p = youPicker({ onChange: (id) => picks.push(id) });
  assert.deepEqual([...p.buttons.keys()], ["", ...CHARACTERS_OF_YOU.map((c) => c.id)]);
  p.set("fox"); assert.equal(p.buttons.get("fox").getAttribute("aria-checked"), "true"); assert.equal(p.buttons.get("").getAttribute("aria-checked"), "false");
  p.buttons.get("cat").click(); assert.equal(p.value, "cat"); assert.deepEqual(picks, ["cat"]);
});
