// The packed app (SHINAZABU_PACKED: its program), on made-up data: does it have all it needs? Run by tools/release-check.mjs; on its own:
// SHINAZABU_PACKED="…/Shin Azabu.app/Contents/MacOS/Shin Azabu" node --test test-window/packed/packed.mjs. SHINAZABU_PICTURES: where pictures go.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { configWith, open, press, until } from "../cdp.mjs";

const exe = process.env.SHINAZABU_PACKED, pictures = process.env.SHINAZABU_PICTURES, PACKED = { skip: !exe && "no packed app" }, res = exe && resolve(exe, process.platform === "darwin" ? "../../Resources" : "../resources");
const start = async (t, args, more) => { const c = await configWith({}), a = await open(c.config, args, more); t.after(async () => { await a.stop(); c.remove(); }); return a; };
const people = (a, n) => until(async () => (await a.page.eval("window.__office?.people?.heads().length ?? 0")) >= n, 20000, `${n} people`);
const picture = async (a, name) => { if (pictures) writeFileSync(join(pictures, `${name}.png`), Buffer.from((await a.page.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };

for (const theme of ["azabu", "ship", "train", "corridor"]) test(`${theme}: opens with its people, no errors, a conversation opens`, PACKED, async (t) => {
  const a = await start(t, ["--theme", theme, "--usage", "3"]); await people(a, 5); assert.equal(!!(await a.targets()).find((x) => x.url.startsWith("shinazabu-scene:")), theme === "corridor", "an imported theme runs in its frame");
  await new Promise((r) => setTimeout(r, 1500)); await picture(a, theme);
  const [x, y] = await a.page.eval("(() => { const p = __office.people.heads()[0], v = new THREE.Vector3(p.x, p.y - 0.3, p.z).project(__office.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; })()");
  await press(a.page, x, y); await until(() => a.page.eval("!!document.querySelector('#ui textarea')"), 5000, "the conversation");
  assert.doesNotMatch(a.log(), /Cannot find|ERR_MODULE|ENOENT|Uncaught|ERR_FILE_NOT_FOUND/);
});

test("its own backend starts, reads herdr (a stand-in) and shows who is there", PACKED, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "shinazabu-packed-")); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const agent = (n, app, state) => ({ address: `t${n}`, state: "live", labels: { "herdr.space": "sp1", "herdr.tab": `tb${n}` }, status: { app, state }, status_ms: 1000, turn: n, created_ms: 500, parent: null, title: `Task ${n}`, cwd: "/w", pid: 10 + n, foreground: { pid: 100 + n, name: "node", cwd: "/w" } });
  const tab = (n) => ({ id: `tb${n}`, name: "", root: { type: "row", id: `tb${n}`, children: [{ type: "block", id: `p${n}`, content: { terminal: `t${n}` } }] } });
  writeFileSync(join(dir, "core.json"), JSON.stringify({ version: 1, machines: [], doc: { spaces: [{ id: "sp1", name: "release-check", folder: "/w", tabs: [tab(1), tab(2)] }] }, docs: {}, terminals: [agent(1, "claude-code", "done"), agent(2, "codex", "working")] }));
  const fake = fileURLToPath(new URL("../../../backend/test/fake-hc.js", import.meta.url)), hc = join(dir, "hc"); writeFileSync(hc, `#!/bin/sh\nexec '${process.execPath}' '${fake}' 'office:${join(dir, "core.json")}'\n`, { mode: 0o755 });
  const a = await start(t, ["--theme", "azabu", "--shot", join(dir, "end.png"), "--after", "60000"], { hc }); await people(a, 2); await picture(a, "own-backend");
  assert.match(await a.page.eval("JSON.stringify(__office.people.heads().map((p) => p.address).sort())"), /\["t1","t2"\]/); assert.doesNotMatch(a.log(), /Cannot find|ERR_MODULE|ENOENT|Uncaught/);
});

test("the skill that checks themes, the usage script and the mods' SDK are in it; tests and types are not", PACKED, () => {
  assert.match(readFileSync(join(res, "skills/review-theme/SKILL.md"), "utf8"), /theme/i);
  for (const f of ["backend/src/services/usage-ask.sh", "backend/mod-sdk/office.mjs", "backend/node_modules/ws/package.json"]) assert.ok(existsSync(join(res, f)), f);
  assert.equal(existsSync(join(res, "backend/test")), false);
});
