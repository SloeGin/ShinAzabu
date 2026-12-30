// hub/ is a copy of PSV_agent_remote's: made by tools/take-hub.mjs, and never edited here.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { sumOf, take } from "../../tools/take-hub.mjs";

const HUB = path.join(import.meta.dirname, "../../hub");
const from = (/** @type {string} */ dir) => JSON.parse(fs.readFileSync(path.join(dir, "FROM"), "utf8"));

test("the copy is as it was taken", () => {
  const f = from(HUB);
  assert.equal(sumOf(HUB), f.sum, "hub/ was edited here: change it in PSV_agent_remote and run tools/take-hub.mjs");
  assert.equal(JSON.parse(fs.readFileSync(path.join(HUB, "package.json"), "utf8")).version, f.version);
  assert.match(f.commit, /^[0-9a-f]{40}$/);
});

function repo(/** @type {import("node:test").TestContext} */ t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "take-")), r = path.join(home, "repo"), to = path.join(home, "office/hub");
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const write = (/** @type {string} */ f, /** @type {string} */ text) => { fs.mkdirSync(path.dirname(path.join(r, f)), { recursive: true }); fs.writeFileSync(path.join(r, f), text); };
  const git = (/** @type {string[]} */ ...a) => execFileSync("git", ["-C", r, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const commit = () => { git("add", "-A"); git("commit", "-qm", "x"); return git("rev-parse", "HEAD"); };
  const version = (/** @type {string} */ v) => write("hub/package.json", JSON.stringify({ version: v }));
  fs.mkdirSync(r); git("init", "-q"); version("1.0.0"); write("hub/package-lock.json", "{}"); write("hub/src/main.js", "one"); write("hub/hook/claude.sh", "#!/bin/sh"); write("hub/test/x.test.js", "no"); write("hub/tsconfig.json", "{}");
  return { r, to, write, commit, version };
}

test("taken from a commit: what runs, without tests or what is not committed", (t) => {
  const { r, to, write, commit } = repo(t), id = commit();
  write("hub/src/main.js", "not yet"); write("hub/src/new.js", "not yet");
  fs.mkdirSync(path.join(to, "src"), { recursive: true }); fs.writeFileSync(path.join(to, "src/gone.js"), "old"); fs.mkdirSync(path.join(to, "node_modules")); fs.writeFileSync(path.join(to, "node_modules/kept"), "");
  take(r, "HEAD", to);
  assert.deepEqual(fs.readdirSync(to).sort(), ["FROM", "hook", "node_modules", "package-lock.json", "package.json", "src"]);
  assert.deepEqual(fs.readdirSync(path.join(to, "src")), ["main.js"]); assert.equal(fs.readFileSync(path.join(to, "src/main.js"), "utf8"), "one");
  assert.deepEqual(from(to), { commit: id, version: "1.0.0", sum: sumOf(to) });
  assert.ok(fs.existsSync(path.join(to, "node_modules/kept")));
});

test("an edited, added or missing file changes the sum; installed libraries do not", (t) => {
  const { r, to, commit } = repo(t); commit(); take(r, "HEAD", to); const { sum } = from(to), f = path.join(to, "src/main.js");
  fs.mkdirSync(path.join(to, "node_modules/ws"), { recursive: true }); fs.writeFileSync(path.join(to, "node_modules/ws/index.js"), "x"); assert.equal(sumOf(to), sum);
  fs.appendFileSync(f, "!"); assert.notEqual(sumOf(to), sum); fs.writeFileSync(f, "one"); assert.equal(sumOf(to), sum);
  fs.writeFileSync(path.join(to, "src/b.js"), ""); assert.notEqual(sumOf(to), sum); fs.rmSync(path.join(to, "src/b.js")); fs.rmSync(f); assert.notEqual(sumOf(to), sum);
});

test("another content under the same version is refused: the hub that runs could not tell which is newer", (t) => {
  const { r, to, write, commit, version } = repo(t); commit(); take(r, "HEAD", to); const was = from(to);
  take(r, "HEAD", to);   // the same again is fine
  write("hub/src/main.js", "two"); commit(); assert.throws(() => take(r, "HEAD", to), /1\.0\.0/); assert.deepEqual(from(to), was); assert.equal(fs.readFileSync(path.join(to, "src/main.js"), "utf8"), "one");
  take(r, "HEAD", to, { again: true }); assert.equal(fs.readFileSync(path.join(to, "src/main.js"), "utf8"), "two");
  write("hub/src/main.js", "three"); version("1.0.1"); commit(); take(r, "HEAD", to); assert.equal(from(to).version, "1.0.1");
});
