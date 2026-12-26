// Welcome tour: coach marks — the bubble for each step (pure) and the overlay over the office (jsdom).
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { setLang } from "../renderer/i18n.js";
import { WELCOME } from "../renderer/fakeworld.js";
import { STEPS, PAGES } from "../renderer/tour/script.js";
import { bubbleFor } from "../renderer/tour/bubbles.js";
import { CoachMarks, makeLocate, clearOf } from "../renderer/ui/tour.js";
import { Dock } from "../renderer/ui/dock.js";

setLang("en");
const OWN = "tf2", OWN_ROOM = "sp-new1", SHELL = "ts101";
const UI = { formOpen: null, hireRoom: null, radialRoom: null, drawer: null, inboxOpen: false, dockList: false, app: null, folder: "" };
const ctx = (ui = {}, more = {}) => ({ own: OWN, shell: SHELL, ownRoom: OWN_ROOM, stray: null, web: false,
  roomNames: { [OWN_ROOM]: "my_office", [WELCOME.blogRoom]: "blog", [WELCOME.apiRoom]: "api-server" }, ...more, ui: { ...UI, ...ui } });
const CJK = /[\u3400-\u9fff]/;

function dom() {
  const d = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
  Object.defineProperty(d.window, "innerWidth", { value: 1200 }); Object.defineProperty(d.window, "innerHeight", { value: 800 });
  return d.window.document;
}
function coach({ rect = null, ...cbs } = {}) {
  const doc = dom(), calls = { next: 0, skip: 0, end: 0 };
  const c = new CoachMarks({ host: doc.body, locate: () => rect, raf: () => 0, caf: () => {},
    onNext: () => calls.next++, onSkip: () => calls.skip++, onEnd: () => calls.end++, ...cbs });
  return { doc, c, calls };
}

// ---- bubbles (pure) ----
test("every step and page has a bubble, in English with an English UI", () => {
  for (const step of STEPS) for (let page = 0; page < (PAGES[step] ?? 1); page++) {
    for (const web of [false, true]) {
      const b = bubbleFor({ step, page }, ctx({}, { web }));
      assert.ok(b && b.target && b.text, `${step}/${page}`);
      const copy = step === "welcome" && page === 0 ? b.text.replace("東京都港区新麻布一丁目 1-1", "") : b.text;
      assert.ok(!CJK.test(copy) && !CJK.test(b.back ?? "") && !CJK.test(b.next ?? "") && !CJK.test(b.end ?? ""), `${step}/${page}: ${b.text}`);
    }
  }
  // the pages that read and go on have Next; the last one ends
  assert.equal(bubbleFor({ step: "welcome", page: 0 }, ctx()).next, "Next");
  assert.equal(bubbleFor({ step: "done", page: 0 }, ctx()).next, undefined);
  assert.equal(bubbleFor({ step: "message", page: 0 }, ctx()).next, undefined);
  assert.deepEqual(bubbleFor({ step: "end", page: 0 }, ctx()).target, { center: true });
  // the intro pages are "intro"; everything after is "hands-on" and never has Next
  for (const step of STEPS) for (let page = 0; page < (PAGES[step] ?? 1); page++) {
    const b = bubbleFor({ step, page }, ctx());
    assert.equal(b.mode, step === "welcome" ? "intro" : "hands-on", `${step}/${page}`);
    if (step !== "welcome") assert.equal(b.next, undefined, `${step}/${page}`);
  }
});

test("welcome pages: a greeting, then the floor tab, blog's sign, its agent, its terminal (the robot) and the dock", () => {
  const targets = [0, 1, 2, 3, 4, 5].map((page) => bubbleFor({ step: "welcome", page }, ctx()).target);
  assert.deepEqual(targets, [{ center: true }, { dom: ".floor-tab.on" }, { sign: WELCOME.blogRoom }, { person: WELCOME.blogAgent }, { person: WELCOME.blogShell }, { dom: ".dock" }]);
  const greeting = () => bubbleFor({ step: "welcome", page: 0 }, ctx()).text;
  assert.equal(greeting(), "Welcome to Shin Azabu\nYour personal office at 東京都港区新麻布一丁目 1-1");
  setLang("zh");
  try { assert.equal(greeting(), "欢迎来到 Shin Azabu\n你的专属办公室位于東京都港区新麻布一丁目 1-1"); }
  finally { setLang("en"); }
  const term = bubbleFor({ step: "welcome", page: 4 }, ctx()).text;
  assert.match(term, /terminal/); assert.match(term, /little white robot/);
  assert.match(term, /open one yourself later/);
});

test("welcome pages ask for nothing the intro's mask blocks: no click, no turning or zooming the view (en and zh)", () => {
  for (const lang of ["en", "zh"]) {
    setLang(lang);
    for (let page = 0; page < PAGES.welcome; page++) {
      const b = bubbleFor({ step: "welcome", page }, ctx());
      for (const line of [b.text, b.back].filter(Boolean)) {
        assert.doesNotMatch(line, /click|turn the view|zoom|点它|点一下|转一下|缩小|视角/i, `${lang} page ${page}: ${line}`);
      }
    }
  }
  setLang("en");
  assert.match(bubbleFor({ step: "welcome", page: 3 }, ctx()).back, /on its way back to its desk/);
});

// every ui state the bubbles branch on, to scan every text they can show
const VARIANTS = [{}, { dockList: true }, { formOpen: "new", folder: "" }, { formOpen: "new", folder: "x", app: "shell" }, { formOpen: "new", folder: "x", app: "akemi" },
  { drawer: { address: OWN, view: "chat" } }, { drawer: { address: OWN, view: "terminal" } }, { drawer: { address: WELCOME.colleague, view: "chat" } },
  { radialRoom: WELCOME.blogRoom }, { radialRoom: OWN_ROOM }, { formOpen: "hire", hireRoom: WELCOME.apiRoom, app: "shell" },
  { formOpen: "hire", hireRoom: OWN_ROOM, app: "akemi" }, { formOpen: "hire", hireRoom: OWN_ROOM, app: "shell" }, { inboxOpen: true },
  { drawer: { address: OWN, view: "chat" }, folded: [OWN] }, { drawer: { address: WELCOME.colleague, view: "chat" }, folded: [WELCOME.colleague] },
  { folded: [OWN, WELCOME.colleague, SHELL] }];
