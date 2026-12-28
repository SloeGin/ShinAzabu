# Development

[README](../README.md) · this page is in English only.

## Code layout

- `backend/` — Node backend. Works on terminals and agents through two interfaces (below) and serves the app over a local
  WebSocket (protocol: `backend/src/ws/server.js`; the ops are `handlers` in `backend/src/main.js`). Its only dependency is `ws`.
- `app/` — Electron shell. The main process starts and supervises the backend (restarts with 1→10 s backoff, stops it
  on quit). The renderer is three.js r128 (vendored, no CDN) plus HTML/CSS panels.
- Scene comments cite "Prompt v4 §n": a generic spec for cel-shaded three.js miniature dioramas that the scene was
  built from. It is not in this repository; the header of `app/renderer/scene/office.js` explains how the comments
  use it, and the deviations from it are listed there and at the top of `themes/azabu/floor.js`, `themes/azabu/zones.js` and `scene/people.js`.

## Terminals and agents

The backend reaches its core through two interfaces, joined by a terminal's address:

| Interface | What it gives | Now |
|---|---|---|
| `Terminals` (`backend/src/contracts/terminals.d.ts`) | terminals, rooms and machines; start, send, screen, close | herdr-core, in `backend/src/sources/herdr/` |
| `Agents` (`backend/src/contracts/agents.d.ts`) | which agent runs in a terminal, its state, what it asks, answering | `backend/src/services/screen-agents.js`: the core's own report, and the ask read off the screen |

`sources/herdr/` holds the connection (`hc connect`, stdio JSON-RPC), herdr's events and re-reads, its label names and the
`herdr-app` documents. Outside it only `main.js` imports from there; `backend/test/boundary.test.js` fails when herdr's
requests or names appear in other backend code.

To put another core in its place, write a class that implements `Terminals`, run `contract(…)` of
`backend/test/terminals-contract.js` against it, and make it in `main.js`. Terminals already running carry the label names
in `sources/herdr/records.js`, so those must not change.

`backend/test/behaviour.test.js` compares what herdr is asked and what the app is told with a recording. After a change that
is meant to alter either, run `UPDATE_BEHAVIOUR=1 node --test test/behaviour.test.js` in `backend/` and read the diff.

## Subscription usage

`backend/src/services/usage.js` asks the agent programs on this computer what is left of their subscriptions and puts the three
tightest into the state (`usage`); a theme that has `setUsage` shows them. Every five minutes, Kiro every thirty; never with a
fake world, in passive mode or with `SHINAZABU_NO_NET=1`. To see it without real readings: `--world demo --usage 3`.
Each window also has `timeLeft`, the percent of its time still to go: less `left` than that means it is used up early at this
pace.

To add a subscription:

1. `usage-ask.sh`: a case that starts the agent's own program and prints its one line of answer. It must not be a model turn, must
   not read credentials, and must leave no process, session or temporary file behind.
2. `usage-readers.js`: an entry in `READERS` with name, ticker code, icon (`app/renderer/assets/agents/`) and `parse`, which
   returns windows (`5H`, `WK` or `MO`, percent left, reset time), `[]` for an account without limits, `null` for no answer.
3. Tests with a stand-in program in `backend/test/usage-ask.test.js` and a made-up answer in `usage-readers.test.js`. No account
   ids, addresses or plan names in either, nor in the log. No test asks a real program.

## Themes

A theme is one office to look at: its floor plan, its furniture and what is outside the windows. There are two in
`app/renderer/themes/`: `azabu/`, the office in Tokyo, and `ship/`, the work bay of a spaceship. `themes/index.js` lists them
and names the default. The interface is `app/renderer/contracts/theme.d.ts`:

| A theme gives | What for |
|---|---|
| `slots` | how many desks a space can have, and which desks are neighbours |
| `arrange(spaces, prev, opts)` | the floor plan as data: where spaces, desks, doors, idle spots, the secretary and the two mod slots are, and what is in the way. Pure |
| `look` | light presets and which one is on, lamp and paper brightness, and the colours mods are drawn in |
| `buildShell`, `buildDesks`, `shellKey` | the 3D side: floor, furniture and outdoors; the spaces' desks; when the shell must be rebuilt |
| `views` | camera views of its own (optional) |
| `name`, `slotNames`, `weatherHint` | what Settings calls the theme and its two mod places, and what rain, snow and fog look like there, in both languages |

