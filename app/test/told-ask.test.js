// An ask told by the agent itself (through the hub): shown whole, answered by its id, never by accident.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { ApprovalBox } from "../renderer/ui/approval-box.js";
import { ShownAsks } from "../renderer/ui/told-ask.js";
import { inboxItems } from "../renderer/ui/inbox.js";
import { fakeAsk, fakeOps, demoWorld } from "../renderer/fakeworld.js";
import { ASK_NAMES } from "../renderer/worldname.js";
import { launchError } from "../mode.js";

const tick = () => new Promise((r) => setImmediate(r));
const ASK = (more = {}) => ({ id: "1", kind: "approval", app: "claude-code", origin: {}, runs: [{ label: "command", text: "npm run migrate -- --env <b>staging</b>" }], says: "Runs the pending migrations",
  more: [{ name: "run_in_background", value: "true" }], rules: [{ kind: "rule", text: "Bash(npm run migrate:*)" }, { kind: "mode", text: "acceptEdits" }], cut: false, choices: ["allow", "allow_session", "deny", "deny_note"], questions: [], until: 1_000_000 + 102_000, ...more });
const entryOf = (ask, more = {}) => ({ address: "t1", kind: "ask", since: 1, question: "q", askId: ask.id, open: [{ id: ask.id, question: ask.kind === "question" }], options: [], readable: true, ask, waiting: 1, ...more });
function setup(t, entry, { result = { ok: true }, connected = () => true } = {}) {
  const dom = new JSDOM("<!doctype html><body></body>"); globalThis.document = dom.window.document;
  const clock = { t: 1_000_000 }, calls = [], went = [], ref = { inbox: entry ? [entry] : [], result };
  const box = new ApprovalBox({ getState: () => ref, connected, now: () => clock.t, redraw: () => box.update(), onTerminal: () => went.push("terminal"),
    request: async (op, a) => { calls.push([op, a]); if (ref.result instanceof Error) throw ref.result; return ref.result; } });
  document.body.append(box.el); box.open("t1"); box.update(); t.after(() => box.open(null));
  const buttons = () => [...box.el.querySelectorAll("button")], b = (text) => buttons().find((x) => x.textContent.includes(text));
  return { box, clock, calls, went, ref, buttons, b, text: () => box.el.textContent, wait: (ms = 600) => { clock.t += ms; box.update(); }, click: async (text) => { assert.ok(b(text), text); b(text).click(); await tick(); await tick(); } };
}

test("everything the agent told is there as plain text", (t) => {
  const e = setup(t, entryOf(ASK(), { waiting: 3 }));
  for (const s of ["npm run migrate -- --env <b>staging</b>", "Runs the pending migrations", "run_in_background", "true", "1:42", "还有 2 个"]) assert.ok(e.text().includes(s), s);
  assert.equal(e.box.el.querySelector("b"), null);
  assert.match(e.box.el.querySelector(".ap-says").textContent, /它说/, "its own words are marked as such");
  e.wait(60_000); assert.ok(e.text().includes("0:42"));
});

test("an answer names the ask and is called answered only when it was taken", async (t) => {
  const e = setup(t, entryOf(ASK())); e.wait();
  await e.click("允许");
  assert.deepEqual(e.calls, [["ask_answer", { address: "t1", id: "1", answer: { choice: "allow" } }]]);
  assert.match(e.text(), /已回答/); assert.equal(e.b("拒绝"), undefined);
  for (const [result, says] of [[{ ok: false, reason: "undelivered" }, /终端/], [{ ok: false, reason: "gone" }, /已经结束/], [new Error("closed"), /不确定/]]) {
    const f = setup(t, entryOf(ASK()), { result }); f.wait(); await f.click("拒绝");
    assert.match(f.text(), says); assert.doesNotMatch(f.text(), /已回答/);
  }
});

