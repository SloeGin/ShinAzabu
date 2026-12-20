import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createMarkdown, safeHref } from "../renderer/ui/markdown.js";

const win = new JSDOM("<!doctype html><body></body>").window;
const md = createMarkdown(win);
const frag = (s) => { const d = win.document.createElement("div"); md.render(s, d); return d; };
// nothing executable may survive: no script/style/svg/iframe/... elements, no on* attributes, no non-http(s) URL anywhere
function assertInert(el) {
  for (const n of el.querySelectorAll("*")) {
    assert.ok(!["SCRIPT", "STYLE", "SVG", "MATH", "IFRAME", "OBJECT", "EMBED", "FORM", "INPUT", "IMG", "LINK", "META", "BASE", "TEMPLATE", "VIDEO", "AUDIO", "SOURCE"].includes(n.tagName.toUpperCase()), `tag ${n.tagName}`);
    for (const a of n.attributes) {
      assert.ok(!/^on/i.test(a.name), `attr ${a.name}`);
      assert.ok(["href", "title", "align", "start", "class", "rel"].includes(a.name), `unexpected attr ${a.name}`);
      if (a.name === "href") assert.match(a.value, /^https?:\/\//);
    }
  }
}

const PAYLOADS = [
  "hello <script>alert(1)</script> world",
  "<script>\nalert(1)\n</script>",
  "<img src=x onerror=alert(1)>",
  "<a href=\"javascript:alert(1)\" onclick=\"alert(1)\">x</a>",
  "<div onmouseover=\"alert(1)\">hover</div>",
  "[click](javascript:alert(1))",
  "[click](JaVaScRiPt:alert(1))",
  "[click](  javascript:alert(1))",
  "[click](java\tscript:alert(1))",
  "[click](&#106;avascript:alert(1))",
  "[data](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)",
  "![img](data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+)",
  "![img](https://evil.example/track.png)",
  "<svg onload=alert(1)><circle r=5 /></svg>",
  "<svg><script>alert(1)</script></svg>",
  "<math><mi xlink:href=\"javascript:alert(1)\">x</mi></math>",
  "<iframe src=\"https://evil.example\"></iframe>",
  "<style>body{display:none}</style>",
  "<form action=\"https://evil.example\"><input name=p></form>",
  "<details open ontoggle=alert(1)>",
  "[ref]\n\n[ref]: javascript:alert(1)",
  "<https://ok.example/a?b=1&c=2> and <javascript:alert(1)>",
  "[x](vbscript:msgbox(1)) [y](file:///etc/passwd) [z](/relative) [w](//evil.example)",
  "<p style=\"position:fixed;inset:0\">cover</p>",
  "<a href=\"https://ok.example\" target=\"_blank\" style=\"x\">ok</a>",
];

test("markdown: script, event handlers, raw HTML, javascript:/data: links and SVG are inert", () => {
  for (const p of PAYLOADS) {
    const el = frag(p);
    assertInert(el);
    const html = md.toHtml(p);
    // every real tag in the string output (escaped agent text is "&lt;…" and is not a tag)
    for (const tag of html.match(/<[^>]*>/g) ?? []) {
      assert.doesNotMatch(tag, /^<\/?(script|svg|img|iframe|style|form|input|math|object|embed|details)\b|\son\w+=|javascript:|data:|vbscript:|style=/i, `${p} -> ${tag}`);
      assert.match(tag, /^<\/?(p|br|hr|h[1-6]|strong|em|del|s|code|pre|blockquote|ul|ol|li|table|thead|tbody|tr|th|td|a|span)\b/, `${p} -> ${tag}`);
    }
  }
});

test("markdown: raw HTML is shown as text, not parsed", () => {
  const el = frag("before <b onclick=x>bold</b> after\n\n<div>\nblock\n</div>");
  assert.equal(el.querySelector("b"), null);
  assert.match(el.textContent, /<b onclick=x>bold<\/b>/);
  assert.match(el.textContent, /<div>/);
});

test("markdown: only absolute http(s) links stay links", () => {
  const el = frag("[ok](https://example.com/a) [plain](http://example.com) [bad](javascript:alert(1)) [rel](/x)");
  const as = [...el.querySelectorAll("a")];
  assert.deepEqual(as.map((a) => a.getAttribute("href")), ["https://example.com/a", "http://example.com/"]);
  for (const a of as) assert.equal(a.getAttribute("rel"), "noopener noreferrer");
  assert.equal(el.querySelectorAll(".md-badlink").length, 2);
  assert.equal(safeHref("javascript:alert(1)"), null);
  assert.equal(safeHref("data:text/html,x"), null);
  assert.equal(safeHref(" https://a.b/c "), "https://a.b/c");
});

test("markdown: images become a text label (no remote fetch)", () => {
  const el = frag("![截图](https://example.com/x.png)");
  assert.equal(el.querySelector("img"), null);
  assert.equal(el.textContent.trim(), "[图片: 截图]");
});

test("markdown: CJK table with alignment and a code block render", () => {
  const src = "| 模块 | 状态 |\n|:--|:-:|\n| 收件箱 | **完成** |\n| 会话 | `进行中` |\n\n```js\nconst s = \"<b>中文</b>\";\nif (a < b && c > d) {}\n```\n\n**中文强调**后面，`代码`。";
  const el = frag(src);
  const table = el.querySelector(".md-table > table");
  assert.ok(table, "table wrapped in scroller");
  assert.deepEqual([...table.querySelectorAll("th")].map((t) => t.textContent), ["模块", "状态"]);
  assert.equal(table.querySelectorAll("th")[1].getAttribute("align"), "center");
  assert.deepEqual([...table.querySelectorAll("tbody td")].map((t) => t.textContent), ["收件箱", "完成", "会话", "进行中"]);
  const code = el.querySelector("pre > code");
  assert.equal(code.textContent, "const s = \"<b>中文</b>\";\nif (a < b && c > d) {}\n");
  assert.equal(code.querySelector("b"), null);
  assert.equal(code.getAttribute("class"), null); // language-* classes are stripped (only md-* survive)
  assert.equal(el.querySelector("p:last-child strong").textContent, "中文强调");
});

test("markdown: headings, lists, task lists, blockquote", () => {
  const el = frag("# 标题\n\n- 一\n- 二\n\n1. a\n2. b\n\n- [x] 完成\n- [ ] 待办\n\n> 引用");
  assert.equal(el.querySelector("h1").textContent, "标题");
  assert.equal(el.querySelectorAll("ul li").length, 4);
  assert.equal(el.querySelectorAll("ol li").length, 2);
  assert.match(el.textContent, /☑ 完成/);
  assert.match(el.textContent, /☐ 待办/);
  assert.equal(el.querySelector("blockquote").textContent.trim(), "引用");
  assertInert(el);
});

test("boxTables: a box-drawn table becomes a GFM table — wrapped rows joined per column, Chinese without spaces", async () => {
  const { boxTables } = await import("../renderer/ui/markdown.js");
  const md = [
    "盒子在两块地里的留边：",
    "",
    "┌──────────────┬──────────────┬────────────────┐",
    "│ 盒子的哪一侧 │   会议室里   │     近角里     │",
    "├──────────────┼──────────────┼────────────────┤",
    "│ 正面         │ 离前玻璃 0.2 │ 离右侧开口 0.2 │",
    "├──────────────┼──────────────┼────────────────┤",
    "│ 背面         │ 离窗 0.2，再 │ 离过道         │",
    "│              │ 留出过道     │ 0.2            │",
    "└──────────────┴──────────────┴────────────────┘",
    "之后的段落",
  ].join("\n");
  const out = boxTables(md);
  assert.match(out, /^\| 盒子的哪一侧 \| 会议室里 \| 近角里 \|$/m);
  assert.match(out, /^\| 正面 \| 离前玻璃 0\.2 \| 离右侧开口 0\.2 \|$/m);
  assert.match(out, /^\| 背面 \| 离窗 0\.2，再留出过道 \| 离过道 0\.2 \|$/m, "a wrapped row is one row");
  assert.ok(!/[┌│└]/.test(out));
  const html = createMarkdown(new JSDOM("").window).toHtml(md);
  assert.equal((html.match(/<tr>/g) ?? []).length, 3);
  assert.match(html, /<p>之后的段落<\/p>/);
});

test("boxTables: a rule only under the head makes each line a row; ASCII +---+ tables too; code blocks are left alone", async () => {
  const { boxTables } = await import("../renderer/ui/markdown.js");
  const out = boxTables(["┌───┬───┐", "│ a │ b │", "├───┼───┤", "│ 1 │ 2 │", "│ 3 │ 4 │", "└───┴───┘"].join("\n"));
  assert.match(out, /\| 1 \| 2 \|\n\| 3 \| 4 \|/);
  const ascii = boxTables(["+---+---+", "| a | b |", "+===+===+", "| 1 | 2 |", "+---+---+"].join("\n"));
  assert.match(ascii, /\| a \| b \|\n\| --- \| --- \|\n\| 1 \| 2 \|/);
  const fenced = "```\n┌───┬───┐\n│ a │ b │\n└───┴───┘\n```";
  assert.equal(boxTables(fenced), fenced);
  const plain = "text\n\n---\n\n| a | b |\n|---|---|\n| 1 | 2 |";
  assert.equal(boxTables(plain), plain, "a GFM table and a rule are not touched");
});

test("boxTables: a box that is no grid keeps its columns in a code block", async () => {
  const { boxTables } = await import("../renderer/ui/markdown.js");
  const md = ["┌───┬───┐", "│ a │ b │", "├───┴───┤", "│ merged │", "└───────┘"].join("\n");
  const out = boxTables(md);
  assert.match(out, /^```$/m); assert.ok(out.includes("│ merged │"));
});
