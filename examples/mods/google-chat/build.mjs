// Google Chat: the mod's near area, built with the mod kit.
//
// ── 1. This area (the author's design, verbatim) ─────────────────────────────────────────────────────────────────
// - Mod and what it does: Google Chat — new chat messages show up in the office inbox; I read and reply in the mod's panel.
// - Area: near
// - Entry object: an old fax machine on a small stand. Clicking it opens the panel.
// - How unread items show: every unread message is a sheet of paper that the fax has pushed out and that has slid off
//   onto the floor in front of the stand. 1 to 5 sheets, scattered a little.
// - What happens when an item arrives: the fax feeds out a sheet, which drops and lands on the floor.
// - Story of the corner: (left empty)
// - Output folder: examples/mods/google-chat/
//
// Filled in (story, left empty): the office admin keeps the old fax going as the chat corner; they just stepped away,
// leaving their mug and the date stamp by the fax, and a crate of crumpled misprints by the door.
//
// ── Two directions ─────────────────────────────────────────────────────────────────────────────────────────────────
// - Office side: +z (fixed). People walk in from +z; the operator stands on the +z side of the fax stand, on a mat,
//   and feeds paper into the input tray on the fax's back (+z).
// - Display side: −z (the design's choice: the near plot's camera sees −z faces over the glass). The fax's front
//   (control panel, output slot and output tray) faces −z; the sheets it puts out slide off and lie on the floor on
//   the −z side of the stand, between the stand and the glass.
// - Where the user stands: z 0.0 … 0.6 behind the stand (+z), x −0.1 … 0.5, on the mat.
// - Open sides: the stand's drawer and its open cubby (fax paper, thermal roll: the keeper's own supplies) open to −z,
//   the keeper's side (display side). The credenza of shared stock (envelopes, binders) opens to +z, the office side.
//
// ── Footprint (metres; x range, z range, y range; surface) ────────────────────────────────────────────────────────
// Walkways (first):
//   W1 entry walk:     x −0.40 … 0.80, z 0.06 … 1.50   from the +z edge to the mat and the stool; narrowest 1.20
//   W2 credenza walk:  x −1.40 … −0.40, z −1.00 … 1.00 to the credenza front; narrowest 1.00 (crate at x ≤ −1.45)
//   clearances: credenza front 0.6: z −1.00 … −0.40 for x −1.80 … −0.80, free.
//               stand drawer front 0.6: z −1.14 … −0.54 for x −0.10 … 0.50, only flat sheets (allowed).
// Furniture / floor things:
//   FaxStand   x −0.10 … 0.50,  z −0.54 … −0.06, y 0 … 0.72     floor
//   Fax        x  0.00 … 0.44,  z −0.66 … 0.04,  y 0.72 … 1.02  on the stand top (trays overhang a little)
//   Mat        x −0.20 … 0.60,  z  0.00 … 0.60,  y 0 … 0.014    floor (operator's side, +z)
//   Stool      x  0.00 … 0.40,  z  0.14 … 0.54,  y 0.014 … 0.664 on the mat; seat 0.65, the operator's; 0.6 clear on
//              its +z side (walkway W1) and its sides
//   Credenza   x −1.80 … −0.80, z −1.48 … −1.00, y 0 … 0.66     floor, against the −z glass, opens +z
//   Cartons    x  1.20 … 1.72,  z −1.35 … −0.95, y 0 … 0.57     floor, +x −z corner (two fax-paper cartons)
//   Crate      x −1.85 … −1.45, z  1.05 … 1.45,  y 0 … 0.30     floor, −x +z corner
//   Bin        centre (1.65, 1.25), r 0.15, y 0 … 0.34           floor, +x +z corner
//   Sheet1..5  A4 on the floor, x −0.48 … 0.84, z −1.40 … −0.52, y 0.002 … 0.006 floor (display side)
// Small things (10): mug + date stamp on the stand top; sticky note on the fax; paper stack, books, letter tray with
//   envelopes on the credenza; thermal roll + paper ream in the stand's cubby; crumpled balls in the crate; binders on
//   the credenza shelves.
// Floor covered: stand 0.29 + credenza 0.48 + cartons 0.18 + crate 0.16 + bin 0.07 ≈ 1.1 m² of 11.4 m² (≪ half).
//
// ── Animation ─────────────────────────────────────────────────────────────────────────────────────────────────────
//   FlyingSheet (a sheet, hidden at rest by scale 1e-4) — clips arrive1 … arrive5, 2.05 s each, played by the event
//   newMessage as "arrive{count}": feeds out of the output slot (1.2 s), tips over the tray lip and drops (0.7 s),
//   settles flat on bound SheetN's exact spot (0.1 s), then hides (0.05 s).
//   WaitingSheets (the sheets in the input tray) — clip idle, 6 s loop, a 3.4° stir: the one quiet idle loop
//   (the "something alive"; a kit plant alone would overrun the triangle budget). Played by state idle.

