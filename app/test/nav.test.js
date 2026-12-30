import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedNav, isExternalHttp, windowKey } from "../nav.js";

const app = "file:///x/app/renderer/index.html";
test("isAllowedNav only the app's own index.html", () => {
  assert.equal(isAllowedNav(app, app), true);
  assert.equal(isAllowedNav("file:///x/app/renderer/other.html", app), false);
  assert.equal(isAllowedNav("https://evil.example/", app), false);
  assert.equal(isAllowedNav("garbage", app), false);
  assert.equal(isAllowedNav(undefined, app), false);
});
test("isExternalHttp", () => {
  assert.equal(isExternalHttp("https://a.b/c"), true);
  assert.equal(isExternalHttp("http://a.b"), true);
  assert.equal(isExternalHttp("file:///etc/passwd"), false);
  assert.equal(isExternalHttp("javascript:alert(1)"), false);
  assert.equal(isExternalHttp("nope"), false);
});

// ---- launch mode (I2): single instance, passive tools, no backend for fake worlds ----
import { launchMode, restartDelay, backendEnv, backendArgs, hostMessage } from "../mode.js";
import { WORLD_NAMES } from "../renderer/worldname.js";
import { fakeWorld } from "../renderer/fakeworld.js";

test("launchMode: normal run is the single instance; --shot/--perf are passive; --world spawns no backend", () => {
  assert.deepEqual(launchMode({}), { backend: true, passive: false, singleInstance: true });
  assert.deepEqual(launchMode({ shot: "x.png" }), { backend: true, passive: true, singleInstance: false });
  assert.deepEqual(launchMode({ perf: 10 }), { backend: true, passive: true, singleInstance: false });
  assert.ok(WORLD_NAMES.includes("welcome"));
  for (const w of WORLD_NAMES) {
    assert.ok(fakeWorld(w), `${w} is a renderer fake world`);
    assert.deepEqual(launchMode({ world: w, shot: "x.png" }), { backend: false, passive: false, singleInstance: false });
    assert.deepEqual(launchMode({ world: w }), { backend: false, passive: false, singleInstance: false });
  }
  // an unknown --world name is not a fake world in the renderer either: the real (passive) backend is used
  assert.equal(fakeWorld("bogus"), null);
  assert.deepEqual(launchMode({ world: "bogus", shot: "x.png" }), { backend: true, passive: true, singleInstance: false });
});

test("backendEnv: SHINAZABU_PASSIVE=1 only when passive (an inherited one is dropped)", () => {
  const p = backendEnv({ A: "1" }, { passive: true });
  assert.equal(p.SHINAZABU_PASSIVE, "1"); assert.equal(p.ELECTRON_RUN_AS_NODE, "1"); assert.equal(p.A, "1");
  assert.equal("SHINAZABU_PASSIVE" in backendEnv({ SHINAZABU_PASSIVE: "1" }, { passive: false }), false);
});

test("backendEnv: SHINAZABU_HOST=electron, so the backend hands notifications to the app", () => {
  assert.equal(backendEnv({}, { passive: false }).SHINAZABU_HOST, "electron");
});

test("backendArgs: the backend ignores SIGUSR1, so no process (a mod included) can open its inspector", () => {
  assert.deepEqual(backendArgs("/x/main.js"), ["--disable-sigusr1", "/x/main.js"]);
});

test("hostMessage: a backend notify line after the first, validated; anything else is null", () => {
  assert.deepEqual(hostMessage('{"notify":{"title":"Ann 完成了","body":"Work","address":"t1"}}'),
    { notify: { title: "Ann 完成了", body: "Work", address: "t1" } });
  assert.deepEqual(hostMessage('{"notify":{"title":"x"}}'), { notify: { title: "x", body: "", address: null } });
  assert.equal(hostMessage('{"notify":{"title":"x","address":"mod:a","entryId":"spaces/A"}}').notify.entryId, "spaces/A");
  assert.equal(hostMessage('{"notify":{"title":"x","address":"mod:a","entryId":12}}').notify.entryId, 12);
  for (const bad of [{}, [], null, true, "", NaN]) assert.equal("entryId" in hostMessage(JSON.stringify({ notify: { title: "x", entryId: bad } })).notify, false, String(bad));
  for (const bad of ["", "garbage", "{}", '{"notify":{}}', '{"notify":{"title":5}}', '{"port":1}', "null"]) assert.equal(hostMessage(bad), null, bad);
  assert.equal(hostMessage(JSON.stringify({ notify: { title: "t", address: 7 } })).notify.address, null);
  // a mod's inbox notification: the mod:<id> address goes to the renderer unchanged
  assert.equal(hostMessage(JSON.stringify({ notify: { title: "Fax", body: "1 new", address: "mod:fax" } })).notify.address, "mod:fax");
});