test("nothing can be pressed for half a second after it appears, changes or moves", async (t) => {
  const e = setup(t, entryOf(ASK()));
  await e.click("允许"); assert.deepEqual(e.calls, []); assert.ok(e.box.el.querySelector(".settling"));
  e.wait(400); await e.click("允许"); assert.deepEqual(e.calls, []);
  e.ref.inbox = [entryOf(ASK({ id: "2" }))]; e.box.update(); e.wait(200); await e.click("允许"); assert.deepEqual(e.calls, [], "another ask came");
  e.wait(400); assert.equal(e.box.el.querySelector(".settling"), null);
  let top = 0; e.box.el.querySelector(".ap-told").getBoundingClientRect = () => ({ top, left: 0, width: 1, height: 1 });
  e.wait(); e.wait(); top = 40; await e.click("允许"); assert.deepEqual(e.calls, [], "it moved under the pointer");
  e.wait(); await e.click("允许"); assert.equal(e.calls[0][1].id, "2");
});

test("what is allowed for the session is read before it can be allowed", async (t) => {
  const e = setup(t, entryOf(ASK())); e.wait();
  assert.doesNotMatch(e.text(), /acceptEdits/);
  await e.click("本次会话"); assert.deepEqual(e.calls, []);
  assert.match(e.text(), /Bash\(npm run migrate:\*\)/); assert.match(e.text(), /权限模式.*acceptEdits/);
  await e.click("就这样允许"); assert.deepEqual(e.calls, [], "the new button is dead at first as well");
  e.wait(); await e.click("就这样允许"); assert.deepEqual(e.calls[0][1].answer, { choice: "allow_session" });
});

test("a note goes with the denial; what is cut cannot be allowed", async (t) => {
  const e = setup(t, entryOf(ASK())); e.wait();
  await e.click("附上理由"); const box = e.box.el.querySelector("textarea"); e.wait();
  assert.equal(e.b("发出").disabled, true); box.value = " use staging "; box.dispatchEvent(new document.defaultView.Event("input"));
  e.ref.inbox = [entryOf(ASK(), { waiting: 2 })]; e.box.update(); assert.equal(e.box.el.querySelector("textarea"), box, "a world change keeps what is typed"); e.wait();
  await e.click("发出"); assert.deepEqual(e.calls[0][1].answer, { choice: "deny_note", note: "use staging" });
  const c = setup(t, entryOf(ASK({ cut: true }))); c.wait();
  assert.equal(c.b("允许"), undefined); assert.ok(c.b("拒绝")); assert.match(c.text(), /没有全部显示/);
  const s = setup(t, entryOf(ASK({ choices: ["allow", "deny_stop"] }))); s.wait(); assert.equal(s.b("本次会话"), undefined); await s.click("停下"); assert.deepEqual(s.calls[0][1].answer, { choice: "deny_stop" });
});

test("questions: one, several, own words; the answers keep the order", async (t) => {
  const q = (question, more) => ({ header: "H", question, multi: false, freeText: true, options: [{ label: "Red", description: "warm" }, { label: "Blue", description: "" }], ...more });
  const e = setup(t, entryOf(ASK({ kind: "question", runs: [], says: "", more: [], rules: [], choices: [], questions: [q("Which?"), q("Any?", { multi: true }), q("Own?"), q("Fixed?", { freeText: false })] }))); e.wait();
  const parts = [...e.box.el.querySelectorAll(".ap-q")]; assert.equal(parts.length, 4); assert.match(parts[0].textContent, /Which\?.*Red.*warm/s);
  const pick = (i, n) => parts[i].querySelectorAll("input:not([type=text])")[n].click(), own = (i, v) => { const x = parts[i].querySelector("input[type=text]"); x.value = v; x.dispatchEvent(new document.defaultView.Event("input")); };
  assert.equal(parts[3].querySelector("input[type=text]"), null);
  pick(0, 0); pick(0, 1); pick(1, 1); pick(1, 0); own(1, "Green"); pick(2, 0); own(2, "Pink");
  assert.equal(e.b("回答").disabled, true, "one is open"); pick(3, 1); assert.equal(e.b("回答").disabled, false);
  assert.equal(parts[2].querySelectorAll("input:checked").length, 0, "own words instead of the choice");
  await e.click("回答"); assert.deepEqual(e.calls[0][1].answer, { answers: [["Blue"], ["Red", "Blue", "Green"], ["Pink"], ["Blue"]] });
});

