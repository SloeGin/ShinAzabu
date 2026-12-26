// The Standup tab of the secretary's panel: every phase, the ticks, the ops it sends and when it says that it was seen.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { SECRETARY } from "../renderer/secretary.js";
import { GUARD_MS, Dock } from "../renderer/ui/dock.js";
import { demoWorld, fakeOps } from "../renderer/fakeworld.js";

const tick = () => new Promise((r) => setImmediate(r));
const AT = new Date(2026, 11, 21, 14, 5).getTime(), MIN = 60_000;
const IDLE = { id: null, phase: "idle", from: null, to: null, items: [], leftOut: [], report: null, madeAt: null, error: null, empty: null, unseen: false };
const item = (id, status, title = `T-${id}`, more = {}) => ({ id, status, room: "r1", space: "api", title, detail: "", refs: ["r"], ...more });
const LIST = { ...IDLE, id: "s1", phase: "picking", from: AT, to: AT + 60 * MIN, items: [item("i1", "done"), item("i2", "done"), item("i3", "open"), item("i4", "open")] };
const PERSON = { address: "tsec", room: null, kind: "secretary", name: "秘书", app: "claude-code", state: "idle", since: 1 };
const ASK = { address: "tsec", kind: "ask", since: 1, readable: true, question: "Write the file?", askId: "k", options: [{ key: "1", label: "Yes", kind: "yes" }, { key: "2", label: "No", kind: "no" }] };

async function env(t, { standup = IDLE, request = null, copy = null, focusWindow = true, memo = {}, ...sec } = {}) {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div><button id=away></button></body>");
  globalThis.document = dom.window.document;
  const { SecretaryPanel } = await import("../renderer/ui/standup.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const calls = [], switched = [], copied = [], clock = { now: AT }, ref = { connected: true, window: focusWindow };
  const st = { rooms: [], people: [], inbox: [], secretary: { enabled: true, app: "claude", spaces: { r1: 1 }, status: "ready", error: null, person: PERSON, standup, ...sec } };
  const spaces = { n: 0 };
  const make = () => new SecretaryPanel({
    memo, host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window), win: dom.window,
    request: request ?? (async (op, args) => { calls.push([op, args]); return null; }), connected: () => ref.connected,
    onSwitch: (a, v) => switched.push([a, v]), onSpaces: () => { spaces.n++; }, now: () => clock.now,
    copy: copy ?? (async (x) => { copied.push(x); }), windowFocused: () => ref.window,
  });
  const panel = make();
  t.after(() => panel.close());
  panel.open();
  const root = panel.root, q = (s) => root.querySelector(s), all = (s) => [...root.querySelectorAll(s)];
  const button = (text) => all("button").find((b) => b.textContent === text);
  const set = (over) => { st.secretary = { ...st.secretary, standup: { ...st.secretary.standup, ...over } }; panel.update(); };
  const setSec = (over) => { st.secretary = { ...st.secretary, ...over }; panel.update(); };
  const row = (id) => all(".standup-item").find((x) => x.dataset.item === id);
  const press = (el, detail = 1) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, detail }));
  const ops = () => calls.filter((c) => c[0] === "secretary_standup").map((c) => c[1]);
  const watch = () => calls.filter((c) => c[0] === "secretary_watch").map((c) => c[1].on);
  return { make, watch, dom, doc: dom.window.document, panel, st, ref, calls, ops, switched, copied, clock, spaces, root, q, all, button, set, setSec, row, press };
}

test("idle: Prepare standup, and since when", async (t) => {
  const e = await env(t);
  assert.equal(e.panel.address, SECRETARY); assert.equal(e.panel.isOpen, true); assert.equal(e.panel.composing, false);
  assert.match(e.root.textContent, /过去 24 小时/);
  e.set({ from: AT });
  assert.match(e.root.textContent, /12\/21.*14:05/);
  e.button("准备 standup").click(); await tick();
  assert.deepEqual(e.ops(), [{ do: "prepare" }]);
});