The shell also shows the logo once (`scene/logo.js` has three layouts to pick from). It may show the mods that have no place
(`showMods`) and the real weather (`setWeather`) its own way; without those the shared marker and particles do it.

The theme is picked in Settings → Theme and saved as `theme` in the backend's config; the window reloads once. `--theme <id>`
overrides it for one start. The welcome tour is always in `azabu`, because it talks about that building.

Everything else is shared and reads only the plan: who has which desk (`seating.js`), walking (`walk.js`), people, camera and
mods. So a change of theme moves the desks, not the desk numbers. A theme's private data goes in the `own` fields.

Two rules hold in every theme:

- A paper person is an agent (the secretary is one too), or the person at the keyboard, who always has a gold star above them (`renderer/you.js`, Settings → You; off until picked). A theme draws nothing else shaped like a person.
- No roof or near wall that hides the inside.

To add a theme, write its folder, list it in `themes/index.js` and run `node --test test/themes.test.js` in `app/`: every
listed theme is held to the rules in `tools/theme-kit/rules.mjs`. The rules today's office does not keep are named in `themes.test.js`: it
sometimes moves other spaces when one opens or comes back. A new theme should need no exceptions. `examples/themes/corridor/`
is a complete small theme to start from. Large surfaces should stay just under the glow threshold (`RENDER.bloom` in
`scene/core.js`): a little lighter and whole walls glow.

### The spaceship

- **Places stay** (`ship/places.js`). A space is a run of desk columns on one side of the corridor. Opening, closing or growing
  a space never moves another. A closed space's place is kept five minutes, and is used by a new one only when nothing else is
  free on that length. A space that needs more desks takes free columns to its right, then to its left, then a longer ship;
  only when none of that works does it move, alone. The ship has seven lengths (22 to 62 m), then pages. It is packed again
  only at the next start.
- **Parts that do not move are merged** (`bake` in `ship/kit.js`), one mesh per material. Chairs and tablets are instanced
  over the ship. Give anything that moves `userData.live = true`.
- **Walls are drawn from the inside only**, so the camera can go behind them.
- **Outside** (`ship/outside.js`): rain is a meteor shower, snow an aurora, fog cosmic dust. All of it is farther away than the
  camera gets, so nothing passes in front of people.

A theme can also be a folder outside the app (`examples/themes/corridor/`): `theme.json` and an `index.js` that exports
`(sdk) => theme` and imports only its own files; `themes/sdk.js` is what it gets. Authors work from `docs/theme-prompt.md` with
`tools/theme-kit/check.mjs` (the rules, in a process that may only read) and `tools/theme-kit/preview.mjs` (pictures). `--theme-dir` opens
such a folder on a fake world. Neither tool says that a theme is safe to run.

**Imported themes** (Settings: "added by you") are what people have their own agent make, or get from elsewhere: programs the office knows nothing about. `theme-library.js` (main) reads `<configDir>/themes/`, asks in a native dialog, and remembers the yes for the hash of the files;
the page can only list and pick. The theme, the 3D scene and the floor planning then run in `<iframe sandbox="allow-scripts">` on `shinazabu-scene://<hash>/`
(`renderer/frame/scene.js`); `renderer/frame/remote.js` stands in for `createOffice` and `FloorPlans` in the page. Every message passes `renderer/frame/protocol.js`: `forFrame` lets
in what a theme may know, `fromFrame` believes only known addresses and plain numbers. What holds a hostile theme:
- **Network:** the page's policy, the WebRTC names deleted first (`frame/shut.js`), a dead proxy for the window's session
  (`shutNetwork` in `main.js`), and `host-resolver-rules`: no host name is looked up for any window, so nothing in the renderer can use one.
- **Keyboard:** Chromium's `BlockingFocusWithoutUserActivation`, and a clear sheet over the frame that takes the pointer and tells the scene of it, so that the frame never has a real press to use.
  This feature is off by default in Chromium: **after an Electron update run `npm run test:window`** before anything else.
- **Hanging, flooding, heavy messages, throwing:** the watch in `remote.js`; the office reloads in its own theme and the imported one stays off until it is picked again.

`npm --prefix app run test:window` tries all of this with hostile themes in the real app (fake world, own config folder; windows open for about three minutes). It is not part of `npm test`.
`skills/review-theme/SKILL.md` is what an agent follows when a person has a theme checked; the agent gets a numbered copy in `<configDir>/theme-checks/` and can only read.

