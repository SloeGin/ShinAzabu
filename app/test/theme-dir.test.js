// The app on a theme folder (--theme-dir) and on fake worlds of chosen sizes; a wrong world name never opens the real office.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as mode from "../mode.js";
import { launchMode, launchError } from "../mode.js";
import { knownWorld, sizesOf } from "../renderer/worldname.js";
import { fakeWorld } from "../renderer/fakeworld.js";
import { readPackage } from "../theme-package.js";
import { serveScene } from "../themeproto.js";

const APP = fileURLToPath(new URL("..", import.meta.url)), EXAMPLE = fileURLToPath(new URL("../../examples/themes/corridor", import.meta.url));

test("world names: the three, and sizes; everything else is unknown", () => {
  for (const w of ["demo", "busy", "welcome", "sizes:1", "sizes:8,2,2,1"]) { assert.ok(knownWorld(w), w); assert.ok(fakeWorld(w), w); assert.equal(launchMode({ world: w }).backend, false, w); }
  for (const w of ["one", "Demo", "", "sizes:", "sizes:0", "sizes:99", "sizes:2,", "sizes:a", `sizes:${Array(61).fill(1)}`]) { assert.equal(knownWorld(w), false, w); assert.equal(fakeWorld(w), null, w); }
  assert.deepEqual(sizesOf("sizes:8,2"), [8, 2]);
});
test("a launch with an unknown world, or a theme folder without a fake world, is an error", () => {
  assert.match(launchError({ world: "one" }), /--world one.*demo, busy, welcome, bots, sizes:/); assert.match(launchError({ world: "" }), /--world/); for (const w of ["bots", "bots:3,8,12"]) assert.equal(launchError({ world: w }), null, w); for (const w of ["bots:", "bots:0", "bots:3,", "bots:99"]) assert.match(launchError({ world: w }), /bots:</, w);
  assert.match(launchError({ themeDir: "x" }), /--theme-dir.*fake world/); assert.match(launchError({ themeDir: "x", world: "welcome" }), /--theme-dir/);
  for (const ok of [{}, { world: null }, { world: "demo" }, { world: "sizes:3", themeDir: "x" }]) assert.equal(launchError(ok), null);
});
test("however --world and --theme-dir are written, a mistake never opens the real office", () => {
  const of = (...argv) => { const world = mode.optionOf(argv, "--world"), dir = mode.optionOf(argv, "--theme-dir"); return launchError({ world, themeDir: dir }) ? "refused" : launchMode({ world }).backend ? "real" : "fake"; };
  assert.equal(of(), "real"); assert.equal(of("--world", "demo"), "fake"); assert.equal(of("--world=demo"), "fake"); assert.equal(of("--world=sizes:2,1", "--theme-dir=x"), "fake");
  for (const bad of [["--world"], ["--world="], ["--world=one"], ["--world", "--shot"], ["--theme-dir"], ["--theme-dir="], ["--theme-dir=x"], ["--world", "demo", "--theme-dir"]]) assert.equal(of(...bad), "refused", bad.join(" "));
});
test("sizes: that many local spaces with that many people; idle, waiting and working ones, and an office terminal", () => {
  const w = fakeWorld("sizes:8,2,1"), of = (r) => w.people.filter((p) => p.room === r.id).length;
  assert.deepEqual(w.rooms.filter((r) => !r.machine).map(of), [8, 2, 1]); assert.equal(w.shells.length, 1);
  for (const s of ["idle", "blocked", "working"]) assert.ok(w.people.some((p) => p.state === s), s);
  assert.ok(w.secretary.person); assert.deepEqual(fakeWorld("sizes:8,2,1"), w);
});
test("the theme's files: the bytes as read, with their types, and nothing else", async () => {
  const pkg = await readPackage(EXAMPLE), serve = serveScene({ files: (h) => (h === pkg.hash ? pkg.files : null), root: APP }), get = (path, hash = pkg.hash) => serve({ url: `shinazabu-scene://${hash}/theme/${path}`, method: "GET" });
  const r = await get("index.js"); assert.equal(r.status, 200); assert.match(r.headers.get("content-type"), /javascript/);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), readFileSync(new URL("../../examples/themes/corridor/index.js", import.meta.url)));
  for (const p of ["../main.js", "%2e%2e/main.js", "", "%", "README.md"]) assert.equal((await get(p)).status, 404, p); assert.equal((await get("index.js", "0".repeat(64))).status, 404);
});
test("a theme's code never enters the office's page: its policy knows no address of theirs", () => {
  const csp = /Content-Security-Policy" content="([^"]*)/.exec(readFileSync(new URL("../renderer/index.html", import.meta.url), "utf8"))[1]; assert.match(csp, /script-src 'self';/); assert.doesNotMatch(csp, /shinazabu-theme/);
});
test("the app itself: a wrong world or a bad folder ends with 2 before any window or backend", () => {
  const electron = createRequire(import.meta.url)("electron"), run = (...a) => spawnSync(electron, [APP, ...a], { encoding: "utf8", timeout: 20_000, env: { ...process.env, SHINAZABU_HC: "/nonexistent" } });
  const a = run("--world", "one", "--shot", "/nonexistent/x.png"); assert.equal(a.status, 2, a.stderr); assert.match(a.stderr, /--world one/); assert.doesNotMatch(a.stderr, /\[backend\]/);
  const b = run("--world", "demo", "--theme-dir", APP); assert.equal(b.status, 2); assert.match(b.stderr, /theme\.json/);
});
