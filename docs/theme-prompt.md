# Prompt: a theme of your own for Shin Azabu

Describe the place you would like your office to be, and let your own agent build it.

Give this whole file to an AI coding agent, with section 1 filled in, from a checkout of Shin Azabu. It builds a theme: another
place for the same office, with its own floor plan, furniture, light and view outside. Agents, seating, walking, the camera, mods
and all windows stay the office's own.

A theme is code. `check` and `preview` show whether it is good; they do not show that it is safe to run. That matters most for one
you did not have made yourself.

## 1. The design (you fill this in; leave out what you do not mind)

- **Used with:** herdr only, or Orca's bots too? With herdr only, leave out the next two; nothing will be missing. The office tells you if
  you change to a source your theme has no parts for.
- **Groups** (Orca): where the bots of a group chat come together: a table, a sofa corner, a carriage.
- **Working buddies** (helpers an agent has at work, sometimes twenty and more): what appears beside the agent (balloons on the chair,
  floating drones …), how one leaves when it is done (it flies up and bursts, goes through a portal …), and how a failed one looks.
- **Place:** what and where it is, in one or two sentences.
- **Style:** materials, colours, mood.
- **Layout:** how spaces lie (each space is a project with 1 to many agents); what happens as there are more of them.
- **Desk, seat, sign:** what an agent works at, sits on; how a space shows its name.
- **Secretary's corner**, and the object that opens the mods.
- **Idle spots:** where agents go when they have nothing to do (sofa, kitchen, window …).
- **Door:** where people come in and leave.
- **Two mod places:** `near` (up to 1.2 m high) and `meeting` (up to 2.6 m), and what stands there while no mod does.
- **Outside:** what one sees beyond the floor; what moves there; what rain, snow and fog look like.
- **Times of day:** the office's own (morning mist, day, dusk, night), or others, or always the same.
- **Logo:** where it hangs. One, not more.

## 2. How to work

1. Read `app/renderer/contracts/theme.d.ts` (the interface, every field explained) and `examples/themes/corridor/` (the smallest
   complete theme). You need nothing else from `app/`.
2. Fill the gaps in section 1 yourself, each with one thing from the place's own world, and write them down. Never change what the
   person wrote.
3. Plan on paper first: a table of every area with its x and z range in metres, for 1, 6 and 20 spaces, walkways included.
4. Copy the example's folder, give it your id, get `arrange` right with plain boxes, and run `check`. Then build the look.
5. Check, look, repeat:
   ```sh
   node tools/theme-kit/check.mjs <your folder>      # every rule of section 8, a second or two
   node tools/theme-kit/preview.mjs <your folder>    # pictures in <your folder>-preview/, about a minute; opens windows
   ```
   `preview` uses made-up agents only. **Look at every picture**, at full size and cropped to details, and ask of each: would someone
   who has never seen the design know what each thing is? Do at least three rounds.

## 3. The folder

```text
<id>/theme.json   { "id": "<id>", "name": { "zh": "…", "en": "…" }, "version": "1.0.0", "author": "…", "api": 1, "supports": [] }
<id>/index.js     export default function (sdk) { return { …the theme… }; }
<id>/*.js, *.png, *.webp, README.md
```

- The id is the folder's name: a letter, then lowercase letters, digits, dashes. Up to 100 files, 5 MB together.
- `supports` lists the optional parts the theme has: `"groups"` (`groups` in the theme) and `"buddies"` (`buildBuddies`), or `[]`. The office
  tells the person what is missing for the source they use; `check` compares the list with the code. Build only the parts section 1 asks for;
  if "Used with" is left out, none. The example has `groups`: take them out when they are not asked for.
- Files import only each other, with plain `import … from "./file.js"` at the top. Everything of the office comes in `sdk`.
- No network, page, storage, timers or `eval`: a theme draws what it is asked to and nothing else. Motion happens in `update(dt, t)`.
- The theme runs with the 3D scene in a frame of its own that the browser shuts off: no network of any kind, no storage, no other window, nothing of the office's page. It gets the
  names of spaces, how many agents are there and their states, usage, weather and mods; never agents' names, titles or conversations. It gets no keys, and pointer events only as the office passes them on.
