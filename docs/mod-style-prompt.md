# Shin Azabu mod area · fixed style prompt

Give this whole file to the agent that builds your mod's area model. Fill in section 1 only. Section 1 is **your
design**: what the area is, what the entry object is, how it shows unread items, what happens when one arrives. The rest
of the file is the office's **style**: it decides how things look and fit, never what they are. It is what makes your
area look like part of the office. It follows the office's own style spec (cel-shaded miniature,
"Prompt v4"), cut down to what a mod area needs.

## 1. This area (fill in only this section)

Write as much or as little as you like: the agent builds what you write as written, and fills in only what you leave
empty, from the mod's own world.

- Mod and what it does (one line):
- Area: near (default; at most 1.2 m tall, also fits the meeting room) / meeting (up to 2.6 m, meeting room only):
- Entry object (the one thing people click to open the mod's panel):
- How unread items show (1 to 5 steps, bound to the unread count):
- What happens when an item arrives (one short clip):
- Story of the corner (who works here, what is lying around; one or two lines):
- Output folder (default `examples/mods/<id>/`, the folder name is the mod id):

## 2. Process (in this order)

**Section 1 decides what; sections 3–10 decide how it looks.** Build the author's design as written: never swap the
author's entry object, unread display, arrival or story for an idea of your own, and never trim it to fit an example in
this file. When the design meets a style rule, keep the design and draw it within the rule: a fax that drops paper on
the floor keeps its paper on the floor, as a thin palette-white box, inside the box, falling in a short calm clip. If a
design truly cannot be drawn within a rule, build the closest you can and name the conflict in your report. The
examples in this file illustrate rules; they are not suggestions for your design.

1. **Fill the gaps.** Copy section 1 to the top of your build script. For each field left empty, choose one thing from
   the mod's own world and write it down in a line; leave the author's fields as they are.
2. **Plan before code.** At the top of your build script, first write the two directions of section 4 for this area:
   which side the office side is, which way the entry object faces, where the people who come to use it stand, and where its keeper works. Then write a footprint
   table as a comment: the walkways first (section 6), then every piece of furniture and every prop with its x range, z range and height range in metres, and
   which surface each small thing stands on. Check it against section 10 before writing any geometry.
3. **List the animation:** every moving part, the clip it belongs to, its length, and which state or event plays it
   (section 8).
4. **Write the build script** with the kit (section 3). Loops must compute their last item's position and check it is
   still in the box.
5. **Export, check, preview:**
   ```sh
   node <your folder>/build.mjs                     # writes area.glb
   node tools/mod-kit/check.mjs <your folder>       # the office's own checks: "ok: fits near, meeting (… triangles, … meshes)"
   node tools/mod-kit/preview.mjs <your folder>     # <folder>/preview-idle.png and preview-unread.png
   ```
   Run these from the Shin Azabu checkout.
6. **Look at both pictures** (the area is a small part of the frame: crop to it to judge detail). Compare them with the references in section 7. Ask: does it read as part of the office
   next to the bench and the planter? Could someone walk in from the office to the entry object and to each seat? Is
   any surface bare? Is the entry object obvious? Does the unread shot show the
   count at a glance? Then revise and run step 5 again. **At least two rounds**, even if the first looks fine.
7. **Never change the fixed values** in sections 3–10, and never change the author's design in section 1.

## 3. Technical frame (fixed)

- Build in Node with `tools/mod-kit/kit.mjs` (three.js r128, the office's own shapes):
  ```js
  import { fileURLToPath } from "node:url";
  import * as kit from "../../../tools/mod-kit/kit.mjs";   // from examples/mods/<id>/ to the checkout
  const T = await kit.loadThree();
  const scene = new T.Scene();
  const entry = kit.group(scene, "Entry");                 // a named group: the entry object, or a moving part
  kit.bx(entry, 0.9, 0.62, 0.62, "wood", 0, 0, 0);         // box w, h, d, palette key, x, y (bottom), z
  kit.cy(entry, 0.03, 0.03, 0.1, "teal", 0.3, 0.62, 0);    // cylinder rTop, rBottom, h, key, x, y, z[, segments]
  kit.rod(entry, [0, 0.6, 0], [0, 0.9, 0.1], 0.01, "charcoal");  // a rod between two points
  kit.props.mug(entry, 0.2, 0.62, 0.1, "accent1");          // small props: see the list below
  const clips = [];                                        // THREE.AnimationClip[] (section 8)
  await kit.exportGlb(scene, clips, fileURLToPath(new URL("area.glb", import.meta.url)));
  ```
- The whole kit, as its signatures (`p` is the parent group, `m`/`key` a palette key or a `kit.pal()` material,
  `ry` a turn about y in radians; every prop returns its group, which you may move, turn or scale):
  ```text kit
  kit.loadThree()
  kit.pal(key)
  kit.group(parent, name, x = 0, y = 0, z = 0)
  kit.bx(p, w, h, d, m, x, y, z)
  kit.cy(p, rt, rb, h, m, x, y, z, seg = 12)
  kit.rod(p, a, b, r, m, seg = 8)
  kit.ball(p, r, m, x, y, z)
  kit.props.mug(p, x, y, z, key = "white")
  kit.props.paperStack(p, x, y, z, ry = 0, n = 3)
  kit.props.books(p, x, y, z, ry = 0, n = 3, seed = 1)
  kit.props.cushion(p, x, y, z, ry = 0, key = "mustard")
  kit.props.deskLamp(p, x, y, z, ry = 0)
  kit.props.stickyNote(p, x, y, z, ry = 0, key = "candy2")
  kit.props.plant(p, x, z, h = 1.0, potKey = "offWhite", seed = 3)
  kit.props.rug(p, x, z, w, d, key = "terracotta", borderKey = "offWhite")
  kit.exportGlb(scene, clips, outPath)
  ```
  - `bx`, `cy` and the small props take y as the **bottom**: the floor (0) or the top of the surface they stand on.
    `ball` takes y as its **centre** (an apple on a 0.74 desk with r 0.04: y = 0.78).
  - `plant` and `rug` stand on the floor (no y). A plant is exactly `h` tall, leaves included; its leaves reach up to
    **0.64 h** from the pot's centre: keep the pot that far from the box's edges.
  - `rod` runs between two points `[x, y, z]` with radius `r`. A tilted rod's end sticks out by `r` around the point:
    keep both ends at least `r` above the floor and inside the box.
- Build anything else from `bx`, `cy`, `rod` and plain three.js meshes with `kit.pal(key)` materials.
- Clips are `THREE.AnimationClip`s of node position, rotation (quaternion) or scale tracks. Name the nodes you animate.
- Files in your folder: `build.mjs`, `area.glb`, `mod.json`, `icon.svg` (see `docs/mods.md` for `mod.json`). This
  prompt covers the area only: the mod's background process (`main`) and its `panel` are described in `docs/mods.md`;
  leave them out of `mod.json` until they exist.
- The model is refused if it breaks any limit: ≤ 20 000 triangles, ≤ 60 000 vertices, ≤ 500 meshes, ≤ 2 000 nodes,
  ≤ 5 MB; no lights, cameras, skinned meshes, instanced meshes, points, lines, sprites, morph targets.

## 4. The box (fixed)

- The model's origin is the centre of the mod box, on the floor. The box is **3.8 m along x by 3.0 m along z**:
  x ∈ [−1.9, 1.9], z ∈ [−1.5, 1.5].
- Height: **near ≤ 1.2 m**, meeting ≤ 2.6 m. A model of 1.2 m or less fits both.
- **Two directions, kept apart.** Every area has both; never let one decide the other.
  - **The office side, +z: how the area joins the office.** It is fixed. People come in from +z: in the meeting room
    that is the door side, toward the office; the near plot sits on the office's front edge, so the office turns its
    model half round and its +z faces the office. The **−z edge backs onto glass or a window**, like a wall.
    Everything about people using the area follows the office side: walkways, where someone stands or sits to use a
    thing, the mat in front of a counter, a visitor's chair, the approach to every seat.
  - **The display side: which way the entry object shows itself.** It is the design's choice. The camera looks down
    from outside the building's front-right corner: in the meeting room it sees the model's +z faces and +x sides; in
    the near plot (turned) it sees the **−z faces and −x sides**, over the glass. So in the near plot an entry object
    usually faces −z, and its unread display goes on its −z side or its top, where the camera sees it. What the entry
    object shows or puts out (a screen, a light, paper it drops) goes on its display side.
  - When the two point different ways, as they usually do in the near plot, each thing follows its own: the entry
    object can face the camera while the place where people come up to use it, and the path to it, stay on the office
    side, behind it. A mat for them goes where they stand, never on the display side because the entry faces there.
  - **Two kinds of people, one per side.** *Visitors* are the office people who come up to use the entry object: they
    arrive from and stand on the office side. The *keeper* is whoever tends the corner (refills the paper, files what
    came in): the keeper works on the display side. They are different people even when the design names neither.
- **Open sides and fronts follow who uses the thing.** Things for whoever tends the corner (the entry object's own
  supplies, the keeper's shelf or drawer) open toward the side where the keeper works, which is the display side in
  the near plot. Things everyone in the office shares (a cabinet of shared stock, a coat rack) open toward the office
  side. Do not move things onto table tops just so the camera sees them.
- Finish every side of everything: no bare backs.
- **No floor**: the office lays warm grey tiles under the box. Nothing below y = 0; a rug (1–2 cm) is fine.
- Everything stays inside the box in **every frame of every clip**.

## 5. Look (fixed)

- The office redraws every mesh in its cel-shaded style (3-step toon shading) and adds the dark outline itself. Do not
  model outlines, bevels for shading, or texture detail.
- **Colour only by palette key** (`kit.pal(key)` or a key string in the kit helpers). Other colours snap to the
  nearest key; textures are dropped (except a `screen:` material, which the kit cannot write in Node).

| Group | Keys |
| --- | --- |
| Wood (large surfaces) | `wood` #a07850, `woodDark` #6a5444, `woodLight` #c4a27c |
| Light (large surfaces, paper) | `white` #e6e1d7, `offWhite` #d8d2c6, `wall` #cfc7b8 |
| Metal and dark parts | `metal` #9aa0ad, `dark` #3a4053, `charcoal` #2e3242, `chair` #3b3f52 |
| Soft furnishing | `teal` #2f7a78, `mustard` #d29a3a, `terracotta` #c4673e, `sage` #8aa37a, `navy` #3a4f7a, `rose` #c98a8a |
| Accents (small things only) | `accent0` #1c9c8c, `accent1` #ff8f3a, `accent2` #3a68d4 |
| Candy (small things only) | `candy0`…`candy7`: #ff8a8a #ffd36e #7fd1ff #9be38f #f6a5ff #ff9f5a #6f8cff #5fd0b8 |

- Large surfaces in wood and the light keys; soft furnishing colours on cushions, chairs, a rug; accents and candy only on
  small things (book spines, a fruit, a cup). Interiors are bright and warm, never grey and cold.
- Shapes: simple solids only (box, cylinder, cone, sphere, icosahedron, extruded shape), detail by combination and
  layering. Round things stay round (no non-uniform scale on a cylinder).

## 6. Layout (fixed)

- Furniture is **tidy and square**, as in a real office (the pantry is neat). Life comes from the small things on it,
  not from crooked furniture.
- **Walkways first: people really walk in.** Plan the free floor before the furniture:
  - a clear path **at least 0.75 wide** from the +z edge to the entry object (to the side people use it from) and to
    every seat;
  - every seat can be reached and sat on (0.6 clear in front of it, or a desk chair tucked under its desk with 0.6
    clear behind it); 0.6 clear in front of every drawer and cabinet door;
  - no path squeezes between two pieces of furniture standing less than 0.75 apart;
  - things standing on the floor cover **at most about half** the box's floor. The rest is walkway and breathing room.
- Unless the design places them otherwise: storage and tall things stand against the −z edge, as furniture stands
  against a wall; seats and tables are islands with the walkway around them.
- Flat things the design puts on the floor (a sheet that fell, a mat) may lie in a walkway; nothing taller may.
- The entry object is used by visitors from the office side: there is a walkway from the +z edge to where they stand
  (section 4, two directions). Which way it faces is its display side, the design's choice.
- **No empty corners:** each corner of the box has something, from the design or the mod's world, or failing that a
  plant or a bin; kept out of the walkway.

## 7. Detail (fixed)

- Three levels: **big masses → medium parts → small things**, but the small level is light. Densest at the entry
  object, simpler toward the edges.
- **Drawn, not modelled.** The office is seen from afar, so it is drawn like a sketch: a shape you recognise by its
  silhouette, its colour and the outline the office adds. A mug is one cylinder; a book is one box; a stack of paper is
  a few thin boxes; a monitor is a box on a stand. No handles, knobs, buttons, cables, screws, seams or text unless they
  change the silhouette from afar. A small thing has **one to three parts**.
- **Density like the office's** (fixed, `check` reports it and notes when you go over): the whole area **at most
  2 000 triangles and 80 meshes**. The office's pantry and lounge come to about 900–1 500 triangles for an area this
  size; a `kit.props.plant` alone is about 1 000 triangles and 20 meshes. Triangles are what make an area look busy
  from afar: spend them on the design's own things first.
- **Lived-in, with few things:** **8–12 small things** in use, on the surfaces where the camera sees them, telling the
  author's story (or, if section 1 has none, the story of the mod's world and of whoever tends the corner). A few
  well-placed things beat many.
- **Something alive**, if the design has nothing that moves on its own: a plant with real leaves (`kit.props.plant`)
  or one slow idle loop.
- Shelves and cabinets are **open structures** (back + sides + top + shelves), with their contents standing on the
  shelves in front of the back, visible from the front. Never a solid block standing in for a shelf of things.
- Text and logos are original: no real brands.
- References (what the office looks like; look at them before you start and when you review your preview):
  - `docs/mod-style/pantry.png`: a neat counter run with a coffee machine, mugs in four colours, a fruit bowl, a
    microwave; a fridge with sticky notes; a vending machine; sorted bins; stools in three colours.
  - `docs/mod-style/lounge.png`: a sofa with two leaning cushions and a sleeping cat; armchairs in two colours; a
    coffee table with magazines and mugs; a rug; a floor lamp; a monstera.
  - `docs/mod-style/near-plot.png`: the near plot with the office's sample fax: correct scale and place, but **bare**:
    this is what to avoid.

## 8. Animation and states (fixed)

- Calm: clips are slow and small. No flashing, no spinning, nothing that moves all the time except one quiet idle
  loop. The design's own motion (a sheet falling, a flag rising) is drawn calm, not dropped.
- `mod.json` drives the clips (details in `docs/mods.md`): `states` (`idle` required; `unread` recommended), `events`
  (one-shot, e.g. `newMessage`), `bindings` (`{ "show": ["Item1", …, "Item5"], "count": "unread" }` shows the first n
  nodes; name the nodes after your own things).
- Parts of a moving thing are children of its group, so they move with it.
- An arrival that brings a new bound item lands on a different spot for each count, so make **one clip per
  count**: `arrive1` … `arriveN` (N = the binding's length), each ending where bound node 1 … N stands and hiding its
  moving copy at the end. Name them in one event with `{count}`: `"newMessage": { "play": "arrive{count}" }`. The
  mod sets the new unread count first and then triggers the event; the office plays the clip for that count, and the
  bound node appears as the copy lands. Counts over N play `arriveN`. Name the clips after your own motion; only
  `{count}` is fixed.

## 9. Scale (fixed, metres, from the office's furniture)

| Thing | Size |
| --- | --- |
| Desk top | 0.74 high |
| Counter / worktop | 0.86–0.90 high |
| Coffee table | 0.40 high |
| Chair / stool seat | 0.45 / 0.65 high |
| Sofa | seat 0.34, back 0.66, depth 0.86 |
| Low cabinet / credenza | 0.62–0.78 high, 0.48 deep |
| Mug | 0.10 high |
| A4 sheet | 0.21 × 0.29 |
| Book | 0.15–0.25 tall |
| Desk lamp | 0.42 high |
| Potted plant (floor) | 0.8–1.3 high (≤ 1.2 in the near plot) |

## 10. Placement and sanity (check before and after building)

- **In the box:** every part, including the last item of a loop, leaves, and every clip's extreme pose.
- **No overlap:** no two things intersect, except intended nesting (a mug on a desk, a book on a shelf). Things stand
  *on* surfaces: their bottom is the surface's top.
- **No coplanar faces:** a thing on a surface sits on it, not sunk into it; flat decals (a label) are at least
  2 mm above the surface. Neighbouring boxes do not share a face plane at corners: let one stick out 0.02.
- **Two directions:** the place where visitors stand to use the entry object, and anything for them (a mat, a chair),
  are on the office side; what the entry object shows or puts out is on its display side.
- **Walkways:** in the footprint table, trace the path from the +z edge to where visitors stand at the entry object and to every seat, and
  write down its narrowest width (at least 0.75). Check the 0.6 clearances of section 6, and that drawers and doors a
  clip opens have room to open.
- **Support:** everything raised stands on something (legs, a stand, a shelf).

## 11. Mood and output

- Mood: quiet and warm, a frozen moment of an anime office's everyday life: someone just stepped away from this corner.
- Output: the files of section 3 in the output folder, `check` passing, and the two preview pictures.
- Before you finish, confirm: `check` says ok and fits the area you chose; both previews show the area whole; you did
  at least two review rounds; every fixed value above is kept.
