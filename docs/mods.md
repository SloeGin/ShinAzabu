# Writing a mod

[README](../README.md) · [development](development.md) · this page is in English only.

A mod adds one thing to the office: a small model in one of two places on every floor (an *area*), a panel that opens
as a drawer, entries in the inbox, notifications, or any mix. A mod is a folder of plain files; a background process
(Node) is optional. The sample, `examples/mods/hello-fax/`, uses every part of this page; read it next to this.
A full mod built on it: [Google Chat](../examples/mods/google-chat/README.md) (sign-in, a sync process, inbox entries,
a panel with two faces, the fax area).

## Install

1. Copy the mod folder into `<configDir>/mods/<id>/`. `configDir` is `~/.config/shinazabu`, or
   `SHINAZABU_CONFIG_DIR` when set. Settings → Mods → Mods folder → "Open" opens it.
2. Settings → Mods → Rescan. A mod that fails the checks below is listed as invalid, with the reason.
3. Turn the mod on. The first time, the office says what a mod can do (use its own folder, the network, inbox entries,
   system notifications) and asks you to confirm; the process starts only after that.
4. If the mod has an area, pick "near" or "meeting" in its row. A mod holds one area and an area holds one mod:
   giving an area to a mod takes it from the one that had it. Until the model has been loaded once, both areas are
   offered; after that only the areas the model fits are.

Turning a mod off, or removing its folder and rescanning, stops its process and frees its area. The settings live in
`config.json` under `mods` (`enabled`, `areas`, `consented`).

A fake world (`--world demo` or `busy`, see [development](development.md)) shows hello-fax from the repo's
`examples/mods/` with a scripted stand-in for its process (no mod process runs); its files are found before the mods
folder's.

## Folder layout

    <configDir>/mods/hello-fax/
      mod.json          required
      icon.svg          the icon (default name icon.png); .png or .svg
      main.mjs          the process, if any (`main`)
      panel/            the panel's pages, scripts and styles (`panel`)
      area.glb          the area's model (`area.model`)
      data/             made by the office; the only place the process may write