test("back to the terminal, and what the remote is asked", async (t) => {
  const e = setup(t, entryOf(ASK())); e.wait(); await e.click("在终端里回答");
  assert.deepEqual(e.calls, [["ask_release", { address: "t1", id: "1" }]]); assert.deepEqual(e.went, ["terminal"]);
  const r = setup(t, entryOf(ASK(), { remote: true, readable: false, askId: null })); r.wait();
  assert.match(r.text(), /正在等 Remote 回答/); assert.match(r.text(), /npm run migrate/); assert.doesNotMatch(r.text(), /Vita/);
  for (const no of ["允许", "拒绝"]) assert.equal(r.b(no), undefined);
  await r.click("改在这里回答"); assert.deepEqual(r.calls, [["ask_here", { address: "t1" }]]);
  assert.equal(inboxItems({ inbox: [entryOf(ASK(), { remote: true, readable: false })] })[0].line, "正在等 Remote 回答");
  const off = setup(t, entryOf(ASK()), { connected: () => false }); off.wait(); await off.click("允许"); assert.deepEqual(off.calls, []);
});

test("every open ask is confirmed once, and again to a new backend", async () => {
  const sent = [], s = new ShownAsks(async (op, a) => { sent.push([op, a]); });
  const w = { inbox: [entryOf(ASK(), { open: [{ id: "1" }, { id: "2" }] }), { address: "x", kind: "done" }] };
  s.sync(w); s.sync(w); s.sync({ inbox: [entryOf(ASK(), { open: [{ id: "2" }, { id: "3" }] })] }); s.sync(null);
  assert.deepEqual(sent, [["ask_shown", { ids: ["1", "2"] }], ["ask_shown", { ids: ["3"] }]]);
  s.forget(); s.sync(w); assert.equal(sent.length, 3);
});

test("the fake world has one of each for pictures", async () => {
  let w = demoWorld(); const blocked = w.inbox.find((e) => e.kind === "ask").address;
  for (const n of ASK_NAMES) { const e = fakeAsk(w, n).inbox.find((x) => x.address === blocked); assert.ok(e.ask, n); assert.equal(!!e.remote, n === "remote"); assert.equal(launchError({ world: "demo", ask: n }), null); }
  assert.match(launchError({ world: "demo", ask: "x" }), /--ask x/); assert.match(launchError({ ask: "told" }), /fake world/);
  w = fakeAsk(w, "told"); const ops = fakeOps(() => w, (n) => { w = n; }), id = w.inbox.find((x) => x.ask).askId;
  assert.deepEqual(await ops("ask_answer", { address: blocked, id: "no", answer: { choice: "deny" } }), { ok: false, reason: "gone" });
  assert.deepEqual(await ops("ask_answer", { address: blocked, id, answer: { choice: "deny" } }), { ok: true }); ops.stop?.();
});

