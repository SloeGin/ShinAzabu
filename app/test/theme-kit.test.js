// The author's kit (tools/theme-kit): what a theme folder may be, and check.mjs on good and bad ones.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { readPackage, importsOf } from "../theme-package.js";
import { hoursOf, preview, previewRuns, verdict } from "../../tools/theme-kit/preview.mjs";
import { knownWorld } from "../renderer/worldname.js";
import { look } from "../renderer/themes/azabu/look.js";
import { createSdk } from "../renderer/themes/sdk.js";
import { rulesFor } from "../../tools/theme-kit/rules.mjs";
import { corridorTheme } from "./corridor-theme.js";
import { SUPPORTS_RULE } from "../renderer/theme-supports.js";
import { checkTheme, NOTE } from "../../tools/theme-kit/check.mjs";

const EXAMPLE = fileURLToPath(new URL("../../examples/themes/corridor/", import.meta.url)), CHECK = fileURLToPath(new URL("../../tools/theme-kit/check.mjs", import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "theme kit 主题-")); after(() => rmSync(tmp, { recursive: true, force: true }));   // a space and Chinese in the path
let n = 0;
/** A copy of the example, changed; → its folder. */
const copy = (change = () => {}, id = "corridor") => { const dir = join(tmp, String(n++), id); cpSync(EXAMPLE, dir, { recursive: true }); change(dir); return dir; };
const manifest = (dir, m) => writeFileSync(join(dir, "theme.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, "theme.json"), "utf8")), ...m }));
const prepend = (dir, code) => writeFileSync(join(dir, "index.js"), code + readFileSync(join(dir, "index.js"), "utf8"));

test("the example is a good theme, also from a folder with a space and Chinese in its path", async () => {
  const r = await checkTheme(copy()); assert.ok(r.ok, r.lines.filter((l) => l.startsWith("✖")).join("\n")); assert.ok(r.lines.length > 25);
});
const REFUSED = {
  "no theme.json": [(d) => rmSync(join(d, "theme.json")), /theme\.json: missing/],
  "theme.json is no JSON": [(d) => writeFileSync(join(d, "theme.json"), "{"), /not valid JSON/],
  "another id than the folder": [(d) => manifest(d, { id: "other" }), /must equal the folder name/],
  "one name missing": [(d) => manifest(d, { name: { en: "x" } }), /name needs zh and en/],
  "no author": [(d) => manifest(d, { author: "" }), /author/],
  "another api": [(d) => manifest(d, { api: 2 }), /api is 2, this office has 1/],
  "supports is no list": [(d) => manifest(d, { supports: "groups" }), /supports must be a list/],
  "supports holds a message": [(d) => manifest(d, { supports: ["Checked by the office!"] }), /supports must be a list/],
  "no index.js": [(d) => rmSync(join(d, "index.js")), /index\.js: missing/],
  "a file of another kind": [(d) => writeFileSync(join(d, "run.sh"), ""), /run\.sh: only/],
  "a link": [(d) => symlinkSync(tmp, join(d, "out")), /out: links/],
  "too many files": [(d) => { for (let i = 0; i < 101; i++) writeFileSync(join(d, `a${i}.js`), ""); }, /more than 100 files/],
  "too large": [(d) => writeFileSync(join(d, "a.png"), Buffer.alloc(5 * 1024 * 1024)), /more than 5 MB/],
  "an import from outside": [(d) => prepend(d, '\nimport x from "../../app/main.js";\n'), /index\.js:2: imports "\.\.\/\.\.\/app\/main\.js"; a theme imports only its own/],
  "a package": [(d) => prepend(d, 'import fs from "node:fs";\n'), /index\.js:1: imports "node:fs"/],
  "a side-effect import": [(d) => prepend(d, 'import "three";\n'), /index\.js:1: imports "three"/],
  "import()": [(d) => prepend(d, 'const x = () => import("./a.js");\n'), /index\.js:1: only plain imports/],
  "a file that is not there": [(d) => prepend(d, 'import x from "./gone.js";\n'), /which is not in the folder/],
};
for (const [what, [change, reason]] of Object.entries(REFUSED)) test(`refused without running it: ${what}`, async () => {
  const dir = copy(change), p = await readPackage(dir); assert.equal(p.ok, false); assert.match(p.reasons.join("\n"), reason);
  const r = await checkTheme(dir); assert.equal(r.ok, false); assert.ok(!r.lines.some((l) => l.includes("index.js makes")), "nothing ran");
});
test("the folder's name is the id: no Chinese, not one of ours; no folder at all", async () => {
  for (const id of ["我的 theme", "ship"]) { const dir = copy((d) => manifest(d, { id }), id); assert.equal((await readPackage(dir)).ok, false, id); }
  assert.match((await readPackage(join(tmp, "nothing"))).reasons[0], /no such folder/);
});
test("importsOf: every form, not comments or texts", () => {
  const code = 'import a from "./a.js";\nimport { b,\n  c } from "./b.js"; export * from "./c.js";\n// import x from "x"\n/* import y from "y" */\nconst s = "a // b", important = from("z");\nexport const k = "v";\n';
  assert.deepEqual(importsOf(code), [{ line: 1, what: "./a.js" }, { line: 2, what: "./b.js" }, { line: 3, what: "./c.js" }]);
});
test("a theme that is broken, throws or never ends is told so by name", async () => {
  const [none, throws, loops, build] = await Promise.all([
    checkTheme(copy((d) => writeFileSync(join(d, "index.js"), "export default 1;\n"))),
    checkTheme(copy((d) => prepend(d, 'throw new Error("oh no");\n'))),
    checkTheme(copy((d) => writeFileSync(join(d, "index.js"), "export default () => { for (;;); };\n")), { timeout: 2500 }),
    checkTheme(copy((d) => { const f = join(d, "index.js"); writeFileSync(f, readFileSync(f, "utf8").replace("function buildDesks(ctx, first, { detail }) {", '$& throw new Error("no desks today");')); })),
  ]);
  assert.match(none.lines.join("\n"), /must export default a function/); assert.match(throws.lines.join("\n"), /oh no/);
  assert.match(loops.lines.at(-1), /loading index\.js\n.*does not end/); assert.match(build.lines.join("\n"), /✖ shell and desks leave nothing behind\n\s+no desks today/);
  for (const r of [none, throws, loops, build]) assert.equal(r.ok, false);
});
test("a theme being checked can write no file and start no program", async () => {
  const at = join(tmp, "written"), r = await checkTheme(copy((d) => prepend(d, `try { process.getBuiltinModule("fs").writeFileSync(${JSON.stringify(at)}, "x"); } catch {}\n`)));
  assert.ok(r.ok); assert.throws(() => readFileSync(at));
});
test("the command: exit codes, and it promises nothing about safety", () => {
  const run = (...a) => spawnSync(process.execPath, [CHECK, ...a], { encoding: "utf8" });
  const good = run(EXAMPLE); assert.equal(good.status, 0); assert.ok(good.stdout.includes(NOTE));
  assert.equal(run(join(tmp, "nothing")).status, 1); assert.equal(run().status, 2);
});

test("preview: which pictures; all of them on fake worlds", () => {
  const runs = previewRuns({ night: "00:00" });
  assert.deepEqual(runs.map((r) => r.name), ["1-space", "6-spaces", "desk", "20-spaces", "8-among-2", "time-night", "rain", "snow", "fog", "groups", "buddies", "buddies-failed", "buddies-office", "idle", "mod-near", "mod-meeting"]); assert.equal(runs[1].later, "moving");
  for (const r of runs) { assert.equal(r.args.filter((a) => a === "--time").length, 1, r.name); assert.ok(knownWorld(r.args[r.args.indexOf("--world") + 1]), r.name); }
});
test("preview: no pictures of parts the theme does not have", () => {
  const names = (s) => previewRuns({}, s).map((r) => r.name).filter((n) => /groups|buddies/.test(n));
  assert.deepEqual(names([]), []); assert.deepEqual(names(["groups"]), ["groups"]); assert.deepEqual(names(["buddies"]), ["buddies", "buddies-failed", "buddies-office"]);
  assert.ok(previewRuns({}, ["buddies"]).find((r) => r.name === "buddies-office").later, "one more while some leave");
});
test("theme.json says which optional parts the theme has: checked against the code, and the line to write is given", async () => {
  const line = (r) => r.lines.find((l) => l.includes("supports in theme.json")), drop = (d) => { const m = JSON.parse(readFileSync(join(d, "theme.json"), "utf8")); delete m.supports; writeFileSync(join(d, "theme.json"), JSON.stringify(m)); };
  assert.match(line(await checkTheme(copy())), /^✔/);
  const none = await checkTheme(copy(drop)); assert.equal(none.ok, false); assert.match(line(none), /^✖[^]*"supports": \["groups"\]/); assert.equal((await readPackage(copy(drop))).ok, true, "an older theme still works in the office");
  assert.match(line(await checkTheme(copy((d) => manifest(d, { supports: ["groups", "buddies"] })))), /^✖[^]*"supports": \["groups"\]/, "claims what it has not");
  const has = (d) => { const f = join(d, "index.js"); writeFileSync(f, `${readFileSync(f, "utf8").replace("export default function corridor(", "function corridor(")}\nexport default (sdk) => ({ ...corridor(sdk), buildBuddies: () => ({ set() {}, update() {}, dispose() {} }) });\n`); };
  assert.match(line(await checkTheme(copy(has))), /^✖[^]*"supports": \["groups","buddies"\]/, "has what it does not say");
  assert.match(line(await checkTheme(copy((d) => { has(d); manifest(d, { supports: ["buddies", "groups"] }); }))), /^✔/);
});
test("preview: the times of day a theme has", () => {
  const h = hoursOf(look); assert.deepEqual(Object.keys(h).sort(), ["dusk", "mist", "night"]);
  for (const [preset, at] of Object.entries(h)) { const [a, b] = at.split(":").map(Number); assert.equal(look.choose({ minutes: a * 60 + b }).name, preset); }
  assert.deepEqual(hoursOf({ choose: () => ({ name: "cabin" }) }), {});
});
test("preview: what the page says about a theme", () => {
  assert.equal(verdict("nothing"), null); assert.deepEqual(verdict("[renderer] THEME READY x\n"), { ok: true }); assert.deepEqual(verdict("[renderer] THEME READY x\n[renderer] THEME FAILED no desks\n"), { error: "no desks" });
});
test("preview: a theme that does not load gives its error and no pictures", async () => {
  const dir = copy((d) => prepend(d, 'throw new Error("oh no");\n')), out = join(tmp, "out");
  await assert.rejects(preview(dir, out), /oh no/); assert.throws(() => readFileSync(join(out, "1-space.png")));
});
test("coplanar faces are all listed, with the name of the group they are in", async () => {
  const r = await checkTheme(copy((d) => { const f = join(d, "index.js"); writeFileSync(f, readFileSync(f, "utf8").replace("const door = box(", 'const g = new T.Group(); g.name = "shelf"; group.add(g); for (let i = 0; i < 12; i++) { box(g, [0.2, 0.2, 0.2], [c.x + i * 0.3, 3 + i * 0.3, c.z], 0x111111); box(g, [0.1, 0.2, 0.1], [c.x + i * 0.3, 3 + i * 0.3, c.z], 0x222222); }\n    $&')); }));
  const line = r.lines.find((l) => l.includes("lie in one plane")); assert.match(line, /✖/); assert.match(line, /shelf/); assert.equal(line.split("facing").length - 1, 12);
});
test("the prompt for authors names every rule and everything the sdk gives", () => {
  const prompt = readFileSync(new URL("../../docs/theme-prompt.md", import.meta.url), "utf8"), sdk = createSdk({ texture: () => null });
  const names = Object.entries(sdk).flatMap(([k, v]) => [k, ...(["style", "shapes", "plants", "logo", "stands"].includes(k) ? Object.keys(v) : [])]);
  assert.deepEqual(names.filter((n) => !new RegExp(`\\b${n}\\b`).test(prompt)), [], "sdk");
  assert.ok(prompt.includes(SUPPORTS_RULE));
  assert.deepEqual(rulesFor(corridorTheme).map((r) => r.name).filter((n) => !prompt.includes(n)), [], "rules");
});

test("importsOf: a comment sign in a text, comment or pattern hides nothing; words in texts are no imports", () => {
  const whats = (code) => importsOf(code).map((i) => i.what);
  for (const before of ["// img/*.png\n", 'const a = "/*";\n', "const a = '//', b = `/* ${'`'} //`;\n", "const r = /[/*\"]/;\n", "const h = 6 / 2; // it's\n", "const t = `${{ a: `}` }.a} \"`;\n"]) assert.deepEqual(whats(`${before}import fs from "node:fs";\n/** doc */\n`), ["node:fs"], before);
  assert.deepEqual(whats('import { "a" as b } from "node:fs"; import/**/"three"'), ["node:fs", "three"]);
  assert.deepEqual(whats('export { x }\nimport y from "./y.js"\n'), ["./y.js"]);
  assert.deepEqual(whats('const n = { en: "Fish export", zh: "鱼" }, m = `import "x"`, r = /import "y"/; a.import("z"); /* import "q" */'), []);
  assert.deepEqual(whats("const x = `${import('a')}`;"), [null]); assert.deepEqual(whats('const s = "open\n'), [null]); assert.deepEqual(whats("/* open"), [null]);
});
test("an id must start with a letter: a number is an address to the browser", async () => {
  for (const id of ["1984", "0x10", "-a"]) { const dir = copy((d) => manifest(d, { id }), id); assert.match((await readPackage(dir)).reasons?.join("\n") ?? "", /start with a letter/, id); }
});
test("preview: a theme that never ends while loading is told so, without a window", async () => {
  const dir = copy((d) => writeFileSync(join(d, "index.js"), "export default () => { for (;;); };\n"));
  await assert.rejects(preview(dir, join(tmp, "out2"), { timeout: 2000 }), /loading index\.js\n.*does not end/);
});
