// The group chat in a group's panel: what was said, a message to everybody, "@", and who answers.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { botsWorld } from "../renderer/fakeworld.js";

const dom = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true }); Object.assign(globalThis, { window: dom.window, document: dom.window.document });
const { GroupPanel } = await import("../renderer/ui/group-panel.js"), { mentionAt, mergeItems } = await import("../renderer/ui/group-room.js"), { createMarkdown } = await import("../renderer/ui/markdown.js");
const tick = () => new Promise((r) => setTimeout(r, 5)), now = Date.now();
const ITEMS = [{ id: "m1", kind: "me", at: now - 9000, text: "Hello all" }, { id: "m1/a", kind: "said", at: now - 8000, bot: "b-lead", name: "Lead", text: "**Hi** <img src=x onerror=alert(1)>" }, { id: "h", kind: "asked", at: now - 7000, bot: "b-lead", name: "Lead", text: "Reviewer" },
  { id: "h/f", kind: "failed", at: now - 6000, bot: "b-test", name: "Tester", text: "It is paused" }, { id: "m1/b", kind: "waits", at: now - 9000, bot: "b-review", name: "Reviewer", text: "" }];
function open(t, { items = ITEMS, answer = {}, link = "ok", earlier = null } = {}) {
  const full = botsWorld(), s = { world: { ...full, source: { ...full.source, link } } }, calls = [], went = [], linked = [];
  const g = new GroupPanel({ host: document.body, getState: () => s.world, connected: () => true, onPerson: (...a) => went.push(a), onLink: () => linked.push(1), markdown: createMarkdown(window), request: async (op, a) => { calls.push([op, a]); const r = answer[op]; if (r) return r(a); return op === "group_room" ? { ok: true, room: { items, earlier, replies: "all" } } : op === "posts" ? [] : { ok: true }; } });
  t.after(() => { g.close(); g.root.remove(); }); g.open("g-review");
  const input = g.body.querySelector("textarea"), type = (v) => { input.value = v; input.setSelectionRange(v.length, v.length); input.dispatchEvent(new window.Event("input", { bubbles: true })); };
  const key = (k, more = {}) => input.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...more }));
  return { g, s, calls, went, linked, input, type, key, of: (op) => calls.filter((c) => c[0] === op).map((c) => c[1]), text: () => g.body.querySelector(".room-list").textContent };
}