test("windowKey: Cmd+↑/↓ on the Mac and Alt+↑/↓ elsewhere flip and fold; with Ctrl, the other modifier, or isComposing they do not", () => {
  const k = (key, mods = {}) => ({ type: "keyDown", key, ...mods });
  assert.equal(windowKey(k("ArrowDown", { meta: true }), "darwin"), "fold-panel");
  assert.equal(windowKey(k("ArrowUp", { meta: true }), "darwin"), "flip-prev");
  for (const pf of ["linux", "win32"]) {
    assert.equal(windowKey(k("ArrowDown", { alt: true }), pf), "fold-panel");
    assert.equal(windowKey(k("ArrowUp", { alt: true }), pf), "flip-prev");
    assert.equal(windowKey(k("ArrowDown", { meta: true }), pf), null, "Meta is not the key off the Mac");
    assert.equal(windowKey(k("ArrowDown", { alt: true, control: true }), pf), null);
  }
  assert.equal(windowKey(k("ArrowDown", { meta: true, alt: true }), "darwin"), null);
  assert.equal(windowKey(k("ArrowDown", { alt: true }), "darwin"), null);
  for (const m of [{ control: true }, { isComposing: true }]) {
    assert.equal(windowKey(k("ArrowDown", { meta: true, ...m }), "darwin"), null);
    assert.equal(windowKey(k("ArrowUp", { alt: true, ...m }), "linux"), null);
  }
  assert.equal(windowKey(k("ArrowUp", { alt: true, shift: true }), "linux"), null);
  assert.equal(windowKey(k("w", { meta: true, isComposing: true }), "darwin"), "close-panel", "the other keys ignore isComposing");
  assert.equal(windowKey(k("ArrowDown", { meta: true, isComposing: true }), "darwin"), null);
  assert.equal(windowKey({ type: "keyUp", key: "ArrowDown", meta: true }, "darwin"), null);
});

test("windowKey: Cmd+W closes the top panel (Alt+W off the Mac); F11 is full screen; find is left alone", () => {
  const k = (key, mods = {}) => ({ type: "keyDown", key, ...mods });
  assert.equal(windowKey(k("w", { meta: true }), "darwin"), "close-panel");
  assert.equal(windowKey(k("W", { meta: true }), "darwin"), "close-panel");
  assert.equal(windowKey(k("o", { meta: true }), "darwin"), "new-room");
  assert.equal(windowKey(k("O", { meta: true }), "darwin"), "new-room");
  assert.equal(windowKey(k("o", { control: true }), "darwin"), null, "Ctrl+O stays the terminal's on the Mac");
  // off the Mac: Alt+W / Alt+O; Ctrl+W / Ctrl+O stay the shell's
  for (const pf of ["linux", "win32"]) {
    assert.equal(windowKey(k("w", { alt: true }), pf), "close-panel");
    assert.equal(windowKey(k("o", { alt: true }), pf), "new-room");
    assert.equal(windowKey(k("w", { control: true }), pf), null, "Ctrl+W: the shell's delete-a-word");
    assert.equal(windowKey(k("o", { control: true }), pf), null);
    for (const m of [{ shift: true }, { control: true }, { meta: true }]) assert.equal(windowKey(k("w", { alt: true, ...m }), pf), null);
    assert.equal(windowKey(k("x", { alt: true }), pf), null);
  }
  assert.equal(windowKey(k("w", { alt: true }), "darwin"), null, "the Mac keeps Cmd");
  assert.equal(windowKey(k("o", { meta: true, shift: true }), "darwin"), null);
  // Cmd+F is find; Ctrl+Cmd+F is the default menu's Toggle Full Screen
  assert.equal(windowKey(k("f", { meta: true }), "darwin"), null);
  assert.equal(windowKey(k("f", { meta: true, control: true }), "darwin"), null);
  // F11: full screen, everywhere, without modifiers
  for (const pf of ["darwin", "linux"]) assert.equal(windowKey(k("F11"), pf), "fullscreen");
  for (const m of [{ meta: true }, { control: true }, { shift: true }, { alt: true }]) assert.equal(windowKey(k("F11", m), "darwin"), null);
  assert.equal(windowKey(k("F1"), "linux"), null);
  for (const m of [{ meta: true, shift: true }, { meta: true, alt: true }, {}]) assert.equal(windowKey(k("w", m), "darwin"), null);
  assert.equal(windowKey({ type: "keyUp", key: "w", meta: true }, "darwin"), null);
});

