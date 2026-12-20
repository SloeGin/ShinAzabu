// The static web build of the welcome tour: build into a temp dir, check the folder, and the shim's desktop check (jsdom).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "shinazabu-web-"));
execFileSync(process.execPath, [path.join(APP, "scripts", "build-web.mjs"), "--out", OUT], { stdio: "pipe" });
test.after(() => fs.rmSync(OUT, { recursive: true, force: true }));
const read = (f) => fs.readFileSync(path.join(OUT, f), "utf8");

test("dist has index.html, web-shim.js, lib/diff.js, vendor/three/three.min.js, assets/characters", () => {
  for (const f of ["index.html", "web-shim.js", "notice.css", "app.js", "lib/diff.js", "vendor/three/three.min.js", "assets/characters/index.js"]) {
    assert.ok(fs.existsSync(path.join(OUT, f)), f);
  }
  assert.ok(fs.readdirSync(path.join(OUT, "assets/characters")).some((d) => fs.existsSync(path.join(OUT, "assets/characters", d, "atlas.png"))));
});

test("store.js imports ./lib/diff.js", () => {
  const s = read("store.js");
  assert.match(s, /from "\.\/lib\/diff\.js"/);
  assert.ok(!s.includes("backend/src/ws/diff.js\""));
  assert.equal(read("lib/diff.js"), fs.readFileSync(path.join(APP, "..", "backend", "src", "ws", "diff.js"), "utf8"));
});

test("index.html has no ws:// and loads web-shim.js, not app.js", () => {
  const h = read("index.html");
  assert.ok(!h.includes("ws://"));
  assert.match(h, /connect-src|default-src 'none'/);
  assert.ok(h.includes('<script src="web-shim.js"></script>'));
  assert.ok(!h.includes('src="app.js"'));
});

const SHIM = () => read("web-shim.js");
function page({ fine, w = 1400, h = 900, url = "http://localhost:8080/" }) {
  const d = new JSDOM('<!doctype html><body><div id="office"></div><div id="ui"></div></body>', { url, runScripts: "outside-only", pretendToBeVisual: true });
  const win = d.window;
  win.matchMedia = (q) => ({ matches: q === "(pointer: fine)" ? fine : false, media: q });
  Object.defineProperty(win, "innerWidth", { value: w }); Object.defineProperty(win, "innerHeight", { value: h });
  win.eval(SHIM());
  return win;
}

test("the shim picks the notice on a coarse pointer", () => {
  const win = page({ fine: false });
  assert.equal(win.shinazabu, undefined);
  assert.equal(win.document.querySelector('script[src="app.js"]'), null);
  const a = win.document.querySelector('a[href="https://github.com/SloeGin/ShinAzabu"]');
  assert.ok(a);
  assert.match(win.document.body.textContent, /Shin Azabu's tour runs on a computer\./);
});

test("the shim picks the notice on a small window", () => {
  const win = page({ fine: true, w: 800, h: 900 });
  assert.equal(win.shinazabu, undefined);
  assert.ok(win.document.querySelector('a[href="https://github.com/SloeGin/ShinAzabu"]'));
});

test("on a desktop the shim defines window.shinazabu and loads app.js as a module", () => {
  const win = page({ fine: true, url: "http://localhost:8080/?time=night&weather=rain&view=top&floor=x" });
  assert.equal(win.localStorage.getItem("shinazabu.lang"), "en");
  const h = win.shinazabu;
  assert.deepEqual({ ...h.sceneOverrides }, { world: "welcome", web: "1", time: "night", weather: "rain", view: "top" });
  assert.equal(h.replayWelcome, undefined);
  assert.equal(h.pathForFile({}), "");
  assert.equal(typeof h.toggleFullscreen, "function");
  assert.equal(typeof h.onFullscreen, "function");
  assert.equal(typeof h.finishWelcome, "function");
  assert.ok(h.getBackend() instanceof win.Promise);
  const s = win.document.querySelector('script[src="app.js"]');
  assert.ok(s); assert.equal(s.type, "module");
  assert.equal(win.document.querySelector(".web-notice"), null);
});

test("?desktop=1 forces the desktop path (headless checks)", () => {
  const win = page({ fine: false, w: 600, h: 800, url: "http://localhost:8080/?desktop=1" });
  assert.ok(win.shinazabu);
});

test("index.html is English: <html lang=\"en\">", () => {
  const h = read("index.html");
  assert.ok(h.includes('<html lang="en">'));
  assert.ok(!h.includes('lang="zh"'));
});

test("build-web refuses unrelated files, modified builds and symlink outputs", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "shinazabu-guard-"));
  const build = (dir) => execFileSync(process.execPath, [path.join(APP, "scripts", "build-web.mjs"), "--out", dir], { stdio: "pipe" });
  try {
    const keep = path.join(root, "keep.txt");
    fs.writeFileSync(keep, "keep");
    assert.throws(() => build(root), /refusing to replace/);
    assert.equal(fs.readFileSync(keep, "utf8"), "keep");
    const dir = path.join(root, "site");
    build(dir);
    build(dir);
    fs.symlinkSync(dir, path.join(root, "link"), "dir");
    assert.throws(() => build(path.join(root, "link")), /expected a directory/);
    fs.appendFileSync(path.join(dir, "index.html"), "custom");
    assert.throws(() => build(dir), /refusing to replace/);
    assert.ok(fs.readFileSync(path.join(dir, "index.html"), "utf8").endsWith("custom"));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
