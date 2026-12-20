import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const tick = () => new Promise((r) => setImmediate(r));

test("panel: a click on blank space or reply text focuses the message box; controls and selections do not", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document;
  const { ConversationPanel } = await import("../renderer/ui/conversation.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const state = { rooms: [{ id: "r1", machine: null, name: "api" }], people: [{ address: "t1", room: "r1", name: "A", state: "idle", since: 10 }], inbox: [] };
  const panel = new ConversationPanel({
    host: dom.window.document.getElementById("ui"), getState: () => state, markdown: createMarkdown(dom.window),
    request: async (op) => (op === "posts" ? [{ id: "p1", at: Date.now(), kind: "done", source: "transcript", markdown: "hi [x](https://x.io) there" }] : null),
  });
  panel.open("t1"); await tick(); await tick();
  const doc = dom.window.document, click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  const blur = () => panel.input.blur();
  click(panel.body); assert.equal(doc.activeElement, panel.input, "blank body space");
  blur(); click(panel.mdEl.querySelector("p")); assert.equal(doc.activeElement, panel.input, "reply text");
  blur(); click(panel.root.querySelector(".convo-head")); assert.equal(doc.activeElement, panel.input, "the header's blank space");
  blur(); click(panel.mdEl.querySelector("a")); assert.notEqual(doc.activeElement, panel.input, "a link");
  blur(); click(panel.switchBtn); assert.notEqual(doc.activeElement, panel.input, "a button");
  blur();
  const range = doc.createRange(); range.selectNodeContents(panel.mdEl.querySelector("p"));
  dom.window.getSelection().removeAllRanges(); dom.window.getSelection().addRange(range);
  click(panel.mdEl.querySelector("p")); assert.notEqual(doc.activeElement, panel.input, "a text selection is kept for copying");
});
