/* =====================================================================
   Shin Azabu · Paper people (F5) — one paper-Mario-style sticker person per agent (docs/art/paper-characters-brief.md)
   ---------------------------------------------------------------------
   createPeople(ctx, { camera, canvas, getFloor, bodies }) → People. One InstancedBufferGeometry per body (male / female base):
   everyone shares that body's atlas texture + mask texture + one ShaderMaterial; each person's frame, position, flip width, hair / coat color are instance attributes.
   Shadows are one instanced mesh, bubbles ("!" / done) one instanced mesh: 4 draw calls for the whole floor regardless of headcount; no per-frame object allocation.

   Deviations (Prompt v4 §2.6; format "old → new, reason". F2-*, F3-*, F4-* are at the top of office.js / floor.js / zones.js and still apply):
   F5-1. Prompt v4 has no character spec → characters are 2D stickers (Y-axis billboard, stop-motion, paper-flip turns, elliptical shadow at the feet). Reason: the person
         specified the paper-Mario style (2026-12-04).
   F5-2. §7 "all lit objects use MeshToonMaterial" → stickers use an unlit ShaderMaterial: base RGB × mask recolor × a brightness factor per weather preset
         (the look's `sticker`, night .70 warm, day .78), white paper edge brightness ≤ .78 = Bloom threshold. Reason: stickers are flat illustrations with shading already painted in,
         and toon lighting on top would flatten the whole figure into a single tone step; the factor dims stickers with day and night while the paper edge does not bloom (§4 no overexposure).
   F5-3. §7 inverted-shell outline → stickers get no shell. Reason: the artwork already has a dark line drawing + white paper edge (paper-characters-brief §2); a shell on a flat figure would just
         become a black frame.
   F5-4. §7 "emissive / sign colors" → bubbles ("!" amber, done dialog white with green check) are canvas textures, also multiplied by the brightness factor. Reason:
         they are paper UI, not lights; they stay out of Bloom.
   F5-5. Asset spec 512×768 per-frame PNG → atlas packed at runtime by sync-characters: each frame cropped to its alpha bounds, scaled to ½, one atlas + one mask atlas
         per body (about 2036×1636, ≈ 34 MB of VRAM per body with mipmaps). Reason: 96 original 512×768 RGBA images
         would upload about 150 MB per body; the art itself was upscaled from ~209×314 cells, so ½ loses no visible detail.
   F5-6. Mask sampling nearest → linear + mipmap (the mask is averaged 2×2 into anti-aliased weights at packing time). Reason: after scaling to ½, nearest gives jagged hair /
         coat edges; a dark line drawing separates the recolor area from the white paper edge, so linear filtering does not bleed color onto the edge (checked frame by frame after packing).
   F5-7. Asset `cheer` plays once (4 frames / 10 fps = 0.4 s) → in the done state it loops cheering until the state changes (standing beside the chair + done bubble),
         Reason: the person wants a finished agent to keep a celebration pose (2026-12-04), so you can see who is done at a glance in the office overview.
         With their panel open (selected), a finished turn (done, or working → idle straight: the reply is read at once, or the agent never
         reports done) cheers until PERSON.cheerHold plays since it began, then sits. Leaving the cheer (anyone, but for new work) first
         plays the current cheer to its end: never cut mid-play.
         Reason: the person wants to see the finish animation a few times before the agent sits back down (2026-12-08); work or an ask ends it at once.
   F5-8. Waving / cheering are standing poses → done standing beside the chair (0.52 toward the open end of the chair lane, a further 0.08 back from the desk), then sit back down. Reason: the art has no seated wave;
         standing on the seat would clip through the chair back, and standing behind the chair would hide half the body behind it.

   [Size] Canvas 512×768 = world height 1.95 (k = 1.95 / 768): a standing person is about 1.65; the seated anchor (256, 520) sits on the seat surface SEAT_Y .49,
   feet (y ≈ 705) land about .02 above the ground. The standing anchor (256, 740) is at ground y .02 (above the rug top .016).
   [Facing] Direction of travel vs camera: toward camera → front, away → back; toward the left of the screen → horizontal mirror (art faces right). When seated, facing = toward the desk.
   When facing changes, 0.15 s paper flip (width 1 → 0 → 1, swap image past the midpoint).
   [States] working → sit_type (every 9–18 s a 3.2 s sit_think is interleaved); idle → sit_idle; blocked → stand beside the chair and wave + "!";
   done → stand beside the chair and cheer continuously + speech bubble (until the state changes); arriving / leaving → walk (elevator doors open → walk the grid A* path → sit down).
   [People not at a seat] plan.overflow (a space has more people than its longest aisle) → line up in front of the waiting sofa in the reception area (walk.waitingSpots);
   people not on the current page after pagination → not in the scene (the whole floor reshuffles instantly on page change, like a floor switch).
   [Office terminals] members of kind "terminal" (office terminal, layout.terminalMembers): use the paper_robot body (when the art exists), drawn not at all otherwise
   (no sticker, no shadow, its monitor is still clickable); stands at the chair position (foot anchor, the chair is hidden by zones) facing the desk; within 2 s after setActive(address)
   it types, otherwise idle; no wandering, no bubbles, no wave or cheer, no elevator (appears / disappears directly). paper_robot is not part of agents' random bodies.
   [Secretary] setSecretary({ state, attention }) puts one more figure at reception (reception.js) on whatever floor is shown, kept apart from
   the agents' records: no count, list, walk, wandering or cheer. working → sit_type, else sit_idle; blocked → stands and waves + "!"; attention (a list or report
   not looked at yet) → stands and waves without it. Body SECRETARY_BODY, never an agent's; until its art is packed SECRETARY_STAND_IN in fixed colours.
   [You] setYou(id) puts the person at the keyboard on the floor (you.js), kept apart like the secretary: no count, list or pick. It stands in
   the waiting area; while someone is selected (their panel is open) it walks over and stands beside them. It is told from the agents by what it
   wears (one more instanced layer, made when first needed), its gold ring and the star above it.
   [Light budget] 0 new PointLights. [Sound] none.
   ===================================================================== */

import { standHeight } from "./stands.js";
import {
  normalizeCharacter, frameKey, FACINGS, resolvePose, frameAt, poseDuration, facingFor, flipWidth, FLIP_S, lookFor, hexRgb,
} from "../characters.js";
import { walkGrid, findPath, waitingSpots, idleSpots, isFree, pathLength } from "../walk.js";
import { layoutKey } from "../layout.js";
import { hash32 } from "../hash.js";
import { SECRETARY } from "../secretary.js";
import { YOU, characterOfYou, HATS, HAT_CELL, HAT_AT, HAT_SCALE, drawHat } from "../you.js";
import HEADS from "../assets/characters/heads.js";
import { ctex, mulberry32 } from "./style.js";

const R = () => globalThis.THREE;

export const PERSON = Object.freeze({
  height: 1.95,            // world height of the 768 px canvas
  walkSpeed: 1.35,         // world units / s
  footY: 0.02,
  thinkEvery: [9, 18], thinkFor: 3.2,
  cheerHold: 5,            // done with the panel open: at least this many cheer plays before sitting back down (F5-7)
  leaveGrace: 1.5,         // a person missing from the world for this long walks out (a brief gap changes nothing)
  replaceGrace: 4,         // after a full world replace (reconnect), arrivals for this long sit down at once
  doorLead: 0.75,          // a walk-in waits inside the elevator this long while the door opens
  doorAhead: 2.6,          // a leaver opens the door when this much path is left
  bubble: 0.42,            // bubble size (world)
  shadowStand: [0.3, 0.17], shadowSeat: [0.36, 0.22], shadowAlpha: 0.34,
  // idle agents wander (walk.idleSpots): first trip after firstDelay, then deskStay between trips, spotStay at a spot,
  // trip: how many spots one outing visits (1–3, picked when leaving the desk); summonHold: a summoned agent stays put this long
  wander: { firstDelay: [15, 75], deskStay: [30, 110], spotStay: [14, 40], trip: [1, 3], summonHold: 120 },
});
/** The light on stickers when the look has none for the preset. */
const STICKER_LIGHT = Object.freeze([0.72, 0.68, 0.65]);
const POSES = ["idle", "walk", "sit_type", "sit_idle", "sit_think", "wave", "cheer", "type"];
/** The office terminal's body (a standing paper robot, poses idle / type); never drawn for agents. */
export const ROBOT_BODY = "paper_robot";
/** The secretary's own body (fixed colours, no recolouring); never drawn for agents. */
export const SECRETARY_BODY = "secretary";
/** Until that art is packed: this body, in colours no agent's palette has. */
const SECRETARY_STAND_IN = "suit_ponytail", STAND_IN_LOOK = Object.freeze({ hair: "#3d2f3a", clothes: "#8fd0c6", bottom: null });
const OWN_LOOK = Object.freeze({ hair: null, clothes: null, bottom: null });
/** The bodies agents pick from: not the terminal's, not the secretary's (leaving either in would change who looks how). */
const agentBodiesOf = (bodies) => bodies.filter((b) => b.id !== ROBOT_BODY && b.id !== SECRETARY_BODY);
/** A terminal shows "type" this long after its last output (people.setActive). */
export const TERMINAL_ACTIVE_S = 2;
/**
 * The robot's round base: its centre is this many canvas px above the foot anchor (measured on paper_robot's frames:
 * the anchor is the base's front edge). The sticker is a billboard, so it slides toward the camera by
 * terminalLean(…) to put the drawn base centre over the stand's centre from any camera pitch.
 */