The folder name is the mod's id. Every path in `mod.json` is relative to the folder and may not leave it (no absolute
paths, no `..`, no `\`).

## mod.json

| Field | Type | Meaning |
|---|---|---|
| `id` | string, required | Lowercase letters, digits and dashes, 1 to 40 characters, starting with a letter or digit (`/^[a-z0-9][a-z0-9-]{0,39}$/`). Must equal the folder name. |
| `name` | string, required, not empty | Shown in Settings, the inbox, the panel's header and the reception computer. |
| `version` | string, required, not empty | Any text. A new version reloads the model. |
| `main` | path, optional | The script the office runs as the mod's process (an ES module is fine: `.mjs`). Without it there is no process: a mod can be only an area, or an area with a panel. Its status then reads `running`. |
| `panel` | path, optional | The panel's first page. It must be under `panel/` (for example `panel/index.html`): a path elsewhere passes the check but is never served, and the mod then has no panel (nothing opens). |
| `faces` | list, optional | The panel's faces: 2 to 6 ids, each lowercase letters, digits and dashes, 1 to 20 characters, starting with a letter or digit (`/^[a-z0-9][a-z0-9-]{0,19}$/`), no two the same. The office turns the panel over between them (see [The panel](#the-panel)); what each face shows is up to the page. Only meaningful with `panel`. Without it the panel has one face. |
| `icon` | path, optional | `.png` or `.svg`, default `icon.png`. The file must exist. Shown in Settings, the inbox, the panel header and the reception ring. |
| `area` | object, optional | The 3D part, below. Without it the mod cannot be given an area. |

`area`:

| Field | Type | Meaning |
|---|---|---|
| `model` | path, required | A binary glTF (`.glb`), at most 5 MB. |
| `entry` | string, required | The name of the node people click (and that lights up on hover). The panel opens from it. The node must exist in the model; if it has no meshes, the whole model is the entry. |
| `glass` | boolean, default `true` | Meeting room only: `false` takes away the room's glass partition and ceiling, so the model stands in the open. Ignored for the near area. |
| `states` | object, required | State name to `{ clip?, enter?, then? }`; must have `idle`. See Animation. |
| `events` | object, optional | Event name to `{ play?, then? }`. |
| `bindings` | list, optional | `{ show: [node names], count: "unread" }`, up to 20 node names each. |

`mod.json` is read again on every Rescan; if it changed, the mod's process is restarted.

## The two areas

Every floor, local or ssh, has the same two areas and shows the same mod models. (A mod runs once, on this machine.)

| | near | meeting |
|---|---|---|
| Where | the plot at the near right corner of the floor, 4.2 m (x) by 3.4 m (z) | the meeting room's plot, 6.0 m (x) by 3.4 m (z) |
| Model height | up to 1.2 m | up to 2.6 m |

The names `near` and `meeting` mean "the low place" and "the tall place"; where they are depends on the theme. The table is for
the Azabu office. On the spaceship `near` replaces the plants and `meeting` the sleeping pods, both without glass (`glass` has
no effect there), with the same box and height limits, so a model needs no change. On the sea train `near` replaces the dining corner and
`meeting` the luggage rack, turned by a quarter, also without glass. `pal:` colours follow the theme.

Both plots have the same box for the model, 3.8 m (x) by 3.0 m (z). A theme may turn a place by a quarter turn; the model turns with it
and needs no change. In the meeting room it is placed 0.6 m in from
the plot's left edge and 0.2 m from its back edge, inside the glass, clear of the corner column and the meeting room's
door swing and lane. The near plot is just the box with 0.2 m to spare on every side.
A model of 1.2 m or less fits both areas; a taller one (up to 2.6 m) fits only the meeting room. The office checks this
when it first loads the model, and Settings then offers only the areas that fit.

How the model is placed: its origin is the centre of the box, at floor level (y = 0), and its +z is the side people
walk in from. In the meeting room that is the door side and no rotation is applied; the near plot sits on the office's
front edge, so its model is turned half round about y: +z faces the office and −z backs onto the front glass. No
scaling is applied. In glTF terms (y up), build the model centred on the origin with its open, walk-in side to +z.

## Building the model

Give `docs/mod-style-prompt.md` to the agent (or person) building the area: it fixes the look (scale, palette, detail,
layout) so the area reads as part of the office. The kit in `tools/mod-kit/` builds and checks it from a Shin Azabu
checkout:

- `tools/mod-kit/kit.mjs`: the office's shapes and small props in Node, with `pal:` materials, and glb export.
- `node tools/mod-kit/check.mjs <mod folder>`: the checks below, as the office runs them.
- `node tools/mod-kit/preview.mjs <mod folder>`: the mod in the office's near plot, idle and with 3 unread, as two PNGs.

## Model checks

A model that fails any check is not shown; the reason appears in the mod's row in Settings.

- A binary glTF (`.glb`) with everything embedded: a buffer or image with a `uri` is refused, and so are required
  extensions (`extensionsRequired`, e.g. Draco) and sparse accessors.
- At most 5 MB, at most 20 000 triangles, 60 000 vertices, 500 meshes and 2 000 nodes; all accessors together decode to
  at most 16 MB; all animation clips together have at most 20 000 keyframes.
- Every part inside the box: x within 1.9 either side of the origin, z within 1.5 either side, nothing below y = -0.001,
  nothing above 2.6 m. This is also measured at 9 sample times of every animation clip, so an animation may not leave
  the box either.
- No lights, cameras, skinned meshes, instanced meshes, points, lines, sprites or morph targets.
- Every clip named in `mod.json` (`clip`, `enter`, `then`, `play`) exists in the model.
- The `entry` node exists.

## Look: the restyle

The office does not use your materials. Every mesh is redrawn in the office's cel-shaded style with an outline shell
(a mesh with several materials uses the first one). The colour comes from:

1. the material's name, when it is `pal:<key>` and `<key>` is one of the palette keys below; otherwise
2. the material's base colour, snapped to the nearest colour in the office palette.

Textures are dropped, with one exception: a material named `screen:<anything>` keeps its base-colour texture and is drawn
unlit, like the office's monitors.

The `pal:` keys are: `wood`, `woodDark`, `woodLight`, `white`, `offWhite`, `wall`, `metal`, `dark`, `charcoal`,
`chair`, `teal`, `mustard`, `terracotta`, `sage`, `navy`, `rose`, `accent0`, `accent1`, `accent2`, `candy0`, `candy1`,
`candy2`, `candy3`, `candy4`, `candy5`, `candy6`, `candy7`.

They are `MOD_PALETTE` in `app/renderer/scene/modarea.js`: the office furniture's colours, then the accents and the candy pastels of `PALETTE` in `style.js`, by index. Colours
close to one of these map to it, so author in the office's colours when you can.

## Animation

Clips are glTF animations. The office plays them from the mod's *state*, one-shot *events* and *bindings*. Between a
`state` and an `event` only one clip plays at a time. Every clip name below must exist in the model.

- `states`: the mod sets one with `office.state(name)`. `idle` is the start state and is required. A state plays its
  `enter` clip once (if any), then loops `then`, or `clip` when there is no `then`. With neither, nothing plays.
- `events`: `office.trigger(name)` plays `play` once, then loops `then`; without `then` it returns to the current
  state's loop. `play` may contain `{count}` once, e.g. `"arrive{count}"`: the office puts in the unread count at the
  moment of the trigger, held to 1..N, where N is the length of the longest binding (1 with none). The model must
  have every clip `arrive1` … `arriveN`; counts over N play `arriveN`. Only `play` takes `{count}`.
- `bindings`: `{ "show": ["Paper1", "Paper2"], "count": "unread" }` shows the first *n* of those nodes, where *n* is the
  last number given to `office.unread(n)` (capped at the list's length). The rest are hidden, so a stack can grow with the
  unread count. When a new item arrives, call `office.unread(n)` with the new count **first**, then
  `office.trigger(event)`: with `"play": "arrive{count}"` the office plays `arrive<n>`, the clip that ends on bound
  node *n*'s spot and hands over to it.

```json
"events":   { "newMessage": { "play": "arrive{count}" } },
"bindings": [{ "show": ["Sheet1", "Sheet2", "Sheet3", "Sheet4", "Sheet5"], "count": "unread" }]
```
```js
office.unread(n);              // the new count, first
office.trigger("newMessage");  // plays arrive<n> (arrive5 for n over 5)
```

## What people see

- The entry node is clickable and lights up on hover; clicking opens the mod's panel.
- A teal bubble with the unread count (99+ above 99) floats above the entry node while the count is above 0.
- For mods that have no area, one bubble floats above the reception computer: the icon and unread count of each mod that
  has something unread, most first (three at most, then "…").
- The reception computer (on the floor's reception) opens a ring of the enabled mods that have no area, plus Manage
  (opens Settings → Mods). Mods with something unread come first, with their count. Click one to open its panel. So a mod with only a panel and no area is still reachable.
- The inbox lists the mod's entries after the agents' (by mod, newest first). Clicking one opens the panel with that
  entry.
- A notification from `office.notify` opens the mod's panel when clicked; with an `entryId`, on that entry, as picking it in the inbox would.

The panel opens only from these. There is no toolbar button and no hotkey for it.

## The process

The office runs `main` with its own Node (Electron's, `ELECTRON_RUN_AS_NODE=1`) under Node's permission model, in the
mod's folder as the working directory:

- It may read only its own folder and the SDK files; write only `<folder>/data`; start no processes, workers or native
  addons. These are Node's permission model.
- The network (TCP and UDP) is allowed: the mod can reach anything you can, on this machine's loopback too.
- Local sockets are not: Node 24's permission model does not gate them, and herdr-core listens on one, so a guard
  (`mod-sdk/guard.mjs`, loaded with `--import` before `main`) refuses every Unix socket and Windows named pipe, to
  connect or to listen (`net`, `tls`, `http`'s `socketPath`, `fetch` / undici's `socketPath`, the pipe handle itself).
  The same guard refuses signals to any process but the mod's own, changing another process's priority,
  `process.binding`, `process._linkedBinding` (it reaches Electron's own bindings) and `node:sqlite` (it opens files
  without the permission model's checks). This is a check inside the mod's process, not an OS sandbox.
- A symlinked mod folder works (the real path is used), but a link inside the folder that points outside it, or a `data`
  that is a link or a file, stops the mod from starting (status `failed`, the reason in its log). The mod cannot make
  links itself.
- The environment is small: `PATH`, `HOME`, `USER`, `LANG`, `LC_ALL`, `LC_CTYPE`, `TZ`, `SystemRoot`, the proxy
  variables (`HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY`, lower-case too), plus `ELECTRON_RUN_AS_NODE`,
  `SHINAZABU_SDK` (the helper's path) and `SHINAZABU_MOD_DATA` (the data folder's path). Nothing else of the
  office's environment is passed on.
- Messages are one JSON object per line on stdout (to the office) and stdin (from the office). stdout belongs to the
  office: print with `office.log()` or `console.error`. A stdout line that is not a message, and every stderr line, is
  a log line in Settings → Mods (the last 50 are kept, 2 000 characters each; the row shows the last 5).
- Limits: a line over 256 KiB from the mod is dropped; messages to a mod that is not reading stdin are dropped once 1
  MiB is waiting.
- Passive mode (`--shot`, `--perf`): no process starts and areas show `idle`.
- Ending: the office stops a mod with SIGTERM, then SIGKILL after 2 s (1.5 s when the office quits). When the office
  closes the mod's stdin, the mod must exit: the SDK does this for you (it exits when stdin closes, timers or not); a
  mod that does not use the SDK should do the same (for example, if it does not read stdin otherwise,
  `process.stdin.on("end", () => process.exit(0)).resume()`), or it can outlive an office that died and run twice once the office starts again.

Status in Settings: `running`, `stopped`, `failed`, or `invalid` (the folder did not pass the checks).

Crash policy: an exit code of 0 is a clean stop (`stopped`, no restart). Any other end is a crash: the mod restarts after
1 s, then 2, 4, 8 s as crashes pile up within 60 s; the fifth crash within 60 s sets `failed`, and it is not restarted
until it is turned off and on again. Rescan does not restart a failed mod.

## The helper (SDK)

    import { pathToFileURL } from "node:url";
    const { office } = await import(pathToFileURL(process.env.SHINAZABU_SDK).href);

The variable holds a file path; `import()` needs it as a file URL (a bare path fails on Windows), hence
`pathToFileURL(...).href`. Everything the mod sends is checked and copied field by field; what does not pass is
dropped, with a line in the mod's log.

| Call | What it does |
|---|---|
| `office.inbox.set(entries)` | Replaces the mod's inbox list. Each entry `{ id, title, line, at }`: `id` a string (up to 200 characters) or a number; `title` a string, cut to 120 characters; `line` an optional string, cut to 300; `at` a number (a timestamp in ms, used for sorting). At most 200 entries are kept; bad ones are dropped. |
| `office.unread(n)` | The unread count, 0 to 9 999. Drives the bindings and the marker over the entry node; without an area it counts in the marker over the reception computer. |
| `office.state(name)` | Sets the area's state; `name` must be a key of `area.states`. |
| `office.trigger(event)` | Plays an area event; `event` must be a key of `area.events`. A `play` with `{count}` uses the unread count as it stands, so call `office.unread(n)` first. |
| `office.panel.post(msg)` | Sends `msg` to the open panel (nothing happens when it is closed). Any JSON, at most 256 KiB. |
| `office.notify({ title, body, entryId? })` | A system notification; `title` required (cut to 120), `body` optional (cut to 300), with the sound of an agent that finished (Settings' Notifications and Sound switches apply). Clicking it opens the mod's panel; with `entryId` (a string or number, like an inbox entry's id) it opens on that entry, as an inbox pick does (`panel.opened` and `shinazabu-open` carry the id). An invalid `entryId` is ignored (logged). |
| `office.openUrl(url)` | Opens an `http://` or `https://` URL in the system browser; others are refused. |
| `office.log(text)` | A line for Settings → Mods. |
| `office.on(type, fn)` | Listens to the office; returns a function that removes the listener. Handlers may be async; an error is logged. |

