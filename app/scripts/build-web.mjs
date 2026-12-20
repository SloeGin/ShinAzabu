#!/usr/bin/env node
// npm run build-web — the welcome tour as a static web page (no backend): app/dist-web/ by default.
//
//   renderer/**            → <out>/          (verbatim, except the two edits below)
//   backend/src/ws/diff.js → <out>/lib/diff.js, and the copied store.js imports it from there
//   web/web-shim.js, web/notice.css → <out>/  (the shim defines window.shinazabu, then loads app.js — or shows the notice)
//   index.html: CSP without the ws://127.0.0.1 connect-src; web-shim.js in place of the app.js module tag
//
// Usage: node scripts/build-web.mjs [--out <dir>]
import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(here, "..");
const argv = process.argv.slice(2);
const i = argv.indexOf("--out");
if (i >= 0 && !argv[i + 1]?.trim()) throw new Error("build-web: --out requires a directory");
const OUT = path.resolve(i >= 0 ? argv[i + 1] : path.join(APP, "dist-web"));

/** Replace `from` (which must occur exactly once) in <out>/<file>, else fail the build. */
function rewrite(file, from, to) {
  const f = path.join(OUT, file), s = fs.readFileSync(f, "utf8");
  const n = s.split(from).length - 1;
  if (n !== 1) throw new Error(`build-web: ${file}: expected ${JSON.stringify(from)} once, found it ${n} times`);
  fs.writeFileSync(f, s.replace(from, () => to));
}

// Only replace an unchanged build. An arbitrary --out may contain someone else's files.
const marker = ".shinazabu-build";
function fingerprint(dir) {
  const hash = createHash("sha256");
  function visit(folder) {
    for (const name of fs.readdirSync(folder).sort()) {
      if (folder === dir && name === marker) continue;
      const file = path.join(folder, name);
      const stat = fs.lstatSync(file);
      hash.update(JSON.stringify(path.relative(dir, file)));
      if (stat.isDirectory()) visit(file);
      else if (stat.isFile()) hash.update(createHash("sha256").update(fs.readFileSync(file)).digest());
      else throw new Error(`build-web: unexpected file ${file}`);
    }
  }
  visit(dir);
  return hash.digest("hex");
}

const existing = fs.lstatSync(OUT, { throwIfNoEntry: false });
if (existing) {
  if (!existing.isDirectory()) throw new Error(`build-web: expected a directory, got ${OUT}`);
  if (fs.readdirSync(OUT).length) {
    const stamp = path.join(OUT, marker);
    if (!fs.lstatSync(stamp, { throwIfNoEntry: false })?.isFile() ||
        fs.readFileSync(stamp, "utf8") !== fingerprint(OUT)) {
      throw new Error(`build-web: refusing to replace ${OUT}. Move it aside or choose an empty --out directory.`);
    }
    fs.rmSync(OUT, { recursive: true });
  }
}
fs.cpSync(path.join(APP, "renderer"), OUT, { recursive: true });
fs.mkdirSync(path.join(OUT, "lib"), { recursive: true });
fs.copyFileSync(path.join(APP, "..", "backend", "src", "ws", "diff.js"), path.join(OUT, "lib", "diff.js"));
for (const f of ["web-shim.js", "notice.css"]) fs.copyFileSync(path.join(APP, "web", f), path.join(OUT, f));

rewrite("store.js", '"../../backend/src/ws/diff.js"', '"./lib/diff.js"');
rewrite("index.html", "; connect-src ws://127.0.0.1:*", "");
rewrite("index.html", '<html lang="zh">', '<html lang="en">');   // the page is English only
rewrite("index.html", '<script type="module" src="app.js"></script>', '<script src="web-shim.js"></script>');
fs.writeFileSync(path.join(OUT, marker), fingerprint(OUT));
console.log(`build-web: ${path.relative(process.cwd(), OUT) || "."}`);
