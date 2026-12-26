import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveModUrl, readServed, panelCsp, contentType, responseHeaders, allowFrameNav, MAX_MODEL_BYTES, MAX_SERVED_BYTES } from "../modproto.js";

// <tmp>/mods/<id>/ with mod.json, panel/, area.glb, icon.svg; <tmp>/outside/secret.txt; a second mod "other"
function fixture() {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "modproto-")));
  const root = path.join(tmp, "mods");
  const mk = (id, manifest, files) => {
    const dir = path.join(root, id);
    fs.mkdirSync(path.join(dir, "panel", "sub"), { recursive: true });
    fs.writeFileSync(path.join(dir, "mod.json"), JSON.stringify({ id, name: id, version: "1.0.0", ...manifest }));
    for (const [f, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), body); }
    return dir;
  };
  const dir = mk("fax", { panel: "panel/index.html", icon: "art/icon.svg", area: { model: "area.glb", entry: "fax" } },
    { "panel/index.html": "<p>", "panel/sub/app.js": "1", "area.glb": "glb", "art/icon.svg": "<svg/>", "private.txt": "no" });
  mk("other", { area: { model: "./models/m.glb", entry: "x" } }, { "panel/index.html": "<p>", "models/m.glb": "glb", "icon.png": "png" });
  fs.mkdirSync(path.join(tmp, "outside"));
  fs.writeFileSync(path.join(tmp, "outside", "secret.txt"), "secret");
  return { tmp, root, dir };
}

test("serves panel files, area.glb, the icon and mod.json", () => {
  const { root, dir } = fixture();
  assert.deepEqual(resolveModUrl("shinazabu-mod://fax/panel/index.html", [root]), { file: path.join(dir, "panel", "index.html"), kind: "panel" });
  assert.deepEqual(resolveModUrl("shinazabu-mod://fax/panel/sub/app.js?v=1#x", [root]), { file: path.join(dir, "panel", "sub", "app.js"), kind: "panel" });
  assert.deepEqual(resolveModUrl("shinazabu-mod://fax/area.glb", [root]), { file: path.join(dir, "area.glb"), kind: "model" });
  assert.deepEqual(resolveModUrl("shinazabu-mod://fax/art/icon.svg", [root]), { file: path.join(dir, "art", "icon.svg"), kind: "icon" });
  assert.deepEqual(resolveModUrl("shinazabu-mod://fax/mod.json", [root]), { file: path.join(dir, "mod.json"), kind: "manifest" });
  // model and icon follow the manifest (./ prefix normalised; icon defaults to icon.png)
  assert.equal(resolveModUrl("shinazabu-mod://other/models/m.glb", [root])?.kind, "model");
  assert.equal(resolveModUrl("shinazabu-mod://other/icon.png", [root])?.kind, "icon");
  // an encoded space in a file name is fine
  fs.writeFileSync(path.join(dir, "panel", "a b.css"), "");
  assert.equal(resolveModUrl("shinazabu-mod://fax/panel/a%20b.css", [root])?.file, path.join(dir, "panel", "a b.css"));
});

test("roots are searched in order; a missing root is skipped", () => {
  const a = fixture(), b = fixture();
  assert.equal(resolveModUrl("shinazabu-mod://fax/mod.json", [path.join(a.tmp, "nope"), b.root, a.root])?.file, path.join(b.dir, "mod.json"));
  fs.rmSync(path.join(b.root, "fax"), { recursive: true });
  assert.equal(resolveModUrl("shinazabu-mod://fax/mod.json", [b.root, a.root])?.file, path.join(a.dir, "mod.json"));
  assert.equal(resolveModUrl("shinazabu-mod://fax/mod.json", []), null);
});