test("everybody's words, whose they are, and who still answers", async (t) => {
  const o = open(t); await tick(); const list = o.g.body.querySelector(".room-list");
  assert.deepEqual(o.of("group_room")[0], { group: "g-review" }); assert.equal(list.children.length, 5);
  assert.equal(list.querySelector(".room-said .md strong").textContent, "Hi"); assert.equal(list.querySelector("[onerror]"), null);
  for (const x of ["Hello all", "Lead 请 Reviewer 接着说", "没有回答：It is paused"]) assert.ok(o.text().includes(x), x);
  assert.ok(list.lastChild.classList.contains("room-waits")); list.lastChild.querySelector(".room-open").click();   // Reviewer asks the person something
  assert.deepEqual(o.went, [["b-review", "bot-group-member-review-1"]]); assert.equal(o.g.isOpen, true);
});
test("Enter sends to the whole group once; Shift+Enter does not; the box is empty after", async (t) => {
  const o = open(t); await tick(); o.type("  "); o.key("Enter"); o.type("Go on"); o.key("Enter", { shiftKey: true }); o.key("Enter", { isComposing: true }); assert.equal(o.of("group_send").length, 0);
  o.key("Enter"); o.key("Enter"); await tick(); const sent = o.of("group_send"); assert.equal(sent.length, 1); assert.equal(sent[0].group, "g-review"); assert.equal(sent[0].text, "Go on"); assert.match(sent[0].id, /^[0-9a-f-]{36}$/);
  assert.equal(o.input.value, ""); assert.ok(o.of("group_room").length >= 2, "read again");
});
test("not sent: the text stays, and trying again is the same message; changed, it is another", async (t) => {
  let ok = false; const o = open(t, { answer: { group_send: () => (ok ? { ok: true } : { ok: false, error: "not now" }) } }); await tick();
  o.type("Go on"); o.key("Enter"); await tick(); assert.equal(o.input.value, "Go on"); assert.ok(o.g.body.textContent.includes("not now"));
  o.g.close(); o.g.open("g-review"); assert.equal(o.input.value, "Go on", "the draft is kept"); o.key("Enter"); await tick(); o.type("Go on!"); ok = true; o.key("Enter"); await tick();
  const ids = o.of("group_send").map((x) => x.id); assert.equal(ids[0], ids[1]); assert.notEqual(ids[1], ids[2]); o.g.close(); o.g.open("g-review"); assert.equal(o.input.value, "");
});
test("@ offers the members and everyone; Enter takes the name and does not send", async (t) => {
  const o = open(t); await tick(); const menu = o.g.body.querySelector(".room-menu"), names = () => [...menu.children].map((x) => x.dataset.name);
  o.type("hi @"); assert.equal(menu.hidden, false); assert.equal(names()[0], "everyone"); assert.equal(names().length, 5);
  o.type("hi @rev"); assert.deepEqual(names(), ["Reviewer"]); o.key("Enter"); assert.equal(o.input.value, "hi @Reviewer "); assert.equal(menu.hidden, true); assert.equal(o.of("group_send").length, 0);
  o.type("all of @everyone"); assert.equal(menu.hidden, true, "typed in full: nothing left to pick"); o.key("Enter"); await tick(); assert.equal(o.of("group_send").length, 1);
  o.type("@"); assert.equal(o.g.handleKey({ key: "Escape" }), true); assert.equal(menu.hidden, true); assert.equal(o.g.isOpen, true, "Escape closed the names only");
  assert.deepEqual(mentionAt("a@b", 3), null); assert.deepEqual(mentionAt("你好，@小", 5), { from: 3, word: "小" });
});
test("who answers without an @", async (t) => {
  const o = open(t); await tick(); const sel = o.g.body.querySelector("select"); assert.equal(sel.value, "all"); assert.equal(sel.options.length, 6);
  sel.value = "b-lead"; sel.dispatchEvent(new window.Event("change")); await tick(); assert.deepEqual(o.of("group_replies"), [{ group: "g-review", to: "b-lead" }]);
});
test("earlier messages, a room that cannot be read, and one that is empty", async (t) => {
  const o = open(t, { answer: { group_room: (a) => ({ ok: true, room: a.before ? { items: [{ id: "m0", kind: "me", at: now - 99_000, text: "First" }], earlier: null, replies: "all" } : { items: ITEMS, earlier: 7, replies: "all" } }) } }); await tick();
  const more = o.g.body.querySelector(".room-more"); assert.equal(more.hidden, false); more.click(); await tick(); assert.deepEqual(o.of("group_room").at(-1), { group: "g-review", before: 7 }); assert.ok(o.text().startsWith("你") && o.text().includes("First")); assert.equal(more.hidden, true);
  const bad = open(t, { answer: { group_room: () => ({ ok: false, error: "away" }) } }); await tick(); assert.ok(bad.g.body.textContent.includes("away"));
  const none = open(t, { items: [] }); await tick(); assert.ok(none.g.body.textContent.includes("还没有人说话"));
  assert.deepEqual(mergeItems([{ id: "x", kind: "waits", at: 1 }, { id: "y", kind: "me", at: 2 }], [{ id: "x", kind: "said", at: 3 }]).map((x) => [x.id, x.kind]), [["y", "me"], ["x", "said"]]);
});
test("without the link: the members, and the way to connect", async (t) => {
  const o = open(t, { link: "none" }); await tick(); assert.equal(o.of("group_room").length, 0); assert.equal(o.g.body.querySelectorAll(".group-row").length, 4);
  o.g.body.querySelector(".group-link button").click(); assert.equal(o.linked.length, 1); assert.equal(o.g.isOpen, false);
  const p = open(t); await tick(); p.s.world = { ...p.s.world, source: { ...p.s.world.source, link: "refused" } }; p.g.update(); assert.ok(p.g.body.querySelector(".group-row"));
});
test("a member's name opens their chat of the group beside the group chat", async (t) => {
  const o = open(t); await tick(); const b = o.g.body.querySelector(".room-member"); b.click(); assert.equal(o.went.length, 1); assert.equal(o.went[0][0], b.dataset.address); assert.match(o.went[0][1], /^bot-group-member-/); assert.equal(o.g.isOpen, true);
});
test("opening a group leaves the camera alone", async () => {
  const src = await (await import("node:fs/promises")).readFile(new URL("../renderer/app.js", import.meta.url), "utf8"), i = src.indexOf("openGroup = "), j = i < 0 ? src.indexOf("function openGroup") : i;
  assert.ok(j > 0); assert.equal(src.slice(j, j + 400).includes("setView"), false);
});
