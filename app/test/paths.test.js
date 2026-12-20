import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { findPaths, linkPaths } from "../renderer/ui/paths.js";
import { findLinks } from "../renderer/ui/terminal.js";

const paths = (s) => findPaths(s).map((x) => x.path);

test("findPaths: absolute, ~/ and relative paths; trailing punctuation and :line:col left out", () => {
  assert.deepEqual(findPaths("see /private/tmp/s/f-1.png."), [{ start: 4, end: 26, path: "/private/tmp/s/f-1.png" }]);
  assert.deepEqual(paths("open backend/src/i18n.js now"), ["backend/src/i18n.js"]);
  assert.deepEqual(findPaths("app/renderer/x.js:12:3,"), [{ start: 0, end: 22, path: "app/renderer/x.js" }]);
  assert.deepEqual(paths("(./run) ../a/ src/ ~/x"), ["./run", "../a/", "src/", "~/x"]);
  assert.deepEqual(paths("--out=/tmp/a/b 文件：app/x.md。"), ["/tmp/a/b", "app/x.md"]);
});

test("findPaths: words with a slash, single-part absolutes and URLs are not paths", () => {
  assert.deepEqual(paths("and/or km/h 1/2 Node.js/Deno w/ foo.js / /s ./"), []);
  assert.deepEqual(paths("https://a.b/c/d.js"), []);
});

test("terminal findLinks: URLs and paths in order; a path inside a URL is the URL's; paths: false → URLs only", () => {
  const l = findLinks("x /tmp/a/b https://h.io/a/b.js app/c.js");
  assert.deepEqual(l.map((x) => x.url ?? x.path), ["/tmp/a/b", "https://h.io/a/b.js", "app/c.js"]);
  assert.deepEqual(findLinks("x /tmp/a/b https://h.io", { paths: false }).map((x) => x.url), ["https://h.io"]);
});

test("linkPaths: paths in text and code become .md-path spans (text only); links are left alone", () => {
  const { window } = new JSDOM("<!doctype html><body></body>");
  const el = window.document.createElement("article");
  el.innerHTML = `<p>Edit <code>backend/src/i18n.js</code> and /tmp/a/b.png, see <a href="https://x.io/a/b.js">https://x.io/a/b.js</a></p><p>&lt;img src=x&gt; &lt;b&gt;x&lt;/b&gt;</p>`;
  linkPaths(el, "hint");
  const spans = [...el.querySelectorAll(".md-path")];
  assert.deepEqual(spans.map((s) => s.dataset.path), ["backend/src/i18n.js", "/tmp/a/b.png"]);
  assert.equal(spans[0].parentElement.tagName, "CODE");
  assert.equal(spans[0].title, "hint");
  assert.equal(el.querySelector("a").querySelector(".md-path"), null);
  assert.equal(el.querySelectorAll("img, b").length, 0, "text stays text");
  assert.equal(el.textContent.includes("Edit backend/src/i18n.js and /tmp/a/b.png,"), true);
});
