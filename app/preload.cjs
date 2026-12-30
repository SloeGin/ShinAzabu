const { contextBridge, ipcRenderer, webUtils } = require("electron");
// Scene overrides (time / weather / view) arrive from main as one --shinazabu-scene=<json> argument.
let sceneOverrides = {};
try {
  const a = process.argv.find((x) => x.startsWith("--shinazabu-scene="));
  if (a) {
    const o = JSON.parse(decodeURIComponent(a.slice("--shinazabu-scene=".length)));
    for (const k of ["time", "weather", "view", "theme", "floor", "probes", "perf", "perfload", "world", "dev", "onboard", "weatherNotice", "machine", "focus", "walkin", "realweather", "usage", "trouble", "ask", "modslot", "themedir", "idle", "open", "inbox", "form", "tags", "radial", "mod", "modstate", "modunread"]) if (typeof o[k] === "string") sceneOverrides[k] = o[k];
  }
} catch {}
Object.freeze(sceneOverrides);

contextBridge.exposeInMainWorld("shinazabu", {
  getBackend: () => ipcRenderer.invoke("shinazabu:get-backend"),
  sceneOverrides,
  toggleFullscreen: () => ipcRenderer.invoke("shinazabu:toggle-fullscreen"),
  onFullscreen: (cb) => { ipcRenderer.on("shinazabu:fullscreen", (_e, on) => cb(!!on)); },
  onBackendRestart: (cb) => { ipcRenderer.on("shinazabu:backend-restart", () => cb()); },
  onClosePanel: (cb) => { ipcRenderer.on("shinazabu:close-panel", () => cb()); },   // Cmd+W (main keeps it from closing the window)
  onFoldPanels: (cb) => { ipcRenderer.on("shinazabu:fold-panels", () => cb()); },   // Shift+Cmd+↓: fold every drawer
  onFoldPanel: (cb) => { ipcRenderer.on("shinazabu:fold-panel", () => cb()); },   // Cmd+↓: fold the active drawer
  onFlip: (cb) => { ipcRenderer.on("shinazabu:flip-prev", () => cb(-1)); },   // Cmd+↑: turn the active drawer
  // a mod panel's page has the keyboard focus (or no longer): main then catches Cmd+← / Cmd+→ / Esc for the office to ask the page
  setModFocus: (on) => { ipcRenderer.send("shinazabu:mod-focus", on === true); },
  onModKey: (cb) => { for (const [ch, key, shift] of [["left", "ArrowLeft", false], ["right", "ArrowRight", false], ["shift-left", "ArrowLeft", true], ["shift-right", "ArrowRight", true], ["escape", "Escape", false]]) ipcRenderer.on(`shinazabu:mod-key-${ch}`, () => cb(key, shift)); },
  onWindowFocus: (cb) => { ipcRenderer.on("shinazabu:window-focus", () => cb()); },   // main forgot the mod focus when the window lost it: tell it again
  onNewRoom: (cb) => { ipcRenderer.on("shinazabu:new-room", () => cb()); },   // Cmd+O: the New space form
  onOpenPerson: (cb) => { ipcRenderer.on("shinazabu:open-person", (_e, a, entryId) => { if (typeof a === "string") cb(a, typeof entryId === "string" || typeof entryId === "number" ? entryId : undefined); }); },   // a notification was clicked
  finishWelcome: () => ipcRenderer.invoke("shinazabu:finish-welcome"),   // the tour ended: reopen in the real office
  replayWelcome: () => ipcRenderer.invoke("shinazabu:replay-welcome"),   // Settings: reopen on the welcome tour
  // imported themes: main reads the folder, asks the person and remembers the answer; the page never can (theme-library.js)
  themeList: () => ipcRenderer.invoke("shinazabu:theme-list"),
  themePick: (id) => ipcRenderer.invoke("shinazabu:theme-pick", String(id)),
  themeStart: (id) => ipcRenderer.invoke("shinazabu:theme-start", String(id)),
  themeUp: (hash) => ipcRenderer.invoke("shinazabu:theme-up", String(hash)),
  themeFailed: (hash, why) => ipcRenderer.invoke("shinazabu:theme-failed", String(hash), String(why)),
  themeFolder: () => ipcRenderer.invoke("shinazabu:theme-folder"),
  // a dropped File's local path (Electron 32+ no longer puts it on the File); "" for things that are not local files
  pathForFile: (file) => { try { return webUtils.getPathForFile(file) || ""; } catch { return ""; } },
});