`test/theme-boundary.test.js` fails when shared code imports from a theme's folder or uses names that only today's office has.
`test/theme-unchanged.test.js` compares today's office (plans, paths, every object in the scene) with a recording.

## Development flags

`--shot` and `--perf` don't take the single-instance lock, so they can run next to Shin Azabu.
They run the backend read-only (`SHINAZABU_PASSIVE=1`): no forward clean-up, no notifications or sounds, and every
live action (send, approve, hire, new space, shells, forwards, close, add machine) is refused; reads work, and
mark-seen is ignored so a screenshot never turns "done" into "idle".

In `app/`: `npm start -- <flags>` or `npx electron . <flags>`. Most flags also have a `SHINAZABU_*` variable.

| Flag | What it does |
|---|---|
| `--shot <file.png>` | Load, save one screenshot, quit (read-only real backend unless `--world`). `--after <ms>` sets the wait, default 4000 |
| `--capture <file.png>` | An ordinary window you can move the camera in (use with `--world`). Prints `CAPTURE pid=<pid>`, then `WANDERING <n> <spots>` whenever the agents out wandering change; `kill -USR1 <pid>` saves the window as `<file>-<k>.png` |
| `--perf <s>` | Open a visible window, warm up 3 s, measure frame times, print one `PERF {…}` line and quit. `--maximize` fills the display, `--perf-load <k>` renders each frame k times to measure GPU headroom |
| `--world welcome` | The welcome tour's world: runs the tour without writing the `onboarded` flag, so it can be replayed freely |
| `--world demo\|busy\|sizes:8,2,2` | A fake world (demo: small; busy: 15 agents / 8 spaces; sizes: that many people in each space) and no backend. Any other name ends the app. Its sends, approvals, new spaces and forwards stay in memory. `SHINAZABU_WORLD` |
| `--time HH:MM` | Scene time (picks the weather preset). `SHINAZABU_TIME` |
| `--weather <preset>` | Force a preset: `night` `day` `dusk` `mist` `rain` `snow`. `SHINAZABU_WEATHER` |
| `--usage <u>` | Fake world only: made-up subscriptions: `0`, `1`, `3`, `low`, `stale` |
| `--real-weather <w>` | Fake world only: pretend the backend reported `rain`, `snow` or `fog`, optionally with a fog level `:淡` `:中` `:浓` |
| `--theme <id>` | This theme (`azabu`, `ship`), whatever Settings says. `SHINAZABU_THEME` |
| `--theme-dir <folder>` | The theme in this folder, on a fake world only (`--world`) |
| `--idle spots` | Fake world: every agent is idle and at one of the theme's idle spots from the start |
| `--then <ms>` | With `--shot`: a second picture, `…-later.png`, that much later |
| `--mod-slot meeting` | With `--mod-dir`: the mod in the meeting place instead of the near one |
| `--view <name>` | Camera view. `SHINAZABU_VIEW` |
| `--floor <W>x<D>` | Floor size (at least 18x16). `SHINAZABU_FLOOR` |
| `--machine <name>` | Switch to that machine's floor after loading. `SHINAZABU_MACHINE` |
| `--focus <address>` | Put the camera on that person's seat. `SHINAZABU_FOCUS` |
| `--walkin <ms>` | Fake world only: someone walks in from the elevator after that long |
| `--open <a>[,<b>…]` | Open those people's conversations |
| `--inbox` | Open the inbox |
| `--form <kind>` | Open a form: `floor`, `new[:<folder>]`, `hire:<roomId>`, `ports[:<roomId>]`, `settings`, `spaces`; `create:<folder>` fills and submits a new space (fake world only) |

Backend variables: `SHINAZABU_CONFIG_DIR`, `SHINAZABU_RETRY_MS`, `SHINAZABU_HC`, `SHINAZABU_RECONCILE_MS`,
`SHINAZABU_NO_NET`.

    npx electron . --world busy --weather rain --shot /tmp/rain.png
    npx electron . --perf 10 --maximize --weather night

## First launch and the web build

The welcome tour runs once: first launch is a `config.json` without `"onboarded": true`. The backend writes the flag after the
window is back in the real office. To see the first run again, point `SHINAZABU_CONFIG_DIR` at an empty directory (or remove
the key). A normal launch takes the single-instance lock, so quit Shin Azabu first. Settings → General → "Replay
welcome tour" runs it again; replay does not reset the flag (finishing a replay just sends `onboarded: true` again). A dev
`--world welcome` launch without a WebGL scene stays put (the debug panel) instead of finishing into the tour again. The
welcome world keeps the drawers' memory (each agent's chat / terminal view, drafts, terminal widths) in memory only, and a
link clicked in its terminals opens nothing.

    cd app && npm run build-web    # static English demo of the tour in app/dist-web/