const everyBubble = function* () {
  for (const step of STEPS) for (let page = 0; page < (PAGES[step] ?? 1); page++) for (const ui of VARIANTS) for (const web of [false, true])
    for (const stray of [null, { room: WELCOME.blogRoom, address: "ts103" }]) yield [`${step}/${page}`, bubbleFor({ step, page }, ctx(ui, { web, stray }))];
};

test("no text mentions a desk without a chair", () => {
  for (const lang of ["en", "zh"]) {
    setLang(lang);
    for (const [at, b] of everyBubble()) {
      const all = [b.text, b.back, b.next, b.end, ...(b.checklist ?? []).map((c) => c.label)].filter(Boolean).join(" | ");
      assert.doesNotMatch(all, /without a chair|没有椅子|desk without|terminal's computer|终端的电脑/i, `${lang} ${at}`);
    }
  }
  setLang("en");
});

test("find text mentions Space; off-screen it says to zoom out", () => {
  const b = bubbleFor({ step: "find", page: 0 }, ctx());
  assert.match(b.text, /hold Space/i);
  assert.match(b.back, /zoom out/i);
  setLang("zh");
  assert.match(bubbleFor({ step: "find", page: 0 }, ctx()).text, /空格/);
  setLang("en");
});

test("camera step: a checklist of rotate, pan and zoom that ticks from ctx.camera", () => {
  const b = bubbleFor({ step: "camera", page: 0 }, ctx({}, { camera: { rotate: true, pan: false, zoom: true } }));
  assert.equal(b.mode, "hands-on");
  assert.equal(b.checklist.length, 3);
  assert.deepEqual(b.checklist.map((c) => c.done), [true, false, true]);
  const [rot, pan, zoom] = b.checklist.map((c) => c.label);
  assert.match(rot, /drag/i); assert.match(pan, /right-drag/i); assert.match(pan, /two-finger/i); assert.match(zoom, /scroll/i); assert.match(zoom, /pinch/i);
  assert.deepEqual(bubbleFor({ step: "camera", page: 0 }, ctx()).checklist.map((c) => c.done), [false, false, false]);
});

test("folded drawer retargets to the strip", () => {
  const strip = (a) => ({ dom: `.convo.folded[data-address="${a}"]` });
  const cases = [
    ["message", { drawer: { address: OWN, view: "chat" }, folded: [OWN] }, OWN],
    ["find", { drawer: { address: WELCOME.colleague, view: "chat" }, folded: [WELCOME.colleague] }, WELCOME.colleague],
    ["ask", { drawer: { address: WELCOME.colleague, view: "chat" }, folded: [WELCOME.colleague] }, WELCOME.colleague],
    ["terminal", { drawer: { address: OWN, view: "chat" }, folded: [OWN] }, OWN],
    ["terminal", { drawer: { address: OWN, view: "terminal" }, folded: [OWN] }, OWN],
    ["dev", { folded: [SHELL] }, SHELL],
  ];
  for (const [step, ui, a] of cases) {
    const b = bubbleFor({ step, page: 0 }, ctx(ui));
    assert.deepEqual(b.target, strip(a), step);
    assert.match(b.text, /click the folded strip to open it/i, step);
  }
  // a folded drawer that is not the active one (folded for lack of room, or another drawer opened): still the strip
  const inactive = [
    ["message", { folded: [OWN] }, OWN],
    ["message", { drawer: { address: WELCOME.colleague, view: "chat" }, folded: [OWN] }, OWN],
    ["find", { folded: [WELCOME.colleague] }, WELCOME.colleague],
    ["find", { drawer: { address: OWN, view: "chat" }, folded: [WELCOME.colleague] }, WELCOME.colleague],
    ["ask", { folded: [WELCOME.colleague] }, WELCOME.colleague],
    ["terminal", { folded: [OWN] }, OWN],
    ["terminal", { drawer: { address: WELCOME.colleague, view: "chat" }, folded: [OWN] }, OWN],
    ["dev", { drawer: { address: OWN, view: "chat" }, folded: [SHELL] }, SHELL],
  ];
  for (const [step, ui, a] of inactive) {
    const b = bubbleFor({ step, page: 0 }, ctx(ui));
    assert.deepEqual(b.target, strip(a), `${step} inactive`);
    assert.match(b.text, /click the folded strip to open it/i, `${step} inactive`);
  }
  // another drawer folded changes nothing
  assert.deepEqual(bubbleFor({ step: "message", page: 0 }, ctx({ drawer: { address: OWN, view: "chat" }, folded: [WELCOME.colleague] })).target,
    { dom: `.convo:not(.term-drawer)[data-address="${OWN}"] .convo-text` });
});

test("dev's back line calls the terminal the little white robot", () => {
  assert.match(bubbleFor({ step: "dev", page: 0 }, ctx()).back, /little white robot/);
});

test("close points at the drawer's × and says × only hides it, the agent keeps working; tidy says it again, shorter", () => {
  const b = bubbleFor({ step: "close", page: 0 }, ctx({ drawer: { address: OWN, view: "chat" } }));
  assert.equal(b.mode, "hands-on");
  assert.deepEqual(b.target, { dom: ".convo:not([hidden]) .convo-x" });
  assert.match(b.text, /×/); assert.match(b.text, /only hides/); assert.match(b.text, /keeps working/);
  const tidy = bubbleFor({ step: "tidy", page: 0 }, ctx());
  assert.deepEqual(tidy.target, { dom: ".convo:not([hidden]) .convo-x" });
  assert.equal(tidy.text, "Close the panels again with ×.");
  setLang("zh");
  assert.match(bubbleFor({ step: "close", page: 0 }, ctx()).text, /×/);
  assert.match(bubbleFor({ step: "close", page: 0 }, ctx()).text, /还在干活/);
  setLang("en");
});

test("done: the inbox button, then own's inbox row; it finished while you weren't looking", () => {
  const closed = bubbleFor({ step: "done", page: 0 }, ctx());
  assert.deepEqual(closed.target, { dom: ".inbox-btn" });
  assert.deepEqual(closed.also, { person: OWN });
  assert.match(closed.text, /while you weren't looking/);
  const open = bubbleFor({ step: "done", page: 0 }, ctx({ inboxOpen: true }));
  assert.deepEqual(open.target, { dom: `.inbox-item[data-address="${OWN}"]` });
  assert.match(open.text, /while you weren't looking/);
});

test("space step: Spaces button, then New space, then folder, Akemi Code and submit in the form", () => {
  const at = (ui) => bubbleFor({ step: "space", page: 0 }, ctx(ui)).target;
  assert.deepEqual(at({}), { dom: ".dock-spaces" });
  assert.deepEqual(at({ dockList: true }), { dom: ".dock-add" });
  assert.deepEqual(at({ formOpen: "new", folder: "" }), { dom: ".dlg-new .dlg-folder" });
  assert.deepEqual(at({ formOpen: "new", folder: "~/workspace/my_office", app: "shell" }), { dom: '.dlg-new .dlg-seg-btn[data-value="akemi"]' });
  const b = bubbleFor({ step: "space", page: 0 }, ctx({ formOpen: "new", folder: "~/workspace/my_office", app: "akemi" }));
  assert.deepEqual(b.target, { dom: ".dlg-new .dlg-submit" });
  assert.deepEqual(b.also, { dom: '.dlg-new .dlg-seg-btn[data-value="akemi"]' });
});

test("message, find, ask, terminal follow the open drawer", () => {
  const at = (step, ui) => bubbleFor({ step, page: 0 }, ctx(ui));
  assert.deepEqual(at("message", {}).target, { person: OWN });
  assert.deepEqual(at("message", { drawer: { address: OWN, view: "chat" } }).target, { dom: `.convo:not(.term-drawer)[data-address="${OWN}"] .convo-text` });
  const find = at("find", {});
  assert.deepEqual(find.target, { person: WELCOME.colleague });
  assert.match(find.text, /Fix login timeout/);
  assert.match(find.text, /computer/); assert.match(find.text, /sign/);
  assert.deepEqual(at("find", { drawer: { address: WELCOME.colleague, view: "chat" } }).target, { dom: `.convo:not(.term-drawer)[data-address="${WELCOME.colleague}"] .convo-text` });
  assert.deepEqual(at("ask", { drawer: { address: WELCOME.colleague, view: "chat" } }).target, { dom: `.convo:not(.term-drawer)[data-address="${WELCOME.colleague}"] .ap-buttons` });
  assert.deepEqual(at("terminal", {}).target, { person: OWN });
  {
  const b = at("terminal", { drawer: { address: OWN, view: "chat" } });
  // the chat's own "Switch to terminal" button under the question, and the header's switch as well
  assert.deepEqual(b.target, { dom: `.convo:not(.term-drawer)[data-address="${OWN}"] .ap-to-term` });
  assert.deepEqual(b.also, { dom: `.convo:not(.term-drawer)[data-address="${OWN}"] .convo-switch` });
  }
  assert.deepEqual(at("terminal", { drawer: { address: OWN, view: "terminal" } }).target, { dom: `.term-drawer[data-address="${OWN}"]` });
  assert.deepEqual(at("dev", {}).target, { dom: `.term-drawer[data-address="${SHELL}"]` });
});

test("shell step: always my_office's sign, then its Hire slice, then Shell and submit", () => {
  const at = (ui) => bubbleFor({ step: "shell", page: 0 }, ctx(ui));
  const first = at({});
  assert.deepEqual(first.target, { sign: OWN_ROOM });
  assert.match(first.text, /my_office/);
  assert.deepEqual(at({ radialRoom: OWN_ROOM }).target, { dom: '.radial-slice[data-slice="hire"]' });
  assert.deepEqual(at({ formOpen: "hire", hireRoom: OWN_ROOM, app: "akemi" }).target, { dom: '.dlg-hire .dlg-seg-btn[data-value="shell"]' });
  assert.deepEqual(at({ formOpen: "hire", hireRoom: OWN_ROOM, app: "shell" }).target, { dom: ".dlg-hire .dlg-submit" });
});

test("shell step: radial on another room retargets to my_office's sign", () => {
  const b = bubbleFor({ step: "shell", page: 0 }, ctx({ radialRoom: WELCOME.blogRoom }));
  assert.deepEqual(b.target, { dom: ".radial-face" });
  assert.deepEqual(b.also, { sign: OWN_ROOM });
  assert.match(b.text, /blog/); assert.match(b.text, /my_office/);
});

test("shell step: hire form for another room says wrong space", () => {
  const b = bubbleFor({ step: "shell", page: 0 }, ctx({ formOpen: "hire", hireRoom: WELCOME.apiRoom, app: "shell" }));
  assert.deepEqual(b.target, { dom: ".dlg-hire .dlg-x" });
  assert.deepEqual(b.also, { sign: OWN_ROOM });
  assert.match(b.text, /api-server/); assert.match(b.text, /wrong space/i);
});

test("shell step: after a stray shell the bubble names it and points at my_office's sign", () => {
  const b = bubbleFor({ step: "shell", page: 0 }, ctx({}, { stray: { room: WELCOME.blogRoom, address: "ts103" } }));
  assert.deepEqual(b.target, { sign: OWN_ROOM });
  assert.match(b.text, /blog/); assert.match(b.text, /my_office/);
});

test("the end button label differs for web and app", () => {
  const app = bubbleFor({ step: "end", page: 0 }, ctx({}, { web: false }));
  const web = bubbleFor({ step: "end", page: 0 }, ctx({}, { web: true }));
  assert.equal(app.end, "Enter your office");
  assert.equal(web.end, "Get Shin Azabu");
  setLang("zh");
  assert.equal(bubbleFor({ step: "end", page: 0 }, ctx({}, { web: false })).end, "进入你的办公室");
  assert.equal(bubbleFor({ step: "end", page: 0 }, ctx({}, { web: true })).end, "Get Shin Azabu");
  setLang("en");
});

// ---- the overlay (jsdom) ----
test("skip is shown on every step but the end, whose end button is its only action (app and web)", () => {
  const { doc, c, calls } = coach({ rect: { left: 100, top: 100, width: 50, height: 40, right: 150, bottom: 140 } });
  for (const step of STEPS.filter((s) => s !== "end")) {
    c.show(bubbleFor({ step, page: 0 }, ctx()));
    const skip = doc.querySelector(".coach-bubble .coach-skip");
    assert.ok(skip && !skip.hidden, step);
  }
  doc.querySelector(".coach-skip").click();
  assert.equal(calls.skip, 1);
  for (const web of [false, true]) {
    c.show(bubbleFor({ step: "end", page: 0 }, ctx({}, { web })));
    assert.equal(doc.querySelector(".coach-skip").hidden, true, `end, web ${web}`);
    assert.equal(doc.querySelector(".coach-end").hidden, false, `end, web ${web}`);
  }
  c.show(bubbleFor({ step: "camera", page: 0 }, ctx()));
  assert.equal(doc.querySelector(".coach-skip").hidden, false, "back after the end bubble");
});

test("bubble retargets when its target disappears", () => {
  let rect = { left: 100, top: 100, width: 50, height: 40, right: 150, bottom: 140 };
  const { doc, c } = coach({ locate: () => rect });
  c.show(bubbleFor({ step: "welcome", page: 2 }, ctx()));
  const bubble = doc.querySelector(".coach-bubble"), hole = doc.querySelector(".coach-hole");
  assert.equal(bubble.classList.contains("centered"), false);
  assert.equal(hole.hidden, false);
  assert.equal(hole.style.left, "94px");
  assert.equal(doc.querySelector(".coach-back").hidden, true);
  rect = null;
  c.update();
  assert.equal(bubble.classList.contains("centered"), true);
  assert.equal(hole.hidden, true);
  const back = doc.querySelector(".coach-back");
  assert.equal(back.hidden, false);
  assert.equal(back.textContent, bubbleFor({ step: "welcome", page: 2 }, ctx()).back);
});

test("next calls onNext; end calls onEnd; the overlay never takes focus", () => {
  const { doc, c, calls } = coach({ rect: { left: 100, top: 100, width: 50, height: 40, right: 150, bottom: 140 } });
  c.show(bubbleFor({ step: "welcome", page: 0 }, ctx()));
  const next = doc.querySelector(".coach-next");
  assert.equal(next.hidden, false);
  assert.equal(next.tabIndex, -1);
  next.click();
  assert.equal(calls.next, 1);
  c.show(bubbleFor({ step: "message", page: 0 }, ctx()));
  assert.equal(doc.querySelector(".coach-next").hidden, true);
  c.show(bubbleFor({ step: "end", page: 0 }, ctx({}, { web: true })));
  const end = doc.querySelector(".coach-end");
  assert.equal(end.textContent, "Get Shin Azabu");
  end.click();
  assert.equal(calls.end, 1);
  for (const b of doc.querySelectorAll(".coach button")) assert.equal(b.tabIndex, -1);
  c.hide();
  assert.equal(doc.querySelector(".coach").hidden, true);
});

test("a second highlight rings `also`", () => {
  const rects = { ".radial-face": { left: 300, top: 300, width: 100, height: 100, right: 400, bottom: 400 }, sign: { left: 10, top: 20, width: 30, height: 30, right: 40, bottom: 50 } };
  const { doc, c } = coach({ locate: (t) => (t.dom ? rects[t.dom] : rects.sign) });
  c.show(bubbleFor({ step: "shell", page: 0 }, ctx({ radialRoom: WELCOME.blogRoom })));
  const ring = doc.querySelector(".coach-ring.coach-also");
  assert.equal(ring.hidden, false);
  assert.equal(ring.style.left, "4px");
  c.show(bubbleFor({ step: "shell", page: 0 }, ctx()));
  assert.equal(ring.hidden, true);
});

const RECT = { left: 100, top: 100, width: 50, height: 40, right: 150, bottom: 140 };
function heard(doc) {
  const got = [];
  for (const type of ["pointerdown", "mousedown", "click", "wheel", "contextmenu", "keydown"]) {
    doc.addEventListener(type, () => got.push(type));
    doc.defaultView.addEventListener(type, () => got.push(`w:${type}`));
  }
  return got;
}

test("intro mask blocks pointer and key events", () => {
  const { doc, c, calls } = coach({ rect: RECT });
  const win = doc.defaultView;
  c.show(bubbleFor({ step: "welcome", page: 2 }, ctx()));
  const mask = doc.querySelector(".coach-mask");
  assert.ok(mask, "intro has a mask");
  assert.equal(mask.style.pointerEvents, "auto");
  const got = heard(doc);
  for (const E of [["pointerdown", win.MouseEvent], ["mousedown", win.MouseEvent], ["click", win.MouseEvent], ["wheel", win.WheelEvent], ["contextmenu", win.MouseEvent]]) {
    const ev = new E[1](E[0], { bubbles: true, cancelable: true });
    mask.dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, true, E[0]);
  }
  const key = new win.KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true });
  doc.body.dispatchEvent(key);
  assert.equal(key.defaultPrevented, true);
  assert.deepEqual(got, []);
  // the card's own buttons still work, by click and by key
  const next = doc.querySelector(".coach-next");
  next.click();
  assert.equal(calls.next, 1);
  const enter = new win.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  next.dispatchEvent(enter);
  assert.equal(enter.defaultPrevented, false);
  // the greeting (no target) is masked too
  c.show(bubbleFor({ step: "welcome", page: 0 }, ctx()));
  assert.ok(doc.querySelector(".coach-mask"));
  // gone completely in hands-on mode and after hide; keys reach the page again
  c.show(bubbleFor({ step: "message", page: 0 }, ctx()));
  assert.equal(doc.querySelector(".coach-mask"), null);
  got.length = 0;
  doc.body.dispatchEvent(new win.KeyboardEvent("keydown", { key: "a", bubbles: true }));
  assert.deepEqual(got, ["keydown", "w:keydown"]);
  c.show(bubbleFor({ step: "welcome", page: 1 }, ctx()));
  c.hide();
  assert.equal(doc.querySelector(".coach-mask"), null);
  got.length = 0;
  doc.body.dispatchEvent(new win.KeyboardEvent("keydown", { key: "a", bubbles: true }));
  assert.deepEqual(got, ["keydown", "w:keydown"]);
});

