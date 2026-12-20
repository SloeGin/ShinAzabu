import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openablePath } from "../src/services/openpath.js";

test("openablePath: absolute, ~/ and relative (to the space's folder); missing, executable and app paths are refused", async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "op-")));
  fs.mkdirSync(path.join(dir, "src")); fs.writeFileSync(path.join(dir, "src", "a.js"), "x");
  fs.writeFileSync(path.join(dir, "run"), "#!/bin/sh\n", { mode: 0o755 }); fs.writeFileSync(path.join(dir, "go.command"), "x");
  fs.mkdirSync(path.join(dir, "X.app"));
  try {
    assert.equal(await openablePath(path.join(dir, "src", "a.js")), path.join(dir, "src", "a.js"));
    assert.equal(await openablePath("src/a.js", { base: dir }), path.join(dir, "src", "a.js"));
    assert.equal(await openablePath("./src/../src/", { base: dir }), path.join(dir, "src/"));
    assert.equal(await openablePath("~/src/a.js", { home: dir }), path.join(dir, "src", "a.js"));
    await assert.rejects(openablePath("src/a.js"), /relative path/i, "no folder: a relative path cannot be placed");
    await assert.rejects(openablePath("nope.js", { base: dir }), /Not found/);
    await assert.rejects(openablePath("run", { base: dir }), /runs when opened/);
    await assert.rejects(openablePath("go.command", { base: dir }), /runs when opened/);
    await assert.rejects(openablePath("X.app/", { base: dir }), /runs when opened/);
  } finally { fs.rmSync(dir, { recursive: true }); }
});
