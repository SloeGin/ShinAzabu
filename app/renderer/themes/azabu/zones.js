/* =====================================================================
   Shin Azabu · Workstation pods (F4) — one set of back-to-back workstations per space (Prompt v4, era style pack = modern)
   ---------------------------------------------------------------------
   buildZones(ctx, plan, { detail }) builds every zone of one machine's floor from layout.js plan():
   rug in the space colour (striped border), 2…n desks facing each other in two rows with a felt divider,
   monitor + laptop + keyboard + desk lamp + mug, papers, books, bottle, pen cup (seeded per desk), office chairs,
   pedestals, an acrylic sign with the space name at the pod's +along end, a snake plant and a low cabinet.
   The layer is one group ("office-zones"), a sibling of the frozen floor group; F5 seats people with seatAnchor().

   Deviations (Prompt v4 §2.6; format "old → new, reason". F2-*, F3-* are at the top of office.js / floor.js and still apply):
   F4-1. original design "2–4 desks back to back per space" → starts at 2, grows in pairs with headcount (from the 5th person each row gets one more column; a pod is capped at the number of columns
         the longest aisle of the largest floor can hold, anyone beyond that is recorded in plan.overflow). Reason: the number of agents in a space is not fixed.
   F4-2. §5 "everything inside the 20×20 base" → floor size is decided by plan(): 20×20 → 24×22 → 28×24 → 32×26 → 36×28 → 40×30 (cap),
         grow one step first when things do not fit; at the cap workstations are compressed (desk 1.2×0.7 → 1.0×0.6, chair zone 0.8 → 0.7, aisle 0.9 → 0.75 = §13 minimum),
         and if it still does not fit, paginate (plan.pages). Reason: the person wants the office size to follow the number of spaces (2026-12-04). Shrinking has hysteresis:
         shrink only when two levels smaller would fit, and only down to one level above what is needed.
   F4-3. §11 "shop, indoor lighting" on/off cycle (on 22–40 s, off 7–12 s) → desk lamps switch with whether the seat is occupied (same 2.2 s smoothstep,
         fully steady while lit), all lamps of an offline space are off. Reason: whoever sits there turns the lamp on (a timed event in the original design: switch on the computer and light the screen when work starts).
   F4-4. §7 "signs use MeshBasicMaterial" → the acrylic sign uses a toon material + 0.35 emissive map (the same canvas). Reason: it is printed acrylic,
         not a light box; pure MeshBasic glows as a whole block at night like a light box, while a toon material's back-lit side makes the text hard to read.
   F4-5. §7 outline "add a sub-mesh shell to every major body" → for repeated workstation parts (desktop, divider, chair, monitor, low cabinet, sign base) the shell is a set of
         parallel InstancedMesh (same matrices, size +2t each, #15111f BackSide). Reason: one mesh per item for dozens of desks would eat the frame budget; the look rules are unchanged.

   [Floor plan table] (plan decides positions; below are the local dimensions of one pod, local x = along the aisle (sign at the +x end), local z = lateral)
   POD.normal  desk 1.2 × 0.7 h .74; two rows back to back, divider between them h .74–1.08; chair center .42 from the desk edge, chair zone 0.8; rug outer edge 0.15;
               sign segment 0.5; length = 0.3 + 0.5 + columns × 1.2; width = 2 × (0.7 + 0.8) + 0.3 = 3.3; height ≤ 1.29 (top of monitor).
   POD.compact desk 1.0 × 0.6, chair zone 0.7, outer edge 0.1, sign 0.45, aisle 0.75, width 2.8.
   Aisles: 0.9 between pods in the same lane and between lanes (compressed 0.75); lanes lie inside floorplan zoneRects (≥ 0.3 from the collaboration area,
   0.9 from the facility strips' main aisle). Each chair lane is open at both ends, the −x end (away from the sign) is always left empty: plan.seats[*].approach is there.
   Desk items (desk local, the person sits on the −z side): monitor x ±.28 z .175–.27; keyboard x −.24….14 z −.235…−.105; laptop x .2–.52
   z −.13….09; lamp base (−.48, .18) r .07, shade (−.48, 1.01–1.13, −.02); mug (−.38, −.22); book x −.53…−.37 z −.15….05;
   papers x .28–.48 z .12–.32; water bottle (.53, −.25); pen holder (−.2, .28); low cabinet x .13–.53 (under the desk). Sign: base .68 × .18,
   panel .7 × .5 at y .55–1.05; snake plant at the +x end, row1 chair-lane mouth (r .16, h ≤ .55), low cabinet at the +x end, row0 chair-lane mouth.

   [Light budget table] new PointLights on this floor: 0 (floor 5 + workstations 0 = 5 ≤ 12). One desk lamp per desk = bulb (MeshBasic, one material per lamp)
   + glow Sprite (0xffd9a0, .7, opacity .6) + desktop light pool (.36 × .3, .3, height = desktop .74 + outline .014 + .015),
   registered in LightRegistry as one group (type "shop, indoor lighting" cycle:false); the daylight factor is applied uniformly by setDaylight.
   Each pod also has one rug warm light pool (rug inset 0.1, .2, height = rug top .016 + .015), lit while someone is seated, registered separately.

   [Motion and sound list]
   - Monitor: idle = screen off; working = code scrolling (3 shared code textures, each scrolling up at .035–.05 / s, assigned by address hash);
     blocked = "承認待ち" dialog + amber "!"; done = green "完了 ✓". All textures are shared and cached; changing state only swaps the material.
   - Laptop: someone sits → opens with a 0.6 s ease in and out (lid rotates 1.85 rad) and the screen lights (color follows state); person leaves → closes, chair and computer stay in place.
   - Desk lamp: fades on / off over 2.2 s as the seat is occupied / vacated (F4-3). Offline space: the whole group desaturates and darkens, lamps off, screens off, sign reads "オフライン".
   - Floor switch (floors.js): 0.22 s fade out → rebuild that machine's floor and workstations → 0.32 s fade in. Sound: none.

   [Self-check (§13)]
   - Range: each pod's rug outer edge = the plan's zone.rect, inside zoneRects (covered by tests: all desks, chairs, rugs and signs are inside the floor and zoneRects).
   - No overlap: pods never intersect each other and are spaced ≥ the aisle; desk items never intersect (table above); chairs stay in the chair lane; signs and plants do not occupy the −x end of the chair lane.
   - Aisles: 0.9 between pods (compressed 0.75 = §13 minimum); every seat is reachable on foot from the elevator (tests verify with a 0.1 grid flood fill).
   - Light pools sit .015 above the desktop outline; screen plane ≥ .004 from the monitor body outline (screen .031 in front of the body, outline .012).
   - Point-light count: 0 added (covered by tests: pointCount is unchanged before and after building workstations). No lantern strings, no fireworks; leaf shapes use real outlines from plants.js.
   - No overexposure: screen color ≤ 0xc8d0da, rug and rug edge toned down (palette rug column, edge 0xa89a82), desktop 0xae9270, sign base translucent frosted (no whole-area whiteout in clear-day screenshots).
   - Performance: repeated parts are instanced per pod (≤ 12 InstancedMesh per pod, shared geometry and materials), static matrices; snake plants on pods stay out of the shadow pass.
   - Rebuild (fix round 1): one sub-group "zone:<id>" per pod, only pods whose zoneKey changed are rebuilt and fully disposed; online/offline is state (instance colors dim in place),
     setState returns immediately when people state is unchanged.
   ===================================================================== */

