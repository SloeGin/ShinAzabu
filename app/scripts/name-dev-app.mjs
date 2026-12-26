// Before `npm start`: gives the Electron of node_modules the app's name. On macOS the menu bar and the Dock show the bundle's
// name, whatever the program calls itself; the packaged app has its own. (Its Info.plist is not part of the ad-hoc signature.)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KEYS = ["CFBundleName", "CFBundleDisplayName"];
const LSREGISTER = "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";
const quiet = { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] };

/** Whether the name was changed. Never throws: a wrong name is no reason not to start. @param {string} app @param {string} name */
export function nameBundle(app, name) {
  const plist = path.join(app, "Contents", "Info.plist");
  try {
    const now = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", plist], quiet));
    if (KEYS.every((k) => now[k] === name)) return false;
    for (const k of KEYS) execFileSync("plutil", ["-replace", k, "-string", name, plist], quiet);
  } catch { return false; }
  // macOS remembers the names of the bundles it has seen
  try { fs.utimesSync(app, new Date(), new Date()); execFileSync(LSREGISTER, ["-f", app], quiet); } catch { /* it notices later */ }
  return true;
}

if (process.platform === "darwin" && process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { productName } = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  /** @type {any} */
  let electron = null; try { electron = createRequire(import.meta.url)("electron"); } catch { /* not installed: `electron .` says so */ }
  if (typeof electron === "string" && electron.includes(".app/")) nameBundle(electron.slice(0, electron.indexOf(".app/") + 4), productName);
}