test("settings: what will be written is read first; the plain sentence stands there", async () => {
  const { HubSettings } = await import("../renderer/ui/hub-settings.js");
  const dom = new JSDOM("<!doctype html><body></body>"); globalThis.document = dom.window.document;
  const calls = [], st = { hook: "off", hub: "off", file: "/h/.claude/settings.json", text: '{ "hooks": "<i>x</i>" }' };
  const s = new HubSettings({ connected: () => true, request: async (op, a) => { calls.push([op, a]); if (op === "hub_hook") { st.hook = a.on ? "on" : "off"; st.hub = "up"; } if (op === "hub_stop") st.hub = "stopped"; return { ...st }; } });
  document.body.append(s.el); const b = (x) => [...s.el.querySelectorAll("button")].find((y) => y.textContent.includes(x) && !y.hidden), go = async (x) => { assert.ok(b(x), x); b(x).click(); await tick(); await tick(); };
  await s.refresh(); assert.doesNotMatch(s.el.textContent, /settings\.json|冒充/);
  await go("开启"); assert.deepEqual(calls, [["hub_status", {}]], "nothing is written yet");
  assert.match(s.el.textContent, /\/h\/\.claude\/settings\.json/); assert.ok(s.el.textContent.includes(st.text)); assert.match(s.el.textContent, /冒充办公室/);
  await go("写入"); assert.deepEqual(calls.at(-1), ["hub_hook", { on: true }]); assert.match(s.el.textContent, /已开启/);
  await go("停止"); assert.deepEqual(calls.at(-1), ["hub_stop", {}]); assert.ok(b("启动"));
  await go("停用"); assert.deepEqual(calls.at(-1), ["hub_hook", { on: false }]);
  for (const x of s.el.querySelectorAll("button")) assert.ok(x.classList.contains("btn"));
  for (const hook of ["partly", "unreadable", "hooks-disabled"]) { st.hook = hook; await s.refresh(); assert.ok(s.el.querySelector(".set-state.warn, .set-state.err"), hook); }
  const none = new HubSettings({ connected: () => true, request: async () => { throw new Error("unknown op hub_status"); } }); await none.refresh(); assert.equal(none.el.hidden, true, "a backend without a hub");
});

test("a command longer than its box is read to the end before it can be allowed", async (t) => {
  const e = setup(t, entryOf(ASK())); const box = e.box.el.querySelector(".ap-run pre"); let top = 0;
  Object.defineProperties(box, { scrollHeight: { value: 1000 }, clientHeight: { value: 200 }, scrollTop: { get: () => top } }); e.wait();
  assert.match(e.text(), /下面还有/); for (const b of ["允许", "本次会话"]) assert.equal(e.b(b).disabled, true, b); assert.equal(e.b("拒绝").disabled, false);
  await e.click("允许"); assert.deepEqual(e.calls, []);
  top = 800; e.wait(); assert.equal(e.b("允许").disabled, false); assert.doesNotMatch(e.text(), /下面还有/);
  top = 0; e.wait(); assert.equal(e.b("允许").disabled, false, "read once is read");
});
test("no countdown where there is no real limit", (t) => {
  assert.doesNotMatch(setup(t, entryOf(ASK({ until: 1_000_000 + 86_400_000 }))).text(), /还剩/);
});
test("a question is held only while the window can be seen", () => {
  const sent = []; let visible = false; const s = new ShownAsks(async (...a) => { sent.push(a); }, () => visible);
  const w = { inbox: [entryOf(ASK(), { open: [{ id: "1", question: false }, { id: "2", question: true }] })] };
  s.sync(w); assert.deepEqual(sent, [["ask_shown", { ids: ["1"] }]], "Claude shows no dialog of its own for a held question");
  visible = true; s.sync(w); assert.deepEqual(sent.at(-1), ["ask_shown", { ids: ["2"] }]);
  visible = false; s.sync(w); s.sync(w); assert.deepEqual(sent.slice(2), [["ask_release", { address: "t1", id: "2" }]]);
});
test("where nothing can be allowed anyway, it only says that there is more", (t) => {
  for (const [ask, more] of [[ASK({ cut: true }), {}], [ASK(), { remote: true, open: [], readable: false }]]) {
    const e = setup(t, entryOf(ask, more)); Object.defineProperties(e.box.el.querySelector(".ap-run pre"), { scrollHeight: { value: 1000 }, clientHeight: { value: 200 } }); e.wait();
    assert.match(e.text(), /下面还有内容/); assert.doesNotMatch(e.text(), /看完才能/);
  }
});