import { standFor, standMesh, isStandShared } from "../../scene/stands.js";
import { toon, toonMat, outlineMaterial, ctex, glowSprite, lightPool, FONT_SANS, mulberry32, isSharedMaterial, isSharedTexture } from "../../scene/style.js";
import * as plants from "../shared/plants.js";
import { hash32 } from "../../hash.js";
import { CHAIR_SEAT_Y } from "./places.js";
import { createTables } from "./tables.js";

const R = () => globalThis.THREE;
const PI = Math.PI;
export const ZONE_EMISSIVE = 0x3a2412;      // §9 indoor warm glow (the floor's INTERIOR_EMISSIVE)
export const SEAT_Y = CHAIR_SEAT_Y;                 // top of a chair seat: where a sticker person sits
const DESK_H = 0.74;
const LID_OPEN = 1.85, LID_T = 0.6;
const C = {
  deskTop: 0xae9270, leg: 0x3a4053, pedestal: 0xb4ac9e, monitor: 0x2e3242, keyboard: 0x3a4053, laptop: 0xc8ccd6,
  lid: 0xb8bcc8, metal: 0x9aa0ad, charcoal: 0x2e3242, caster: 0x1c1c26, rugBorder: 0xa89a82, signBase: 0x6a5444,
  acrylic: 0xbfe3e0, lampShade: 0xe6e1d7, bulb: 0xfff1d6, cabinet: 0xa88a66,
};
const MUGS = [0xffffff, 0xff8f3a, 0x3a68d4, 0x1c9c8c, 0xffd36e, 0xff8a8a, 0x2e3242];
const BOOKS = [0xc4513a, 0x3a68d4, 0x1c9c8c, 0xd8a23a, 0x6a5444, 0xe6e1d7, 0x7a8aa8, 0x8a6a8e, 0x2e3242];
const BAGS = [0x3a4053, 0x6a5444, 0x2f7a78, 0x8a4a3a, 0x4a4f62];

// ---------------------------------------------------------------- shared screen materials (cached, never disposed)
let SCR = null;
function drawCode(g, w, h) {
  g.fillStyle = "#1b2133"; g.fillRect(0, 0, w, h);
  const rnd = mulberry32(0xc0de), cols = ["#7fd1ff", "#ffd36e", "#9be38f", "#f6a5ff", "#ff9f5a", "#c8d0da", "#c8d0da", "#8f9bb3"];
  let indent = 0;
  for (let y = 6; y < h - 4; y += 9) {
    if (rnd() < 0.12) { indent = Math.max(0, indent - 1); continue; }
    if (rnd() < 0.22) indent = Math.min(4, indent + 1);
    let x = 8 + indent * 14;
    const n = 1 + Math.floor(rnd() * 5);
    for (let k = 0; k < n && x < w - 12; k++) {
      const len = 10 + Math.floor(rnd() * 46);
      g.fillStyle = cols[Math.floor(rnd() * cols.length)];
      g.fillRect(x, y, Math.min(len, w - 8 - x), 5);
      x += len + 6;
    }
  }
  g.fillStyle = "#2a3148"; g.fillRect(0, 0, 5, h);                     // gutter
}
function drawBlocked(g, w, h) {
  g.fillStyle = "#232a40"; g.fillRect(0, 0, w, h);
  g.fillStyle = "#e8e0cf"; g.fillRect(34, 26, w - 68, h - 52);
  g.fillStyle = "#ff9f5a"; g.fillRect(34, 26, w - 68, 22);
  g.fillStyle = "#2e3242"; g.font = `bold 15px ${FONT_SANS}`; g.fillText("承認待ち", 50, 76);
  g.fillStyle = "#8f9bb3"; g.fillRect(50, 86, 120, 6); g.fillRect(50, 98, 90, 6);
  g.fillStyle = "#3a68d4"; g.fillRect(w - 150, h - 58, 48, 20); g.fillStyle = "#c8ccd6"; g.fillRect(w - 96, h - 58, 48, 20);
  g.fillStyle = "#ff9f5a"; g.beginPath(); g.arc(w - 70, 66, 22, 0, PI * 2); g.fill();
  g.fillStyle = "#2e3242"; g.font = `900 30px ${FONT_SANS}`; g.textAlign = "center"; g.fillText("!", w - 70, 77);
}
function drawDone(g, w, h) {
  g.fillStyle = "#1d3832"; g.fillRect(0, 0, w, h);
  g.fillStyle = "#5fd0b8"; g.beginPath(); g.arc(w / 2, h / 2 - 12, 34, 0, PI * 2); g.fill();
  g.strokeStyle = "#1d3832"; g.lineWidth = 9; g.lineCap = "round"; g.lineJoin = "round";
  g.beginPath(); g.moveTo(w / 2 - 16, h / 2 - 12); g.lineTo(w / 2 - 3, h / 2 + 2); g.lineTo(w / 2 + 18, h / 2 - 26); g.stroke();
  g.fillStyle = "#c8d0da"; g.font = `bold 16px ${FONT_SANS}`; g.textAlign = "center"; g.fillText("完了", w / 2, h - 22);
}
/** An assigned seat whose agent is idle: a still desktop (wallpaper, dock, a clock) — a vacant desk's monitor stays off. */
function drawDesktop(g, w, h) {
  const bg = g.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, "#2d4a6e"); bg.addColorStop(0.55, "#4a5f8a"); bg.addColorStop(1, "#8a6a8e");
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = "rgba(255,255,255,0.10)";                                   // soft hills
  g.beginPath(); g.moveTo(0, h * 0.72); g.quadraticCurveTo(w * 0.3, h * 0.5, w * 0.62, h * 0.7); g.quadraticCurveTo(w * 0.85, h * 0.82, w, h * 0.66); g.lineTo(w, h); g.lineTo(0, h); g.fill();
  g.fillStyle = "rgba(20,24,36,0.55)"; g.fillRect(0, 0, w, 12);              // menu bar
  g.fillStyle = "#e8e0cf"; g.font = `bold 9px ${FONT_SANS}`; g.textAlign = "right"; g.fillText("10:42", w - 8, 9);
  g.fillStyle = "rgba(232,224,207,0.92)"; g.font = `700 30px ${FONT_SANS}`; g.textAlign = "left"; g.fillText("10:42", 18, 56);
  g.fillStyle = "rgba(20,24,36,0.45)"; g.fillRect(w / 2 - 66, h - 26, 132, 18);   // dock
  ["#ff9f5a", "#7fd1ff", "#9be38f", "#ffd36e", "#f6a5ff"].forEach((c, i) => { g.fillStyle = c; g.fillRect(w / 2 - 58 + i * 25, h - 23, 16, 12); });
}
/** The shared screen set: off, idle desktop, 3 scrolling code variants, blocked, done (module cache; isZoneShared). */
export function screens() {
  if (SCR) return SCR;
  const T = R();
  const code = ctex(256, 512, drawCode);
  const tex = [0, 1, 2].map((i) => {
    const t = i === 0 ? code : code.clone();
    t.wrapT = T.RepeatWrapping; t.repeat.set(1, 0.3); t.offset.y = i * 0.37; t.needsUpdate = true;
    return t;
  });
  const blockedT = ctex(256, 150, drawBlocked), doneT = ctex(256, 150, drawDone), idleT = ctex(256, 150, drawDesktop);
  const tint = 0xc8d0da;                               // §7: lit panels stay below ~0xd8ccba-ish brightness
  SCR = {
    off: new T.MeshBasicMaterial({ color: 0x161a24 }),
    idle: new T.MeshBasicMaterial({ map: idleT, color: 0x9aa2b4 }),             // dimmer than a working screen
    code: tex.map((t) => new T.MeshBasicMaterial({ map: t, color: tint })),
    blocked: new T.MeshBasicMaterial({ map: blockedT, color: tint }),
    done: new T.MeshBasicMaterial({ map: doneT, color: tint }),
    textures: [...tex, blockedT, doneT, idleT],
    speeds: [0.035, 0.05, 0.042],
  };
  return SCR;
}
/** True for the module-cached screen materials / textures (shared by every build, never disposed by one). */
export function isZoneShared(x) {
  if (isStandShared(x)) return true;                   // office-terminal stands (stands.js module cache)
  if (!SCR || !x) return false;
  return x === SCR.off || x === SCR.idle || SCR.code.includes(x) || x === SCR.blocked || x === SCR.done || SCR.textures.includes(x);
}
/** Monitor material for a seated person's state (idle / unknown: the still desktop). A vacant desk uses screens().off. */
export function screenFor(state, address) {
  const s = screens();
  if (state === "working") return s.code[hash32(address) % 3];
  if (state === "blocked") return s.blocked;
  if (state === "done") return s.done;
  return s.idle;
}
const LAPTOP_GLOW = { working: 0x8fb0d8, blocked: 0xffb070, done: 0x7fd8b8, idle: 0x4a5670 };