The web builder accepts an empty directory or its own unmodified output. A hidden `.shinazabu-build` file records a
digest of that output. Move old builds without a digest aside, or use `npm run build-web -- --out <empty-directory>`.

Desktop only (a fine pointer and a window of at least 900x600); otherwise a notice with the GitHub link. `?desktop=1` forces the desktop path (for automated checks);
`?time=`, `?weather=` and `?view=` work like the CLI flags.

## Mods

The mod format is in [mods.md](mods.md). The sample mod is `examples/mods/hello-fax/`; the fake world (`--world demo|busy`)
runs it. Its model is generated: `node tools/mod-sample/make-hello-fax.mjs` rewrites `area.glb` from the office's own shape
helpers, with the vendored GLTFExporter (below). Run it again when the model format or limits change. It is a script for
this one sample, not an authoring kit.

## Secretary

`backend/src/secretary/`:

| File | What it holds |
|---|---|
| `index.js` | `Secretary`: the ops, which spaces may be read, clearing, what is published in the world |
| `store.js` | the folder: permissions, records, `state.json`, `places.json`, soul and memory, pruning |
| `recorder.js` | which finished turns, asks and prompts become records; backfill from transcripts; who moved between spaces |
| `agent.js` | the one terminal (start, reuse, stop, restart) and `ask`, which hands it a job and checks the result |
| `texts.js` | job description, default soul and prompts, English and Chinese |
| `standup.js` | the window, the material, the check of the list, the steps prepare → list → pick → report |

The app side is `renderer/secretary.js` (state helpers), `ui/secretary-settings.js`,
`ui/standup.js` (the front of their panel: the tabs Standup and Chat, the latter `ChatView` of `ui/conversation.js`; the
terminal is its back) and `themes/azabu/reception.js`.

**Data**, under `<config dir>/secretary/` (folders 0700, files 0600):

- `records/YYYY-MM-DD.jsonl`, by the local day of `rec`, one record a line:
  `{ id, at, rec, room, roomName, machine, folder, address, name, app, kind: "prompt"|"done"|"blocked", text, source, turn }`.
  `at` is when it happened, `rec` when it was written; `rec` never goes back.
- `state.json`: `{ last: null | { id, from, cutoff, madeAt, carriedIn }, open: [item], dropped: [{ room, title, to }] }`,
  an item being `{ id, status: "done"|"open", room, space, title, detail, refs }`. An unreadable one is renamed to
  `state.json.bad`.
- `places.json`: by address, `{ room, created, movedAt, clock }`, so that a move between spaces is noticed after a
  restart. No conversation text.
- `home/`, the agent's working folder: `AGENTS.md` and `CLAUDE.md` (written at each start), `.claude/settings.json`
  (Claude Code only), `soul.md`, `memory.md`, `standup/<id>/` with `material.md`, `items.json`, `selection.json` and
  `report.md`.

**Windows and access compare `rec`, never `at`**: what a standup covers, and whether a record is from after a space was
allowed. A turn that ended before the cutoff but was written after it is then in the next standup instead of in none.

Known limits:

- With a wrong clock (set back, or a remote machine's off from this one's), turns may be missing.
- In narrow cases a turn from before a space was allowed may be recorded: this clock was ahead and the office restarted,
  or a remote machine's clock is ahead and it was offline when its space was allowed.
- An unfinished item that rested only on a live agent can come back if, while replacing a report, it was
  dropped under another title and the replacement was then given up.

**Config**, `config.json` → `secretary`, changed only by the secretary (`settings_set` leaves it alone):

| Key | |
|---|---|
| `enabled`, `app` | on or off; `claude`, `codex`, `antigravity`, `kiro` or `opencode` (Settings offers the first four) |
| `enabledAt` | nothing from before it is recorded |
| `spaces` | `{ "<roomId>": { allowedAt, clocks? } }`, the spaces that may be read |
| `enabledClocks` | like `clocks`: by remote machine, a time of its own clock up to which its turns are not read back |
| `freshSince`, `terminal` | no session from before `freshSince` is reused, except `terminal`, the one started since |
| `again` | what has to be cleared once more when the old agent has ended: `{ soul?, memory?, records?, work? }` |