- It must be ready within 10 seconds and keep up: when it throws, hangs for 5 seconds, floods the office with messages or takes a third of its time, the office goes back to its own theme and tells the person why.
- Nothing in the scene may look like a window, a warning or a login, or ask the person to type, run or install something.
- File and folder names: letters, digits, dots, dashes, underscores. `name` (zh and en) and `author` up to 40 characters, `version` up to 20, no quotation marks.
- `CLAUDE.md`, `AGENTS.md`, `SKILL.md`, dotfiles and links in the folder make the office refuse it. Do not write notes to a reviewer in the code.
- Leave `id` and `name` out of the returned theme: they come from `theme.json`.

## 4. The interface in short (all of it: `theme.d.ts`)

Metres; world `[x, z]`; y is up. A facing φ looks along (sin φ, cos φ): 0 = +z, π/2 = +x. **The camera looks from the front right**
(from +x, +z, above) toward −x, −z: what faces +z or +x is seen, a wall on the +z or +x side hides what is behind it.

- `arrange(spaces, prev, opts)` → where everything is. **Pure:** no three.js, no clock, no random. It gets each space's `id`, its number
  of `desks` and `own` (what you returned for it in `places` last time), and `opts.away`, spaces that just left.
  - Nobody may be moved by what somebody else does. Keep a space where `own` says; look for a free place only for new ones and for those
    that no longer fit; keep the place of `away` spaces while it costs nothing. Copy `place()` from the example and change its geometry.
  - `desks` comes in multiples of `slots.step` and counts open terminals too: a space of 2 agents may ask for 3 or more.
  - A mod place is 3.8 wide and 3.0 deep, seen from its front: 3.8 along x and 3.0 along z when its `facing` is 0 or π, 3.0 along x and
    3.8 along z when it is π/2 or −π/2. Other angles are not possible. `near` need not be near the camera.
  - When the floor is full, spaces go on another page (`page`, `pages`).
  - **Groups** (optional). Agents can belong to groups; while a group's chat is open, those without work come to that group's place. What a place is, you
    decide: a table, a sofa corner, a compartment, a carriage. Say `groups: { most, seats }` in the theme (how many places, how many seats
    the largest has); then `opts.groups` holds up to `most` groups with `id`, the seats wanted (`members`) and `own`, and `arrange` returns
    `groups: { [id]: { id, rect, sign, seats, own } }`: at least as many seats as wanted, each like a desk's `chair`, `facing`, `seatY`,
    `stand` and `approach`. The same place on every page; a place that grows moves nobody else, and a seat keeps its number. Name what
    stands there `…:<group id>` in `obstacles`. Without `groups`, a mark over the head shows who is called to one.
  - `obstacles`: everything one cannot walk through, walls included. People keep about 0.3 m away, so leave walkways 1.0 m wide or more.
  - `approach` (desks), `front` (spots), `outside` (doors) and `waiting` are free floor. A person appears at a door's
    `inside`, in the doorway, and walks into the office from `outside`, a step before it. Do not make chairs obstacles. `via` leads from `front` to `pos` past the thing
    itself.
  - `facing` of a desk is the way the person at it looks; `pos` is the middle of the table. `chair` is where they sit, `seatY` how high;
    `stand` is beside it, where they wave.
  - `scale.home`: the first view, `position` and `target`. The camera's vertical angle of view is 30°, the window about 1.6 wide to 1 high
    (allow up to 2); the bars at the top cover the upper 8 %. `scale.size` is how far fog and sky reach: about the floor's longer side;
    smaller = denser fog. Step back as the floor grows, so that all of it is in the picture; a long floor is seen best from
    further along its length.
- `shellKey(plan)`: the shell is built anew when this text changes. Put in what the shell is built from (floor, places of the slots),
  not spaces or people. Rebuilding makes walking people jump, so let the floor grow in a few large steps.