// ---------------------------------------------------------------- instancing with outline shells (F4-5)
const UNIT = {
  box: () => new (R().BoxGeometry)(1, 1, 1),
  cyl: () => new (R().CylinderGeometry)(0.5, 0.5, 1, 12),
  cone: () => new (R().ConeGeometry)(0.5, 1, 12),
  sph: () => new (R().SphereGeometry)(0.5, 10, 8),
};
class Inst {
  constructor() { this.toon = new Map(); this.ol = new Map(); this.byKey = new Map(); }
  /** → { key, i, m }: where this part lands once built (inst.byKey.get(key) is its InstancedMesh, i its index). */
  push(map, type, m, c) {
    if (!map.has(type)) map.set(type, []);
    const list = map.get(type);
    list.push({ m, c });
    return { key: (map === this.toon ? "t:" : "o:") + type, i: list.length - 1, m };
  }
  /** Bake into InstancedMeshes using the layer's shared unit geometries and toon material (K.geo, K.toon). */
  build(parent, K) {
    const T = R(), out = [];
    for (const [type, list] of this.toon) {
      const im = new T.InstancedMesh(K.geo[type], K.toon, list.length);
      list.forEach((it, i) => { im.setMatrixAt(i, it.m); im.setColorAt(i, it.c); });
      im.castShadow = true; im.receiveShadow = true; im.name = `zones-${type}`;
      im.userData.baseColor = Float32Array.from(im.instanceColor.array);   // undimmed colours (online is state)
      this.byKey.set("t:" + type, im);
      out.push(im);
    }
    for (const [type, list] of this.ol) {
      const im = new T.InstancedMesh(K.geo[type], outlineMaterial(), list.length);
      list.forEach((it, i) => im.setMatrixAt(i, it.m));
      im.name = `zones-${type}-outline`;
      this.byKey.set("o:" + type, im);
      out.push(im);
    }
    for (const im of out) {
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.frustumCulled = false; parent.add(im);
    }
    this.toon.clear(); this.ol.clear();
    return out;
  }
}

/** Offline zones: desaturate toward grey and darken (component-wise, same maths on instance colour arrays). */
const GREY = [0x6a / 255, 0x6c / 255, 0x78 / 255];
const dimC = (v, k) => (v + (GREY[k] - v) * 0.5) * 0.72;
function dimmer(online) {
  if (online) return (c) => c;
  const T = R();
  return (c) => { const x = new T.Color(c); return x.setRGB(dimC(x.r, 0), dimC(x.g, 1), dimC(x.b, 2)).getHex(); };
}
const POT = { on: 0xe6e1d7, off: 0x8a8c94 };