test("refuses .., %2e%2e, encoded slashes, absolute paths, other folders, ids not matching the pattern", () => {
  const { root } = fixture();
  const no = (u) => assert.equal(resolveModUrl(u, [root]), null, u);
  no("shinazabu-mod://fax/panel/../private.txt");
  no("shinazabu-mod://fax/panel/%2e%2e/private.txt");
  no("shinazabu-mod://fax/panel/%2E%2E/%2e%2e/outside/secret.txt");
  no("shinazabu-mod://fax/panel/..%2f..%2foutside/secret.txt");
  no("shinazabu-mod://fax/panel/..%5cprivate.txt");
  no("shinazabu-mod://fax/panel/sub%2fapp.js");
  no("shinazabu-mod://fax/panel/./index.html");
  no("shinazabu-mod://fax//etc/passwd");
  no("shinazabu-mod://fax/panel//index.html");
  no("shinazabu-mod://fax/%2fetc/passwd");
  no("shinazabu-mod://fax/panel/%00.js");
  no("shinazabu-mod://fax/panel/%zz");
  no("shinazabu-mod://fax/private.txt");          // not panel/, not the model, not the icon
  no("shinazabu-mod://fax/panel");                 // a folder
  no("shinazabu-mod://fax/panel/sub");             // a folder
  no("shinazabu-mod://fax/panel/missing.js");
  no("shinazabu-mod://fax/");
  no("shinazabu-mod://other/area.glb");            // other's model is models/m.glb
  no("shinazabu-mod://other/art/icon.svg");        // fax's icon, not other's
  no("shinazabu-mod://../outside/secret.txt");
  no("shinazabu-mod://Fax/mod.json");
  no("shinazabu-mod://-fax/mod.json");
  no("shinazabu-mod://fax.x/mod.json");
  no("shinazabu-mod://fax%2f..%2fother/mod.json");
  no(`shinazabu-mod://${"a".repeat(41)}/mod.json`);
  no("shinazabu-mod://fax:80/mod.json");
  no("shinazabu-mod://user@fax/mod.json");
  no("file:///etc/passwd");
  no("http://fax/mod.json");
  no("not a url");
});

test("panel files need a manifest panel; a broken or mismatched mod.json serves nothing", () => {
  const { root } = fixture();
  const dir = path.join(root, "nopanel");
  fs.mkdirSync(path.join(dir, "panel"), { recursive: true });
  fs.writeFileSync(path.join(dir, "panel", "index.html"), "<p>");
  fs.writeFileSync(path.join(dir, "mod.json"), JSON.stringify({ id: "nopanel", name: "n", version: "1" }));
  assert.equal(resolveModUrl("shinazabu-mod://nopanel/panel/index.html", [root]), null);
  assert.equal(resolveModUrl("shinazabu-mod://nopanel/mod.json", [root])?.kind, "manifest");
  fs.writeFileSync(path.join(dir, "mod.json"), JSON.stringify({ id: "other", name: "n", version: "1", panel: "panel/index.html" }));
  assert.equal(resolveModUrl("shinazabu-mod://nopanel/panel/index.html", [root]), null);
  fs.writeFileSync(path.join(dir, "mod.json"), "{ nope");
  assert.equal(resolveModUrl("shinazabu-mod://nopanel/mod.json", [root]), null);
  // a manifest model path that escapes the folder is never served
  const esc = path.join(root, "esc");
  fs.mkdirSync(esc);
  fs.writeFileSync(path.join(esc, "mod.json"), JSON.stringify({ id: "esc", name: "e", version: "1", icon: "../outside/secret.txt", area: { model: "/etc/hosts" } }));
  assert.equal(resolveModUrl("shinazabu-mod://esc/etc/hosts", [root]), null);
});

test("a symlink in panel/ pointing outside is refused (realpath check)", () => {
  const { tmp, root, dir } = fixture();
  fs.symlinkSync(path.join(tmp, "outside", "secret.txt"), path.join(dir, "panel", "leak.txt"));
  fs.symlinkSync(path.join(tmp, "outside"), path.join(dir, "panel", "out"));
  fs.symlinkSync(path.join(root, "other", "panel", "index.html"), path.join(dir, "panel", "cross.html"));
  assert.equal(resolveModUrl("shinazabu-mod://fax/panel/leak.txt", [root]), null);
  assert.equal(resolveModUrl("shinazabu-mod://fax/panel/out/secret.txt", [root]), null);
  assert.equal(resolveModUrl("shinazabu-mod://fax/panel/cross.html", [root]), null);   // another mod's file
  // a symlink inside the mod's own folder is fine
  fs.symlinkSync(path.join(dir, "panel", "sub", "app.js"), path.join(dir, "panel", "alias.js"));
  assert.equal(resolveModUrl("shinazabu-mod://fax/panel/alias.js", [root])?.kind, "panel");
  // the area model as a symlink to outside is refused too
  fs.rmSync(path.join(dir, "area.glb"));
  fs.symlinkSync(path.join(tmp, "outside", "secret.txt"), path.join(dir, "area.glb"));
  assert.equal(resolveModUrl("shinazabu-mod://fax/area.glb", [root]), null);
});

