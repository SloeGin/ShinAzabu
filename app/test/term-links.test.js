// Links that run over several terminal rows, on the real (vendored) xterm buffer.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
globalThis.window = dom.window; globalThis.document = dom.window.document; globalThis.self = globalThis;
dom.window.HTMLCanvasElement.prototype.getContext = () => null;
await import("../renderer/vendor/xterm/xterm.js");
const { rowLinks } = await import("../renderer/ui/terminal.js");

const COLS = 40;
/** A 40-column terminal after `text` → (row, opts) => its links there as [what it opens, start "x,y", end "x,y"] (1-based). */
const screen = async (text) => {
  const term = new globalThis.Terminal({ cols: COLS, rows: 12, allowProposedApi: true });
  await new Promise((r) => term.write(text, r));
  return (y, opts) => rowLinks(term.buffer.active, COLS, y, opts).map((l) => [l.url ?? l.path, `${l.range.start.x},${l.range.start.y}`, `${l.range.end.x},${l.range.end.y}`]);
};
const URL_ = "https://example.com/aaaaaaaaaa/bbbbbbbbbb/cccccccccc/dddddddddd/eeeeeeeeee/end.html";   // 83 characters

test("a URL the terminal wrapped is one link, whole from each of its rows", async () => {
  const at = await screen(`before ${URL_} after`);
  const want = [[URL_, "8,1", "10,3"]];
  for (const y of [1, 2, 3]) assert.deepEqual(at(y), want, `row ${y}`);
  assert.deepEqual(at(4), []);
});

test("the core's repaint (on attach) ends each row with a line break: still one link", async () => {
  const s = `before ${URL_} after`;
  const at = await screen(`${s.slice(0, 40)}\r\n${s.slice(40, 80)}\r\n${s.slice(80)}\r\nnext`);
  for (const y of [1, 2, 3]) assert.deepEqual(at(y), [[URL_, "8,1", "10,3"]], `row ${y}`);
  assert.deepEqual(at(4), []);
});

test("an agent's TUI wraps by itself and indents the next rows: still one link, the indent left out", async () => {
  const at = await screen(`⏺ ${URL_.slice(0, 38)}\r\n  ${URL_.slice(38, 76)}\r\n  ${URL_.slice(76)} ok`);
  for (const y of [1, 2, 3]) assert.deepEqual(at(y), [[URL_, "3,1", "9,3"]], `row ${y}`);
});

test("a wrapped file path is one link too, absolute or relative; paths: false leaves it out", async () => {
  const abs = "/private/tmp/some-long-folder/another-folder/file.md", rel = "app/renderer/some-long-folder/another/file.js";
  let at = await screen(`see ${abs}:12 ok`);
  for (const y of [1, 2]) assert.deepEqual(at(y), [[abs, "5,1", "19,2"]]);
  assert.deepEqual(at(2, { paths: false }), []);
  at = await screen(`  ${rel.slice(0, 38)}\r\n  ${rel.slice(38)}.`);
  for (const y of [1, 2]) assert.deepEqual(at(y), [[rel, "3,1", "9,2"]]);
});

test("rows that only follow each other are not joined", async () => {
  let at = await screen("see /tmp/a/b.png\r\nthen https://a.io/x\r\nmore");   // not full rows
  assert.deepEqual(at(1).map((l) => l[0]), ["/tmp/a/b.png"]);
  assert.deepEqual(at(2).map((l) => l[0]), ["https://a.io/x"]);
  at = await screen(`${"word ".repeat(7)}wordy\r\napp/x.js is it`);          // a full row of prose, then a path
  assert.deepEqual(at(2), [["app/x.js", "1,2", "8,2"]]);
  const full = `https://a.io/${"x".repeat(27)}`;                              // a full row that is a URL, then another URL
  at = await screen(`${full}\r\nhttps://b.io/y`);
  assert.deepEqual(at(1).map((l) => l[0]), [full]); assert.deepEqual(at(2).map((l) => l[0]), ["https://b.io/y"]);
  at = await screen(`${full}\r\n- item`);                                     // then a list item
  assert.deepEqual(at(1).map((l) => l[0]), [full]);
});

test("wide characters: columns stay right, and one that did not fit at the row's end leaves no gap", async () => {
  const p = `/tmp/${"a".repeat(29)}/文件.md`;   // after the lead below, 文 would start in the last column
  const at = await screen(`见: ${p}`);
  for (const y of [1, 2]) assert.equal(at(y)[0][0], p);
  assert.equal(at(1)[0][1], "5,1");
});
