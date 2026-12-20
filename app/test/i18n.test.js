import { test } from "node:test";
import assert from "node:assert/strict";
import { t, lang, setLang, LANGS } from "../renderer/i18n.js";

test("i18n: English by default, Chinese text is the key; placeholders filled; unknown keys fall back to themselves", () => {
  assert.deepEqual(LANGS, ["en", "zh"]);
  setLang("en");
  assert.equal(lang(), "en");
  assert.equal(t("收件箱"), "Inbox");
  assert.equal(t("招人 · {name}", { name: "Ada" }), "Hire · Ada");
  assert.equal(t("{n} 分钟前", { n: 3 }), "3 min ago");
  assert.equal(t("没有这条翻译 {x}", { x: 1 }), "没有这条翻译 1");
  assert.equal(t("没有这条翻译"), "没有这条翻译");
  assert.equal(t("{cmd} 已经带了引号，不要再给它加引号。", { max: 1 }).startsWith("{cmd}"), true); // unknown placeholders stay
  setLang("zh");
  assert.equal(t("收件箱"), "收件箱");
  assert.equal(t("招人 · {name}", { name: "Ada" }), "招人 · Ada");
  setLang("xx");
  assert.equal(lang(), "en");
  setLang("zh");
});

test("i18n: every Chinese key in the dictionary keeps its placeholders in the English text", async () => {
  const { EN } = await import("../renderer/i18n-en.js");
  const ph = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const [zh, en] of Object.entries(EN)) assert.equal(ph(en), ph(zh), zh);
});