test("a question the remote has can be taken here as well", async (t) => {
  const ask = ASK({ kind: "question", runs: [], choices: [], questions: [{ header: "H", question: "Q?", options: [{ label: "A", description: "" }], multi: false, freeText: true }] });
  const e = setup(t, entryOf(ask, { remote: true, readable: false, askId: null }));
  assert.match(e.text(), /正在等 Remote 回答/); assert.ok(e.b("切到终端")); e.wait(); await e.click("改在这里回答"); assert.deepEqual(e.calls, [["ask_here", { address: "t1" }]]);
});
test("no message can be written while an ask waits; the draft and the focus stay", async (t) => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>"); globalThis.document = dom.window.document;
  const { ConversationPanel } = await import("../renderer/ui/conversation.js"), { createMarkdown } = await import("../renderer/ui/markdown.js");
  const sent = [], state = { rooms: [{ id: "r1", machine: null, name: "api" }], people: [{ address: "t1", room: "r1", name: "A", state: "working", since: 10 }], inbox: [] };
  const panel = new ConversationPanel({ host: document.getElementById("ui"), getState: () => state, markdown: createMarkdown(dom.window),
    request: async (op, a) => { if (op === "send") sent.push(a.text); return op === "posts" ? [] : { ok: true }; } });
  t.after(() => panel.approval.open(null));
  panel.open("t1"); await tick(); panel.input.focus(); panel.input.value = "half a tho";
  const enter = async () => { panel.input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); await tick(); };
  const screen = { address: "t1", kind: "ask", since: 1, question: "Do?", askId: "x", options: [{ key: "1", label: "Yes", kind: "yes" }], readable: true };
  for (const entry of [entryOf(ASK()), entryOf(ASK(), { remote: true, askId: null, readable: false }), screen]) {
    state.inbox = [entry]; panel.update(); await enter();
    assert.equal(panel.input.readOnly, true); assert.equal(panel.sendBtn.disabled, true); assert.deepEqual(sent, []);
    assert.equal(panel.input.value, "half a tho"); assert.equal(document.activeElement, panel.input);
    assert.match(panel.root.querySelector(".convo-input").textContent, entry.remote ? /Remote/ : /先回答上面/);
  }
  state.inbox = [{ address: "t1", kind: "ask", plan: true, since: 1, question: "", askId: null, options: [], readable: false }]; panel.update();
  assert.equal(panel.input.readOnly, false, "a plan is answered by a message");
  state.inbox = []; panel.update(); assert.equal(panel.input.readOnly, false); await enter(); assert.deepEqual(sent, ["half a tho"]);
});
test("the answer row has the box's own colour, light and dark", async () => {
  const css = (await import("node:fs")).readFileSync(new URL("../renderer/ui/styles.css", import.meta.url), "utf8");
  assert.match(css.match(/\.ap-told \.ap-submit \{[^}]*\}/)[0], /var\(--orange-soft\)/);
});
test("a question given to the terminal: shown, not answered here, one click to the terminal", async (t) => {
  const ask = ASK({ kind: "question", runs: [], choices: [], questions: [{ header: "H", question: "Which?", options: [{ label: "A", description: "" }], multi: false, freeText: true }] });
  const e = setup(t, entryOf(ask, { terminal: true, askId: null, readable: false, open: undefined })); e.wait();
  assert.match(e.text(), /已交给终端/); assert.match(e.text(), /这里不能再选/); assert.match(e.text(), /Which\?/); assert.ok(e.b("切到终端").classList.contains("primary"), "the one thing to do");
  assert.equal(e.box.el.querySelectorAll("button").length, 1); assert.equal(e.b("回答"), undefined); assert.equal(e.box.el.querySelector("fieldset").disabled, true);
  assert.doesNotMatch(e.text(), /还剩/); assert.equal(e.box.waitsFor, "terminal");
  await e.click("切到终端"); assert.deepEqual([e.went, e.calls], [["terminal"], []]);
});
test("giving a question to the terminal says so before; an approval can still be answered here after", (t) => {
  const ask = ASK({ kind: "question", runs: [], choices: [], questions: [{ header: "H", question: "Which?", options: [{ label: "A", description: "" }], multi: true, freeText: true }] });
  assert.ok(setup(t, entryOf(ask)).b("交给终端回答")); assert.ok(setup(t, entryOf(ASK())).b("在终端里回答"));
});
test("a question in the chat is called one, not an approval", async () => {
  const { postTag } = await import("../renderer/ui/conversation.js");
  assert.equal(postTag({ kind: "blocked", question: true }), "等你回答"); assert.equal(postTag({ kind: "blocked" }), "等你批准"); assert.equal(postTag({ kind: "done" }), "完成");
});
test("Enter sends a note or own words, as in the message box; Shift+Enter and an input method's Enter do not", async (t) => {
  const e = setup(t, entryOf(ASK())); e.wait(); await e.click("拒绝并附上理由"); e.wait();
  const win = document.defaultView, key = async (el, more = {}) => { const ev = new win.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...more }); el.dispatchEvent(ev); await tick(); return ev.defaultPrevented; };
  const write = (el, v) => { el.value = v; el.dispatchEvent(new win.Event("input")); };
  const note = e.box.el.querySelector("textarea");
  assert.equal(await key(note), true, "an empty note: neither sent nor a new line"); assert.deepEqual(e.calls, []);
  write(note, "use staging"); assert.equal(await key(note, { shiftKey: true }), false, "a new line");
  note.dispatchEvent(new win.Event("compositionstart")); await key(note); note.dispatchEvent(new win.Event("compositionend")); assert.deepEqual(e.calls, []);
  await key(note); assert.deepEqual(e.calls, [["ask_answer", { address: "t1", id: "1", answer: { choice: "deny_note", note: "use staging" } }]]);
  const q = (n) => ({ header: "H", question: `Q${n}?`, options: [{ label: "A", description: "" }], multi: false, freeText: true });
  const f = setup(t, entryOf(ASK({ kind: "question", runs: [], choices: [], questions: [q(1), q(2)] }))); f.wait();
  const [one, two] = f.box.el.querySelectorAll(".ap-text"); write(one, "x"); await key(one); assert.deepEqual(f.calls, [], "the second is not answered yet");
  write(two, "y"); await key(two); assert.deepEqual(f.calls[0][1].answer, { answers: [["x"], ["y"]] });
});
test("a question for whose terminal is open goes there; one read in the chat stays held", () => {
  const sent = [], at = { view: "terminal" }, s = new ShownAsks(async (...a) => { sent.push(a); }, () => true, () => at.view), w = (...open) => ({ inbox: open.length ? [entryOf(ASK(), { open })] : [] });
  const q = (id) => ({ id, question: true });
  s.sync(w(q("1"), { id: "2", question: false })); s.sync(w(q("1"), { id: "2", question: false }));
  assert.deepEqual(sent, [["ask_shown", { ids: ["2"] }], ["ask_release", { address: "t1", id: "1" }]], "once; an approval stands in the terminal by itself");
  at.view = "chat"; s.sync(w(q("3"))); at.view = "terminal"; s.sync(w(q("3"))); s.forget(); s.sync(w(q("3"))); assert.ok(!sent.some(([op, a]) => op === "ask_release" && a.id === "3"), "only a look at the terminal");
  at.view = null; s.sync(w(q("4"))); at.view = "terminal"; s.sync(w(q("4"))); assert.deepEqual(sent.at(-1), ["ask_release", { address: "t1", id: "4" }], "opened later, straight in the terminal");
  s.sync(w()); at.view = "terminal"; s.sync(w(q("3"))); assert.deepEqual(sent.at(-1), ["ask_release", { address: "t1", id: "3" }], "it was at the remote in between");
});

test("a question its agent does not wait for can be left for a message", async (t) => {
  const e = setup(t, entryOf(ASK({ kind: "question", later: true, choices: [], questions: [{ header: "", question: "Which?", multi: false, freeText: true, options: [{ label: "A", description: "" }] }] }))); e.wait();
  assert.equal(e.b("交给终端"), undefined); await e.click("不选，直接发消息");
  assert.deepEqual(e.calls, [["ask_release", { address: "t1", id: "1" }]]);
});