test("idle and empty: nothing allowed leads to the Spaces list, nothing recorded says so", async (t) => {
  const e = await env(t, { standup: { ...IDLE, empty: "no-spaces", from: AT, to: AT + 1 } });
  assert.match(e.root.textContent, /还没有允许/);
  e.button("打开空间列表").click();
  assert.equal(e.spaces.n, 1);
  e.set({ empty: "nothing" });
  assert.match(e.root.textContent, /没有可以汇报的/); assert.equal(e.button("打开空间列表"), undefined);
  assert.ok(e.button("重新准备"));
});

test("nothing new beside the last report: both are there, and Copy", async (t) => {
  const ready = { ...IDLE, id: "s1", phase: "ready", from: AT, to: AT + 1, report: "# One", madeAt: AT - 60 * MIN };
  const e = await env(t, { standup: ready });
  assert.doesNotMatch(e.root.textContent, /没有新的工作/);
  e.set({ empty: "nothing" });
  assert.match(e.root.textContent, /没有新的工作可以汇报/); assert.equal(e.q(".md h1").textContent, "One");
  assert.ok(e.button("复制") && e.button("重新准备"));
});

test("each step says which one runs, and the terminal is one click away", async (t) => {
  const e = await env(t, { standup: { ...IDLE, id: "s1", phase: "collecting", from: AT, to: AT } });
  const live = e.q("[role=status]");
  for (const [phase, text] of [["collecting", /收集/], ["listing", /列表/], ["reporting", /报告/]]) {
    e.set({ phase });
    assert.match(live.textContent, text); assert.equal(live.isConnected, true, "one live region, so that it is read out");
    assert.equal(e.button("准备 standup"), undefined); assert.equal(e.button("重新准备"), undefined);
  }
  e.button("打开终端").click();
  assert.deepEqual(e.switched, [[SECRETARY, "terminal"]]);
  e.setSec({ person: null, status: "starting" });
  assert.equal(e.button("打开终端").disabled, true);
});

test("picking: grouped, with their space, all ticked; the report gets the ticked ids only", async (t) => {
  const e = await env(t, { standup: LIST });
  assert.deepEqual(e.all(".standup-group").map((g) => [g.querySelector(".standup-group-title").textContent, [...g.querySelectorAll(".standup-item")].map((x) => x.dataset.item)]),
    [["已完成", ["i1", "i2"]], ["没做完", ["i3", "i4"]]]);
  assert.match(e.row("i1").textContent, /api/);
  assert.deepEqual(e.all("input[type=checkbox]").map((x) => x.checked), [true, true, true, true]);
  for (const id of ["i1", "i4"]) e.row(id).querySelector("input").click();
  e.button("生成报告").click(); await tick();
  assert.deepEqual(e.ops(), [{ do: "report", ids: ["i2", "i3"] }]);
});

test("ticks survive every update, belong to their list, and none ticked disables the report", async (t) => {
  const e = await env(t, { standup: LIST });
  const box = (id) => e.row(id).querySelector("input"), ticks = () => e.all("input[type=checkbox]").map((x) => x.checked);
  box("i2").click();
  e.st.people = [{ address: "t1" }]; e.panel.update();
  e.set({ items: LIST.items.filter((x) => x.id !== "i4") });
  assert.deepEqual(ticks(), [true, false, true]);
  for (const id of ["i1", "i3"]) box(id).click();
  assert.equal(e.button("生成报告").disabled, true);
  box("i1").click();
  assert.equal(e.button("生成报告").disabled, false);
  e.set({ ...LIST, id: "s2" });
  assert.deepEqual(ticks(), [true, true, true, true], "a new list starts afresh");
});

test("an update that changes nothing here leaves the elements, and one that does keeps the focus", async (t) => {
  const e = await env(t, { standup: LIST });
  const box = e.row("i2").querySelector("input"); box.focus();
  e.setSec({ person: { ...PERSON, state: "working" } });
  assert.equal(e.row("i2").querySelector("input"), box, "a click is not eaten by a redraw");
  e.set({ items: LIST.items.slice(1) });
  assert.equal(e.doc.activeElement, e.row("i2").querySelector("input"));
  e.set({ ...LIST, phase: "reporting" });
  assert.ok(e.root.contains(e.doc.activeElement), "gone: still in the panel");
});