Rate limits, per mod: `notify` 3 at once, then 1 every 5 s; `openUrl` 1 every 10 s; `trigger`, `panel.post` and `log`
20 at once, then 20 a second (stderr lines count as `log`; the office's own lines about the process, such as
`crashed`, are never dropped). What goes over is dropped, and the mod's log gets one `office: rate limit: dropped …`
line with the counts at the first drop, then at most every 5 s until everything dropped has been counted.

Events for `office.on`:

| Type | `fn` gets | When |
|---|---|---|
| `"panel.opened"` | `{ entryId?, face? }` | The panel is opened or reopened; `entryId` is there when it came from an inbox entry, `face` (a mod with `faces`) is the face showing. Also sent again after the office reconnects to its backend, and to a process that (re)starts while the panel is open (with the last `entryId` and the face showing). |
| `"panel.closed"` | nothing | The panel is closed. |
| `"panel.face"` | `{ face, index }` | The panel turned to `face` (`index` is its place in `faces`), by the person or at the page's request. |
| `"panel.visible"` | `{ visible }` | Whether the panel may be seen: it is open and not folded, and the office window is shown (not hidden or minimised) and has the focus. Only a folded panel, a hidden or minimised window, or a window without the focus counts as not visible: a panel covered by another window or off-screen is not detected. Sent on every change, never twice in a row with the same value; `false` is sent first when the panel closes while it was visible. |
| `"panel.message"` | the panel's `msg` | The panel posted a message. |
| `"inbox.picked"` | the entry's `id` | An inbox entry was clicked (the panel then opens, or gets the entry if it is open). |