**Terminal.** Local, in `home/`, started with `keep` and `no_parent`, labelled `shinazabu.secretary` with the first 12
hex digits of the SHA-256 of the `home/` path, so offices on different config folders keep different secretaries. It has
no `herdr.space` label; it and everything it starts are left out of people, shells and recent folders, and published as
`state.secretary.person`.

**Ops** (all refused in passive mode):

| Op | Arguments |
|---|---|
| `secretary_set` | `{ enabled?, app? }` |
| `secretary_space` | `{ roomId, allowed }` |
| `secretary_clear` | `{ what: "soul"\|"memory"\|"records" }` |
| `secretary_open` | `{ what: "folder"\|"soul" }` |
| `secretary_standup` | `{ do: "prepare"\|"report"\|"drop"\|"retry"\|"seen", ids?, itemId? }` (`ids` with report, `itemId` with drop) |
| `secretary_watch` | `{ on }`: the Standup tab is being looked at, so no "ready" notification |

**Fake standup.** `--world demo` and `--world busy` have a secretary (Claude Code, four spaces allowed) waiting at a
sample list; `--open secretary` opens the panel. `fakeworld.js` runs the ops in memory: preparing and writing a report
take about a second, and nothing fails. The welcome tour and the web demo have no secretary.

## Character art

The people come from `art/characters/` (source frames and masks, committed; the catalog is `art/characters/catalog.json`).
When the art changes, repack it:

    cd app && npm run sync-characters

It trims every frame, halves it and packs one atlas plus one mask atlas per character into
`app/renderer/assets/characters/` (committed). Options: `--src <dir>`, `--out <dir>`, `--scale 2`, `--ids a,b`. Frame
counts are read from each `character.json`, so new frames only need a re-run. See [art/characters/README.md](../art/characters/README.md).

The app icon (`app/icons/`) is exported from `art/app-icon/master.png` with `python3 tools/export_app_icon.py` (Pillow).

## Tests

    npm --prefix app test        # renderer logic, the three.js scene (no GPU), jsdom panels
    npm --prefix backend test    # backend
    npm --prefix app run typecheck   # backend and app files that start with // @ts-check

None of these needs herdr-core, internet access or a display. Backend integration tests open local WebSocket ports.

## Source and dependency notes

Earlier versions of the screen readers used a local Herdr Feed mod as their starting point.
The activity reader, screen message selection and Claude reply parser have since been rewritten in
`backend/src/screen/`. The local mod is not part of the distribution.

The overrides in `app/package.json` pin build dependencies used by electron-builder. Recheck them when
upgrading the builder. Run `npm audit` in both packages and test the macOS arm64 bundle with
`npm run dist -- --dir --publish never` from `app/` before removing the pins.

## Vendored files

The Electron version and the three.js, xterm.js 5.5.0, addon-fit 0.10.0 and addon-webgl 0.18.0 files (`app/renderer/vendor/`) are pinned;
upgrading means copying them again and checking sha256. The terminals draw with WebGL (the DOM renderer, xterm's
fallback, lets rows with bold CJK or “ ” run past their columns) and fall back to the DOM renderer without it. Platform-specific notifications and sounds live in
`backend/src/platform/`. The backend opens local files with `open` on macOS and `xdg-open` on Linux.

sha256 of the vendored three.js r128 files (`app/renderer/vendor/three/`):

- `three.min.js` `9274bbcec8d96168626c732b5d31c775aa8cfb7eaa0599bec0c175908a2c1ce2`
- `GLTFLoader.js` `5c15967ba830918a9caea6338712c994c354bccd4edc4569bde411c3ec06a3e6`: from
  `https://unpkg.com/three@0.128.0/examples/js/loaders/GLTFLoader.js` (non-module build, sets `THREE.GLTFLoader`);
  loads mod area models (`scene/modarea.js`).
- `GLTFExporter.js` `a228cae09518e5034600a1aec65c3b3453f706f8943e542721c63c5e5727499c`: from
  `https://unpkg.com/three@0.128.0/examples/js/exporters/GLTFExporter.js` (non-module build, sets `THREE.GLTFExporter`);
  not loaded by the app: only `tools/mod-sample/make-hello-fax.mjs` uses it, to write the sample mod's `area.glb`.