test("drop: only on unfinished items, on the second click, and the click after it does nothing", async (t) => {
  const e = await env(t, { standup: LIST });
  const drop = (id) => e.row(id).querySelector("button");
  assert.equal(drop("i1"), null); assert.equal(drop("i3").textContent, "去掉");
  e.press(drop("i3"));
  assert.equal(drop("i3").textContent, "确认去掉");
  assert.match(e.doc.getElementById(drop("i3").getAttribute("aria-describedby")).textContent, /再点一次/);
  e.press(drop("i3"), 2); await tick();
  assert.deepEqual(e.ops(), [], "a double click is not a yes");
  e.clock.now += GUARD_MS;
  e.press(drop("i3")); await tick();
  assert.deepEqual(e.ops(), [{ do: "drop", itemId: "i3" }]);
  e.set({ items: LIST.items.filter((x) => x.id !== "i3") });
  // the second click of a double click lands on what moved up
  e.press(drop("i4"), 2); e.press(e.row("i4").querySelector("input"), 2); e.press(e.button("生成报告"), 2); await tick();
  assert.equal(drop("i4").textContent, "去掉"); assert.equal(e.row("i4").querySelector("input").checked, true);
  assert.equal(e.ops().length, 1);
  e.clock.now += GUARD_MS;
  e.press(drop("i4")); assert.equal(drop("i4").textContent, "确认去掉");
  e.panel.root.classList.add("folded"); e.panel.layoutChanged(); e.panel.root.classList.remove("folded"); e.panel.layoutChanged();
  assert.equal(drop("i4").textContent, "去掉", "the question does not outlive folding");
});

test("one op at a time: clicks while it runs are ignored, a refusal is told and can be tried again", async (t) => {
  let fail; const sent = [];
  const e = await env(t, { standup: LIST, request: (op, a) => { sent.push(a); return new Promise((_, no) => { fail = no; }); } });
  e.press(e.button("生成报告")); e.press(e.button("生成报告"), 2); e.press(e.button("重新准备"));
  assert.equal(sent.length, 1);
  assert.equal(e.button("生成报告").disabled, true);
  fail(new Error("现在没有等待选择的列表")); await tick(); await tick();
  assert.match(e.q(".standup-note").textContent, /没有等待选择/);
  e.press(e.button("生成报告"));
  assert.equal(sent.length, 2);
  fail(new Error("timeout: secretary_standup")); await tick(); await tick();
  assert.match(e.q(".standup-note").textContent, /不确定/);
});

test("a double click whose first answer is already there does not send twice; a held Enter does not click again", async (t) => {
  const e = await env(t, { standup: LIST });
  e.press(e.button("生成报告")); await tick(); await tick();
  e.press(e.button("生成报告"), 2); await tick();
  assert.equal(e.ops().length, 1);
  const key = new e.dom.window.KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true });
  e.button("重新准备").dispatchEvent(key);
  assert.equal(key.defaultPrevented, true);
});

test("a list with nothing in it offers only Prepare again, and shows what was left out", async (t) => {
  const e = await env(t, { standup: { ...LIST, items: [], leftOut: [{ id: "l1", space: "api", name: "Bo", at: AT, line: "Said hello" }] } });
  assert.equal(e.button("生成报告"), undefined);
  assert.ok(e.button("重新准备"));
  assert.match(e.q("details.standup-left").textContent, /Said hello/);
});

test("left out: folded, one line each as text only, its own text for an unreadable reply; also beside the report", async (t) => {
  const leftOut = [{ id: "l1", space: "api", name: "Bo", at: AT, line: "<b>x</b>" }, { id: "l2", space: "web", name: "Cy", at: AT, line: "" }];
  const e = await env(t, { standup: { ...LIST, leftOut } });
  const d = () => e.q("details.standup-left");
  assert.equal(d().open, false);
  assert.match(d().querySelector("summary").textContent, /2/);
  const lines = [...d().querySelectorAll("li")];
  assert.match(lines[0].textContent, /api.*Bo.*14:05.*<b>x<\/b>/s); assert.equal(lines[0].querySelector("b"), null);
  assert.match(lines[1].textContent, /web.*Cy.*没有读到/s);
  assert.equal(d().querySelector("input"), null);
  d().open = true; d().dispatchEvent(new e.dom.window.Event("toggle"));
  e.set({ items: LIST.items.slice(1) });
  assert.equal(d().open, true, "stays open over a redraw");
  e.set({ phase: "ready", report: "# R", madeAt: AT });
  assert.equal(d().querySelectorAll("li").length, 2);
  e.set({ leftOut: [] }); assert.equal(d(), null);
});