Messages sent while the process is not running are dropped, not queued. A mod should send its full state again when
its panel opens (`panel.opened`, or a `ready` message from the panel as the sample does).

## The panel

The panel is a web page of your own: files under `panel/`, shown in a drawer like the conversation drawers (it folds,
cycles with Cmd+← / Cmd+→, and closes the same way). It is an `<iframe sandbox="allow-scripts">`:

- Served from `shinazabu-mod://<id>/panel/...`, a read-only view of the mod's folder: only `mod.json`, files under
  `panel/` (when `panel` is set), the model and the icon are reachable, a file that is a link out of the folder is
  not served, and neither is any file over 20 MB.
- The page runs with an opaque origin: no cookies or storage, no forms, no popups, and it cannot navigate away from its
  own mod.
- Content-Security-Policy on every response:
  `default-src shinazabu-mod://<id>; img-src shinazabu-mod://<id> data: blob:; style-src shinazabu-mod://<id> 'unsafe-inline'`.
  So scripts, fonts and other files come from the mod's own files only (no inline scripts, no CDN, no network from the
  page); images may also be `data:` or `blob:`; inline `style` is allowed. Anything that needs the network goes through
  the mod's process, which sends the result with `office.panel.post`.
- While the page has the keyboard focus, keys go to the page, not to the office's shortcuts, except the ones below.
  Clicking into the page makes its panel the active drawer. Cmd+W (close the panel) and Shift+Cmd+↓ (Shift+Alt+↓ off the Mac) (fold every drawer)
  still work. Click outside the panel to give the office its keys back.