test("a symlinked mod folder is allowed, but its files must stay inside its real folder", () => {
  const { tmp, root } = fixture();
  const repo = path.join(tmp, "repo");
  fs.mkdirSync(path.join(repo, "panel"), { recursive: true });
  fs.writeFileSync(path.join(repo, "mod.json"), JSON.stringify({ id: "linked", name: "l", version: "1", panel: "panel/index.html" }));
  fs.writeFileSync(path.join(repo, "panel", "index.html"), "<p>");
  fs.symlinkSync(repo, path.join(root, "linked"));
  assert.deepEqual(resolveModUrl("shinazabu-mod://linked/panel/index.html", [root]), { file: path.join(repo, "panel", "index.html"), kind: "panel" });
  fs.symlinkSync(path.join(tmp, "outside", "secret.txt"), path.join(repo, "panel", "leak.txt"));
  assert.equal(resolveModUrl("shinazabu-mod://linked/panel/leak.txt", [root]), null);
});

test("a model over 5 MB is refused", () => {
  const { root, dir } = fixture();
  assert.equal(MAX_MODEL_BYTES, 5 * 1024 * 1024);
  fs.writeFileSync(path.join(dir, "area.glb"), Buffer.alloc(MAX_MODEL_BYTES));
  assert.equal(resolveModUrl("shinazabu-mod://fax/area.glb", [root])?.kind, "model");
  fs.writeFileSync(path.join(dir, "area.glb"), Buffer.alloc(MAX_MODEL_BYTES + 1));
  assert.equal(resolveModUrl("shinazabu-mod://fax/area.glb", [root]), null);
});

test("any served file over 20 MB is refused (a panel file, an icon), and reading stops at the cap too", async () => {
  const { root, dir } = fixture();
  assert.equal(MAX_SERVED_BYTES, 20 * 1024 * 1024);
  const big = path.join(dir, "panel", "big.bin");
  fs.writeFileSync(big, ""); fs.truncateSync(big, MAX_SERVED_BYTES);
  assert.equal(resolveModUrl("shinazabu-mod://fax/panel/big.bin", [root])?.kind, "panel");
  assert.equal((await readServed(big)).length, MAX_SERVED_BYTES);
  fs.truncateSync(big, MAX_SERVED_BYTES + 1);
  assert.equal(resolveModUrl("shinazabu-mod://fax/panel/big.bin", [root]), null);
  assert.equal(await readServed(big), null, "a file that grew after the check is not read whole");
  fs.truncateSync(path.join(dir, "art", "icon.svg"), MAX_SERVED_BYTES + 1);
  assert.equal(resolveModUrl("shinazabu-mod://fax/art/icon.svg", [root]), null);
  assert.equal(await readServed(path.join(dir, "nope")), null);
});

test("panelCsp names the id", () => {
  assert.equal(panelCsp("fax"), "default-src shinazabu-mod://fax; img-src shinazabu-mod://fax data: blob:; style-src shinazabu-mod://fax 'unsafe-inline'");
});

test("contentType by extension", () => {
  const t = (f) => contentType(f);
  assert.equal(t("a/index.html"), "text/html; charset=utf-8");
  assert.equal(t("a.js"), "text/javascript; charset=utf-8");
  assert.equal(t("a.MJS"), "text/javascript; charset=utf-8");
  assert.equal(t("a.css"), "text/css; charset=utf-8");
  assert.equal(t("mod.json"), "application/json; charset=utf-8");
  assert.equal(t("i.svg"), "image/svg+xml");
  assert.equal(t("i.png"), "image/png");
  assert.equal(t("i.jpg"), "image/jpeg");
  assert.equal(t("i.webp"), "image/webp");
  assert.equal(t("f.woff2"), "font/woff2");
  assert.equal(t("area.glb"), "model/gltf-binary");
  assert.equal(t("x.bin"), "application/octet-stream");
  assert.equal(t("Makefile"), "application/octet-stream");
});

