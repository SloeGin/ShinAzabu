// F5 characters (pure): both character.json schemas, pose fallback order, stop-motion timing, facing + mirror,
// paper flip, stable look per address; and the synced atlases cover every frame character.json lists.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  normalizeCharacter, frameList, formatFrame, resolvePose, frameAt, poseDuration, poseFrame, facingFor, flipWidth, FLIP_S,
  lookFor, hexRgb, frameKey,
} from "../renderer/characters.js";
import SYNCED from "../renderer/assets/characters/index.js";

const json = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), "utf8"));
const CODEX = await json("../renderer/assets/characters/paper_worker/character.json");
const CODEX_F = await json("../renderer/assets/characters/paper_worker_female/character.json");
// docs/art/paper-characters-brief.md §3, verbatim
const BRIEF = {
  id: "base_a", masks: true,
  palettes: { hair: ["#2b2430", "#6b3e2e", "#c9a26a", "#d4567a", "#3d6fb8"], top: ["#3a68d4", "#1c9c8c", "#ff8f3a", "#e8e2d4", "#4b5266"], bottom: ["#2b2f45", "#4a4f62", "#6c7186", "#3a4053"] },
  canvas: [512, 768], foot: [256, 740], seat: [256, 520],
  poses: {
    idle: { fps: 4, loop: true, front: 3, back: 3 }, walk: { fps: 10, loop: true, front: 8, back: 8 },
    sit_type: { fps: 6, loop: true, front: 4, back: 4 }, sit_idle: { fps: 2, loop: true, front: 2, back: 2 },
    wave: { fps: 8, loop: true, front: 4, back: 4 }, cheer: { fps: 10, loop: false, front: 5, back: 5, then: "sit_idle" },
  },
};

test("codex schema: recolor mask pattern, r = hair / g = clothes (no bottom), named palette combos", () => {
  const c = normalizeCharacter(CODEX);
  assert.equal(c.id, "paper_worker");
  assert.deepEqual(c.canvas, [512, 768]); assert.deepEqual(c.foot, [256, 740]); assert.deepEqual(c.seat, [256, 520]);
  assert.deepEqual(c.mask, { pattern: "masks/{pose}_{facing}_{frame:02}.png", channels: { hair: "r", clothes: "g" } });
  assert.equal(c.palettes.combos.length, 8);
  assert.deepEqual(c.palettes.combos[1], { id: "maple", name: "Maple", hair: "#a85535", clothes: "#d4a14d", bottom: null });
  assert.deepEqual(c.poses.cheer, { fps: 10, loop: false, then: "sit_idle", frames: { front: 4, back: 4 } });
  assert.equal(c.poses.walk.frames.front, CODEX.poses.walk.front, "walk frame count comes from the file, whatever it is");
  const fl = frameList(c);
  assert.equal(fl.length, Object.values(CODEX.poses).reduce((s, p) => s + p.front + p.back, 0));
  assert.deepEqual(fl.find((f) => f.key === "walk_back_03"), { key: "walk_back_03", pose: "walk", facing: "back", index: 2, file: "frames/walk_back_03.png", mask: "masks/walk_back_03.png" });
});

test("brief schema: masks: true → <frame>_mask.png with R/G/B, per-channel palette lists", () => {
  const c = normalizeCharacter(BRIEF);
  assert.deepEqual(c.mask, { pattern: "{pose}_{facing}_{frame:02}_mask.png", channels: { hair: "r", clothes: "g", bottom: "b" } });
  assert.deepEqual(c.palettes.channels.clothes, BRIEF.palettes.top);
  assert.equal(c.palettes.channels.bottom.length, 4);
  assert.equal(frameList(c).find((f) => f.key === "cheer_front_05").mask, "cheer_front_05_mask.png");
  assert.equal(formatFrame("{pose}-{facing}-{frame}.png", "wave", "back", 7), "wave-back-7.png");
  // masks: false / absent → no recolour; garbage degrades to defaults instead of throwing
  assert.equal(normalizeCharacter({ ...BRIEF, masks: false }).mask, null);
  const g = normalizeCharacter({ poses: { idle: { fps: -1, front: "x" } }, canvas: "no" }, { id: "g" });
  assert.equal(g.id, "g"); assert.deepEqual(g.canvas, [512, 768]); assert.equal(g.poses.idle.fps, 8); assert.equal(g.poses.idle.frames.front, 0);
});