test("titles and details are text; the report goes through Markdown, its links through the backend", async (t) => {
  const e = await env(t, { standup: { ...LIST, items: [item("i1", "done", "<img src=x>", { detail: "<i>d</i>" })] } });
  assert.match(e.row("i1").textContent, /<img src=x>.*<i>d<\/i>/s);
  assert.equal(e.row("i1").querySelector("img, i"), null);
  e.set({ phase: "ready", madeAt: AT, report: "## Finished\n\n- **api**: [x](https://x.io)\n\n<script>1</script>" });
  assert.equal(e.q(".md h2").textContent, "Finished"); assert.equal(e.q(".md script"), null);
  e.press(e.q(".md a")); await tick();
  assert.deepEqual(e.calls.at(-1), ["open_url", { url: "https://x.io/" }]);
});

test("the report: Copy takes its Markdown and says so; a changed report shows", async (t) => {
  let deny = false; const copied = [];
  const e = await env(t, { standup: { ...LIST, phase: "ready", report: "# One\n\n- a", madeAt: AT }, copy: async (x) => { if (deny) throw new Error("denied"); copied.push(x); } });
  e.button("复制").click(); await tick();
  assert.deepEqual(copied, ["# One\n\n- a"]);
  assert.match(e.q(".standup-note").textContent, /已复制/);
  deny = true; e.button("复制").click(); await tick();
  assert.match(e.q(".standup-note").textContent, /denied/);
  e.set({ report: "# Two" }); assert.equal(e.q(".md h1").textContent, "Two");
});

test("Copied does not outlive the panel; an error does", async (t) => {
  let deny = false; const memo = {};
  const e = await env(t, { memo, standup: { ...LIST, phase: "ready", report: "# One", madeAt: AT }, copy: async () => { if (deny) throw new Error("denied"); } });
  const again = () => { const p = e.make(); t.after(() => p.close()); p.open(); return p; };
  e.button("复制").click(); await tick(); assert.match(e.q(".standup-note").textContent, /已复制/);
  e.panel.close();
  const b = again(); assert.equal(b.root.querySelector(".standup-note").textContent, "");
  deny = true; await b._copy(); b.close();
  assert.match(again().root.querySelector(".standup-note").textContent, /denied/);
});

test("within 30 minutes of a report, preparing again says that it replaces it", async (t) => {
  const e = await env(t, { standup: { ...LIST, phase: "ready", report: "# R", madeAt: AT } });
  assert.match(e.root.textContent, /替换/);
  e.clock.now = AT + 30 * MIN + 1; e.panel.update();
  assert.doesNotMatch(e.root.textContent, /替换/);
  e.button("重新准备").click(); await tick();
  assert.deepEqual(e.ops().at(-1), { do: "prepare" });
});

test("failed: the error, Retry and the terminal", async (t) => {
  const e = await env(t, { standup: { ...LIST, phase: "failed", error: "秘书没有及时完成" } });
  assert.match(e.root.textContent, /秘书没有及时完成/);
  e.button("打开终端").click(); assert.deepEqual(e.switched, [[SECRETARY, "terminal"]]);
  e.button("重试").click(); await tick();
  assert.deepEqual(e.ops(), [{ do: "retry" }]);
});

test("starting, failed to start, no standup yet: told, and nothing breaks", async (t) => {
  const e = await env(t, { standup: null, person: null, status: "starting" });
  assert.match(e.root.textContent, /正在启动/);
  e.setSec({ status: "failed", error: "claude: not found", standup: IDLE });
  assert.match(e.root.textContent, /claude: not found/);
  assert.equal(e.button("准备 standup").disabled, true);
  e.setSec({ status: "ready", person: PERSON, error: null });
  assert.equal(e.button("准备 standup").disabled, false);
  e.ref.connected = false; e.panel.update();
  assert.equal(e.button("准备 standup").disabled, true);
});