// ---------------------------------------------------------------- sign canvas
function fitText(g, text, maxW, size, min, weight = 900) {
  let s = size;
  for (; s > min; s -= 2) { g.font = `${weight} ${s}px ${FONT_SANS}`; if (g.measureText(text).width <= maxW) return text; }
  g.font = `${weight} ${min}px ${FONT_SANS}`;
  let t = text;
  while (t.length > 1 && g.measureText(t + "…").width > maxW) t = t.slice(0, -1);
  return t === text ? t : t + "…";
}
function signTexture(z, people) { return ctex(512, 366, (g, w, h) => drawSign(g, w, h, z, people)); }
/** Redraw a sign in place (people count changed): same canvas, same texture, one upload. */
function redrawSign(tex, z, people) {
  const c = tex.image, g = c?.getContext?.("2d");
  if (!g) return;
  drawSign(g, c.width, c.height, z, people);
  tex.needsUpdate = true;
}
function drawSign(g, w, h, z, people) {
  const hex = (c) => "#" + c.toString(16).padStart(6, "0");
  const r = 26;
  {
    g.clearRect(0, 0, w, h);
    g.beginPath(); g.moveTo(r, 4); g.arcTo(w - 4, 4, w - 4, h - 4, r); g.arcTo(w - 4, h - 4, 4, h - 4, r); g.arcTo(4, h - 4, 4, 4, r); g.arcTo(4, 4, w - 4, 4, r); g.closePath();
    g.fillStyle = z.online ? "rgba(214,226,230,0.78)" : "rgba(176,180,188,0.78)"; g.fill();
    g.lineWidth = 6; g.strokeStyle = "rgba(255,255,255,0.95)"; g.stroke();
    g.save(); g.clip();
    g.fillStyle = z.online ? hex(z.color) : "#8a8e99"; g.fillRect(0, 0, w, 78);
    g.restore();
    // header: desk count on the right, the machine name fits what is left (long IPs / hostnames shrink, then truncate)
    g.fillStyle = "#2e3242"; g.font = `bold 34px ${FONT_SANS}`;
    const desks = `${z.desks} desks`, dw = g.measureText(desks).width;
    g.textAlign = "right"; g.fillText(desks, w - 30, 54);
    const head = fitText(g, z.machine ? `◆ ${z.machine}` : "◆ SPACE", w - 60 - dw - 20, 34, 22, "bold");
    g.textAlign = "left"; g.fillText(head, 30, 54);
    g.textAlign = "center"; g.fillStyle = z.online ? "#2e3242" : "#5a5f74";
    const name = fitText(g, z.name, w - 96, 108, 40);
    g.fillText(name, w / 2, 214);
    g.font = `bold 38px ${FONT_SANS}`; g.fillStyle = z.online ? "#4b5266" : "#6c7186";
    g.fillText(z.online ? (people ? `${people} agent${people === 1 ? "" : "s"} 在席` : "空席") : "オフライン · offline", w / 2, 300);
  }
}

// ---------------------------------------------------------------- the builder
/** Per-zone geometry signature: equal ⇒ that zone's sub-group stays (online, people and states are not in it). */
export function zoneKey(plan, id) {
  const z = plan?.zones?.[id];
  if (!z) return "";
  return JSON.stringify([plan.floor.w, plan.floor.d, !!plan.floor.compress, z.name, z.machine, z.color, z.rect.x0, z.rect.z0, z.rect.x1, z.rect.z1, z.ry, z.desks]);
}

/**
 * One zone's sub-group: rug, desks, chairs, sign, plant, cabinet, laptop lids, desk lamps. Owns everything it creates
 * except K's shared geometries / materials / leaf kit, and frees it all in dispose() (leak-free per zone).
 */
