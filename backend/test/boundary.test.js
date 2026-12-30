// herdr stays behind its interface: outside sources/herdr/ nothing speaks to its core or knows its names.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src/", import.meta.url));
const RULES = [/\b(core|rpc)\.call\b/, /["'`](herdr\.|herdr-app\b|terminal\.|machine\.|doc\.|office\.forward|shinazabu\.(embedded|seen_end|secretary)\b)/, /["'`]hc["'`]/, /\bfindHc\b/];
/** Who may know the sources, and of each only its source.js. */
const HOMES = new Set(["main.js", "sources/index.js"]);
const blank = (s) => s.replace(/[^\n]/g, " ");
/** Without comments and texts for the person (t("…") and its aliases); the lines keep their numbers. */
const codeOf = (text) => text.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(^|[\s;{(,])\/\/.*$/gm, (s, a) => a + blank(s.slice(a.length)))
  .replace(/\b(t|tr)\((["'`])(?:\\.|(?!\2)[^\\])*\2/g, blank);

export function crossings(file, text) {
  const found = [];
  codeOf(text).split("\n").forEach((line, i) => {
    if (RULES.some((r) => r.test(line)) || (/\bfrom\s+["'][^"']*sources\/(herdr|orca)\//.test(line) && !(HOMES.has(file) && /sources\/(herdr|orca)\/source\.js["']/.test(line)))) found.push(`${file}:${i + 1}: ${line.trim()}`);
  });
  return found;
}

test("the check itself sees a crossing, and not a comment or a text", () => {
  const text = '// core.call\n/* "herdr.space" */\nt("terminal.x");\nawait this.core.call("x");\nconst l = "herdr.space";\nimport { a } from "../sources/herdr/a.js";\nexecFile("hc", ["ls"]);\nconst m = labels["shinazabu.embedded"];\nconst n = "office.forward";\n';
  assert.deepEqual(crossings("services/x.js", text).map((f) => f.split(":")[1]), ["4", "5", "6", "7", "8", "9"]);
  assert.deepEqual(crossings("main.js", 'import { herdrSource } from "./sources/herdr/source.js";'), []);
  assert.equal(crossings("main.js", 'import { HerdrTerminals } from "./sources/herdr/terminals.js";').length, 1);
});

test("nothing outside sources/herdr/ speaks to herdr", () => {
  const files = fs.readdirSync(src, { recursive: true }).map((f) => f.split(path.sep).join("/")).filter((f) => f.endsWith(".js") && !f.startsWith("sources/herdr/") && f !== "i18n.js");
  assert.ok(files.length > 30, "it looked somewhere");
  assert.deepEqual(files.flatMap((f) => crossings(f, fs.readFileSync(path.join(src, f), "utf8"))), []);
});

test("the sources do not know each other", () => {
  for (const [a, b] of [["herdr", "orca"], ["orca", "herdr"]]) {
    const dir = path.join(src, "sources", a);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) assert.doesNotMatch(codeOf(fs.readFileSync(path.join(dir, f), "utf8")), new RegExp(`from\\s+["'][^"']*/${b}/`), `${a}/${f}`);
  }
});
