// Everything the scene's frame loads is served to it: a new shared file left out of the list in themeproto.js would stop every imported theme.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serveScene } from "../themeproto.js";

const root = fileURLToPath(new URL("../renderer/", import.meta.url)), HASH = "a".repeat(64);
test("the frame gets every file it imports", async () => {
  const serve = serveScene({ files: () => new Map(), root }), seen = new Set(), missing = [];
  const walk = (file) => {
    if (seen.has(file) || !existsSync(file)) return; seen.add(file);
    for (const [, to] of readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/^\s*(?:import|export)\b[^;"']*["'](\.{1,2}\/[^"']+)["']/gm)) walk(resolve(dirname(file), to));
  };
  walk(join(root, "frame/scene.js")); assert.ok(seen.size > 15, "it found the imports");
  for (const f of seen) { const p = relative(root, f); if ((await serve(new Request(`shinazabu-scene://${HASH}/${p}`))).status !== 200) missing.push(p); }
  assert.deepEqual(missing, []);
});
