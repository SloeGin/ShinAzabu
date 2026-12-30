import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, Notification, protocol, screen, shell } from "electron";
import { execFile, spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isAllowedNav, isExternalHttp, windowKey } from "./nav.js";
import { launchError, launchMode, optionOf, backendEnv, backendArgs, hostMessage, isFirstRun, configFile, welcomeTransition, restartDelay } from "./mode.js";
import { readPackage } from "./theme-package.js";
import { serveScene } from "./themeproto.js";
import { ThemeLibrary, consentQuestion } from "./theme-library.js";
import { FIXED, defaultBounds, restoreBounds, windowStateFile, readWindowState, writeWindowState } from "./window-state.js";
import { resolveModUrl, readServed, responseHeaders, allowFrameNav } from "./modproto.js";

const here = path.dirname(fileURLToPath(import.meta.url));
// the app icon (icons/: png for the window and the macOS Dock while run unpackaged, icns / ico for a packaged build)
const ICON = path.join(here, "icons", "icon.png");
app.setName("Shin Azabu");   // the name inside the program (the macOS menu bar / Dock name comes from the bundle: scripts/name-dev-app.mjs)
const BACKEND_MAIN = path.join(here, "..", "backend", "src", "main.js");
const APP_URL = pathToFileURL(path.join(here, "renderer", "index.html")).href;
const argv = process.argv.slice(process.defaultApp ? 2 : 1);   // `electron .` passes the app path first; a packaged app does not
const argOf = (k) => optionOf(argv, k);
const shotPath = argOf("--shot");
const shotAfter = Number(argOf("--after") ?? 4000), shotThen = Number(argOf("--then") ?? 0) || 0;
const capturePath = argOf("--capture");   // dev: an interactive window that saves a screenshot on SIGUSR1 (see createWindow)
// --perf <seconds>: open a real (visible, focused) window, let the renderer measure frame times for that long
// after a 3 s warm-up, print one "PERF {…}" line and quit. --maximize fills the display (real size and pixel ratio).
const perfSecs = Number(argOf("--perf") ?? 0) || 0;
const maximize = argv.includes("--maximize");
// Scene overrides: CLI flags win over env (SHINAZABU_TIME=HH:MM, SHINAZABU_WEATHER=<preset>, SHINAZABU_VIEW=<view>,
// SHINAZABU_FLOOR=<W>x<D> office floor size (min 18x16), --probes / SHINAZABU_PROBES=1 ignored since F3).
// The renderer validates them; here they are only forwarded as strings.
// --mod-dir <folder> (fake world only, the mod kit's preview): serve that mod folder first and show its mod alone
const modDir = argOf("--mod-dir") ? path.resolve(argOf("--mod-dir")) : null;
// --theme-dir <folder> (fake world only, the theme kit's preview): the office in that theme, its files read once, here
const themeDir = argOf("--theme-dir") ? path.resolve(argOf("--theme-dir")) : argOf("--theme-dir");
const refuse = (why) => { console.error(why); app.exit(2); process.exit(2); };
{ const why = launchError({ world: argOf("--world") ?? process.env.SHINAZABU_WORLD ?? null, themeDir, usage: argOf("--usage"), ask: argOf("--ask") }); if (why) refuse(why); }
protocol.registerSchemesAsPrivileged(["shinazabu-mod", "shinazabu-scene"].map((scheme) => ({ scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } })));
const themePkg = themeDir ? await readPackage(themeDir) : null;
if (themePkg && !themePkg.ok) refuse(themePkg.reasons.join("\n"));
let sceneOverrides = Object.fromEntries([
  ["themedir", themePkg?.manifest.id],
  ["idle", argOf("--idle") ?? undefined],                              // fake world only: "spots" = idle people start at the idle spots
  ["time", argOf("--time") ?? process.env.SHINAZABU_TIME],
  ["weather", argOf("--weather") ?? process.env.SHINAZABU_WEATHER],
  ["view", argOf("--view") ?? process.env.SHINAZABU_VIEW],
  ["theme", argOf("--theme") ?? process.env.SHINAZABU_THEME],          // this theme, whatever Settings says
  ["floor", argOf("--floor") ?? process.env.SHINAZABU_FLOOR],
  ["probes", argv.includes("--probes") ? "1" : process.env.SHINAZABU_PROBES],
  ["perf", perfSecs > 0 ? String(perfSecs) : undefined],
  ["perfload", argOf("--perf-load") ?? undefined],
  ["world", argOf("--world") ?? process.env.SHINAZABU_WORLD],       // F4: fake world for shots / perf (demo | busy)
  ["machine", argOf("--machine") ?? process.env.SHINAZABU_MACHINE], // F4: switch to this machine's floor after load
  ["focus", argOf("--focus") ?? process.env.SHINAZABU_FOCUS],       // F5: close camera on this person's seat (address)
  ["walkin", argOf("--walkin") ?? undefined],
  ["realweather", argOf("--real-weather") ?? undefined],               // fake world only: rain|snow|fog[:light|medium|heavy] as if from the backend
  ["usage", argOf("--usage") ?? undefined],                            // fake world only: made-up subscriptions (0 | 1 | 3 | low | stale)
  ["trouble", process.argv.includes("--trouble") ? "1" : undefined],  // fake world only: settings that need the person
  ["ask", argOf("--ask") ?? undefined],                                // fake world only: the first ask as told by the agent (told | tall | long | question | remote | terminal)
  ["open", argOf("--open") ?? undefined],                              // F6: open this person's conversation after load (address)
  ["form", argOf("--form") ?? undefined],                              // F7: open a form after load (new[:folder] | hire:<room> | ports[:<room>] | settings | spaces)
  ["tags", argv.includes("--tags") ? "1" : undefined],                 // show the Space name tags after load (shots)
  ["radial", argOf("--radial") ?? undefined],                          // open a space's quick radial after load (shots): <roomId>[:main|fire[:<slice>[!]]] (! = clicked once)
  ["inbox", argv.includes("--inbox") ? "1" : undefined],
  ["mod", modDir ? path.basename(modDir) : undefined],                // the mod kit's preview: this mod folder's mod alone in the fake world's near plot
  ["modstate", argOf("--mod-state") ?? undefined],                     // … in this state
  ["modslot", argOf("--mod-slot") ?? undefined],                       // … in this place: near (default) | meeting
  ["modunread", argOf("--mod-unread") ?? undefined],                   // … with this many unread               // F6: open the inbox list after load                          // F5: fake world only: a new person walks in after <ms>   // render each frame k times: 60 fps at k means ≥ k× GPU headroom
].filter(([, v]) => typeof v === "string" && v.length > 0 && v.length < 200));
// I2: --world demo|busy needs no backend; --shot / --perf run a passive backend; a normal run is the only instance
const mode = launchMode({ world: sceneOverrides.world ?? null, shot: !!shotPath, perf: perfSecs > 0 });
// a shot's window may sit behind other windows: macOS occlusion would stop it painting, and the capture would be the
// bare background colour
if (shotPath) app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
// No frame may take the keyboard by script (window.focus(), focus() …) unless its iframe is allowed to: an imported theme would read what is
// typed in the office. Nothing in the page can hold that off (inert, taking the focus back: tried); test-window/hostile.mjs watches it.
app.commandLine.appendSwitch("enable-blink-features", ["BlockingFocusWithoutUserActivation", app.commandLine.getSwitchValue("enable-blink-features")].filter(Boolean).join(","));
// No host name is ever looked up: a theme could write words into one, and neither the page's policy nor the proxy stops a look-up. The office's
// window only talks to 127.0.0.1; the backend is a process of its own and not concerned.
app.commandLine.appendSwitch("host-resolver-rules", "MAP * ~NOTFOUND, EXCLUDE 127.0.0.1");
// Only the person's own office uses its data folder: a second program in it, as for a picture or a test, rebuilds the caches the running one has open.
if (!mode.singleInstance || process.env.SHINAZABU_APART === "1") {   // SHINAZABU_APART: a test of the acting office (test-window/hub.mjs)
  const own = fs.mkdtempSync(path.join(os.tmpdir(), "shin-azabu-"));
  app.setPath("userData", own);
  // Chromium may still write a few small files after this: the system clears its temporary folder
  process.on("exit", () => { try { fs.rmSync(own, { recursive: true, force: true }); } catch { /* in use */ } });
}
const secondInstance = mode.singleInstance && !app.requestSingleInstanceLock();
if (secondInstance) { console.error("Shin Azabu is already running: focusing that window"); app.quit(); }
// First launch (config.json without onboarded: true, no tool flag): this normal run opens on the welcome tour. The
// backend still starts (the switch to the real office is quick); the welcome renderer never connects to it.
const devWelcome = sceneOverrides.world === "welcome";   // --world welcome: the tour without a backend or the flag
if (devWelcome) sceneOverrides.dev = "1";   // the renderer: no scene is no reason to finish (it would only reopen the tour)
if (!secondInstance) {
  let config = null;
  try { config = JSON.parse(fs.readFileSync(configFile(process.env, os.homedir()), "utf8")); } catch { /* missing or broken: not onboarded */ }
  if (isFirstRun(config, { world: sceneOverrides.world ?? null, shot: !!shotPath, perf: perfSecs > 0, capture: !!capturePath })) {
    console.log("welcome: first run");
    if (config?.realWeather !== false) sceneOverrides.weatherNotice = "1";
    sceneOverrides.world = "welcome";
  }
}
// shinazabu-mod://<id>/…: mod panels, models, icons and mod.json (see modproto.js). Privileged schemes must be registered
// before the app is ready; the handler is installed in whenReady. corsEnabled + Access-Control-Allow-Origin: without them
// Chromium blocks the office page's (file://) fetch of mod.json / area.glb and a sandboxed panel's module scripts (origin
// "null"); a panel still reaches only its own mod: every response carries its CSP (responseHeaders), and its frame may
// not navigate out of shinazabu-mod://<id>/ (will-frame-navigate in createWindow).
// (registered at the top, before the theme folder is read: it must happen before the app is ready)
const CONFIG_DIR = process.env.SHINAZABU_CONFIG_DIR || path.join(os.homedir(), ".config", "shinazabu");   // same as the backend
// a fake world runs the repo's example mods (examples/mods/hello-fax), found first so a mod of the same id installed
// in the config folder never changes a shot; a missing root is skipped
const MOD_ROOTS = mode.backend ? [path.join(CONFIG_DIR, "mods")] : [path.join(here, "..", "examples", "mods"), path.join(CONFIG_DIR, "mods")];
if (modDir && !mode.backend) MOD_ROOTS.unshift(path.dirname(modDir));
// Imported themes (<configDir>/themes): only main reads them and asks the person (theme-library.js)
const themesDir = path.join(CONFIG_DIR, "themes");
const configLanguage = () => { try { return JSON.parse(fs.readFileSync(configFile(process.env, os.homedir()), "utf8")).language; } catch { return "en"; } };
/** Whether this computer's shell finds Claude (asked each time: it may have been installed since). Runs nothing of Claude's. */
const hasClaude = () => new Promise((ok) => execFile(process.env.SHELL || "/bin/sh", ["-lic", "command -v claude"], { timeout: 4000 }, (err, out) => ok(!err && !!out.trim())));
const reviewSkill = () => { try { return fs.readFileSync(path.join(here, "..", "skills", "review-theme", "SKILL.md"), "utf8"); } catch { return ""; } };
const themes = new ThemeLibrary({ dir: themesDir, stateFile: path.join(CONFIG_DIR, "imported-themes.json"), skill: reviewSkill(), ask: async ({ manifest, hash }) => {
  const { options, answers } = consentQuestion({ manifest, hash, lang: configLanguage(), canCheck: !!mode.backend && !!reviewSkill() && await hasClaude() });
  return answers[(await dialog.showMessageBox(win, options)).response];
} });
const own = (event) => isAllowedNav(event.senderFrame?.url, APP_URL);   // the office's page alone: no mod's panel, no theme's frame
for (const [name, f] of Object.entries({
  "theme-list": () => themes.list(), "theme-pick": (id) => themes.pick(id), "theme-start": async (id, wc) => { await shutNetwork(wc); return themePkg?.manifest.id === id ? { hash: themePkg.hash, manifest: themePkg.manifest } : themes.start(id); }, "theme-up": (hash) => themes.up(hash), "theme-failed": (hash, why) => themes.failed(hash, why),
  "theme-folder": async () => { fs.mkdirSync(themesDir, { recursive: true }); return shell.openPath(themesDir); },
})) ipcMain.handle(`shinazabu:${name}`, (event, ...args) => { if (!own(event)) throw new Error("forbidden"); return f(...args, event.sender); });

