// F5 · Paper-sticker characters: the pure part (no THREE, no DOM). Reads both character.json schemas,
// resolves poses with the fallback rules, times stop-motion frames, picks a stable look per address and the
// front/back + mirror facing from heading vs camera. scene/people.js draws; scripts/sync-characters.mjs packs.
//
// Two schemas are accepted (docs/art/paper-characters-brief.md and the Codex build in art/characters/):
//   brief:  { masks: true, palettes: { hair: [...], top: [...], bottom: [...] } }   → masks "<frame>_mask.png", R/G/B
//   codex:  { recolor: { mask: "masks/{pose}_{facing}_{frame:02}.png", channels: { r: "hair", g: "clothes" } },
//             palettes: [{ id, name, hair, clothes }] }                              → named combos, R/G only
// Fallback for a missing pose or facing: the same pose in the other facing → idle (same facing, then the other)
// → the first frame of the first pose that has any.
import { hash32 } from "./layout.js";

export const FACINGS = Object.freeze(["front", "back"]);
export const FRAME_PATTERN = "{pose}_{facing}_{frame:02}.png";
export const FLIP_S = 0.15;            // "paper flip" on a facing change: width 1 → 0 → 1
const ROLE = { hair: "hair", clothes: "clothes", top: "clothes", jacket: "clothes", coat: "clothes", bottom: "bottom", pants: "bottom", skirt: "bottom" };
const CH = ["r", "g", "b"];

const num = (v, d) => (Number.isFinite(+v) && +v > 0 ? +v : d);
const pair = (v, d) => (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) ? [v[0], v[1]] : d);

/** Format "{pose}_{facing}_{frame:02}.png" (frame is 1-based in file names; {frame} without width also works). */
export function formatFrame(pattern, pose, facing, frame) {
  return String(pattern).replace(/\{(pose|facing|frame)(?::(\d+))?\}/g, (_, k, w) => {
    if (k === "pose") return pose;
    if (k === "facing") return facing;
    return w ? String(frame).padStart(+w, "0") : String(frame);
  });
}

/**
 * Canonical character from either schema:
 * { id, name, canvas, foot, seat, frame (pattern), poses: { name: { fps, loop, then, frames: { front, back } } },
 *   mask: null | { pattern, channels: { hair?: "r"|"g"|"b", clothes?, bottom? } },
 *   palettes: { combos: [{ id, name, hair, clothes, bottom }] } | { channels: { hair: [], clothes: [], bottom: [] } } }
 */
export function normalizeCharacter(json, { id } = {}) {
  const j = json ?? {};
  const poses = {};
  for (const [name, p] of Object.entries(j.poses ?? {})) {
    if (!p || typeof p !== "object") continue;
    const frames = {};
    for (const f of FACINGS) frames[f] = Math.max(0, Math.floor(Number(p[f] ?? p.frames?.[f] ?? 0)) || 0);
    poses[name] = { fps: num(p.fps, 8), loop: p.loop !== false, then: typeof p.then === "string" ? p.then : null, frames };
  }
  // masks: codex recolor block, or the brief's masks: true (R hair, G top, B bottom)
  let mask = null;
  if (j.recolor && typeof j.recolor === "object" && j.recolor.mask) {
    const channels = {};
    for (const [c, role] of Object.entries(j.recolor.channels ?? {})) {
      const r = ROLE[String(role).toLowerCase()], k = String(c).toLowerCase();
      if (r && CH.includes(k)) channels[r] = k;
    }
    mask = { pattern: String(j.recolor.mask), channels };
  } else if (j.masks === true) {
    mask = { pattern: "{pose}_{facing}_{frame:02}_mask.png", channels: { hair: "r", clothes: "g", bottom: "b" } };
  } else if (typeof j.masks === "string") {
    mask = { pattern: j.masks, channels: { hair: "r", clothes: "g", bottom: "b" } };
  }
  // palettes: a list of named combos (codex), or one list per channel (brief)
  let palettes;
  if (Array.isArray(j.palettes)) {
    palettes = { combos: j.palettes.filter((c) => c && typeof c === "object").map((c, i) => ({
      id: String(c.id ?? i), name: String(c.name ?? c.id ?? i),
      hair: c.hair ?? null, clothes: c.clothes ?? c.top ?? c.jacket ?? null, bottom: c.bottom ?? null,
    })) };
  } else {
    const p = j.palettes ?? {}, list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
    palettes = { channels: { hair: list(p.hair), clothes: list(p.clothes ?? p.top), bottom: list(p.bottom) } };
  }
  return {
    id: String(j.id ?? id ?? "character"), name: String(j.name ?? j.id ?? id ?? "character"),
    canvas: pair(j.canvas, [512, 768]), foot: pair(j.foot, [256, 740]), seat: pair(j.seat, [256, 520]),
    frame: typeof j.frame === "string" ? j.frame : FRAME_PATTERN, poses, mask, palettes,
  };
}

/** Every frame of a canonical character: [{ key, pose, facing, index (0-based), file, mask }]. */
export function frameList(ch) {
  const out = [];
  for (const [pose, p] of Object.entries(ch.poses)) for (const facing of FACINGS) for (let i = 0; i < p.frames[facing]; i++) {
    out.push({ key: frameKey(pose, facing, i), pose, facing, index: i,
      file: formatFrame(ch.frame, pose, facing, i + 1), mask: ch.mask ? formatFrame(ch.mask.pattern, pose, facing, i + 1) : null });
  }
  return out;
}
export const frameKey = (pose, facing, i) => `${pose}_${facing}_${String(i + 1).padStart(2, "0")}`;