test("an ask during a step is answered here, as in the chat", async (t) => {
  const e = await env(t, { standup: { ...LIST, phase: "reporting" }, request: async (op, a) => { e.calls.push([op, a]); return { ok: true }; } });
  assert.equal(e.q(".convo-approval").hidden, true);
  e.st.inbox = [ASK]; e.setSec({ person: { ...PERSON, state: "blocked" } });
  assert.equal(e.q(".convo-approval").hidden, false);
  assert.match(e.q(".ap-question").textContent, /Write the file/);
  e.q("button.ap-btn.yes").click(); await tick();
  assert.deepEqual(e.calls.at(-1), ["approve", { address: "tsec", want: "1", askId: "k" }]);
  assert.match(e.q(".convo-approval").textContent, /已回答/);
  e.st.inbox = [{ ...ASK, readable: false, askId: null }]; e.panel.update();
  e.q(".ap-to-term").click();
  assert.deepEqual(e.switched, [[SECRETARY, "terminal"]]);
});

test("seen: only unfolded, focused and with the window in front; once each", async (t) => {
  const e = await env(t, { standup: { ...LIST, unseen: true }, focusWindow: false });
  const seen = () => e.ops().filter((x) => x.do === "seen").length;
  assert.equal(e.root.dataset.unread, "done");
  e.panel.update(); assert.equal(seen(), 0, "no focus");
  e.panel.focusMain(); assert.equal(seen(), 0, "the window is not in front");
  e.ref.window = true;
  e.root.classList.add("folded"); e.dom.window.dispatchEvent(new e.dom.window.Event("focus")); assert.equal(seen(), 0, "a strip");
  e.root.classList.remove("folded"); e.panel.layoutChanged(); assert.equal(seen(), 1);
  e.panel.update(); e.doc.getElementById("away").focus(); e.panel.focusMain(); assert.equal(seen(), 1, "not again");
  e.set({ unseen: false }); assert.equal(e.root.dataset.unread, "");
  e.set({ phase: "ready", report: "# R", madeAt: AT, unseen: true }); assert.equal(seen(), 2, "the report is another thing");
});

test("seen: one that failed is sent again with the next update", async (t) => {
  let n = 0;
  const e = await env(t, { standup: { ...LIST, unseen: true }, request: async (op, a) => { if (a.do === "seen" && ++n === 1) throw new Error("closed"); return null; } });
  e.panel.focusMain(); await tick(); await tick();
  e.panel.update(); await tick(); e.panel.update();
  assert.equal(n, 2);
});

test("a click on the panel's blank space gives it the focus", async (t) => {
  const e = await env(t, { standup: LIST });
  e.doc.getElementById("away").focus();
  e.press(e.q(".convo-head"));
  assert.ok(e.root.contains(e.doc.activeElement));
});

// ---- fix round 1 ----