/** Before an imported theme starts: this window reaches this computer only (its backend), WebRTC included, which no page policy covers. */
async function shutNetwork(wc) {
  wc.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
  await wc.session.setProxy({ proxyRules: "socks5://127.0.0.1:9", proxyBypassRules: "127.0.0.1" });
}

async function serveMod(request) {
  let id = null;
  try { id = new URL(request.url).host; } catch { /* refused below */ }
  const notFound = () => new Response("not found", { status: 404, headers: responseHeaders(null, null, id) });
  if (request.method !== "GET") return notFound();
  const r = resolveModUrl(request.url, MOD_ROOTS);
  if (!r) return notFound();
  const body = await readServed(r.file);   // null: gone, or grown past the 20 MB cap since resolveModUrl
  if (!body) return notFound();
  return new Response(body, { status: 200, headers: responseHeaders(r.kind, r.file, id) });
}

app.on("second-instance", () => {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
});

// ---- backend supervisor: spawn, parse first stdout line, restart with backoff 1 -> 10 s ----
let child = null, info = null, quitting = false, delay = 1000, retryTimer = null, win = null;
const FIRST_LINE_MS = 15000, STABLE_MS = 30000;
let waiters = [];

function startBackend() {
  if (quitting) return;
  const c = spawn(process.execPath, backendArgs(BACKEND_MAIN), {
    env: backendEnv(process.env, mode),
    stdio: ["pipe", "pipe", "pipe"],
  });
  child = c;
  let buf = "", got = false, startedAt = 0, scheduled = false;
  const schedule = (why, code = null) => {
    if (scheduled || quitting) return;
    scheduled = true;
    clearTimeout(firstTimer);
    if (child === c) { child = null; info = null; }
    // a run that lasted >= 30 s counts as healthy: restart fast again
    if (startedAt && Date.now() - startedAt >= STABLE_MS) delay = 1000;
    const { wait, next } = restartDelay(code, delay);
    console.error(`backend ${why}; restarting in ${wait} ms`);
    retryTimer = setTimeout(startBackend, wait);
    delay = next;
  };
  const firstTimer = setTimeout(() => {
    if (got) return;
    console.error("backend: no first line in 15 s");
    try { c.kill("SIGKILL"); } catch {}
    schedule("hung");
  }, FIRST_LINE_MS);
  c.on("error", (e) => { console.error("backend spawn error:", e.message); schedule("failed to start"); });
  c.stdout.on("data", (d) => {
    buf += d.toString();
    if (got) { buf = hostLines(buf); return; }
    const nl = buf.indexOf("\n");
    if (nl < 0) return;
    got = true;
    clearTimeout(firstTimer);
    try {
      info = JSON.parse(buf.slice(0, nl));
      startedAt = Date.now();
      const w = waiters; waiters = [];
      w.forEach((r) => r(info));
      win?.webContents.send("shinazabu:backend-restart");
      buf = hostLines(buf.slice(nl + 1));
    } catch (e) { console.error("backend: bad first line", buf.slice(0, nl)); c.kill("SIGKILL"); }
  });
  c.stderr.on("data", (d) => process.stderr.write(`[backend] ${d}`));
  c.stdin.on("error", () => {});
  c.on("exit", (code, sig) => {
    clearTimeout(firstTimer);
    if (child === c) { child = null; info = null; }
    schedule(`exited (${code ?? sig})`, code);
  });
}