test("windowKey: Shift+Cmd+↓ folds every drawer (Shift+Alt off the Mac); Esc remains available", () => {
  const k = (key, mods = {}) => ({ type: "keyDown", key, ...mods });
  for (const pf of ["darwin", "linux"]) {
    const mod = pf === "darwin" ? { meta: true } : { alt: true };
    assert.equal(windowKey(k("ArrowDown", { ...mod, shift: true }), pf), "fold-panels");
    for (const extra of [{ control: true }, { isComposing: true }, pf === "darwin" ? { alt: true } : { meta: true }]) assert.equal(windowKey(k("ArrowDown", { ...mod, shift: true, ...extra }), pf), null);
    assert.equal(windowKey(k("Escape", { shift: true }), pf), null);
    assert.equal(windowKey(k("Escape"), pf), null);
    for (const m of [{ meta: true }, { control: true }, { alt: true }]) assert.equal(windowKey(k("Escape", { shift: true, ...m }), pf), null);
  }
  assert.equal(windowKey(k("l", { meta: true }), "darwin"), null, "Cmd+L is not a shortcut");
  assert.equal(windowKey(k("w", { control: true, shift: true }), "linux"), null, "Ctrl+Shift+W still not close-panel");
});

test("windowKey: a mod page with the focus (modFocus): Cmd+←/→ (Alt off the Mac) and plain Esc go to the office to ask the page", () => {
  const k = (key, mods = {}) => ({ type: "keyDown", key, ...mods });
  assert.equal(windowKey(k("ArrowLeft", { meta: true }), "darwin", true), "mod-key-left");
  assert.equal(windowKey(k("ArrowRight", { meta: true }), "darwin", true), "mod-key-right");
  assert.equal(windowKey(k("Escape"), "darwin", true), "mod-key-escape");
  for (const pf of ["linux", "win32"]) {
    assert.equal(windowKey(k("ArrowLeft", { alt: true }), pf, true), "mod-key-left");
    assert.equal(windowKey(k("ArrowRight", { alt: true }), pf, true), "mod-key-right");
    assert.equal(windowKey(k("ArrowLeft", { meta: true }), pf, true), null, "Meta is not the key off the Mac");
    assert.equal(windowKey(k("Escape"), pf, true), "mod-key-escape");
  }
  assert.equal(windowKey(k("ArrowLeft", { alt: true }), "darwin", true), null, "Alt is the Mac's word jump: the page's");
  for (const m of [{ control: true }, { isComposing: true }, { alt: true }]) {
    assert.equal(windowKey(k("ArrowLeft", { meta: true, ...m }), "darwin", true), null, JSON.stringify(m));
  }
  for (const m of [{ control: true }, { isComposing: true }, { meta: true }]) assert.equal(windowKey(k("ArrowRight", { alt: true, ...m }), "linux", true), null, JSON.stringify(m));
  // Shift+Cmd+←/→ (Shift+Alt off the Mac): move the active drawer, also asked of the page first
  assert.equal(windowKey(k("ArrowLeft", { meta: true, shift: true }), "darwin", true), "mod-key-shift-left");
  assert.equal(windowKey(k("ArrowRight", { meta: true, shift: true }), "darwin", true), "mod-key-shift-right");
  for (const pf of ["linux", "win32"]) {
    assert.equal(windowKey(k("ArrowLeft", { alt: true, shift: true }), pf, true), "mod-key-shift-left");
    assert.equal(windowKey(k("ArrowRight", { alt: true, shift: true }), pf, true), "mod-key-shift-right");
    assert.equal(windowKey(k("ArrowLeft", { meta: true, shift: true }), pf, true), null);
  }
  for (const m of [{ control: true }, { isComposing: true }, { alt: true }]) assert.equal(windowKey(k("ArrowLeft", { meta: true, shift: true, ...m }), "darwin", true), null, JSON.stringify(m));
  assert.equal(windowKey(k("ArrowLeft", { alt: true, shift: true }), "darwin", true), null, "Shift+Alt is the Mac's select by word");
  assert.equal(windowKey(k("ArrowRight", { meta: true, shift: true }), "darwin", false), null, "no page focused: the office page gets the key itself");
  // Esc: only plain, never while composing (Esc cancels the candidate); Shift+Cmd+↓ folds every drawer
  assert.equal(windowKey(k("Escape", { isComposing: true }), "darwin", true), null);
  for (const m of [{ meta: true }, { control: true }, { alt: true }]) assert.equal(windowKey(k("Escape", m), "darwin", true), null, JSON.stringify(m));
  assert.equal(windowKey(k("Escape", { shift: true }), "darwin", true), null);
  assert.equal(windowKey(k("ArrowDown", { meta: true, shift: true }), "darwin", true), "fold-panels");
  assert.equal(windowKey(k("ArrowDown", { alt: true, shift: true }), "linux", true), "fold-panels");
  // the others do not change
  assert.equal(windowKey(k("ArrowDown", { meta: true }), "darwin", true), "fold-panel");
  assert.equal(windowKey(k("w", { meta: true }), "darwin", true), "close-panel");
  assert.equal(windowKey({ type: "keyUp", key: "Escape" }, "darwin", true), null);
  // without modFocus: nothing new
  for (const mf of [false, undefined]) {
    assert.equal(windowKey(k("ArrowLeft", { meta: true }), "darwin", mf), null);
    assert.equal(windowKey(k("ArrowRight", { alt: true }), "linux", mf), null);
    assert.equal(windowKey(k("Escape"), "darwin", mf), null);
  }
});

