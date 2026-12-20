import test from "node:test";
import assert from "node:assert/strict";
import { t, lang, setLangSource } from "../src/i18n.js";
import { checkAdd } from "../src/services/machines.js";
import { notifier } from "../src/platform/notify.js";

test("backend i18n: English unless config.language is zh; placeholders filled; unknown text passes through", () => {
  let language;
  setLangSource(() => language);
  assert.equal(lang(), "en");
  assert.equal(t("未知房间 {id}", { id: "r1" }), "Unknown room r1");
  assert.equal(t("没有这条", { id: 1 }), "没有这条");
  language = "zh";
  assert.equal(lang(), "zh");
  assert.equal(t("未知房间 {id}", { id: "r1" }), "未知房间 r1");
  language = "fr";
  assert.equal(lang(), "en");
});

test("backend messages: an error thrown by an op and a system notification follow the language", async () => {
  let language;
  setLangSource(() => language);
  assert.throws(() => checkAdd({ target: "a b" }), /cannot contain spaces/);
  language = "zh";
  assert.throws(() => checkAdd({ target: "a b" }), /不能有空格/);
  const sent = [];
  for (const [lng, title] of [[undefined, "Ada needs you"], ["zh", "Ada 需要你"]]) {
    language = lng;
    const world = (state) => ({ people: [{ address: "t1", name: "Ada", state, room: "r" }], rooms: [{ id: "r", name: "R" }] });
    const n2 = notifier({ platform: "linux", exec: async (cmd, args) => { if (cmd === "notify-send") sent.push(args); } });
    n2.observe(world("working")); n2.observe(world("blocked"));
    await new Promise((r) => setImmediate(r));
    assert.equal(sent.at(-1)[0], title);
  }
  setLangSource(() => undefined);
});