import { fileURLToPath } from "node:url";
import * as kit from "../../../tools/mod-kit/kit.mjs";

const T = await kit.loadThree();
const scene = new T.Scene();
scene.name = "GoogleChat";

const BOX = { x: 1.9, z: 1.5 };
const inBox = (x, z, r = 0) => {
  if (Math.abs(x) + r > BOX.x || Math.abs(z) + r > BOX.z) throw new Error(`out of box: ${x}, ${z} (r ${r})`);
};

// ── Fax stand (entry object's stand), x −0.10 … 0.50, z −0.54 … −0.06 ───────────────────────────────────────────────
const SX = 0.2, SZ = -0.3, SW = 0.6, SD = 0.48, SH = 0.72;
const entry = kit.group(scene, "Entry");
const stand = kit.group(entry, "FaxStand", SX, 0, SZ);
kit.bx(stand, SW, 0.06, SD - 0.04, "woodDark", 0, 0, 0);                 // plinth, set back a little
kit.bx(stand, 0.03, SH - 0.09, SD, "woodLight", -SW / 2 + 0.015, 0.06, 0); // left side
kit.bx(stand, 0.03, SH - 0.09, SD, "woodLight", SW / 2 - 0.015, 0.06, 0);  // right side
kit.bx(stand, SW - 0.06, SH - 0.09, 0.02, "woodLight", 0, 0.06, SD / 2 - 0.01);   // back (+z, the operator's side)
kit.bx(stand, SW - 0.06, 0.02, SD - 0.02, "woodLight", 0, 0.06, -0.01);   // cubby floor
kit.bx(stand, SW - 0.06, 0.02, SD - 0.02, "woodLight", 0, 0.44, -0.01);   // shelf under the drawer
kit.bx(stand, SW + 0.02, 0.03, SD + 0.02, "wood", 0, SH - 0.03, 0);       // top board, sticks out 1 cm
// drawer (keeper's supplies), front on −z
kit.bx(stand, SW - 0.1, 0.18, 0.02, "wood", 0, 0.475, -SD / 2 - 0.005);
kit.bx(stand, 0.12, 0.025, 0.02, "woodDark", 0, 0.55, -SD / 2 - 0.02);    // a pull, it reads as a drawer from afar
// open cubby contents, standing on the cubby floor (y 0.08), seen from −z
kit.bx(stand, 0.24, 0.07, 0.3, "white", -0.1, 0.08, -0.03);               // a ream of fax paper
const roll = kit.cy(stand, 0.05, 0.05, 0.2, "offWhite", 0.15, 0.13, -0.05, 12);
roll.rotation.x = Math.PI / 2;                                             // a thermal roll lying in the cubby
roll.position.y = 0.13;                                                    // centre 0.13: bottom at 0.08