test("hands-on mode has no mask and no Next", () => {
  const { doc, c } = coach({ rect: RECT });
  for (const step of STEPS.filter((s) => s !== "welcome")) {
    c.show(bubbleFor({ step, page: 0 }, ctx()));
    assert.equal(doc.querySelector(".coach-mask"), null, step);
    assert.equal(doc.querySelector(".coach-hole").hidden, true, step);
    assert.equal(doc.querySelector(".coach-next").hidden, true, step);
    assert.equal(doc.querySelector(".coach-skip").hidden, step === "end", step);
  }
  // even a hands-on bubble that carries next never shows it
  c.show({ mode: "hands-on", target: { dom: ".x" }, text: "x", next: "Next" });
  assert.equal(doc.querySelector(".coach-next").hidden, true);
  // the end step: its button in the same card
  c.show(bubbleFor({ step: "end", page: 0 }, ctx()));
  assert.equal(doc.querySelector(".coach-end").hidden, false);
  assert.ok(doc.querySelector(".coach-bubble").classList.contains("docked"));
});

test("hands-on card is fixed bottom-left", () => {
  const { doc, c } = coach({ rect: RECT });
  const card = doc.querySelector(".coach-bubble");
  c.show(bubbleFor({ step: "welcome", page: 2 }, ctx()));
  assert.equal(card.classList.contains("docked"), false);
  assert.notEqual(card.style.left, "");
  c.show(bubbleFor({ step: "message", page: 0 }, ctx()));
  assert.equal(card.classList.contains("docked"), true);
  assert.equal(card.classList.contains("centered"), false);
  assert.equal(card.style.left, ""); assert.equal(card.style.top, "");
  c.update();   // following the target never moves it
  assert.equal(card.style.left, ""); assert.equal(card.style.top, "");
  const css = readFileSync(new URL("../renderer/ui/styles.css", import.meta.url), "utf8");
  const rule = css.match(/\.coach-bubble\.docked\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.match(rule, /left:\s*20px/); assert.match(rule, /bottom:\s*20px/); assert.match(rule, /position:\s*fixed/);
});

test("outline ring does not take pointer events", () => {
  const { doc, c } = coach({ rect: RECT });
  c.show(bubbleFor({ step: "message", page: 0 }, ctx()));
  const ring = doc.querySelector(".coach-ring:not(.coach-also)");
  assert.equal(ring.hidden, false);
  assert.equal(ring.style.left, "94px");
  for (const r of doc.querySelectorAll(".coach-ring")) assert.equal(r.style.pointerEvents, "none");
  // lost target: no ring, the back line shows
  c.locate = () => null; c.update();
  assert.equal(ring.hidden, true);
  assert.equal(doc.querySelector(".coach-back").hidden, false);
  const css = readFileSync(new URL("../renderer/ui/styles.css", import.meta.url), "utf8");
  assert.match(css.match(/\.coach-ring\s*\{([^}]*)\}/)?.[1] ?? "", /pointer-events:\s*none/);
});

