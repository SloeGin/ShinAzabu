// The first theme is the office as it was before themes: plans, walking data and scene equal the recording made then
// (theme-recording.js). A difference here is a visible change. RECORD=1 writes the fixtures: only for a wanted change.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { recordPlans, recordWalk, recordScene } from "./theme-recording.js";

for (const [name, record] of [["plans", recordPlans], ["walk", recordWalk], ["scene", recordScene]]) {
  test(`today's office, unchanged: ${name}`, async () => {
    const file = new URL(`./fixtures/theme/${name}.json`, import.meta.url), now = await record();
    if (process.env.RECORD === "1") { await writeFile(file, JSON.stringify(now, null, 1) + "\n"); return; }
    const was = JSON.parse(await readFile(file, "utf8"));
    assert.deepEqual(Object.keys(now), Object.keys(was));
    for (const k of Object.keys(was)) assert.deepEqual(now[k], was[k], `${name}: ${k}`);
  });
}