// Lines after the first: notifications the backend hands over. Shown by Electron they are Shin Azabu's (osascript's
// belonged to Script Editor, which a click opened); a click brings the window forward and opens that person.
const shown = new Set(); // a Notification nobody references is collected, and its click handler with it
function hostLines(buf) {
  let nl;
  while ((nl = buf.indexOf("\n")) >= 0) {
    const m = hostMessage(buf.slice(0, nl));
    buf = buf.slice(nl + 1);
    if (m?.notify) showNote(m.notify);
  }
  return buf.length > 65536 ? "" : buf;
}
function showNote({ title, body, address, entryId }) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: true }); // the backend plays the sound
  shown.add(n);
  const done = () => shown.delete(n);
  n.on("click", () => {
    done();
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
    if (address) win.webContents.send("shinazabu:open-person", address, entryId);
  });
  n.on("close", done);
  n.show();
  setTimeout(done, 10 * 60 * 1000).unref?.();
}

function stopBackend() {
  clearTimeout(retryTimer);
  const c = child;
  if (!c || c.exitCode !== null || c.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const kill = setTimeout(() => { try { c.kill("SIGKILL"); } catch {} }, 2500);
    c.once("exit", () => { clearTimeout(kill); resolve(); });
    try { c.stdin.end(); } catch {}
  });
}