test("camera checklist renders ticks", () => {
  const { doc, c } = coach();
  c.show(bubbleFor({ step: "camera", page: 0 }, ctx({}, { camera: { rotate: true, pan: false, zoom: false } })));
  let items = [...doc.querySelectorAll(".coach-check li")];
  assert.equal(items.length, 3);
  assert.deepEqual(items.map((li) => li.classList.contains("done")), [true, false, false]);
  c.show(bubbleFor({ step: "camera", page: 0 }, ctx({}, { camera: { rotate: true, pan: true, zoom: false } })));
  items = [...doc.querySelectorAll(".coach-check li")];
  assert.deepEqual(items.map((li) => li.classList.contains("done")), [true, true, false]);
  c.show(bubbleFor({ step: "message", page: 0 }, ctx()));
  assert.equal(doc.querySelector(".coach-check").hidden, true);
});

// ---- locate ----
test("locate: a DOM target is its rect; missing, hidden or zero-size is null", () => {
  const doc = dom();
  doc.body.innerHTML = `<div class="a"></div><div hidden><div class="b"></div></div><div class="c"></div>`;
  const r = { left: 1, top: 2, width: 3, height: 4, right: 4, bottom: 6, x: 1, y: 2 };
  doc.querySelector(".a").getBoundingClientRect = () => r;
  doc.querySelector(".b").getBoundingClientRect = () => r;
  const locate = makeLocate({ office: null, floors: null, doc });
  assert.deepEqual(locate({ dom: ".a" }), r);
  assert.equal(locate({ dom: ".b" }), null);
  assert.equal(locate({ dom: ".c" }), null);    // jsdom: zero size
  assert.equal(locate({ dom: ".nope" }), null);
  assert.equal(locate({ center: true }), null);
  assert.equal(locate({ person: "x" }), null);  // no office yet
});