test("responseHeaders: every response carries the mod's CSP with a sandbox, nosniff and ACAO, errors included", () => {
  const csp = panelCsp("fax") + "; sandbox allow-scripts";
  for (const [kind, file, type] of [["panel", "/m/fax/panel/index.html", "text/html; charset=utf-8"], ["panel", "/m/fax/panel/x.svg", "image/svg+xml"],
    ["panel", "/m/fax/panel/a.js", "text/javascript; charset=utf-8"], ["model", "/m/fax/area.glb", "model/gltf-binary"],
    ["icon", "/m/fax/icon.svg", "image/svg+xml"], ["manifest", "/m/fax/mod.json", "application/json; charset=utf-8"], [null, null, "text/plain; charset=utf-8"]]) {
    assert.deepEqual(responseHeaders(kind, file, "fax"), {
      "Content-Type": type, "Content-Security-Policy": csp, "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Origin": "*",
    }, `${kind} ${file}`);
  }
  // no valid id (a refused URL): nothing may run or load at all
  for (const id of [null, "", "Fax", "a/b", "x; script-src *"])
    assert.equal(responseHeaders(null, null, id)["Content-Security-Policy"], "default-src 'none'; sandbox", String(id));
});

test("allowFrameNav: a panel frame may only move within its own mod; a fresh frame may load any mod", () => {
  const ok = (f, t) => assert.equal(allowFrameNav(f, t), true, `${f} -> ${t}`);
  const no = (f, t) => assert.equal(allowFrameNav(f, t), false, `${f} -> ${t}`);
  ok("shinazabu-mod://fax/panel/index.html", "shinazabu-mod://fax/panel/other.html");
  ok("shinazabu-mod://fax/panel/index.html", "shinazabu-mod://fax/panel/index.html?x=1#y");
  ok("", "shinazabu-mod://fax/panel/index.html");             // a new iframe's first load
  ok("about:blank", "shinazabu-mod://fax/panel/index.html");
  ok("", "about:blank");                                   // the initial empty document
  ok("about:blank", "about:blank");
  no("shinazabu-mod://fax/panel/index.html", "shinazabu-mod://other/panel/index.html");
  no("shinazabu-mod://fax/panel/index.html", "https://example.com/");
  no("shinazabu-mod://fax/panel/index.html", "http://127.0.0.1:8080/");
  no("shinazabu-mod://fax/panel/index.html", "file:///etc/passwd");
  no("shinazabu-mod://fax/panel/index.html", "data:text/html,<script>1</script>");
  no("shinazabu-mod://fax/panel/index.html", "javascript:alert(1)");
  no("shinazabu-mod://fax/panel/index.html", "blob:shinazabu-mod://fax/123");
  no("shinazabu-mod://fax/panel/index.html", "about:blank");
  no("shinazabu-mod://fax/panel/index.html", "about:srcdoc");
  no("shinazabu-mod://fax/panel/index.html", "shinazabu-mod://Fax/panel/index.html");
  no("shinazabu-mod://fax/panel/index.html", "shinazabu-mod://fax");
  no("", "https://example.com/");
  no("", "file:///etc/passwd");
  no("", "data:text/html,x");
  no("https://example.com/", "shinazabu-mod://fax/panel/index.html");
  no("file:///app/renderer/index.html", "shinazabu-mod://fax/panel/index.html");
  no(null, "shinazabu-mod://fax/panel/index.html");
  no("", null);
});

test("a theme's frame: into its page from a blank frame only, and never anywhere from there", () => {
  const at = `shinazabu-scene://${"a".repeat(64)}/scene.html`; assert.equal(allowFrameNav("", at), true); assert.equal(allowFrameNav("about:blank", at), true);
  for (const to of [at, at.replace("aaaa", "bbbb"), "about:blank", "https://example.com/?data", "shinazabu-mod://x/panel/index.html", "file:///etc/passwd", "data:text/html,x"]) assert.equal(allowFrameNav(at, to), false, to);
  for (const to of [`${at}?x`, at.replace("scene.html", "scene.js"), "shinazabu-scene://x/scene.html"]) assert.equal(allowFrameNav("", to), false, to); assert.equal(allowFrameNav("shinazabu-mod://m/panel/index.html", at), false);
});
