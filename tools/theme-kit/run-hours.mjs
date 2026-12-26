// preview.mjs's child: at which hours the theme looks different. One line: @hours {"preset":"HH:MM"}.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createSdk, makeTheme } from "../../app/renderer/themes/sdk.js";
import { three } from "./rules.mjs";
import { hoursOf } from "./preview.mjs";

const dir = process.argv[2], T = await three();
const theme = makeTheme((await import(pathToFileURL(join(dir, "index.js")).href)).default, JSON.parse(readFileSync(join(dir, "theme.json"), "utf8")), createSdk({ texture: () => new T.Texture() }));
console.log(`@hours ${JSON.stringify(hoursOf(theme.look))}`);
process.exit(0);