Keys: while the page has the focus, Cmd+← / Cmd+→ (Alt+← / Alt+→ off the Mac), the same with Shift, and Esc reach the
page as messages, not as key events: `{ type: "shinazabu-key", key, shift, seq }` with `key` `"ArrowLeft"`,
`"ArrowRight"` or `"Escape"`, and `shift` `true` for Shift+Cmd+← / → (Shift+Alt off the Mac), else `false`. Answer
`parent.postMessage({ type: "shinazabu-key", seq, handled }, "*")` with the same `seq`: `handled: true` if the page used
the key (for example it moved its own caret; a suggested rule: in a text field, Cmd+← first jumps to the start of the
whole text and Cmd+→ to its end, Shift+Cmd+← / → extend the selection to the start / end of the whole text, and a press
already there lets go), `false` to let the office switch to the drawer on the left / right, move the panel one place
left / right (with `shift`), or handle Esc in the office. No answer within 150 ms counts as `false`, so a page still loading never traps
anyone. Answers count against the 50 messages a second. Esc while an input method is composing stays an ordinary key
event (it cancels the candidate). Cmd+↑ turns the panel to the previous face; Cmd+↓ folds the panel. Both remain the office's keys.

Messages:

- Page to mod: `parent.postMessage({ type: "shinazabu", msg }, "*")`. The mod receives `msg` in `panel.message`. `msg` is
  JSON, at most 256 KiB, and at most 50 messages a second get through (the rest of that second are dropped).