test("fallback order: same pose other facing → idle (same facing, then other) → the first frame", () => {
  const c = normalizeCharacter({
    poses: {
      idle: { fps: 4, front: 2, back: 0 }, walk: { fps: 10, front: 6, back: 6 },
      wave: { fps: 8, front: 4, back: 0 }, sit_think: { fps: 2, front: 0, back: 0 },
    },
  });
  assert.deepEqual(resolvePose(c, "walk", "back"), { pose: "walk", facing: "back", count: 6, fallback: 0 });
  assert.deepEqual(resolvePose(c, "wave", "back"), { pose: "wave", facing: "front", count: 4, fallback: 1 });
  assert.deepEqual(resolvePose(c, "sit_think", "front"), { pose: "idle", facing: "front", count: 2, fallback: 2 });
  assert.deepEqual(resolvePose(c, "cheer", "back"), { pose: "idle", facing: "front", count: 2, fallback: 2 }, "idle back missing → idle front");
  const noIdle = normalizeCharacter({ poses: { walk: { fps: 10, front: 0, back: 3 }, cheer: { fps: 10, front: 0, back: 0 } } });
  assert.deepEqual(resolvePose(noIdle, "cheer", "front"), { pose: "walk", facing: "back", count: 1, fallback: 3 });
  assert.equal(poseFrame(noIdle, "cheer", "front", 5).key, "walk_back_01", "first frame only, never animated");
  assert.equal(resolvePose(normalizeCharacter({}), "idle", "front").count, 0);
});

test("stop-motion: frame index by time and fps (no interpolation); non-looping cheer, then sit_idle", () => {
  assert.equal(frameAt(0, 10, 6), 0);
  assert.equal(frameAt(0.099, 10, 6), 0);
  assert.equal(frameAt(0.1, 10, 6), 1);
  assert.equal(frameAt(0.65, 10, 6), 0, "6 frames at 10 fps wrap after 0.6 s");
  assert.equal(frameAt(1.0, 2, 2), 0); assert.equal(frameAt(1.5, 2, 2), 1);
  assert.equal(frameAt(0.35, 10, 4, false), 3);
  assert.equal(frameAt(5, 10, 4, false), 3, "a non-looping pose holds its last frame");
  assert.equal(frameAt(0.5, 10, 4, false, 3), 1, "repeat plays it again");
  assert.equal(poseDuration({ loop: false, fps: 10 }, 4), 0.4);
  assert.equal(poseDuration({ loop: false, fps: 10 }, 4, 3), 1.2);
  assert.equal(poseDuration({ loop: true, fps: 10 }, 4), Infinity);
  const c = normalizeCharacter(CODEX);
  const at = (t, o) => poseFrame(c, "cheer", "front", t, o);
  assert.deepEqual([at(0).key, at(0.1).key, at(0.39).key], ["cheer_front_01", "cheer_front_02", "cheer_front_04"]);
  assert.equal(at(0.4).pose, "sit_idle", "cheer ends after 4 frames at 10 fps …");
  assert.equal(at(0.4).key, "sit_idle_front_01", "… and continues with sit_idle from its first frame");
  assert.equal(at(0.4 + 0.5).key, "sit_idle_front_02", "sit_idle at its own 2 fps");
  assert.equal(at(1.0, { repeat: 3 }).pose, "cheer");
  assert.equal(at(1.2, { repeat: 3 }).pose, "sit_idle");
  assert.equal(poseFrame(c, "sit_type", "back", 0.34).key, "sit_type_back_03");
});

test("facing: front / back from heading vs camera, mirrored when heading screen-left; dead zone keeps the last", () => {
  // camera looking along −z: its right is +x, the camera is toward +z
  const right = { x: 1, z: 0 }, toCam = { x: 0, z: 1 };
  const f = (x, z, prev) => facingFor({ x, z }, right, toCam, prev);
  assert.deepEqual(f(1, 1), { facing: "front", mirror: false }, "toward the viewer and right: the art as drawn");
  assert.deepEqual(f(-1, 1), { facing: "front", mirror: true });
  assert.deepEqual(f(1, -1), { facing: "back", mirror: false });
  assert.deepEqual(f(-1, -1), { facing: "back", mirror: true });
  assert.deepEqual(f(1, 0, { facing: "back", mirror: true }), { facing: "back", mirror: false }, "edge-on: keeps front/back");
  assert.deepEqual(f(0, -1, { facing: "front", mirror: true }), { facing: "back", mirror: true }, "straight away: keeps the mirror");
  assert.deepEqual(f(0.05, 1), { facing: "front", mirror: false });
  // orbit the camera half round: the same heading now shows the back, mirrored
  assert.deepEqual(facingFor({ x: 1, z: 1 }, { x: -1, z: 0 }, { x: 0, z: -1 }), { facing: "back", mirror: true });
  // paper flip: width 1 → 0 → 1 over 0.15 s
  assert.equal(FLIP_S, 0.15);
  assert.equal(flipWidth(0), 1); assert.ok(Math.abs(flipWidth(0.075)) < 1e-9); assert.ok(Math.abs(flipWidth(0.0375) - 0.5) < 1e-9);
  assert.equal(flipWidth(0.2), 1);
});

