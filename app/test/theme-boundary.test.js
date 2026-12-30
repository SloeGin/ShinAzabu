// Shared code knows no theme: only themes/index.js is imported from themes/, and the words of today's office stay there.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const ROOT = new URL("../renderer/", import.meta.url);
const files = readdirSync(ROOT, { recursive: true }).map(String).filter((f) => f.endsWith(".js") && !/^(vendor|themes|assets)\//.test(f));
/** The code without comments and without texts in quotes. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/"(?:[^"\\\n]|\\.)*"/g, '""');

// frame/scene.js runs one imported theme and must not load the office's own: it takes the sdk alone
const REACH = { "frame/scene.js": /themes\/sdk\.js$/ };
test("shared code reaches into themes/ only through themes/index.js", () => {
  assert.ok(files.length > 40, "the renderer is found");
  for (const f of files) for (const [, path] of readFileSync(new URL(f, ROOT), "utf8").matchAll(/(?:from|import)\s*\(?\s*["']([^"']*themes\/[^"']*)["']/g))
    assert.match(path, REACH[f] ?? /themes\/index\.js$/, `${f} imports ${path}`);
});
test("shared code names nothing that only today's office has", () => {
  for (const f of files) for (const w of [/\bplanFloor\b/, /\.compress\b/, /\.ry\b/, /\.hub\b/, /\bpantry\b/i, /\belevator/i, /\btokyo/i, /\bzoneRects\b/])
    assert.doesNotMatch(code(readFileSync(new URL(f, ROOT), "utf8")), w, `${f}: ${w}`);
});
test("a theme's files import their own, themes/shared/, scene/ and the pure files beside it, never another theme", () => {
  const dir = new URL("themes/", ROOT), all = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.includes("/") && f.endsWith(".js"));
  assert.ok(all.some((f) => f.startsWith("shared/")));
  for (const f of all) for (const [, path] of readFileSync(new URL(f, dir), "utf8").matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']*)["']/g)) {
    const to = new URL(path, new URL(f, dir)).pathname.slice(ROOT.pathname.length), own = `themes/${f.split("/")[0]}/`;
    assert.ok(to.startsWith(own) || to.startsWith("themes/shared/") || to.startsWith("scene/") || to.startsWith("contracts/") || ["layout.js", "hash.js", "buddies.js"].includes(to), `${f} imports ${to}`);
  }
});
