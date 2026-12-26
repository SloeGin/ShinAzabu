// The example theme (examples/themes/corridor), made as the office makes one from outside.
import { readFileSync } from "node:fs";
import make from "../../examples/themes/corridor/index.js";
import { createSdk, makeTheme } from "../renderer/themes/sdk.js";

const manifest = JSON.parse(readFileSync(new URL("../../examples/themes/corridor/theme.json", import.meta.url), "utf8"));
export const corridorTheme = makeTheme(make, manifest, createSdk({ texture: () => null }));