- `buildShell(ctx, plan)`: floor, walls, furniture, outside. Returns `group`, `logo`, `modEntry` and functions; see the example.
  - `outdoor`: `{ rects: [{ x0, x1, z0, z1 }], top, bottom }`, where the office lets rain and snow fall; `null` if none falls.
  - `setModSlot(which, spec)`: with a spec, hide your own furniture there and return an empty group at the box's centre, turned to
    `facing`; with `null`, show it again.
  - `showMods(mods)`: only if you want to show the other mods yourself. `setWeather(real)`: only if rain, snow and fog become something
    else; then `look.choose` returns `overlay: null`.
  - `setUsage(list)`: only if the theme shows how much is left of the agent subscriptions (small screens, gauges, tanks). None to three
    `{ app, name, code, icon, windows: [{ span, left, timeLeft }], stale }`, the tightest first; `code` is like a stock ticker (`CLDE`); one or two
    `windows`, `span` `5H`, `WK` or `MO`, `left` in percent. `timeLeft`: percent
    of the window's time still to go, or `null`; mark it on the bar: below the mark, it is used up early at this pace. Always write the number beside the bar, colour it by `sdk.usage.tone`, never
    let it blink. Called often: draw anew only into your own canvases, or dispose what you replace. It must be readable zoomed in.
