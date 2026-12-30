// The secretary's panel among the drawers: pinned at the left edge, the front with its two tabs and the terminal on the back, and what the rest of the app asks of it.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { SECRETARY, secretaryNews, secretaryPick } from "../renderer/secretary.js";
import { AgentViews, VIEWS_KEY } from "../renderer/ui/views.js";
import { takesSpace } from "../renderer/ui/nametags.js";

const tick = () => new Promise((r) => setImmediate(r));
const PERSON = { address: "tsec", room: null, kind: "secretary", name: "秘书", app: "claude-code", state: "idle", since: 1, posts: 0 };
const IDLE = { id: null, phase: "idle", from: null, to: null, items: [], leftOut: [], report: null, madeAt: null, error: null, empty: null, unseen: false };
const secretary = (over = {}) => ({ enabled: true, app: "claude", spaces: { r1: 1 }, status: "ready", error: null, person: PERSON, standup: IDLE, ...over });
const ASK = { address: "tsec", kind: "ask", since: 1, readable: true, question: "Run it?", askId: "k", options: [{ key: "1", label: "Yes", kind: "yes" }] };

/** Conversations with three agents and the secretary, a stub xterm, and storage in a Map. */
async function env(t, { width = 3000, sec = {}, people = ["t1", "t2", "t3"], motion = false } = {}) {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>", { pretendToBeVisual: true });
  globalThis.document = dom.window.document; globalThis.innerWidth = width;
  const xterm = { focused: 0 };
  globalThis.Terminal = function () { Object.assign(this, { cols: 90, rows: 20, textarea: null, focus: () => { xterm.focused++; } });
    for (const k of ["loadAddon", "open", "onData", "write", "dispose", "scrollToBottom", "registerLinkProvider", "attachCustomKeyEventHandler"]) this[k] = () => {}; };
  globalThis.FitAddon = { FitAddon: function () { this.fit = () => {}; } };
  t.after(() => { c.closeAll(); delete globalThis.Terminal; delete globalThis.FitAddon; });
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const { TerminalDrawer } = await import("../renderer/ui/terminal.js");
  const { SecretaryPanel } = await import("../renderer/ui/standup.js");
  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const state = { rooms: [{ id: "r1", machine: null, name: "api", folder: "/work/api" }], shells: [], inbox: [], secretary: secretary(sec),
    people: people.map((a) => ({ address: a, room: "r1", name: a, state: "idle", since: 1 })) };
  const calls = [], drafts = new Map(), closed = [];
  let endFn = null;
  const term = { attach: async (a) => { calls.push(["attach", a]); return { session: "s1" }; }, input() {}, resize() {}, focus() {}, detach: () => calls.push(["detach"]),
    onData: () => () => {}, onEnd: (f) => { endFn = f; return () => {}; } };
  const c = new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => state, markdown: createMarkdown(dom.window),
    request: async (op, a) => { calls.push([op, a]); return op === "posts" ? [] : null; }, connected: () => true, term, storage, win: dom.window,
    views: new AgentViews({ storage }), drafts: { get: (a) => drafts.get(a) ?? "", set: (a, x) => drafts.set(a, x) }, onClose: (a) => closed.push(a), motion: () => motion });
  const secs = () => c.panels.filter((p) => [SECRETARY, "tsec", "tsec2"].includes(p.address));
  const shown = () => { const [p, ...more] = secs(); assert.equal(more.length, 0, "never two of them"); return !p ? null : p instanceof TerminalDrawer ? "terminal" : (assert.ok(p instanceof SecretaryPanel), [...p.root.querySelectorAll("[role=tabpanel]")].find((x) => !x.hidden).dataset.tab); };
  const folded = () => c.panels.filter((p) => p.root.classList.contains("folded")).map((p) => p.address);
  const patch = (over) => { state.secretary = { ...state.secretary, ...over }; c.update(); };
  const agent = (a) => c.panels.find((p) => p.address === a);
  return { dom, c, state, calls, drafts, closed, store, storage, xterm, shown, folded, patch, agent, exit: (r) => endFn("s1", r), doc: dom.window.document };
}
const tabs = (p) => [...p.root.querySelectorAll("[role=tab]")];
const chat = (p) => p.root.querySelector(".convo-text");
const css = readFileSync(new URL("../renderer/ui/styles.css", import.meta.url), "utf8");
const right = (p) => parseFloat(p.root.style.right), left = (p) => { assert.equal(p.root.style.right, ""); return parseFloat(p.root.style.left); }, wide = (p) => parseFloat(p.root.style.width);

// ---- layout ----

test("planLayout: the pinned panel stands at the left edge, open or folded; the others stand as they do without it", async () => {
  const { planLayout, STRIP_W } = await import("../renderer/ui/conversations.js");
  const a = {}, b = { hasReminder: true }, s = {};
  for (const [panels, order, w] of [[[a, b, s], [s, a], 600], [[a, s, b], [a], STRIP_W]]) {
    const plan = planLayout(panels, order, 3000, 12, 0, s), plain = planLayout([a, b], order.filter((x) => x !== s), 3000);
    assert.deepEqual(plan.panels, [s, a, b]);
    assert.deepEqual([...plan.lefts], [[s, 12]]); assert.equal(plan.widths.get(s), w);
    assert.deepEqual([...plan.rights], [...plain.rights]); assert.equal(plan.total, plain.total);
  }
  assert.equal(planLayout([a, b], [a], 3000).lefts.size, 0);
});