const PREPARE = [{ do: "prepare" }];
test("Prepare again on an untouched list takes one click; after a tick it asks, as Drop does", async (t) => {
  const plain = await env(t, { standup: LIST });
  plain.press(plain.button("重新准备")); await tick();
  assert.deepEqual(plain.ops(), PREPARE);

  const e = await env(t, { standup: LIST });
  e.row("i1").querySelector("input").click();
  e.press(e.button("重新准备"));
  const sure = () => e.button("确认重新准备");
  assert.match(e.doc.getElementById(sure().getAttribute("aria-describedby")).textContent, /再点一次.*勾选/);
  e.press(sure(), 2); await tick();
  assert.deepEqual(e.ops(), [], "a double click is not a yes");
  e.root.dispatchEvent(new e.dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  assert.equal(sure(), undefined, "Escape");
  e.press(e.button("重新准备"));
  e.root.classList.add("folded"); e.panel.layoutChanged(); e.root.classList.remove("folded"); e.panel.layoutChanged();
  assert.equal(sure(), undefined, "folding");
  e.press(e.button("重新准备")); e.clock.now += GUARD_MS;
  e.press(sure()); await tick();
  assert.deepEqual(e.ops(), PREPARE);
  e.set({ ...LIST, id: "s2" });
  e.press(e.button("重新准备")); await tick();
  assert.equal(e.ops().length, 1, "the quiet time after the confirm");
  e.clock.now += GUARD_MS;
  e.press(e.button("重新准备")); await tick();
  assert.equal(e.ops().length, 2, "a new list is untouched");
});

test("Prepare again asks after a drop, also when the last item went and only what was left out remains, and in a new view", async (t) => {
  const memo = {}, leftOut = [{ id: "l1", space: "api", name: "Bo", at: AT, line: "x" }];
  const e = await env(t, { memo, standup: { ...LIST, items: [item("i3", "open")], leftOut } });
  e.press(e.row("i3").querySelector("button")); e.clock.now += GUARD_MS; e.press(e.row("i3").querySelector("button")); await tick();
  e.set({ items: [] }); e.clock.now += GUARD_MS;
  e.press(e.button("重新准备")); assert.ok(e.button("确认重新准备"));
  e.panel.close();
  const p = e.make(); t.after(() => p.close()); p.open();
  const again = [...p.root.querySelectorAll("button")].find((b) => b.textContent === "重新准备");
  e.press(again);
  assert.ok([...p.root.querySelectorAll("button")].some((b) => b.textContent === "确认重新准备"));
  assert.equal(e.ops().filter((x) => x.do === "prepare").length, 0);
});

test("a refused drop does not count as a change of the list", async (t) => {
  const sent = [];
  const e = await env(t, { standup: LIST, request: async (op, a) => { if (op === "secretary_standup") sent.push(a.do); if (a.do === "drop") throw new Error("no"); return null; } });
  e.press(e.row("i3").querySelector("button")); e.clock.now += GUARD_MS; e.press(e.row("i3").querySelector("button")); await tick(); await tick();
  e.clock.now += GUARD_MS; e.press(e.button("重新准备")); await tick();
  assert.deepEqual(sent, ["drop", "prepare"]);
});

test("a question goes away by itself after GUARD_MS + 4 s, and with Escape", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const e = await env(t, { standup: LIST });
  const drop = () => e.row("i3").querySelector("button");
  drop().focus(); e.press(drop());
  t.mock.timers.tick(GUARD_MS);
  assert.equal(drop().classList.contains("arming"), false);
  t.mock.timers.tick(3999); assert.equal(drop().textContent, "确认去掉");
  t.mock.timers.tick(1); assert.equal(drop().textContent, "去掉");
  e.press(drop());
  const esc = new e.dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  let out = 0; e.doc.addEventListener("keydown", () => { out++; });
  drop().dispatchEvent(esc);
  assert.equal(drop().textContent, "去掉"); assert.equal(out, 0, "it does nothing else in the office");
  assert.equal(e.doc.activeElement, drop());
  e.clock.now += GUARD_MS; e.press(drop());
  assert.equal(drop().textContent, "确认去掉", "asks from the start"); assert.deepEqual(e.ops(), []);
});

test("after a confirmed drop even a single click on a tick box or its text does nothing for GUARD_MS", async (t) => {
  const e = await env(t, { standup: LIST });
  const drop = (id) => e.row(id).querySelector("button");
  e.press(drop("i3")); e.clock.now += GUARD_MS; e.press(drop("i3")); await tick();
  e.set({ items: LIST.items.filter((x) => x.id !== "i3") });
  const box = e.row("i4").querySelector("input");
  e.press(box); assert.equal(box.checked, true, "the box");
  e.press(e.row("i4").querySelector(".standup-title")); assert.equal(box.checked, true, "its text");
  e.clock.now += GUARD_MS;
  e.press(box); assert.equal(box.checked, false);
});

test("the focus after a confirmed drop: the next row, for the last one the one before, with none left the main button", async (t) => {
  const e = await env(t, { standup: LIST });
  const drop = (id) => e.row(id).querySelector("button");
  const go = async (id, items, over = {}) => {
    drop(id).focus(); e.press(drop(id)); e.clock.now += GUARD_MS; e.press(drop(id)); await tick(); await tick();
    e.set({ items, ...over }); e.clock.now += GUARD_MS;
  };
  await go("i3", [LIST.items[0], LIST.items[3]]);
  assert.equal(e.doc.activeElement, drop("i4"));
  await go("i4", [LIST.items[0]]);
  assert.equal(e.doc.activeElement, e.row("i1").querySelector("input"), "a finished row has only its tick box");
  e.set({ items: [LIST.items[2]] });
  await go("i3", [], { ...IDLE, empty: "nothing" });
  assert.equal(e.doc.activeElement, e.button("重新准备"));
  // the person went elsewhere meanwhile: the focus is not taken back
  e.set({ ...LIST, id: "s3" });
  drop("i3").focus(); e.press(drop("i3")); e.clock.now += GUARD_MS; e.press(drop("i3")); await tick(); await tick();
  e.doc.getElementById("away").focus();
  e.set({ items: LIST.items.slice(0, 2) });
  assert.equal(e.doc.activeElement.id, "away");
});