test("locate: scene targets are the min/max of their real corners projected through the camera; behind it or off-screen is null", () => {
  const doc = dom();
  // a stub projection: NDC x = world x / 10, y = world y / 10, z = world z (z > 1: behind)
  class V3 { constructor() { this.x = 0; this.y = 0; this.z = 0; } set(x, y, z) { Object.assign(this, { x, y, z }); return this; } project() { this.x /= 10; this.y /= 10; return this; } }
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 800, right: 1000, bottom: 800 }) };
  const quad = (x0, x1, y0, y1, z = 0) => [{ x: x0, y: y0, z }, { x: x1, y: y0, z }, { x: x0, y: y1, z }, { x: x1, y: y1, z }];
  const asked = [];
  const outline = (t) => {
    asked.push(t);
    if (t.person === "p") return quad(-0.5, 0.5, -1, 1);
    if (t.person === "far") return quad(50, 51, 0, 1);
    if (t.person === "back") return quad(0, 1, 0, 1, 2);
    if (t.computer === "s") return quad(1.5, 2.5, 0, 1);
    if (t.sign === "z") return [...quad(-3, -1, 0, 2), ...quad(-2.5, -1.5, 0, 2, 0.5)];
    return null;
  };
  const office = { camera: {}, core: { canvas }, outline };
  const locate = makeLocate({ office, doc, THREE: { Vector3: V3 } });
  const p = locate({ person: "p" });
  // x −0.5…0.5 → 475…525; y −1…1 → 440…360 (screen y grows down)
  assert.deepEqual([p.left, p.top, p.right, p.bottom, p.width, p.height].map(Math.round), [475, 360, 525, 440, 50, 80]);
  assert.equal(p.x, 475); assert.equal(p.y, 360);
  const c = locate({ computer: "s" }); assert.deepEqual([c.left, c.right].map(Math.round), [575, 625]);
  const g = locate({ sign: "z" }); assert.deepEqual([g.left, g.right, g.top, g.bottom].map(Math.round), [350, 450, 320, 400]);
  assert.deepEqual(asked.slice(0, 3), [{ person: "p" }, { computer: "s" }, { sign: "z" }]);
  assert.equal(locate({ person: "far" }), null);
  assert.equal(locate({ person: "back" }), null);
  assert.equal(locate({ person: "gone" }), null);
  assert.equal(locate({ computer: "nope" }), null);
  assert.equal(locate({ sign: "nope" }), null);
  assert.equal(makeLocate({ office: { camera: {}, core: { canvas } }, doc, THREE: { Vector3: V3 } })({ person: "p" }), null, "no outline: null");
});