// ---- first launch: the welcome tour, then the real office ----
import { isFirstRun, configFile, welcomeTransition } from "../mode.js";

test("isFirstRun: no onboarded flag and no --world/--shot/--perf/--capture", () => {
  assert.equal(isFirstRun({}, {}), true);
  assert.equal(isFirstRun(null, {}), true);              // missing or broken config.json
  assert.equal(isFirstRun({ onboarded: "yes" }, {}), true);
  assert.equal(isFirstRun({ onboarded: false }, {}), true);
  assert.equal(isFirstRun({ onboarded: true }, {}), false);
  assert.equal(isFirstRun({}, { world: "demo" }), false);
  assert.equal(isFirstRun({}, { shot: "x.png" }), false);
  assert.equal(isFirstRun({}, { perf: 10 }), false);
  assert.equal(isFirstRun({}, { capture: "c.png" }), false);
});
test("configFile honours SHINAZABU_CONFIG_DIR, else ~/.config/shinazabu", () => {
  assert.equal(configFile({ SHINAZABU_CONFIG_DIR: "/tmp/cfg" }, "/home/u"), "/tmp/cfg/config.json");
  assert.equal(configFile({}, "/home/u"), "/home/u/.config/shinazabu/config.json");
  assert.equal(configFile({ SHINAZABU_CONFIG_DIR: "" }, "/home/u"), "/home/u/.config/shinazabu/config.json");
});
test("welcomeTransition: finish goes to the real office and records the flag; dev --world welcome and replay go to the tour", () => {
  const o = { time: "12:00", world: "welcome" };
  assert.deepEqual(welcomeTransition(o, "finish", { devWelcome: false }), { time: "12:00", onboard: "1" });
  assert.deepEqual(welcomeTransition(o, "finish", { devWelcome: true }), { time: "12:00", world: "welcome" });
  assert.deepEqual(welcomeTransition({ time: "12:00", onboard: "1" }, "replay", { devWelcome: false }), { time: "12:00", world: "welcome" });
  assert.deepEqual(welcomeTransition({ onboard: "1" }, "finish", { devWelcome: true }), { world: "welcome" });
  assert.deepEqual(welcomeTransition({ world: "welcome", dev: "1" }, "finish", { devWelcome: true }), { world: "welcome", dev: "1" }, "dev stays marked");
  assert.deepEqual(o, { time: "12:00", world: "welcome" });   // a copy: the input is left alone
});

test("a backend that ends to change its source is started at once and does not count as a failure", () => {
  assert.deepEqual(restartDelay(75, 4000), { wait: 0, next: 4000 });
  assert.deepEqual(restartDelay(1, 1000), { wait: 1000, next: 2000 });
  assert.deepEqual(restartDelay(0, 10000), { wait: 10000, next: 10000 });
  assert.deepEqual(restartDelay(null, 8000), { wait: 8000, next: 10000 });
});