test("an op's error waits for the view to come back; an op on its way still blocks the others there", async (t) => {
  let fail; const memo = {}, sent = [];
  const e = await env(t, { memo, standup: LIST, request: (op, a) => (op === "secretary_standup" ? (sent.push(a), new Promise((_, no) => { fail = no; })) : Promise.resolve(null)) });
  e.press(e.button("生成报告")); e.panel.close();
  const back = e.make(); t.after(() => back.close()); back.open();
  const button = () => [...back.root.querySelectorAll("button")].find((b) => b.textContent === "生成报告"), note = (p) => p.root.querySelector(".standup-note").textContent;
  assert.equal(button().disabled, true);
  fail(new Error("disk full")); await tick(); await tick();
  assert.match(note(back), /disk full/); assert.equal(button().disabled, false);
  e.press(button()); back.close(); fail(new Error("still full")); await tick(); await tick();
  const third = e.make(); t.after(() => third.close()); third.open();
  assert.match(note(third), /still full/);
  e.st.secretary.standup = { ...LIST, id: "s2" }; third.update();
  assert.equal(note(third), "", "it was about the list before");
});

test("the replace hint shows wherever a standup can be prepared, for 30 minutes after the last report", async (t) => {
  const e = await env(t, { standup: { ...IDLE, madeAt: AT, from: AT } });
  for (const u of [IDLE, { ...IDLE, empty: "nothing" }, LIST, { ...LIST, phase: "failed", error: "x" }, { ...LIST, phase: "ready", report: "# R" }]) {
    e.set({ ...u, madeAt: AT }); assert.match(e.q(".standup-hint").textContent, /替换/, u.phase);
  }
  e.set({ ...LIST, phase: "listing", madeAt: AT }); assert.equal(e.q(".standup-hint").textContent, "", "nothing to press");
  e.set({ ...LIST, madeAt: AT });
  for (const x of e.all("input")) x.click();
  assert.match(e.q(".standup-hint").textContent, /至少选一个[^]*替换/);
  e.clock.now = AT + 30 * MIN + 1; e.panel.update();
  assert.doesNotMatch(e.q(".standup-hint").textContent, /替换/);
});

test("the backend is told when the tab is being watched: on changes only, and again after a reconnect", async (t) => {
  const e = await env(t, { standup: LIST });
  const later = () => new Promise((r) => setTimeout(r, 5)), away = e.doc.getElementById("away");
  const windowIs = (on) => { e.ref.window = on; e.dom.window.dispatchEvent(new e.dom.window.Event(on ? "focus" : "blur")); };
  e.panel.update(); assert.deepEqual(e.watch(), []);
  e.panel.focusMain(); e.panel.update(); e.row("i1").querySelector("input").focus(); await later();
  e.set({ items: LIST.items.slice(1) }); await later();
  assert.deepEqual(e.watch(), [true], "moving about in the panel, or a redraw, is no change");
  away.focus(); await later(); assert.deepEqual(e.watch(), [true, false]);
  e.panel.focusMain(); windowIs(false); e.panel.update(); await later(); windowIs(true);
  assert.deepEqual(e.watch().slice(2), [true, false, true]);
  e.root.classList.add("folded"); e.panel.layoutChanged(); e.root.classList.remove("folded"); e.panel.layoutChanged();
  assert.deepEqual(e.watch().slice(5), [false, true]);
  e.panel.reconnected(); assert.deepEqual(e.watch().slice(7), [true], "the new connection knows nothing");
  e.ref.connected = false; e.panel.update(); e.ref.connected = true; e.panel.update();
  assert.deepEqual(e.watch().slice(8), [true]);
  e.panel.close(); assert.deepEqual(e.watch().slice(9), [false]);
  await later(); assert.equal(e.watch().length, 10);
});