test("look: a stable body and palette per address; both bodies and many palettes in use", () => {
  const bodies = [normalizeCharacter(CODEX), normalizeCharacter(CODEX_F)];
  const a = lookFor("t7", bodies), b = lookFor("t7", bodies);
  assert.deepEqual(a, b);
  assert.deepEqual(lookFor("vps/t7", bodies), lookFor("vps/t7", [...bodies]));
  assert.ok(["paper_worker", "paper_worker_female"].includes(a.body));
  const looks = Array.from({ length: 200 }, (_, i) => lookFor(`t${i}`, bodies));
  assert.deepEqual(new Set(looks.map((l) => l.body)).size, 2);
  assert.ok(new Set(looks.map((l) => l.palette)).size >= 7);
  const males = looks.filter((l) => l.body === "paper_worker").length;
  assert.ok(males > 70 && males < 130, `body split ${males}/200`);
  for (const l of looks) {
    const combo = bodies.find((x) => x.id === l.body).palettes.combos.find((c) => c.id === l.palette);
    assert.equal(l.hair, combo.hair); assert.equal(l.clothes, combo.clothes);
  }
  // brief schema: each channel picked on its own
  const br = lookFor("t3", [normalizeCharacter(BRIEF)]);
  assert.equal(br.palette, null);
  assert.ok(BRIEF.palettes.hair.includes(br.hair) && BRIEF.palettes.top.includes(br.clothes) && BRIEF.palettes.bottom.includes(br.bottom));
  assert.deepEqual(lookFor("t3", [normalizeCharacter(BRIEF)]), br);
  assert.equal(lookFor("x", []), null);
  assert.deepEqual(hexRgb("#ff8000"), [1, 128 / 255, 0]);
  assert.deepEqual(hexRgb(null), [1, 1, 1]);
});

test("synced atlases (npm run sync-characters): every frame of character.json has a rect inside its atlas", async () => {
  const catalog = await json("../../art/characters/catalog.json");
  const robots = await json("../../art/characters/robot/catalog.json").catch(() => ({ characters: [] }));
  assert.deepEqual(SYNCED.map((e) => e.id), [...catalog.characters, ...robots.characters].map((e) => e.id));
  for (const e of SYNCED) {
    const c = normalizeCharacter(e.json);
    const robot = e.json.kind === "terminal_robot";
    // the terminal robot recolours only its accent lights (G, named "clothes" in its character.json)
    assert.deepEqual(c.mask.channels, robot ? { clothes: "g" } : { hair: "r", clothes: "g" }, `${e.id}: recolor channels must be recognized`);
    const [W, H] = e.atlas.size;
    assert.ok(W <= 2048 && H <= 2048, "atlas fits a 2048 texture");
    for (const f of frameList(c)) {
      const r = e.atlas.frames[f.key];
      assert.ok(r, `${e.id}: no rect for ${f.key}`);
      const [x, y, w, h] = r.a, [x0, y0, x1, y1] = r.c;
      assert.ok(x >= 0 && y >= 0 && x + w <= W && y + h <= H, `${f.key} outside the atlas`);
      assert.ok(x0 >= 0 && y0 >= 0 && x1 <= c.canvas[0] && y1 <= c.canvas[1] && x1 > x0 && y1 > y0, `${f.key} trim outside the canvas`);
      assert.equal((x1 - x0) * e.atlas.scale, w); assert.equal((y1 - y0) * e.atlas.scale, h);
    }
    assert.equal(e.atlas.mask, "atlas-mask.png");
    assert.equal(e.dir, `assets/characters/${e.id}/`);
    assert.ok(frameKey(robot ? "type" : "walk", "front", 0) in e.atlas.frames);
  }
});