test("planLayout: with room for two drawers the least recently used is the strip, whichever it is", async () => {
  const { planLayout, STRIP_W } = await import("../renderer/ui/conversations.js");
  const a = { n: "a" }, b = { n: "b" }, s = { n: "s" };
  const strips = (order) => { const p = planLayout([a, b, s], order, 1440, 12, 0, s); assert.equal(p.lefts.get(s), 12); return p.panels.filter((x) => p.widths.get(x) === STRIP_W).map((x) => x.n); };
  assert.deepEqual(strips([a, b, s]), ["s"]);
  assert.deepEqual(strips([s, b, a]), ["a"]);
  assert.deepEqual(strips([a, s, b]), ["b"]);
});

test("planLayout: in a very narrow window one agent and the pinned panel still fit, side by side", async () => {
  const { planLayout, STRIP_W } = await import("../renderer/ui/conversations.js");
  const a = { prefW: 700 }, s = {};
  for (const order of [[a, s], [s, a]]) {
    const p = planLayout([a, s], order, 400, 12, 0, s), [first, other] = order;
    assert.equal(p.fits, true);
    assert.equal(p.widths.get(first), 400 - 3 * 12 - STRIP_W); assert.equal(p.widths.get(other), STRIP_W);
    assert.equal(p.rights.get(a), 12);
    assert.equal(12 + p.widths.get(s) + 12 + p.widths.get(a) + 12, 400, "a gap between them");
  }
});

test("planLayout, 400 to 3000 px: a gap between the left panel and the right group, and nothing leaves the window", async () => {
  const { planLayout, MIN_LEFT_FREE } = await import("../renderer/ui/conversations.js");
  const s = { prefW: 900 }, group = [{ n: 1 }, { n: 2, prefW: 700 }, { n: 3 }], perms = (xs) => (xs.length < 2 ? [xs] : xs.flatMap((x) => perms(xs.filter((y) => y !== x)).map((r) => [x, ...r])));
  for (let vw = 400; vw <= 3000; vw += 25) for (let k = 0; k <= 3; k++) for (const all of perms([s, ...group.slice(0, k)])) for (let open = 0; open <= all.length; open++) for (const free of [0, MIN_LEFT_FREE]) {
    const p = planLayout(all, all.slice(0, open), vw, 12, free, s), at = `${vw} ${k} ${open} ${free}`;
    if (!p.fits) { assert.ok(k > 1, at); continue; }   // then the least recently used closes
    const end = p.lefts.get(s) + p.widths.get(s);
    assert.ok(end <= vw - 12, at);
    for (const x of group.slice(0, k)) { const l = vw - p.rights.get(x) - p.widths.get(x); assert.ok(l >= end + 12 - 0.01, at); assert.ok(p.rights.get(x) >= 12, at); }
    if (free && all.filter((x) => p.widths.get(x) > 46).length > 1) assert.ok(vw - p.total - end >= free - 0.01, `the tour's room, between them: ${at}`);
  }
});

test("the pinned panel stands left, the drawers opened after it keep their places at the right edge", async (t) => {
  const { c, agent, shown } = await env(t);
  c.openSecretary(); c.open("t1"); c.open("t2");
  assert.deepEqual(c.addresses, [SECRETARY, "t2", "t1"]);
  assert.equal(left(c.panels[0]), 12);
  assert.equal(right(agent("t1")), 12); assert.equal(agent("t1").root.style.left, "");
  assert.equal(right(agent("t2")), 12 + 600 + 12);
  c.close(SECRETARY);
  assert.equal(shown(), null);
  assert.equal(right(agent("t1")), 12);
  assert.equal(c.address, "t2");
});

test("cycle and move never reach or cross the pinned panel", async (t) => {
  const { c, dom, shown } = await env(t);
  c.openSecretary();
  assert.equal(c.address, SECRETARY);
  assert.equal(c.cycle(-1), false, "no agent drawer to go to"); assert.equal(c.cycle(1), false);
  assert.equal(c.move(-1), false); assert.equal(c.move(1), false);
  c.open("t1"); c.open("t2");   // secretary | t2 t1
  c.cycle(1); assert.equal(c.address, "t1");
  c.cycle(1); assert.equal(c.address, "t2", "wraps among the agents");
  c.cycle(-1); assert.equal(c.address, "t1");
  assert.equal(c.move(1), false, "t1 is the agents' rightmost");
  assert.deepEqual(c.addresses, [SECRETARY, "t2", "t1"]);
  assert.equal(c.move(-1), true);
  assert.deepEqual(c.addresses, [SECRETARY, "t1", "t2"]);
  for (const dir of [-1, 1]) {
    c.openSecretary();
    assert.ok(c.panels[0].root.contains(dom.window.document.activeElement));
    assert.equal(c.move(dir), false);
    assert.equal(c.cycle(dir), true); assert.equal(c.address, "t1", "the nearest one");
  }
  assert.equal(shown(), "standup");
});

test("fold: the pinned panel stays at the left edge; an agent's drawer takes over only when one is open", async (t) => {
  const { c, folded, dom } = await env(t);
  c.open("t1"); c.open("t2"); c.openSecretary();
  assert.equal(c.fold(), true);
  assert.deepEqual(c.addresses, [SECRETARY, "t2", "t1"]);
  assert.deepEqual(folded(), [SECRETARY]);
  assert.equal(left(c.panels[0]), 12);
  assert.equal(c.address, "t2", "the open one next to it");
  c.fold(); c.fold();
  assert.deepEqual(folded().sort(), ["secretary", "t1", "t2"]);
  assert.equal(c.addresses[0], SECRETARY);
  c.openSecretary();
  assert.deepEqual(folded().sort(), ["t1", "t2"]);
  assert.equal(c.fold(), true);
  assert.deepEqual(folded().sort(), ["secretary", "t1", "t2"], "no strip opens in its place");
  assert.equal(c.address, SECRETARY);
  assert.equal(dom.window.document.activeElement, dom.window.document.body);
  c.openSecretary(); c.open("t1");
  assert.equal(c.foldAll(), true);
  assert.equal(folded().length, 3);
  c.openSecretary(); c.close();
  assert.deepEqual(c.addresses.includes(SECRETARY), false, "Cmd+W");
});