test("back in Standup before the old view has turned out: the old one's end neither stops the watching nor the redraws", async (t) => {
  const memo = {}, e = await env(t, { memo, standup: LIST });
  e.panel.focusMain();
  const back = e.make(); t.after(() => back.close()); back.open(); back.focusMain();
  await new Promise((r) => setTimeout(r, 5));
  const told = e.watch().length; assert.equal(e.watch().at(-1), true);
  e.panel.close();
  assert.equal(e.watch().length, told, "the old one says nothing any more");
  const report = [...back.root.querySelectorAll("button")].find((b) => b.textContent === "生成报告");
  e.press(report); await tick(); await tick();
  assert.equal([...back.root.querySelectorAll("button")].find((b) => b.textContent === "生成报告").disabled, false, "drawn again after the answer");
  back.close(); assert.deepEqual(e.watch().slice(told), [false]);
});

test("a drop whose answer was lost may have gone through: Prepare again asks", async (t) => {
  const e = await env(t, { standup: LIST, request: async (op, a) => { if (a.do === "drop") throw new Error("connection closed"); return null; } });
  const drop = () => e.row("i3").querySelector("button");
  e.press(drop()); e.clock.now += GUARD_MS; e.press(drop()); await tick(); await tick();
  e.clock.now += GUARD_MS; e.press(e.button("重新准备"));
  assert.ok(e.button("确认重新准备"));
});

test("a watch message lost on the way is sent again; a refused one is not", async (t) => {
  let error = "timeout: secretary_watch", n = 0;
  const e = await env(t, { standup: LIST, request: async (op) => { if (op === "secretary_watch") { n++; throw new Error(error); } return null; } });
  e.panel.focusMain(); await tick(); await tick();
  error = "unknown op secretary_watch"; e.panel.update(); await tick(); await tick();
  e.panel.update(); await tick(); assert.equal(n, 2);
});

test("the fake world: from the list to the report, through the view", async (t) => {
  let world = demoWorld(); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let e = null;
  const request = fakeOps(() => world, () => {}, { setWorld: (w) => { world = w; if (e) { e.st.secretary = w.secretary; e.panel.update(); } }, modEvery: 0 });
  e = await env(t, { ...world.secretary, request });
  const n = e.all(".standup-item").length; assert.ok(n > 3);
  e.button("生成报告").click(); await wait(1100);
  e.clock.now = Date.now(); e.panel.update();
  e.panel.focusMain(); assert.ok(e.q(".md h2")); assert.match(e.root.textContent, /替换/);
});

test("spaces list: a switch on its way is dimmed and busy, and keeps the focus", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>"); globalThis.document = dom.window.document;
  let done; const st = { rooms: [{ id: "r1", machine: null, name: "api" }], people: [], secretary: { enabled: true, spaces: {} } };
  const dock = new Dock({ host: dom.window.document.getElementById("ui"), getState: () => st, getFloor: () => null, request: () => new Promise((r) => { done = r; }), actions: {} });
  dock.toggleList(true);
  const sw = () => dock.list.querySelector('button[data-act="sec"]');
  assert.equal(sw().getAttribute("aria-busy"), null);
  sw().focus(); sw().click();
  assert.equal(sw().getAttribute("aria-busy"), "true"); assert.equal(sw().classList.contains("busy"), true);
  assert.equal(dom.window.document.activeElement, sw());
  done(null); await tick();
  assert.equal(sw().getAttribute("aria-busy"), null);
});

test("every Chinese text of the panel has its English", async () => {
  const fs = await import("node:fs"); const { EN } = await import("../renderer/i18n-en.js");
  for (const f of ["ui/standup.js", "ui/approval-box.js", "secretary.js"]) {
    const src = fs.readFileSync(new URL(`../renderer/${f}`, import.meta.url), "utf8");
    for (const [, key] of src.matchAll(/\bt\("((?:[^"\\]|\\.)*)"/g)) assert.ok(Object.hasOwn(EN, key), `${f}: ${key}`);
  }
});
