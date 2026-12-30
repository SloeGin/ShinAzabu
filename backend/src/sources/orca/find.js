// @ts-check
// Where Orca's command line is.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const IN_APP = "Applications/Orca.app/Contents/Resources/bin/orca";
const runs = (/** @type {string} */ p) => { try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch { return false; } };
/** Of what is called orca on the PATH, only what is plainly the Orca app's own: it lies in the app beside its command line, or is a script
 *  that runs that. Anything else can be started by naming it in SHINAZABU_ORCA. On Linux `orca` is usually the desktop's screen reader, or a script around it: running that would start it talking. */
function isOrca(/** @type {string} */ p) {
  try {
    if (fs.existsSync(path.join(path.dirname(fs.realpathSync(p)), "..", "app.asar.unpacked", "out", "cli"))) return true;
    const fd = fs.openSync(p, "r"), head = Buffer.alloc(64 * 1024);
    try { const s = head.toString("latin1", 0, fs.readSync(fd, head, 0, head.length, 0)); return s.startsWith("#!") && s.includes("app.asar.unpacked/out/cli"); } finally { fs.closeSync(fd); }
  } catch { return false; }
}

/** @param {Record<string, string | undefined>} env @returns {string | null} */
export function findOrca(env = process.env, platform = process.platform, home = os.homedir()) {
  if (env.SHINAZABU_ORCA) return runs(env.SHINAZABU_ORCA) ? env.SHINAZABU_ORCA : null;
  const app = platform === "darwin" ? [path.join("/", IN_APP), path.join(home, IN_APP)] : [];
  /** @type {string[]} */ const named = [];
  for (const dir of String(env.PATH ?? "").split(path.delimiter)) if (path.isAbsolute(dir)) named.push(path.join(dir, "orca"));
  return app.find(runs) ?? named.find((p) => runs(p) && isOrca(p)) ?? null;
}