test("too narrow for every strip: the least recently used agent closes, never the secretary", async (t) => {
  const { c } = await env(t, { width: 440 });
  c.openSecretary(); c.open("t1"); c.open("t2");
  assert.deepEqual(c.addresses, [SECRETARY, "t2"]);
  c.openSecretary(); c.open("t3");
  assert.deepEqual(c.addresses, [SECRETARY, "t3"]);
  globalThis.innerWidth = 400; c._layout();
  assert.deepEqual(c.addresses, [SECRETARY, "t3"]);
  assert.ok(left(c.panels[0]) + wide(c.panels[0]) + 12 <= 400 - right(c.panels[1]) - wide(c.panels[1]), "side by side in the window");
});

test("fold: an agent's drawer hands over to another agent's before the secretary's", async (t) => {
  const { c } = await env(t);
  c.openSecretary(); c.open("t1"); c.open("t2");   // secretary | t2 t1
  c.fold(); assert.equal(c.address, "t1", "not the secretary on its left");
  c.fold(); assert.equal(c.address, SECRETARY, "the only one open");
});

test("viewShift: a person to look at comes to the middle of what the left panel and the right group leave free", async (t) => {
  const { c } = await env(t);
  assert.equal(c.occupiedWidth("t1"), 624);
  assert.equal(c.viewShift("t1"), Math.min(0.4, (624 + 12) / 3000 / 2), "without the secretary: as ever");
  c.openSecretary();
  assert.equal(c.occupiedWidth("t1"), 624, "the right group alone");
  assert.equal(c.viewShift("t1"), 0, "as wide on both sides");
  c.fold();
  const at = 0.5 - c.viewShift("t1");   // where the person stands, as a part of the window's width
  assert.ok(Math.abs(at * 3000 - (12 + 46 + (3000 - 612)) / 2) < 12);
  c.openSecretary(); globalThis.innerWidth = 700; c._layout();
  assert.ok(c.viewShift("t1") > 0, "no room for both: the panel is a strip once t1 opens");
});

test("a small thing on the left keeps clear of the panel: --left-panel is what it takes, open or folded, and goes with it", async (t) => {
  const { c, doc } = await env(t);
  const room = () => doc.documentElement.style.getPropertyValue("--left-panel");
  c.open("t1"); assert.equal(room(), "");
  c.openSecretary(); assert.equal(room(), "612px");
  c.openSecretary("terminal"); assert.equal(room(), `${wide(c.pinned) + 12}px`);
  c.fold(); assert.equal(room(), "58px");
  c.openSecretary(); c.close(); assert.equal(room(), "");
  const rule = (sel) => new RegExp(`(?:^|\\n)${sel.replaceAll(".", "\\.")} \\{([^}]*)\\}`).exec(css)[1];
  assert.match(rule(".toasts"), /margin-left: var\(--toast-in\)[^]*--toast-in: [^;]*--left-panel/);
  assert.match(rule(".coach-bubble.docked"), /margin-left: var\(--left-panel, 0px\)/);
});

