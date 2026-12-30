// preview.mjs's child: at which hours the theme looks different, and which optional parts it has. One line: @theme {"hours":{"preset":"HH:MM"},"supports":["groups"]}.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createSdk, makeTheme } from "../../app/renderer/themes/sdk.js";
import { supportsOf } from "../../app/renderer/theme-supports.js";
import { three } from "./rules.mjs";
import { hoursOf } from "./preview.mjs";

const dir = process.argv[2], T = await three();
const theme = makeTheme((await import(pathToFileURL(join(dir, "index.js")).href)).default, JSON.parse(readFileSync(join(dir, "theme.json"), "utf8")), createSdk({ texture: () => new T.Texture() }));
console.log(`@theme ${JSON.stringify({ hours: hoursOf(theme.look), supports: supportsOf(theme) })}`);
process.exit(0);
