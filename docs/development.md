# Development

[README](../README.md) · this page is in English only.

## Code layout

- `backend/` — Node backend. Talks to herdr-core through `hc connect` (stdio JSON-RPC) and serves the app over a local
  WebSocket (protocol: `backend/src/ws/server.js`; the ops are `handlers` in `backend/src/main.js`). Its only dependency is `ws`.
- `app/` — Electron shell. The main process starts and supervises the backend (restarts with 1→10 s backoff, stops it
  on quit). The renderer is three.js r128 (vendored, no CDN) plus HTML/CSS panels.
- Scene comments cite "Prompt v4 §n": a generic spec for cel-shaded three.js miniature dioramas that the scene was
  built from. It is not in this repository; the header of `app/renderer/scene/office.js` explains how the comments
  use it, and the deviations from it are listed there and at the top of `floor.js`, `zones.js` and `people.js`.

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
| `--world demo\|busy` | A fake world (demo: small; busy: 15 agents / 8 spaces) and no backend. Its sends, approvals, new spaces and forwards stay in memory. `SHINAZABU_WORLD` |
| `--time HH:MM` | Scene time (picks the weather preset). `SHINAZABU_TIME` |
| `--weather <preset>` | Force a preset: `night` `day` `dusk` `mist` `rain` `snow`. `SHINAZABU_WEATHER` |
| `--real-weather <w>` | Fake world only: pretend the backend reported `rain`, `snow` or `fog`, optionally with a fog level `:淡` `:中` `:浓` |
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

Neither suite needs herdr-core, internet access or a display. Backend integration tests open local WebSocket ports.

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