function buildZone(K, plan, id) {
  const { T, ctx, small, mid, scr } = K;
  const z = plan.zones[id], S = plan.own.pod;
  const group = new T.Group(); group.name = `zone:${id}`;
  K.root.add(group);
  const inst = new Inst();
  const lamps = [], owned = new Set();
  const own = (x) => { if (x) owned.add(x); return x; };
  const v3 = new T.Vector3(), q = new T.Quaternion(), e = new T.Euler(0, 0, 0, "YXZ"), sc = new T.Vector3();
  const tmpC = new T.Color();
  const frame = (o, th) => ({ o, th, c: Math.cos(th), s: Math.sin(th) });
  const at = (f, lx, lz) => [f.o[0] + lx * f.c + lz * f.s, f.o[1] - lx * f.s + lz * f.c];
  const matrix = (f, lx, y, lz, sx, sy, sz, rx = 0, ry = 0, rz = 0) => {
    const [x, zz] = at(f, lx, lz);
    v3.set(x, y, zz); e.set(rx, f.th + ry, rz, "YXZ"); q.setFromEuler(e); sc.set(sx, sy, sz);
    return new T.Matrix4().compose(v3, q, sc);
  };
  /** One instanced part, y = centre; t > 0 adds an outline instance (+2t on every axis = +t radius for cyl/cone). */
  const part = (type, f, lx, y, lz, sx, sy, sz, color, { rx = 0, ry = 0, rz = 0, t = 0 } = {}) => {
    const refs = [inst.push(inst.toon, type, matrix(f, lx, y, lz, sx, sy, sz, rx, ry, rz), new T.Color(color))];
    if (t > 0) refs.push(inst.push(inst.ol, type, matrix(f, lx, y, lz, sx + 2 * t, sy + 2 * t, sz + 2 * t, rx, ry, rz), null));
    return refs;
  };
  const desks = [];
  const zf = frame(z.origin, z.ry);
  const A = z.across, L = z.len, m = S.margin;
  const kx = S.deskW / 1.2, kz = S.deskD / 0.7;            // desk-item spacing follows the pod style
  const rnd = mulberry32(hash32(id));

  // ---- rug: border, stripe, field (flat, no outline)
  part("box", zf, L / 2, 0.006, 0, L, 0.012, A, C.rugBorder);
  part("box", zf, L / 2, 0.007, 0, L - 0.16, 0.014, A - 0.16, z.rug);
  if (mid) {
    const stripe = new T.Color(z.rug).lerp(new T.Color(0xd8ccb4), 0.28).getHex();
    part("box", zf, L / 2, 0.0075, 0, L - 0.34, 0.015, A - 0.34, stripe);
    part("box", zf, L / 2, 0.008, 0, L - 0.42, 0.016, A - 0.42, z.rug);
  }
  // ---- per column: felt divider between the two rows (space colour, muted)
  const felt = new T.Color(z.rug).lerp(new T.Color(0xd8d2c6), 0.35).getHex();
  for (let col = 0; col < z.cols; col++) part("box", zf, m + S.deskW * (col + 0.5), DESK_H + 0.17, 0, S.deskW - 0.06, 0.34, 0.03, felt, { t: 0.012 });

  // ---- warm pool over the rug while anyone sits there (§7 light pool on the rug field)
  const rugPool = lightPool(L / 2 - 0.1, A / 2 - 0.1, 0xffd9a0, 0.2, 0.016, 0);
  const [rpx, rpz] = at(zf, L / 2, 0); rugPool.position.x = rpx; rugPool.position.z = rpz; rugPool.rotation.z = zf.th; group.add(rugPool);
  const zoneLamp = ctx.lights ? ctx.lights.add({ type: "shop", cycle: false, on: false, name: `zone ${id}`, pools: [rugPool] }) : null;
  if (zoneLamp) lamps.push(zoneLamp);

  // ---- desks
  for (const dk of z.deskList) {
    const lx = m + S.deskW * (dk.col + 0.5), sg = dk.row === 0 ? -1 : 1;
    const df = frame(at(zf, lx, (sg * S.deskD) / 2), z.ry + (dk.row === 0 ? 0 : PI));   // person at desk-local −z
    const W = S.deskW, D = S.deskD, top = DESK_H;
    const dr = mulberry32(hash32(`${id}#${dk.slot}`));
    part("box", df, 0, top - 0.02, 0, W - 0.03, 0.04, D, C.deskTop, { t: 0.014 });
    for (const sx of [-1, 1]) part("box", df, sx * (W / 2 - 0.05), (top - 0.04) / 2, 0, 0.04, top - 0.04, D - 0.08, C.leg);
    if (mid) part("box", df, 0.33 * kx, 0.32, 0.05 * kz, 0.4, 0.58, Math.min(0.5, D - 0.16), C.pedestal, { t: 0.012 });
    const mz = D / 2 - 0.16;
    part("box", df, 0, top + 0.0075, mz + 0.02, 0.22, 0.015, 0.16, C.charcoal);
    part("box", df, 0, top + 0.15, mz + 0.035, 0.04, 0.28, 0.03, C.charcoal);
    part("box", df, 0, 1.1, mz, 0.56, 0.33, 0.03, C.monitor, { t: 0.012 });
    const screen = new T.Mesh(K.geo.plane, scr.off);
    const [sxw, szw] = at(df, 0, mz - 0.031);
    screen.position.set(sxw, 1.1, szw); screen.rotation.y = df.th + PI; screen.scale.set(0.52, 0.29, 1);
    group.add(screen);
    // invisible click box over monitor + laptop (any side): a click on the computer = a click on its person
    const pick = new T.Mesh(K.geo.box, K.pickMat);
    const [pkx, pkz] = at(df, 0.1 * kx, mz - 0.18);
    pick.position.set(pkx, 0.98, pkz); pick.rotation.y = df.th; pick.scale.set(0.95, 0.62, 0.5);
    pick.name = "desk-pick"; group.add(pick);
    screen.userData.pick = pick;
    if (mid) part("box", df, -0.05 * kx, top + 0.008, -0.17 * kz, 0.38, 0.016, 0.13, C.keyboard);
    if (small) part("box", df, 0.17 * kx, top + 0.01, -0.17 * kz, 0.05, 0.02, 0.08, C.charcoal);
    const lpx = 0.36 * kx, lpz = -0.02 * kz;
    part("box", df, lpx, top + 0.009, lpz, 0.32, 0.018, 0.22, C.laptop);
    // desk lamp: base, post, arm, shade (instanced) + bulb, glow sprite, desk pool (one registered lamp)
    const lx0 = -0.48 * kx, lz0 = 0.18 * kz;
    part("cyl", df, lx0, top + 0.01, lz0, 0.14, 0.02, 0.14, C.charcoal);
    part("box", df, lx0, top + 0.2, lz0, 0.02, 0.36, 0.02, C.charcoal);
    part("box", df, lx0, top + 0.37, lz0 - 0.1, 0.02, 0.02, 0.22, C.charcoal, { rx: 0.25 });
    part("cone", df, lx0, top + 0.33, lz0 - 0.2, 0.16, 0.12, 0.16, z.color);
    const bulbMat = own(new T.MeshBasicMaterial({ color: C.bulb }));
    const bulb = new T.Mesh(K.geo.bulb, bulbMat);
    const [bx_, bz_] = at(df, lx0, lz0 - 0.2);
    bulb.position.set(bx_, top + 0.27, bz_); group.add(bulb);
    const sp = glowSprite(0xffd9a0, 0.7, 0.6); sp.position.set(bx_, top + 0.26, bz_); group.add(sp);
    const pool = lightPool(0.36 * kx, 0.3 * kz, 0xffd9a0, 0.3, top, 0.014);
    const [px_, pz_] = at(df, -0.25 * kx, -0.05 * kz);
    pool.position.x = px_; pool.position.z = pz_; pool.rotation.z = df.th; group.add(pool);
    const lamp = ctx.lights ? ctx.lights.add({ type: "shop", cycle: false, on: false, name: `desk ${id}#${dk.slot}`, sprites: [sp], pools: [pool], glows: [bulbMat] }) : null;
    if (lamp) lamps.push(lamp);
    if (small) {
      if (dr() < 0.8) part("cyl", df, -0.38 * kx, top + 0.05, -0.22 * kz, 0.07, 0.1, 0.07, MUGS[Math.floor(dr() * MUGS.length)]);
      if (dr() < 0.75) for (let i = 0, n = 2 + Math.floor(dr() * 3); i < n; i++) part("box", df, 0.38 * kx, top + 0.004 + i * 0.007, 0.22 * kz, 0.2, 0.006, 0.18, i % 2 ? 0xf0ece2 : 0xe6e1d7, { ry: (dr() - 0.5) * 0.4 });
      if (dr() < 0.6) for (let i = 0, n = 1 + Math.floor(dr() * 3); i < n; i++) part("box", df, -0.45 * kx, top + 0.017 + i * 0.034, -0.05 * kz, 0.15, 0.032, 0.2, BOOKS[Math.floor(dr() * BOOKS.length)], { ry: (dr() - 0.5) * 0.3 });
      if (dr() < 0.45) part("cyl", df, 0.53 * kx, top + 0.1, -0.25 * kz, 0.06, 0.2, 0.06, [0x7fd1ff, 0xe6e1d7, 0x9be38f][Math.floor(dr() * 3)]);
      if (dr() < 0.5) {
        part("cyl", df, -0.2 * kx, top + 0.05, 0.28 * kz, 0.06, 0.1, 0.06, 0x3a4053);
        for (let k = 0; k < 3; k++) part("cyl", df, -0.2 * kx + (k - 1) * 0.012, top + 0.12, 0.28 * kz, 0.01, 0.13, 0.01, [0xc4513a, 0x3a68d4, 0x2e3242][k], { rz: (k - 1) * 0.15 });
      }
      const notes = Math.floor(dr() * 3);
      for (let k = 0; k < notes; k++) part("box", df, 0.24 - k * 0.06, 1.22 - k * 0.03, mz - 0.024, 0.05, 0.05, 0.004, [0xffd36e, 0xff8a8a, 0x7fd1ff, 0x9be38f][Math.floor(dr() * 4)], { rz: (dr() - 0.5) * 0.3 });
      if (dr() < 0.35) part("box", df, -0.32 * kx, 0.16, 0.12 * kz, 0.3, 0.32, 0.14, BAGS[Math.floor(dr() * BAGS.length)], { ry: (dr() - 0.5) * 0.4 });
    }
    // the chair's instances are remembered: an office terminal's desk has no chair (scaled to zero while it sits there)
    const chair = [];
    if (mid) {
      const cp = (...a) => chair.push(...part(...a));
      const cz = -(D / 2 + S.chairOff), yaw = (dr() - 0.5) * 0.3, ox = (dr() - 0.5) * 0.08;
      const cf = frame(at(df, ox, cz), df.th + yaw);
      cp("box", cf, 0, 0.455, 0, 0.46, 0.07, 0.44, z.chair, { t: 0.012 });
      cp("box", cf, 0, 0.73, -0.21, 0.44, 0.46, 0.06, z.chair, { t: 0.012 });
      cp("box", cf, 0, 0.5, -0.18, 0.06, 0.12, 0.03, C.charcoal);
      cp("cyl", cf, 0, 0.25, 0, 0.05, 0.34, 0.05, C.metal);
      if (small) for (let k = 0; k < 5; k++) {
        const a = (k / 5) * PI * 2;
        cp("box", cf, Math.sin(a) * 0.14, 0.065, Math.cos(a) * 0.14, 0.04, 0.03, 0.28, C.charcoal, { ry: a });
        cp("sph", cf, Math.sin(a) * 0.27, 0.025, Math.cos(a) * 0.27, 0.05, 0.05, 0.05, C.caster);
      }
    }
    desks.push({ key: `${id}#${dk.slot}`, slot: dk.slot, lamp, screen, df, lpx, lpz, cur: 0, target: 0, glow: 0, li: desks.length, chair, chairShown: true, seat: dk.chair, facing: dk.facing, stand: null, standFor: null });
  }

  // ---- acrylic sign at the +along end, turned toward the default camera (z.sign.facing), text on both faces
  const sgf = frame(z.sign.pos, z.sign.facing);
  // posts stand just outside the acrylic panel (half-width 0.475) so they frame it instead of crossing the text
  part("box", sgf, 0, 0.035, 0, 1.06, 0.07, 0.2, C.signBase, { t: 0.012 });
  for (const sx of [-1, 1]) part("box", sgf, sx * 0.5, 0.66, 0, 0.025, 1.18, 0.025, C.metal);
  part("box", sgf, 0, 1.25, 0, 1.04, 0.014, 0.03, C.acrylic);
  const sign = { z: { ...z }, people: Object.values(plan.seats).filter((st) => st.zone === id).length };
  sign.tex = own(signTexture(sign.z, sign.people));
  const sm = own(toonMat({ map: sign.tex, transparent: true, emissive: 0xffffff, emissiveMap: sign.tex, emissiveIntensity: 0.2, depthWrite: false }));
  for (const side of [0, 1]) {
    const pl = new T.Mesh(K.geo.plane, sm);
    const [px, pz] = at(sgf, 0, side ? -0.008 : 0.008);
    pl.position.set(px, 0.93, pz); pl.rotation.y = sgf.th + (side ? PI : 0); pl.scale.set(0.95, 0.64, 1);
    pl.renderOrder = 3; group.add(pl);
  }
  // invisible click box over the whole sign (panel, posts, base): a click on it opens the space's quick radial
  const signPick = new T.Mesh(K.geo.box, K.pickMat);
  { const [sx, sz] = at(sgf, 0, 0); signPick.position.set(sx, 0.66, sz); signPick.rotation.y = sgf.th; signPick.scale.set(1.08, 1.3, 0.16); }
  signPick.name = "sign-pick"; signPick.userData.room = id; group.add(signPick);

  // ---- +along end corners: snake plant (row-1 lane end) and a low cabinet with books (row-0 lane end)
  const pots = [];
  if (mid) {
    const [gx, gz] = at(zf, L - 0.3, A / 2 - 0.4);
    const k0 = group.children.length;
    plants.snakePlant(group, K.leaf, gx, gz, 0.5, hash32(id) & 0xffff, POT.on, 0.24);
    for (const o of group.children.slice(k0)) {
      o.castShadow = false;                               // perf: the plant stays out of the shadow pass
      if (o.material === toon(POT.on)) pots.push(o);
    }
    const cbf = frame(at(zf, L - 0.32, -(A / 2 - 0.42)), z.ry);
    part("box", cbf, 0, 0.21, 0, 0.36, 0.42, 0.5, C.cabinet, { t: 0.012 });
    if (small) for (let k = 0; k < 3; k++) part("box", cbf, 0, 0.44 + k * 0.03, -0.1 + rnd() * 0.04, 0.2, 0.028, 0.15, BOOKS[Math.floor(rnd() * BOOKS.length)], { ry: (rnd() - 0.5) * 0.4 });
  }

  const built = inst.build(group, K);
  for (const d of desks) d.chair = d.chair.map((r) => ({ im: inst.byKey.get(r.key), i: r.i, m: r.m }));

  // ---- dynamic laptop lids + lid screens (one InstancedMesh each per zone)
  const lidMesh = new T.InstancedMesh(K.geo.box, K.lidMat, desks.length);
  const lidScr = new T.InstancedMesh(K.geo.plane, K.lidScrMat, desks.length);
  const zero = new T.Matrix4().makeScale(0, 0, 0);
  let online = true;
  const setLid = (d, k = d.cur) => {
    const a = k * LID_OPEN, h = 0.11;
    const hz = d.lpz + h;                                     // hinge at the laptop's back edge (desk-local +z)
    const ly = DESK_H + 0.018 + 0.006 + Math.sin(a) * h, lz = hz - Math.cos(a) * h;
    lidMesh.setMatrixAt(d.li, matrix(d.df, d.lpx, ly, lz, 0.32, 0.012, 0.22, a));
    lidMesh.setColorAt(d.li, tmpC.set(online ? C.lid : dimmer(false)(C.lid)));
    if (k > 0.02) lidScr.setMatrixAt(d.li, matrix(d.df, d.lpx, ly - Math.cos(a) * 0.0075, lz - Math.sin(a) * 0.0075, 0.29, 0.19, 1, a + PI / 2));
    else lidScr.setMatrixAt(d.li, zero);
    lidScr.setColorAt(d.li, tmpC.set(d.glow || 0x000000).multiplyScalar(Math.min(1, k * 1.4)));
  };
  /** Show / hide one desk's chair in place (instance matrices: the zone is not rebuilt for an occupancy change). */
  const setChair = (d, show) => {
    if (d.chairShown === show) return;
    d.chairShown = show;
    for (const r of d.chair) { r.im.setMatrixAt(r.i, show ? r.m : zero); r.im.instanceMatrix.needsUpdate = true; }
  };
  /** An office terminal's desk: the robot's stand (fruit box / beer crate, per address) at the chair spot; none otherwise. */
  const setStand = (d, address) => {
    if (d.standFor === address) return;
    if (d.stand) { group.remove(d.stand); d.stand = null; }
    d.standFor = address;
    if (address == null || !d.seat) return;
    const st = standMesh(standFor(address));
    st.position.set(d.seat[0], 0, d.seat[1]); st.rotation.y = d.facing ?? 0;
    group.add(st); st.updateMatrixWorld(true);
    d.stand = st;
  };
  const flagLids = () => { lidMesh.instanceMatrix.needsUpdate = true; lidScr.instanceMatrix.needsUpdate = true; lidMesh.instanceColor.needsUpdate = true; lidScr.instanceColor.needsUpdate = true; };
  for (const d of desks) setLid(d);
  for (const im of [lidMesh, lidScr]) { im.frustumCulled = false; im.instanceMatrix.setUsage?.(T.DynamicDrawUsage); group.add(im); }
  lidMesh.castShadow = true; lidMesh.name = "zones-lids"; lidScr.name = "zones-lid-screens";
  flagLids();

  // static matrices (perf): nothing moves as an object (lids move per instance)
  group.updateMatrixWorld(true);
  group.traverse((o) => { o.matrixAutoUpdate = false; });

  const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
  let disposed = false;
  const unit = {
    signPick,
    id, key: zoneKey(plan, id), group, desks, working: 0, terminals: 0, get online() { return online; },
    /** Offline is state, not geometry: recolour this zone's instances, pots, lids and sign in place. */
    setOnline(on) {
      on = on !== false;
      if (on === online) return false;
      online = on;
      for (const im of built) {
        const base = im.userData.baseColor;
        if (!base) continue;
        const arr = im.instanceColor.array;
        for (let i = 0; i < arr.length; i++) arr[i] = on ? base[i] : dimC(base[i], i % 3);
        im.instanceColor.needsUpdate = true;
      }
      for (const p of pots) p.material = toon(on ? POT.on : POT.off);
      sign.z.online = on; redrawSign(sign.tex, sign.z, sign.people);
      for (const d of desks) setLid(d);
      flagLids();
      return true;
    },
    /** occ: slot → address; st: address → state; term: addresses of office terminals (no chair, not counted as agents). */
    setState(occ, st, term = new Set()) {
      let lit = false;
      this.working = 0; this.terminals = 0;
      for (const d of desks) {
        const addr = occ.get(d.slot), here = addr != null && st.has(addr) && online;
        const isTerm = addr != null && st.has(addr) && term.has(addr);
        setChair(d, !isTerm);
        setStand(d, isTerm ? addr : null);
        const state = here ? (isTerm ? "working" : st.get(addr)) : null;
        d.screen.material = here ? screenFor(state, addr) : scr.off;
        d.screen.userData.address = here ? addr : null;                 // a click on the computer = a click on its person
        d.screen.userData.pick.userData.address = d.screen.userData.address;
        if (isTerm) { if (here) this.terminals++; } else if (state === "working") this.working++;
        d.target = here ? 1 : 0;
        d.glow = here ? (LAPTOP_GLOW[state] ?? LAPTOP_GLOW.idle) : 0;
        if (d.lamp) ctx.lights.setOn(d.lamp, !!here);
        if (here) lit = true;
        setLid(d, ease(d.cur));
      }
      if (zoneLamp) ctx.lights.setOn(zoneLamp, lit);
      let n = 0;
      for (const a of occ.values()) if (st.has(a) && !term.has(a)) n++;   // the sign counts agents, not terminals
      if (n !== sign.people) { sign.people = n; redrawSign(sign.tex, sign.z, n); }
      flagLids();
    },
    update(dt) {
      let moved = false;
      for (const d of desks) {
        if (d.cur === d.target) continue;
        d.cur = d.target > d.cur ? Math.min(d.target, d.cur + dt / LID_T) : Math.max(d.target, d.cur - dt / LID_T);
        setLid(d, ease(d.cur));
        moved = true;
      }
      if (moved) flagLids();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const l of lamps) ctx.lights?.remove(l);
      group.parent?.remove(group);
      const geos = new Set(), mats = new Set(), texs = new Set();
      group.traverse((o) => {
        if (!o.isSprite && o.geometry && !K.keep.has(o.geometry) && !isZoneShared(o.geometry)) geos.add(o.geometry);
        for (const mt of [o.material].flat()) {
          if (!mt || isSharedMaterial(mt) || isZoneShared(mt) || K.keep.has(mt)) continue;
          mats.add(mt);
          for (const k of ["map", "alphaMap", "emissiveMap"]) if (mt[k] && !isSharedTexture(mt[k]) && !isZoneShared(mt[k]) && !K.keep.has(mt[k])) texs.add(mt[k]);
        }
        if (o.isInstancedMesh) o.dispose?.();
      });
      for (const x of owned) (x.isTexture ? texs : x.isMaterial ? mats : null)?.add(x);
      for (const g of geos) g.dispose();
      for (const mt of mats) mt.dispose();
      for (const t of texs) t.dispose();
      owned.clear(); lamps.length = 0; desks.length = 0;
    },
  };
  return unit;
}