test("the dock's Spaces button has a stable class for the tour", () => {
  const doc = dom();
  globalThis.document = doc;
  try {
    const d = new Dock({ host: doc.body, getState: () => ({ rooms: [] }), getFloor: () => null, request: async () => ({}), actions: {} });
    assert.equal(doc.querySelector(".dock-spaces"), d.roomsBtn);
  } finally { delete globalThis.document; }
});

test("toasts: a stack at the top left under the dock, newest on top, at most four, never in the way of the pointer", async () => {
  const doc = dom();
  globalThis.document = doc;
  try {
    const { Toasts } = await import("../renderer/ui/dock.js");
    const ts = new Toasts({ host: doc.body, ms: 3000 });
    for (const n of [1, 2, 3, 4, 5]) ts.show({ title: `t${n}` });
    assert.deepEqual([...ts.root.children].map((e) => e.textContent), ["t5", "t4", "t3", "t2"], "newest first; the oldest goes");
    const css = readFileSync(new URL("../renderer/ui/styles.css", import.meta.url), "utf8");
    const rule = /\.toasts \{([^}]*)\}/.exec(css)[1];
    assert.match(rule, /top: 64px/); assert.match(rule, /left: 12px/); assert.match(rule, /pointer-events: none/);
    assert.doesNotMatch(rule, /right:|bottom:/);
    // under the dock (its space list and ports panel), the settings drop-down and dialogs; over the drawers and the scene
    const z = (sel) => Number(new RegExp(`(?:^|\\n)${sel.replace(".", "\\.")} \\{[^}]*z-index: (\\d+)`).exec(css)[1]);
    assert.ok(z(".toasts") < z(".dock") && z(".toasts") < z(".dlg-scrim"), `toasts z ${z(".toasts")}`);
    assert.ok(z(".toasts") > z(".convo.active") && z(".toasts") > z(".nametags"));
  } finally { delete globalThis.document; }
});

test("a new step's ring starts as the whole window and shrinks onto its target, eased out, then follows it", () => {
  let now = 1000;
  const { doc, c } = coach({ rect: RECT, now: () => now, motion: () => true });
  const ring = doc.querySelector(".coach-ring:not(.coach-also)");
  const box = () => ["left", "top", "width", "height"].map((k) => parseFloat(ring.style[k]));
  c.shrink();
  c.show(bubbleFor({ step: "space", page: 0 }, ctx()));
  assert.equal(ring.hidden, false);
  assert.deepEqual(box(), [0, 0, 1200, 800], "the whole window first");
  assert.ok(ring.classList.contains("shrinking"));
  now += 200; c.update();
  const mid = box();
  assert.ok(mid[0] > 0 && mid[0] < 94 && mid[2] < 1200 && mid[2] > 62, `mid-shrink ${mid}`);
  assert.ok(mid[0] > 94 * 0.5, "eased out: past halfway by a third of the time");
  now += 1000; c.update();
  assert.deepEqual(box(), [94, 94, 62, 52], "on its target");
  assert.equal(ring.classList.contains("shrinking"), false, "then the pulse and ripple");
  // the target moves: followed, no new shrink
  c.locate = () => ({ ...RECT, left: 200, right: 250 }); c.update();
  assert.equal(box()[0], 194);
  // a new bubble without shrink() (a sub-target in the same step) appears in place
  c.show(bubbleFor({ step: "space", page: 0 }, ctx({ dockList: true })));
  assert.equal(box()[0], 194); assert.equal(ring.classList.contains("shrinking"), false);
});

