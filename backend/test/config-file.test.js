import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { replaceFile } from "../src/platform/replace-file.js";

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "office-config-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, file: path.join(dir, "config.json") };
}
const read = (f) => fs.readFileSync(f, "utf8");

test("replaceFile: a new file, then its text is replaced and its mode kept", (t) => {
  const { dir, file } = setup(t);
  replaceFile(file, "one");
  fs.chmodSync(file, 0o640);
  replaceFile(file, "two");
  assert.deepEqual([read(file), fs.statSync(file).mode & 0o777, fs.readdirSync(dir)], ["two", 0o640, ["config.json"]]);
});

test("replaceFile: a link is followed, also one whose target is not there yet", (t) => {
  const { dir, file } = setup(t);
  fs.mkdirSync(path.join(dir, "dotfiles"));
  fs.symlinkSync("dotfiles/real.json", file);
  for (const text of ["one", "two"]) {
    replaceFile(file, text);
    assert.deepEqual([fs.lstatSync(file).isSymbolicLink(), read(path.join(dir, "dotfiles", "real.json")), fs.readdirSync(path.join(dir, "dotfiles"))], [true, text, ["real.json"]]);
  }
});

test("replaceFile: a write that fails leaves the old text and no other file", (t) => {
  const { dir, file } = setup(t);
  replaceFile(file, "one");
  for (const method of ["writeFileSync", "renameSync"]) {
    const m = t.mock.method(fs, method, () => { throw new Error("ENOSPC"); });
    assert.throws(() => replaceFile(file, "two"), /ENOSPC/);
    m.mock.restore();
    assert.deepEqual([read(file), fs.readdirSync(dir)], ["one", ["config.json"]], method);
  }
});
