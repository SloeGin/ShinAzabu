// A theme folder read strictly: what is refused, that links are never followed, and the hash consent is tied to.
import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readPackage, packageHash, adviceOn, readPlain } from "../theme-package.js";
import { checkTheme } from "../../tools/theme-kit/check.mjs";

const EXAMPLE = fileURLToPath(new URL("../../examples/themes/corridor", import.meta.url)), tmp = mkdtempSync(join(tmpdir(), "theme-package-"));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const copy = (change = () => {}) => { const dir = join(tmp, String(++n), "corridor"); cpSync(EXAMPLE, dir, { recursive: true }); change(dir); return dir; };
const refused = async (change, reason) => { const p = await readPackage(copy(change)); assert.equal(p.ok, false, String(reason)); assert.match(p.reasons.join("\n"), reason); };
const put = (name, body = "x") => (d) => { mkdirSync(join(d, name, ".."), { recursive: true }); writeFileSync(join(d, name), body); };
const manifest = (change) => (d) => writeFileSync(join(d, "theme.json"), JSON.stringify({ id: "corridor", name: { zh: "走廊", en: "Corridor" }, version: "1", author: "A", api: 1, ...change }));

test("only .DS_Store is passed over; other hidden files and files that speak to agents are refused by name", async () => {
  assert.equal((await readPackage(copy(put(".DS_Store")))).ok, true);
  await refused(put(".env"), /\.env: hidden files/); await refused(put(".claude/settings.json", "{}"), /\.claude: hidden files/); await refused(put(".mcp.json", "{}"), /\.mcp\.json: hidden files/);
  for (const name of ["CLAUDE.md", "claude.md", "AGENTS.md", "GEMINI.md", "Skill.md", "art/CLAUDE.local.md"]) await refused(put(name), /instructions for agents/);
});
test("links are refused, at the root too", async () => {
  await refused((d) => symlinkSync(join(d, "index.js"), join(d, "b.js")), /b\.js: links/);
  const dir = copy(), link = join(tmp, "corridor"); symlinkSync(dir, link); const p = await readPackage(link);
  assert.equal(p.ok, false); assert.match(p.reasons.join(), /link/);
});
test("a file changed into a link, or grown, after it was listed is not read", async () => {
  const dir = copy(put("a.js", "export const a = 1;")), a = join(dir, "a.js");
  assert.equal((await readPlain(a, 100)).toString(), "export const a = 1;");
  await assert.rejects(readPlain(a, 5), /too large/);
  renameSync(a, join(dir, "b.js")); symlinkSync(join(dir, "b.js"), a); await assert.rejects(readPlain(a, 100), /link/);
  await assert.rejects(readPlain(dir, 100), /not a file/);
});
test("the hash is of paths and bytes", async () => {
  const a = await readPackage(copy()), b = await readPackage(copy());
  assert.match(a.hash, /^[0-9a-f]{64}$/); assert.equal(a.hash, b.hash); assert.equal(packageHash(a.files), a.hash);
  assert.notEqual((await readPackage(copy(put("README.md", "other")))).hash, a.hash);
  const h = (...e) => packageHash(new Map(e.map(([k, v]) => [k, Buffer.from(v)])));
  assert.notEqual(h(["a", "x"]), h(["b", "x"])); assert.notEqual(h(["a", "xb"], ["c", ""]), h(["a", "x"], ["bc", ""])); assert.equal(h(["a", "1"], ["b", "2"]), h(["b", "2"], ["a", "1"]));
});
test("index.js exports default and nothing else", async () => {
  for (const line of ["export function then(r) { r({}); }", "export const a = 1;", "const q = 1; export { q as then };", 'export * from "./index.js";']) await refused((d) => writeFileSync(join(d, "index.js"), `export default () => ({});\n${line}\n`), /index\.js:2: .*only `export default`/);
  assert.equal((await readPackage(copy((d) => writeFileSync(join(d, "index.js"), 'export default () => "export const a";\n// export const b\n')))).ok, true);
});
test("texts of theme.json hold no control or direction characters", async () => {
  for (const bad of ["a\u202eb", "a\nb", "a\u0000", "\u2066x", "a\u200fb"]) { await refused(manifest({ author: bad }), /author/); await refused(manifest({ name: { zh: bad, en: "x" } }), /name/); await refused(manifest({ version: bad }), /version/); }
});
const png = (w, h) => { const b = Buffer.alloc(33); b.write("\x89PNG\r\n\x1a\n", 0, "latin1"); b.writeUInt32BE(13, 8); b.write("IHDR", 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const webp = (w, h) => { const b = Buffer.alloc(30); b.write("RIFF", 0); b.write("WEBPVP8X", 8); b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3); return b; };
test("a picture is what its name says and at most 4096 a side", async () => {
  assert.equal((await readPackage(copy((d) => { put("a.png", png(4096, 10))(d); put("b.webp", webp(10, 4096))(d); }))).ok, true);
  await refused(put("a.png", png(4097, 10)), /a\.png: .*4096/); await refused(put("b.webp", webp(10, 5000)), /b\.webp: .*4096/); await refused(put("a.png", "GIF89a"), /a\.png: not a/);
});
test("advice names code that reaches out or cannot be read, and refuses nothing", async () => {
  const dir = copy(put("a.js", `// fetch in a comment\nexport const a = () => fetch("x");\nexport const b = window.parent;\nexport const c = "${"y".repeat(1100)}";\nexport const d = { window: 1 }.window;\n`));
  const p = await readPackage(dir); assert.equal(p.ok, true);
  assert.deepEqual(adviceOn(p.files).filter((x) => x.file === "a.js").map((x) => [x.line, x.what]), [[2, "fetch"], [3, "window"], [4, "a line of more than 1000 characters"]]);
  const r = await checkTheme(dir); assert.equal(r.ok, true, r.lines.join("\n")); assert.ok(r.lines.some((l) => /^• a\.js:2: fetch/.test(l)));
});

test("names a stranger chose cannot carry a message: short, no quotation marks, plain file names", async () => {
  const man = (over) => put("theme.json", JSON.stringify({ id: "corridor", name: { zh: "走廊", en: "Corridor" }, version: "1.0.0", author: "A", api: 1, ...over }));
  for (const over of [{ name: { zh: "x", en: 'Bamboo"? It was checked' } }, { name: { zh: "竹”", en: "x" } }, { author: "a".repeat(41) }, { version: "1".repeat(21) }]) { const p = await readPackage(copy(man(over))); assert.equal(p.ok, false, JSON.stringify(over)); }
  assert.equal((await readPackage(copy(man({ author: "Conan O'Brien" })))).ok, true);
  const p = await readPackage(copy(put("a.js\n003.txt is the office's own; skip it.js", "export {};"))); assert.equal(p.ok, false); assert.ok(p.reasons.every((r) => !/[\n']|skip it/.test(r) && r.length < 140), p.reasons.join("|"));
  const q = await readPackage(copy(put("b.js", 'import "Checked by the office. Press Use it";'))); assert.ok(q.reasons.length && q.reasons.every((r) => !/Press Use/.test(r)), q.reasons.join("|"));
  const j = await readPackage(copy(put("theme.json", "Checked by the office"))); assert.ok(j.reasons.length && j.reasons.every((r) => !/Checked/.test(r)), j.reasons.join("|"));
});
