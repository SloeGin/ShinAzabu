import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

// One jsdom window with a #ui host; ModPanel listens for "message" on the window it is given.
async function setup({ mods, width = 3000 } = {}) {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div><canvas id=scene></canvas></body>", { pretendToBeVisual: true });
  globalThis.document = dom.window.document; globalThis.innerWidth = width;
  dom.window.document.hasFocus = () => false;   // an unfocused window: no visibility traffic unless a test asks
  const state = {
    rooms: [{ id: "r1", machine: null, name: "api" }],
    people: ["t1", "t2"].map((a) => ({ address: a, room: "r1", name: a, state: "idle", since: 1 })), inbox: [],
    mods: mods ?? [
      { id: "x", name: "Fax", icon: "icon.png", enabled: true, status: "running", area: "near", panel: "panel/index.html" },
      { id: "y", name: "Clock", icon: "art/icon.svg", enabled: true, status: "running", area: null, panel: "panel/app.html" },
      { id: "z", name: "Bare", icon: "icon.png", enabled: true, status: "running", area: "meeting", panel: null },
    ],
  };
  const sent = [];
  const request = async (op, args) => { sent.push([op, args]); return op === "posts" ? [] : null; };
  return { dom, state, sent, request, host: dom.window.document.getElementById("ui") };
}
const modOps = (sent) => sent.filter(([op]) => op.startsWith("mod_panel") && op !== "mod_panel_visible");

test("modpanel: opening mod:x makes an iframe with sandbox=\"allow-scripts\" and src shinazabu-mod://x/panel/index.html", async () => {
  const { dom, state, sent, request, host } = await setup();
  const { ModPanel } = await import("../renderer/ui/modpanel.js");
  const p = new ModPanel({ host, getState: () => state, request, win: dom.window, onClose() {} });
  p.open("mod:x");
  const f = p.root.querySelector("iframe");
  assert.ok(f, "an iframe");
  assert.equal(f.getAttribute("sandbox"), "allow-scripts");
  assert.equal(f.getAttribute("allow"), "focus-without-user-activation *", "its own fields, without a click first");
  assert.equal(f.getAttribute("src"), "shinazabu-mod://x/panel/index.html");
  assert.equal(p.root.querySelector(".convo-name").textContent, "Fax");
  assert.equal(p.root.querySelector("img.mod-icon").getAttribute("src"), "shinazabu-mod://x/icon.png");
  assert.deepEqual(modOps(sent), [["mod_panel_open", { id: "x" }]]);
  // the manifest's own panel path, from the world
  const q = new ModPanel({ host, getState: () => state, request, win: dom.window, onClose() {} });
  q.open("mod:y");
  assert.equal(q.root.querySelector("iframe").getAttribute("src"), "shinazabu-mod://y/panel/app.html");
  assert.equal(q.root.querySelector("img.mod-icon").getAttribute("src"), "shinazabu-mod://y/art/icon.svg");
});

test("modpanel: on load the office posts shinazabu-open { entryId, lang, theme }; deliver posts to the iframe", async () => {
  const { dom, state, request, host } = await setup();
  const { ModPanel } = await import("../renderer/ui/modpanel.js");
  const p = new ModPanel({ host, getState: () => state, request, win: dom.window, onClose() {}, theme: () => "dark", lang: () => "zh" });
  p.open("mod:x", { entryId: "e1" });
  const posted = [];
  const fakeWin = { postMessage: (data, origin) => posted.push([data, origin]) };
  Object.defineProperty(p.iframe, "contentWindow", { get: () => fakeWin, configurable: true });
  p.iframe.dispatchEvent(new dom.window.Event("load"));
  assert.deepEqual(posted, [[{ type: "shinazabu-open", entryId: "e1", lang: "zh", theme: "dark", face: null, faces: [] }, "*"]]);
  p.deliver({ hello: 1 });
  assert.deepEqual(posted.at(-1), [{ type: "shinazabu", msg: { hello: 1 } }, "*"]);
});

test("modpanel: a message from another window is ignored; from the iframe it sends mod_panel_send (capped in size and rate)", async () => {
  const { dom, state, sent, request, host } = await setup();
  const { ModPanel, MAX_PANEL_MSG, MAX_PANEL_RATE } = await import("../renderer/ui/modpanel.js");
  let now = 1000;
  const p = new ModPanel({ host, getState: () => state, request, win: dom.window, onClose() {}, now: () => now });
  p.open("mod:x");
  const frameWin = { postMessage() {} };
  Object.defineProperty(p.iframe, "contentWindow", { get: () => frameWin, configurable: true });
  const msgFrom = (source, data) => dom.window.dispatchEvent(new dom.window.MessageEvent("message", { data, source }));
  sent.length = 0;
  msgFrom({ other: true }, { type: "shinazabu", msg: { a: 1 } });
  msgFrom(null, { type: "shinazabu", msg: { a: 1 } });
  assert.deepEqual(modOps(sent), [], "another window: ignored");
  msgFrom(frameWin, { type: "other", msg: { a: 1 } });
  assert.deepEqual(modOps(sent), [], "not a shinazabu message: ignored");
  msgFrom(frameWin, { type: "shinazabu", msg: { a: 1 } });
  assert.deepEqual(modOps(sent), [["mod_panel_send", { id: "x", msg: { a: 1 } }]]);
  sent.length = 0;
  msgFrom(frameWin, { type: "shinazabu", msg: "z".repeat(MAX_PANEL_MSG) });
  assert.deepEqual(modOps(sent), [], "over 256 KiB of JSON: dropped");
  now = 5000;
  for (let i = 0; i < MAX_PANEL_RATE + 10; i++) msgFrom(frameWin, { type: "shinazabu", msg: i });
  assert.equal(modOps(sent).length, MAX_PANEL_RATE, "at most 50 a second");
  now = 6001;
  msgFrom(frameWin, { type: "shinazabu", msg: "later" });
  assert.equal(modOps(sent).length, MAX_PANEL_RATE + 1, "the next second lets more through");
});