- `buildDesks(ctx, plan)`: tables, seats, screens, signs. `setState(plan, people)` is called on every change: build only what changed
  (compare `zone.rect`, `zone.desks`, `zone.color`, `zone.online`, `zone.name`), recolour the rest.
  - `people`: `{ address, state, kind }`, state `working | idle | blocked | done`. `deskList[slot].occupant` is an address or `null`.
  - A screen shows the state at a glance, from afar: off without an occupant or while `zone.online` is false, one colour each for idle and
    working, orange for blocked, green for done.
  - A person of `kind: "terminal"` is not an agent but an open terminal, shown as a small robot: no chair there; put
    `sdk.stands.standMesh(sdk.stands.standFor(address))` at `chair`, turned by `facing + π`. The office lifts the robot onto it.
  - `outline(target)`: the corners, as world points, of what is under the pointer: `{ computer: address }`, `{ sign: spaceId }` or `{ group: groupId }` (that group's sign).
  - `plan.groups[id]`: your place with `name`, `color` and `members` (`{ address, name, seat, here }`; `name` may be empty, `seat` is `null`
    when there are more members than seats, `here`: they sit there now). Draw the furniture, a sign with the name and "here / members", and
    something at every seat that shows whose it is and whether they are there. `pickGroup(ray)` → `{ group, distance }` or `null`, for the
    place and its sign.
  - An invisible larger box takes the click for a sign: `new THREE.MeshBasicMaterial({ visible: false, transparent: true })`.
- `buildBuddies(ctx)`: optional; without it the office puts a number beside the person. Helpers a person has at work, as small things that
  suit the theme (balloons on the chair, drones, birds), never as people. → `{ set(list), update(dt, t, head), pick?(ray), dispose() }`; `pick(ray)`:
  `{ address, distance }` of the one a `THREE.Raycaster` hits, or `null` (without it they cannot be clicked); `head(address)`: the top of
  the head now, `{ x, y, z }`, or `null`. `list`:
  `{ address, working, failed, chair, stand, facing, seatY }` of everybody at a desk who has some, on every change; who is not in it has none
  any more. There can be hundreds: draw a few and write the number of all on one of them. Failed ones must stand out. Keep the face, the
  mark over the head and `stand` free, move slowly, and use instanced meshes (for twenty people at most 60 drawn objects).
  When a number gets smaller, let one or two leave in the way of the place, within about three seconds, also while only the number of all
  is shown; then free what they used. `preview` takes two pictures of it, a second apart: `buddies-office`.
- `ctx`: `scene` (add your group to it), `lights`, `now()` (the local time as the office sees it: use it, not `new Date()`), `look`.
  Leave `fader`, `weather` and `detail` alone: they are today's office's.
- `ctx.lights.add({ type: "stall", point: { color, intensity, distance, x, y, z, parent }, sprites, pools, glows })` → a lamp;
  `sprites` (from `glowSprite`), `pools` (from `lightPool`) and `glows` (`MeshBasicMaterial`s of bulbs) are lists of things you made and added
  to your group: the lamp dims them with itself. `remove` disposes sprites and pools.
  `ctx.lights.remove(lamp)` in `dispose`. Intensity 0.5–1.2, distance 4–9, at most 8 lamps with a `point` (without one, any number).
  Lamps are bright at night and weak by day by themselves (`look.daylight`).
- `dispose()` takes back everything: groups, lamps, geometries, materials, textures of your own.

## 5. The sdk

```text sdk
sdk.api                                       1
sdk.THREE                                     three.js r128
sdk.dayLook                                   a complete ready look: mist from 6, day from 9, dusk from 17, night from 19, with falling rain and snow,
                                              a light fog, and modPalette; the ground stays as you draw it
sdk.texture(path)                             a picture of your folder as a THREE.Texture
sdk.MOD_BOX                                   { w: 3.8, d: 3.0, h: 2.6, hNear: 1.2 }
sdk.MOD_PALETTE                               every colour name mods use, with the office's value; spread it into look.modPalette and change some

sdk.style   (p = parent, m = colour number or material, y = bottom, t = outline thickness, 0 = none, usually 0.014)
  All of these return the mesh, already added to p; x and z are its middle.
  bx(p, w, h, d, m, x, y, z, t)               box
  cy(p, rTop, rBottom, h, m, x, y, z, t, segments)   cylinder          cn(p, r, h, m, x, y, z, t, segments)   cone
  ic(p, r, m, x, yCentre, z, t)               faceted ball             rod(p, [x,y,z], [x,y,z], r, m, t)      bar between two points
  vplane(p, w, h, m, x, yCentre, z, ry)       upright plane            fplane(p, w, d, m, x, y, z, ry)        plane on the floor
  toon(color), basic(color)                   shared materials: shaded in three steps; unlit
  toonMat({ … })                              a toon material of your own (map, transparent …)
  outlineMaterial(), glassMaterial()          shared: the dark outline; clear glass
  decal(material)                             returns the material, set so that flat things on a surface do not flicker
  ctex(w, h, (g, w, h) => …)                  a canvas texture         FONT_SANS, FONT_SERIF                  its fonts
  glowTexture(), streakTexture()              soft light; wet reflection
  glowSprite(color, size, opacity)            a light's halo           lightPool(rx, rz, color, opacity, groundTop)   light on the floor
  isSharedMaterial(m), isSharedTexture(t)     never dispose these
  PALETTE, OUTLINE_T                          the office's colours and outline sizes
  mulberry32(seed)                            the only random you may use      clamp(v, a, b), smoothstep(x)
sdk.shapes
  group(p, x, y, z, ry)                       a group                  add(p, geometry, m, shadow)            a mesh
  rrect(w, h, r)                              a rounded rectangle as a Shape          sector(r0, r1, a, b)    a ring sector as a Shape
  extr(shape, depth)                          a Shape made thick, from z = 0 to depth       flat(p, shape, m, x, y, z)             a Shape on the floor
  upright(p, (q) => shapeGrownBy(q), h, m, x, y, z, t)   a Shape standing h high, outlined
  slab(p, w, h, d, r, m, x, y, z, t)          a rounded slab
  inward(geometry)                            only the side toward +z: a wall one sees through from behind
  bake(group)                                 merges what never moves, one mesh per material; mark what must stay itself with userData.live = true
  free(group)                                 disposes everything of your own in a group and removes it
sdk.plants
  makeLeafKit()                               first, one per shell; kit.dispose() at the end
  monstera(p, kit, x, z, scale, seed, potColor), fiddleFig(p, kit, x, z, height, …), snakePlant(p, kit, x, z, height, …)
  pot(p, x, z, r, h, color), tinyPlant(p, x, y, z, scale)
sdk.logo
  LOGOS.wide | standard | stacked             width : height = 8, 3, 1; { ratio, draw(g, w, h, ink) }
    ink = { mid, hi, lo, name, jp, line }     colours: the S in three tones, the English name, the Japanese one, the line
  drawMark                                    the S alone
sdk.stands
  standFor(address), standMesh(stand)         the robot's crate; isStandShared(x): never dispose these
sdk.usage                                     for setUsage
  tone(left, stale)                           "good" (50 and more) | "low" | "out" (under 20) | "stale"
  TONES                                       those four as "#rrggbb"
  drawIcon(g, icon, name, x, y, size, ink?)   an entry's icon on a canvas, its middle at x, y; a letter (white, or ink) while it loads
```

A Shape's x stays x; standing or lying on the floor (`upright`, `flat`, `slab`) its y becomes −z.

`bake` keeps meshes whose name starts with `wall` or `floor` apart. Shared materials come from `toon` and `basic`: the same number
gives the same material, so do not recolour one; take `toonMat` or a new `MeshBasicMaterial` for what changes.

## 6. Sizes

| Thing | Metres |
| --- | --- |
| A person | 1.6 tall standing, about 0.6 wide; sitting: head 0.75 above the seat, feet 0.47 below it |
| Desk seat / table top | 0.50 / 0.74 |
| Sofa seat / bar stool | 0.50 / 0.65 or more |
| Desk place | 1.4 wide; chair 0.9–1.1 behind the middle of the table |
| Walkway | 1.0 or more |
| Worktop, counter | 0.86–0.90 |
| Door | 2.0 high, 1.0 or more wide |
| Sign | 0.6 high, 1.2 or more wide; an invisible larger box around it takes the click |

## 7. Look

- Drawn, not modelled: simple solids, three-step shading (`toon`), dark outline (t = 0.014 on furniture, 0.02–0.03 on large things).
  No gradients, no photographs, no realistic textures.
- **Every thing is recognisable** by its silhouette: a fridge has two doors and handles, a coffee machine a spout and a cup under it.
  A plain cylinder or box standing for something is not finished.
- Large surfaces are calm and mid-toned, never lighter than `PALETTE.lightWallMax`: near-white ones glow and lose their edges. White is
  for small things, and even those glow beside a lamp: signs, cups and headrests stay at 0xc4c4c4 or darker, textures too. `basic` colours are not shaded: large ones stay below 0xd0d0d0.
- Each space shows its colour (`zone.color`) on the sign and on something of its area; darker while `zone.online` is false.
- It works at every time of day the theme has: at night there are lamps, and faces stay readable (`look.sticker`).
- Outside: nearer things larger and darker, farther ones paler; it fills the picture behind the floor, and the first view shows no edge
  where it ends. It never stands between the camera and the people.
- **What moves outside** moves in `update(dt, t)`: place it from `t` (position = (start + speed · t) modulo length), do not add up `dt`.
  For an endless landscape, wrap each object by itself, beyond both edges of what any view shows, or in mist; make the length a whole
  number of its patterns, so that nothing jumps. Everything on the same
  ground moves at one speed: distance alone makes far things look slower. Use instanced meshes, one per kind of thing; those with
  `setColorAt` need a material of their own. They get no outline by themselves; leave it off far things.
  Things people use (floor, furniture) stay still.

## 8. What goes wrong, and which rule sees it

`check` prints these names. The ones under "look" you must see in the pictures yourself.

**Places**
- `everybody has a place on some page` · `everything can be reached from every door` · `people without a desk have somewhere to wait`
- `spaces and mod slots keep clear of each other and inside the floor` · `a sitting spot says how high its seat is, a standing one does not`
- `pure: the same input gives the same plan, and the last plan is left as it was` · `what the theme arranged is not written to`

**Nobody is moved by others**
- `keeps places` · `a name, a state or a machine going offline moves nobody` · `a space that grows moves nobody else`
- `a space that was away a moment gets its place back, its people their slots`
- `people of a space that was away a moment get their slots back, wherever it is`
- `a page turned and back: everybody has the desk they had` · `a space that closes on a page nobody looks at gets its people's desks back`
- `a space that takes over a closed one gets its place` · `after another theme, everybody keeps the slot that still fits`

**Groups** (only for a theme with `groups`)
- `groups: how many places and seats is said in whole numbers` · `groups: each has its place on every page, with a seat for every member`
- `groups: every seat can be reached from the doors and from every desk, and has room` · `groups: their places keep clear of everything else and inside the floor`
- `groups: a group that comes, grows, shrinks or goes moves no other group` · `groups: a group that comes, grows or goes moves no space`
- `groups: no two faces of their places lie in one plane` · `groups: a sign one can click, a place that follows who is there, and nothing left behind`

**What the office needs from the scene**
- `the shell's key changes with everything the shell is built from, and with nothing else` · `shell and desks leave nothing behind`
- `mod slots: the right box, inside the plot; the shell gives a group there and takes it back`
- `it has a name, and names its mod places and its weather, in both languages`
- `where the shell shows the mods and the weather itself, it takes any number and any kind`
- `where the shell shows the usage, it takes none to three, and frees what it drew`
- `supports in theme.json names the optional parts the theme has`
- `where the theme shows working buddies, it takes one to many, stays cheap, and frees what it drew`
- `the look answers every hour and weather, and colours every palette key`
- `instanced meshes that share a material all have colours of their own, or none has`: otherwise the office's window crashes.
- `few draw calls`: under 150 objects in the shell; `bake` and instancing.

**What one sees**
- `no two faces lie in one plane, where they would flicker`: let one stick out by 0.01–0.02, or use `decal`. Mind outlines too: a thing
  standing against a wall is an outline's thickness away from it. Long things (a rim, a rail) are one shape, not pieces with a seam; layered strips are each a little shorter than the one behind.
- `legs hang free before a sofa`: name such a spot's kind `sofa`. A person sits at the very front of the cushion: `pos` is 2 cm in front
  of its edge, `seatY` its top. In the middle of a cushion, not on a seam.
- `feet do not go through the floor`: seats are 0.47 or higher.
- `signs are big enough to click`: signs stand on the camera's side of their space, face it, and nothing is in front of them.
- `nobody walks through a sign`: a sign stands beside the way from the seats to the walkway, never across it, and is an obstacle. `outline`
  gives its corners.
- `nothing hides the secretary`, sitting or standing, from the first view.
- `large surfaces do not glow` · `the whole floor is in the first view` · `the logo is there, inside the first view and turned to it`

**Look (no rule sees these)**
- Chairs: the person sits on it, not in it: legs hang before the cushion, as on a sofa (the rule looks at sofas only); a back higher than 0.3 m above the seat hides them from behind.
- Doors are set into their wall, with a level sill; an open leaf goes into the wall, not through it.
- A group's sign and name plates: the sign is beside its people as the first view sees them, not in front of them.
- No large empty areas: with 1 space the floor is short; one space of 8 among spaces of 2 leaves no hole.
- Nothing important lies under the bars at the top of the window. Turn the camera too (`--view rotated`).
- A long floor with 20 spaces: can one still read the signs? Prefer a deeper floor or another page.
- Cushions, plants and small things make a place lived in; a few well-placed ones, 8–12 per area.

## 9. Never

- **Nothing shaped like a person**, no mannequin, statue, portrait or empty suit: a paper person is always an agent.
- No roof over the office and no wall on the camera's side: they hide it. A low rim or a strip of ceiling at the back is fine.
- No second logo, no real brands.
- Nothing that looks like one of the office's windows, asks for anything, or shows text that is not a name or a sign.
- No flashing or blinking light. Things passing outside may be quick, but calm: about 2–3 m/s.

## 10. When you are done

`check` keeps all rules; you looked at every picture; the report says what you filled in yourself, what you could not do, and what in
this prompt was unclear.

## Using it

Put the folder into `~/.config/shinazabu/themes/<id>/` (Settings, Theme, Themes folder, "Open"), press "Rescan", pick it and save. The office shows `preview.png` (at most
1 MB), name, author and version, says what a theme can see and do, and asks once for exactly these files: change one byte and it asks again. An agent
can read the code first, so keep it easy to follow: no minified files, no encoded data.