const other = (f) => (f === "front" ? "back" : "front");
/**
 * Which frames to show for (pose, facing): { pose, facing, count, fallback: 0 exact | 1 other facing | 2 idle | 3 first frame }.
 * count 0 only when the character has no frame at all.
 */
export function resolvePose(ch, pose, facing) {
  const has = (p, f) => (ch.poses[p]?.frames?.[f] ?? 0) > 0;
  if (has(pose, facing)) return { pose, facing, count: ch.poses[pose].frames[facing], fallback: 0 };
  if (has(pose, other(facing))) return { pose, facing: other(facing), count: ch.poses[pose].frames[other(facing)], fallback: 1 };
  if (has("idle", facing)) return { pose: "idle", facing, count: ch.poses.idle.frames[facing], fallback: 2 };
  if (has("idle", other(facing))) return { pose: "idle", facing: other(facing), count: ch.poses.idle.frames[other(facing)], fallback: 2 };
  for (const [p, s] of Object.entries(ch.poses)) for (const f of FACINGS) if (s.frames[f] > 0) return { pose: p, facing: f, count: 1, fallback: 3 };
  return { pose, facing, count: 0, fallback: 3 };
}

/**
 * Stop-motion: the frame index shown t seconds into a pose (no interpolation). Looping poses wrap; a non-looping
 * pose plays `repeat` times and then holds its last frame (poseDuration says when it ended). Returns a number, so
 * the per-frame path allocates nothing.
 */
export function frameAt(t, fps, count, loop = true, repeat = 1) {
  if (count <= 0) return 0;
  const i = Math.floor(Math.max(0, t) * fps + 1e-9);
  if (loop) return i % count;
  return i >= count * repeat ? count - 1 : i % count;
}
/** Seconds a non-looping pose lasts (repeat plays); Infinity for loops. */
export const poseDuration = (spec, count, repeat = 1) => (spec?.loop === false && count > 0 ? (count * repeat) / spec.fps : Infinity);

/**
 * The frame to draw t seconds after `pose` started, following the pose's `then` once a non-looping pose ends
 * (cheer → sit_idle). → { pose, facing, index, key, fallback }
 */
export function poseFrame(ch, pose, facing, t, { repeat = 1 } = {}) {
  let r = resolvePose(ch, pose, facing), spec = ch.poses[r.pose], tt = t;
  for (let hop = 0; hop < 4 && spec && spec.loop === false && spec.then; hop++) {
    const d = poseDuration(spec, r.count, r.pose === pose ? repeat : 1);
    if (tt < d) break;
    tt -= d;
    r = resolvePose(ch, spec.then, facing); spec = ch.poses[r.pose];
  }
  const f = frameAt(tt, spec?.fps ?? 8, r.count, spec?.loop !== false, r.pose === pose ? repeat : 1);
  const index = r.fallback === 3 ? 0 : f;
  return { pose: r.pose, facing: r.facing, index, key: frameKey(r.pose, r.facing, index), fallback: r.fallback };
}

/**
 * Front/back + mirror from the walking/looking heading vs the camera (both on the ground plane, {x, z}).
 * toCam: from the person toward the camera; camRight: the camera's right. The art faces screen-right (front: toward
 * the viewer, back: away), so heading toward the camera → front, heading to screen-left → mirrored.
 * A small dead zone keeps the previous choice when the heading is almost edge-on (no flip flicker).
 */
export function facingFor(heading, camRight, toCam, prev = null, eps = 0.12, out = {}) {
  const hl = Math.hypot(heading.x, heading.z) || 1, hx = heading.x / hl, hz = heading.z / hl;
  const d = hx * toCam.x + hz * toCam.z, r = hx * camRight.x + hz * camRight.z;
  const pf = prev?.facing ?? "front", pm = prev?.mirror ?? false;
  out.facing = d > eps ? "front" : d < -eps ? "back" : pf;
  out.mirror = r < -eps ? true : r > eps ? false : pm;
  return out;
}
/** Width factor of a paper flip t seconds in (1 → 0 → 1 over dur; 1 once done). */
export const flipWidth = (t, dur = FLIP_S) => (t >= dur ? 1 : Math.abs(1 - 2 * Math.max(0, t) / dur));
/** Width factor during a paper flip, t seconds after it started (1 → 0 → 1 over FLIP_S); showNew: past the edge-on moment. */
export function flipAt(t, dur = FLIP_S) {
  if (t >= dur) return { width: 1, showNew: true, done: true };
  const k = Math.max(0, t) / dur;
  return { width: Math.abs(1 - 2 * k), showNew: k >= 0.5, done: false };
}

/**
 * Stable look per address: a body (male / female …) and a palette, each from its own hash of the address.
 * bodies: canonical characters. → { body: id, palette: id | null, hair, clothes, bottom } (hex strings or null)
 */
export function lookFor(address, bodies) {
  if (!bodies?.length) return null;
  const a = String(address ?? "");
  const ch = bodies[hash32("body:" + a) % bodies.length];
  const P = ch.palettes ?? {};
  if (P.combos?.length) {
    const c = P.combos[hash32("look:" + a) % P.combos.length];
    return { body: ch.id, palette: c.id, hair: c.hair, clothes: c.clothes, bottom: c.bottom ?? null };
  }
  const pick = (k) => { const l = P.channels?.[k] ?? []; return l.length ? l[hash32(`${k}:${a}`) % l.length] : null; };
  return { body: ch.id, palette: null, hair: pick("hair"), clothes: pick("clothes"), bottom: pick("bottom") };
}

/** "#rrggbb" → [r, g, b] in 0..1 (null / invalid → white, i.e. no tint). */
export function hexRgb(h) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(h ?? ""));
  if (!m) return [1, 1, 1];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
