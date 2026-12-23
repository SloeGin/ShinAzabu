import { test } from "node:test";
import assert from "node:assert/strict";
import { toHtml } from "../../examples/mods/google-chat/panel/format.js";

test("format: everything is HTML-escaped", () => {
  assert.equal(toHtml(`<script>alert("x")</script> & 'q'`),
    "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;q&#39;");
  assert.equal(toHtml('<img src=x onerror="alert(1)">'), "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  assert.equal(toHtml(""), "");
  assert.equal(toHtml(null), "");
});

test("format: bold, italic and strike", () => {
  assert.equal(toHtml("a *bold* b"), "a <b>bold</b> b");
  assert.equal(toHtml("a _it_ b"), "a <i>it</i> b");
  assert.equal(toHtml("a ~gone~ b"), "a <s>gone</s> b");
  assert.equal(toHtml("*_both_*"), "<b><i>both</i></b>");
  assert.equal(toHtml("*<b>*"), "<b>&lt;b&gt;</b>");
});

test("format: markers inside words or with spaces stay text", () => {
  assert.equal(toHtml("snake_case_name"), "snake_case_name");
  assert.equal(toHtml("2*3*4"), "2*3*4");
  assert.equal(toHtml("a * b * c"), "a * b * c");
  assert.equal(toHtml("**"), "**");
});

test("format: inline and block code, nothing formatted inside", () => {
  assert.equal(toHtml("run `npm *test*` now"), "run <code>npm *test*</code> now");
  assert.equal(toHtml("```\nif (a < b) {\n  *x*\n}\n```"), "<pre><code>if (a &lt; b) {\n  *x*\n}</code></pre>");
  assert.equal(toHtml("before\n```one```\nafter"), "before<pre><code>one</code></pre>after");
  assert.equal(toHtml("`<i>`"), "<code>&lt;i&gt;</code>");
});

test("format: line breaks", () => {
  assert.equal(toHtml("one\ntwo\r\nthree"), "one<br>two<br>three");
});

test("format: links <url|text> and bare https become <a data-url> without href", () => {
  assert.equal(toHtml("see <https://example.com/a?b=1&c=2|the doc>"),
    'see <a data-url="https://example.com/a?b=1&amp;c=2">the doc</a>');
  assert.equal(toHtml("<https://example.com/x>"), '<a data-url="https://example.com/x">https://example.com/x</a>');
  assert.equal(toHtml("go to https://example.com/p_a_t_h."),
    'go to <a data-url="https://example.com/p_a_t_h">https://example.com/p_a_t_h</a>.');
  assert.ok(!toHtml('<https://e.com/"onclick="x|t>').includes('"onclick'), "a quote never ends the attribute");
  assert.ok(!toHtml('https://e.com/"onclick="x').includes('"onclick'), "nor in a bare link");
  assert.equal(toHtml("<https://e.com|<b>hi</b>>").includes("<b>hi"), false);
  assert.ok(!toHtml("https://example.com").includes("href"));
});

test("format: javascript: and other schemes stay text", () => {
  assert.equal(toHtml("<javascript:alert(1)|click>"), "&lt;javascript:alert(1)|click&gt;");
  assert.equal(toHtml("javascript:alert(1)"), "javascript:alert(1)");
  assert.equal(toHtml("<http://plain.example|x>"), "&lt;http://plain.example|x&gt;");
  assert.equal(toHtml("<data:text/html,hi|x>"), "&lt;data:text/html,hi|x&gt;");
});

test("format: mentions become @Name (escaped), @all, or @someone when the name is unknown", () => {
  const mentions = [{ user: "users/123", name: "Hana <b>Sato</b>" }];
  assert.equal(toHtml("hi <users/123> and <users/all>, <users/999>", { mentions, someone: "someone" }),
    "hi @Hana &lt;b&gt;Sato&lt;/b&gt; and @all, @someone");
  assert.equal(toHtml("<users/999>", { someone: "某人" }), "@某人");
  assert.equal(toHtml("<users/999>"), "@someone", "the default word");
  assert.equal(toHtml("*<users/123>*", { mentions }), "<b>@Hana &lt;b&gt;Sato&lt;/b&gt;</b>", "inside formatting");
  assert.equal(toHtml("<users/123|x> <users/../x>", { mentions }), "&lt;users/123|x&gt; &lt;users/../x&gt;", "anything else stays text");
  assert.equal(toHtml("<users/constructor>", { mentions: [{ user: "users/constructor", name: 7 }] }), "@someone", "a name that is not text");
});

test("format: an empty line is a half-height gap, never two full breaks", () => {
  assert.equal(toHtml("a\nb"), "a<br>b");
  assert.equal(toHtml("a\n\nb"), 'a<br><span class="gap"></span>b');
  assert.equal(toHtml("a\r\n\r\n\r\n\r\nb"), 'a<br><span class="gap"></span><span class="gap"></span>b', "at most two gaps");
});

test("format: one line break on each side of a code block is dropped; an empty line there is one gap", () => {
  assert.equal(toHtml("a\n```\nx\n```\nb"), "a<pre><code>x</code></pre>b");
  assert.equal(toHtml("a\n\n```\nx\n```\n\nb"), 'a<span class="gap"></span><pre><code>x</code></pre><span class="gap"></span>b');
});
