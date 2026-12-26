/* =====================================================================
   Shin Azabu · Floor (F3) — one floor of a high-rise: a shared open-plan office (Prompt v4, era style pack = modern)
   ---------------------------------------------------------------------
   buildFloor(ctx, { w, d, detail, center }) builds the whole floor from floorplan.js: glass curtain walls
   with mullions on −z and −x and the city beyond (skyline.js), cut-away (dollhouse) sides on +z and +x,
   elevator lobby + reception at +z (entrance), collaboration hub at the centre, meeting room, lounge,
   pantry, printer corner, plants, wall clock, dollhouse ceiling bands with tube lights. F4 lays out the
   desk-pod zones in freeRect / zoneRects; F5 walks people in and out at `entrance`.

   Deviations (Prompt v4 §2.6; format "old → new, reason". F2-1…F2-8 are at the top of office.js and still apply; F3 continues):
   F3-1. Ground layers: indoor platform top 0.14 → floor surface y = 0 (slab 0.32 below y = 0). Reason: the whole floor is indoors, no street level (original design).
   F3-2. Minimum floor: any w×d → ≥ 18×16 (MIN_FLOOR, exported by floorplan.js; smaller sizes are raised to the minimum with console.warn). Reason: facility strips and aisle clearance.
   F3-3. §5 "everything inside the 20×20 base" → the distant city, clouds, sea of fog and far window lights are outside the floor (−z and −x sides + low buildings all around + a ring of distant silhouettes),
         scaled by s = max(w, d)/20 (height included). Reason: original design "outside the window is a distant city", same as the distant skylight exception; camera distance is also scaled by s.
   F3-4. Scenery vertices ≥ ground → outside rooftops y < 0 (below this floor; only a few towers beyond the outer 65% reach y ≤ 5·s). Reason: a high-rise looks down on the city,
         and the default camera frame's top edge sits 13° below the horizon (§4/§12); buildings higher than this floor would block the whole backdrop.
   F3-5. No base (F2-1) → a 7-unit building facade below the slab, fading to transparent downward. Reason: the person wants a "high-rise" feel, but no tray base.
   F3-6. Range of rain, snow, fireflies and morning mist: the floor area (F2-2) → the outdoor band outside the glass curtain wall (Weather.setOutdoor; rain falls to y −12, density kept per area and height).
         Sunlight dust stays indoors. Reason: no rain indoors; original design "raindrops and water trails on the glass in rainNight". Preset table values unchanged.
   F3-7. Distant window lights: all follow the §11 shop-light cycle → only 35% of lit windows cycle (2.2 s smoothstep, on 22–40 s, off 7–12 s, each timed separately), the rest stay on.
         Reason: original design "slow on/off"; if all cycled, windows across the whole city would change every second and look like flicker.
   F3-8. Indoor lights: shop on/off cycle (on 22–40 s, off 7–12 s) → always on (shop type cycle: false; F4/F5 may use setOn). Reason: office lights don't switch themselves.
   F3-9. Indoor light intensity: fixed registered value → registered (night) value × daylight factor DAYLIGHT_SCALE (day 0.62, mist 0.75, dusk 0.85, night 1),
         applied by LightRegistry.setDaylight to every light (including F4 desk lamps added later), affecting point-light intensity and Sprite / light-pool opacity,
         never below the §7 floor when lit (intensity 0.5, light pool 0.15). Reason: the same lights push light-colored surfaces past the Bloom threshold (§4) by day and are too dim at night.
   F3-10. Ceiling tubes only below the drop ceiling → also add a warm-white linear light on the inner edge of the ceiling band (tube class, MeshBasic 0xffe6c0, hidden when faded). Reason: the default pitch cannot see below the ceiling.
   F3-11. Pendant lamps hang from the ceiling → the cord ends at the canopy at y = 3.3, with no full ceiling in the middle. Reason: a full ceiling hides the workstations from the default view (dollhouse cutaway).
   F3-12. Visual center and workstation area: the center piece plus free ground → the collaboration area stands in the middle of freeRect (freeRect.hubInside = true), workstations go only in zoneRects
         (four strips: left, right, front, back). Reason: original design "an open collaboration area in the middle of the floor, with each space's workstation islands on both sides".
   F3-13. §3 "on window resize update renderer, composer and bloom sizes together": bloom at the same resolution as the frame → bloom internal resolution capped at 3 Mpx
         (core.js bloomScale; the frame itself stays at full pixelRatio resolution, strength/radius/threshold unchanged). Reason: full-size bloom eats the frame budget on a 6K window (dpr 2, 18.5 Mpx).

   [Floor plan table] planFloor(20, 20) (x, z ∈ [−10, 10]); format: x range | z range | y range; door openings and clearances listed separately. Values come from floorplan.js.
   Slab            x[−10, 10]      z[−10, 10]      y[−0.32, 0]; wood floor veneer y 0.003; lobby stone x[−6.8, 2.3] z[6.6, 10] y 0.006
   Facade below   one on each of four sides, y[−7.32, −0.32], fading downward (transparent texture), casts no shadow
   Curtain wall −z  x[−10, 10]      z[−10, −9.82]   y[0, 3.3]; sill y[0, .14], 14 mullions (spacing ≈1.54), transom y[3.18, 3.3]
   Curtain wall −x  x[−10, −9.82]   z[−10, 5.8]     y[0, 3.3]; same (stops at the core)
   Cutaway low wall +z/+x   +z: x[−6.8, 10] z[9.86, 10]; +x: x[9.86, 10] z[−10, 9.86]; y[0, 0.3]; mullion stubs y ≤ 0.45
   Structural columns ×4   x[−10,−9.5] z[−10,−9.5] (inside the meeting-room corner); x[−3.95,−3.45] z[−10,−9.5]; x[3.45,3.95] z[−10,−9.5]; x[−10,−9.5] z[−3.2,−2.7]; y[0, 3.3]
   Ceiling band (fade group) back x[−10,10] z[−10,−8]; left x[−10,−8] z[−8,5.8]; meeting room x[−8,−4] z[−8,−6.6]; y[3.3, 3.52]; tube y 3.265; linear light y[3.26, 3.295]
   Meeting room    x[−10, −4]      z[−10, −6.6]    y[0, 3.38]; glass partition +x (x=−4), +z (z=−6.6), door opening x[−5.5, −4.6], 0.8 clearance each side of the door → z[−7.4, −5.8]
                    table x[−8.1, −5.5] z[−8.83, −7.78] h .74; 6 chairs (z −9.1 / −7.5); screen mount x≈−9.35 z[−9.05, −7.55] y ≤ 1.88; fiddle-leaf fig (−4.45, −9.25) h 1.7
   Lounge          x[−2.3, 2.3]    z[−10, −6.6]    y ≤ 1.6; sofa x[−1.1, 1.1] z[−9.43, −8.57] h .66 (cat on the left cushion); armchairs ×2 (±1.65, −8.0);
                    coffee table x[−.55, .55] z[−8.15, −7.55] h .4; floor lamp (1.95, −9.45) h 1.7; monstera (−1.95, −9.4) h ≈1.4; rug 3.8 × 2.3
   Pantry          x[4, 10]        z[−10, −6.6]    y ≤ 1.9; counter x[4.3, 7.9] z[−9.74, −9.12] h .9 (sink, coffee maker, kettle, microwave, fruit bowl, cups);
                    fridge x[7.76, 8.54] h 1.86; vending machine x[8.82, 9.68] h 1.82 (red street-corner one); high table x[5.18, 6.98] z[−8.05, −7.35] h 1.02; stools ×3 z −7.05 (r .18);
                    sorting bins ×3 x[9.48, 9.82] z[−8.62, −7.58]; water dispenser z −7.15; aisle in front of the counter z[−9.12, −8.05] = 1.07 ≥ 0.9
   Print corner    x[−10, −7.7]    z[−6.0, −3.2]   y ≤ 1.5; copier x[−9.68, −9.02] z[−5.75, −4.85]; paper rack z[−4.7, −3.8]; shredder, trash bin z −3.5; corkboard x −8.25 z[−4.95, −3.65]
   Left fill ×3    x[−9.85, −9.15] z[−1.7,−0.1] / [0.5,2.1] / [2.7,4.3]: low cabinet h .78 / fiddle-leaf fig + snake plant h ≤ 1.8 / low cabinet
   Elevator core   x[−10, −6.8]    z[5.8, 10]      y[0, 3.52]; 2 doors on the +x face z[6.6, 7.6], z[8.1, 9.1], door height 2.12;
                    elevator lobby (clearance outside the doors) x[−6.8, −5.4] z[6.6, 10] left empty; entry point (−6.1, 7.85); wall clock (x −6.77, y 2.2, z 6.2) r .24; sign y 2.85
   Reception       x[−5, −1.4]     z[7.2, 9.6]     y ≤ 1.45 (counter 1.08 + vase)
   Waiting area    x[−0.8, 2.0]    z[7.4, 9.7]     y ≤ 1.6 (armchairs ×2, round side table, fiddle-leaf fig); never moves (the near plot starts 1.8 past it at 18 wide)
   Front fill      x[2.53, 3.73] / [4.18, 5.28]  z[8.6, 9.65]  y ≤ 1.2: long planter + snake plants / bench facing −z (amenities; stay when a mod takes the plot;
                    at 18 wide the 1.0 strip is too short, so both stand in the plot's default content along its front edge instead)
   Near plot       x[5.8, 10]      z[6.6, 10]      y ≤ 2.4 (4.2 × 3.4 = the mod box plus a 0.2 rim, planFloor().plots.near; a mod may take it, setModSlot): office tile
                    floor edge to edge (0.012 thick); planter + bench along its front edge only when they do not fit outside (nearKeeps); monstera in the
                    corner, fiddle-leaf fig (9.4, 9.4); monstera (8.8, 7.7) down the wall; snake plant (7.1, 7.05) + umbrella stand (6.25, 7.1) at the back; every leaf inside the plot. Mod box x[6, 9.8] z[6.8, 9.8] h 1.2
   Right fill ×6   x[9.15, 9.85]   z[−5.33, 6.43] segments 1.5 / gap .55 (low cabinets h .78 alternating with snake plants)
   Collaboration area (visual center) x[−1.9, 2.9]    z[−1.7, 1.7]    y ≤ 3.3; long table 3.4 × 1.1 h .74 center (0.5, 0.15); 8 chairs; whiteboard x[−0.65, 1.25] z −1.45 y[.95, 2.0];
                    pendant lamps ×3 y 1.62 (shade)–3.3 (canopy); snake plant (2.5, −1.4)
   Free area freeRect  x[−6.5, 7.5]    z[−5.7, 5.7] (F4 workstation islands); zoneRects left x[−6.5, −2.2], right x[3.2, 7.5] (z same as freeRect), collaboration area centered
   Outside (beyond the floor)   elevation (s = 1, unit m, street level 0): this floor 160; near rooftops 66–79 (30–90 out, grid 15); mid-ground 68–81 (90–200, grid 20,
                    12% towers 79–90 beyond the outer 35%); low buildings all around 61–73 (70–200); ring of distant silhouettes 65–90 (r 260–350, 120 blocks, 8–16 wide); fog: towers 20, near/mid-ground 40, distant silhouettes 55, fog-sea disc 20 (r 700,
                    opaque to 490); clouds 65–89 (r 140–320); Tokyo Tower (−380, 9) base −10, height 333, top 323; code y = elevation − 160, all × s
   32 × 24: facilities stay flush to edges/corners at the same size, fill segments grow with edge length; freeRect x[−12.5, 13.5] z[−7.7, 7.7]. Minimum floor 18 × 16 (smaller is raised to the minimum).

   [Light budget table] (PointLight total ≤ 12; 5 on this floor, F4 keeps at least 4, 7 remain; all decay 1.6, shop type cycle:false)
   #  Purpose         Position (20×20)     Color      Intensity (night / clear day×0.62)  Dist  Extras
   1  Collab pendant  (0.5, 3.0, 0)        0xffd9a0   1.0 / 0.62             7     3 bulbs + 3 glow Sprites + light pool 2.4×1.6 (.30)
   2  Pantry          (7, 2.9, −8.3)       0xffd9a0   0.85 / 0.53            6     Sprite + light pool 1.8×1.4 (.27) + vending machine panel
   3  Meeting room    (−7, 2.6, −8.3)      0xffe2b8   0.85 / 0.53            6     Sprite + light pool 2.0×1.4 (.26)
   4  Sofa floor lamp (0, 1.6, −8.3)       0xffc890   0.95 / 0.59            5     shade + Sprite + light pool 1.3 (.28)
   5  Reception       (−3.2, 3.0, 8.4)     0xffd9a0   0.85 / 0.53            6     Sprite + light pool 1.9×1.5 (.27)
   Group "interior" with no point lights: ceiling tubes + linear lights (MeshBasic), light pools under the tubes (.25, offset 0.9 toward the interior), warm indoor emissive 0x3a2412 (§9 indoor warm glow).
   The three weather ambient lights are not counted. Distant window lights are instanced quads outside the windows, not light sources.

   [Motion and sound list] (§11 module · period · trigger)
   - Wall clock: local real time (the override time with --time), hour/minute/second hands set from time every frame (§13 all clocks show the same time; this is the only clock).
   - Coffee-machine steam: "smoke and steam" Sprite pool of 12, one spawned every 0.35 s, lifetime 2–3 s, scale 0.12 → 0.67 (× 0.6), rises 0.55 and fades, opacity ≤ 0.3.
   - Cat on the sofa (an optional animal in the original design): breathing, body y scale ±3.5%, about 0.38 Hz, does not move.
   - Clouds outside: 14 Sprite puffs drift tangentially around the floor, one lap per 700–1200 s.
   - Distant window lights: dusk 45%, morning 20%, night 72% lit, all off by day; 35% of them cycle as "shop, indoor lighting" (2.2 s smoothstep, on 22–40 s, off 7–12 s, each timed separately), the rest stay on; 2.2 s fade on preset change; instance colors uploaded at most once per 0.1 s.
   - rainNight: still droplets on the outside of the glass + droplets that slide with stops and starts (0.12–0.45/s, random stops of 0.3–1.7 s) + water trails fading over 3 s (§11 glass raindrops); rain in the outdoor band (§11 rain module, count keeps density per area and height).
   - snowNight, mist, night: snow, mist puffs, fireflies in the outdoor band; clear day/dusk sunlight dust indoors (F2 module).
   - Elevator doors: F5 calls setDoorOpen(i, open), 0.9 s ease in and out.
   - Indoor lights: always on (shop type cycle:false), only the daylight factor changes with the preset. Sound: muted by default (original design), no sound recipe.

   [Self-check (§13)]
   - Range: all indoor objects are inside the floor, highest point 3.6 (top of the ceiling band's inner trim) ≤ 7; looped fill segments are computed by segments(), the last one stays in range (tests cover 18×16, 20×20, 32×24, 40×30, 24×32).
   - No overlap: facility rectangles never intersect each other; freeRect intersects no facility, spacing ≥ 0.3 (main aisle 0.9 from each strip to freeRect); the collaboration area is at the center of freeRect (covered by tests).
   - Door clearance: no facility within 0.8 outside the elevator doors (the 1.4-deep elevator lobby stays empty); within 0.8 outside the meeting-room door nothing enters any facility or freeRect; table and chairs inside the door at x ≤ −5.5, z ≤ −7.78.
   - Aisles: 1.07 in front of the pantry counter; high table and stools inside the strip; ≥ 0.9 kept from the paper rack and copier to freeRect.
   - Columns: structural columns only in gaps between facilities (covered by tests, corner column inside the meeting-room corner); pendant cords end at the canopy and pass through no component.
   - Nothing animal or object on the roof (ceiling band), all of it takes part in the fade; tubes and linear lights are hidden while fading; the ceiling still casts shadows.
   - No lantern strings, no fireworks; clock face is a true circle; leaf shapes are real outlines and pass geometry checks (covered by tests). 5 point lights, matching the budget table (covered by tests).
   - No overexposure: large lit surfaces are toned down (wood floor 0xa87a50, stone 0x968f84, white counter 0xaea696, whiteboard #b3aea4), no whole-area Bloom whiteout in daytime screenshots.
   ===================================================================== */