export const ROBOT_BASE_UP_PX = 21;
/** How far (world) to slide a terminal robot toward the camera: base-centre height on the card × horizontal / vertical camera distance. */
export function terminalLean(upWorld, horiz, vert) {
  if (!(horiz > 1e-3) || !(vert > 1e-3)) return 0;
  return Math.min(0.25, (upWorld * horiz) / vert);
}

/**
 * Which loaded body a desk member uses → index into bodies, or −1 (not drawn). An office terminal (kind "terminal")
 * uses the robot when it is loaded, else −1; the secretary (kind "secretary") their own body, else the stand-in; agents
 * pick by address among the other bodies (never the robot or the secretary's).
 */
export function bodyIndexFor(member, bodies) {
  if (member?.kind === "terminal") return (bodies ?? []).findIndex((b) => b.id === ROBOT_BODY);
  if (member?.kind === "secretary") for (const id of [SECRETARY_BODY, SECRETARY_STAND_IN]) { const i = (bodies ?? []).findIndex((b) => b.id === id); if (i >= 0) return i; }
  const agentBodies = agentBodiesOf(bodies ?? []);
  const look = lookFor(member?.address, (agentBodies.length ? agentBodies : bodies ?? []).map((b) => b.ch));
  return Math.max(0, (bodies ?? []).findIndex((b) => b.id === look?.body));
}
/** A terminal's pose: "type" within TERMINAL_ACTIVE_S of its last output (lastActive, same clock as now), else "idle". */
export function terminalPose(lastActive, now) {
  return lastActive != null && now - lastActive < TERMINAL_ACTIVE_S ? "type" : "idle";
}
const MAX_PEOPLE = 4096;

// ---------------------------------------------------------------- bodies (shared per body, owned by the People layer)

/**
 * entries: the generated assets/characters/index.js list ({ id, dir, json, atlas }); loadTexture(url, isMask) → Texture.
 * → [{ id, ch, table: { pose: { facing: { pose, facing, spec, frames: [rect] } } }, any: rect, base, mask }]
 * rect = { u0, v0, u1, v1 (atlas uv, flipY), x0, y0, x1, y1 (canvas px) }
 */
export function makeBodies(entries, loadTexture) {
  return (entries ?? []).map((e) => {
    const ch = normalizeCharacter(e.json, { id: e.id });
    const [W, H] = e.atlas.size;
    const rects = new Map();
    for (const [key, r] of Object.entries(e.atlas.frames ?? {})) {
      const [ax, ay, aw, ah] = r.a, [x0, y0, x1, y1] = r.c;
      rects.set(key, { u0: ax / W, u1: (ax + aw) / W, v0: 1 - (ay + ah) / H, v1: 1 - ay / H, x0, y0, x1, y1 });
    }
    const any = rects.values().next().value ?? { u0: 0, u1: 0, v0: 0, v1: 0, x0: 0, y0: 0, x1: 1, y1: 1 };
    const table = {};
    for (const p of new Set([...POSES, ...Object.keys(ch.poses)])) {
      table[p] = {};
      for (const f of FACINGS) {
        const r = resolvePose(ch, p, f), n = r.fallback === 3 ? Math.min(1, r.count) : r.count, frames = [];
        for (let i = 0; i < n; i++) { const rc = rects.get(frameKey(r.pose, r.facing, i)); if (rc) frames.push(rc); }
        if (!frames.length) frames.push(any);
        table[p][f] = { pose: r.pose, facing: r.facing, spec: ch.poses[r.pose] ?? { fps: 8, loop: true, then: null }, frames };
      }
    }
    const base = loadTexture(e.dir + e.atlas.file, false);
    const mask = e.atlas.mask ? loadTexture(e.dir + e.atlas.mask, true) : null;
    return { id: ch.id, ch, table, any, base, mask };
  });
}
/** Browser texture loader for the atlases (mipmapped, linear; masks are data, never colour-converted). */
export function atlasLoader() {
  const T = R(), L = new T.TextureLoader();
  return (url) => {
    const t = L.load(url, undefined, undefined, (e) => console.error(`character atlas failed: ${url}`, e));
    t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
    return t;
  };
}

// ---------------------------------------------------------------- shaders

