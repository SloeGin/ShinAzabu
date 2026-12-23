#!/usr/bin/env node
// Writes examples/mods/hello-fax/area.glb: the sample mod's fax, built with the office's own shape helpers
// (through the mod kit, tools/mod-kit/kit.mjs) and exported with three.js r128's GLTFExporter.
//
//     node tools/mod-sample/make-hello-fax.mjs
//
// A dev script for this one sample (rerun it when the model format or limits change), not an authoring kit.
// The model follows the area rules (docs: mod box 3.8 x 3.0, origin at its centre on the floor, front +z, at most
// 1.2 tall for the near plot): the fax is 1.0 tall at most, in every clip. Materials are named `pal:<MOD_PALETTE key>`
// (the office furniture's colours: a wood stand, a white machine, charcoal parts); the office restyles every material
// from its name, so their colours here only matter in other glTF viewers.

import { fileURLToPath } from "node:url";

const repo = new URL("../../", import.meta.url);
const out = new URL("examples/mods/hello-fax/area.glb", repo);

const kit = await import(new URL("tools/mod-kit/kit.mjs", repo).href);
const T = await kit.loadThree();
const { pal, named, group, bx, cy, rod } = kit;

// ---- the model (y is each shape's bottom, metres)
const CAB = { w: 0.9, h: 0.62, d: 0.62 };            // the stand
const scene = new T.Scene();
const fax = group(scene, "Fax");                    // the entry object: everything below
bx(fax, CAB.w, CAB.h, CAB.d, pal("wood"), 0, 0, 0);
bx(fax, CAB.w - 0.12, CAB.h - 0.16, 0.02, pal("woodLight"), 0, 0.08, CAB.d / 2);           // cabinet door
bx(fax, 0.16, 0.025, 0.02, pal("metal"), 0, CAB.h - 0.16, CAB.d / 2 + 0.02);           // its handle

// the machine: body, keypad, handset, paper feeder; it shakes while printing
const machine = group(fax, "Machine", 0, CAB.h, -0.08);
bx(machine, 0.78, 0.2, 0.44, pal("offWhite"), 0, 0, 0);
bx(machine, 0.5, 0.025, 0.012, pal("charcoal"), 0, 0.05, 0.22);                              // the output slot
bx(machine, 0.3, 0.03, 0.2, pal("charcoal"), 0.18, 0.2, 0.08);                           // keypad
for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) bx(machine, 0.05, 0.015, 0.04, pal("metal"), 0.1 + c * 0.075, 0.23, 0.04 + r * 0.07);
const led = cy(machine, 0.022, 0.022, 0.02, pal("teal"), 0.3, 0.23, -0.06, 12); // status light: idle / waiting
led.name = "Led";
const handset = group(machine, "Handset", -0.24, 0.24, 0.0);
rod(handset, [0, 0, -0.15], [0, 0, 0.15], 0.032, pal("charcoal"), 10);
bx(handset, 0.1, 0.04, 0.08, pal("charcoal"), 0, -0.04, -0.15);
bx(handset, 0.1, 0.04, 0.08, pal("charcoal"), 0, -0.04, 0.15);
const feeder = group(machine, "Feeder", 0, 0.2, -0.2);
feeder.rotation.x = 0.45;                                                                  // leans back
bx(feeder, 0.5, 0.012, 0.28, pal("charcoal"), 0, 0, -0.12);
bx(feeder, 0.4, 0.02, 0.2, pal("white"), 0, 0.012, -0.12);                       // paper waiting to be sent

// the output tray on the stand's top, with the unread papers (Paper1 at the bottom; the office shows the first n)
const TRAY_Z = 0.21, TOP = CAB.h;
bx(fax, 0.52, 0.015, 0.2, pal("metal"), 0, TOP, TRAY_Z);
for (let i = 0; i < 5; i++) {
  const p = bx(fax, 0.42, 0.008, 0.17, pal("white"), 0, TOP + 0.015 + i * 0.012, TRAY_Z);
  p.rotation.y = [0, 0.06, -0.05, 0.09, -0.03][i];
  p.name = `Paper${i + 1}`;
}
// the sheet the print clip pushes out of the slot (inside the body at rest)
const sheet = bx(machine, 0.42, 0.006, 0.17, pal("white"), 0, 0.06, 0.0);
sheet.name = "PrintSheet";

// ---- clips
const V = (name, times, values) => new T.VectorKeyframeTrack(name, times, values);
const Q = (name, times, eulers) => new T.QuaternionKeyframeTrack(name, times,
  eulers.flatMap((e) => new T.Quaternion().setFromEuler(new T.Euler(...e)).toArray()));
const s = (k) => [k, k, k];
const my = machine.position, sp = sheet.position;
const clips = [
  // a slow breathing light
  new T.AnimationClip("idle", 2.4, [V("Led.scale", [0, 1.2, 2.4], [...s(1), ...s(0.55), ...s(1)])]),
  // the machine shakes, the sheet slides out of the slot over the tray, then the tray's papers take over
  new T.AnimationClip("print", 1.4, [
    V("Machine.position", [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 1.4],
      [my.x, my.y, my.z, my.x, my.y + 0.012, my.z, my.x, my.y, my.z, my.x, my.y + 0.012, my.z, my.x, my.y, my.z,
        my.x, my.y + 0.012, my.z, my.x, my.y, my.z, my.x, my.y, my.z]),
    V("PrintSheet.position", [0, 0.2, 1.1, 1.3, 1.31, 1.4],
      [sp.x, sp.y, sp.z, sp.x, sp.y, sp.z, sp.x, sp.y, 0.36, sp.x, sp.y - 0.02, 0.4, sp.x, sp.y, sp.z, sp.x, sp.y, sp.z]),
    V("Led.scale", [0, 0.7, 1.4], [...s(1), ...s(1.5), ...s(1)]),
  ]),
  // something to read: the light blinks and the handset rings
  new T.AnimationClip("waiting", 1.6, [
    V("Led.scale", [0, 0.4, 0.8, 1.2, 1.6], [...s(1), ...s(1.6), ...s(1), ...s(1.6), ...s(1)]),
    Q("Handset.quaternion", [0, 0.1, 0.2, 0.3, 0.4, 1.6], [[0, 0, 0], [0, 0, 0.07], [0, 0, -0.07], [0, 0, 0.07], [0, 0, 0], [0, 0, 0]]),
  ]),
];

const { bytes, size } = await kit.exportGlb(scene, clips, fileURLToPath(out));
console.log(`wrote ${fileURLToPath(out)}: ${bytes} bytes, ${size.map((v) => v.toFixed(2)).join(" x ")} m`);
