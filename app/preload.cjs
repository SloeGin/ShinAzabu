const { contextBridge, ipcRenderer, webUtils } = require("electron");
// Scene overrides (time / weather / view) arrive from main as one --shinazabu-scene=<json> argument.
let sceneOverrides = {};
try {
  const a = process.argv.find((x) => x.startsWith("--shinazabu-scene="));
  if (a) {
    const o = JSON.parse(decodeURIComponent(a.slice("--shinazabu-scene=".length)));
    for (const k of ["time", "weather", "view", "floor", "probes", "perf", "perfload", "world", "dev", "onboard", "weatherNotice", "machine", "focus", "walkin", "realweather", "open", "inbox", "form", "tags", "radial"]) if (typeof o[k] === "string") sceneOverrides[k] = o[k];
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
  onFoldPanels: (cb) => { ipcRenderer.on("shinazabu:fold-panels", () => cb()); },   // Shift+Esc: fold every drawer
  onNewRoom: (cb) => { ipcRenderer.on("shinazabu:new-room", () => cb()); },   // Cmd+O: the New space form
  onOpenPerson: (cb) => { ipcRenderer.on("shinazabu:open-person", (_e, a) => { if (typeof a === "string") cb(a); }); },   // a notification was clicked
  finishWelcome: () => ipcRenderer.invoke("shinazabu:finish-welcome"),   // the tour ended: reopen in the real office
  replayWelcome: () => ipcRenderer.invoke("shinazabu:replay-welcome"),   // Settings: reopen on the welcome tour
  // a dropped File's local path (Electron 32+ no longer puts it on the File); "" for things that are not local files
  pathForFile: (file) => { try { return webUtils.getPathForFile(file) || ""; } catch { return ""; } },
});