const STICKER_VS = `
attribute vec3 iPos; attribute vec4 iRect; attribute vec4 iUv; attribute vec2 iMisc;
attribute vec3 iHair; attribute vec3 iCloth; attribute vec3 iBottom;
uniform vec3 uRight; uniform float uK;
varying vec2 vUv; varying vec3 vHair; varying vec3 vCloth; varying vec3 vBottom; varying float vHi;
#include <fog_pars_vertex>
void main() {
  float lat = mix(iRect.x, iRect.z, position.x) * uK * iMisc.x;
  float up = mix(iRect.y, iRect.w, position.y) * uK;
  vec3 wp = iPos + uRight * lat + vec3(0.0, up, 0.0);
  vUv = vec2(mix(iUv.x, iUv.z, position.x), mix(iUv.y, iUv.w, position.y));
  vHair = iHair; vCloth = iCloth; vBottom = iBottom; vHi = iMisc.y;
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const STICKER_FS = `
uniform sampler2D uBase; uniform sampler2D uMask; uniform vec3 uLight;
varying vec2 vUv; varying vec3 vHair; varying vec3 vCloth; varying vec3 vBottom; varying float vHi;
#include <fog_pars_fragment>
void main() {
  vec4 b = texture2D(uBase, vUv);
  if (b.a < 0.5) discard;
  vec3 m = clamp(texture2D(uMask, vUv).rgb, 0.0, 1.0);
  vec3 tint = vec3(max(0.0, 1.0 - m.r - m.g - m.b)) + m.r * vHair + m.g * vCloth + m.b * vBottom;
  vec3 c = b.rgb * tint * uLight;   // vHi (iMisc.y) is reserved; hover / selection show as a ring under the feet
  gl_FragColor = vec4(c, 1.0);
  #include <fog_fragment>
}`;
const SHADOW_VS = `
attribute vec3 iPos; attribute vec4 iShadow;   // rx, rz, alpha, selected
uniform vec3 uRight;
varying vec2 vP; varying vec2 vA;
void main() {
  vec3 fwd = vec3(-uRight.z, 0.0, uRight.x);
  vec2 q = position.xy * 2.0 - 1.0;
  vec3 wp = iPos + uRight * q.x * iShadow.x + fwd * q.y * iShadow.y;
  vP = q; vA = iShadow.zw;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
const SHADOW_FS = `
uniform vec3 uShade; uniform vec3 uRing;
varying vec2 vP; varying vec2 vA;
void main() {
  float r = length(vP);
  if (r > 1.0) discard;
  float a = vA.x * smoothstep(1.0, 0.45, r);
  float ring = vA.y * smoothstep(0.72, 0.84, r) * smoothstep(1.0, 0.9, r);
  gl_FragColor = vec4(mix(uShade, uRing, ring), max(a, ring * 0.85));
}`;
const BUBBLE_VS = `
attribute vec3 iPos; attribute vec2 iCell;   // cell index (of 3), size
uniform vec3 uRight; uniform vec3 uUp;
varying vec2 vUv;
void main() {
  vec2 q = position.xy - vec2(0.5, 0.0);
  vec3 wp = iPos + (uRight * q.x + uUp * q.y) * iCell.y;
  vUv = vec2((iCell.x + position.x) / 3.0, position.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
const BUBBLE_FS = `
uniform sampler2D uTex; uniform vec3 uLight;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uTex, vUv);
  if (c.a < 0.02) discard;
  gl_FragColor = vec4(c.rgb * min(vec3(1.0), uLight * 1.06), c.a);
}`;

/** Bubble art: cell 0 = "！" (amber, approval needed), cell 1 = speech bubble with a green check (done), cell 2 = a gold star (you). */
function bubbleTexture() {
  return ctex(384, 128, (g) => {
    if (!g.beginPath) return;   // node canvas stub
    const cell = (cx, draw) => { g.save(); g.translate(cx, 0); draw(); g.restore(); };
    const round = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
    const bubble = (fill) => {
      // paper edge, outline, fill: a rounded box with a tail pointing down to the head
      for (const [lw, col] of [[14, "#ffffff"], [5, "#2a2230"]]) {
        g.lineJoin = "round"; g.lineWidth = lw; g.strokeStyle = col;
        round(22, 12, 84, 76, 26); g.stroke();
        g.beginPath(); g.moveTo(52, 86); g.lineTo(64, 112); g.lineTo(78, 86); g.stroke();
      }
      g.fillStyle = fill; round(22, 12, 84, 76, 26); g.fill();
      g.beginPath(); g.moveTo(50, 84); g.lineTo(64, 110); g.lineTo(80, 84); g.closePath(); g.fill();
    };
    cell(0, () => {
      bubble("#ffd36e");
      g.fillStyle = "#2a2230"; g.font = "bold 62px 'Hiragino Sans', 'PingFang SC', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText("！", 64, 52);
    });
    cell(128, () => {
      bubble("#fbf7ee");
      g.strokeStyle = "#1c9c8c"; g.lineWidth = 11; g.lineCap = "round"; g.lineJoin = "round";
      g.beginPath(); g.moveTo(44, 50); g.lineTo(58, 64); g.lineTo(86, 34); g.stroke();
    });
    cell(256, () => {
      g.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 19 : 40; g.lineTo(64 + Math.cos(a) * r, 66 + Math.sin(a) * r); }
      g.closePath(); g.lineJoin = "round";
      for (const [lw, col] of [[22, "#ffffff"], [10, "#2a2230"]]) { g.lineWidth = lw; g.strokeStyle = col; g.stroke(); }
      g.fillStyle = "#ffd36e"; g.fill();
    });
  });
}

/** What "you" can wear, one cell each, in the order of HATS. */
const hatTexture = () => ctex(HAT_CELL * HATS.length, HAT_CELL, (g) => {
  if (!g.beginPath) return;   // node canvas stub
  HATS.forEach((h, i) => { g.save(); g.translate(i * HAT_CELL, 0); drawHat(g, h); g.restore(); });
});

let _blackMask = null;
/** 1×1 black mask for bodies without masks (no recolour); shared, never disposed. */
function blackMask() {
  const T = R();
  if (!_blackMask) { _blackMask = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, T.RGBAFormat); _blackMask.needsUpdate = true; }
  return _blackMask;
}
export const isPeopleShared = (x) => !!x && x === _blackMask;

// ---------------------------------------------------------------- instanced layers

const ATTRS = { iPos: 3, iRect: 4, iUv: 4, iMisc: 2, iHair: 3, iCloth: 3, iBottom: 3 };
function quad(T) {
  const g = new T.InstancedBufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = 0;
  return g;
}
function layerGeometry(T, attrs, cap) {
  const g = quad(T), arrays = {};
  for (const [k, n] of Object.entries(attrs)) {
    const a = new T.InstancedBufferAttribute(new Float32Array(cap * n), n);
    a.setUsage(T.DynamicDrawUsage);
    g.setAttribute(k, a); arrays[k] = a;
  }
  return { geometry: g, attrs: arrays, cap };
}

// ---------------------------------------------------------------- People
const put = (a, o, x, y, z, w) => { a[o] = x; a[o + 1] = y; a[o + 2] = z; if (w !== undefined) a[o + 3] = w; };

/**
 * ctx: { scene, weather? } (office ctx). opts: { camera, canvas? (picking), getFloor? () → office floor (elevator
 * doors), bodies: makeBodies(...) result, onClick?(address), dom?: false to skip pointer listeners,
 * pickExtra?(ray) → { address, distance }, pickSign?(ray) → { room, distance },
 * pickThing?(ray) → { thing, distance } (a mod's entry object "mod:<id>", the reception computer "reception"),
 * onThingHover?(thing | null) when the thing under the pointer changes }.
 */
export function createPeople(ctx, { camera, canvas = null, getFloor = () => null, bodies, onClick = null, pickExtra = null, pickSign = null, pickThing = null, onThingHover = null, wander: wanderOn = true } = {}) {
  const T = R();
  if (!bodies?.length) throw new Error("createPeople: no character bodies");
  const group = new T.Group(); group.name = "office-people";
  ctx.scene.add(group);
  const k = PERSON.height / bodies[0].ch.canvas[1];

  // shared uniforms (one object, referenced by every material of the layer)
  const U = {
    uRight: { value: new T.Vector3(1, 0, 0) }, uUp: { value: new T.Vector3(0, 1, 0) }, uK: { value: k },
    uLight: { value: new T.Vector3(...STICKER_LIGHT) },
  };
  const fogU = () => ({ fogColor: { value: new T.Color() }, fogNear: { value: 1 }, fogFar: { value: 2000 }, fogDensity: { value: 0.00025 } });
  const stickerLayer = (b) => {
    const material = new T.ShaderMaterial({
      uniforms: { ...fogU(), uRight: U.uRight, uK: U.uK, uLight: U.uLight, uBase: { value: b.base }, uMask: { value: b.mask ?? blackMask() } },
      vertexShader: STICKER_VS, fragmentShader: STICKER_FS, side: T.DoubleSide, fog: true,
    });
    const L = layerGeometry(T, ATTRS, 16);
    const mesh = new T.Mesh(L.geometry, material);
    mesh.frustumCulled = false; mesh.name = `people:${b.id}`; mesh.raycast = () => {};
    group.add(mesh);
    return { body: b, material, mesh, ...L, n: 0 };
  };
  const layers = bodies.map(stickerLayer);
  let hats = null;                 // what "you" wears: a layer of its own, made when first needed
  const shadowMat = new T.ShaderMaterial({
    uniforms: { uRight: U.uRight, uShade: { value: new T.Color(0x15111f) }, uRing: { value: new T.Color(0xffd36e) } },
    vertexShader: SHADOW_VS, fragmentShader: SHADOW_FS, side: T.DoubleSide, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const shadow = { material: shadowMat, ...layerGeometry(T, { iPos: 3, iShadow: 4 }, 16), n: 0 };
  shadow.mesh = new T.Mesh(shadow.geometry, shadowMat); shadow.mesh.frustumCulled = false; shadow.mesh.name = "people:shadows"; shadow.mesh.raycast = () => {};
  shadow.mesh.renderOrder = 1;
  group.add(shadow.mesh);
  const bubbleTex = bubbleTexture();
  const bubbleMat = new T.ShaderMaterial({
    uniforms: { uRight: U.uRight, uUp: U.uUp, uLight: U.uLight, uTex: { value: bubbleTex } },
    vertexShader: BUBBLE_VS, fragmentShader: BUBBLE_FS, transparent: true, depthWrite: false,
  });
  const bubble = { material: bubbleMat, ...layerGeometry(T, { iPos: 3, iCell: 2 }, 8), n: 0 };
  bubble.mesh = new T.Mesh(bubble.geometry, bubbleMat); bubble.mesh.frustumCulled = false; bubble.mesh.name = "people:bubbles"; bubble.mesh.raycast = () => {};
  bubble.mesh.renderOrder = 4;
  group.add(bubble.mesh);

  /** Grow a layer's instance buffers (new geometry, old one disposed); returns the layer. */
  const ensure = (L, need, attrs) => {
    if (need <= L.cap) return L;
    let cap = L.cap; while (cap < need) cap *= 2;
    cap = Math.min(cap, MAX_PEOPLE);
    const N = layerGeometry(T, attrs, cap);
    L.mesh.geometry = N.geometry; L.geometry.dispose();
    L.geometry = N.geometry; L.attrs = N.attrs; L.cap = cap;
    return L;
  };

  // ---- state
  const recs = new Map();          // address → person record
  const list = [];                 // the same records, for allocation-free per-frame loops
  const all = [...layers, shadow, bubble];
  let plan = null, planKey = null, grid = null, doors = [], idlePts = [], first = true, clock = 0, replaceUntil = -1;
  const taken = new Map();         // idle spot id → address of whoever is there or on the way
  const holds = [], doorOpen = [];      // per door of the plan (its i): how many people need it, whether it is open
  let lastFloor = null, selected = null, opened = new Set(), hovered = null, pickAt = null, cursor = "";
  let sec = null;                  // the secretary's record: not in recs / list, so no count, list or walk knows them
  const secSpot = { kind: "secretary", pos: [0, 0], facing: 0, stand: [0, 0] };
  let me = null;                   // "you": likewise apart from everyone
  const known = (address) => (address === SECRETARY ? sec : recs.get(address)) ?? null;
  const face = { facing: "front", mirror: false };
  const v = { right: new T.Vector3(), toCam: { x: 0, z: 1 }, camR: { x: 1, z: 0 }, hd: { x: 0, z: 1 } };
  const ray = new T.Raycaster(), ndc = new T.Vector2();
  const activeAt = new Map();      // office terminal address → clock of its last output (setActive)

  function makeRec(address, p) {
    const kind = p?.kind === "terminal" || p?.kind === "secretary" ? p.kind : "agent";
    const agentBodies = agentBodiesOf(bodies);
    const bi = bodyIndexFor({ address, kind }, bodies);
    const look = kind === "secretary" ? (bodies[bi].id === SECRETARY_BODY ? OWN_LOOK : STAND_IN_LOOK) : lookFor(address, (agentBodies.length ? agentBodies : bodies).map((b) => b.ch));
    const rnd = mulberry32(hash32("person:" + address));
    return {
      address, name: p?.name ?? null, bi, look, kind,
      hair: hexRgb(look.hair), cloth: hexRgb(look.clothes), bottom: hexRgb(look.bottom),
      state: null, target: null, mode: "here", leaving: false, route: null, seg: 0, doorT: 0, door: -1, missingT: -1,
      x: 0, z: 0, hx: 0, hz: 1,
      pose: null, poseT: 0, phase: rnd() * 2, rnd,
      facing: "front", mirror: false, flipT: FLIP_S, fromFacing: "front", fromMirror: false,
      thinkNext: 0, thinkUntil: -1, cheerUntil: -1, cheerPending: false, cheerMod: 0, removed: false,
      home: null, spot: null, nextWander: Infinity, holdUntil: -1, tripLeft: 0,
      // last drawn billboard, for picking
      px: 0, py: 0, pz: 0, l0: 0, l1: 0, b0: 0, b1: 0, rx: 1, rz: 0, drawn: false,
    };
  }
  const hold = (rec, i) => { if (rec.door < 0 && i >= 0) { rec.door = i; holds[i] = (holds[i] ?? 0) + 1; } };
  const release = (rec) => { if (rec.door >= 0) { holds[rec.door] = Math.max(0, holds[rec.door] - 1); rec.door = -1; } };
  const span = (rec, [a, b]) => a + rec.rnd() * (b - a);
  const freeSpot = (rec) => { if (rec.spot && taken.get(rec.spot.id) === rec.address) taken.delete(rec.spot.id); rec.spot = null; };
  function remove(rec) { activeAt.delete(rec.address); freeSpot(rec); release(rec); rec.removed = true; recs.delete(rec.address); const j = list.indexOf(rec); if (j >= 0) list.splice(j, 1); if (selected === rec.address) selected = null; if (hovered === rec.address) hovered = null; }
  function place(rec, target) { if (target.kind !== "spot") freeSpot(rec); rec.target = target; rec.x = target.pos[0]; rec.z = target.pos[1]; rec.mode = "here"; rec.route = null; rec.leaving = false; release(rec); }
  /** Way out of the spot the person sits / stands at (its lane reversed, to the approach point), else []. */
  const backOut = (rec) => (rec.mode === "here" && rec.target?.kind === "spot" ? [...rec.target.via].reverse().concat([rec.target.approach]) : []);
  /** Path from where the person is to a target: out of a spot first, A* to the target's approach, in along its lane. */
  function pathTo(rec, target) {
    if (!grid) return null;
    const pre = backOut(rec), start = pre.length ? pre[pre.length - 1] : [rec.x, rec.z];
    const mid = findPath(grid, start, target.approach ?? target.pos);
    if (!mid) return null;
    return [[rec.x, rec.z], ...pre, ...mid.slice(1), ...(target.approach ? [...target.via, target.pos] : [])];
  }
  function routeTo(rec, target) {
    const path = pathTo(rec, target);
    if (target.kind !== "spot") freeSpot(rec);
    rec.target = target; rec.leaving = false;
    if (!path) return place(rec, target);
    rec.route = path; rec.seg = 0; rec.mode = "walk";
  }
  /** Idle outing: from the desk, 1–3 spots one after another, then back to the desk. */
  function wander(rec) {
    const atSpot = rec.target?.kind === "spot";
    if (!atSpot) { const [a, b] = PERSON.wander.trip; rec.tripLeft = a + Math.floor(rec.rnd() * (b - a + 1)); }
    if (atSpot && rec.tripLeft <= 0) { routeTo(rec, rec.home); return; }
    const free = idlePts.filter((sp) => !taken.has(sp.id) && sp.id !== rec.spot?.id);
    if (!free.length) { if (atSpot) routeTo(rec, rec.home); else rec.nextWander = clock + span(rec, PERSON.wander.deskStay); return; }
    const sp = free[Math.floor(rec.rnd() * free.length)];
    const target = { kind: "spot", id: sp.id, what: sp.kind, pos: sp.pos, facing: sp.facing, sit: sp.sit, seatY: sp.seatY, approach: sp.approach, via: sp.via };
    freeSpot(rec);
    taken.set(sp.id, rec.address); rec.spot = target; rec.tripLeft--;
    rec.nextWander = Infinity;                 // set on arrival
    routeTo(rec, target);
  }
  const canWander = (rec) => wanderOn && rec.kind !== "terminal" && rec.state === "idle" && rec.home?.kind === "seat" && !rec.leaving && rec.missingT < 0 && rec.address !== selected && !opened.has(rec.address) && clock >= rec.holdUntil;
  function enter(rec, target) {
    rec.target = target;
    const d = doors[hash32("door:" + rec.address) % Math.max(1, doors.length)];
    const path = d && grid ? findPath(grid, d.outside, target.pos) : null;
    if (!path) return place(rec, target);
    rec.route = [d.inside, ...path]; rec.seg = 0; rec.x = d.inside[0]; rec.z = d.inside[1];
    rec.mode = "door"; rec.doorT = 0; hold(rec, d.i);
  }
  function leave(rec) {
    if (rec.mode === "door" || rec.kind === "terminal") return remove(rec);   // still inside the elevator / a terminal: just gone
    const d = doors[hash32("door:" + rec.address) % Math.max(1, doors.length)];
    if (rec.mode === "here" && rec.target?.kind === "seat") {
      // stand up beside the chair (the same spot as for waving), then go
      [rec.x, rec.z] = rec.target.stand;
    }
    const path = d && grid ? pathTo(rec, { pos: d.outside }) : null;
    freeSpot(rec);
    if (!path) return remove(rec);
    rec.route = [...path, d.inside]; rec.seg = 0; rec.mode = "walk"; rec.leaving = true; rec.leaveDoor = d.i;
  }

  /**
   * Show one machine's floor plan with its people (the world's people of that machine). reset: a floor switch —
   * everyone is placed at once. Same addresses keep their sticker; new ones walk in from the elevator (or sit down
   * at once right after a reset / world replace); missing ones walk out after PERSON.leaveGrace.
   */
  function sync(p, people = [], { reset = false } = {}) {
    if (!p) return;
    const pageChanged = !!plan && p.page !== plan.page;
    const floorChanged = !!plan && (p.floor.w !== plan.floor.w || p.floor.d !== plan.floor.d || p.center.x !== plan.center.x || p.center.z !== plan.center.z);
    const key = layoutKey(p);
    if (key !== planKey || !grid) {
      grid = walkGrid(p); doors = p.doors; planKey = key;
      idlePts = idleSpots(p, grid);
      // a new layout moves the spots: whoever was out wandering heads home from where they are
      for (const r of recs.values()) if (r.spot) { freeSpot(r); r.recall = true; }
      taken.clear();
    }
    if (reset || pageChanged) for (const r of [...recs.values()]) remove(r);
    const instant = reset || pageChanged || first || clock < replaceUntil;
    if (floorChanged || !plan) spotSecretary(p);
    if (me && (floorChanged || instant || planKey !== me.planKey)) { me.placed &&= !(floorChanged || instant); me.beside = undefined; me.planKey = planKey; }
    plan = p;
    const ovIx = new Map((p.overflow ?? []).map((a, i) => [String(a), i]));
    const spots = ovIx.size ? waitingSpots(p, ovIx.size, grid) : [];
    const seen = new Set();
    for (const person of people ?? []) {
      if (!person || person.address == null) continue;
      const a = String(person.address), s = p.seats?.[a];
      let target = null;
      if (s) target = { kind: "seat", zone: s.zone, pos: s.pos, facing: s.facing, seatY: s.seatY, stand: s.stand };
      else if (ovIx.has(a) && spots[ovIx.get(a)]) { const sp = spots[ovIx.get(a)]; target = { kind: "wait", pos: sp.pos, facing: sp.facing }; }
      let rec = recs.get(a);
      if (!target) { if (rec) remove(rec); continue; }      // on another page of this floor: not shown
      seen.add(a);
      // same terminal, other role: an agent that exited into its shell (now an office terminal) or a shell that started
      // an agent. The sticker is swapped where it stands: the robot takes the agent's desk (and back), nobody walks.
      const swap = !!rec && rec.kind !== (person.kind === "terminal" ? "terminal" : "agent");
      if (swap) { remove(rec); rec = null; }
      if (!rec) {
        rec = makeRec(a, person); recs.set(a, rec); list.push(rec);
        rec.state = person.state ?? null; rec.home = target;
        rec.nextWander = clock + span(rec, PERSON.wander.firstDelay);
        if (instant || floorChanged || swap || rec.kind === "terminal") place(rec, target); else enter(rec, target);   // terminals never walk
      } else {
        rec.missingT = -1; rec.name = person.name ?? rec.name;
        const home = rec.home ?? rec.target;
        const moved = !home || home.kind !== target.kind || Math.hypot(home.pos[0] - target.pos[0], home.pos[1] - target.pos[1]) > 0.02;
        rec.home = target;
        const away = rec.target?.kind === "spot", state = person.state ?? null;
        if (floorChanged) { rec.recall = false; place(rec, target); }
        else if (rec.leaving) { release(rec); routeTo(rec, target); }          // came back while walking out: turn round
        else if (rec.recall || (away && state !== "idle")) { rec.recall = false; routeTo(rec, target); }   // work (or a new layout) calls a wanderer back
        else if (away) { /* still wandering: only the way home changed */ }
        else if (moved) { if (rec.kind === "terminal") place(rec, target); else if (rec.mode === "door") enter(rec, target); else routeTo(rec, target); }
        else rec.target = target;
        if (state !== rec.state) {
          // a finished turn: done, or working → idle straight (an agent that skips done, or a reply read at once)
          const finished = state === "done" || (state === "idle" && rec.state === "working");
          if (finished && rec.state && !instant && rec.kind !== "terminal") rec.cheerPending = true;
          rec.state = state;
          if (state === "idle") rec.nextWander = clock + span(rec, PERSON.wander.deskStay);
        }
      }
    }
    for (const r of [...recs.values()]) {
      if (seen.has(r.address)) continue;
      if (floorChanged) remove(r);
      else if (!r.leaving && r.missingT < 0) r.missingT = 0;
    }
    first = false;
  }

  // ---------------------------------------------------------------- the secretary
  /** Their place on this plan's floor: they are there at once. */
  function spotSecretary(p) { Object.assign(secSpot, p.secretary); if (sec) settleSecretary(); }
  /** { state, attention: something of theirs waits for the person } | null: gone at once. */
  function setSecretary(spec) {
    if (!spec) { sec = null; if (selected === SECRETARY) selected = null; if (hovered === SECRETARY) hovered = null; return; }
    if (!sec) { sec = makeRec(SECRETARY, { kind: "secretary" }); sec.target = secSpot; }
    sec.state = spec.state ?? null; sec.attention = spec.attention === true;
    settleSecretary();
  }
  const secretaryStands = () => sec.state === "blocked" || sec.attention;
  function settleSecretary() {
    const stand = secretaryStands(), at = stand ? secSpot.stand : secSpot.pos;
    sec.px = sec.x = at[0]; sec.pz = sec.z = at[1]; sec.py = stand ? PERSON.footY : secSpot.seatY;
  }
  function drawSecretary(dt) {
    sec.drawn = false; sec.poseT += dt; sec.flipT += dt;
    const stand = secretaryStands(), dx = Math.sin(secSpot.facing), dz = Math.cos(secSpot.facing);
    setPose(sec, stand ? "wave" : sec.state === "working" ? "sit_type" : "sit_idle");
    // waving: to the viewer, as agents do
    if (stand) drawSticker(sec, sec.x, PERSON.footY, sec.z, v.toCam.x + dx * 0.35, v.toCam.z + dz * 0.35, false, sec.state === "blocked" ? 1 : 0, PERSON.shadowStand[0], PERSON.shadowStand[1]);
    else drawSticker(sec, sec.x, secSpot.seatY, sec.z, dx, dz, true, 0, PERSON.shadowSeat[0], PERSON.shadowSeat[1]);
  }

  // ---------------------------------------------------------------- you
  /** The id of a character of you.js | null: gone at once. Another character takes over where the last one stands. */
  function setYou(id) {
    const ch = characterOfYou(id), bi = ch ? bodies.findIndex((b) => b.id === ch.body) : -1;
    if (bi < 0) { me = null; return; }
    if (me?.character === ch.id) return;
    if (!hats) { hats = stickerLayer({ id: "you-hats", base: hatTexture(), mask: null }); all.push(hats); }
    me ??= Object.assign(makeRec(YOU, null), { kind: "you", placed: false, beside: undefined, planKey: null, greetUntil: -1 });
    Object.assign(me, { character: ch.id, bi, hair: hexRgb(ch.hair), cloth: hexRgb(ch.clothes), hat: HATS.indexOf(ch.hat) });
  }
  /** Where "you" waits: the last of the waiting places, else in front of a door. */
  function ownPlace() {
    const w = waitingSpots(plan, Infinity, grid).pop();
    return w ? { kind: "you", pos: w.pos, facing: w.facing } : { kind: "you", pos: doors[0]?.outside ?? [plan.center.x, plan.center.z], facing: 0 };
  }
  /** A free place beside someone's desk, near them, on nobody's chair or way, and not between them and the camera; null: none. */
  function besideThem(address) {
    const r = known(address), at = address === SECRETARY ? secSpot.pos : (r?.home ?? r?.target)?.pos;
    if (!at) return null;
    const others = [...Object.values(plan.seats ?? {}).flatMap((s) => [s.pos, s.stand]), secSpot.pos, secSpot.stand];
    let best = null, least = Infinity;
    for (const d of [0.9, 1.15, 1.4, 1.75]) for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a), pos = [at[0] + dx * d, at[1] + dz * d];
      if (!isFree(grid, pos[0], pos[1]) || others.some((o) => Math.hypot(o[0] - pos[0], o[1] - pos[1]) < 0.62)) continue;
      const cost = d + Math.max(0, dx * v.toCam.x + dz * v.toCam.z - 0.6) * 2 + Math.hypot(pos[0] - me.x, pos[1] - me.z) * 0.02;
      if (cost < least) { least = cost; best = { kind: "you", pos, facing: Math.atan2(-dx, -dz), visit: true }; }
    }
    return best;
  }
  /** Goes to whoever is selected, else back to its own place; at once when it is new on this floor. */
  function moveYou() {
    me.beside = selected;
    const to = (selected && besideThem(selected)) || ownPlace();
    if (me.placed) routeTo(me, to); else { place(me, to); me.placed = true; }
    me.hurry = me.route ? Math.max(1, pathLength(me.route) / 7) : 1;      // a long way takes no more than about five seconds
  }
  function drawYou(dt) {
    if (me.beside !== selected) moveYou();
    const walking = me.mode === "walk";
    step(me, walking ? dt * me.hurry : dt);
    if (walking && me.mode === "here" && me.target.visit) me.greetUntil = clock + 1.5;
    setPose(me, me.mode === "walk" ? "walk" : clock < me.greetUntil ? "wave" : "idle");
    if (me.mode === "here") { me.hx = Math.sin(me.target.facing); me.hz = Math.cos(me.target.facing); }
    drawSticker(me, me.x, PERSON.footY, me.z, me.hx, me.hz, false, 3, PERSON.shadowStand[0] * 1.25, PERSON.shadowStand[1] * 1.25);
  }

  // ---------------------------------------------------------------- per frame
  function step(rec, dt) {
    if (rec.missingT >= 0 && !rec.leaving) {
      rec.missingT += dt;
      if (rec.missingT >= PERSON.leaveGrace) { rec.missingT = -1; leave(rec); if (rec.removed) return; }
    }
    if (rec.mode === "door") { rec.doorT += dt; if (rec.doorT >= PERSON.doorLead) rec.mode = "walk"; }
    if (rec.mode === "walk") {
      const r = rec.route;
      let move = PERSON.walkSpeed * dt;
      while (move > 0 && rec.seg < r.length - 1) {
        const [nx, nz] = r[rec.seg + 1], dx = nx - rec.x, dz = nz - rec.z, d = Math.hypot(dx, dz);
        if (d > 1e-6) { rec.hx = dx / d; rec.hz = dz / d; }
        if (d <= move) { rec.x = nx; rec.z = nz; move -= d; rec.seg++; } else { rec.x += (dx / d) * move; rec.z += (dz / d) * move; move = 0; }
      }
      if (!rec.leaving && rec.door >= 0 && rec.seg >= 2) release(rec);       // out of the elevator: the door may close
      if (rec.leaving && rec.door < 0) {
        let left = 0, px = rec.x, pz = rec.z;
        for (let i = rec.seg + 1; i < r.length; i++) { left += Math.hypot(r[i][0] - px, r[i][1] - pz); px = r[i][0]; pz = r[i][1]; }
        if (left <= PERSON.doorAhead) hold(rec, rec.leaveDoor);
      }
      if (rec.seg >= r.length - 1) {
        if (rec.leaving) { remove(rec); return; }
        rec.mode = "here"; rec.route = null;
        rec.nextWander = clock + span(rec, rec.target?.kind === "spot" ? PERSON.wander.spotStay : PERSON.wander.deskStay);
      }
    }
    if (rec.mode === "here" && rec.target && clock >= rec.nextWander && canWander(rec)) wander(rec);
    else if (rec.mode === "here" && rec.target?.kind === "spot" && !canWander(rec) && !rec.leaving && rec.home) routeTo(rec, rec.home);
    rec.poseT += dt;
    rec.flipT += dt;
  }
  const setPose = (rec, pose) => { if (rec.pose !== pose) { rec.pose = pose; rec.poseT = pose === "cheer" ? 0 : rec.phase; } };

  /** An office terminal: the robot standing on its stand (stands.js) at the chair spot, facing the desk (no robot art: not drawn). */
  function drawTerminal(rec) {
    if (rec.bi < 0) return;
    const tg = rec.target;
    setPose(rec, terminalPose(activeAt.get(rec.address), clock));
    if (tg) { rec.hx = Math.sin(tg.facing); rec.hz = Math.cos(tg.facing); }
    const y = PERSON.footY + standHeight(rec.address);
    const cx = camera.position.x - rec.x, cz = camera.position.z - rec.z, hd = Math.hypot(cx, cz);
    const lean = terminalLean(ROBOT_BASE_UP_PX * k, hd, camera.position.y - y);
    const x = hd > 1e-3 ? rec.x + (cx / hd) * lean : rec.x, z = hd > 1e-3 ? rec.z + (cz / hd) * lean : rec.z;
    return drawSticker(rec, x, y, z, rec.hx, rec.hz, false, 0, PERSON.shadowStand[0], PERSON.shadowStand[1]);
  }
  function draw(rec) {
    if (rec.kind === "terminal") return drawTerminal(rec);
    const body = bodies[rec.bi];
    if (layers[rec.bi].n >= layers[rec.bi].cap || shadow.n >= shadow.cap) return;   // past MAX_PEOPLE: not drawn
    let x = rec.x, z = rec.z, y = PERSON.footY, seat = false, bub = 0, hx = rec.hx, hz = rec.hz, sx = PERSON.shadowStand[0], sz = PERSON.shadowStand[1];
    if (rec.mode !== "here") setPose(rec, "walk");
    else {
      const tg = rec.target, atSeat = tg.kind === "seat", sitSpot = tg.kind === "spot" && tg.sit, st = rec.state;
      if (rec.cheerPending) { rec.cheerPending = false; const c = body.table.cheer.front; const d = poseDuration({ ...c.spec, loop: false }, c.frames.length, PERSON.cheerHold); rec.cheerUntil = clock + (Number.isFinite(d) ? d : 2); }
      if (st === "working" || st === "blocked") rec.cheerUntil = -1;            // new work or an ask: no more cheering
      // a cheer that is under way plays to its end before the agent sits down (cheerMod: where in the play it was last frame)
      let wrapped = true;
      if (rec.pose === "cheer") { const c = body.table.cheer.front, len = c.frames.length / c.spec.fps; const m = rec.poseT % len; wrapped = m < rec.cheerMod; rec.cheerMod = m; }
      else rec.cheerMod = 0;
      let pose, stand;
      if (st === "blocked") { pose = "wave"; stand = true; bub = 1; }
      else if (st === "done") { bub = 2; pose = "cheer"; stand = true; }        // F5-7: done keeps cheering until the state changes
      else if (atSeat && rec.address === selected && clock < rec.cheerUntil) { pose = "cheer"; stand = true; }   // panel open: a few plays first
      else if (atSeat && rec.pose === "cheer" && !wrapped && st !== "working") { pose = "cheer"; stand = true; }   // finish this play
      else if (st === "working" && atSeat) {
        if (clock >= rec.thinkNext) {
          if (rec.thinkNext > 0) rec.thinkUntil = clock + PERSON.thinkFor;
          const [a, b] = PERSON.thinkEvery; rec.thinkNext = clock + PERSON.thinkFor + a + rec.rnd() * (b - a);
        }
        pose = clock < rec.thinkUntil ? "sit_think" : "sit_type"; stand = false;
      } else { pose = atSeat || sitSpot ? "sit_idle" : "idle"; stand = !(atSeat || sitSpot); }
      setPose(rec, pose);
      const dx = Math.sin(tg.facing), dz = Math.cos(tg.facing);
      if ((atSeat || sitSpot) && !stand) { seat = true; y = tg.seatY; hx = dx; hz = dz; sx = PERSON.shadowSeat[0]; sz = PERSON.shadowSeat[1]; }
      else {
        if (atSeat) [x, z] = tg.stand;
        if (pose === "wave" || pose === "cheer") { hx = v.toCam.x + dx * 0.35; hz = v.toCam.z + dz * 0.35; }   // to the viewer, leaning to the desk side
        else { hx = dx; hz = dz; }
      }
    }
    drawSticker(rec, x, y, z, hx, hz, seat, bub, sx, sz);
  }
  /** One sticker instance + its shadow (+ bubble) at (x, y, z) heading (hx, hz); seat: the seat anchor, else the feet. */
  function drawSticker(rec, x, y, z, hx, hz, seat, bub, sx, sz) {
    const body = bodies[rec.bi], ch = body.ch;
    if (layers[rec.bi].n >= layers[rec.bi].cap || shadow.n >= shadow.cap) return;   // past MAX_PEOPLE: not drawn
    // facing + paper flip
    v.hd.x = hx; v.hd.z = hz;
    facingFor(v.hd, v.camR, v.toCam, rec, 0.12, face);
    if (face.facing !== rec.facing || face.mirror !== rec.mirror) {
      if (rec.flipT >= FLIP_S) { rec.fromFacing = rec.facing; rec.fromMirror = rec.mirror; rec.flipT = 0; }
      rec.facing = face.facing; rec.mirror = face.mirror;
    }
    const showNew = rec.flipT >= FLIP_S * 0.5;
    const facing = showNew ? rec.facing : rec.fromFacing, mirror = showNew ? rec.mirror : rec.fromMirror;
    const width = flipWidth(rec.flipT);
    const entry = body.table[rec.pose]?.[facing] ?? body.table.idle[facing];
    const fr = entry.frames, spec = entry.spec;
    const loop = spec.loop !== false || rec.pose === "cheer";   // cheer is only drawn while done (or held after it): it loops
    const at = frameAt(rec.poseT, spec.fps, fr.length, loop), rc = fr[at];
    const [ax, ay] = seat ? ch.seat : ch.foot;
    // sticker instance
    const L = layers[rec.bi], i = L.n++;
    const A = L.attrs, sgn = (mirror ? -1 : 1) * Math.max(0.02, width);
    put(A.iPos.array, i * 3, x, y, z);
    put(A.iRect.array, i * 4, rc.x0 - ax, ay - rc.y1, rc.x1 - ax, ay - rc.y0);
    put(A.iUv.array, i * 4, rc.u0, rc.v0, rc.u1, rc.v1);
    A.iMisc.array[i * 2] = sgn; A.iMisc.array[i * 2 + 1] = 0;
    A.iHair.array.set(rec.hair, i * 3); A.iCloth.array.set(rec.cloth, i * 3); A.iBottom.array.set(rec.bottom, i * 3);
    // picking box (world): lateral along camera right, up from the anchor
    rec.px = x; rec.py = y; rec.pz = z; rec.rx = v.camR.x; rec.rz = v.camR.z; rec.drawn = true;
    const la = (rc.x0 - ax) * k * sgn, lb = (rc.x1 - ax) * k * sgn;
    rec.l0 = Math.min(la, lb); rec.l1 = Math.max(la, lb); rec.b0 = (ay - rc.y1) * k; rec.b1 = (ay - rc.y0) * k;
    // shadow
    const s = shadow.n++, SA = shadow.attrs;
    put(SA.iPos.array, s * 3, x, 0.03, z);
    put(SA.iShadow.array, s * 4, sx, sz, PERSON.shadowAlpha, rec === me || rec.address === selected ? 1 : rec.address === hovered ? 0.55 : 0);
    if (rec === me) drawWorn(x, y, z, body.id, frameKey(entry.pose, entry.facing, at), ax, ay, sgn);
    // bubble above the head
    if (bub && bubble.n < bubble.cap) {
      const b = bubble.n++, BA = bubble.attrs;
      put(BA.iPos.array, b * 3, x, y + (ay - rc.y0) * k + (rec === me ? 0.36 : 0.06) + 0.025 * Math.sin(clock * 3 + rec.phase * 3), z);
      BA.iCell.array[b * 2] = bub - 1; BA.iCell.array[b * 2 + 1] = PERSON.bubble;
    }
  }

  /** What "you" wears, on the head of the frame just drawn and a little before it. */
  function drawWorn(x, y, z, body, key, ax, ay, sgn) {
    const head = HEADS[body]?.[key];
    if (!head) return;
    const A = hats.attrs, i = hats.n++, s = HAT_SCALE, x0 = head[0] - ax - HAT_AT[0] * s, y1 = ay - head[1] + HAT_AT[1] * s;
    put(A.iPos.array, i * 3, x + v.toCam.x * 0.03, y, z + v.toCam.z * 0.03);
    put(A.iRect.array, i * 4, x0, y1 - HAT_CELL * s, x0 + HAT_CELL * s, y1);
    put(A.iUv.array, i * 4, me.hat / HATS.length, 0, (me.hat + 1) / HATS.length, 1);
    A.iMisc.array[i * 2] = sgn;
  }

  function update(dt) {
    clock += dt;
    // camera on the ground plane: right, and from the scene toward the camera
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    let rx = e[0], rz = e[2], rl = Math.hypot(rx, rz) || 1;
    v.camR.x = rx / rl; v.camR.z = rz / rl;
    let fx = e[8], fz = e[10], fl = Math.hypot(fx, fz) || 1;      // camera +z (backwards) = toward the camera
    v.toCam.x = fx / fl; v.toCam.z = fz / fl;
    U.uRight.value.set(v.camR.x, 0, v.camR.z);
    U.uUp.value.set(e[4], e[5], e[6]);
    const li = ctx.look?.sticker[ctx.weather?.name] ?? STICKER_LIGHT;
    U.uLight.value.set(li[0], li[1], li[2]);

    for (const L of all) L.n = 0;
    // capacity: everyone can be in one body, plus their shadows and bubbles
    const n = recs.size + (sec ? 1 : 0) + (me ? 1 : 0);
    for (const L of layers) ensure(L, n, ATTRS);
    ensure(shadow, n, { iPos: 3, iShadow: 4 }); ensure(bubble, n, { iPos: 3, iCell: 2 });
    for (let j = list.length - 1; j >= 0; j--) { const rec = list[j]; rec.drawn = false; step(rec, dt); if (!rec.removed) draw(rec); }
    if (sec && plan) drawSecretary(dt);
    if (me && plan) drawYou(dt);
    for (const L of all) {
      L.geometry.instanceCount = L.n;
      for (const key in L.attrs) L.attrs[key].needsUpdate = true;
    }
    // elevator doors: open while someone needs them
    const fl2 = getFloor?.();
    if (fl2 !== lastFloor) { lastFloor = fl2; doorOpen.fill(false); }
    for (let i = 0; i < holds.length; i++) {
      const open = holds[i] > 0;
      if (open !== !!doorOpen[i]) { doorOpen[i] = open; fl2?.setDoorOpen?.(i, open); }
    }
    if (pickAt) {
      const h = target(pickAt[0], pickAt[1]);
      pickAt = null; setHover(h?.address ?? null, !!h?.room || !!h?.thing, h?.thing ?? null);   // a space's sign and a thing are clickable too
    }
  }

  // ---------------------------------------------------------------- picking
  /** Address of the person under normalised device coords (x, y ∈ [−1, 1]), nearest first; null if nobody. */
  function pick(nx, ny) { return pickHit(nx, ny)?.address ?? null; }
  /** pickExtra / pickSign answers: { address | room, distance }; a bare id counts as behind every sticker. */
  const hitOf = (v, key) => (v == null ? null : typeof v === "object" ? (v[key] != null ? { [key]: v[key], distance: v.distance ?? Infinity } : null) : { [key]: v, distance: Infinity });
  /** What a click at (nx, ny) lands on: the nearest to the camera of a sticker, someone's computer (pickExtra), a
   *  space's sign (pickSign) and a thing (pickThing: a mod's entry object, the reception computer)
   *  → { address } | { room } | { thing } | null. The reception computer comes before the secretary, who may be in front of it. */
  function target(nx, ny) {
    const p = pickHit(nx, ny), thing = hitOf(pickThing?.(ray), "thing");
    let best = p && !(p.address === SECRETARY && thing?.thing === "reception") ? { address: p.address, distance: p.t } : null;
    for (const h of [hitOf(pickExtra?.(ray), "address"), hitOf(pickSign?.(ray), "room"), thing]) if (h && (!best || h.distance < best.distance)) best = h;
    return best;
  }
  /** { address, t } of the nearest sticker under (nx, ny) (t: distance along the ray), or null; leaves `ray` set. */
  function pickHit(nx, ny) {
    ndc.set(nx, ny);
    ray.setFromCamera(ndc, camera);
    let best = null, bt = Infinity;
    for (const r of recs.values()) { const t = rayAt(r); if (t < bt) { best = r.address; bt = t; } }
    if (sec) { const t = rayAt(sec); if (t < bt) { best = SECRETARY; bt = t; } }
    return best ? { address: best, t: bt } : null;
  }
  /** How far along `ray` this person's sticker (as last drawn) is hit; Infinity: missed. */
  function rayAt(r) {
    if (!r.drawn) return Infinity;
    const o = ray.ray.origin, d = ray.ray.direction;
    // the billboard plane: through the anchor, normal = toward the camera on the ground plane
    const den = d.x * v.toCam.x + d.z * v.toCam.z;
    if (Math.abs(den) < 1e-6) return Infinity;
    const t = ((r.px - o.x) * v.toCam.x + (r.pz - o.z) * v.toCam.z) / den;
    if (t <= 0) return Infinity;
    const hx = o.x + d.x * t - r.px, hy = o.y + d.y * t - r.py, hz = o.z + d.z * t - r.pz;
    const lat = hx * v.camR.x + hz * v.camR.z, inset = (r.l1 - r.l0) * 0.12;
    return lat < r.l0 + inset || lat > r.l1 - inset || hy < r.b0 || hy > r.b1 ? Infinity : t;
  }
  let hoverThing = null;
  function setHover(a, sign = false, thing = null) {
    hovered = a;
    const c = a || sign ? "pointer" : "";
    if (canvas && c !== cursor) { cursor = c; canvas.style.cursor = c; }
    if (thing !== hoverThing) { hoverThing = thing; onThingHover?.(thing); }
  }
  const toNdc = (ev) => { const b = canvas.getBoundingClientRect(); return [((ev.clientX - b.left) / b.width) * 2 - 1, -((ev.clientY - b.top) / b.height) * 2 + 1]; };
  let down = null;
  const onMove = (ev) => { pickAt = toNdc(ev); };
  const onLeave = () => { pickAt = null; setHover(null); };
  const onDown = (ev) => { if (ev.button === 0) down = [ev.clientX, ev.clientY]; };
  const onUp = (ev) => {
    if (!down || ev.button !== 0) return;
    const moved = Math.hypot(ev.clientX - down[0], ev.clientY - down[1]); down = null;
    if (moved > 5) return;                                       // an orbit drag, not a click
    const [x, y] = toNdc(ev), h = target(x, y);                  // whichever is nearest the camera: sticker, computer, sign
    if (h?.address) { api.emitClick(h.address); return; }
    const room = h?.room ?? null, thing = h?.thing ?? null;
    if ((room || thing) && typeof window !== "undefined" && window.dispatchEvent && typeof CustomEvent === "function") {
      if (room) window.dispatchEvent(new CustomEvent("sign-click", { detail: { room, x: ev.clientX, y: ev.clientY } }));
      else window.dispatchEvent(new CustomEvent("thing-click", { detail: { thing, x: ev.clientX, y: ev.clientY } }));   // "mod:<id>" | "reception"
    }
  };
  if (canvas?.addEventListener) {
    canvas.addEventListener("pointermove", onMove); canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointerdown", onDown); canvas.addEventListener("pointerup", onUp);
  }

  const api = {
    group, bodies, layers, shadow, bubble, k,
    get records() { return recs; },
    get count() { return recs.size; },
    get plan() { return plan; },
    get grid() { return grid; },
    get selected() { return selected; },
    sync, update, pick, target, setSecretary, setYou,
    /** Next full world (a reconnect / backend restart): people arriving within PERSON.replaceGrace sit down at once. */
    expectReplace() { replaceUntil = clock + PERSON.replaceGrace; },
    /** An office terminal printed output just now: its robot types for TERMINAL_ACTIVE_S (no robot art: nothing shows). */
    setActive(address, on = true) {
      if (address == null) return;
      if (on === false) activeAt.delete(String(address)); else activeAt.set(String(address), clock);
    },
    /** Whose drawer is open (not folded, focused or not): they stay at their desk; one out wandering heads back. */
    setOpen(addresses) {
      const was = opened;
      opened = new Set([...(addresses ?? [])].map(String));
      for (const a of opened) {
        const r = recs.get(a);
        if (!was.has(a) && r?.home && !r.leaving && r.target?.kind === "spot") routeTo(r, r.home);
      }
    },
    select(address) { selected = address != null && known(String(address)) ? String(address) : null; return selected; },
    /** Call a (wandering) agent back to their desk; they stay there for PERSON.wander.summonHold s. → false if unknown. */
    summon(address) {
      const r = recs.get(String(address));
      if (!r) return false;
      r.holdUntil = clock + PERSON.wander.summonHold;
      if (r.home && !r.leaving && r.target !== r.home) routeTo(r, r.home);
      return true;
    },
    /** Idle people at the idle spots at once, seats first (pictures of a theme: --idle spots); they stay there. */
    placeAtSpots() {
      const free = idlePts.filter((sp) => !taken.has(sp.id)).sort((a, b) => Number(b.sit) - Number(a.sit));
      for (const r of list) if (free.length && canWander(r) && r.target?.kind === "seat") {
        const sp = free.shift(), target = { kind: "spot", id: sp.id, what: sp.kind, pos: sp.pos, facing: sp.facing, sit: sp.sit, seatY: sp.seatY, approach: sp.approach, via: sp.via };
        taken.set(sp.id, r.address); r.spot = target; place(r, target); r.nextWander = Infinity;
      }
    },
    /** People on this floor whose desk is in a zone (walking out included): a closed space waits for this to be 0. */
    inZone(zoneId) { let n = 0; for (const r of recs.values()) if (!r.removed && r.home?.zone === zoneId) n++; return n; },
    /** Where each wanderer is (tests, debug): address → spot kind | null. */
    get wandering() { const o = {}; for (const r of recs.values()) if (r.target?.kind === "spot") o[r.address] = r.target.what; return o; },
    get spots() { return idlePts; },
    /** "You": { character, x, z, mode, beside } | null (tests, debug). */
    get you() { return me && { character: me.character, x: me.x, z: me.z, mode: me.mode, beside: me.beside ?? null }; },
    /** Everyone drawn in the last frame, with the world point just above their head: [{ address, x, y, z }] (Space name tags). */
    heads() {
      const out = [];
      for (const r of recs.values()) if (r.drawn && !r.removed) out.push({ address: r.address, x: r.px, y: r.py + r.b1, z: r.pz });
      return out;
    },
    /** The secretary's, as in heads(), which leaves them out: { address: SECRETARY, x, y, z } | null (not drawn). */
    secretaryHead() { return sec?.drawn ? { address: SECRETARY, x: sec.px, y: sec.py + sec.b1, z: sec.pz } : null; },
    /** World position of a person's anchor (feet, or the seat while sitting), for F6 panels; kind: "agent" | "terminal" | "secretary". */
    where(address) { const r = plan && known(String(address)); return r ? { x: r.px, y: r.py, z: r.pz, mode: r.mode, target: r.target, kind: r.kind, pose: r.pose } : null; },
    /** The four world corners of a person's sticker as last drawn (its frame's alpha bounds in the billboard plane), for
     *  the tour's outline box; a terminal's reach down over its stand to the floor. null when not drawn. */
    outline(address) {
      const r = known(String(address));
      if (!r?.drawn) return null;
      const lo = r.kind === "terminal" ? Math.min(r.b0, -r.py) : r.b0, out = [];
      for (const l of [r.l0, r.l1]) for (const b of [lo, r.b1]) out.push({ x: r.px + r.rx * l, y: r.py + b, z: r.pz + r.rz * l });
      return out;
    },
    /** "person-click": a DOM CustomEvent on window ({ detail: { address, name } }) plus the onClick option. */
    emitClick(address) {
      const r = recs.get(address);
      const detail = { address, name: r?.name ?? null };
      onClick?.(address, detail);
      if (typeof window !== "undefined" && window.dispatchEvent && typeof CustomEvent === "function") window.dispatchEvent(new CustomEvent("person-click", { detail }));
    },
    dispose() {
      if (canvas?.removeEventListener) {
        canvas.removeEventListener("pointermove", onMove); canvas.removeEventListener("pointerleave", onLeave);
        canvas.removeEventListener("pointerdown", onDown); canvas.removeEventListener("pointerup", onUp);
        if (cursor) canvas.style.cursor = "";
      }
      for (const r of [...recs.values()]) remove(r);
      setSecretary(null); setYou(null);
      for (let i = 0; i < holds.length; i++) if (doorOpen[i]) lastFloor?.setDoorOpen?.(i, false);
      ctx.scene.remove(group);
      for (const L of all) { L.geometry.dispose(); L.material.dispose(); }
      bubbleTex.dispose(); hats?.body.base.dispose();
      for (const b of bodies) { b.base?.dispose(); b.mask?.dispose(); }
    },
  };
  return api;
}