- Mod to page: `office.panel.post(msg)` arrives as `window.addEventListener("message", e => ...)` with
  `e.data = { type: "shinazabu", msg }`.
- The office also sends `{ type: "shinazabu-open", entryId, lang, theme }` when the page loads, and again when the panel is
  reopened with an entry: `entryId` is the inbox entry's id or `null`, `lang` is `"en"` or `"zh"`, `theme` is `"light"`
  or `"dark"`. It also carries `face` (the face showing, or `null`) and `faces` (the manifest's list, `[]` without one).

Faces (a mod with `faces` in mod.json):

- Each opening shows the first face. The header button beside the close button turns the panel to the next face,
  wrapping round; it is there only for a mod with faces. Face ids are never shown to people. Cmd+↑ (Alt+↑ off the Mac) turns the active panel to the previous face, including while its page has the focus.
  Cmd+↓ (Alt+↓ off the Mac) folds the panel.
- A turn is a paper card turning over: the drawer turns edge-on, the office sends the page
  `{ type: "shinazabu-face", face, index }` (redraw for that face when it comes), then the drawer turns back in. The
  process gets `panel.face` at the same moment. With reduced motion the face changes at once.
- Visibility: the page gets `{ type: "shinazabu-visible", visible }` whenever it changes (also once the page has loaded,
  when the panel is already visible). Only a folded panel, a hidden or minimised window, or a window without the focus
  counts as not visible; the office cannot tell whether other windows cover it.
- The page may ask for a face: `parent.postMessage({ type: "shinazabu-face", face: "<id>" }, "*")`. An unknown id is
  ignored, the face already showing is a no-op, and the request counts against the 50 messages a second. Until the
  opening has ended (the page has loaded and 300 ms have passed since the panel opened) a request switches at once,
  without a turn: a page opened from an inbox entry can go straight to the face that entry needs. Later requests turn
  the card. A request that comes while a turn runs is applied when it ends (the last one wins).

A panel is opened new each time: nothing in it survives closing it. Keep state in the process (or `data/`).

## Limits to know

- Mods run on this machine only, as the person running the office. Every floor shows the same mods, including ssh floors.
- The sandbox is Node's permission model, the guard against local sockets and signals (a check inside the mod's
  process, not an OS sandbox) and the panel's CSP. A mod can use the network (TCP) and anything it can reach there;
  the consent text says so. Install mods you trust.
- Passive mode (`--shot`, `--perf`) never starts a mod.
- There are two areas and each holds one mod. A mod with no area is reachable through the reception computer and the inbox.
- Mod folders can be symlinks, but links inside them that point outside are refused (see above).
