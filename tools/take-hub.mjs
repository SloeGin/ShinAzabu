// node tools/take-hub.mjs <PSV_agent_remote> [commit] [--again]
// Puts the hub of that commit into hub/. It is developed and tested there; here is only what runs, never edited: a test compares it with FROM.
// --again: other content under the version that is here already, while that version has not been released.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const PARTS = ["package.json", "package-lock.json", "src", "hook", "bin"];

/** Over the names and contents of the copied files. @param {string} dir */
export function sumOf(dir) {
  const hash = crypto.createHash("sha256"), names = fs.readdirSync(dir).filter((f) => f !== "FROM" && f !== "node_modules");
  const files = names.flatMap((f) => (fs.statSync(path.join(dir, f)).isDirectory() ? fs.readdirSync(path.join(dir, f), { recursive: true }).map((x) => path.join(f, String(x))) : [f]));
  for (const f of files.sort()) if (fs.statSync(path.join(dir, f)).isFile()) hash.update(`${f}\0`).update(fs.readFileSync(path.join(dir, f))).update("\0");
  return hash.digest("hex");
}

/** @param {string} repo @param {string} commit @param {string} to @param {{ again?: boolean }} [opts] */
export function take(repo, commit, to, { again = false } = {}) {
  const git = (/** @type {string[]} */ ...a) => execFileSync("git", ["-C", repo, ...a], { maxBuffer: 64 << 20 });
  const id = git("rev-parse", "--verify", `${commit}^{commit}`).toString().trim();
  const has = git("ls-tree", "--name-only", id, "hub/").toString().split("\n");
  fs.mkdirSync(to, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(path.dirname(to), ".hub-"));
  try {
    execFileSync("tar", ["-x", "-C", tmp, "--strip-components", "1"], { input: git("archive", id, ...PARTS.map((p) => `hub/${p}`).filter((p) => has.includes(p))) });
    const sum = sumOf(tmp), { version } = JSON.parse(fs.readFileSync(path.join(tmp, "package.json"), "utf8")), file = path.join(to, "FROM");
    const was = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
    if (was && was.version === version && was.sum !== sum && !again) throw new Error(`other content under the same version ${version}: give the hub a new version there`);
    for (const f of fs.readdirSync(to)) if (f !== "node_modules") fs.rmSync(path.join(to, f), { recursive: true });
    for (const f of fs.readdirSync(tmp)) fs.renameSync(path.join(tmp, f), path.join(to, f));
    fs.writeFileSync(file, `${JSON.stringify({ commit: id, version, sum }, null, 2)}\n`);
    return { commit: id, version };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), again = args.includes("--again"), [repo, commit = "HEAD"] = args.filter((a) => a !== "--again");
  if (!repo) { console.error("Usage: node tools/take-hub.mjs <PSV_agent_remote> [commit] [--again]"); process.exit(2); }
  const r = take(repo, commit, fileURLToPath(new URL("../hub", import.meta.url)), { again });
  console.log(`hub/ is ${r.version} of ${r.commit.slice(0, 12)}. Run npm --prefix app install when its libraries changed.`);
}
