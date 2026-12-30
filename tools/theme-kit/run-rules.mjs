// check.mjs's child: makes the theme and runs the rules, one "@rule {json}" line each. The theme's own console output is not a rule line.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const write = process.stdout.write.bind(process.stdout), say = (m) => write(`@rule ${JSON.stringify(m)}\n`), dir = process.argv[2];
console.log = console.info = console.warn = console.error;
const short = (e) => String(e?.message ?? e).split("\n").slice(0, 200).join("\n    ") + (e?.name === "AssertionError" ? "" : `\n    ${String(e?.stack ?? "").split("\n").filter((l) => l.includes(dir) || l.includes(encodeURI(dir))).slice(0, 2).map((l) => l.trim()).join("\n    ")}`);
const { rulesFor, three } = await import("./rules.mjs");
const { createSdk, makeTheme } = await import("../../app/renderer/themes/sdk.js");
const { SUPPORTS_RULE, checkSupports } = await import("../../app/renderer/theme-supports.js");
const T = await three();
let theme, manifest;
say({ now: "loading index.js" });
try {
  const make = (await import(pathToFileURL(join(dir, "index.js")).href)).default;
  manifest = JSON.parse(readFileSync(join(dir, "theme.json"), "utf8")); theme = makeTheme(make, manifest, createSdk({ texture: () => new T.Texture() }));
  say({ rule: "index.js makes a theme" });
} catch (e) { say({ rule: "index.js makes a theme", error: short(e) }); say({ done: true }); process.exit(0); }
for (const { name, run } of [{ name: SUPPORTS_RULE, run: () => checkSupports(manifest, theme) }, ...rulesFor(theme)]) {
  say({ now: name });
  try { await run(); say({ rule: name }); } catch (e) { say({ rule: name, error: short(e) }); }
}
say({ done: true });
process.exit(0);