// ── The fax (old desktop fax), on the stand top y 0.72; front (−z) shows itself to the camera ───────────────────────
const Y0 = SH;
const fax = kit.group(entry, "Fax", SX, Y0, SZ);
kit.bx(fax, 0.44, 0.1, 0.34, "offWhite", 0, 0, -0.01);                    // body
kit.bx(fax, 0.42, 0.06, 0.18, "white", 0, 0.1, 0.05);                     // raised back half (paper path)
kit.bx(fax, 0.3, 0.012, 0.1, "dark", 0.04, 0.1, -0.1);                    // control panel on the sloping front
kit.bx(fax, 0.1, 0.006, 0.05, "accent0", 0.11, 0.112, -0.1);              // little display
kit.cy(fax, 0.012, 0.012, 0.01, "candy3", -0.06, 0.1, -0.15, 8);           // ready light
// handset on its cradle along the left side
kit.bx(fax, 0.08, 0.04, 0.3, "dark", -0.17, 0.1, -0.01);                  // cradle
kit.bx(fax, 0.07, 0.04, 0.28, "charcoal", -0.17, 0.14, -0.01);            // handset
// output slot and tray on the front (−z): paper leaves here
kit.bx(fax, 0.26, 0.012, 0.02, "charcoal", 0.04, 0.035, -0.185);          // slot
const tray = kit.group(fax, "OutTray", 0.04, 0.02, -0.18);
tray.rotation.x = -0.12;                                                   // tips down toward the floor a little
kit.bx(tray, 0.24, 0.008, 0.16, "metal", 0, 0, -0.08);
// input tray on the back (+z), where the operator feeds paper
const inTray = kit.group(fax, "InTray", 0.04, 0.16, 0.13);
inTray.rotation.x = 0.9;                                                   // leans back toward +z
kit.bx(inTray, 0.24, 0.008, 0.18, "metal", 0, 0, 0.09);
const waiting = kit.group(inTray, "WaitingSheets", 0, 0.008, 0.005);       // hinged at the slot, so it can stir
kit.bx(waiting, 0.21, 0.01, 0.15, "white", 0, 0, 0.075);                  // a few sheets waiting to go out
// small things on the stand top beside the fax: the keeper just stepped away
kit.props.stickyNote(fax, 0.1, 0.16, 0.08, 0.2, "candy1");               // on the raised back
kit.props.mug(entry, SX + 0.25, Y0, SZ + 0.12, "accent1");
const stamp = kit.group(entry, "DateStamp", SX - 0.26, Y0, SZ + 0.14);
kit.cy(stamp, 0.025, 0.03, 0.03, "terracotta", 0, 0, 0, 10);
kit.cy(stamp, 0.012, 0.012, 0.06, "woodDark", 0, 0.03, 0, 8);
kit.ball(stamp, 0.022, "woodDark", 0, 0.1, 0);

// ── Unread sheets on the floor, display side (−z) ─────────────────────────────────────────────────────────────────
const SHEETS = [
  { x: 0.28, z: -0.80, ry: 0.15 },
  { x: 0.66, z: -1.00, ry: -0.4 },
  { x: -0.06, z: -1.00, ry: 0.55 },
  { x: 0.34, z: -1.22, ry: 1.0 },
  { x: -0.30, z: -0.70, ry: -0.7 },
];
const SHEET_Y = 0.002;
SHEETS.forEach((s, i) => {
  inBox(s.x, s.z, 0.18);
  const g = kit.group(scene, `Sheet${i + 1}`, s.x, 0, s.z);
  g.rotation.y = s.ry;
  kit.bx(g, 0.21, 0.004, 0.29, i % 2 ? "offWhite" : "white", 0, SHEET_Y, 0);
});
for (let i = 0; i < SHEETS.length; i++) for (let j = i + 1; j < SHEETS.length; j++) {
  const d = Math.hypot(SHEETS[i].x - SHEETS[j].x, SHEETS[i].z - SHEETS[j].z);
  if (d < 0.36) throw new Error(`sheets ${i + 1} and ${j + 1} overlap (${d.toFixed(2)})`);
}

