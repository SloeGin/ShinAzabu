import { test } from "node:test";
import assert from "node:assert/strict";
import { unwrap } from "../../examples/mods/google-chat/lib/unwrap.mjs";

test("a line break only the formatted text has is taken out", () => {
  const text = "I am working on clean up the widget height on the dashboard panel. Should I just do the renaming here?";
  assert.equal(unwrap(text.replace("just do", "just\ndo"), text), text);
  assert.equal(unwrap("*bold words*\nand _more_ here", "bold words and more here"), "*bold words* and _more_ here");
  assert.equal(unwrap("see <https://x.test/a|the page>\nfor more", "see the page for more"), "see <https://x.test/a|the page> for more");
  assert.equal(unwrap("今天我们\n开会", "今天我们开会"), "今天我们开会");
});

test("a line break next to a mention is judged by the person's name", () => {
  const mentions = [{ user: "users/1", name: "Hana Ito" }];
  assert.equal(unwrap("please ask\n<users/1> about it", "please ask @Hana Ito about it", mentions), "please ask <users/1> about it");
  assert.equal(unwrap("please ask\n<users/1> about it", "please ask\n@Hana Ito about it", mentions), "please ask\n<users/1> about it");
});

test("the line breaks the person wrote stay", () => {
  for (const s of ["one\ntwo", "one\n\ntwo", "```\na b\nc d\n```", "a\n👍\nb"]) assert.equal(unwrap(s, s.replaceAll("```", "")), s);
  assert.equal(unwrap("one\ntwo three\nfour", "one\ntwo three four"), "one\ntwo three four");
  assert.equal(unwrap("Buy:\n* milk\n* tea", "Buy: milk tea"), "Buy:\n* milk\n* tea", "list items");
  assert.equal(unwrap("yes ok\nyes ok", "something else"), "yes ok\nyes ok", "not found in the text");
  assert.equal(unwrap("go on\ngo on go on", "go on\ngo on go on"), "go on\ngo on go on", "repeated words");
});