test("the shrink follows a moving target and is skipped with reduced motion or no target", () => {
  let now = 0, rect = RECT;
  const { doc, c } = coach({ locate: () => rect, now: () => now, motion: () => true });
  const ring = doc.querySelector(".coach-ring:not(.coach-also)");
  c.shrink(); c.show(bubbleFor({ step: "message", page: 0 }, ctx()));
  rect = { ...RECT, left: 300, right: 350 };
  now = 5000; c.update();
  assert.equal(ring.style.left, "294px", "ends on where the target is now");
  const still = coach({ rect: RECT, now: () => 0, motion: () => false });
  still.c.shrink(); still.c.show(bubbleFor({ step: "space", page: 0 }, ctx()));
  const r2 = still.doc.querySelector(".coach-ring:not(.coach-also)");
  assert.equal(r2.style.left, "94px"); assert.equal(r2.classList.contains("shrinking"), false);
  // no target on the step's first look: no shrink later when it turns up
  let found = null;
  const late = coach({ locate: () => found, now: () => 0, motion: () => true });
  late.c.shrink(); late.c.show(bubbleFor({ step: "find", page: 0 }, ctx()));
  found = RECT; late.c.update();
  assert.equal(late.doc.querySelector(".coach-ring:not(.coach-also)").style.left, "94px");
});