import { planFloor, modBox, MIN_FLOOR, FLOOR } from "./floorplan.js";
import { bx, cy, vplane, fplane, ctex, toonMat, glassMaterial, lightPool, glowSprite, mulberry32, Batches, isSharedMaterial, isSharedTexture, PALETTE } from "../../scene/style.js";
import { makeProps, clockAngles, COLORS } from "./props.js";
import * as plants from "../shared/plants.js";
import { buildBackdrop, buildGlassRain } from "./skyline.js";
import { usageTvs } from "./usage-tvs.js";
const R = () => globalThis.THREE;
const PI = Math.PI;

export const INTERIOR_EMISSIVE = 0x3a2412;
const easeIO = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

/**
 * buildFloor(ctx, { w, d, detail = 3, center = { x: 0, z: 0 } })
 *   ctx: { scene, lights: LightRegistry, fader: Fader, weather?: Weather, now?: () => Date }
 * → { group, plan, w, d, s, detail, center, floorY: 0, freeRect, hub, zoneRects, entrance, doors, outdoor,
 *     update(dt, t), setDoorOpen(i, open), setModSlot(which, spec), modSlotGroup(which), pickModEntry(raycaster), dispose() }
 *   (all rects / points in world x, z)
 */
export function buildFloor(ctx, { w = 20, d = 20, detail = 3, center = { x: 0, z: 0 } } = {}) {
  const T = R();
  if (w < MIN_FLOOR.w || d < MIN_FLOOR.d) { console.warn(`floor ${w}×${d} below ${MIN_FLOOR.w}×${MIN_FLOOR.d}; clamped`); w = Math.max(w, MIN_FLOOR.w); d = Math.max(d, MIN_FLOOR.d); }
  detail = Math.max(1, Math.min(3, Math.round(detail)));
  const P = planFloor(w, d), F = FLOOR;
  const s = Math.max(w, d) / 20;
  const { L, R: Rx, B, N } = P;
  const scene = ctx.scene;
  const group = new T.Group(); group.name = "office-floor";
  group.position.set(center.x, 0, center.z);
  scene.add(group);
  group.updateMatrixWorld(true);

  // ---- ownership: everything this build creates is freed by dispose()
  const owned = new Set(), lamps = [], faderMats = [], faderHide = [], roofs = [];
  // while a plot's contents are being built, what they own and the instances they add go to that plot's own sets (setModSlot frees them alone)
  let areaOwned = null, areaBatches = null;
  const own = (x) => { if (x) (areaOwned ?? owned).add(x); return x; };
  const warmC = new Map();
  const warm = (c) => {
    if (!warmC.has(c)) { const wm = toonMat({ color: c, emissive: INTERIOR_EMISSIVE, emissiveIntensity: 1 }); owned.add(wm); warmC.set(c, wm); }   // floor-wide even when first asked for during a plot build
    return warmC.get(c);
  };
  const batches = new Batches();
  const leaf = plants.makeLeafKit();
  const frost = own(new T.MeshBasicMaterial({ color: 0xe8eef4, transparent: true, opacity: 0.38, depthWrite: false, side: T.DoubleSide }));
  const K = {
    detail, own, warm, leaf, plants, glass: glassMaterial(), frost,
    I: (type, p, ...a) => { p.updateWorldMatrix(true, false); (areaBatches ?? batches).I(type, p, ...a); },
    pick: (arr, rnd) => arr[Math.floor(rnd() * arr.length)],
    bookColors: [0xc4513a, 0x3a68d4, 0x1c9c8c, 0xd8a23a, 0x6a5444, 0xe6e1d7, 0x7a8aa8, 0x8a6a8e, 0x2e3242],
    candy: PALETTE.candy.map((c) => parseInt(c.slice(1), 16)),
  };
  const props = makeProps(K);
  const rnd = mulberry32(0xf3f3);

  // =============================================================== big masses
  // slab + wood floor + lobby stone
  bx(group, w, F.slabT, d, warm(0x8f8778), 0, -F.slabT, 0, 0.026);
  const plank = own(ctex(256, 256, (g) => {
    g.fillStyle = "#b8b8b8"; g.fillRect(0, 0, 256, 256);
    const r2 = mulberry32(0x9a);
    for (let row = 0; row < 16; row++) {
      let x = -r2() * 120;
      while (x < 256) { const len = 70 + r2() * 90, v = 165 + Math.floor(r2() * 50); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x + 1, row * 16 + 1, len - 2, 14); x += len; }
      g.fillStyle = "#7a7a7a"; g.fillRect(0, row * 16 + 15, 256, 1);
    }
  }));
  plank.wrapS = plank.wrapT = T.RepeatWrapping; plank.repeat.set(w / 1.6, d / 1.6);
  const floorMat = own(toonMat({ map: plank, color: 0xa87a50, emissive: INTERIOR_EMISSIVE, emissiveIntensity: 1 }));
  warmC.set("floor", floorMat);
  fplane(group, w - 0.04, d - 0.04, floorMat, 0, 0.003, 0);
  const lobbyX0 = P.core.x1, lobbyX1 = P.waiting.x1 + 0.3, lobbyZ0 = N - F.front;
  const stone = own(ctex(128, 128, (g) => {
    g.fillStyle = "#cfcfcf"; g.fillRect(0, 0, 128, 128); g.fillStyle = "#9a9a9a";
    for (let i = 0; i <= 2; i++) { g.fillRect(i * 64, 0, 2, 128); g.fillRect(0, i * 64, 128, 2); }
  }));
  stone.wrapS = stone.wrapT = T.RepeatWrapping; stone.repeat.set((lobbyX1 - lobbyX0) / 1.2, (N - lobbyZ0) / 1.2);
  const stoneMat = own(toonMat({ map: stone, color: 0x968f84, emissive: INTERIOR_EMISSIVE, emissiveIntensity: 1 }));
  warmC.set("stone", stoneMat);
  // 3 mm over the veneer like the veneer over the slab, and no polygon offset: a slope-scaled offset pulled the stone
  // over the waiting rug (its border top is 0.012) when the camera looks down at an angle
  fplane(group, lobbyX1 - lobbyX0, N - lobbyZ0 - 0.02, stoneMat, (lobbyX0 + lobbyX1) / 2, 0.006, (lobbyZ0 + N) / 2 - 0.01);

  // tower facade below the slab, fading out (no tray: it is the building)
  const facadeSide = (len, ry, x, z) => {
    const tex = own(ctex(Math.min(2048, Math.round(len * 32)), 256, (g, cw, ch) => {
      const ppu = cw / len, grd = g.createLinearGradient(0, 0, 0, ch);
      g.fillStyle = "#5a6078"; g.fillRect(0, 0, cw, ch * 0.09);                       // spandrel under the slab
      g.fillStyle = "#8494b2"; g.fillRect(0, ch * 0.09, cw, ch * 0.5);                // glass of the floor below
      g.fillStyle = "#5a6078"; g.fillRect(0, ch * 0.59, cw, ch * 0.09);
      g.fillStyle = "#8494b2"; g.fillRect(0, ch * 0.68, cw, ch * 0.32);
      g.fillStyle = "#3a4053";
      for (let u = 0; u < len; u += F.mullion) g.fillRect(u * ppu, 0, 3, ch);
      grd.addColorStop(0, "rgba(0,0,0,0)"); grd.addColorStop(0.55, "rgba(0,0,0,0)"); grd.addColorStop(1, "rgba(0,0,0,1)");
      g.globalCompositeOperation = "destination-out"; g.fillStyle = grd; g.fillRect(0, 0, cw, ch);
    }));
    const m = own(toonMat({ map: tex, transparent: true, depthWrite: false }));
    const pl = vplane(group, len, 7, m, x, -F.slabT - 3.5, z, ry);
    pl.renderOrder = 1;
  };
  facadeSide(w, 0, 0, N + 0.03); facadeSide(w, PI, 0, B - 0.03);
  facadeSide(d, PI / 2, Rx + 0.03, 0); facadeSide(d, -PI / 2, L - 0.03, 0);

  // curtain walls (−z, −x): sill, mullions, transom, glass
  const frameC = COLORS.dark;
  const coreZ0 = P.core.z0;
  bx(group, w, 0.14, 0.18, frameC, 0, 0, B + 0.09, 0.012);
  bx(group, w, 0.12, 0.18, frameC, 0, F.ceilY - 0.12, B + 0.09, 0.012);
  // the glass runs down the mullions' centre line (inside them, the sill and the transom): on their outer faces (B + 0.02)
  // it lay in the same plane as every mullion's face and z-fought with it
  vplane(group, w, F.ceilY, K.glass, 0, F.ceilY / 2, B + 0.08);
  for (const x of P.mullions.back) bx(group, 0.07, F.ceilY - 0.26, 0.12, frameC, Math.max(L + 0.035, Math.min(Rx - 0.035, x)), 0.14, B + 0.08, 0.012);
  const lw = coreZ0 - B;
  bx(group, 0.18, 0.14, lw, frameC, L + 0.09, 0, B + lw / 2, 0.012);
  bx(group, 0.18, 0.12, lw, frameC, L + 0.09, F.ceilY - 0.12, B + lw / 2, 0.012);
  vplane(group, lw, F.ceilY, K.glass, L + 0.08, F.ceilY / 2, B + lw / 2, PI / 2);
  for (const z of P.mullions.left) if (z < coreZ0 - 0.05) bx(group, 0.12, F.ceilY - 0.26, 0.07, frameC, L + 0.08, 0.14, Math.max(B + 0.035, z), 0.012);
  // a column on the glass line stands 1.5 cm proud of it: its outer face would otherwise lie in the plane of the sill's and
  // transom's outer faces (z = B / x = L) and z-fight with them where they cross it
  const PROUD = 0.015;
  for (const c of P.columns) {
    const x0 = c.x0 <= L + 1e-6 ? c.x0 - PROUD : c.x0, z0 = c.z0 <= B + 1e-6 ? c.z0 - PROUD : c.z0;
    bx(group, c.x1 - x0, F.ceilY, c.z1 - z0, warm(0xd2cabb), (x0 + c.x1) / 2, 0, (z0 + c.z1) / 2, 0.026);
  }

  // cut-away sides (+z, +x): low sill with stubs of the curtain wall (≤ 0.45)
  // both stand 1 cm proud on the outside (x = Rx, z = B): at the far corner the +x sill overlaps the end of the curtain wall's
  // sill, and with their outer faces in the same planes the two z-fought there
  const sillC = warm(0xb8b2a6), P1 = 0.01;
  bx(group, Rx + P1 - P.core.x1, 0.3, 0.14, sillC, (P.core.x1 + Rx + P1) / 2, 0, N - 0.07, 0.016);
  bx(group, 0.14 + P1, 0.3, d - 0.14 + P1, sillC, Rx - 0.07 + P1 / 2, 0, (B - P1 + N - 0.14) / 2, 0.016);
  if (detail >= 2) {
    for (const x of P.mullions.back) if (x > P.core.x1 + 0.1 && x < Rx - 0.1) bx(group, 0.07, 0.45, 0.1, frameC, x, 0, N - 0.07, 0);
    for (const z of P.mullions.left) if (z > B + 0.1 && z < N - 0.1) bx(group, 0.1, 0.45, 0.07, frameC, Rx - 0.07, 0, z, 0);
  }

  // dollhouse ceiling bands (fade group, §8): own materials, tube lights hidden when faded, roofs stop rain/snow
  const fadeMat = (m) => { own(m); faderMats.push(m); ctx.fader?.material(m); return m; };
  const ceilMat = fadeMat(toonMat({ color: 0x8f939f }));
  const ceilOl = fadeMat(new T.MeshBasicMaterial({ color: 0x15111f, side: T.BackSide }));
  const trimMat = fadeMat(toonMat({ color: 0x6f7486 }));
  const tubeMat = own(new T.MeshBasicMaterial({ color: 0xffffff }));
  const tubePools = [];
  // the meeting room's ceiling is its own group: a mod that takes the room without its glass removes it (setModSlot)
  const meetCeil = new T.Group(); meetCeil.name = "ceil-meeting"; group.add(meetCeil);
  let meetRoof = null;
  for (const c of P.ceilings) {
    const cw = c.x1 - c.x0, cd = c.z1 - c.z0, cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2;
    const cp = c.name === "ceil-meeting" ? meetCeil : group;
    const m = bx(cp, cw, F.ceilT, cd, ceilMat, cx, F.ceilY, cz, 0.026, ceilOl);
    m.castShadow = true;
    roofs.push({ x0: c.x0 + center.x, x1: c.x1 + center.x, z0: c.z0 + center.z, z1: c.z1 + center.z, y: F.ceilY + F.ceilT });
    if (c.name === "ceil-meeting") meetRoof = roofs[roofs.length - 1];
    // tube lights under the band, along its long axis
    const along = cw >= cd, n = Math.max(1, Math.floor((along ? cw : cd) / 2.4));
    for (let i = 0; i < n; i++) {
      const u = (along ? c.x0 : c.z0) + ((along ? cw : cd) * (i + 0.5)) / n;
      const tx = along ? u : cx, tz = along ? cz : u;
      const tube = bx(cp, along ? 1.1 : 0.1, 0.03, along ? 0.1 : 1.1, tubeMat, tx, F.ceilY - 0.035, tz, 0);
      faderHide.push(tube); ctx.fader?.hideWhenFaded(tube);
      // the pool spills from under the band into the room (the light falls inward from the window-side ceiling)
      const inX = c.name === "ceil-left" ? 0.9 : 0, inZ = c.name === "ceil-back" ? 0.9 : 0;
      const pool = lightPool(along ? 1.4 : 1.1, along ? 1.1 : 1.4, 0xffe6c0, 0.25, 0, 0.026);
      pool.position.x = tx + inX; pool.position.z = tz + inZ; cp.add(pool); tubePools.push(pool);
    }
  }
  // linear light along the inner lower edge of the back and left bands (seen from the camera; a tube, §7 may be white)
  const strip = own(new T.MeshBasicMaterial({ color: 0xffe6c0 }));
  const s1 = bx(group, w - 0.2, 0.035, 0.05, strip, 0, F.ceilY - 0.04, B + F.ceilBand + 0.03, 0);
  const s2 = bx(group, 0.05, 0.035, coreZ0 - B - F.ceilBand - 0.2, strip, L + F.ceilBand + 0.03, F.ceilY - 0.04, (B + F.ceilBand + coreZ0) / 2, 0);
  for (const o of [s1, s2]) { faderHide.push(o); ctx.fader?.hideWhenFaded(o); }
  // trim along the inner edge of the bands (reads as the cut floor above)
  if (detail >= 2) {
    bx(group, w, 0.08, 0.1, trimMat, 0, F.ceilY + F.ceilT, B + F.ceilBand - 0.05, 0);
    bx(group, 0.1, 0.08, coreZ0 - B - F.ceilBand, trimMat, L + F.ceilBand - 0.05, F.ceilY + F.ceilT, (B + F.ceilBand + coreZ0) / 2, 0);
  }

  // =============================================================== amenities
  const hubR = P.hub, hcx = (hubR.x0 + hubR.x1) / 2, hcz = (hubR.z0 + hubR.z1) / 2;
  const hub = props.hub(group, hcx, hcz);
  const lounge = props.lounge(group, P.lounge);
  const pantry = props.pantry(group, P.pantry);
  props.printerCorner(group, P.printer);
  const core = props.elevatorCore(group, P.core, P.doors, F.ceilY);
  const receptionPick = props.reception(group, P.reception).getObjectByName("reception-pick");
  props.waiting(group, P.waiting);

  // fillers: window side (−z), left glass (−x), right edge (+x); the two plots (near corner, meeting room) are built by buildArea below
  if (detail >= 2) {
    P.backFill.forEach((r, i) => {
      const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
      if (i % 2 === 0) plants.monstera(group, leaf, cx, cz, 1.05, 100 + i, 0xb8673e);
      else props.bookshelf(group, cx, cz - 0.3, 0, Math.min(1.1, r.x1 - r.x0), 1.4, 200 + i);
    });
    P.leftFill.forEach((r, i) => {
      const cz = (r.z0 + r.z1) / 2, len = r.z1 - r.z0;
      if (i % 3 === 1) { plants.fiddleFig(group, leaf, L + 0.5, cz - 0.2, 1.75, 300 + i); plants.snakePlant(group, leaf, L + 0.5, cz + 0.45, 0.7, 310 + i, 0xe6e1d7); }
      else props.credenza(group, L + 0.45, cz, PI / 2, len, 0.78, 320 + i);
    });
    // the long planter and the bench along the front glass between waiting and the near plot (when they fit there)
    const front = new T.Group(); front.name = "front-fill"; group.add(front);
    for (const r of P.frontFill) {
      const cz = (r.z0 + r.z1) / 2;
      if (r.kind === "planter") props.planterBox(front, r.x0, r.x1, cz, 500);
      else props.bench(front, (r.x0 + r.x1) / 2, cz, PI, r.x1 - r.x0);
    }
    P.rightFill.forEach((r, i) => {
      const cz = (r.z0 + r.z1) / 2, len = r.z1 - r.z0;
      if (i % 2 === 1) { plants.snakePlant(group, leaf, Rx - 0.5, cz - 0.3, 0.85, 400 + i, 0x3a3f4f); plants.snakePlant(group, leaf, Rx - 0.5, cz + 0.35, 0.65, 410 + i, 0xb8673e); }
      else props.credenza(group, Rx - 0.45, cz, -PI / 2, len, 0.78, 420 + i);
    });
  }

  // =============================================================== plots (near corner, meeting room): default content or taken by a mod
  // Each plot's contents live in their own group (`plot-near`, `plot-meeting`) with their own owned resources and instanced
  // batches, so setModSlot rebuilds one plot alone. A taken plot gets the office tile floor edge to edge and an empty group at
  // the centre of its mod box (world coordinates, y 0) for the model to fill.
  const areas = {};
  let roofsLive = false;
  const toStatic = (root) => {
    root.updateMatrixWorld(true);
    root.traverse((o) => { o.matrixAutoUpdate = false; });
  };
  // the mod-area tiles' thickness; a mod model stands on top of them, so its y 0 is the tile surface
  const TILE_T = 0.012;
  const tileFloor = (parent, r) => {
    const tw = r.x1 - r.x0, td = r.z1 - r.z0;
    const tex = own(ctex(128, 128, (g) => {
      g.fillStyle = "#d4d4d4"; g.fillRect(0, 0, 128, 128);
      g.fillStyle = "#a8a8a8";
      for (let i = 0; i <= 2; i++) { g.fillRect(i * 64, 0, 2, 128); g.fillRect(0, i * 64, 128, 2); }
      g.fillStyle = "#e4e4e4"; g.fillRect(4, 4, 56, 2); g.fillRect(68, 68, 56, 2);   // a little sheen on two tiles
    }));
    tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.repeat.set(tw / 1.2, td / 1.2);
    // the lobby stone's warm grey, a touch deeper, so the plot reads as part of the floor rather than a bright patch
    const m = own(toonMat({ map: tex, color: 0x8c857a, emissive: INTERIOR_EMISSIVE, emissiveIntensity: 1 }));
    return bx(parent, tw, TILE_T, td, m, (r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2, 0);
  };
  const nearDefault = (parent, r) => {
    if (detail < 2) return;
    // along the front edge, only when the strip beside waiting is too short for them (P.nearKeeps): the planter, then
    // the bench facing the room
    if (P.nearKeeps.includes("planter")) props.planterBox(parent, r.x0 + 0.3, r.x0 + 1.5, r.z1 - 0.6, 500);
    if (P.nearKeeps.includes("bench")) props.bench(parent, r.x0 + 2.25, r.z1 - 0.6, PI, 1.1);
    // the plants and umbrella stand exactly where the near corner always had them: a 2.4 × 2.4 square in the +x/+z
    // corner (monstera in the corner, fig on the front glass, snake plant on the right wall, umbrella stand inside)
    const nc = { x0: r.x1 - 2.4, x1: r.x1, z0: r.z1 - 2.4, z1: r.z1 };
    plants.monstera(parent, leaf, nc.x1 - 0.75, nc.z1 - 0.75, 1.35, 601, 0xb8673e);
    plants.fiddleFig(parent, leaf, nc.x0 + 0.6, nc.z1 - 0.5, 1.9, 602, 0xe6e1d7);
    plants.snakePlant(parent, leaf, nc.x1 - 0.5, nc.z0 + 0.45, 0.8, 603, 0x3a3f4f);
    cy(parent, 0.13, 0.12, 0.5, warm(COLORS.charcoal), nc.x0 + 0.45, 0, nc.z0 + 0.5, 0.012, 14);   // umbrella stand
    if (detail >= 3) for (let k = 0; k < 3; k++) K.I("cyl", parent, nc.x0 + 0.42 + k * 0.04, 0.6, nc.z0 + 0.48 + (k - 1) * 0.04, 0.03, 0.7, 0.03, [0x3a68d4, 0xc4513a, 0x2e3242][k], 0.08 * (k - 1), 0, 0.1);
  };
  /** Free a plot's contents: geometry, owned materials/textures, instanced parts. */
  // resources the whole floor shares (leaf kit, cached warm materials, frost) and everything the rest of the floor's meshes use: never freed by a plot
  const keptElsewhere = () => {
    const keep = new Set([...Object.values(leaf.geos), ...leaf.mon, ...leaf.fig, ...leaf.snake, leaf.stem, ...leaf.textures, ...warmC.values(), frost]);
    group.traverse((o) => {
      keep.add(o.geometry);
      for (const m of [o.material].flat()) if (m) { keep.add(m); for (const k of ["map", "alphaMap", "emissiveMap"]) if (m[k]) keep.add(m[k]); }
    });
    return keep;
  };
  const freeTree = (root, ownedSet, keep = new Set()) => {
    const mats = new Set(), texs = new Set();
    root.traverse((o) => {
      if (!o.isSprite && o.geometry && !keep.has(o.geometry)) o.geometry.dispose();
      for (const m of [o.material].flat()) {
        if (!m || isSharedMaterial(m) || keep.has(m)) continue;
        mats.add(m);
        for (const k of ["map", "alphaMap", "emissiveMap"]) if (m[k] && !isSharedTexture(m[k]) && !keep.has(m[k])) texs.add(m[k]);
      }
    });
    for (const x of ownedSet) if (!keep.has(x)) (x.isTexture ? texs : x.isMaterial ? mats : null)?.add(x);
    for (const m of mats) m.dispose();
    for (const t of texs) t.dispose();
  };
  const freeArea = (a) => {
    if (!a.content) return;
    group.remove(a.content);
    const keep = keptElsewhere();
    freeTree(a.content, a.owned, keep);
    a.batches.dispose();
    a.content = null;
  };
  function buildArea(which, spec) {
    const a = areas[which] ??= { content: null, mod: null, owned: null, batches: null };
    freeArea(a);
    const plot = P.plots[which];
    const content = new T.Group(); content.name = `plot-${which}`; group.add(content);
    a.content = content; a.owned = new Set(); a.batches = new Batches();
    areaOwned = a.owned; areaBatches = a.batches;
    try {
      // near: tiles only under the mod box; the 0.2 rim around it keeps the office floor
      if (which === "near") { tileFloor(content, modBox(plot, "near")); if (!spec) nearDefault(content, plot); }
      else {
        if (spec) tileFloor(content, plot);                    // the carpet is part of the default furniture
        props.meetingRoom(content, plot, plot.door, spec ? { furniture: false, glass: spec.glass !== false } : {});
      }
    } finally { areaOwned = null; areaBatches = null; }
    group.updateMatrixWorld(true);
    for (const im of a.batches.build(scene)) { im.updateMatrix(); im.matrixAutoUpdate = false; }
    toStatic(content);
    if (which === "meeting") {
      const glass = !spec || spec.glass !== false;
      if (glass) group.add(meetCeil); else group.remove(meetCeil);
      const wr = ctx.weather?.roofs;
      if (roofsLive && wr) { const at = wr.indexOf(meetRoof); if (glass && at < 0) wr.push(meetRoof); else if (!glass && at >= 0) wr.splice(at, 1); }
    }
    if (spec) {
      if (!a.mod) {
        const box = modBox(plot, which);
        a.mod = new T.Group(); a.mod.name = `mod-${which}`;
        a.mod.position.set((box.x0 + box.x1) / 2 + center.x, TILE_T, (box.z0 + box.z1) / 2 + center.z);   // on the tiles
        // a model's +z is the side people walk up to: the meeting room's door is on +z, but the near plot sits on the
        // front edge and people come from the office behind it (-z), so it is turned half round (the box is symmetric)
        if (which === "near") a.mod.rotation.y = Math.PI;
        scene.add(a.mod);
      }
    } else if (a.mod) { scene.remove(a.mod); a.mod = null; }
    return a.mod;
  }
  buildArea("near", null);
  buildArea("meeting", null);

  // =============================================================== lights (§11 registry; floor uses 5 point lights)
  const reg = (spec) => { if (!ctx.lights) return null; const l = ctx.lights.add({ type: "shop", cycle: false, on: true, ...spec }); lamps.push(l); return l; };
  const pointOf = (id) => {
    const l = P.lights.find((x) => x.id === id);
    return { color: l.color, intensity: l.intensity, distance: l.distance, x: l.x, y: l.y, z: l.z, parent: group };
  };
  // §7: every light source gets an additive glow sprite and a floor pool (pools sit at floor + 0.026 + 0.015)
  const halo = (id, rx, rz, op, spriteSize = 0.8) => {
    const l = P.lights.find((x) => x.id === id);
    const sp = glowSprite(l.color, spriteSize, 0.5); sp.position.set(l.x, Math.min(l.y, F.ceilY - 0.45), l.z); group.add(sp);
    const pool = lightPool(rx, rz, l.color, op, 0, 0.026); pool.position.x = l.x; pool.position.z = l.z; group.add(pool);
    return { sprites: [sp], pools: [pool] };
  };
  reg({ name: "hub", point: pointOf("hub"), glows: hub.glows, sprites: hub.sprites, pools: hub.pools });
  reg({ name: "pantry", point: pointOf("pantry"), glows: pantry.vend, ...halo("pantry", 1.8, 1.4, 0.27) });
  reg({ name: "meeting", point: pointOf("meeting"), ...halo("meeting", 2.0, 1.4, 0.26) });
  reg({ name: "lounge", point: pointOf("lounge"), glows: lounge.lamp.glows, sprites: lounge.lamp.sprites, pools: lounge.lamp.pools });
  reg({ name: "lobby", point: pointOf("lobby"), ...halo("lobby", 1.9, 1.5, 0.27) });
  reg({ name: "interior", glows: [tubeMat, strip], pools: tubePools, emissives: [...warmC.values()] });

  // =============================================================== motion
  // coffee steam (§11 smoke and steam)
  const steamTex = own(ctex(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,.8)"); r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  }));
  const steam = [];
  if (detail >= 2) for (let i = 0; i < 12; i++) {
    const sp = new T.Sprite(own(new T.SpriteMaterial({ map: steamTex, color: 0xd8dde6, transparent: true, opacity: 0, depthWrite: false })));
    sp.visible = false; group.add(sp); steam.push({ sp, age: 99, life: 2.5, dx: 0 });
  }
  let steamT = 0;

  // the window view + glass rain
  const backdrop = buildBackdrop(group, { hx: P.hx, hz: P.hz, s, detail });
  const glassRain = buildGlassRain(group, [
    { axis: "z", at: B - 0.03, a0: L + 0.4, a1: Rx - 0.1 },
    { axis: "x", at: L - 0.03, a0: B + 0.4, a1: coreZ0 - 0.1 },
  ]);

  const built = batches.build(scene);

  // static matrices (perf): everything is placed once; only these move, so only they keep matrixAutoUpdate
  group.updateMatrixWorld(true);
  const dynamic = new Set([
    ...steam.map((p) => p.sp), ...backdrop.dynamic, ...core.clock.dynamic,
    ...core.leaves.flatMap((l) => [l.L, l.Rr]), ...(lounge.cat ? [lounge.cat.body] : []),
  ]);
  group.traverse((o) => { o.matrixAutoUpdate = dynamic.has(o); });
  for (const im of built) { im.updateMatrix(); im.matrixAutoUpdate = false; }

  // =============================================================== API (world coordinates)
  const toWorld = (r) => ({ name: r.name, x0: r.x0 + center.x, x1: r.x1 + center.x, z0: r.z0 + center.z, z1: r.z1 + center.z });
  const outdoor = {
    rects: [
      { x0: L - 6 * s + center.x, x1: Rx + 1 + center.x, z0: B - 6 * s + center.z, z1: B - 0.3 + center.z },
      { x0: L - 6 * s + center.x, x1: L - 0.3 + center.x, z0: B - 0.3 + center.z, z1: N + 1 + center.z },
    ],
    top: 9, bottom: -12,
  };
  for (const r of roofs) ctx.weather?.roofs?.push(r);
  roofsLive = true;
  let preset = null, fogNow = null, disposed = false;
  const tvs = usageTvs(group, P, ctx.fader);
  const now = ctx.now ?? (() => new Date());

  const api = {
    group, plan: P, w, d, s, detail, center: { ...center }, floorY: 0, minFloor: MIN_FLOOR,
    /** The open middle. hubInside: true — the hub stands at its centre; F4 places zones in zoneRects only. */
    freeRect: { ...toWorld(P.freeRect), hubInside: true }, hub: toWorld(P.hub), zoneRects: P.zoneRects.map(toWorld),
    entrance: [P.entrance[0] + center.x, P.entrance[1] + center.z],
    doors: P.doors.map((dd) => ({ i: dd.i, x: dd.x + center.x, z: (dd.z0 + dd.z1) / 2 + center.z, face: dd.face })),
    outdoor, backdrop, glassRain, logo: core.logo,
    /** Open (true) or close one elevator door (0 or 1); animates over 0.9 s. */
    setDoorOpen(i, open) { const l = core.leaves[i]; if (l) l.target = open ? 1 : 0; },
    update(dt, t) {
      if (disposed) return;
      const name = ctx.weather?.name ?? "day";
      if (name !== preset) {
        preset = name; backdrop.setPreset(name); glassRain.active = name === "rainNight";
      }
      // fog weather: the far ring and Tokyo Tower take no scene fog, so they are veiled in the fog's colour instead
      const fog = ctx.weather?.overlay?.fog ?? null, fogC = ctx.weather?.preset?.fog?.color ?? 0, fogKey = `${fog}:${fogC}`;
      if (fogKey !== fogNow) { fogNow = fogKey; backdrop.setFog(fog, fogC); }
      backdrop.update(dt);
      glassRain.update(dt);
      core.clock.set(clockAngles(now()));
      lounge.cat?.update(t);
      for (const l of core.leaves) {
        if (l.open !== l.target) {
          l.open = l.target > l.open ? Math.min(l.target, l.open + dt / 0.9) : Math.max(l.target, l.open - dt / 0.9);
          const k = easeIO(l.open) * (l.dw / 2 - 0.02);
          l.L.position.z = l.z - l.dw / 4 - k; l.Rr.position.z = l.z + l.dw / 4 + k;
        }
      }
      if (steam.length) {
        steamT += dt;
        if (steamT >= 0.35) {
          steamT = 0;
          const p = steam.find((x) => x.age >= x.life);
          if (p) { p.age = 0; p.life = 2 + rnd(); p.dx = (rnd() - 0.5) * 0.1; p.sp.visible = true; }
        }
        const [sx, sy, sz] = pantry.steamAt;
        for (const p of steam) {
          if (p.age >= p.life) { p.sp.visible = false; continue; }
          p.age += dt;
          const k = Math.min(1, p.age / p.life);
          p.sp.position.set(sx + p.dx * k + Math.sin(p.age * 3) * 0.02, sy + k * 0.55, sz);
          const sc = 0.12 + (0.67 - 0.12) * k;
          p.sp.scale.set(sc * 0.6, sc * 0.6, 1);
          p.sp.material.opacity = Math.sin(PI * k) * 0.3;
        }
      }
    },
    /** Take a plot for a mod (spec { glass }) or give it back (null): returns the mod's empty group (world coordinates, at the mod box centre) or null. */
    setModSlot(which, spec) {
      if (disposed || !areas[which]) return null;
      return buildArea(which, spec ?? null);
    },
    /** What is left of the agent subscriptions (theme.d.ts Usage[]), on three TVs over the lounge. */
    setUsage(list) { if (!disposed) tvs.setUsage(list); },
    modSlotGroup(which) { return areas[which]?.mod ?? null; },
    /** The reception computer's click box (its extent, for what is shown above it), or null. */
    get modEntry() { return disposed ? null : receptionPick ?? null; },
    /** The reception computer's click box under the ray: { distance } or null. */
    pickModEntry(raycaster) {
      if (disposed || !receptionPick) return null;
      const hit = raycaster.intersectObject(receptionPick, false)[0];
      return hit ? { distance: hit.distance } : null;
    },
    dispose() {
      if (disposed) return;
      disposed = true; tvs.dispose();
      group.add(meetCeil);                                      // a ceiling taken off by setModSlot is freed with the rest
      for (const a of Object.values(areas)) { a.batches.dispose(); if (a.mod) scene.remove(a.mod); freeTree(new T.Group(), a.owned); }
      for (const l of lamps) ctx.lights?.remove(l);
      for (const m of faderMats) ctx.fader?.delete(m);
      for (const o of faderHide) ctx.fader?.delete(o);
      if (ctx.weather?.roofs) ctx.weather.roofs = ctx.weather.roofs.filter((r) => !roofs.includes(r));
      backdrop.dispose(); glassRain.dispose(); batches.dispose(); leaf.dispose();
      scene.remove(group);
      const mats = new Set(), texs = new Set();
      group.traverse((o) => {
        if (!o.isSprite) o.geometry?.dispose();                 // sprite geometry is shared inside three r128
        for (const m of [o.material].flat()) {
          if (!m || isSharedMaterial(m)) continue;
          mats.add(m);
          for (const k of ["map", "alphaMap", "emissiveMap"]) if (m[k] && !isSharedTexture(m[k])) texs.add(m[k]);
        }
      });
      for (const x of owned) (x.isTexture ? texs : x.isMaterial ? mats : null)?.add(x);
      for (const m of mats) m.dispose();
      for (const t of texs) t.dispose();
      owned.clear(); lamps.length = 0;
    },
  };
  api.update(0, 0);
  return api;
}

export { MIN_FLOOR };