// ── Operator's mat, office side (+z), behind the stand ─────────────────────────────────────────────────────────────
kit.props.rug(scene, SX, 0.3, 0.8, 0.6, "sage", "offWhite");
// the operator's stool on the mat, so whoever minds the fax can perch while it feeds
const stool = kit.group(scene, "Stool", SX, 0.014, 0.34);
kit.cy(stool, 0.18, 0.2, 0.02, "metal", 0, 0, 0, 12);                     // foot ring
kit.cy(stool, 0.025, 0.025, 0.58, "metal", 0, 0.02, 0, 8);                 // pole
kit.cy(stool, 0.17, 0.16, 0.05, "mustard", 0, 0.6, 0, 14);                 // seat, top at 0.664

// ── Credenza of shared stock, against the −z glass, opens to +z (office side) ────────────────────────────────────
const CX = -1.3, CZ = -1.24, CW = 1.0, CD = 0.48, CH = 0.66;
const cred = kit.group(scene, "Credenza", CX, 0, CZ);
kit.bx(cred, CW - 0.04, 0.05, CD - 0.04, "woodDark", 0, 0, 0.0);          // plinth
kit.bx(cred, 0.03, CH - 0.08, CD, "wood", -CW / 2 + 0.015, 0.05, 0);       // sides
kit.bx(cred, 0.03, CH - 0.08, CD, "wood", CW / 2 - 0.015, 0.05, 0);
kit.bx(cred, CW - 0.06, CH - 0.08, 0.02, "wood", 0, 0.05, -CD / 2 + 0.01); // back, on the glass side
kit.bx(cred, CW - 0.06, 0.02, CD - 0.02, "woodLight", 0, 0.05, 0.01);      // bottom shelf
kit.bx(cred, CW - 0.06, 0.02, CD - 0.02, "woodLight", 0, 0.33, 0.01);      // middle shelf
kit.bx(cred, CW + 0.02, 0.03, CD + 0.02, "wood", 0, CH - 0.03, 0);         // top
// shelf contents, in front of the back, facing +z
[["navy", -0.4], ["mustard", -0.34], ["teal", -0.28], ["rose", -0.22]].forEach(([k, x]) =>
  kit.bx(cred, 0.05, 0.24, 0.3, k, x, 0.35, -0.02));                       // binders on the middle shelf
kit.bx(cred, 0.34, 0.16, 0.3, "offWhite", 0.2, 0.35, -0.02);              // box of envelopes
kit.bx(cred, 0.3, 0.18, 0.3, "woodLight", -0.22, 0.07, -0.02);            // archive box
kit.props.paperStack(cred, 0.22, 0.07, -0.02, 0.1, 4);                     // reams on the bottom shelf
// on top (seen by the camera)
const trayL = kit.group(cred, "LetterTray", -0.25, CH, 0.0);
kit.bx(trayL, 0.28, 0.06, 0.34, "metal", 0, 0, 0);
kit.bx(trayL, 0.22, 0.03, 0.12, "white", 0, 0.06, -0.05);                 // envelopes sticking up
kit.bx(trayL, 0.22, 0.03, 0.12, "candy2", 0.0, 0.06, 0.09);
kit.props.books(cred, 0.12, CH, 0.02, 0.2, 2, 4);
kit.props.paperStack(cred, 0.38, CH, -0.02, -0.15, 3);