test("the tour's cards scale with the window: a clamped font size, sizes in em, today's size at 1100×760", () => {
  const css = readFileSync(new URL("../renderer/ui/styles.css", import.meta.url), "utf8");
  const rule = (sel) => css.match(new RegExp(`(?:^|\\n)${sel.replace(/\./g, "\\.")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
  const fs = rule(".coach-bubble").match(/font-size:\s*clamp\(13\.5px,\s*min\(([\d.]+)vw,\s*([\d.]+)vh\),\s*20px\)/);
  assert.ok(fs, "the card's font size: clamp(13.5px, min(…vw, …vh), 20px)");
  assert.ok(Math.abs((Number(fs[1]) * 1100) / 100 - 13.5) < 0.1 && Math.abs((Number(fs[2]) * 760) / 100 - 13.5) < 0.1, "13.5px at 1100×760");
  assert.ok(Math.min((Number(fs[1]) * 2560) / 100, (Number(fs[2]) * 1440) / 100) >= 18, "clearly larger at 2560×1440");
  for (const [sel, prop] of [[".coach-bubble", "width"], [".coach-bubble.centered", "width"], [".coach-bubble.docked", "max-width"], [".coach-back", "font-size"]])
    assert.match(rule(sel), new RegExp(`(?:^|[;\\s])${prop}:\\s*[\\d.]+em`), `${sel} ${prop} in em`);
  assert.match(rule(".coach-bubble .btn"), /font-size:\s*[\d.]+em/);
  const max = Number(rule(".coach-bubble.docked").match(/max-width:\s*([\d.]+)em/)[1]);
  assert.ok(Math.abs(max * 13.5 - 360) < 1, "360px at 13.5px");
});

test("cardRoom: the docked card's left margin, its widest and the same margin again; null when not docked", () => {
  const { doc, c } = coach({ rect: RECT });
  doc.defaultView.getComputedStyle = () => ({ left: "20px", maxWidth: "480px" });
  c.show(bubbleFor({ step: "welcome", page: 2 }, ctx()));
  assert.equal(c.cardRoom(), null);
  c.show(bubbleFor({ step: "message", page: 0 }, ctx()));
  assert.equal(c.cardRoom(), 520);
  c.hide();
  assert.equal(c.cardRoom(), null);
});

// ---- the off-screen arrow ----
test("the arrow stays between the secretary's panel on the left and the drawers on the right", () => {
  let bounds; const locate = Object.assign(() => null, { offscreen: (_, b) => { bounds = b; return null; } });
  const { doc, c } = coach({ locate });
  const box = (cls, l, r) => { const e = doc.createElement("aside"); e.className = cls; e.getBoundingClientRect = () => ({ left: l, right: r, width: r - l }); doc.body.append(e); return e; };
  c.show(bubbleFor({ step: "camera", page: 0 }, ctx()));
  c.current = { ...c.current, mode: "hands", target: { person: "p" } };
  c.update(); const free = bounds;
  box("convo", 800, 1188); c.update();
  assert.deepEqual([bounds.left, bounds.right], [free.left, 800 - free.left]);
  box("convo secretary", 12, 400); c.update();
  assert.deepEqual([bounds.left, bounds.right], [400 + free.left, 800 - free.left]);
});

test("locate.offscreen: a scene target off the canvas → the window edge (24 px in) toward it and the angle; on screen, behind flipped", () => {
  const doc = dom();
  class V3 { constructor() { this.x = 0; this.y = 0; this.z = 0; } set(x, y, z) { Object.assign(this, { x, y, z }); return this; } project() { this.x /= 10; this.y /= 10; return this; } }
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 800, right: 1000, bottom: 800 }) };
  const quad = (x0, x1, y0, y1, z = 0) => [{ x: x0, y: y0, z }, { x: x1, y: y0, z }, { x: x0, y: y1, z }, { x: x1, y: y1, z }];
  const outline = (t) => ({ p: quad(-0.5, 0.5, -1, 1), right: quad(50, 52, -1, 1), up: quad(-1, 1, 30, 32), back: quad(0, 1, 0, 1, 2) })[t.person ?? t.sign ?? t.computer] ?? null;
  const locate = makeLocate({ office: { camera: {}, core: { canvas }, outline }, doc, THREE: { Vector3: V3 } });
  assert.equal(typeof locate.offscreen, "function");
  assert.equal(locate.offscreen({ person: "p" }), null, "on screen: the ring, no arrow");
  const r = locate.offscreen({ person: "right" });
  assert.deepEqual([Math.round(r.x), Math.round(r.y), r.angle], [976, 400, 0]);
  const u = locate.offscreen({ sign: "up" });   // world y up → screen up
  assert.deepEqual([Math.round(u.x), Math.round(u.y)], [500, 24]);
  assert.ok(Math.abs(u.angle + Math.PI / 2) < 1e-9);
  // behind the camera: its projection is mirrored, so the arrow flips (up-right in front → down-left)
  const b = locate.offscreen({ computer: "back" });
  assert.ok(b.x < 500 && b.y > 400, `behind: ${b.x},${b.y}`);
  assert.ok(Math.round(b.y) === 776 || Math.round(b.x) === 24, "on the inset edge");
  assert.equal(locate.offscreen({ person: "gone" }), null);
  assert.equal(locate.offscreen({ dom: ".x" }), null);
  assert.equal(locate.offscreen({ center: true }), null);
  // clamped into the bounds given (the drawers' edge)
  const c = locate.offscreen({ person: "right" }, { left: 24, top: 24, right: 600, bottom: 776 });
  assert.equal(Math.round(c.x), 600);
});

test("clearOf: an arrow point inside the card or the dock slides along its edge out of them", () => {
  const bounds = { left: 24, top: 24, right: 1176, bottom: 776 };
  const card = { left: 20, top: 600, right: 380, bottom: 780 }, dockR = { left: 12, top: 12, right: 300, bottom: 56 };
  assert.deepEqual(clearOf({ x: 24, y: 700 }, [card, dockR], bounds), { x: 24, y: 576 }, "left edge: above the card");
  assert.deepEqual(clearOf({ x: 200, y: 776 }, [card, dockR], bounds), { x: 404, y: 776 }, "bottom edge: right of the card");
  assert.deepEqual(clearOf({ x: 24, y: 30 }, [card, dockR], bounds), { x: 24, y: 80 }, "left edge: below the dock");
  assert.deepEqual(clearOf({ x: 150, y: 24 }, [card, dockR], bounds), { x: 324, y: 24 }, "top edge: right of the dock");
  assert.deepEqual(clearOf({ x: 600, y: 24 }, [card, dockR], bounds), { x: 600, y: 24 }, "clear: as it was");
});

test("hands-on: a person, sign or computer off screen gets an arrow at the edge toward it; on screen the ring instead", () => {
  let rect = null, off = { x: 1176, y: 400, angle: 0 };
  const locate = (t) => rect;
  locate.offscreen = (t) => (t.person || t.sign || t.computer ? off : null);
  const { doc, c } = coach({ locate });
  const arrow = doc.querySelector(".coach-arrow");
  assert.ok(arrow);
  assert.equal(arrow.style.pointerEvents, "none");
  c.show(bubbleFor({ step: "find", page: 0 }, ctx()));
  assert.equal(arrow.hidden, false);
  assert.equal(arrow.style.left, "1176px"); assert.equal(arrow.style.top, "400px");
  assert.match(arrow.style.transform, /rotate\(0rad\)/);
  assert.equal(doc.querySelector(".coach-back").hidden, false, "the back line still shows");
  off = { x: 24, y: 400, angle: Math.PI }; c.update();
  assert.equal(arrow.style.left, "24px");
  rect = RECT; c.update();
  assert.equal(arrow.hidden, true, "on screen: the ring");
  assert.equal(doc.querySelector(".coach-ring:not(.coach-also)").hidden, false);
  // a DOM target never gets one; nor the intro
  rect = null;
  c.show(bubbleFor({ step: "space", page: 0 }, ctx())); assert.equal(arrow.hidden, true);
  c.show(bubbleFor({ step: "welcome", page: 3 }, ctx())); assert.equal(arrow.hidden, true);
  c.show(bubbleFor({ step: "shell", page: 0 }, ctx())); assert.equal(arrow.hidden, false, "a sign");
  c.hide(); assert.equal(doc.querySelector(".coach").hidden, true);
  const css = readFileSync(new URL("../renderer/ui/styles.css", import.meta.url), "utf8");
  assert.match(css.match(/\.coach-arrow\s*\{([^}]*)\}/)?.[1] ?? "", /pointer-events:\s*none/);
  assert.match(css, /@keyframes coach-nudge/);
});

test("card text draws [[hire]] / [[find]] as the radial menu's icon", async () => {
  const { JSDOM } = await import("jsdom");
  const { withIcons } = await import("../renderer/ui/tour.js");
  const doc = new JSDOM("<p></p>").window.document, el = doc.querySelector("p");
  withIcons(el, "Click the Hire icon [[hire]].");
  assert.equal(el.textContent, "Click the Hire icon .");
  const icon = el.querySelector(".coach-icon svg.radial-glyph");
  assert.ok(icon);
  assert.ok(icon.querySelectorAll("path").length >= 3);
  withIcons(el, "no icon here");
  assert.equal(el.querySelector(".coach-icon"), null);
  assert.equal(el.textContent, "no icon here");
});

test("only the first desktop launch explains the weather lookup", () => {
  const intro = (more) => bubbleFor({ step: "welcome", page: 0 }, ctx({}, more)).text;
  assert.match(intro({ weatherNotice: true }), /ipapi\.co.*Open-Meteo/);
  assert.doesNotMatch(intro({ weatherNotice: true, web: true }), /ipapi/);
  assert.doesNotMatch(intro({}), /ipapi/);
});