ipcMain.handle("shinazabu:get-backend", (event) => {
  // only the app's own renderer page may learn the token
  if (!isAllowedNav(event.senderFrame?.url, APP_URL)) throw new Error("forbidden");
  return info ?? new Promise((r) => waiters.push(r));
});

// A mod panel's page has the keyboard focus (the renderer says so, per window): before-input-event then lets windowKey
// catch Cmd+← / Cmd+→ (also with Shift) / Esc for the office to ask the page. Forgotten when the window loses the focus (told again when
// it comes back) and when the page navigates or its process goes.
const modFocus = new WeakMap();   // webContents → true
ipcMain.on("shinazabu:mod-focus", (event, on) => {
  if (!isAllowedNav(event.senderFrame?.url, APP_URL)) return;
  if (on === true) modFocus.set(event.sender, true); else modFocus.delete(event.sender);
});

// toolbar ⛶: native fullscreen (on macOS its own Space, like the green button); the renderer hears every change, the green button's too
ipcMain.handle("shinazabu:toggle-fullscreen", (event) => {
  if (!isAllowedNav(event.senderFrame?.url, APP_URL) || !win || win.isDestroyed()) return false;
  win.setFullScreen(!win.isFullScreen());
  return !win.isFullScreen();
});

// The tour ends (finish or skip) -> the real office, which records the flag through the backend (onboard=1);
// Settings -> Replay welcome tour -> the tour again. Either way a fresh window with the new scene overrides.
let switching = false;
async function reopenWindow(action) {
  if (switching || !win || win.isDestroyed()) return;
  switching = true;
  const old = win;
  sceneOverrides = welcomeTransition(sceneOverrides, action, { devWelcome });
  try {
    // the new window first, then the old one goes: never zero windows (window-all-closed quits the app)
    const p = createWindow({ bounds: old.getNormalBounds(), fullscreen: old.isFullScreen(), maximized: old.isMaximized() });
    old.destroy();
    await p;
  } finally { switching = false; }
}
ipcMain.handle("shinazabu:finish-welcome", async (event) => {
  if (!isAllowedNav(event.senderFrame?.url, APP_URL)) return false;
  await reopenWindow("finish");
  return true;
});
ipcMain.handle("shinazabu:replay-welcome", async (event) => {
  if (!isAllowedNav(event.senderFrame?.url, APP_URL)) return false;
  await reopenWindow("replay");
  return true;
});