// ── Corners ───────────────────────────────────────────────────────────────────────────────────────────────────────
// +x −z: two cartons of fax paper, delivered and not yet unpacked (a plant would take the whole triangle budget)
const cartons = kit.group(scene, "Cartons", 1.45, 0, -1.15);
kit.bx(cartons, 0.5, 0.3, 0.36, "woodLight", 0, 0, 0);
const top = kit.bx(cartons, 0.46, 0.26, 0.34, "woodLight", 0.02, 0.3, 0.01);
top.rotation.y = 0.12;
kit.bx(cartons, 0.47, 0.004, 0.07, "offWhite", 0.02, 0.562, 0.01).rotation.y = 0.12;   // tape across the top carton
inBox(1.45, -1.15, 0.3);
// −x +z: crate of crumpled misprints
const crate = kit.group(scene, "Crate", -1.65, 0, 1.25);
kit.bx(crate, 0.4, 0.02, 0.4, "woodLight", 0, 0, 0);
kit.bx(crate, 0.4, 0.26, 0.03, "woodLight", 0, 0.02, -0.185);
kit.bx(crate, 0.4, 0.26, 0.03, "woodLight", 0, 0.02, 0.185);
kit.bx(crate, 0.03, 0.26, 0.34, "wood", -0.185, 0.02, 0);
kit.bx(crate, 0.03, 0.26, 0.34, "wood", 0.185, 0.02, 0);
[[-0.07, 0.08, -0.05], [0.06, 0.08, 0.06]].forEach(([x, y, z]) =>
  kit.ball(crate, 0.06, "white", x, y, z));
inBox(-1.65, 1.25, 0.2);
// +x +z: a bin
kit.cy(scene, 0.15, 0.12, 0.34, "charcoal", 1.65, 0, 1.25, 12);
kit.ball(scene, 0.05, "white", 1.65, 0.36, 1.25);                         // a crumpled sheet on top
inBox(1.65, 1.25, 0.15);

// ── Arrival clips: arrive1 … arrive5, one per count, each ending on bound SheetN ─────────────────────────────────
const fly = kit.group(scene, "FlyingSheet", SX + 0.04, Y0 + 0.035, SZ - 0.04);
kit.bx(fly, 0.21, 0.004, 0.29, "white", 0, -0.002, 0);
const HIDE = 1e-4;
fly.scale.setScalar(HIDE);                                                 // hidden while no clip plays
const q = (x, y, z) => new T.Quaternion().setFromEuler(new T.Euler(x, y, z, "YXZ")).toArray();
const clips = SHEETS.map((s, i) => {
  const t = [0, 1.2, 1.55, 1.9, 2.0, 2.05];
  const p0 = [SX + 0.04, Y0 + 0.035, SZ - 0.04];                         // inside the slot
  const p1 = [SX + 0.04, Y0 + 0.02, SZ - 0.38];                          // fed out onto the tray, over its lip
  const p2 = [(p1[0] + s.x) / 2, 0.5, Math.min(-0.88, (p1[2] + s.z) / 2 - 0.1)];   // clear of the stand, falling
  const p3 = [s.x, 0.03, s.z];
  const p4 = [s.x, SHEET_Y + 0.002, s.z];
  const pos = [p0, p1, p2, p3, p4, p4].flat();
  const rot = [q(0, 0, 0), q(-0.12, 0, 0), q(-0.7, s.ry / 2, 0.15), q(-0.08, s.ry, 0), q(0, s.ry, 0), q(0, s.ry, 0)].flat();
  const scl = [1, 1, 1, 1, 1, HIDE].flatMap((v) => [v, v, v]);
  return new T.AnimationClip(`arrive${i + 1}`, t[t.length - 1], [
    new T.VectorKeyframeTrack("FlyingSheet.position", t, pos),
    new T.QuaternionKeyframeTrack("FlyingSheet.quaternion", t, rot),
    new T.VectorKeyframeTrack("FlyingSheet.scale", t, scl),
  ]);
});

// idle: the waiting sheets stir in the warm air from the fax's vent, 6 s, a few degrees
{
  const t = [0, 3, 6];
  const base = new T.Quaternion(), up = new T.Quaternion().setFromEuler(new T.Euler(0.06, 0, 0));
  clips.push(new T.AnimationClip("idle", 6, [
    new T.QuaternionKeyframeTrack("WaitingSheets.quaternion", t, [...base.toArray(), ...up.toArray(), ...base.toArray()]),
  ]));
}

const out = await kit.exportGlb(scene, clips, fileURLToPath(new URL("area.glb", import.meta.url)));
console.log(`area.glb: ${out.bytes} bytes, size ${out.size.map((v) => v.toFixed(2)).join(" × ")} m`);