/**
 * buildZones(ctx, plan, { detail = 3 }) → {
 *   group /* "office-zones": one "zone:<id>" sub-group per zone *\/, plan, detail, desks, units,
 *   setState(plan, people, { force })  // rebuilds only zones whose zoneKey changed (or all with force), disposes
 *                                       // vanished ones, applies online (dimming) and people states; early return
 *                                       // when nothing (layout, address/state, online) changed. → { built, removed }
 *   seatAnchor(address, out?) → { position: Vector3 (world, y = SEAT_Y), facing, zone, slot, chair, desk, approach } | null
 *   deskAnchor(zoneId, slot) → { position, facing, desk } | null
 *   update(dt, t), dispose()
 * }
 * ctx: { scene, lights?: LightRegistry }. Geometry follows plan (layout.js); plan.floor must match the built floor.
 */
export function buildZones(ctx, plan, { detail = 3 } = {}) {
  const T = R();
  detail = Math.max(1, Math.min(3, Math.round(detail)));
  const root = new T.Group(); root.name = "office-zones"; root.matrixAutoUpdate = false;
  ctx.scene.add(root);
  root.updateMatrixWorld(true);
  const mid = detail >= 2;
  const leaf = mid ? plants.makeLeafKit() : null;
  const geo = { ...Object.fromEntries(Object.entries(UNIT).map(([k, f]) => [k, f()])), plane: new T.PlaneGeometry(1, 1), bulb: new T.SphereGeometry(0.035, 10, 8) };
  const K = {
    T, ctx, root, detail, small: detail >= 3, mid, scr: screens(), leaf, geo,
    toon: toonMat({ color: 0xffffff, emissive: ZONE_EMISSIVE, emissiveIntensity: 1 }),
    lidMat: toonMat({ color: 0xffffff, emissive: ZONE_EMISSIVE, emissiveIntensity: 1 }),
    lidScrMat: new T.MeshBasicMaterial({ color: 0xffffff }),
    pickMat: new T.MeshBasicMaterial({ visible: false }),          // desk click boxes: raycast only, never drawn
  };
  // the layer's shared resources: never freed by one zone, freed by the layer's dispose
  K.keep = new Set([...Object.values(geo), K.toon, K.lidMat, K.lidScrMat, K.pickMat]);
  if (leaf) for (const x of [...Object.values(leaf.geos), ...leaf.mon, ...leaf.fig, ...leaf.snake, leaf.stem, ...leaf.textures]) K.keep.add(x);

  const units = new Map();
  let plan_ = plan, snap = null, disposed = false;
  const tables = createTables(ctx.scene);

  const api = {
    group: root, detail, get plan() { return plan_; }, units,
    setState(p, people, { force = false } = {}) {
      if (disposed) return { built: [], removed: [] };
      plan_ = p ?? plan_; tables.setState(plan_);
      const built = [], removed = [];
      for (const [id, u] of units) {
        if (force || !plan_.zones[id] || zoneKey(plan_, id) !== u.key) { u.dispose(); units.delete(id); removed.push(id); }
      }
      for (const id of plan_.order) if (plan_.zones[id] && !units.has(id)) { units.set(id, buildZone(K, plan_, id)); built.push(id); }
      // states: (address, state) of seated people + online per zone; unchanged → nothing to do
      const st = new Map((people ?? []).map((x) => [x.address, x.state]));
      const term = new Set((people ?? []).filter((x) => x?.kind === "terminal").map((x) => x.address));
      const seats = Object.entries(plan_.seats ?? {});
      const sig = JSON.stringify([plan_.order.map((id) => (plan_.zones[id] ? [id, plan_.zones[id].online] : 0)),
        seats.map(([a, s]) => [a, s.zone, s.slot, st.get(a) ?? null, term.has(a)])]);
      if (!built.length && !removed.length && sig === snap) return { built, removed, unchanged: true };
      snap = sig;
      const occ = new Map();
      for (const [a, s] of seats) { if (!occ.has(s.zone)) occ.set(s.zone, new Map()); occ.get(s.zone).set(s.slot, a); }
      for (const [id, u] of units) { u.setOnline(plan_.zones[id].online); u.setState(occ.get(id) ?? new Map(), st, term); }
      return { built, removed };
    },
    seatAnchor(address, out) {
      const s = plan_.seats?.[address];
      if (!s) return null;
      const position = (out ?? new T.Vector3()).set(s.pos[0], SEAT_Y, s.pos[1]);
      return { position, facing: s.facing, zone: s.zone, slot: s.slot, chair: s.chair, desk: s.desk, approach: s.approach };
    },
    /** World corners for the tour's outline box: { sign: room } → the sign's 8 (base to top bar, panel and posts);
     *  { computer: address } → the monitor's 8 at that person's desk (its stand down to the desk top). null if none. */
    outline(target) {
      const corners = (m, xs, ys, zs) => {
        const out = [];
        for (const x of xs) for (const y of ys) for (const z of zs) { const p = new T.Vector3(x, y, z).applyMatrix4(m); out.push({ x: p.x, y: p.y, z: p.z }); }
        return out;
      };
      if (target?.group != null) return tables.corners(target.group);
      if (target?.sign != null) {
        const pk = units.get(target.sign)?.signPick;
        return pk ? corners(pk.matrixWorld, [-0.5, 0.5], [-0.5, 0.5], [-0.5, 0.5]) : null;
      }
      if (target?.computer != null) {
        const s = plan_.seats?.[target.computer], d = s && units.get(s.zone)?.desks.find((x) => x.slot === s.slot);
        if (!d) return null;
        // screen-local: the plane is 0.52 × 0.29 at y 1.1; the body 0.56 × 0.33 sits 0.031 behind it; its stand reaches the desk
        const sc = d.screen.scale, hw = 0.28 / sc.x, top = (1.1 + 0.165 - d.screen.position.y) / sc.y, bottom = (DESK_H - d.screen.position.y) / sc.y;
        return corners(d.screen.matrixWorld, [-hw, hw], [bottom, top], [0, -0.05]);
      }
      return null;
    },
    /** The person whose monitor the ray hits first (an assigned, present seat) and how far along the ray, or null. */
    pickScreen(raycaster) {
      const meshes = [];
      for (const u of units.values()) for (const d of u.desks) if (d.screen.userData.address) meshes.push(d.screen.userData.pick);
      if (!meshes.length) return null;
      const hit = raycaster.intersectObjects(meshes, false)[0];
      return hit ? { address: hit.object.userData.address, distance: hit.distance } : null;
    },
    /** The space whose sign the ray hits first and how far along the ray, or null. */
    pickSign(raycaster) {
      const meshes = [...units.values()].map((u) => u.signPick).filter(Boolean);
      const hit = meshes.length ? raycaster.intersectObjects(meshes, false)[0] : null;
      return hit ? { room: hit.object.userData.room, distance: hit.distance } : null;
    },
    /** The group whose table or sign the ray hits first, or null. */
    pickGroup: (raycaster) => tables.pick(raycaster),
    deskAnchor(zoneId, slot) {
      const dk = plan_.zones?.[zoneId]?.deskList?.[slot];
      return dk ? { position: new T.Vector3(dk.chair[0], SEAT_Y, dk.chair[1]), facing: dk.facing, desk: dk.pos } : null;
    },
    get desks() { let n = 0; for (const u of units.values()) n += u.desks.length; return n; },
    update(dt) {
      if (disposed) return;
      let working = 0;
      for (const u of units.values()) { working += u.working + u.terminals; u.update(dt); }   // code scrolls for agents and terminals
      if (working) K.scr.code.forEach((mt, i) => { const t = mt.map; t.offset.y = (t.offset.y - K.scr.speeds[i] * dt + 1) % 1; });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const u of units.values()) u.dispose();
      units.clear(); tables.dispose();
      ctx.scene.remove(root);
      for (const g of Object.values(geo)) g.dispose();
      K.toon.dispose(); K.lidMat.dispose(); K.lidScrMat.dispose(); K.pickMat.dispose();
      leaf?.dispose();
    },
  };
  for (const id of plan.order) if (plan.zones[id]) units.set(id, buildZone(K, plan, id));
  return api;
}