// ---- window ----
// A normal run opens at the size and place it was last closed with (window.json), else at 85% of the display the
// pointer is on; screenshot / perf / capture runs keep a fixed 1100 × 760 window (window-state.js).
const fixedWindow = !!(shotPath || perfSecs > 0 || capturePath);
const stateFile = windowStateFile(process.env, os.homedir());
function firstBounds() {
  if (fixedWindow) return { bounds: { ...FIXED }, fullscreen: false, maximized: false };
  const saved = readWindowState(stateFile);
  const areas = screen.getAllDisplays().map((d) => d.workArea);
  const bounds = restoreBounds(saved?.bounds, areas);
  if (bounds) return { bounds, fullscreen: saved.fullscreen, maximized: saved.maximized };
  return { bounds: defaultBounds(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea), fullscreen: false, maximized: false };
}
/** Remember this window's size and place (its un-maximized bounds; maximized / fullscreen as flags). */
function rememberWindow(w) {
  if (fixedWindow || !w || w.isDestroyed()) return;
  writeWindowState(stateFile, { bounds: w.getNormalBounds(), fullscreen: w.isFullScreen(), maximized: w.isMaximized() });
}
async function createWindow({ bounds = null, fullscreen = false, maximized = false } = {}) {
  if (!bounds) ({ bounds, fullscreen, maximized } = firstBounds());
  win = new BrowserWindow({
    // fullscreen only when on: an explicit `fullscreen: false` turns full screen off for good on macOS (button and setFullScreen)
    ...bounds, ...(fullscreen ? { fullscreen: true } : {}), backgroundColor: "#0f1531", title: "Shin Azabu", icon: ICON,
    webPreferences: {
      preload: path.join(here, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: !perfSecs && !shotPath,   // a shot window behind others must still paint (else it captures the bare background)
      additionalArguments: [`--shinazabu-scene=${encodeURIComponent(JSON.stringify(sceneOverrides))}`],
    },
  });
  if (maximized && !fullscreen) win.maximize();
  { // saved while it changes (a crash keeps the last size) and when it closes
    const w = win;
    let t = null;
    const later = () => { clearTimeout(t); t = setTimeout(() => rememberWindow(w), 500); };
    for (const ev of ["resize", "move", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen"]) w.on(ev, later);
    w.on("close", () => { clearTimeout(t); rememberWindow(w); });
    w.on("closed", () => clearTimeout(t));
  }
  const wc = win.webContents;
  for (const ev of ["enter-full-screen", "leave-full-screen"]) win.on(ev, () => wc.send("shinazabu:fullscreen", ev === "enter-full-screen"));
  // the mod focus (see modFocus): forgotten on blur, the renderer asked again on focus
  win.on("blur", () => modFocus.delete(wc));
  win.on("focus", () => wc.send("shinazabu:window-focus"));
  wc.on("did-navigate", () => modFocus.delete(wc));
  wc.on("render-process-gone", () => {
    modFocus.delete(wc);
    if (themes.crashed("the window crashed while it was on") && !wc.isDestroyed()) wc.reload();   // with an imported theme on: again, without it
  });
  // Cmd+W (Alt+W off the Mac) closes the active drawer (a terminal drawer detaches: the shell keeps running), never the
  // window: the page decides what it closes. Caught here because the app menu's Close Window shortcut would take it
  // before the page's keydown; preventDefault stops both. Cmd+Shift+W and Cmd+Q keep their usual meaning.
  wc.on("before-input-event", (e, input) => {
    const k = windowKey(input, process.platform, modFocus.get(wc) === true);
    if (!k) return;
    e.preventDefault();
    if (input.isAutoRepeat) return;
    if (k === "fullscreen") win.setFullScreen(!win.isFullScreen());
    else wc.send(`shinazabu:${k}`);
  });
  wc.setWindowOpenHandler(({ url }) => { if (isExternalHttp(url)) shell.openExternal(url); return { action: "deny" }; });
  wc.on("will-navigate", (e, url) => { if (!isAllowedNav(url, APP_URL)) e.preventDefault(); });
  // mod panels (subframes): a frame stays inside its own mod; no web, file, data or other mod's pages
  wc.on("will-frame-navigate", (e) => {
    if (e.isMainFrame) return;
    if (!allowFrameNav(e.frame?.url ?? null, e.url)) { e.preventDefault(); console.error(`blocked frame navigation to ${e.url}`); }
  });
  wc.on("will-attach-webview", (e) => e.preventDefault());
  if (perfSecs > 0) {
    const { screen } = await import("electron");
    const disp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    if (maximize) win.maximize();
    win.show(); win.focus();
    wc.on("console-message", (e) => {
      const m = e.message ?? "";
      if (e.level === "warning" || e.level === "error") console.error(`[renderer] ${m}`);
      if (!m.startsWith("PERF ")) return;
      const r = JSON.parse(m.slice(5));
      console.log("PERF", JSON.stringify({ ...r, display: { size: disp.size, scaleFactor: disp.scaleFactor, refresh: disp.displayFrequency }, window: win.getContentSize() }));
      quitting = true; stopBackend().then(() => app.exit(0));
    });
    // never hang: give up 30 s after the measurement should have ended
    setTimeout(() => { console.error("perf: no PERF line"); quitting = true; stopBackend().then(() => app.exit(1)); }, (perfSecs + 33) * 1000);
    await win.loadFile(path.join(here, "renderer", "index.html"));
    return;
  }
  if (capturePath) {
    // --capture <file.png>: an ordinary interactive window (move the camera by hand). Prints "CAPTURE pid=<pid>", then
    // "WANDERING <n> <spots>" whenever the agents out wandering change; `kill -USR1 <pid>` saves the window as <file>-<k>.png
    console.log(`CAPTURE pid=${process.pid}`);
    await win.loadFile(path.join(here, "renderer", "index.html"));
    let last = "", k = 0;
    setInterval(async () => {
      try {
        const w = await wc.executeJavaScript("JSON.stringify(window.__office?.people?.wandering ?? {})");
        if (w !== last) { last = w; const o = JSON.parse(w); console.log(`WANDERING ${Object.keys(o).length} ${Object.values(o).join(",")}`); }
      } catch { /* page reloading */ }
    }, 500);
    process.on("SIGUSR1", async () => {
      const file = path.resolve(capturePath).replace(/\.png$/i, "") + `-${++k}.png`;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, (await wc.capturePage()).toPNG());
      console.log("saved", file);
    });
    return;
  }
  if (!shotPath) { await win.loadFile(path.join(here, "renderer", "index.html")); return; }
  let code = 0;
  // in shot mode, surface renderer console warnings/errors (three.js warnings, scene failures) on stderr
  wc.on("console-message", (e) => { if (e.level === "warning" || e.level === "error") console.error(`[renderer] ${e.message}`); });
  try {
    await win.loadFile(path.join(here, "renderer", "index.html"));
    await new Promise((r) => setTimeout(r, shotAfter));
    const img = await wc.capturePage();
    fs.mkdirSync(path.dirname(path.resolve(shotPath)), { recursive: true });
    fs.writeFileSync(path.resolve(shotPath), img.toPNG());
    console.log("saved", path.resolve(shotPath));
    if (shotThen > 0) {   // a second picture that much later: what moves
      await new Promise((r) => setTimeout(r, shotThen));
      const later = path.resolve(shotPath).replace(/\.png$/i, "") + "-later.png";
      fs.writeFileSync(later, (await wc.capturePage()).toPNG()); console.log("saved", later);
    }
  } catch (e) { console.error("shot failed:", e); code = 1; }
  finally { quitting = true; await stopBackend(); app.exit(code); }
}

// F6: --appearance light | dark forces the UI panels' colour scheme (prefers-color-scheme); default follows the system
const appearance = argOf("--appearance");
// Off the Mac, Electron's default menu closes the window on Ctrl+W. That key is the shell's there (delete a word; the
// app's own close is Alt+W), so the same menu, with Close Window kept but without its shortcut.
const plainMenu = () => Menu.buildFromTemplate([
  { role: "fileMenu" }, { role: "editMenu" }, { role: "viewMenu" },
  { label: "Window", submenu: [{ role: "minimize" }, { label: "Close Window", click: (_, w) => w?.close() }] },
]);
app.whenReady().then(() => { if (secondInstance) return; protocol.handle("shinazabu-mod", serveMod); protocol.handle("shinazabu-scene", serveScene({ files: (hash) => (themePkg?.hash === hash ? themePkg.files : themes.files(hash)), root: path.join(here, "renderer") })); if (process.platform !== "darwin") Menu.setApplicationMenu(plainMenu()); try { app.dock?.setIcon(ICON); } catch { /* no Dock (Linux, Windows) */ } if (appearance === "light" || appearance === "dark") nativeTheme.themeSource = appearance; if (mode.backend) startBackend(); createWindow().catch((e) => { console.error(e); app.quit(); }); });
app.on("window-all-closed", () => app.quit());
app.on("before-quit", (e) => {
  rememberWindow(win);   // Cmd+Q ends in app.exit, which closes no window: keep its size and place now
  if (quitting) return;
  quitting = true;
  themes.leave();
  e.preventDefault();
  stopBackend().then(() => app.exit(0));
});