test("the panel's way in, its turning and its width handle are mirrored; the dock and what drops from it lie above it", async () => {
  const rule = (sel) => new RegExp(`(?:^|\\n)${sel.replaceAll(".", "\\.")} \\{([^}]*)\\}`).exec(css)[1];
  assert.match(rule(".convo.secretary"), /right: auto; left: 12px;.*--from: -16px; --turn: -90deg/);
  assert.match(css, /@keyframes convo-in \{ from \{ opacity: 0; transform: translateX\(var\(--from, 16px\)\)/);
  for (const k of ["out", "in"]) assert.match(css, new RegExp(`@keyframes convo-flip-${k} [^\\n]*var\\(--turn, 90deg\\)`));
  assert.match(rule(".secretary .term-handle"), /left: auto; right: 0/);
  const z = (sel) => Number(/z-index: (\d+)/.exec(rule(sel))[1]);
  assert.ok(z(".dock") > z(".convo.active") && z(".dlg-scrim") > z(".convo.active"));
});

test("the terminal view is made wider to the right, an agent's terminal to the left as ever", async (t) => {
  const { c, dom } = await env(t);
  const listeners = {}, add = globalThis.addEventListener, off = globalThis.removeEventListener;
  globalThis.addEventListener = (k, f) => { listeners[k] = f; }; globalThis.removeEventListener = () => {};
  t.after(() => { globalThis.addEventListener = add; globalThis.removeEventListener = off; });
  const drag = (p, by) => {
    const w = p.prefW;
    p.handle.dispatchEvent(new dom.window.MouseEvent("pointerdown", { clientX: 700, bubbles: true }));
    listeners.pointermove({ clientX: 700 + by }); listeners.pointerup();
    return p.prefW - w;
  };
  const sec = c.openSecretary("terminal"); await tick();
  assert.equal(drag(sec, 50), 50); assert.equal(left(sec), 12); assert.equal(wide(sec), 650);
  assert.equal(drag(sec, -30), -30);
  const p = c.open("t1", { kind: "terminal" }); await tick();
  assert.equal(drag(p, -50), 50); assert.equal(right(p), 12);
});

test("a click in the Spaces list or the settings leaves the panel open", async (t) => {
  const { c, doc, shown } = await env(t);
  const drop = doc.createElement("div"); drop.className = "dock-list"; doc.body.append(drop);
  c.openSecretary(); c.pointerDown(drop);
  assert.equal(shown(), "standup"); assert.equal(c.pinned.root.classList.contains("folded"), false);
});

test("the secretary's plain strip on the left is no reason to lay out at every world change", async (t) => {
  const { c, state } = await env(t);
  c.open("t1"); c.open("t2"); c.openSecretary(); c.foldAll();
  state.inbox = [{ ...ASK, address: "t1" }]; c.update();
  let n = 0; const lay = c._layout.bind(c); c._layout = () => { n++; lay(); };
  c.update(); c.update();
  assert.equal(n, 0);
});

// ---- views ----

test("openSecretary: Standup the first time, afterwards the view used last", async (t) => {
  const { c, shown, store } = await env(t);
  c.openSecretary(); assert.equal(shown(), "standup"); assert.equal(c.address, SECRETARY);
  c.openSecretary("chat"); assert.equal(shown(), "chat"); assert.equal(c.address, SECRETARY);
  c.close();
  c.openSecretary(); assert.equal(shown(), "chat");
  assert.equal(JSON.parse(store.get(VIEWS_KEY))[SECRETARY], "chat");
  c.openSecretary("terminal"); assert.equal(shown(), "terminal");
  c.openSecretary(); assert.equal(shown(), "terminal", "already open: left as it is");
});

test("every way to their address leads to the one panel", async (t) => {
  const { c, shown } = await env(t);
  c.open("tsec"); assert.equal(shown(), "standup");
  c.open("tsec", { kind: "terminal" }); assert.equal(shown(), "terminal");
  c.open(SECRETARY, { kind: "conversation" }); assert.equal(shown(), "chat");
  c.switchView("tsec", "terminal"); assert.equal(shown(), "terminal"); assert.deepEqual([c.viewOf("tsec"), c.viewOf("nobody")], ["terminal", null]);
  assert.equal(c.has(SECRETARY), true); assert.equal(c.has("tsec"), true);
  c.close(SECRETARY); assert.equal(shown(), null);
  assert.equal(c.switchView("tsec", "chat"), null, "not open: nothing opens");
  assert.equal(shown(), null);
});

test("Cmd+↑ and the terminal button turn the panel over, in place, and back to the tab that was open", async (t) => {
  const { c, shown, patch } = await env(t);
  for (const tab of ["standup", "chat"]) {
    const front = c.openSecretary(tab); c.open("t1"); c.openSecretary();
    assert.equal(c.flip(-1), true); assert.equal(shown(), "terminal"); assert.equal(left(c.panels[0]), 12); assert.equal(c.active, c.panels[0]);
    assert.equal(c.flip(), true); assert.equal(shown(), tab); assert.equal(c.panels[0], front, "the same front");
    front.switchBtn.click(); assert.equal(shown(), "terminal");
    const back = c.panels[0];
    assert.equal(back.switchBtn.hidden, false); assert.equal(tabs(back).length, 0); assert.equal(back.nameEl.textContent, "秘书"); assert.equal(back.stateEl.textContent, "空闲");
    back.switchBtn.click(); assert.equal(shown(), tab);
    assert.equal(c.panels.length, 2);
  }
  patch({ status: "starting", person: null });
  assert.equal(c.panels[0].switchBtn.disabled, true); assert.equal(c.flip(), false, "no terminal yet");
});

test("the front: one header, two tabs that look and change as the Settings tabs, the terminal is none of them", async (t) => {
  const { c, shown, store } = await env(t);
  const p = c.openSecretary(), list = p.root.querySelector("[role=tablist]");
  assert.ok(list.classList.contains("dlg-tabs"));
  assert.deepEqual(tabs(p).map((b) => [b.textContent, b.getAttribute("aria-selected"), b.className]), [["Standup", "true", "dlg-tab on"], ["对话", "false", "dlg-tab"]]);
  assert.equal(p.root.querySelectorAll("header").length, 1); assert.equal(p.switchBtn.title, "切换到终端");
  c.open("t1"); c.openSecretary();
  const head = p.root.querySelector("header"), kids = [...head.children], panels = [...c.panels], order = [...c.order], css1 = p.root.style.cssText, cls = p.root.className;
  tabs(p)[1].click();
  assert.equal(shown(), "chat"); assert.equal(c.pinned, p); assert.equal(p.root.className, cls, "no turn"); assert.equal(p.root.style.cssText, css1);
  assert.deepEqual([...head.children], kids); assert.deepEqual(c.panels, panels); assert.deepEqual(c.order, order);
  assert.deepEqual(tabs(p).map((b) => b.getAttribute("aria-selected")), ["false", "true"]);
  assert.equal(p.root.ownerDocument.activeElement, chat(p), "the cursor is in the message box");
  assert.equal(JSON.parse(store.get(VIEWS_KEY))[SECRETARY], "chat");
  tabs(p)[0].click();
  assert.equal(shown(), "standup"); assert.equal(p.root.ownerDocument.activeElement, p.body);
  assert.equal(p.root.querySelector("[role=button]"), null, "no renaming");
});

test("both ways of turning use the agents' animation; a turn back before the first is over leaves the front there", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { c, doc } = await env(t, { motion: true });
  const front = c.openSecretary("chat");
  const back = c.openSecretary("terminal");
  assert.ok(front.root.classList.contains("flip-out") && !front.root.hidden, "still seen while it turns"); assert.ok(back.root.classList.contains("flip-in"));
  t.mock.timers.tick(100);
  assert.equal(c.openSecretary("standup"), front);
  assert.ok(front.root.classList.contains("flip-in") && !front.root.classList.contains("flip-out")); assert.ok(back.root.classList.contains("flip-out"));
  t.mock.timers.tick(5000);
  assert.equal(front.root.hidden, false); assert.equal(back.root.isConnected, false);
  c.openSecretary("terminal"); t.mock.timers.tick(5000);
  assert.equal(front.root.hidden, true);
  c.close(); assert.equal(doc.querySelector(".convo"), null, "both sides are gone");
});

test("kept over a tab change and a turn: draft, note, scroll place, ticks, an op's error; a question is dropped", async (t) => {
  const items = ["i1", "i2"].map((id) => ({ id, status: "open", room: "r1", space: "api", title: id, detail: "", refs: [] }));
  const { c, dom } = await env(t, { sec: { standup: { ...IDLE, id: "s1", phase: "picking", items } } });
  const p = c.openSecretary(), Event = dom.window.Event;
  p.root.querySelector("input[type=checkbox]").click(); p._note("no luck", "err");
  p.root.querySelector(".standup-drop").click(); assert.ok(p.asking);
  c.openSecretary("chat"); await tick();
  assert.equal(p.asking, null);
  const box = p.chat.body; let size = 1000, top = 0;
  Object.defineProperties(box, { scrollHeight: { get: () => (box.closest("[hidden]") ? 0 : size) }, clientHeight: { get: () => 200 }, scrollTop: { get: () => top, set: (v) => { top = v; } } });
  chat(p).value = "half a line"; chat(p).dispatchEvent(new Event("input")); p.chat._note("not sent", "err");
  top = 300; box.dispatchEvent(new Event("scroll"));
  for (const go of [() => c.openSecretary("standup"), () => c.openSecretary("terminal")]) {
    go(); top = 0; size = 1200;
    assert.equal(c.openSecretary("chat"), p); await tick();
    assert.equal(top, 300); assert.equal(chat(p).value, "half a line"); assert.equal(p.chat.noteEl.textContent, "not sent");
  }
  top = 1000; box.dispatchEvent(new Event("scroll"));   // at the end: it stays at the end
  c.openSecretary("standup"); size = 1500; top = 0; c.openSecretary("chat"); assert.equal(top, 1500);
  c.openSecretary("terminal"); c.openSecretary("standup");
  assert.deepEqual([...p.root.querySelectorAll("input[type=checkbox]")].map((x) => x.checked), [false, true]);
  assert.match(p.root.querySelector(".standup-note").textContent, /no luck/);
});

test("a message sent as the panel turns over is cleared from the box when it has gone out", async (t) => {
  const { c, drafts, dom } = await env(t);
  let done; const request = c.request; c.request = (op, a) => (op === "send" ? new Promise((r) => { done = r; }) : request(op, a));
  const p = c.openSecretary("chat");
  chat(p).value = "hello"; chat(p).dispatchEvent(new dom.window.Event("input")); p.chat.sendBtn.click();
  c.openSecretary("terminal"); done({ ok: true }); await tick();
  c.openSecretary("chat"); assert.equal(chat(p).value, ""); assert.equal(drafts.get(SECRETARY), "");
});

// ---- a message on its way while their terminal changes ----

/** "hello" typed and sent, the answer not there yet. settle(how, x): "ok" | "no". */
async function sending(t) {
  const e = await env(t), { c, dom } = e, request = c.request;
  let answer; c.request = (op, a) => (op === "send" ? new Promise((ok, no) => { answer = { ok, no }; }) : request(op, a));
  const p = c.openSecretary("chat");
  const type = (x) => { chat(p).value = x; chat(p).dispatchEvent(new dom.window.Event("input")); };
  type("hello"); p.chat.sendBtn.click();
  return { ...e, p, type, note: () => p.chat.noteEl.textContent, settle: async (how, x) => { answer[how](x); await tick(); } };
}
const GONE = { status: "starting", person: null }, NEW = { status: "ready", person: { ...PERSON, address: "tsec2" } };

test("sent as their terminal changed: gone out, the box and the draft are cleared, before or after the new one is there", async (t) => {
  for (const steps of [[GONE], [GONE, NEW], [NEW]]) {
    const e = await sending(t); for (const s of steps) e.patch(s);
    await e.settle("ok", { ok: true });
    assert.deepEqual([chat(e.p).value, e.drafts.get(SECRETARY), e.note()], ["", "", "已发送"]);
    e.patch(NEW); assert.equal(chat(e.p).value, ""); assert.equal(chat(e.p).disabled, false);
  }
});

test("sent as their terminal changed: what was typed since stays", async (t) => {
  const e = await sending(t); e.patch(NEW); e.type("hello, and more");
  await e.settle("ok", null);
  assert.deepEqual([chat(e.p).value, e.drafts.get(SECRETARY)], ["hello, and more", "hello, and more"]);
});

test("sent as their terminal changed: refused or failed, the text stays and the error is told, also once the new one is there", async (t) => {
  for (const [how, x, why] of [["ok", { ok: false, error: "gone away" }, /没有发出：gone away/], ["no", new Error("no such terminal"), /没有发出：no such terminal/], ["no", new Error("not connected"), /没有发出/]]) {
    for (const steps of [[GONE], [GONE, NEW]]) {
      const e = await sending(t); for (const s of steps) e.patch(s);
      await e.settle(how, x);
      assert.match(e.note(), why);
      e.patch(NEW);
      assert.match(e.note(), why); assert.deepEqual([chat(e.p).value, e.drafts.get(SECRETARY)], ["hello", "hello"]);
      e.patch(GONE); e.patch({ ...NEW, person: { ...PERSON, address: "tsec3" } }); assert.match(e.note(), why);
      e.p.chat.sendBtn.click(); await e.settle("ok", null); assert.deepEqual([chat(e.p).value, e.note()], ["", "已发送"]);
    }
  }
});

test("sent as their terminal changed, and the connection broke: it says that nobody knows, with no way to a terminal that is gone", async (t) => {
  const e = await sending(t); e.patch(NEW);
  await e.settle("no", new Error("connection closed"));
  assert.match(e.note(), /不确定/); assert.equal(e.p.chat.noteEl.querySelector("button"), null);
  assert.equal(chat(e.p).value, "hello");
});

test("the panel closes while a message is on its way: gone out, it is no draft any more", async (t) => {
  const e = await sending(t); e.c.close(SECRETARY);
  await e.settle("ok", null);
  assert.equal(e.drafts.get(SECRETARY), "");
  const f = await sending(t); f.c.close(SECRETARY); f.drafts.set(SECRETARY, "another one");
  await f.settle("ok", null);
  assert.equal(f.drafts.get(SECRETARY), "another one");
});

test("the draft shows also when the panel opens on Chat while they have no terminal, and is there for the next one", async (t) => {
  const { c, drafts, patch } = await env(t, { sec: GONE });
  drafts.set(SECRETARY, "half a line");
  const p = c.openSecretary("chat");
  assert.deepEqual([chat(p).value, chat(p).disabled], ["half a line", true]);
  patch(NEW); assert.deepEqual([chat(p).value, chat(p).disabled], ["half a line", false]);
  assert.deepEqual([...drafts.keys()], [SECRETARY], "none under a terminal's address");
});

test("a ChatView with a draft key keeps its draft under it, whatever the address", async (t) => {
  await env(t);
  const { ChatView } = await import("../renderer/ui/conversation.js"), kept = new Map([["k", "old"]]);
  const v = new ChatView({ getState: () => ({ people: [], inbox: [] }), request: async () => [], drafts: { get: (a) => kept.get(a) ?? "", set: (a, x) => kept.set(a, x) }, draftKey: "k" });
  v._buildChat(document.createElement("div")); v._enter("t9");
  assert.equal(v.input.value, "old");
  v.input.value = "new"; v.input.dispatchEvent(new document.defaultView.Event("input"));
  assert.deepEqual([...kept], [["k", "new"]]);
});

test("dots: a new list or report on the Standup tab, an ask on Chat, never on the tab that is open; none moves the person", async (t) => {
  const { c, patch, state, shown } = await env(t);
  const list = { ...IDLE, id: "s1", phase: "picking", unseen: true }, p = c.openSecretary("chat");
  const dots = () => tabs(p).map((b) => b.classList.contains("news"));
  assert.deepEqual(dots(), [false, false]);
  patch({ standup: list }); assert.deepEqual(dots(), [true, false]); assert.match(tabs(p)[0].title, /列表/);
  state.inbox = [ASK]; c.update(); assert.deepEqual(dots(), [true, false], "the list still waits beside an ask");
  assert.equal(shown(), "chat");
  c.openSecretary("standup"); assert.deepEqual(dots(), [false, true]);
  assert.ok(p.root.querySelector("[data-tab=standup] .ap-buttons"), "answered on either tab");
  c.openSecretary("chat"); assert.ok(p.root.querySelector("[data-tab=chat] .ap-buttons"));
  assert.equal(p.root.querySelectorAll(".convo-approval").length, 1);
});

test("their terminal goes away: the front stays or comes back; Chat says why and keeps the draft", async (t) => {
  for (const view of ["chat", "terminal"]) {
    const { c, shown, patch, doc, dom, calls } = await env(t);
    let p = c.openSecretary("chat"); await tick();
    chat(p).value = "shorter, please"; chat(p).dispatchEvent(new dom.window.Event("input"));
    c.open("t1"); c.openSecretary(view); await tick();
    patch({ status: "starting", person: null });
    assert.equal(shown(), "chat"); assert.equal(c.pinned, p); assert.equal(c.address, SECRETARY); assert.equal(p.chat.address, null);
    assert.deepEqual(c.addresses, [SECRETARY, "t1"]);
    if (view === "chat") assert.ok(p.root.contains(doc.activeElement), "the focus stays in the panel");
    const pane = p.root.querySelector("[role=tabpanel][data-tab=chat]");
    assert.match(pane.textContent, /正在启动/); assert.equal(chat(p).disabled, true); assert.equal(chat(p).value, "shorter, please");
    patch({ status: "failed", error: "no such program" });
    assert.match(pane.textContent, /no such program/);
    calls.length = 0;
    patch({ status: "ready", error: null, person: { ...PERSON, address: "tsec2" } });
    assert.equal(chat(p).disabled, false); assert.equal(chat(p).value, "shorter, please"); assert.equal(p.chat.address, "tsec2");
    assert.deepEqual(calls.filter((x) => x[0] === "posts").map((x) => x[1].address), ["tsec2"]);
    if (view === "chat") assert.equal(doc.activeElement, chat(p), "and the cursor is back in the box");
    c.close(); c.openSecretary();
    assert.equal(shown(), view, "the side they had chosen is not forgotten");
  }
});

test("Chat can be opened while they start", async (t) => {
  const { c, shown } = await env(t, { sec: { status: "starting", person: null } });
  const p = c.openSecretary("chat");
  assert.equal(shown(), "chat"); assert.match(p.root.querySelector("[role=tabpanel][data-tab=chat]").textContent, /正在启动/);
  c.openSecretary("terminal"); assert.equal(shown(), "chat", "no terminal yet");
});

test("a new address under the terminal never leaves two panels; a folded one stays folded and takes no focus", async (t) => {
  const { c, shown, patch, folded, doc } = await env(t);
  c.openSecretary("terminal"); c.open("t1"); c.openSecretary(); c.fold();
  const before = doc.activeElement;
  assert.equal(c.address, "t1");
  patch({ person: { ...PERSON, address: "tsec2" } });
  assert.equal(shown(), "standup");
  assert.deepEqual(folded(), [SECRETARY]);
  assert.equal(c.address, "t1"); assert.equal(doc.activeElement, before);
  assert.equal(c.open("tsec")?.address, SECRETARY, "an old notification's address");
});

test("an address they once had that is an agent's now is the agent's", async (t) => {
  const { c, state, patch } = await env(t);
  c.openSecretary("chat");
  patch({ person: { ...PERSON, address: "tsec2" } });
  state.people = [...state.people, { address: "tsec", room: "r1", name: "New", state: "idle", since: 1 }]; c.update();
  assert.equal(c.isSecretary("tsec"), false);
  c.close(SECRETARY);
  assert.equal(c.open("tsec").input.placeholder.includes("New"), true);
  assert.equal(c.pinned, null);
});

test("fold with room for one drawer: the agent's that opens in its place becomes active", async (t) => {
  const { c, folded } = await env(t, { width: 700 });
  c.open("t2"); c.open("t1"); c.openSecretary();
  assert.deepEqual(folded().sort(), ["t1", "t2"]);
  assert.equal(c.fold(), true);
  assert.deepEqual(folded().sort(), ["secretary", "t2"]);
  assert.equal(c.address, "t1");
});

test("their program exits while the terminal is up: the front, not an empty place", async (t) => {
  const { c, shown, exit } = await env(t);
  c.openSecretary("chat"); c.openSecretary("terminal"); await tick();
  exit("exited");
  assert.equal(shown(), "chat");
});

test("turned off, or a backend without a secretary: the panel closes and does not open", async (t) => {
  const { c, shown, patch, state, closed, doc } = await env(t);
  for (const view of ["standup", "chat", "terminal"]) {
    patch({ enabled: true, status: "ready", person: PERSON, standup: IDLE });
    c.openSecretary(view); assert.equal(shown(), view);
    patch({ enabled: false, status: "off", person: null, standup: null });
    assert.equal(shown(), null); assert.equal(c.openSecretary(), null); assert.equal(doc.querySelector(".convo"), null);
  }
  assert.equal(closed.length, 3);
  delete state.secretary; c.update();
  assert.equal(c.openSecretary(), null); assert.equal(c.open(SECRETARY), null);
  assert.equal(c.isOpen, false);
});

test("the chat and the terminal find the secretary: posts, attach, a seen reply on the Chat tab only", async (t) => {
  const { c, calls, patch } = await env(t);
  const of = (op) => calls.filter((x) => x[0] === op);
  const p = c.openSecretary(); await tick(); assert.deepEqual(of("posts"), [], "not before Chat is shown");
  patch({ person: { ...PERSON, state: "done", since: 5 } });
  assert.deepEqual(of("mark_seen"), []);
  p.chat.request = async (op, a) => { calls.push([op, a]); return op === "posts" ? [{ id: "a", at: 1, kind: "done", markdown: "Hi" }] : null; };
  c.openSecretary("chat"); await tick(); await tick();
  assert.deepEqual(of("posts")[0], ["posts", { address: "tsec" }]); assert.equal(chat(p).disabled, false);
  assert.deepEqual(of("mark_seen"), [["mark_seen", { address: "tsec" }]]);
  c.openSecretary("terminal"); await tick();
  assert.deepEqual(of("attach"), [["attach", "tsec"]]);
  calls.length = 0; c.openSecretary("chat"); await tick();
  assert.deepEqual(of("posts")[0], ["posts", { address: "tsec", check: true }], "another session may have been resumed there");
});

test("a history that may have changed in the terminal is checked when Chat is next shown, also by way of Standup", async (t) => {
  const { c, calls } = await env(t);
  const posts = () => calls.filter((x) => x[0] === "posts").map((x) => x[1].check === true);
  c.openSecretary("terminal"); c.openSecretary("standup"); await tick(); assert.deepEqual(posts(), []);
  c.openSecretary("chat"); await tick(); assert.deepEqual(posts(), [true]);
  c.openSecretary("standup"); c.openSecretary("chat"); await tick(); assert.deepEqual(posts(), [true], "once");
});

test("a front that comes back into a strip is not marked as the active drawer", async (t) => {
  const { c, patch } = await env(t);
  c.open("t1"); const front = c.openSecretary("chat"); c.openSecretary("terminal"); c.fold(); assert.equal(c.address, "t1");
  patch({ status: "starting", person: null });
  assert.equal(c.pinned, front); assert.equal(front.root.classList.contains("active"), false); assert.ok(front.root.classList.contains("folded"));
});

test("the strip glows for an ask and for an unseen list, on both sides; a click on it shows the list", async (t) => {
  const { c, shown, patch, state } = await env(t);
  const list = { ...IDLE, id: "s1", phase: "picking", unseen: true, items: [{ id: "i1", status: "done", room: "r1", space: "api", title: "T", detail: "", refs: [] }] };
  for (const view of ["standup", "chat", "terminal"]) {
    c.openSecretary(view); c.fold();
    assert.equal(c.panels[0].root.dataset.unread, "");
    patch({ standup: list });
    assert.equal(c.panels[0].root.dataset.unread, "done");
    c.panels[0].root.click();
    assert.equal(shown(), "standup");
    patch({ standup: IDLE });
  }
  c.openSecretary("chat"); c.fold();
  state.inbox = [ASK]; patch({ standup: list });
  assert.equal(c.panels[0].root.dataset.unread, "ask");
  c.panels[0].root.click();
  assert.equal(shown(), "chat", "the ask comes first");
});

test("a turn of theirs that ends lights the Chat tab without the focus, as it does an agent's drawer; the Standup tab not", async (t) => {
  const { c, patch } = await env(t);
  const p = c.openSecretary("chat"); c.open("t1");
  const turn = () => { patch({ person: { ...PERSON, state: "working", since: 2 } }); patch({ person: { ...PERSON, state: "idle", since: 3 } }); };
  turn(); assert.ok(p.root.classList.contains("finished"));
  c.openSecretary("standup"); assert.equal(p.root.classList.contains("finished"), false);
  c.open("t1"); turn(); assert.equal(p.root.classList.contains("finished"), false);
});

test("the backend hears that the Standup tab is watched, and not when Chat, the terminal or no panel is", async (t) => {
  const { c, calls } = await env(t);
  const watch = () => calls.filter((x) => x[0] === "secretary_watch").map((x) => x[1].on);
  c.openSecretary(); assert.deepEqual(watch(), [true]);
  tabs(c.pinned)[1].click(); assert.deepEqual(watch(), [true, false]);
  c.openSecretary("standup"); c.fold(); c.openSecretary(); c.openSecretary("terminal");
  assert.deepEqual(watch().slice(2), [true, false, true, false]);
  c.reconnected(); c.flip(); assert.deepEqual(watch().slice(6), [true]);
  c.close(); assert.deepEqual(watch().slice(7), [false]);
});

test("a list that is ready while Chat is open is seen once the Standup tab is", async (t) => {
  const { c, calls, patch } = await env(t);
  const seen = () => calls.filter((x) => x[0] === "secretary_standup" && x[1].do === "seen").length;
  c.openSecretary("chat"); patch({ standup: { ...IDLE, id: "s1", phase: "picking", unseen: true } });
  assert.equal(seen(), 0); c.openSecretary("standup"); assert.equal(seen(), 1);
});

test("ticks are kept over closing", async (t) => {
  const items = ["i1", "i2"].map((id) => ({ id, status: "done", room: "r1", space: "api", title: id, detail: "", refs: [] }));
  const { c } = await env(t, { sec: { standup: { ...IDLE, id: "s1", phase: "picking", items } } });
  const ticks = () => [...c.panels[0].root.querySelectorAll("input[type=checkbox]")].map((x) => x.checked);
  c.openSecretary(); c.panels[0].root.querySelector("input[type=checkbox]").click();
  assert.deepEqual(ticks(), [false, true]);
  c.close(); c.openSecretary(); assert.deepEqual(ticks(), [false, true]);
});

// ---- what a pick opens ----

test("secretaryPick: an ask opens the chat, a ready list or report Standup, else the view used last", () => {
  const st = (over = {}, inbox = []) => ({ people: [], inbox, secretary: secretary(over) });
  assert.equal(secretaryPick(st()), undefined);
  assert.equal(secretaryPick(st({}, [ASK])), "chat");
  assert.equal(secretaryPick(st({ person: { ...PERSON, state: "blocked" } })), "chat");
  const list = { ...IDLE, phase: "picking", unseen: true };
  assert.equal(secretaryPick(st({ standup: list })), "standup");
  assert.equal(secretaryPick(st({ standup: list }, [ASK])), "chat");
  assert.deepEqual([st(), st({ standup: list }), st({ standup: { ...list, phase: "ready" } }), st({ standup: list }, [ASK]), {}].map(secretaryNews), [null, "list", "report", "ask", null]);
});

test("views: standup is a view of the secretary only, and theirs is standup until another is chosen", () => {
  const m = new Map(), v = new AgentViews({ storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, x) => m.set(k, x) } });
  assert.equal(v.viewFor(SECRETARY, "terminal"), "standup");
  v.set("t1", "standup"); assert.equal(v.get("t1"), null);
  v.set(SECRETARY, "standup"); assert.equal(v.get(SECRETARY), "standup");
  assert.equal(v.tab(), "standup");
  v.set(SECRETARY, "chat"); assert.equal(v.viewFor(SECRETARY), "chat");
  v.set(SECRETARY, "terminal"); assert.equal(v.viewFor(SECRETARY), "terminal"); assert.equal(v.tab(), "chat", "what the terminal turns back to, also after a restart");
});

test("Space keeps ticking a tick box of the list; elsewhere it still shows the name tags", () => {
  const { document } = new JSDOM('<aside class="convo secretary"><input type="checkbox" id="a"><button id="b"></button></aside><input type="checkbox" id="c"><input id="d">').window;
  const at = (id) => takesSpace(document.getElementById(id));
  assert.deepEqual([at("a"), at("b"), at("c"), at("d"), takesSpace(document.body)], [true, false, false, true, false]);
});
