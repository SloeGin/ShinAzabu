// The Google Chat mod's muted Spaces on disk (examples/mods/google-chat/lib/muted.mjs).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readMuted, writeMuted } from "../../examples/mods/google-chat/lib/muted.mjs";

const dir = mkdtempSync(join(tmpdir(), "gchat-muted-"));
after(() => rmSync(dir, { recursive: true, force: true }));

test("muted: none without a file or with a damaged one; written and read back, nothing else left", async () => {
  assert.deepEqual(await readMuted(dir), []);
  await writeMuted(dir, ["spaces/A", "spaces/B"]);
  assert.deepEqual(await readMuted(dir), ["spaces/A", "spaces/B"]);
  assert.deepEqual(readdirSync(dir), ["muted.json"]);
  for (const bad of ["{", "null", '{"spaces":7}']) {
    writeFileSync(join(dir, "muted.json"), bad);
    assert.deepEqual(await readMuted(dir), [], bad);
  }
  writeFileSync(join(dir, "muted.json"), '{"spaces":["spaces/A",3,"../x"]}');
  assert.deepEqual(await readMuted(dir), ["spaces/A"]);
});
