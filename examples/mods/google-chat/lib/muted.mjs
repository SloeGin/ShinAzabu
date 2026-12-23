// The Spaces the person muted, by id, in data/muted.json. On this computer only: Google Chat's own mute is a setting
// that needs another scope, and is neither read nor changed.
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const FILE = "muted.json";
const SPACE = /^spaces\/[A-Za-z0-9_-]+$/;

/** The muted Spaces' ids; none when there is no file, or a damaged one. */
export async function readMuted(dataDir) {
  try {
    const list = JSON.parse(await readFile(join(dataDir, FILE), "utf8"))?.spaces;
    return Array.isArray(list) ? list.filter((id) => typeof id === "string" && SPACE.test(id)) : [];
  } catch {
    return [];
  }
}

/** Saves them: a new file renamed over the old one, so that it is never half written. */
export async function writeMuted(dataDir, ids) {
  const file = join(dataDir, FILE);
  const tmp = `${file}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify({ spaces: ids }) + "\n", { mode: 0o600 });
    await rename(tmp, file);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}