test("modpanel: open again with an entryId sends mod_panel_open with it and keeps one panel; close sends mod_panel_close", async () => {
  const { dom, state, sent, request, host } = await setup();
  globalThis.window = dom.window;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { ModPanel } = await import("../renderer/ui/modpanel.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const closed = [];
  const c = new Conversations({ host, getState: () => state, markdown: createMarkdown(dom.window), request, drafts: { get: () => "", set() {} }, onClose: (a) => closed.push(a) });
  const p = c.open("mod:x");
  assert.ok(p instanceof ModPanel);
  const frame = p.iframe;
  const posted = [];
  Object.defineProperty(frame, "contentWindow", { get: () => ({ postMessage: (d) => posted.push(d) }), configurable: true });
  frame.dispatchEvent(new dom.window.Event("load"));
  assert.equal(c.open("mod:x", { entryId: "e7" }), p, "the same panel");
  assert.equal(c.panels.length, 1);
  assert.equal(p.iframe, frame, "the same iframe");
  assert.deepEqual(modOps(sent), [["mod_panel_open", { id: "x" }], ["mod_panel_open", { id: "x", entryId: "e7" }]]);
  assert.equal(posted.at(-1).type, "shinazabu-open"); assert.equal(posted.at(-1).entryId, "e7", "the page hears the new entry");
  // a disabled or unknown mod opens nothing
  assert.equal(c.open("mod:nope"), null); assert.equal(c.panels.length, 1);
  // a delivered broadcast goes to that mod's panel only
  c.deliverMod("x", { n: 1 }); c.deliverMod("y", { n: 2 });
  assert.deepEqual(posted.at(-1), { type: "shinazabu", msg: { n: 1 } });
  sent.length = 0;
  c.close("mod:x");
  assert.deepEqual(modOps(sent), [["mod_panel_close", { id: "x" }]]);
  assert.deepEqual(closed, ["mod:x"]);
  assert.equal(c.panels.length, 0); assert.equal(host.querySelector("iframe"), null, "the iframe left the page");
  // each opening is a new iframe (never one iframe moved between mods)
  const p2 = c.open("mod:x");
  assert.notEqual(p2.iframe, frame);
  delete globalThis.window;
});

test("modpanel: Cmd+W / Esc / Cmd+←/→ treat it like other drawers", async () => {
  const { dom, state, request, host } = await setup();
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const activated = [];
  const c = new Conversations({ host, getState: () => state, markdown: createMarkdown(dom.window), request, drafts: { get: () => "", set() {} }, onActivate: (a) => activated.push(a) });
  const folded = () => c.panels.filter((p) => p.root.classList.contains("folded")).map((p) => p.address);
  c.open("t1"); c.open("mod:x"); c.open("t2");
  assert.deepEqual(c.addresses, ["t2", "mod:x", "t1"]);
  assert.ok(activated.includes("mod:x"), "the mod panel becomes active like any drawer");
  // Cmd+→ / Cmd+←
  c.cycle(1); assert.equal(c.address, "mod:x");
  assert.equal(dom.window.document.activeElement, c.panels[1].iframe, "focus goes into its page");
  c.cycle(1); assert.equal(c.address, "t1");
  c.cycle(-1); assert.equal(c.address, "mod:x");
  // Esc folds it; its strip shows the icon
  assert.equal(c.fold(), true);
  assert.deepEqual(folded(), ["mod:x"]);
  assert.ok(c.panels[2].root.querySelector(".convo-head img.mod-icon"), "the folded strip keeps its icon");
  c.panels[2].root.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  assert.deepEqual(folded(), [], "a click on the strip opens it again"); assert.equal(c.address, "mod:x");
  // Shift+Cmd+↓ folds all, Cmd+W closes the active one
  c.foldAll(); assert.deepEqual(folded(), ["t2", "t1", "mod:x"]);
  c.open("mod:x");
  c.close();
  assert.deepEqual(c.addresses, ["t2", "t1"]);
  assert.equal(c.switchView("mod:x", "terminal"), null, "a mod panel has no chat / terminal view");
});

test("modpanel: an unread mod joins the reminder strips and returns behind them when read", async () => {
  const { dom, state, request, host } = await setup();
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const c = new Conversations({ host, getState: () => state, markdown: createMarkdown(dom.window), request, drafts: { get: () => "", set() {} } });
  c.open("mod:x"); c.open("t1"); c.open("t2"); c.foldAll(); c.open("t2");
  const mod = state.mods.find((m) => m.id === "x");
  mod.unread = 1; c.update();
  assert.deepEqual(c.addresses, ["t2", "mod:x", "t1"]);
  state.inbox = [{ address: "t1", kind: "done" }]; c.update();
  mod.unread = 0; mod.entries = []; c.update();
  assert.deepEqual(c.addresses, ["t2", "t1", "mod:x"]);
});

test("modpanel: a mod removed from state (or disabled) closes its panel", async () => {
  const { dom, state, sent, request, host } = await setup();
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const c = new Conversations({ host, getState: () => state, markdown: createMarkdown(dom.window), request, drafts: { get: () => "", set() {} } });
  c.open("mod:x"); c.open("mod:y"); c.open("t1");
  state.mods = state.mods.filter((m) => m.id !== "x");
  c.update();
  assert.deepEqual(c.addresses, ["t1", "mod:y"]);
  assert.ok(modOps(sent).some(([op, a]) => op === "mod_panel_close" && a.id === "x"));
  state.mods = [{ ...state.mods[0], enabled: false }];
  c.update();
  assert.deepEqual(c.addresses, ["t1"]);
  // a name or icon change shows at once
  state.mods = [{ id: "x", name: "Fax 2", icon: "icon.png", enabled: true, status: "running", panel: "panel/index.html" }];
  const p = c.open("mod:x");
  state.mods[0].name = "Fax 3"; c.update();
  assert.equal(p.root.querySelector(".convo-name").textContent, "Fax 3");
});

test("modpanel: isModAddress / modIdOf / panelSrc", async () => {
  const { isModAddress, modIdOf, panelSrc } = await import("../renderer/ui/modpanel.js");
  assert.equal(isModAddress("mod:x"), true); assert.equal(isModAddress("t1"), false); assert.equal(isModAddress(null), false);
  assert.equal(modIdOf("mod:fax-1"), "fax-1"); assert.equal(modIdOf("mod:Bad/../x"), null); assert.equal(modIdOf("t1"), null);
  assert.equal(panelSrc({ id: "x", panel: "panel/index.html" }), "shinazabu-mod://x/panel/index.html");
  assert.equal(panelSrc({ id: "x", panel: "panel/a/b.html" }), "shinazabu-mod://x/panel/a/b.html");
  assert.equal(panelSrc({ id: "x" }), null, "no panel");
  assert.equal(panelSrc({ id: "x", panel: null }), null);
  assert.equal(panelSrc({ id: "x", panel: "other/b.html" }), null, "only panel/… is served");
  assert.equal(panelSrc({ id: "x", panel: "panel/../mod.json" }), null);
});

test("modpanel: a mod without a panel opens nothing (no drawer, no mod_panel_open) and says so once on the console", async () => {
  const { dom, state, sent, request, host } = await setup();
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { ModPanel } = await import("../renderer/ui/modpanel.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const logs = [], warn = console.warn;
  console.warn = (...a) => logs.push(a.join(" "));
  try {
    const c = new Conversations({ host, getState: () => state, markdown: createMarkdown(dom.window), request, drafts: { get: () => "", set() {} } });
    assert.equal(c.open("mod:z"), null);
    assert.equal(c.open("mod:z", { entryId: "e1" }), null);
    assert.equal(c.panels.length, 0); assert.equal(host.querySelector("iframe"), null);
    assert.deepEqual(modOps(sent), []);
    assert.equal(logs.filter((l) => l.includes("mod:z")).length, 1, "logged once");
    // a ModPanel asked directly does nothing either
    const p = new ModPanel({ host, getState: () => state, request, win: dom.window, onClose() {} });
    p.open("mod:z");
    assert.equal(p.address, null); assert.equal(p.iframe, null); assert.deepEqual(modOps(sent), []);
  } finally { console.warn = warn; }
});

test("modpanel: mod panels closing during one update don't skip the drawers after them", async () => {
  const { dom, state, request, host } = await setup();
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const c = new Conversations({ host, getState: () => state, markdown: createMarkdown(dom.window), request, drafts: { get: () => "", set() {} } });
  c.open("t1"); c.open("mod:x"); c.open("mod:y");
  assert.deepEqual(c.addresses, ["mod:y", "mod:x", "t1"]);
  const convo = c.panels[2];
  let updates = 0; const orig = convo.update.bind(convo);
  convo.update = () => { updates++; return orig(); };
  state.mods = [];
  c.update();
  assert.deepEqual(c.addresses, ["t1"], "both adjacent mod panels close");
  assert.equal(host.querySelectorAll("iframe").length, 0, "no iframes left");
  assert.equal(updates, 1, "the conversation right after a closing mod panel still got its update");
});

// ---- faces ----------------------------------------------------------------------------------------------------------

const FACED = (faces = ["chat", "list"]) => [{ id: "f", name: "Chat", icon: "icon.png", enabled: true, status: "running", area: null, panel: "panel/index.html", faces }];
/** A ModPanel on mod:f, its iframe given a fake window; loaded: past the iframe's load (now stays as given). */
async function faced({ faces, motion = true, now = 1000 } = {}) {
  const s = await setup({ mods: FACED(faces) });
  const { ModPanel } = await import("../renderer/ui/modpanel.js");
  const clock = { t: now };
  const p = new ModPanel({ host: s.host, getState: () => s.state, request: s.request, win: s.dom.window, onClose() {}, motion: () => motion, now: () => clock.t });
  p.open("mod:f");
  const posted = [];
  const frameWin = { postMessage: (d) => posted.push(d) };
  Object.defineProperty(p.iframe, "contentWindow", { get: () => frameWin, configurable: true });
  const load = () => p.iframe.dispatchEvent(new s.dom.window.Event("load"));
  const fromPage = (data) => s.dom.window.dispatchEvent(new s.dom.window.MessageEvent("message", { data, source: frameWin }));
  const animEnd = () => p.root.dispatchEvent(new s.dom.window.Event("animationend"));
  const faceMsgs = () => posted.filter((d) => d.type === "shinazabu-face");
  const faceOps = () => s.sent.filter(([op]) => op === "mod_panel_face");
  return { ...s, p, clock, posted, load, fromPage, animEnd, faceMsgs, faceOps };
}

test("modpanel faces: opens on the first face; turn(1) / turn(-1) wrap; shinazabu-face posted at mid-turn and mod_panel_face sent once", async () => {
  const h = await faced();
  const { p } = h;
  assert.deepEqual(p.faces, ["chat", "list"]);
  assert.equal(p.face, "chat");
  assert.deepEqual(modOps(h.sent), [["mod_panel_open", { id: "f", face: "chat" }]]);
  h.load();
  assert.deepEqual(h.posted.at(-1), { type: "shinazabu-open", entryId: null, lang: "en", theme: "light", face: "chat", faces: ["chat", "list"] });
  h.clock.t += 1000;   // past the opening
  assert.equal(p.turn(1), true);
  assert.ok(p.root.classList.contains("turn-out"), "the drawer turns edge-on");
  assert.deepEqual(h.faceMsgs(), [], "nothing posted before mid-turn");
  assert.equal(p.face, "chat");
  h.animEnd();
  assert.deepEqual(h.faceMsgs(), [{ type: "shinazabu-face", face: "list", index: 1 }]);
  assert.deepEqual(h.faceOps(), [["mod_panel_face", { id: "f", face: "list", index: 1 }]]);
  assert.equal(p.face, "list");
  assert.ok(p.root.classList.contains("turn-in") && !p.root.classList.contains("turn-out"), "then turns back in");
  h.animEnd();   // the turn-in ends
  assert.equal(h.faceOps().length, 1, "sent once");
  assert.equal(p.turn(1), true, "wraps round");
  h.animEnd();
  assert.equal(p.face, "chat");
  h.animEnd();
  assert.equal(p.turn(-1), true, "wraps backwards");
  h.animEnd(); h.animEnd();
  assert.equal(p.face, "list");
  assert.deepEqual(h.faceMsgs().map((m) => m.face), ["list", "chat", "list"]);
  // reduced motion: at once
  const r = await faced({ motion: false });
  r.load(); r.clock.t += 1000;
  r.p.turn(1);
  assert.ok(!r.p.root.classList.contains("turn-out"));
  assert.deepEqual(r.faceMsgs(), [{ type: "shinazabu-face", face: "list", index: 1 }]);
  assert.deepEqual(r.faceOps(), [["mod_panel_face", { id: "f", face: "list", index: 1 }]]);
  // a panel without faces does not turn
  const { dom, state, request, host } = await setup();
  const { ModPanel } = await import("../renderer/ui/modpanel.js");
  const q = new ModPanel({ host, getState: () => state, request, win: dom.window, onClose() {}, motion: () => true });
  assert.equal(q.turn(1), false, "not open");
  q.open("mod:x");
  assert.deepEqual(q.faces, []); assert.equal(q.face, null);
  assert.equal(q.turn(1), false, "no faces");
});

test("modpanel faces: a page request before the opening ends switches without a turn; later ones turn", async () => {
  const h = await faced();
  h.load();
  h.clock.t += 100;   // within 300 ms of the opening
  h.fromPage({ type: "shinazabu-face", face: "list" });
  assert.ok(!h.p.root.classList.contains("turn-out"), "no turn");
  assert.equal(h.p.face, "list");
  assert.deepEqual(h.faceMsgs(), [{ type: "shinazabu-face", face: "list", index: 1 }]);
  assert.deepEqual(h.faceOps(), [["mod_panel_face", { id: "f", face: "list", index: 1 }]]);
  // unknown face and the current face: nothing sent
  h.fromPage({ type: "shinazabu-face", face: "nope" });
  h.fromPage({ type: "shinazabu-face", face: "list" });
  h.fromPage({ type: "shinazabu-face", face: 3 });
  assert.equal(h.faceMsgs().length, 1); assert.equal(h.faceOps().length, 1);
  // after the window, a request turns the card
  h.clock.t += 1000;
  h.fromPage({ type: "shinazabu-face", face: "chat" });
  assert.ok(h.p.root.classList.contains("turn-out"));
  assert.equal(h.faceMsgs().length, 1, "not yet: at mid-turn");
  h.animEnd();
  assert.deepEqual(h.faceMsgs().at(-1), { type: "shinazabu-face", face: "chat", index: 0 });
  // before the iframe's load, a request is instant whatever the time
  const g = await faced();
  g.clock.t += 5000;
  g.fromPage({ type: "shinazabu-face", face: "list" });
  assert.ok(!g.p.root.classList.contains("turn-out"));
  assert.equal(g.p.face, "list");
  g.load();
  assert.equal(g.posted.at(-1).face, "list", "shinazabu-open carries the face showing");
});

test("modpanel faces: a request during a turn is applied after it, last one wins; close mid-turn posts nothing", async () => {
  const h = await faced({ faces: ["a", "b", "c"] });
  h.load(); h.clock.t += 1000;
  h.p.turn(1);                                         // → b
  h.fromPage({ type: "shinazabu-face", face: "c" });
  h.fromPage({ type: "shinazabu-face", face: "a" });   // the last one wins
  h.animEnd();                                         // mid-turn: b
  assert.deepEqual(h.faceMsgs().map((m) => m.face), ["b"]);
  assert.ok(h.p.root.classList.contains("turn-in"));
  h.animEnd();                                         // the turn ends: the waiting request turns it again
  assert.ok(h.p.root.classList.contains("turn-out"), "a second turn");
  h.animEnd();
  assert.deepEqual(h.faceMsgs().map((m) => m.face), ["b", "a"], "c never shown");
  assert.deepEqual(h.faceOps().map(([, a]) => a.face), ["b", "a"]);
  h.animEnd();
  // turned again while half done: the last requested face wins
  h.p.turn(1);                                         // → b
  h.p.turn(1);                                         // → c, after
  h.animEnd(); h.animEnd(); h.animEnd();
  assert.equal(h.p.face, "c");
  assert.deepEqual(h.faceMsgs().map((m) => m.face), ["b", "a", "b", "c"]);
  h.animEnd();
  // closed mid-turn: nothing reaches the gone page, nothing sent but the close
  h.p.turn(1);
  h.sent.length = 0;
  const before = h.posted.length;
  h.p.close();
  h.animEnd(); h.animEnd();
  await new Promise((r) => setTimeout(r, 400));        // past the fallback timer too
  assert.equal(h.posted.length, before);
  assert.deepEqual(modOps(h.sent), [["mod_panel_close", { id: "f" }]]);
  assert.ok(!h.p.root.classList.contains("turn-out") && !h.p.root.classList.contains("turn-in"));
});

test("modpanel faces: the header button turns to the next face and is hidden without faces; its title says Next face", async () => {
  const h = await faced({ motion: false });
  h.load(); h.clock.t += 1000;
  const btn = h.p.root.querySelector(".convo-head .mod-turn");
  assert.ok(btn, "a turn button in the header");
  assert.equal(btn.hidden, false);
  assert.ok(btn.nextElementSibling === h.p.closeBtn, "beside the close button");
  assert.equal(btn.title, "Next face");
  btn.dispatchEvent(new h.dom.window.MouseEvent("click", { bubbles: true }));
  assert.equal(h.p.face, "list");
  btn.dispatchEvent(new h.dom.window.MouseEvent("click", { bubbles: true }));
  assert.equal(h.p.face, "chat");
  const { dom, state, request, host } = await setup();
  const { ModPanel } = await import("../renderer/ui/modpanel.js");
  const q = new ModPanel({ host, getState: () => state, request, win: dom.window, onClose() {} });
  q.open("mod:x");
  assert.equal(q.root.querySelector(".mod-turn").hidden, true, "no faces: no button");
});

test("modpanel faces: the page's face requests count against the panel rate", async () => {
  const { MAX_PANEL_RATE } = await import("../renderer/ui/modpanel.js");
  const h = await faced({ motion: false });
  h.load();
  h.clock.t = 50_000;
  for (let i = 0; i < MAX_PANEL_RATE; i++) h.fromPage({ type: "shinazabu", msg: i });
  h.fromPage({ type: "shinazabu-face", face: "list" });
  assert.equal(h.p.face, "chat", "over the rate: dropped");
  assert.equal(h.faceOps().length, 0);
  h.clock.t += 1001;
  for (let i = 0; i < MAX_PANEL_RATE - 1; i++) h.fromPage({ type: "shinazabu-face", face: i % 2 ? "chat" : "list" });
  h.fromPage({ type: "shinazabu", msg: "x" });
  h.fromPage({ type: "shinazabu", msg: "dropped" });
  assert.deepEqual(h.sent.filter(([op]) => op === "mod_panel_send").map(([, a]) => a.msg).slice(-1), ["x"], "face requests used up the second");
});

// ---- visible --------------------------------------------------------------------------------------------------------

test("modpanel visible: true when open and unfolded with a focused visible window; folding, blur, hidden document flip it; equal values are not re-sent; close sends false", async () => {
  const h = await faced();
  const { p, dom } = h;
  const doc = dom.window.document;
  let focused = true, vis = "visible";
  doc.hasFocus = () => focused;
  Object.defineProperty(doc, "visibilityState", { get: () => vis, configurable: true });
  const visOps = () => h.sent.filter(([op]) => op === "mod_panel_visible").map(([, a]) => a.visible);
  const visMsgs = () => h.posted.filter((d) => d.type === "shinazabu-visible").map((d) => d.visible);
  p.refreshVisible();
  assert.equal(p.visible, true);
  assert.deepEqual(visOps(), [true]);
  h.load();
  assert.deepEqual(visMsgs(), [true, true], "the change reached the frame, and the page that loads after it hears it again");
  p.refreshVisible(); p.refreshVisible();
  assert.deepEqual(visOps(), [true], "equal values are not re-sent");
  p.root.classList.add("folded"); p.refreshVisible();
  assert.equal(p.visible, false);
  p.root.classList.remove("folded"); p.refreshVisible();
  focused = false; dom.window.dispatchEvent(new dom.window.Event("blur"));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(p.visible, false, "blur");
  focused = true; dom.window.dispatchEvent(new dom.window.Event("focus"));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(p.visible, true, "focus");
  vis = "hidden"; doc.dispatchEvent(new dom.window.Event("visibilitychange"));
  assert.equal(p.visible, false, "hidden document");
  vis = "visible"; doc.dispatchEvent(new dom.window.Event("visibilitychange"));
  assert.deepEqual(visOps(), [true, false, true, false, true, false, true]);
  assert.deepEqual(visMsgs().slice(1, 4), [true, false, true]);
  p.close();
  assert.deepEqual(visOps().slice(-1), [false], "close sends false");
  const ops = h.sent.map(([op]) => op);
  assert.ok(ops.lastIndexOf("mod_panel_visible") < ops.lastIndexOf("mod_panel_close"), "false before close");
  const n = visOps().length;
  p.refreshVisible();
  assert.equal(visOps().length, n, "nothing more once closed");
});

test("modpanel visible: closing a panel that was not visible sends no false", async () => {
  const h = await faced();
  h.dom.window.document.hasFocus = () => false;
  h.p.refreshVisible();
  h.p.close();
  assert.equal(h.sent.filter(([op]) => op === "mod_panel_visible").length, 0);
});

test("modpanel visible: reconnected() re-sends mod_panel_open and then mod_panel_visible with the current value", async () => {
  const h = await faced();
  h.dom.window.document.hasFocus = () => true;
  h.p.refreshVisible();
  h.dom.window.document.hasFocus = () => false;   // blurred while the link was down: that false was lost
  h.sent.length = 0;
  h.p.reconnected();
  assert.deepEqual(h.sent.map(([op, a]) => [op, a.visible]), [["mod_panel_open", undefined], ["mod_panel_visible", false]]);
  h.dom.window.document.hasFocus = () => true;
  h.sent.length = 0;
  h.p.reconnected();
  assert.deepEqual(h.sent.at(-1), ["mod_panel_visible", { id: "f", visible: true }]);
  h.p.refreshVisible();
  assert.equal(h.sent.filter(([op]) => op === "mod_panel_visible").length, 1, "seen follows the resync");
});

// ---- keys: the office asks a focused page before it switches drawers or folds ----------------------------------------

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const settled = (pr) => Promise.race([pr.then((v) => ({ v })), wait(0).then(() => null)]);

test("modpanel askKey: posts shinazabu-key { key, seq }; the page's answer with the same seq decides (other seqs ignored)", async () => {
  const h = await faced();
  h.load();
  const a = h.p.askKey("ArrowLeft");
  const q = h.posted.at(-1);
  assert.equal(q.type, "shinazabu-key"); assert.equal(q.key, "ArrowLeft"); assert.equal(typeof q.seq, "number");
  h.fromPage({ type: "shinazabu-key", seq: q.seq + 1, handled: true });
  assert.equal(await settled(a), null, "another seq: still waiting");
  h.fromPage({ type: "shinazabu-key", seq: q.seq, handled: true });
  assert.deepEqual(await settled(a), { v: true }, "handled");
  const b = h.p.askKey("Escape");
  const q2 = h.posted.at(-1);
  assert.equal(q2.key, "Escape"); assert.notEqual(q2.seq, q.seq, "a new seq each time");
  h.fromPage({ type: "shinazabu-key", seq: q.seq, handled: true });
  assert.equal(await settled(b), null, "the old seq answers nothing");
  h.fromPage({ type: "shinazabu-key", seq: q2.seq, handled: false });
  assert.deepEqual(await settled(b), { v: false }, "not handled");
  // two presses at once: each its own question (a second never answers the first as "not handled")
  const x = h.p.askKey("ArrowLeft"), sx = h.posted.at(-1).seq;
  const y = h.p.askKey("ArrowLeft"), sy = h.posted.at(-1).seq;
  assert.equal(await settled(x), null, "the first still waits");
  h.fromPage({ type: "shinazabu-key", seq: sx, handled: true });
  h.fromPage({ type: "shinazabu-key", seq: sy, handled: false });
  assert.deepEqual([await x, await y], [true, false]);
  const c = h.p.askKey("ArrowRight");
  h.fromPage({ type: "shinazabu-key", seq: h.posted.at(-1).seq, handled: "yes" });
  assert.deepEqual(await settled(c), { v: false }, "only handled: true counts");
  assert.equal(h.sent.some(([op]) => op === "mod_panel_send"), false, "answers never reach the process");
});

test("modpanel askKey: carries shift (false unless asked)", async () => {
  const h = await faced();
  h.load();
  h.p.askKey("ArrowLeft");
  assert.equal(h.posted.at(-1).shift, false);
  h.p.askKey("ArrowRight", true);
  const q = h.posted.at(-1);
  assert.deepEqual([q.type, q.key, q.shift], ["shinazabu-key", "ArrowRight", true]);
});

test("modpanel askKey: no answer within 150 ms → false; a page not loaded → false at once; closing answers false", async () => {
  const s0 = await setup({ mods: FACED() });
  const { ModPanel, KEY_WAIT_MS } = await import("../renderer/ui/modpanel.js");
  assert.equal(KEY_WAIT_MS, 150);
  // a fake clock: timers run only when the test moves it on
  const clock = { t: 0, list: [] };
  const timers = { set: (f, ms) => { const x = { at: clock.t + ms, f }; clock.list.push(x); return x; }, clear: (x) => { clock.list = clock.list.filter((y) => y !== x); } };
  const advance = (ms) => { clock.t += ms; for (const x of clock.list.filter((y) => y.at <= clock.t)) { clock.list = clock.list.filter((y) => y !== x); x.f(); } };
  const p = new ModPanel({ host: s0.host, getState: () => s0.state, request: s0.request, win: s0.dom.window, onClose() {}, timers });
  p.open("mod:f");
  const posted = [];
  Object.defineProperty(p.iframe, "contentWindow", { get: () => ({ postMessage: (d) => posted.push(d) }), configurable: true });
  assert.deepEqual(await settled(p.askKey("ArrowLeft")), { v: false }, "not loaded: false at once");
  assert.equal(posted.some((d) => d.type === "shinazabu-key"), false, "nothing posted to a page not loaded");
  assert.equal(clock.list.length, 0, "no timer for it");
  p.iframe.dispatchEvent(new s0.dom.window.Event("load"));
  const a = p.askKey("ArrowRight");
  assert.equal(clock.list[0]?.at, 150, "a 150 ms timer");
  advance(149);
  assert.equal(await settled(a), null, "still waiting at 149 ms");
  advance(1);
  assert.deepEqual(await settled(a), { v: false }, "false at 150 ms");
  const b = p.askKey("Escape");
  p.close();
  assert.deepEqual(await settled(b), { v: false }, "closing: false at once");
  assert.equal(clock.list.length, 0, "its timer cleared");
});

test("modpanel askKey: answers count against the page's message rate", async () => {
  const { MAX_PANEL_RATE } = await import("../renderer/ui/modpanel.js");
  const h = await faced();
  h.load();
  for (let i = 0; i < MAX_PANEL_RATE; i++) h.fromPage({ type: "shinazabu", msg: i });
  const a = h.p.askKey("ArrowLeft");
  h.fromPage({ type: "shinazabu-key", seq: h.posted.at(-1).seq, handled: true });
  assert.equal(await a, false, "over the rate: the answer is dropped, the time-out decides");
});

test("modpanel focus: the focus going into a page makes its drawer active and tells main; back in the office, main hears false", async () => {
  const { dom, state, request, host } = await setup();
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const told = [];
  const c = new Conversations({ host, getState: () => state, markdown: createMarkdown(dom.window), request, drafts: { get: () => "", set() {} }, onModFocus: (on) => told.push(on), win: dom.window });
  const doc = dom.window.document;
  c.open("mod:x"); c.open("t1");
  const m = c.panels.find((p) => p.address === "mod:x"), t1 = c.panels.find((p) => p.address === "t1");
  t1.input.focus();
  assert.equal(c.address, "t1"); assert.ok(t1.root.classList.contains("active"));
  told.length = 0;
  // a click into the page: the window blurs, and on the next tick the iframe is the active element (the document keeps
  // the focus through it)
  doc.hasFocus = () => true;
  Object.defineProperty(doc, "activeElement", { get: () => m.iframe, configurable: true });
  dom.window.dispatchEvent(new dom.window.Event("blur"));
  await wait(5);
  assert.equal(c.address, "mod:x", "its drawer becomes the active one");
  assert.ok(m.root.classList.contains("active"), "the green frame moves to it");
  assert.equal(t1.root.classList.contains("active"), false);
  assert.deepEqual(told, [true]);
  assert.equal(c.focusedPage(), m, "the page with the focus");
  // the focus back in the office page
  delete doc.activeElement;
  t1.input.blur();   // (jsdom kept it focused under the stubbed activeElement)
  t1.input.focus();
  assert.deepEqual(told, [true, false]);
  assert.equal(c.focusedPage(), null);
  // the page's iframe goes away while it has the focus
  Object.defineProperty(doc, "activeElement", { get: () => m.iframe ?? doc.body, configurable: true });
  dom.window.dispatchEvent(new dom.window.Event("blur"));
  await wait(5);
  assert.deepEqual(told, [true, false, true]);
  c.close("mod:x");
  assert.deepEqual(told, [true, false, true, false], "closed: main hears false");
  delete doc.activeElement;
});

test("modpanel focus: Esc's fold or a click outside taking the focus from a page tells main false", async () => {
  const { dom, state, request, host } = await setup();
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const told = [];
  const c = new Conversations({ host, getState: () => state, markdown: createMarkdown(dom.window), request, drafts: { get: () => "", set() {} }, onModFocus: (on) => told.push(on) });
  const doc = dom.window.document;
  const m = c.open("mod:x");
  m.focusMain();
  assert.equal(doc.activeElement, m.iframe);
  // jsdom cannot blur an iframe; a browser can: the focus goes to the body
  let cur = m.iframe;
  Object.defineProperty(doc, "activeElement", { get: () => cur, configurable: true });
  m.iframe.blur = () => { cur = doc.body; };
  m.focusMain = () => { cur = m.iframe; };
  assert.equal(c.focusedPage(), m);
  told.length = 0;
  c.pageFocus();
  assert.deepEqual(told, [true]);
  c.pointerDown(doc.getElementById("scene"));
  assert.notEqual(doc.activeElement, m.iframe);
  assert.deepEqual(told, [true, false], "a click outside");
  m.focusMain(); c.pageFocus();
  assert.equal(c.fold(), true);
  assert.deepEqual(told, [true, false, true, false], "Esc folded the last open drawer");
  delete doc.activeElement;
});

// a Conversations with a loaded mod page whose answers the test gives (fromPage), and a conversation drawer beside it
async function keyed() {
  const { dom, state, request, host } = await setup();
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const told = [];
  const c = new Conversations({ host, getState: () => state, markdown: createMarkdown(dom.window), request, drafts: { get: () => "", set() {} }, onModFocus: (on) => told.push(on), win: dom.window });
  const doc = dom.window.document;
  c.open("t1"); const m = c.open("mod:x");
  const posted = [], frameWin = { postMessage: (d) => posted.push(d) };
  Object.defineProperty(m.iframe, "contentWindow", { get: () => frameWin, configurable: true });
  m.iframe.dispatchEvent(new dom.window.Event("load"));
  let cur = m.iframe;   // where the focus is (jsdom cannot blur an iframe)
  Object.defineProperty(doc, "activeElement", { get: () => cur, configurable: true });
  m.iframe.blur = () => { cur = doc.body; };
  const t1 = c.panels.find((p) => p.address === "t1");
  t1.focusMain = () => { cur = t1.input; };
  c.pageFocus();
  const fromPage = (data) => dom.window.dispatchEvent(new dom.window.MessageEvent("message", { data, source: frameWin }));
  const answer = (handled) => fromPage({ type: "shinazabu-key", seq: posted.filter((d) => d.type === "shinazabu-key").at(-1).seq, handled });
  const folded = () => c.panels.filter((p) => p.root.classList.contains("folded")).map((p) => p.address);
  return { dom, doc, c, m, t1, told, answer, folded, posted, setFocus: (el) => { cur = el; } };
}

test("modpanel focus: the focus back from a page to the office page's body (a click on a drawer's text) tells main false on the window's focus", async () => {
  const h = await keyed();
  assert.deepEqual(h.told, [true]);
  h.dom.window.dispatchEvent(new h.dom.window.Event("focus"));
  assert.deepEqual(h.told, [true], "the page still has the focus: nothing");
  h.setFocus(h.doc.body);   // no focusin: the body takes no focus event
  h.dom.window.dispatchEvent(new h.dom.window.Event("focus"));
  assert.deepEqual(h.told, [true, false]);
  assert.equal(h.c.page, null);
});

test("modpanel modKey: the page is asked; handled → nothing; not handled → Esc reaches office / Cmd+←/→ cycles", async () => {
  const h = await keyed();
  let office = 0;
  const opts = { office: () => office++ };
  let r = h.c.modKey("Escape", opts); h.answer(true);
  assert.equal(await r, "page"); assert.deepEqual(h.folded(), []);
  r = h.c.modKey("Escape", opts); h.answer(false);
  assert.equal(await r, "office"); assert.deepEqual(h.folded(), [], "Esc leaves the page drawer expanded");
  assert.equal(h.c.address, "mod:x");
  h.c.open("mod:x"); h.setFocus(h.m.iframe); h.c.pageFocus();
  r = h.c.modKey("ArrowRight", opts); h.answer(false);
  assert.equal(await r, "drawers"); assert.equal(h.c.address, "t1", "Cmd+→ went to the next drawer");
  h.setFocus(h.m.iframe); h.c.pageFocus();
  r = h.c.modKey("ArrowLeft", { ...opts, blocked: () => true }); h.answer(false);
  assert.equal(await r, "stale", "a form open: nothing"); assert.equal(h.c.address, "mod:x");
  assert.equal(office, 1, "unhandled Esc reaches office once");
});

test("modpanel modKey: with shift the page is asked with shift; not handled → the drawer moves left / right", async () => {
  const h = await keyed();
  assert.deepEqual(h.c.addresses, ["mod:x", "t1"]);
  let r = h.c.modKey("ArrowRight", { shift: true, office() {} });
  assert.deepEqual([h.posted.at(-1).key, h.posted.at(-1).shift], ["ArrowRight", true], "asked with shift");
  h.answer(true);
  assert.equal(await r, "page"); assert.deepEqual(h.c.addresses, ["mod:x", "t1"], "handled: nothing moves");
  r = h.c.modKey("ArrowRight", { shift: true, office() {} });
  h.answer(false);
  assert.equal(await r, "drawers"); assert.deepEqual(h.c.addresses, ["t1", "mod:x"], "moved right");
  assert.equal(h.c.address, "mod:x", "still the active one");
  r = h.c.modKey("ArrowLeft", { shift: true, office() {}, blocked: () => true }); h.answer(false);
  assert.equal(await r, "stale"); assert.deepEqual(h.c.addresses, ["t1", "mod:x"], "a form open: nothing");
  r = h.c.modKey("ArrowLeft", { shift: true, office() {} }); h.answer(false);
  assert.equal(await r, "drawers"); assert.deepEqual(h.c.addresses, ["mod:x", "t1"]);
});

test("modpanel modKey: no page has the focus after all → the office's own key handling, never a bare fold; main hears false", async () => {
  const h = await keyed();
  const { modKeyEvent, escCloses, drawerSwitch } = await import("../renderer/ui/keys.js");
  h.setFocus(h.doc.body);   // the focus went to the body and main still thinks a page has it
  const seen = [];
  assert.equal(await h.c.modKey("Escape", { office: () => seen.push("Escape") }), "office");
  assert.deepEqual(seen, ["Escape"]); assert.deepEqual(h.folded(), [], "nothing folded by modKey itself");
  assert.deepEqual(h.told, [true, false], "main hears false");
  // the event the office handlers get: Esc plain (escCloses), the arrows with Cmd on the Mac / Alt elsewhere (drawerSwitch)
  const body = h.doc.body;
  assert.equal(escCloses(modKeyEvent("Escape", body, true)), true);
  assert.equal(drawerSwitch(modKeyEvent("ArrowLeft", body, true), body, true), -1);
  assert.equal(drawerSwitch(modKeyEvent("ArrowRight", body, false), body, false), 1);
  assert.equal(modKeyEvent("ArrowRight", body, true).target, body);
  const { drawerMove } = await import("../renderer/ui/keys.js");
  assert.equal(modKeyEvent("ArrowLeft", body, true).shiftKey, false);
  assert.equal(drawerMove(modKeyEvent("ArrowLeft", body, true, true), body, true), -1, "with shift: Shift+Cmd+←");
  assert.equal(drawerMove(modKeyEvent("ArrowRight", body, false, true), body, false), 1, "Shift+Alt+→ off the Mac");
  assert.equal(drawerSwitch(modKeyEvent("ArrowRight", body, true, true), body, true), 0, "and no switch");
});

test("modpanel modKey: the drawer closed or another became active while the page was asked → nothing more happens", async () => {
  const h = await keyed();
  const r = h.c.modKey("Escape", { office() {} });
  h.c.close("mod:x");   // Cmd+W during the wait: the teardown answers false
  assert.equal(await r, "stale");
  assert.deepEqual(h.folded(), [], "the next drawer is not folded too"); assert.equal(h.c.address, "t1");
  const h2 = await keyed();
  const r2 = h2.c.modKey("ArrowLeft", { office() {} });
  h2.c.open("t1");   // another drawer became the active one
  h2.answer(false);
  assert.equal(await r2, "stale"); assert.equal(h2.c.address, "t1");
});

test("modpanel focus: the window losing the OS focus with the iframe still the active element reports no page focus", async () => {
  const { dom, state, request, host } = await setup();
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const told = [];
  const c = new Conversations({ host, getState: () => state, markdown: createMarkdown(dom.window), request, drafts: { get: () => "", set() {} }, onModFocus: (on) => told.push(on), win: dom.window });
  const doc = dom.window.document;
  c.open("mod:x"); c.open("t1");
  const m = c.panels.find((p) => p.address === "mod:x"), t1 = c.panels.find((p) => p.address === "t1");
  t1.input.focus();
  told.length = 0;
  Object.defineProperty(doc, "activeElement", { get: () => m.iframe, configurable: true });
  doc.hasFocus = () => false;   // another app took the focus: the iframe stays the active element
  dom.window.dispatchEvent(new dom.window.Event("blur"));
  await wait(5);
  assert.deepEqual(told, [], "main is not told: it forgot the flag on that blur");
  assert.equal(c.address, "t1", "no drawer activated by the OS blur");
  doc.hasFocus = () => true;    // the focus moving into the page: the document still has it (through its iframe)
  dom.window.dispatchEvent(new dom.window.Event("blur"));
  await wait(5);
  assert.deepEqual(told, [true]);
  assert.equal(c.address, "mod:x");
  delete doc.activeElement;
});

test("modpanel focus: the drawer whose page has the focus carries page-focus (the green frame); it goes when the page loses it", async () => {
  const h = await keyed();
  assert.ok(h.m.root.classList.contains("page-focus"), "the page has the focus");
  assert.equal(h.t1.root.classList.contains("page-focus"), false);
  h.setFocus(h.doc.body);
  h.dom.window.dispatchEvent(new h.dom.window.Event("focus"));
  assert.equal(h.m.root.classList.contains("page-focus"), false, "back in the office page");
  h.setFocus(h.m.iframe); h.c.pageFocus();
  assert.ok(h.m.root.classList.contains("page-focus"));
  h.c.cycle(-1);   // another drawer becomes active
  assert.equal(h.c.address, "t1");
  assert.equal(h.m.root.classList.contains("page-focus"), false, "another drawer activated");
  h.c.open("mod:x"); h.setFocus(h.m.iframe); h.c.pageFocus();
  assert.ok(h.m.root.classList.contains("page-focus"));
  h.setFocus(h.t1.input);
  h.doc.dispatchEvent(new h.dom.window.FocusEvent("focusin"));
  assert.equal(h.m.root.classList.contains("page-focus"), false, "focusin in the office page");
});

test("styles: .convo.active.page-focus shares every rule of the focused frame (.convo.active:focus-within)", async () => {
  const { readFile } = await import("node:fs/promises");
  const css = await readFile(new URL("../renderer/ui/styles.css", import.meta.url), "utf8");
  const rules = [...css.matchAll(/([^{}]*\.convo\.active:focus-within[^{}]*)\{/g)].map((m) => m[1]);
  assert.ok(rules.length > 0);
  for (const sel of rules) assert.match(sel, /\.convo\.active\.page-focus/, sel.trim());
});

test("modpanel focus: a click on the header (not a button) gives the page the focus; a button keeps its own", async () => {
  const h = await faced();
  const { p } = h;
  let focused = 0;
  p.iframe.focus = () => { focused++; };
  const head = p.root.querySelector(".convo-head") ?? p.root.firstElementChild;
  head.dispatchEvent(new h.dom.window.MouseEvent("click", { bubbles: true }));
  assert.equal(focused, 1, "the title: the page takes the focus");
  p.turnBtn.dispatchEvent(new h.dom.window.MouseEvent("click", { bubbles: true }));
  assert.equal(focused, 1, "the turn button: no focus moved");
});
