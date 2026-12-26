import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { askFor, approvalView, approveRequest, reasonText, transportText } from "../renderer/ui/approval.js";
import { keyAction, escCloses, drawerSwitch as switchOn, drawerMove, drawerFlip as flipOn, drawerFold as foldOn, drawerFoldAll as foldAllOn, caretJump, caretToEnd, flipKey } from "../renderer/ui/keys.js";
import { inboxItems, badgeOf, describe } from "../renderer/ui/inbox.js";
import { demoWorld, fakeOps } from "../renderer/fakeworld.js";

const ASK = { address: "t1", kind: "ask", since: 10, question: "Bash command\n  rm -rf build\nDo you want to proceed?", askId: "Q\n--\n1:Yes|2:No",
  options: [{ key: "1", label: "Yes", kind: "yes" }, { key: "2", label: "No", kind: "no" }], readable: true };
const UNREADABLE = { address: "t1", kind: "ask", since: 10, question: "", askId: null, options: [], readable: false };

// ---- approval (pure) ----
test("approval: readable ask -> one button per option, carrying the displayed askId", () => {
  const v = approvalView(ASK);
  assert.equal(v.mode, "ask");
  assert.equal(v.askId, ASK.askId);
  assert.deepEqual(v.buttons, [{ want: "1", label: "Yes", kind: "yes" }, { want: "2", label: "No", kind: "no" }]);
  assert.deepEqual(approveRequest("t1", "1", v.askId, ASK), { args: { address: "t1", want: "1", askId: ASK.askId } });
});

test("approval: unreadable (or readable without id/options) -> no buttons", () => {
  for (const e of [UNREADABLE, { ...ASK, readable: false }, { ...ASK, askId: null }, { ...ASK, askId: "" }, { ...ASK, options: [] }]) {
    const v = approvalView(e);
    assert.equal(v.mode, "unreadable");
    assert.deepEqual(v.buttons, []);
    assert.equal(v.askId, null);
  }
  assert.equal(approvalView(null).mode, "none");
  assert.deepEqual(approveRequest("t1", "1", ASK.askId, UNREADABLE), { refuse: "unreadable" });
  assert.deepEqual(approveRequest("t1", "1", null, ASK), { refuse: "no-ask-id" });
});

test("approval: an ask that changed while displayed is refused locally (stale askId never sent)", () => {
  const changed = { ...ASK, askId: "Q2\n--\n1:Yes|2:No" };
  assert.deepEqual(approveRequest("t1", "1", ASK.askId, changed), { refuse: "changed" });
  assert.deepEqual(approveRequest("t1", "1", ASK.askId, null), { refuse: "unreadable" });
  assert.deepEqual(approveRequest("t1", "9", ASK.askId, ASK), { refuse: "no-option" });
  assert.match(reasonText("changed"), /变了.*没有按任何键/);
  assert.match(reasonText("weird"), /没有按任何键/);
});

test("approval: answered ask shows a wait line, a new ask in the same episode gets buttons again", () => {
  assert.equal(approvalView(ASK, { answeredAskId: ASK.askId }).mode, "answered");
  assert.equal(approvalView({ ...ASK, askId: "other" }, { answeredAskId: ASK.askId }).mode, "ask");
  assert.equal(askFor([{ address: "t1", kind: "done" }, ASK], "t1"), ASK);
  assert.equal(askFor([{ address: "t1", kind: "done" }], "t1"), null);
});

// ---- keys ----
test("input keys: Enter sends, Shift+Enter is a newline, IME composition never sends", () => {
  assert.equal(keyAction({ key: "Enter" }), "send");
  assert.equal(keyAction({ key: "Enter", metaKey: true }), "send");
  assert.equal(keyAction({ key: "Enter", shiftKey: true }), null);
  assert.equal(keyAction({ key: "Enter", altKey: true }), null);
  assert.equal(keyAction({ key: "Enter", isComposing: true }), null);
  assert.equal(keyAction({ key: "Enter", keyCode: 229 }), null);
  assert.equal(keyAction({ key: "Process", keyCode: 229 }), null);
  assert.equal(keyAction({ key: "Enter" }, true), null); // between compositionstart and compositionend
  assert.equal(keyAction({ key: "a" }), null);
  assert.equal(escCloses({ key: "Escape" }), true);
  assert.equal(escCloses({ key: "Escape", isComposing: true }), false);
  assert.equal(escCloses({ key: "Escape" }, true), false);
});

// ---- inbox ordering ----
test("inbox: asks first, then dones, each oldest first; names and rooms filled in", () => {
  const state = {
    rooms: [{ id: "r1", machine: null, name: "api" }, { id: "m/r2", machine: "m", name: "", folder: "/home/x/web" }],
    people: [{ address: "t1", room: "r1", name: "A" }, { address: "t2", room: "r1", name: "B" }, { address: "m/t3", room: "m/r2", name: "C" }, { address: "t4", room: "r1", name: "D" }],
    inbox: [
      { address: "t1", kind: "done", since: 1 },
      { address: "t2", kind: "ask", since: 50, readable: false, question: "" },
      { address: "m/t3", kind: "ask", since: 20, readable: true, question: "Bash command\n  ls\nproceed?" },
      { address: "t4", kind: "done", since: 0 },
      { address: "t9", kind: "weird", since: 0 },
    ],
  };
  const items = inboxItems(state);
  assert.deepEqual(items.map((i) => i.address), ["m/t3", "t2", "t4", "t1"]);
  assert.deepEqual(items.map((i) => i.name), ["C", "B", "D", "A"]);
  assert.equal(items[0].floor, "m"); assert.equal(items[0].roomName, "web");
  assert.equal(items[0].line, "Bash command · ls");
  assert.match(items[1].line, /无法读取/);
  assert.match(items[2].line, /完成/);
  assert.deepEqual(badgeOf(items), { count: 4, asks: 2 });
  assert.deepEqual(badgeOf(inboxItems({})), { count: 0, asks: 0 });
  assert.equal(describe(state, "m/t3").machine, "m");
  assert.equal(describe(state, "x/t99").machine, "x"); // gone: machine from the address
});

// ---- inbox: mod entries ----
const modWorld = () => ({
  rooms: [{ id: "r1", machine: null, name: "api" }], people: [{ address: "t1", room: "r1", name: "A" }],
  inbox: [{ address: "t1", kind: "ask", since: 5, readable: true, question: "ok?" }, { address: "t1", kind: "done", since: 6 }],
  mods: [
    { id: "zed", name: "Zed", icon: "icon.svg", enabled: true, status: "running", entries: [{ id: "z1", title: "Z one", line: "zl", at: 1 }] },
    { id: "alpha", name: "Alpha", icon: "icon.png", enabled: true, status: "running", entries: [{ id: "a1", title: "old", line: "l1", at: 10 }, { id: "a2", title: "new", line: "l2", at: 20 }] },
    { id: "off", name: "Off", icon: "i.svg", enabled: false, status: "stopped", entries: [{ id: "o1", title: "hid", line: "", at: 99 }] },
    { id: "bad", name: "Bad", icon: "i.svg", enabled: true, status: "invalid", entries: [{ id: "b1", title: "hid", line: "", at: 99 }] },
  ],
});
test("inbox: mod entries come after asks and done, grouped by mod, newest first; disabled mods' entries are hidden", () => {
  const items = inboxItems(modWorld());
  assert.deepEqual(items.map((i) => i.kind), ["ask", "done", "mod", "mod", "mod"]);
  assert.deepEqual(items.slice(2).map((i) => [i.mod, i.entryId]), [["alpha", "a2"], ["alpha", "a1"], ["zed", "z1"]]);
  assert.deepEqual(items[2], { kind: "mod", mod: "alpha", modName: "Alpha", icon: "icon.png", entryId: "a2", title: "new", line: "l2", at: 20 });
});
test("inbox: badge counts mod entries, orange only with an ask", () => {
  const w = modWorld();
  assert.deepEqual(badgeOf(inboxItems(w)), { count: 5, asks: 1 });
  w.inbox = [];
  assert.deepEqual(badgeOf(inboxItems(w)), { count: 3, asks: 0 });
});
test("inbox: clicking a mod row calls onPickMod with id and entryId; a person row still calls onPick", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document;
  const { InboxView } = await import("../renderer/ui/inbox.js");
  const picked = [];
  const v = new InboxView({ host: dom.window.document.getElementById("ui"), onPick: (a) => picked.push(["person", a]), onPickMod: (id, e) => picked.push(["mod", id, e]) });
  v.setState(modWorld()); v.toggle(true);
  const rows = [...v.list.querySelectorAll("button.inbox-item")];
  assert.equal(rows.length, 5);
  assert.match(rows[2].textContent, /new/); assert.match(rows[2].textContent, /Alpha/);
  rows[3].click(); rows[0].click();
  assert.deepEqual(picked, [["mod", "alpha", "a1"], ["person", "t1"]]);
});

// ---- the panel under jsdom (DOM wiring of the same rules) ----
async function panelWith(state, { reply = { markdown: "**hi**" }, approve = { ok: true, key: "1" }, send = null, connected = () => true } = {}) {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document;
  const { ConversationPanel } = await import("../renderer/ui/conversation.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const calls = [], switched = [];
  const ref = { state };
  const panel = new ConversationPanel({
    host: dom.window.document.getElementById("ui"), getState: () => ref.state, markdown: createMarkdown(dom.window), connected,
    onSwitch: (a, v) => switched.push([a, v]),
    request: async (op, args) => {
      calls.push([op, args]);
      if (op === "send" && send instanceof Error) throw send;
      if (op === "approve" && approve instanceof Error) throw approve; // transport failure (Backend._failPending / timeout)
      return op === "posts" ? (reply ? [{ id: "p1", at: Date.now(), kind: "done", source: "transcript", markdown: reply.markdown }] : []) : op === "approve" ? approve : null;
    },
  });
  return { dom, panel, calls, ref, switched, buttons: () => [...panel.approvalEl.querySelectorAll("button.ap-btn")] };
}
const tick = () => new Promise((r) => setImmediate(r));
const world = (inbox, st = "blocked") => ({ rooms: [{ id: "r1", machine: null, name: "api" }], people: [{ address: "t1", room: "r1", name: "A", state: st, since: 10 }], inbox });

test("panel: approval buttons send the askId they were drawn with", async () => {
  const { panel, calls, buttons } = await panelWith(world([ASK]));
  panel.open("t1"); await tick();
  assert.deepEqual(buttons().map((b) => b.textContent), ["1. Yes", "2. No"]);
  buttons()[0].click(); await tick(); await tick();
  assert.deepEqual(calls.find((c) => c[0] === "approve"), ["approve", { address: "t1", want: "1", askId: ASK.askId }]);
  assert.match(panel.approvalEl.textContent, /已回答/);
  assert.equal(buttons().length, 0);
});

test("panel: unreadable ask -> cannot-read note + Switch to terminal, no key buttons", async () => {
  const { panel, calls, switched } = await panelWith(world([UNREADABLE]));
  panel.open("t1"); await tick();
  assert.match(panel.approvalEl.textContent, /无法读取/);
  assert.equal(panel.approvalEl.querySelectorAll("button.ap-btn").length, 0);
  const open = [...panel.approvalEl.querySelectorAll("button")];
  assert.deepEqual(open.map((b) => b.textContent), ["切到终端"]);
  open[0].click(); await tick();
  assert.deepEqual(switched, [["t1", "terminal"]]);
  assert.deepEqual(calls.filter((c) => c[0] !== "posts"), [], "no request: the drawer itself switches");
});

test("panel: ask changed under the pointer -> nothing sent; backend 'changed' -> polite note", async () => {
  const { panel, calls, ref, buttons } = await panelWith(world([ASK]), { approve: { ok: false, reason: "changed" } });
  panel.open("t1"); await tick();
  const stale = buttons()[0];
  ref.state = world([{ ...ASK, askId: "NEW" }]); // the world changed; the old button is still on screen
  stale.click(); await tick();
  assert.equal(calls.filter((c) => c[0] === "approve").length, 0);
  assert.match(panel.approvalEl.textContent, /变了/);
  // the redrawn buttons carry the new id; the backend still says it changed -> note, no crash
  buttons()[0].click(); await tick(); await tick();
  assert.deepEqual(calls.filter((c) => c[0] === "approve").map((c) => c[1].askId), ["NEW"]);
  assert.match(panel.approvalEl.textContent, /变了/);
});

test("panel: Enter sends, Shift+Enter and IME do not; done reply -> mark_seen once; reconnect refetches; stale asks drop", async () => {
  const { dom, panel, calls, ref } = await panelWith(world([], "done"));
  panel.open("t1"); await tick(); await tick();
  assert.equal(panel.mdEl.querySelector("strong").textContent, "hi");
  assert.deepEqual(calls.filter((c) => c[0] === "mark_seen"), [["mark_seen", { address: "t1" }]]);
  const key = (o) => panel.input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...o }));
  panel.input.value = "你好";
  key({ isComposing: true }); key({ keyCode: 229 }); key({ shiftKey: true });
  panel.input.dispatchEvent(new dom.window.CompositionEvent("compositionstart")); key({}); panel.input.dispatchEvent(new dom.window.CompositionEvent("compositionend"));
  await tick();
  assert.equal(calls.filter((c) => c[0] === "send").length, 0);
  key({}); await tick(); await tick();
  assert.deepEqual(calls.filter((c) => c[0] === "send"), [["send", { address: "t1", text: "你好" }]]);
  assert.equal(panel.input.value, "");
  panel.update(); await tick();
  assert.equal(calls.filter((c) => c[0] === "mark_seen").length, 1);
  // backend restart: new world without the ask; the reply is fetched again
  ref.state = world([ASK], "blocked"); panel.update(); await tick();
  assert.equal(panel.approvalEl.querySelectorAll("button.ap-btn").length, 2);
  const before = calls.filter((c) => c[0] === "posts").length;
  ref.state = world([], "idle"); panel.reconnected(); await tick();
  assert.equal(calls.filter((c) => c[0] === "posts").length, before + 1);
  assert.equal(panel.approvalEl.querySelectorAll("button.ap-btn").length, 0);
  assert.equal(panel.approvalEl.hidden, true);
  panel.close(); assert.equal(panel.root.hidden, true);
});

test("fake world ops never reach a backend and honour askId", async () => {
  const w = demoWorld();
  const ask = w.inbox.find((e) => e.kind === "ask" && e.readable);
  const ops = fakeOps(() => w, () => {});
  assert.deepEqual(await ops("approve", { address: ask.address, want: "1", askId: "stale" }), { ok: false, reason: "changed" });
  assert.equal((await ops("approve", { address: ask.address, want: "1", askId: ask.askId })).ok, true);
  assert.equal(w.inbox[0].kind, "ask");
  assert.ok(w.inbox.findIndex((e) => e.kind === "done") > w.inbox.findLastIndex((e) => e.kind === "ask"));
});

test("panel: a rejected approve (connection closed / timeout) never claims no key was pressed; offers the terminal", async () => {
  for (const err of [new Error("connection closed"), new Error("closed"), new Error("timeout: approve")]) {
    const { panel, calls, buttons, ref, switched } = await panelWith(world([ASK]), { approve: err });
    panel.open("t1"); await tick();
    buttons()[0].click(); await tick(); await tick();
    assert.deepEqual(calls.filter((c) => c[0] === "approve").map((c) => c[1].askId), [ASK.askId]);
    const text = panel.approvalEl.textContent;
    assert.match(text, /连接中断，不确定是否已按键，请在终端里确认/);
    assert.doesNotMatch(text, /没有按任何键/);
    const check = panel.approvalEl.querySelector("button.ap-check");
    assert.ok(check, "Open in terminal offered");
    assert.equal(check.textContent, "切到终端");
    check.click(); await tick();
    assert.deepEqual(switched, [["t1", "terminal"]]);
    // the note survives the ask leaving the inbox (the agent may have continued): the person still has to check
    ref.state = world([], "working"); panel.update(); await tick();
    ref.state = world([], "idle"); panel.reconnected(); await tick();
    assert.equal(panel.approvalEl.hidden, false);
    assert.match(panel.approvalEl.textContent, /不确定是否已按键/);
    assert.ok(panel.approvalEl.querySelector("button.ap-check"));
  }
  // backend {ok:false} and local refusals still say no key was pressed, without the uncertain wording
  const { panel, buttons } = await panelWith(world([ASK]), { approve: { ok: false, reason: "unreadable" } });
  panel.open("t1"); await tick();
  buttons()[0].click(); await tick(); await tick();
  assert.match(panel.approvalEl.textContent, /没有按任何键/);
  assert.equal(panel.approvalEl.querySelector("button.ap-check"), null);
  assert.doesNotMatch(transportText(new Error("closed")), /没有按任何键/);
});

test("panel: a send lost in transport (closed / timeout) says it may have been sent and offers the terminal; a backend error says it was not sent", async () => {
  for (const err of [new Error("connection closed"), new Error("closed"), new Error("timeout: send"), new Error("terminal.send timed out"), new Error("core connection lost")]) {
    const { panel, calls, switched } = await panelWith(world([], "idle"), { send: err });
    panel.open("t1"); await tick();
    panel.input.value = "你好"; panel.sendBtn.click(); await tick(); await tick();
    assert.equal(calls.filter((c) => c[0] === "send").length, 1);
    assert.match(panel.noteEl.textContent, /timed out/.test(err.message) ? /没有等到回应，不确定是否已发出，请在终端里确认/ : /连接中断，不确定是否已发出，请在终端里确认/);
    assert.doesNotMatch(panel.noteEl.textContent, /没有发出/); assert.equal(panel.input.value, "你好");
    const b = panel.noteEl.querySelector("button");
    assert.equal(b?.textContent, "切到终端");
    b.click(); await tick();
    assert.deepEqual(switched, [["t1", "terminal"]]);
  }
  // the backend answered {ok:false} (the request rejects with its error): nothing was pasted
  const a = await panelWith(world([], "idle"), { send: new Error("terminal t1 not found") });
  a.panel.open("t1"); await tick();
  a.panel.input.value = "你好"; a.panel.sendBtn.click(); await tick(); await tick();
  assert.match(a.panel.noteEl.textContent, /没有发出：terminal t1 not found/);
  assert.equal(a.panel.noteEl.querySelector("button"), null);
  // "not connected" never left the window
  const b = await panelWith(world([], "idle"), { send: new Error("not connected") });
  b.panel.open("t1"); await tick();
  b.panel.input.value = "你好"; b.panel.sendBtn.click(); await tick(); await tick();
  assert.match(b.panel.noteEl.textContent, /没有发出/);
});

test("panel: approval buttons drawn while offline re-enable after a reconnect with the same ask", async () => {
  let online = true;
  const { panel, buttons } = await panelWith(world([ASK]), { connected: () => online });
  panel.open("t1"); await tick();
  assert.equal(buttons().length, 2);
  assert.ok(buttons().every((b) => !b.disabled));
  online = false; panel.update();
  assert.ok(buttons().every((b) => b.disabled), "disabled while offline");
  online = true; panel.update(); // status change alone (same ask): redrawn enabled
  assert.ok(buttons().every((b) => !b.disabled));
  online = false; panel.update();
  online = true; panel.reconnected(); await tick();
  assert.equal(buttons().length, 2);
  assert.ok(buttons().every((b) => !b.disabled), "enabled after reconnected()");
});

test("panel: oldest post at the top, newest at the bottom, the live working line last; a new post (p.posts) is fetched", async () => {
  const st = (state, posts, activity = null) => ({ rooms: [{ id: "r1", machine: null, name: "api" }], people: [{ address: "t1", room: "r1", name: "A", state, since: 10, posts, activity }], inbox: [] });
  const { panel, calls, ref } = await panelWith(st("working", 1, "Reading files"));
  panel.open("t1"); await tick(); await tick();
  const posts = () => [...panel.mdEl.querySelectorAll(".convo-post")];
  assert.equal(posts().length, 2, "1 post + live line");
  assert.match(posts()[0].textContent, /完成/);
  assert.ok(posts()[1].classList.contains("live"));
  assert.match(posts()[1].textContent, /工作中.*Reading files/);
  const n = calls.filter((c) => c[0] === "posts").length;
  ref.state = st("working", 1, "Editing a.js"); panel.update(); await tick();
  assert.equal(calls.filter((c) => c[0] === "posts").length, n, "activity changes do not refetch");
  assert.match(posts().at(-1).textContent, /Editing a.js/);
  ref.state = st("done", 2); panel.update(); await tick(); await tick();
  assert.equal(calls.filter((c) => c[0] === "posts").length, n + 1, "a new post is fetched");
  assert.ok(!posts().at(-1).classList.contains("live"), "no live line once it stopped");
});

test("panel order: posts come newest-first from the backend and are drawn oldest-first", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document;
  const { ConversationPanel } = await import("../renderer/ui/conversation.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const list = [{ id: "c", at: 3, kind: "done", markdown: "third" }, { id: "b", at: 2, kind: "blocked", markdown: "second" }, { id: "a", at: 1, kind: "done", markdown: "first" }];
  const p = new ConversationPanel({ host: dom.window.document.getElementById("ui"), getState: () => world([], "done"), markdown: createMarkdown(dom.window), request: async (op) => (op === "posts" ? list : null) });
  p.open("t1"); await tick(); await tick();
  assert.deepEqual([...p.mdEl.querySelectorAll(".convo-post .md")].map((e) => e.textContent.trim()), ["first", "second", "third"]);
  assert.deepEqual([...p.mdEl.querySelectorAll(".convo-post")].map((e) => e.classList.contains("old")), [true, true, false], "only the newest is not dimmed");
});

test("panel header: a finished turn with a background shell still running says so next to the state", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document;
  const { ConversationPanel } = await import("../renderer/ui/conversation.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const w = world([], "done");
  w.people[0].background = "1 shell still running";
  const p = new ConversationPanel({ host: dom.window.document.getElementById("ui"), getState: () => w, markdown: createMarkdown(dom.window), request: async () => [] });
  p.open("t1"); await tick();
  assert.equal(p.stateEl.textContent, "完成了 · 1 shell still running");
  w.people[0].background = null; p.update();
  assert.equal(p.stateEl.textContent, "完成了");
});

test("conversations: several drawers at once, each closed on its own; drafts survive close, reopen and a restart", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>", { pretendToBeVisual: true });
  globalThis.document = dom.window.document;
  globalThis.innerWidth = 3000;
  const { Conversations, Drafts, DRAFT_KEY, planLayout, STRIP_W, drawerW } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const store = new Map(); const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const two = { rooms: [{ id: "r1", machine: null, name: "api" }], people: ["t1", "t2", "t3"].map((a) => ({ address: a, room: "r1", name: a, state: "idle", since: 1 })), inbox: [] };
  const active = [], closed = [];
  const make = () => new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => two, markdown: createMarkdown(dom.window), request: async () => [],
    onActivate: (a) => active.push(a), onClose: (a, next) => closed.push([a, next]), drafts: new Drafts(storage) });
  const c = make();
  c.open("t1"); c.open("t2");
  assert.deepEqual(c.addresses, ["t2", "t1"], "a new drawer opens left of the open ones"); assert.equal(c.address, "t2");
  assert.equal(dom.window.document.querySelectorAll("aside.convo").length, 2);
  const p1 = c.panels.find((p) => p.address === "t1");
  p1.input.value = "半句草稿"; p1.input.dispatchEvent(new dom.window.Event("input"));
  p1.root.dispatchEvent(new dom.window.Event("pointerdown"));
  assert.equal(c.address, "t1", "using a drawer makes it active");
  p1.closeBtn.click();
  assert.deepEqual(c.addresses, ["t2"]); assert.deepEqual(closed.at(-1), ["t1", "t2"]);
  assert.equal(dom.window.document.querySelectorAll("aside.convo").length, 1, "the closed drawer left the page");
  c.open("t1");
  assert.equal(c.panels.find((p) => p.address === "t1").input.value, "半句草稿", "draft back on reopen");
  await new Promise((r) => setTimeout(r, 350));
  assert.match(store.get(DRAFT_KEY), /半句草稿/);
  const again = make(); again.open("t1");
  assert.equal(again.panels[0].input.value, "半句草稿", "and after a restart");
  c.open("t1"); assert.equal(c.panels.length, 2, "opening an open one only brings it forward");
  // 42% / 600 px drawers; what doesn't fit folds, least recently used first; the most recently used is always open
  assert.equal(drawerW(3000), 600); assert.equal(drawerW(1000), 420);
  const ps = ["a", "b", "c", "d"];
  let plan = planLayout(ps, ["d", "c", "b", "a"], 1440);
  assert.deepEqual(ps.map((p) => plan.widths.get(p)), [STRIP_W, STRIP_W, 600, 600]);
  assert.ok(plan.fits);
  plan = planLayout(ps, ["a", "d", "c", "b"], 1440);
  assert.deepEqual(ps.map((p) => plan.widths.get(p)), [600, STRIP_W, STRIP_W, 600], "using a folded one opens it, the least recent folds");
  assert.deepEqual(plan.panels, ps, "automatic folding preserves panel order");
  assert.ok(plan.rights.get("d") < plan.rights.get("c"));
});

test("caretToEnd: Cmd+← / → jump to the start / end of the whole text, then the drawer switches", () => {
  const k = (key, mods = {}) => ({ key, metaKey: true, shiftKey: false, altKey: false, ctrlKey: false, preventDefault() {}, ...mods });
  const ta = (value, a, b = a) => { const el = { tagName: "TEXTAREA", value, selectionStart: a, selectionEnd: b, scrollTop: 5, scrollHeight: 99,
    setSelectionRange(x, y) { el.selectionStart = x; el.selectionEnd = y; } }; return el; };
  let el = ta("one\ntwo\nthree", 4);   // start of line 2
  assert.equal(caretToEnd(k("ArrowLeft"), el, true), true); assert.equal(el.selectionStart, 0); assert.equal(el.selectionEnd, 0); assert.equal(el.scrollTop, 0);
  assert.equal(caretToEnd(k("ArrowLeft"), el, true), false, "already at the start");
  assert.equal(switchOn(k("ArrowLeft"), el, true), -1, "so the drawer switches");
  el = ta("one\ntwo", 4);
  assert.equal(caretToEnd(k("ArrowRight"), el, true), true); assert.equal(el.selectionStart, 7); assert.equal(el.selectionEnd, 7); assert.equal(el.scrollTop, 99);
  assert.equal(caretToEnd(k("ArrowRight"), el, true), false); assert.equal(switchOn(k("ArrowRight"), el, true), 1);
  el = ta("hello", 2, 5);
  assert.equal(caretToEnd(k("ArrowLeft"), el, true), true); assert.deepEqual([el.selectionStart, el.selectionEnd], [0, 0], "a selection collapses to the end it jumps to");
  el = ta("hello", 0, 3);
  assert.equal(caretToEnd(k("ArrowRight"), el, true), true); assert.deepEqual([el.selectionStart, el.selectionEnd], [5, 5]);
  assert.equal(caretToEnd(k("ArrowLeft"), ta("a\nb", 2), false), false, "off the Mac nothing moves");
  assert.equal(caretToEnd(k("ArrowLeft", { metaKey: false, altKey: true }), ta("a\nb", 2), false), false);
  assert.equal(caretToEnd(k("ArrowUp"), ta("a\nb", 2), true), false, "only ← / →");
  assert.equal(caretToEnd(k("ArrowLeft", { shiftKey: true }), ta("a\nb", 2), true), false);
  assert.equal(caretToEnd(k("ArrowLeft", { isComposing: true }), ta("a\nb", 2), true), false);
  const xt = { ...ta("ls\nx", 2), classList: { contains: (c) => c === "xterm-helper-textarea" } };
  assert.equal(caretToEnd(k("ArrowLeft"), xt, true), false, "a terminal is not a text field");
  assert.equal(caretToEnd(k("ArrowLeft"), null, true), false);
});

test("drawerSwitch: Cmd+← / → only, and in a field only once the caret is at that end", () => {
  const k = (key, mods = {}) => ({ key, metaKey: true, shiftKey: false, altKey: false, ctrlKey: false, ...mods });
  const drawerSwitch = (e, el = null) => switchOn(e, el, true);
  assert.equal(drawerSwitch(k("ArrowLeft")), -1); assert.equal(drawerSwitch(k("ArrowRight")), 1);
  assert.equal(drawerSwitch(k("ArrowUp")), 0);
  assert.equal(drawerSwitch(k("ArrowLeft", { metaKey: false })), 0, "plain arrows move the caret");
  for (const m of ["shiftKey", "altKey", "ctrlKey"]) assert.equal(drawerSwitch(k("ArrowRight", { [m]: true })), 0, `Cmd+${m} keeps its meaning`);
  assert.equal(drawerSwitch(k("ArrowLeft", { isComposing: true })), 0, "never while composing");
  const ta = (value, a, b = a) => ({ tagName: "TEXTAREA", value, selectionStart: a, selectionEnd: b });
  assert.equal(drawerSwitch(k("ArrowLeft"), ta("", 0)), -1, "an empty composer switches both ways");
  assert.equal(drawerSwitch(k("ArrowRight"), ta("", 0)), 1);
  assert.equal(drawerSwitch(k("ArrowLeft"), ta("hello", 3)), 0, "mid-text: line start first");
  assert.equal(drawerSwitch(k("ArrowLeft"), ta("hello", 0)), -1, "then it switches");
  assert.equal(drawerSwitch(k("ArrowRight"), ta("hello", 0)), 0);
  assert.equal(drawerSwitch(k("ArrowRight"), ta("hello", 5)), 1);
  assert.equal(drawerSwitch(k("ArrowRight"), ta("hello", 0, 5)), 0, "a selection is left alone");
  assert.equal(drawerSwitch(k("ArrowLeft"), { tagName: "INPUT", type: "checkbox" }), -1, "not a text field");
  const xt = { ...ta("ls", 1), classList: { contains: (c) => c === "xterm-helper-textarea" } };
  assert.equal(drawerSwitch(k("ArrowLeft"), xt), -1, "a terminal always switches");
});

test("drawerMove: Shift+Cmd+← / → on the Mac; in a field only with the caret collapsed at that end", () => {
  const k = (key, mods = {}) => ({ key, metaKey: true, shiftKey: true, altKey: false, ctrlKey: false, ...mods });
  const mv = (e, el = null) => drawerMove(e, el, true);
  assert.equal(mv(k("ArrowLeft")), -1); assert.equal(mv(k("ArrowRight")), 1);
  assert.equal(mv(k("ArrowUp")), 0);
  assert.equal(mv(k("ArrowLeft", { shiftKey: false })), 0, "Shift is required: Cmd+← alone switches");
  assert.equal(mv(k("ArrowLeft", { metaKey: false })), 0, "Shift+← selects");
  for (const m of ["altKey", "ctrlKey"]) assert.equal(mv(k("ArrowRight", { [m]: true })), 0, `Shift+Cmd+${m} is not it`);
  assert.equal(mv(k("ArrowLeft", { isComposing: true })), 0, "never while composing");
  assert.equal(mv(k("ArrowLeft", { keyCode: 229 })), 0);
  const ta = (value, a, b = a) => ({ tagName: "TEXTAREA", value, selectionStart: a, selectionEnd: b });
  assert.equal(mv(k("ArrowLeft"), ta("", 0)), -1, "an empty field moves both ways");
  assert.equal(mv(k("ArrowRight"), ta("", 0)), 1);
  assert.equal(mv(k("ArrowLeft"), ta("hello", 3)), 0, "mid-text: the field selects to the start");
  assert.equal(mv(k("ArrowLeft"), ta("hello", 0, 3)), 0, "a selection reaching the start still does not move");
  assert.equal(mv(k("ArrowLeft"), ta("hello", 0)), -1, "collapsed at the start: moves");
  assert.equal(mv(k("ArrowRight"), ta("hello", 0)), 0);
  assert.equal(mv(k("ArrowRight"), ta("hello", 3, 5)), 0, "a selection reaching the end still does not move");
  assert.equal(mv(k("ArrowRight"), ta("hello", 5)), 1);
  assert.equal(mv(k("ArrowLeft"), { tagName: "INPUT", type: "text", value: "ab", selectionStart: 1, selectionEnd: 1 }), 0, "a text input too");
  assert.equal(mv(k("ArrowLeft"), { tagName: "INPUT", type: "checkbox" }), -1, "not a text field");
  const xt = { ...ta("ls", 1), classList: { contains: (c) => c === "xterm-helper-textarea" } };
  assert.equal(mv(k("ArrowLeft"), xt), -1, "a terminal always moves");
});

test("drawerMove off the Mac: Shift+Alt+← / →, and in a field it always moves", () => {
  const k = (key, mods = {}) => ({ key, altKey: true, shiftKey: true, metaKey: false, ctrlKey: false, ...mods });
  const mv = (e, el = null) => drawerMove(e, el, false);
  assert.equal(mv(k("ArrowLeft")), -1); assert.equal(mv(k("ArrowRight")), 1);
  assert.equal(mv(k("ArrowLeft", { shiftKey: false })), 0, "Alt+← alone switches");
  assert.equal(mv(k("ArrowLeft", { altKey: false, metaKey: true })), 0, "Shift+Super+← is not it");
  for (const m of ["metaKey", "ctrlKey"]) assert.equal(mv(k("ArrowRight", { [m]: true })), 0);
  assert.equal(mv(k("ArrowLeft", { isComposing: true })), 0);
  assert.equal(mv(k("ArrowLeft"), { tagName: "TEXTAREA", value: "hello", selectionStart: 3, selectionEnd: 3 }), -1, "mid-text moves");
});

test("drawerFlip and drawerFold: Cmd+↑ and Cmd+↓ respectively; immediate anywhere in a field; Alt off the Mac", () => {
  const k = (key, mods = {}) => ({ key, metaKey: true, shiftKey: false, altKey: false, ctrlKey: false, ...mods });
  assert.equal(flipOn(k("ArrowUp"), null, true), true); assert.equal(flipOn(k("ArrowDown"), null, true), false);
  assert.equal(foldOn(k("ArrowDown"), null, true), true); assert.equal(foldOn(k("ArrowUp"), null, true), false);
  assert.equal(foldOn(k("Escape"), null, true), false);
  assert.equal(foldAllOn(k("ArrowDown", { shiftKey: true }), null, true), true);
  assert.equal(foldOn(k("ArrowDown", { shiftKey: true }), null, true), false);
  assert.equal(foldAllOn(k("ArrowDown"), null, true), false);
  assert.equal(foldAllOn(k("Escape", { shiftKey: true }), null, true), false);
  assert.equal(foldAllOn(k("ArrowDown", { shiftKey: true, isComposing: true }), null, true), false);
  assert.equal(foldAllOn(k("ArrowDown", { shiftKey: true, metaKey: false, altKey: true }), null, false), true);
  assert.equal(foldOn(k("ArrowDown", { isComposing: true }), null, true), false);
  assert.equal(flipOn(k("ArrowLeft"), null, true), false, "← / → switch drawers instead");
  for (const m of ["shiftKey", "altKey", "ctrlKey"]) assert.equal(flipOn(k("ArrowUp", { [m]: true }), null, true), false, `Cmd+${m}+↑ keeps its meaning`);
  assert.equal(flipOn(k("ArrowUp", { isComposing: true }), null, true), false);
  const ta = (value, a) => ({ tagName: "TEXTAREA", value, selectionStart: a, selectionEnd: a });
  assert.equal(flipOn(k("ArrowUp"), ta("hello", 3), true), true, "mid-text flips immediately");
  assert.equal(foldOn(k("ArrowDown"), { ...ta("hello", 1), selectionEnd: 4 }, true), true);
  assert.equal(flipOn(k("ArrowUp"), ta("hello", 0), true), true);
  assert.equal(foldOn(k("ArrowDown"), ta("hello", 5), true), true);
  const xt = { ...ta("ls", 1), classList: { contains: (cl) => cl === "xterm-helper-textarea" } };
  assert.equal(foldOn(k("ArrowDown"), xt, true), true, "a terminal can fold");
  const alt = (key) => ({ key, metaKey: false, shiftKey: false, altKey: true, ctrlKey: false });
  assert.equal(flipOn(alt("ArrowUp"), ta("hello", 3), false), true, "off the Mac: Alt, always");
  assert.equal(foldOn(alt("ArrowDown"), ta("hello", 3), false), true);
  assert.equal(flipOn(k("ArrowUp"), null, false), false);
});

test("caretJump: Cmd+↑ / ↓ (sent by main) move a text field's caret to its start / end, as the Mac would", () => {
  const dom = new JSDOM(`<textarea id="t"></textarea><input id="i" type="text"><input id="s" type="search"><input id="c" type="checkbox"><textarea id="x" class="xterm-helper-textarea"></textarea>`);
  const $ = (id) => dom.window.document.getElementById(id);
  const ta = $("t");
  ta.value = "line one\nline two";
  ta.setSelectionRange(5, 7);
  assert.equal(caretJump(ta, -1, true), true);
  assert.deepEqual([ta.selectionStart, ta.selectionEnd], [0, 0]);
  assert.equal(caretJump(ta, 1, true), true);
  assert.deepEqual([ta.selectionStart, ta.selectionEnd], [17, 17]);
  const inp = $("i");
  inp.value = "hello";
  inp.setSelectionRange(2, 2);
  assert.equal(caretJump(inp, 1, true), true);
  assert.equal(inp.selectionStart, 5);
  $("s").value = "q";
  assert.equal(caretJump($("s"), -1, true), true);
  assert.equal(caretJump($("c"), -1, true), false, "not a text field");
  assert.equal(caretJump($("x"), -1, true), false, "a terminal has no caret there");
  assert.equal(caretJump(dom.window.document.body, -1, true), false);
  assert.equal(caretJump(null, -1, true), false);
  inp.setSelectionRange(2, 2);
  assert.equal(caretJump(inp, -1, false), false, "off the Mac Alt+↑ moves no caret (the platform does not either)");
  assert.equal(inp.selectionStart, 2);
});

test("flipKey: the drawer turns if it can; otherwise a focused text field gets the caret jump", () => {
  const dom = new JSDOM(`<textarea id="t"></textarea>`);
  const ta = dom.window.document.getElementById("t");
  ta.value = "abc";
  ta.setSelectionRange(1, 1);
  const turned = [];
  assert.equal(flipKey(1, (d) => { turned.push(d); return true; }, ta, true), "turned");
  assert.deepEqual(turned, [1]);
  assert.equal(ta.selectionStart, 1, "a turn moves no caret");
  assert.equal(flipKey(1, () => false, ta, true), "caret", "nothing turned (no drawer, a form open, flip false)");
  assert.equal(ta.selectionStart, 3);
  assert.equal(flipKey(-1, () => false, dom.window.document.body, true), null);
});

test("drawerSwitch off the Mac: Alt+← / → only, and in a field it always switches", () => {
  const k = (key, mods = {}) => ({ key, metaKey: false, shiftKey: false, altKey: true, ctrlKey: false, ...mods });
  const drawerSwitch = (e, el = null) => switchOn(e, el, false);
  assert.equal(drawerSwitch(k("ArrowLeft")), -1); assert.equal(drawerSwitch(k("ArrowRight")), 1);
  assert.equal(drawerSwitch(k("ArrowUp")), 0);
  assert.equal(drawerSwitch(k("ArrowLeft", { altKey: false })), 0, "plain arrows move the caret");
  assert.equal(drawerSwitch(k("ArrowLeft", { altKey: false, metaKey: true })), 0, "Super+arrow is not it");
  for (const m of ["shiftKey", "metaKey", "ctrlKey"]) assert.equal(drawerSwitch(k("ArrowRight", { [m]: true })), 0, `Alt+${m} keeps its meaning`);
  assert.equal(drawerSwitch(k("ArrowLeft", { isComposing: true })), 0, "never while composing");
  const ta = (value, a, b = a) => ({ tagName: "TEXTAREA", value, selectionStart: a, selectionEnd: b });
  assert.equal(drawerSwitch(k("ArrowLeft"), ta("hello", 3)), -1, "mid-text switches: Alt+← moves no caret here");
  assert.equal(drawerSwitch(k("ArrowRight"), ta("hello", 0, 5)), 1);
});

test("conversations: cycle goes left / right through the drawers, wrapping, and unfolds a strip", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document; globalThis.innerWidth = 1440;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const st = { rooms: [{ id: "r1", machine: null, name: "api" }], people: ["t1", "t2", "t3"].map((a) => ({ address: a, room: "r1", name: a, state: "idle", since: 1 })), inbox: [] };
  const c = new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window), request: async () => [], drafts: { get: () => "", set() {} } });
  assert.equal(c.cycle(1), false, "nothing to switch to");
  c.open("t1"); c.open("t2"); c.open("t3");
  assert.deepEqual(c.addresses, ["t3", "t2", "t1"]); assert.equal(c.address, "t3");
  const strip = c.panels.find((p) => p.root.classList.contains("folded"));
  assert.ok(strip, "three drawers in 1440: one folds");
  assert.equal(c.cycle(-1), true); assert.equal(c.address, "t1", "left of the leftmost wraps to the rightmost");
  assert.deepEqual(c.addresses, ["t3", "t2", "t1"], "automatic folding preserves the order");
  assert.equal(c.cycle(1), true); assert.equal(c.address, "t3", "and back");
  c.cycle(1); assert.equal(c.address, "t2");
  const now = c.panels.find((p) => p.address === "t2");
  assert.equal(now.root.classList.contains("folded"), false, "the drawer switched to is open");
  assert.equal(dom.window.document.activeElement, now.input, "and its composer has the focus");
});

test("conversations: move swaps expanded and automatically folded drawers, respecting explicit folds", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document; globalThis.innerWidth = 1440;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const st = { rooms: [{ id: "r1", machine: null, name: "api" }], people: ["t1", "t2", "t3"].map((a) => ({ address: a, room: "r1", name: a, state: "idle", since: 1 })), inbox: [] };
  const c = new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window), request: async () => [], drafts: { get: () => "", set() {} } });
  const right = (a) => parseFloat(c.panels.find((p) => p.address === a).root.style.right);
  assert.equal(c.move(1), false, "no drawers: nothing");
  c.open("t1");
  assert.equal(c.move(-1), false, "one drawer: nothing"); assert.equal(c.move(1), false);
  c.open("t2"); c.open("t3");
  assert.deepEqual(c.addresses, ["t3", "t2", "t1"]); assert.equal(c.address, "t3");
  assert.equal(c.move(-1), false, "the leftmost cannot go further left (no wrap)");
  assert.deepEqual(c.addresses, ["t3", "t2", "t1"]);
  const strip = c.panels.find((p) => p.root.classList.contains("folded"));
  assert.equal(strip?.address, "t1", "three drawers in 1440: the least recently used folds");
  assert.equal(c.move(1), true);
  assert.deepEqual(c.addresses, ["t2", "t3", "t1"]); assert.equal(c.address, "t3", "still the active one");
  assert.ok(right("t3") < right("t2"), "laid out again: t3 now stands right of t2");
  assert.equal(dom.window.document.activeElement, c.panels[1].input, "and keeps the focus");
  assert.equal(c.move(1), true, "automatically folded drawers can be crossed");
  assert.deepEqual(c.addresses, ["t2", "t1", "t3"]); assert.equal(c.address, "t3");
  assert.ok(right("t3") < right("t1") && right("t1") < right("t2"));
  assert.equal(c.move(-1), true); assert.deepEqual(c.addresses, ["t2", "t3", "t1"]);
  c.open("t1"); c.fold();
  assert.equal(c.address, "t3");
  assert.equal(c.move(1), false, "ordinary explicitly folded drawers cannot be crossed");
  st.inbox = [{ address: "t1", kind: "done" }]; c.update();
  assert.equal(c.move(1), true, "keyboard movement enters the reminder group");
  assert.equal(c.address, "t1");
  assert.deepEqual(c.addresses, ["t2", "t3", "t1"]);
  assert.equal(c.active.root.classList.contains("folded"), false);
  assert.equal(dom.window.document.activeElement, c.active.input);
});

test("conversations: with no drawer focused, → enters the leftmost and ← the rightmost; a click outside lets go of the focus", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div><canvas id=scene></canvas></body>");
  globalThis.document = dom.window.document; globalThis.innerWidth = 3000;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const st = { rooms: [{ id: "r1", machine: null, name: "api" }], people: ["t1", "t2", "t3"].map((a) => ({ address: a, room: "r1", name: a, state: "idle", since: 1 })), inbox: [] };
  const c = new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window), request: async () => [], drafts: { get: () => "", set() {} } });
  const doc = dom.window.document, scene = doc.getElementById("scene");
  c.open("t1");
  assert.equal(c.hasFocus, true, "a drawer just opened has the focus");
  c.pointerDown(c.panels[0].root); assert.equal(c.hasFocus, true, "a click inside keeps it");
  c.pointerDown(scene);
  assert.equal(c.hasFocus, false, "a click outside lets go"); assert.equal(doc.activeElement, doc.body);
  assert.equal(c.address, "t1", "the drawer stays open and active");
  assert.equal(c.cycle(1), true, "one drawer: entered"); assert.equal(doc.activeElement, c.panels[0].input);
  c.open("t2"); c.open("t3");
  assert.deepEqual(c.addresses, ["t3", "t2", "t1"]);
  c.pointerDown(scene); c.cycle(1);
  assert.equal(c.address, "t3", "→ from outside: the leftmost"); assert.equal(doc.activeElement, c.panels[0].input);
  c.pointerDown(scene); c.cycle(-1);
  assert.equal(c.address, "t1", "← from outside: the rightmost"); assert.equal(doc.activeElement, c.panels[2].input);
  c.cycle(-1); assert.equal(c.address, "t2", "from inside: the next one as before");
  c.closeAll(); assert.equal(c.cycle(1), false, "no drawers: nothing");
});

test("conversations: foldAll folds every drawer into a strip and lets go of the focus; one comes back on its own", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document; globalThis.innerWidth = 3000;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const st = { rooms: [{ id: "r1", machine: null, name: "api" }], people: ["t1", "t2", "t3", "t4"].map((a) => ({ address: a, room: "r1", name: a, state: "idle", since: 1 })), inbox: [] };
  const c = new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window), request: async () => [], drafts: { get: () => "", set() {} } });
  const folded = () => c.panels.filter((p) => p.root.classList.contains("folded")).map((p) => p.address);
  assert.equal(c.foldAll(), false, "no drawers: nothing to fold");
  c.open("t1"); c.open("t2"); c.open("t3");
  assert.deepEqual(folded(), [], "three fit in 3000");
  assert.equal(c.foldAll(), true);
  assert.deepEqual(folded(), ["t3", "t2", "t1"], "all folded, none closed");
  assert.equal(c.hasFocus, false, "the focus left the drawers");
  assert.equal(c.cycle(1), false, "no eligible drawer when all are explicitly folded without reminders");
  assert.equal(c.cycle(-1), false);
  assert.equal(c.foldAll(), false, "already folded: nothing to do");
  c.panels.find((p) => p.address === "t2").root.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  assert.deepEqual(folded(), ["t3", "t1"], "a click on a strip opens that one only");
  assert.equal(c.cycle(1), false, "ordinary explicitly folded strips are skipped");
  assert.equal(c.cycle(-1), false);
  st.inbox = [{ address: "t3", kind: "done" }]; c.update();
  assert.equal(c.cycle(1), true);
  assert.equal(c.address, "t3"); assert.deepEqual(folded(), ["t1"], "Cmd+→ unfolds the strip with a reminder");
  c.open("t4");
  assert.deepEqual(folded(), ["t1"], "a new drawer opens; the folded one stays folded");
  c.pointerDown(dom.window.document.body);
  assert.equal(c.cycle(-1), true);
  assert.equal(c.address, "t3", "from the office, left skips ordinary explicit folds");
  c.open("t1");
  assert.deepEqual(folded(), [], "opening its person unfolds it");
});

test("conversations: folded reminders stay between expanded panels and ordinary strips as inbox changes", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document; globalThis.innerWidth = 3000;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const st = { rooms: [], people: ["t1", "t2", "t3", "t4"].map((address) => ({ address, name: address, state: "idle" })), inbox: [] };
  const c = new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window), request: async () => [], drafts: { get: () => "", set() {} } });
  for (const a of ["t1", "t2", "t3", "t4"]) c.open(a);
  c.foldAll(); c.open("t4");
  st.inbox = [{ address: "t1", kind: "done" }, { address: "t2", kind: "ask" }]; c.update();
  assert.deepEqual(c.addresses, ["t4", "t2", "t1", "t3"]);
  assert.equal(c.panels[0].root.classList.contains("folded"), false);
  assert.ok(c.panels.slice(1).every((p) => p.root.classList.contains("folded")));
  st.inbox = [{ address: "t1", kind: "done" }]; c.update();
  assert.deepEqual(c.addresses, ["t4", "t1", "t2", "t3"], "clearing a reminder moves it behind remaining reminders");
  c.open("t3");
  assert.deepEqual(c.addresses, ["t4", "t3", "t1", "t2"]);
  globalThis.innerWidth = 800; c._layout();
  assert.deepEqual(c.addresses, ["t4", "t3", "t1", "t2"], "automatic folding keeps the expanded group in place");
  st.inbox.push({ address: "t4", kind: "ask" }); c.update();
  assert.deepEqual(c.addresses, ["t4", "t3", "t1", "t2"], "a reminder on an automatically folded panel leaves its position unchanged");
  globalThis.innerWidth = 3000; c._layout();
  assert.deepEqual(c.addresses, ["t4", "t3", "t1", "t2"]);
  assert.ok(c.panels.slice(0, 2).every((p) => !p.root.classList.contains("folded")), "space restored: automatic folds reopen in place");
  for (let i = 1; i < c.panels.length; i++) assert.ok(parseFloat(c.panels[i - 1].root.style.right) > parseFloat(c.panels[i].root.style.right));
});

test("conversations: onOpen reports whose drawer is open (not folded), after every layout", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document; globalThis.innerWidth = 3000;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const st = { rooms: [{ id: "r1", machine: null, name: "api" }], people: ["t1", "t2"].map((a) => ({ address: a, room: "r1", name: a, state: "idle", since: 1 })), inbox: [] };
  const seen = [];
  const c = new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window), request: async () => [], drafts: { get: () => "", set() {} }, onOpen: (a) => seen.push([...a].sort()) });
  c.open("t1"); c.open("t2");
  assert.deepEqual(seen.at(-1), ["t1", "t2"], "both open, the unfocused one too");
  c.fold();
  assert.deepEqual(seen.at(-1), ["t1"], "a strip does not count");
  c.foldAll();
  assert.deepEqual(seen.at(-1), []);
  c.open("t1");
  assert.deepEqual(seen.at(-1), ["t1"]);
  c.close();
  assert.deepEqual(seen.at(-1), [], "closed");
});

test("conversations: fold() folds the active drawer and moves the focus left (right from the leftmost); the last lets go", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document; globalThis.innerWidth = 3000;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const st = { rooms: [{ id: "r1", machine: null, name: "api" }], people: ["t1", "t2", "t3"].map((a) => ({ address: a, room: "r1", name: a, state: "idle", since: 1 })), inbox: [] };
  const c = new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window), request: async () => [], drafts: { get: () => "", set() {} } });
  const doc = dom.window.document, folded = () => c.panels.filter((p) => p.root.classList.contains("folded")).map((p) => p.address);
  const at = (a) => c.panels.find((p) => p.address === a);
  assert.equal(c.fold(), false, "no drawers");
  c.open("t1"); c.open("t2"); c.open("t3");
  assert.deepEqual(c.addresses, ["t3", "t2", "t1"]);
  c.open("t2");
  assert.equal(c.fold(), true);
  assert.deepEqual(c.addresses, ["t3", "t1", "t2"]);
  assert.deepEqual(folded(), ["t2"]); assert.equal(c.address, "t3", "the one on its left");
  assert.equal(doc.activeElement, at("t3").input);
  c.fold();
  assert.deepEqual(c.addresses, ["t1", "t2", "t3"]);
  assert.deepEqual(folded(), ["t2", "t3"]); assert.equal(c.address, "t1", "the leftmost open: the one on its right");
  assert.equal(doc.activeElement, at("t1").input);
  c.fold();
  assert.deepEqual(folded(), ["t2", "t3", "t1"], "the last open one folds too");
  assert.equal(c.hasFocus, false, "and the focus leaves the drawers");
  assert.equal(c.fold(), false, "nothing open: nothing to fold");
});

test("conversations: a folded drawer leaves a reply unread (no mark_seen) and says so on its strip; unfolding reads it", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document; globalThis.innerWidth = 3000;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const st = { rooms: [{ id: "r1", machine: null, name: "api" }], inbox: [{ kind: "done", address: "t1", since: 5 }],
    people: [{ address: "t1", room: "r1", name: "A", state: "done", since: 5 }, { address: "t2", room: "r1", name: "B", state: "idle", since: 1 }] };
  const seen = [];
  const request = async (op, a) => { if (op === "mark_seen") seen.push(a.address); return op === "posts" ? [{ id: "p1", at: 1, kind: "done", source: "transcript", markdown: "hi" }] : null; };
  const c = new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window), request, connected: () => true, drafts: { get: () => "", set() {} } });
  const tick = () => new Promise((r) => setImmediate(r));
  c.open("t2"); c.open("t1");
  c.fold();                                   // folded before its reply came in
  await tick(); await tick(); c.update();
  const t1 = c.panels.find((p) => p.address === "t1");
  assert.ok(t1.root.classList.contains("folded"));
  assert.deepEqual(seen, [], "folded: the reply stays unread (inbox keeps it, the agent keeps cheering)");
  assert.equal(t1.root.dataset.unread, "done", "the strip says there is a new reply");
  t1.root.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  await tick();
  assert.deepEqual(seen, ["t1"], "unfolded: now it is read");
  st.inbox = []; st.people[0].state = "idle"; c.update();
  assert.equal(t1.root.dataset.unread, "", "read: no marker");
  st.inbox = [{ kind: "ask", address: "t2", since: 9, readable: true }]; st.people[1].state = "blocked"; c.update();
  assert.equal(c.panels.find((p) => p.address === "t2").root.dataset.unread, "ask", "an ask is marked too");
});

test("conversations: closing a drawer reopens a strip folded only for room; a strip folded by Esc stays a strip", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document; globalThis.innerWidth = 1440;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const st = { rooms: [{ id: "r1", machine: null, name: "api" }], people: ["t1", "t2", "t3", "t4"].map((a) => ({ address: a, room: "r1", name: a, state: "idle", since: 1 })), inbox: [] };
  const c = new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window), request: async () => [], drafts: { get: () => "", set() {} }, minLeftFree: 400 });
  const folded = () => c.panels.filter((p) => p.root.classList.contains("folded")).map((p) => p.address);
  // 1440 with the welcome tour's 400 px kept free: A, then B (A folds for room), then B closes: A opens again and is the active one (Cmd+W closes it)
  c.open("t1"); c.open("t2");
  assert.deepEqual(folded(), ["t1"], "two in 1440: the older is a strip for lack of room");
  c.close("t2");
  assert.deepEqual(folded(), [], "room freed: the strip folded only for room opens again");
  assert.equal(c.address, "t1", "and is active");
  c.close();
  assert.deepEqual(c.addresses, [], "so Cmd+W closes it");
  // a strip folded by Esc stays a strip after another closes
  c.open("t2"); c.open("t3");
  c.fold();                                    // t3 folded by Esc (t2 is a strip for room)
  assert.equal(c.address, "t2", "Esc focuses and expands the automatically folded neighbor");
  assert.equal(dom.window.document.activeElement, c.active.input);
  assert.deepEqual(folded(), ["t3"]);
  c.open("t1");                                // t1 open; t2 and t3 strips
  assert.deepEqual(folded(), ["t2", "t3"]);
  c.close("t1");
  assert.deepEqual(folded(), ["t3"], "the Esc-folded strip stays a strip; the room-folded one (t2) opens");
  assert.equal(c.address, "t2");
  c.close("t2");
  assert.deepEqual(folded(), ["t3"], "the last open one closed: the Esc-folded strip stays a strip");
  assert.equal(c.address, null, "and no drawer is active");
  c.panels.find((p) => p.address === "t3").root.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  assert.deepEqual(folded(), [], "a click still opens a strip");
});

test("conversations: a turn that ends in an open, unfocused drawer glows it until the drawer gets the focus", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div><canvas id=scene tabindex=0></canvas></body>");
  globalThis.document = dom.window.document; globalThis.innerWidth = 3000;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const st = { rooms: [{ id: "r1", machine: null, name: "api" }], inbox: [],
    people: ["t1", "t2"].map((a) => ({ address: a, room: "r1", name: a, state: "working", since: 1 })) };
  const c = new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window), request: async () => [], drafts: { get: () => "", set() {} } });
  const doc = dom.window.document, at = (a) => c.panels.find((p) => p.address === a);
  const glows = () => c.panels.filter((p) => p.root.classList.contains("finished")).map((p) => p.address);
  c.open("t1"); c.open("t2");                       // t2 has the focus
  st.people = st.people.map((p) => ({ ...p, state: "done", since: 2 })); c.update();
  assert.deepEqual(glows(), ["t1"], "the unfocused one glows; the focused one does not");
  st.people = st.people.map((p) => ({ ...p, state: "idle", since: 3 })); c.update();
  assert.deepEqual(glows(), ["t1"], "it stays after the reply is read (done → idle)");
  at("t1").input.focus();
  assert.deepEqual(glows(), [], "focus clears it");
  // an agent that goes working → idle without reporting done finishes too
  st.people = st.people.map((p) => ({ ...p, state: "working", since: 4 })); c.update();
  doc.getElementById("scene").focus();
  st.people = st.people.map((p) => ({ ...p, state: "idle", since: 5 })); c.update();
  assert.deepEqual(glows(), ["t2", "t1"], "working → idle with nothing focused: both glow");
  st.people.push({ address: "t3", room: "r1", name: "t3", state: "done", since: 6 }); c.open("t3"); doc.getElementById("scene").focus(); c.update();
  assert.equal(at("t3").root.classList.contains("finished"), false, "a drawer opened on a finished agent does not glow");
});

test("conversations: an open drawer reads a reply (mark_seen) only once it has the focus: the agent stays done till then", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div><canvas id=scene tabindex=0></canvas></body>");
  globalThis.document = dom.window.document; globalThis.innerWidth = 3000;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const st = { rooms: [{ id: "r1", machine: null, name: "api" }], inbox: [],
    people: ["t1", "t2"].map((a) => ({ address: a, room: "r1", name: a, state: "working", since: 1 })) };
  const seen = [];
  const request = async (op, a) => { if (op === "mark_seen") seen.push(a.address); return op === "posts" ? [{ id: "p1", at: 1, kind: "done", source: "transcript", markdown: "hi" }] : null; };
  const c = new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window), request, connected: () => true, drafts: { get: () => "", set() {} } });
  const tick = () => new Promise((r) => setImmediate(r));
  c.open("t1"); c.open("t2");                       // t2 has the focus
  st.people = st.people.map((p) => ({ ...p, state: "done", since: 2 })); c.update();
  await tick(); await tick(); c.update();
  assert.deepEqual(seen, ["t2"], "the focused drawer reads its reply; the other waits");
  c.panels.find((p) => p.address === "t1").input.focus();
  await tick();
  assert.deepEqual(seen, ["t2", "t1"], "focus reads it");
});

test("conversations: a click anywhere on a strip (its name too) unfolds it and puts the focus in it", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document; globalThis.innerWidth = 3000;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const st = { rooms: [{ id: "r1", machine: null, name: "api" }], inbox: [], people: ["t1", "t2"].map((a) => ({ address: a, room: "r1", name: a, state: "idle", since: 1 })) };
  const c = new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window), request: async () => [], drafts: { get: () => "", set() {} } });
  c.open("t1"); c.open("t2"); c.foldAll();
  const t1 = c.panels.find((p) => p.address === "t1");
  t1.nameEl.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  assert.equal(t1.root.classList.contains("folded"), false);
  assert.equal(dom.window.document.activeElement, t1.input, "the composer has the focus");
  assert.equal(t1.renaming, false, "and the click did not start a rename");
});

test("dock: the space list and the ports panel never show together", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document;
  const { Dock } = await import("../renderer/ui/dock.js");
  let portsOpen = false; const log = [];
  const dock = new Dock({ host: dom.window.document.getElementById("ui"), getState: () => ({ rooms: [], people: [] }), getFloor: () => "vps", request: async () => null,
    actions: { newRoom() {}, hire() {}, settings() {}, look() {}, ports: () => { portsOpen = true; log.push("open"); }, portsOpen: () => portsOpen, closePorts: () => { if (portsOpen) log.push("close"); portsOpen = false; } } });
  dock.portsBtn.click();
  assert.equal(portsOpen, true); assert.ok(dock.portsBtn.classList.contains("on"));
  dock.roomsBtn.click();
  assert.equal(dock.listOpen, true); assert.equal(portsOpen, false, "opening the list puts the ports panel away");
  dock.portsBtn.click();
  assert.equal(dock.listOpen, false, "and opening ports closes the list"); assert.equal(portsOpen, true);
  dock.portsBtn.click();
  assert.equal(portsOpen, false, "a second click on Ports closes it"); assert.ok(!dock.portsBtn.classList.contains("on"));
});

test("dock: Close asks first; only a second click (1.5 s on, within 4 s more) sends close_room", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document;
  const { Dock } = await import("../renderer/ui/dock.js");
  const calls = [];
  const st = { rooms: [{ id: "r1", machine: null, name: "api", folder: "/w", online: true }], people: [] };
  let now = 0;
  const dock = new Dock({ host: dom.window.document.getElementById("ui"), getState: () => st, getFloor: () => null, request: async (op, a) => { calls.push([op, a]); return { closed: 0 }; },
    actions: { newRoom() {}, hire() {}, settings() {}, look() {}, ports() {} }, now: () => now });
  assert.equal(dock.setBtn.textContent, "⚙ 设置");
  dock.toggleList(true);
  const closeBtn = () => [...dock.list.querySelectorAll("button")].find((b) => b.dataset.act === "close");
  closeBtn().click();
  assert.equal(calls.length, 0); assert.equal(closeBtn().textContent, "确认关闭"); assert.match(dock.list.textContent, /会结束这个空间里的全部终端/);
  closeBtn().click(); await new Promise((r) => setImmediate(r));
  assert.equal(calls.length, 0, "a double click does not close");
  now += 1500;
  closeBtn().click(); await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, [["close_room", { roomId: "r1" }]]);
});

test("dock: a closed space reports its agents and terminals so their memory goes; a failed close reports nothing", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document;
  const { Dock } = await import("../renderer/ui/dock.js");
  const mkSt = () => ({ rooms: [{ id: "r1", machine: null, name: "api", folder: "/w", online: true }], people: [{ address: "t1", room: "r1", name: "A", state: "idle" }, { address: "t5", room: "r2", name: "B", state: "idle" }], shells: [{ address: "s1", room: "r1", title: "zsh", embedded: true }] });
  for (const [fail, want] of [[false, [["t1", "s1"]]], [true, []]]) {
    const st = mkSt(), closed = []; let now = 0;
    const dock = new Dock({ host: dom.window.document.getElementById("ui"), getState: () => st, getFloor: () => null, now: () => now,
      request: async () => { if (fail) throw new Error("nope"); st.people = []; st.shells = []; return { closed: 2 }; },
      actions: { newRoom() {}, hire() {}, settings() {}, look() {}, ports() {}, roomClosed: (a) => closed.push(a) } });
    dock.toggleList(true);
    const closeBtn = () => [...dock.list.querySelectorAll("button")].find((b) => b.dataset.act === "close");
    closeBtn().click(); now += 1500; closeBtn().click(); await new Promise((r) => setImmediate(r));
    assert.deepEqual(closed, want, fail ? "failed" : "closed");
  }
});

test("dock: ⛶ toggles fullscreen through its action and follows the window's state; no action, no button", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document;
  const { Dock } = await import("../renderer/ui/dock.js");
  const base = { host: dom.window.document.getElementById("ui"), getState: () => ({ rooms: [], people: [] }), getFloor: () => null, request: async () => null };
  let n = 0;
  const dock = new Dock({ ...base, actions: { newRoom() {}, hire() {}, settings() {}, look() {}, ports() {}, fullscreen: () => { n++; } } });
  assert.equal(dock.fullBtn.hidden, false);
  dock.fullBtn.click();
  assert.equal(n, 1);
  dock.setFullscreen(true);
  assert.ok(dock.fullBtn.classList.contains("on")); assert.equal(dock.fullBtn.title, "退出全屏");
  dock.setFullscreen(false);
  assert.ok(!dock.fullBtn.classList.contains("on")); assert.equal(dock.fullBtn.title, "全屏");
  const plain = new Dock({ ...base, actions: { newRoom() {}, hire() {}, settings() {}, look() {}, ports() {} } });
  assert.equal(plain.fullBtn.hidden, true);
});

test("drop files: paths go into the message at the caret (quoted when needed); remote agents get copies; folders refused for remote", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document;
  const { ConversationPanel, shellWord, droppedFiles } = await import("../renderer/ui/conversation.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  assert.equal(shellWord("/Users/me/a.png"), "/Users/me/a.png");
  assert.equal(shellWord("/Users/me/my file's.png"), "'/Users/me/my file'\\''s.png'");
  const dt = { items: [{ kind: "file", getAsFile: () => "F1", webkitGetAsEntry: () => ({ isDirectory: false }) }, { kind: "file", getAsFile: () => "D", webkitGetAsEntry: () => ({ isDirectory: true }) }, { kind: "string" }] };
  assert.deepEqual(droppedFiles(dt, (f) => (f === "F1" ? "/a.png" : "/dir")), [{ path: "/a.png", dir: false }, { path: "/dir", dir: true }]);
  const calls = [], drafts = new Map();
  const st = { rooms: [{ id: "r1", machine: null, name: "api" }, { id: "vps/r2", machine: "vps", name: "far" }], people: [{ address: "t1", room: "r1", name: "A", state: "idle", since: 1 }, { address: "vps/t5", room: "vps/r2", name: "B", state: "idle", since: 1 }], inbox: [] };
  const mkPanel = () => new ConversationPanel({ host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window),
    drafts: { get: (a) => drafts.get(a) ?? "", set: (a, t) => drafts.set(a, t) },
    request: async (op, a) => { calls.push([op, a]); if (op === "put_files") return { paths: a.address.includes("/") ? a.paths.map((p) => `/home/u/put/${p.split("/").pop()}`) : a.paths, copied: a.address.includes("/") }; return []; } });
  const p = mkPanel();
  p.open("t1");
  p.input.value = "look at"; p.input.setSelectionRange(7, 7);
  assert.equal(await p.dropFiles([{ path: "/Users/me/shot one.png", dir: false }, { path: "/Users/me/src", dir: true }]), true);
  assert.equal(p.input.value, "look at '/Users/me/shot one.png' /Users/me/src ");
  assert.equal(drafts.get("t1"), p.input.value, "kept in the draft");
  assert.equal(calls.filter((c) => c[0] === "send").length, 0, "nothing sent");
  const q = mkPanel();
  q.open("vps/t5");
  assert.equal(await q.dropFiles([{ path: "/Users/me/a.png", dir: false }]), true);
  assert.equal(q.input.value, "/home/u/put/a.png ");
  assert.equal(await q.dropFiles([{ path: "/Users/me/src", dir: true }]), false);
  assert.match(q.noteEl.textContent, /文件夹/);
});

// ---- space list: Hire / Manage / Close ----
const manageEnv = async ({ request, timers } = {}) => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document;
  const { Dock } = await import("../renderer/ui/dock.js");
  const calls = [], acts = [];
  const st = {
    rooms: [{ id: "r1", machine: null, name: "api", folder: "/w", online: true }, { id: "r2", machine: null, name: "web", folder: "/x", online: true }],
    people: [{ address: "t1", room: "r1", name: "rate limiter", state: "working" }, { address: "t2", room: "r1", name: "load test", state: "blocked" }, { address: "t3", room: "r2", name: "web", state: "idle" }],
    shells: [{ address: "ts1", room: "r1", tab: "1", title: "zsh", embedded: true }, { address: "ts2", room: "r1", tab: "1", title: "", embedded: true }, { address: "t8", room: "r1", tab: "1", title: "vim", embedded: false }],
  };
  const clock = { now: 0 };
  const dock = new Dock({ host: dom.window.document.getElementById("ui"), getState: () => st, getFloor: () => null, now: () => clock.now, ...(timers ? { timers } : {}),
    request: request ?? (async (op, a) => { calls.push([op, a]); return null; }),
    actions: { newRoom() {}, hire: (id) => acts.push(["hire", id]), settings() {}, look() {}, ports() {}, openPerson: (a) => acts.push(["person", a]), openTerminal: (a) => acts.push(["terminal", a]) } });
  dock.toggleList(true);
  const row = (id) => dock.list.querySelector(`.dock-room[data-room="${id}"]`);
  const btns = (el, act) => [...el.querySelectorAll(`button[data-act="${act}"]`)];
  return { dom, dock, st, calls, acts, row, btns, later: (ms) => { clock.now += ms; } };
};

test("dock: a row has Hire / Manage / Close", async () => {
  const { row } = await manageEnv();
  const labels = [...row("r1").querySelectorAll(".dock-acts button")].map((b) => [b.dataset.act, b.textContent]);
  assert.deepEqual(labels, [["hire", "招人"], ["manage", "管理"], ["close", "关闭"]]);
  assert.equal(row("r1").querySelector('button[data-act="shell"]'), null, "no Open-terminal button");
});

test("dock: Manage lists the space's agents and office terminals; clicking a name opens its drawer", async () => {
  const { dock, row, btns, acts } = await manageEnv();
  btns(row("r1"), "manage")[0].click();
  assert.equal(dock.manageOpen, "r1");
  const list = row("r1").querySelector(".dock-manage");
  assert.ok(list, "drawn under the row");
  const names = btns(list, "open").map((b) => b.textContent);
  assert.deepEqual(names, ["rate limiter", "load test", "zsh", "ts2"], "agents, then embedded shells (title or address); a non-embedded shell is left out");
  assert.match(list.textContent, /工作中/); assert.match(list.textContent, /等你批准/);
  assert.deepEqual(btns(list, "end").map((b) => b.textContent), ["解雇", "解雇", "关闭", "关闭"]);
  btns(list, "open")[0].click();
  assert.deepEqual(acts.at(-1), ["person", "t1"]);
  assert.equal(dock.listOpen, false, "opening a drawer puts the list away");
  dock.toggleList(true);   // reopened, Manage is still open on that space
  btns(row("r1").querySelector(".dock-manage"), "open")[2].click();
  assert.deepEqual(acts.at(-1), ["terminal", "ts1"]);
  dock.toggleList(true);
  btns(row("r2"), "manage")[0].click();
  assert.equal(dock.manageOpen, "r2", "one at a time");
  assert.equal(row("r1").querySelector(".dock-manage"), null);
  btns(row("r2"), "manage")[0].click();
  assert.equal(dock.manageOpen, null, "a second click folds it");
});

test("dock: Dismiss / Close in Manage ask first, then send dismiss", async () => {
  const { row, btns, calls, later } = await manageEnv();
  btns(row("r1"), "manage")[0].click();
  const end = (i) => btns(row("r1").querySelector(".dock-manage"), "end")[i];
  end(2).click();
  assert.deepEqual(calls, [["dismiss_check", { address: "ts1" }]]); assert.equal(end(2).textContent, "确认"); assert.equal(end(0).textContent, "解雇");
  end(2).click(); await new Promise((r) => setImmediate(r));
  assert.equal(calls.length, 1, "not within 1.5 s");
  later(1500);
  end(2).click(); await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls.at(-1), ["dismiss", { address: "ts1" }]);
  // the arming expires 4 s after it can be answered
  const realSet = globalThis.setTimeout; let fire;
  globalThis.setTimeout = (f, ms) => { if (ms === 5500) { fire = f; return 0; } return realSet(f, ms); };
  try { end(3).click(); } finally { globalThis.setTimeout = realSet; }
  assert.equal(end(3).textContent, "确认");
  fire(); assert.equal(end(3).textContent, "关闭");
  // a failure is a note on that row
  const e2 = await manageEnv({ request: async (op) => { if (op === "dismiss_check") return { busy: false, what: null }; throw new Error("nope"); } });
  btns(e2.row("r1"), "manage")[0].click();
  const end3 = (i) => btns(e2.row("r1").querySelector(".dock-manage"), "end")[i];
  end3(3).click(); await new Promise((r) => setImmediate(r)); e2.later(1500); end3(3).click(); await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
  assert.match(e2.row("r1").querySelector(".dock-manage").textContent, /nope/);
});

test("dock: a working agent or a busy terminal warns and needs a 1.5 s hold after the 1.5 s wait; an idle one a click", async () => {
  const calls = [], q = [];
  const risk = { t1: { busy: true, what: null }, ts1: { busy: true, what: "node" }, ts2: { busy: false, what: null } };
  const timers = { set: (f, ms) => { q.push({ f, ms }); return q.length; }, clear: (id) => { if (q[id - 1]) q[id - 1].f = null; } };
  const e = await manageEnv({ timers, request: async (op, a) => { calls.push([op, a]); if (op === "dismiss_check") { if (!risk[a.address]) throw new Error("x"); return risk[a.address]; } return null; } });
  const win = e.dom.window, pd = (el) => el.dispatchEvent(new win.Event("pointerdown", { bubbles: true }));
  const up = () => win.dispatchEvent(new win.Event("pointerup"));
  const fire = () => { const h = q.filter((x) => x.ms === 1500 && x.f); q.length = 0; for (const x of h) x.f(); };
  e.btns(e.row("r1"), "manage")[0].click();
  const list = () => e.row("r1").querySelector(".dock-manage");
  const end = (i) => e.btns(list(), "end")[i];
  end(0).click(); await tick();
  assert.deepEqual(calls, [["dismiss_check", { address: "t1" }]]);
  assert.match(list().textContent, /正在干活/); assert.equal(end(0).textContent, "按住确认");
  pd(end(0)); assert.equal(q.filter((x) => x.f).length, 0, "no hold within the first 1.5 s");
  e.later(1500);
  end(0).click(); await tick();
  assert.ok(!calls.some((c) => c[0] === "dismiss"), "a click is not enough");
  pd(end(0)); assert.ok(end(0).classList.contains("holding"));
  up(); assert.ok(!end(0).classList.contains("holding"), "let go early: nothing");
  fire(); await tick();
  assert.ok(!calls.some((c) => c[0] === "dismiss"));
  pd(end(0)); fire(); await tick();
  assert.deepEqual(calls.at(-1), ["dismiss", { address: "t1" }], "held for 1.5 s: dismissed");
  // a terminal running a program names it; one that runs nothing is a plain two-click close
  end(2).click(); await tick();
  assert.match(list().textContent, /还在运行 node/);
  end(3).click(); await tick();
  assert.equal(end(3).textContent, "确认"); assert.doesNotMatch(list().textContent, /还在运行/);
  e.later(1500); end(3).click(); await tick();
  assert.deepEqual(calls.at(-1), ["dismiss", { address: "ts2" }]);
  // a check that fails counts as busy
  end(1).click(); await tick();
  assert.equal(end(1).textContent, "按住确认");
});

// ---- terminal drawer ----
const termEnv = async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>", { pretendToBeVisual: true });
  globalThis.document = dom.window.document; globalThis.innerWidth = 3000;
  const { TerminalDrawer, TERM_W_KEY } = await import("../renderer/ui/terminal.js");
  const store = new Map(); const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const calls = []; let dataFn, endFn, attachFail = null;
  const term = {
    attach: async (a, c, r) => { calls.push(["attach", a, c, r]); if (attachFail) throw new Error(attachFail); return { session: "s1" }; },
    input: (s, d) => calls.push(["input", s, d]), resize: (s, c, r) => calls.push(["resize", s, c, r]),
    focus: (s, on) => calls.push(["focus", s, on]), detach: (s) => calls.push(["detach", s]),
    subs: 0,
    onData: (f) => { dataFn = f; term.subs++; return () => { if (dataFn === f) dataFn = null; term.subs--; }; },
    onEnd: (f) => { endFn = f; term.subs++; return () => { if (endFn === f) endFn = null; term.subs--; }; },
    emitData: (s, b) => dataFn?.(s, b), emitEnd: (s, r) => endFn?.(s, r), failAttach: (m) => { attachFail = m; },
  };
  const xt = { writes: [], fitted: { cols: 100, rows: 30 }, disposed: false };
  const createXterm = (el) => {
    const inner = dom.window.document.createElement("div"); inner.className = "xterm"; el.append(inner); xt.el = inner;
    return { write: (b) => xt.writes.push(b), onData: (f) => { xt.type = f; }, onFocus: (f) => { xt.focus = f; }, onBlur: (f) => { xt.blur = f; },
      focus() {}, fit: () => xt.fitted, dispose: () => { xt.disposed = true; } };
  };
  const state = { rooms: [{ id: "r1", name: "api", folder: "/work/api" }], shells: [{ address: "t9", room: "r1", tab: "1", title: "zsh", embedded: true }], people: [] };
  const closed = [], active = [];
  const mkDrawer = (extra = {}) => new TerminalDrawer({ host: dom.window.document.getElementById("ui"), getState: () => state, term, createXterm, storage,
    onClose: (a) => closed.push(a), onActive: (a) => active.push(a), ...extra });
  return { dom, term, xt, calls, store, storage, closed, active, mkDrawer, TERM_W_KEY, state };
};

test("terminal drawer: opening attaches with the fitted size and relays both ways", async () => {
  const e = await termEnv(); const d = e.mkDrawer();
  d.open("t9"); await tick();
  assert.deepEqual(e.calls[0], ["attach", "t9", 100, 30]);
  assert.equal(d.nameEl.textContent, "api"); assert.equal(d.subEl.textContent, "/work/api");
  const bytes = new TextEncoder().encode("你好");
  e.term.emitData("s1", bytes);
  assert.equal(e.xt.writes[0], bytes, "bytes written as given");
  assert.deepEqual(e.active, ["t9"]);
  e.xt.type("ls\r"); assert.deepEqual(e.calls.at(-1), ["input", "s1", "ls\r"]);
  e.xt.focus(); assert.deepEqual(e.calls.at(-1), ["focus", "s1", true]);
  e.xt.fitted = { cols: 80, rows: 20 }; d.layoutChanged();
  assert.deepEqual(e.calls.at(-1), ["resize", "s1", 80, 20]);
  assert.equal(d.noteEl.hidden, true);
});

test("terminal drawer: dropped files are pasted as shell words; remote ones copied first; folders refused for remote", async () => {
  const e = await termEnv();
  const reqs = [];
  const request = async (op, a) => { reqs.push([op, a]); if (op === "put_files") return { paths: a.address.includes("/") ? a.paths.map((p) => `/home/u/put/${p.split("/").pop()}`) : a.paths, copied: a.address.includes("/") }; return null; };
  const d = e.mkDrawer({ request });
  assert.equal(await d.dropFiles([{ path: "/a.png", dir: false }]), false, "not attached yet: nothing");
  d.open("t9"); await tick();
  assert.equal(await d.dropFiles([{ path: "/Users/me/shot one.png", dir: false }, { path: "/Users/me/src", dir: true }]), true);
  assert.deepEqual(e.calls.at(-1), ["input", "s1", "'/Users/me/shot one.png' /Users/me/src "], "typed, never run (no \\r)");
  assert.equal(await d.dropFiles([]), false); assert.match(d.noteEl.textContent, /本机/);
  e.state.shells.push({ address: "vps/t2", room: "r1", tab: "2", title: "zsh", embedded: true });
  const r = e.mkDrawer({ request }); r.open("vps/t2"); await tick();
  assert.equal(await r.dropFiles([{ path: "/Users/me/src", dir: true }]), false);
  assert.match(r.noteEl.textContent, /文件夹/);
  assert.equal(await r.dropFiles([{ path: "/Users/me/a.png", dir: false }]), true);
  assert.deepEqual(e.calls.at(-1), ["input", "s1", "/home/u/put/a.png "]);
  assert.deepEqual(reqs.at(-1), ["put_files", { address: "vps/t2", paths: ["/Users/me/a.png"] }]);
  const off = e.mkDrawer({ request, connected: () => false }); off.open("t9"); await tick();
  assert.equal(await off.dropFiles([{ path: "/a.png", dir: false }]), false); assert.match(off.noteEl.textContent, /未连接/);
});

test("terminal drawer: attach failure shows the reason and stays open", async () => {
  const e = await termEnv(); e.term.failAttach("boom"); const d = e.mkDrawer();
  d.open("t9"); await tick();
  assert.match(d.noteEl.textContent, /boom/); assert.ok(d.isOpen);
});

test("terminal drawer: × detaches, never dismisses", async () => {
  const e = await termEnv(); const d = e.mkDrawer();
  d.open("t9"); await tick();
  d.closeBtn.click();
  assert.deepEqual(e.calls.filter((c) => c[0] === "detach"), [["detach", "s1"]]);
  assert.ok(e.xt.disposed); assert.deepEqual(e.closed, ["t9"]); assert.equal(d.isOpen, false);
  assert.ok(!e.calls.some((c) => c[0] === "kill"));
});

test("terminal drawer: a shell that exits closes it; a lost stream keeps it with a note and a reconnect", async () => {
  const e = await termEnv(); let d = e.mkDrawer();
  d.open("t9"); await tick();
  e.term.emitEnd("s1", "exited"); assert.deepEqual(e.closed, ["t9"]);
  const e2 = await termEnv(); d = e2.mkDrawer();
  d.open("t9"); await tick();
  e2.term.emitEnd("s1", "server_stop");
  assert.ok(d.isOpen); assert.match(d.noteEl.textContent, /server_stop/); assert.equal(d.reconnectBtn.hidden, false);
  e2.xt.type("x"); assert.ok(!e2.calls.some((c) => c[0] === "input"), "input stops");
  d.reconnectBtn.click(); await tick();
  assert.equal(e2.calls.filter((c) => c[0] === "attach").length, 2);
  assert.equal(d.noteEl.hidden, true, "note gone on success");
  e2.xt.type("y"); assert.deepEqual(e2.calls.at(-1), ["input", "s1", "y"]);
});

test("terminal drawer: keys typed in it never reach window listeners", async () => {
  const e = await termEnv(); const d = e.mkDrawer();
  d.open("t9"); await tick();
  let n = 0; const f = () => n++; e.dom.window.addEventListener("keydown", f);
  e.xt.el.dispatchEvent(new e.dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  e.dom.window.removeEventListener("keydown", f);
  assert.equal(n, 0);
});

test("terminal drawer: each terminal keeps its own width, restored from storage and clamped", async () => {
  const e = await termEnv(); const { drawerW } = await import("../renderer/ui/conversations.js");
  const d = e.mkDrawer(); d.open("t9");
  assert.equal(d.prefW, drawerW(3000), "never dragged: a normal drawer's width");
  e.storage.setItem(e.TERM_W_KEY, JSON.stringify({ t9: 700 })); assert.equal(d.prefW, 700);
  d.prefW = 100; assert.equal(d.prefW, 360, "min 360"); assert.deepEqual(JSON.parse(e.store.get(e.TERM_W_KEY)), { t9: 360 });
  d.prefW = 9999; assert.equal(d.prefW, 2880, "max window - 120");
  d.prefW = 800;
  const other = e.mkDrawer(); other.open("t8");
  assert.equal(other.prefW, drawerW(3000), "another terminal is not resized by this one's drag");
  other.prefW = 500;
  assert.equal(d.prefW, 800); assert.equal(other.prefW, 500);
  const again = e.mkDrawer(); again.open("t9"); assert.equal(again.prefW, 800, "reopening a terminal restores its width");
  e.storage.setItem(e.TERM_W_KEY, "[1]"); assert.equal(again.prefW, drawerW(3000), "a bad stored value: the normal width");
  e.store.clear(); const f = e.mkDrawer({ storage: { getItem() { throw new Error("no"); }, setItem() { throw new Error("no"); } } });
  f.open("t7"); f.prefW = 640; assert.equal(f.prefW, 640, "no storage: kept in memory");
});

const agentState = (e) => { e.state.people = [{ address: "t1", room: "r1", name: "Ada", state: "idle" }, { address: "vps/t2", room: "r1", name: "Bo", state: "idle" }]; };

test("terminal drawer: an agent attaches, shows its name and folder, and has a switch back to chat", async () => {
  const e = await termEnv(); agentState(e);
  const switched = []; const d = e.mkDrawer({ onSwitch: (a, v) => switched.push([a, v]) });
  d.open("t1"); await tick();
  assert.deepEqual(e.calls[0], ["attach", "t1", 100, 30]);
  assert.equal(d.nameEl.textContent, "Ada"); assert.equal(d.subEl.textContent, "/work/api");
  assert.equal(d.switchBtn.hidden, false);
  d.switchBtn.click();
  assert.deepEqual(switched, [["t1", "chat"]]);
});

test("terminal drawer: an office terminal has no switch", async () => {
  const e = await termEnv(); agentState(e); const d = e.mkDrawer({ onSwitch: () => assert.fail("no switch") });
  d.open("t9"); await tick();
  assert.equal(d.switchBtn.hidden, true);
});

test("terminal drawer: an agent's output does not drive the typing animation; a shell's does", async () => {
  const e = await termEnv(); agentState(e); const d = e.mkDrawer();
  d.open("t1"); await tick();
  e.term.emitData("s1", new Uint8Array([65]));
  assert.deepEqual(e.active, []);
  assert.equal(e.xt.writes.length, 1);
});

test("terminal drawer: an agent on another machine gets no path links; a local one does", async () => {
  const e = await termEnv(); agentState(e); e.term.openPath = async () => {};
  const seen = [];
  const d = e.mkDrawer({ createXterm: (el, o) => { seen.push(o.openPath); return { write() {}, onData() {}, onFocus() {}, onBlur() {}, focus() {}, fit: () => ({ cols: 80, rows: 24 }), dispose() {} }; } });
  d.open("vps/t2"); await tick();
  d.open("t1"); await tick();
  assert.equal(seen[0], null); assert.equal(typeof seen[1], "function");
});

test("terminal drawer: URL clicks go to the term's own openUrl when it has one (the welcome world's), else the default", async () => {
  const e = await termEnv();
  const seen = [];
  const stub = (el, o) => { seen.push(o.openUrl); return { write() {}, onData() {}, onFocus() {}, onBlur() {}, focus() {}, fit: () => ({ cols: 80, rows: 24 }), dispose() {} }; };
  e.mkDrawer({ createXterm: stub }).open("t9"); await tick();
  assert.equal(seen[0], undefined, "no openUrl: createXterm's default (the browser)");
  const opened = []; e.term.openUrl = (u) => opened.push(u);
  e.mkDrawer({ createXterm: stub }).open("t9"); await tick();
  seen[1]("http://localhost:5173/");
  assert.deepEqual(opened, ["http://localhost:5173/"]);
});

test("terminal drawer: an agent that exits closes its drawer", async () => {
  const e = await termEnv(); agentState(e); const d = e.mkDrawer();
  d.open("t1"); await tick();
  e.term.emitEnd("s1", "exited");
  assert.deepEqual(e.closed, ["t1"]); assert.equal(d.isOpen, false);
});

test("terminal widths: forgetTermWidth drops one address and leaves the others", async () => {
  const { forgetTermWidth, TERM_W_KEY } = await import("../renderer/ui/terminal.js");
  const m = new Map([[TERM_W_KEY, JSON.stringify({ t1: 700, t2: 500 })]]);
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  forgetTermWidth("t1", storage);
  assert.deepEqual(JSON.parse(m.get(TERM_W_KEY)), { t2: 500 });
  forgetTermWidth("t9", { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } });   // never throws
});

test("terminal drawer: an agent's finished turn is marked seen once its terminal has the focus (once per turn), never a shell's", async () => {
  const e = await termEnv(); agentState(e);
  e.state.people[0] = { ...e.state.people[0], state: "done", since: 5 };
  const reqs = []; let online = true;
  const d = e.mkDrawer({ request: async (op, a) => { reqs.push([op, a]); return null; }, connected: () => online });
  d.open("t1"); await tick(); d.update();
  assert.deepEqual(reqs, [], "open but not focused: still unread");
  e.xt.el.tabIndex = 0; e.xt.el.focus(); await tick();
  assert.deepEqual(reqs, [["mark_seen", { address: "t1" }]]);
  d.update(); e.xt.el.blur(); e.xt.el.focus(); await tick();
  assert.equal(reqs.length, 1, "once per turn");
  e.state.people[0] = { ...e.state.people[0], since: 9 }; d.update(); await tick();
  assert.equal(reqs.length, 2, "the next finished turn, read while focused");
  e.state.people[0] = { ...e.state.people[0], state: "working" }; d.update(); await tick();
  assert.equal(reqs.length, 2, "not done: nothing to mark");
  d.root.classList.add("folded"); e.state.people[0] = { ...e.state.people[0], state: "done", since: 12 }; d.update(); await tick();
  assert.equal(reqs.length, 2, "a strip is not read");
  d.root.classList.remove("folded"); online = false; d.layoutChanged(); await tick();
  assert.equal(reqs.length, 2, "offline: kept for later");
  online = true; d.layoutChanged(); await tick();
  assert.equal(reqs.length, 3);
  // an office terminal never marks anything
  const e2 = await termEnv(); const reqs2 = [];
  const d2 = e2.mkDrawer({ request: async (op, a) => { reqs2.push([op, a]); } });
  d2.open("t9"); await tick(); e2.xt.el.tabIndex = 0; e2.xt.el.focus(); await tick();
  assert.deepEqual(reqs2, []);
});

test("terminal drawer: an agent's turn that ends while its terminal lacks the focus glows until it gets the focus; a shell never does", async () => {
  const e = await termEnv(); agentState(e);
  const set = (o) => { e.state.people[0] = { ...e.state.people[0], ...o }; };
  set({ state: "done", since: 1 });
  const d = e.mkDrawer();
  d.open("t1"); await tick(); d.update();
  assert.equal(d.root.classList.contains("finished"), false, "opened on a finished agent: no glow");
  set({ state: "working", since: 2 }); d.update();
  set({ state: "done", since: 3 }); d.update();
  assert.equal(d.root.classList.contains("finished"), true, "finished while unfocused");
  e.xt.el.tabIndex = 0; e.xt.el.focus(); await tick();
  assert.equal(d.root.classList.contains("finished"), false, "the focus clears it");
  set({ state: "working", since: 4 }); d.update(); set({ state: "idle", since: 5 }); d.update();
  assert.equal(d.root.classList.contains("finished"), false, "finished while focused: no glow");
  e.xt.el.blur(); set({ state: "working", since: 6 }); d.update(); set({ state: "idle", since: 7 }); d.update();
  assert.equal(d.root.classList.contains("finished"), true, "working → idle (never reports done) counts too");
  const e2 = await termEnv(); const d2 = e2.mkDrawer();
  d2.open("t9"); await tick(); d2.update();
  assert.equal(d2.root.classList.contains("finished"), false);
});

test("terminal drawer: its strip marks an agent's unread reply or waiting ask, as a chat's does; a shell's never", async () => {
  const e = await termEnv(); agentState(e);
  const d = e.mkDrawer();
  d.open("t1"); await tick();
  e.state.inbox = [{ kind: "done", address: "t1" }]; d.update();
  assert.equal(d.root.dataset.unread, "done"); assert.ok(d.root.querySelector(".convo-unread"));
  e.state.inbox = [{ kind: "ask", address: "t1" }]; d.update();
  assert.equal(d.root.dataset.unread, "ask");
  e.state.inbox = []; d.update();
  assert.equal(d.root.dataset.unread, "");
  const e2 = await termEnv(); e2.state.inbox = [{ kind: "done", address: "t9" }];
  const d2 = e2.mkDrawer(); d2.open("t9"); await tick(); d2.update();
  assert.equal(d2.root.dataset.unread ?? "", "");
});

test("terminal xterm: Shift+Enter sends ESC CR when asked (an agent's newline), plain Enter and other keys go to xterm as usual", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=x></div></body>");
  globalThis.document = dom.window.document;
  const { defaultCreateXterm } = await import("../renderer/ui/terminal.js");
  let handler = null; const xtData = [];
  globalThis.Terminal = function () { this.cols = 80; this.rows = 24; this.loadAddon = () => {}; this.open = () => {}; this.registerLinkProvider = () => {};
    this.attachCustomKeyEventHandler = (h) => { handler = h; }; this.onData = (f) => { xtData.push(f); }; this.write = () => {}; this.dispose = () => {}; this.focus = () => {}; this.hasSelection = () => false; };
  globalThis.FitAddon = { FitAddon: function () { this.fit = () => {}; } };
  const key = (o) => ({ type: "keydown", key: "Enter", code: "Enter", shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...o });
  const x = defaultCreateXterm(dom.window.document.getElementById("x"), { shiftEnter: "\x1b\r" });
  const got = []; x.onData((d) => got.push(d));
  assert.equal(handler(key({ shiftKey: true })), false, "xterm does not also send its \\r");
  assert.deepEqual(got, ["\x1b\r"]);
  assert.equal(handler(key({ shiftKey: true, type: "keypress" })), false, "its keypress is swallowed too");
  assert.equal(handler(key({ shiftKey: true, type: "keyup" })), false);
  assert.deepEqual(got, ["\x1b\r"], "sent once per press");
  assert.equal(handler(key({})), true, "plain Enter: xterm's own \\r");
  assert.equal(handler(key({ shiftKey: true, ctrlKey: true })), true, "other modifiers: untouched");
  assert.equal(handler(key({ key: "a", shiftKey: true })), true);
  defaultCreateXterm(dom.window.document.getElementById("x"), {});   // a shell's terminal: no remapping
  assert.equal(handler(key({ shiftKey: true })), true);
  delete globalThis.Terminal; delete globalThis.FitAddon;
});

test("terminal drawer: an agent's terminal asks for the Shift+Enter newline, an office terminal does not", async () => {
  const e = await termEnv(); agentState(e);
  const seen = [];
  const stub = (el, o) => { seen.push(o.shiftEnter ?? null); return { write() {}, onData() {}, onFocus() {}, onBlur() {}, focus() {}, fit: () => ({ cols: 80, rows: 24 }), dispose() {} }; };
  e.mkDrawer({ createXterm: stub }).open("t1"); await tick();
  e.mkDrawer({ createXterm: stub }).open("t9"); await tick();
  assert.deepEqual(seen, ["\x1b\r", null]);
});

test("terminal links: http(s) URLs with their columns, trailing punctuation left out", async () => {
  const { findUrls } = await import("../renderer/ui/terminal.js");
  assert.deepEqual(findUrls("see https://example.com/a?b=1 now"), [{ start: 4, end: 29, url: "https://example.com/a?b=1" }]);
  assert.deepEqual(findUrls("(http://x.io/p)."), [{ start: 1, end: 14, url: "http://x.io/p" }]);
  assert.deepEqual(findUrls("https://en.wikipedia.org/wiki/Foo_(bar), ok").map((u) => u.url), ["https://en.wikipedia.org/wiki/Foo_(bar)"]);
  assert.deepEqual(findUrls("a http://a.b b https://c.d/e").map((u) => u.url), ["http://a.b", "https://c.d/e"]);
  assert.deepEqual(findUrls("<https://q.io/x>").map((u) => u.url), ["https://q.io/x"]);
  assert.deepEqual(findUrls("ftp://x.y file:///etc https:// "), []);
});

test("terminal links open only with Cmd (mac) / Ctrl (others) held", async () => {
  const { linkOpens } = await import("../renderer/ui/terminal.js");
  assert.equal(linkOpens({ metaKey: true }, true), true);
  assert.equal(linkOpens({ ctrlKey: true }, true), false);
  assert.equal(linkOpens({ ctrlKey: true }, false), true);
  assert.equal(linkOpens({ metaKey: true }, false), false);
  assert.equal(linkOpens({}, true), false);
});

test("terminal copy key: Ctrl+Shift+C off the Mac, never on it, never plain Ctrl+C", async () => {
  const { isCopyKey } = await import("../renderer/ui/terminal.js");
  const k = (o) => ({ type: "keydown", key: "C", code: "KeyC", ctrlKey: true, shiftKey: true, altKey: false, metaKey: false, ...o });
  assert.equal(isCopyKey(k(), false), true);
  assert.equal(isCopyKey(k({ key: "c" }), false), true);
  assert.equal(isCopyKey(k({ type: "keyup" }), false), true, "its keyup is swallowed too");
  assert.equal(isCopyKey(k({ shiftKey: false, key: "c" }), false), false, "Ctrl+C stays an interrupt");
  assert.equal(isCopyKey(k({ code: "KeyV", key: "V" }), false), false);
  assert.equal(isCopyKey(k({ altKey: true }), false), false);
  assert.equal(isCopyKey(k(), true), false, "the Mac copies with Cmd+C");
});

test("planLayout: a panel's own width is used when it has one", async () => {
  globalThis.innerWidth = 1440;
  const { planLayout, STRIP_W } = await import("../renderer/ui/conversations.js");
  const a = { prefW: 500 }, b = {}, c = { prefW: 5000 };
  const plan = planLayout([b, a], [a, b], 1440);
  assert.equal(plan.widths.get(a), 500); assert.equal(plan.widths.get(b), 600);
  assert.equal(planLayout([c], [c], 1440).widths.get(c), 1416, "clamped to the window");
  const x = { prefW: 700 }, folded = planLayout([a, b, x], [x, b, a], 1440);
  assert.equal(folded.widths.get(a), STRIP_W, "a folded drawer is a strip whatever its width");
});

test("conversations: a terminal drawer and conversations stand side by side and fold the same way", async () => {
  const e = await termEnv(); globalThis.innerWidth = 1440;
  const { Conversations, STRIP_W } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const st = { ...e.state, rooms: [{ id: "r1", machine: null, name: "api", folder: "/work/api" }], people: ["t1", "t2"].map((a) => ({ address: a, room: "r1", name: a, state: "idle", since: 1 })), inbox: [] };
  const tact = [];
  const c = new Conversations({ host: e.dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(e.dom.window), request: async () => [],
    term: e.term, onTermActive: (a) => tact.push(a), drafts: { get: () => "", set() {} } });
  // the Conversations only builds drawers with the real createXterm; swap it in through the module default
  const T = (await import("../renderer/ui/terminal.js")).TerminalDrawer;
  const make = c.open.bind(c);
  c.open = (a, o) => make(a, o);
  globalThis.Terminal = function () { this.cols = 90; this.rows = 20; this.loadAddon = () => {}; this.open = () => {}; this.onData = () => {}; this.write = () => {}; this.dispose = () => {}; this.focus = () => {}; this.registerLinkProvider = () => {}; this.attachCustomKeyEventHandler = () => {}; };
  globalThis.FitAddon = { FitAddon: function () { this.fit = () => {}; } };
  c.open("t1"); const tp = c.open("t9", { kind: "terminal" }); await tick();
  assert.ok(tp instanceof T); assert.deepEqual(c.addresses, ["t9", "t1"]);
  assert.equal(tp.root.style.width, `${tp.prefW}px`, "the terminal drawer uses its own width");
  assert.equal(c.panels.find((p) => p.address === "t1").root.style.width, "600px");
  c.open("t2");  // three drawers do not fit in 1440: the least recently used (t1) folds, the terminal stays open
  const p1 = c.panels.find((p) => p.address === "t1");
  assert.equal(p1.root.classList.contains("folded"), true); assert.equal(tp.root.classList.contains("folded"), false);
  p1.root.click();  // using the folded one opens it and the least recent (the terminal) folds into a strip
  assert.equal(tp.root.classList.contains("folded"), true);
  assert.equal(tp.root.style.width, `${STRIP_W}px`, "a folded terminal is a strip like the others");
  tp.root.click();
  assert.equal(tp.root.classList.contains("folded"), false, "a click on the folded terminal reopens it");
  c.open("t9", { kind: "conversation" });
  assert.ok(c.panels.filter((p) => p.address === "t9").every((p) => !(p instanceof T)), "never both kinds");
  assert.equal(c.panels.filter((p) => p.address === "t9").length, 1);
  void STRIP_W; delete globalThis.Terminal; delete globalThis.FitAddon;
});

test("panel: the header switch asks for the terminal view", async () => {
  const { panel, switched, calls } = await panelWith(world([], "idle"));
  panel.open("t1"); await tick();
  const b = panel.root.querySelector("header .convo-switch");
  assert.ok(b, "a switch in the header"); assert.equal(panel.root.querySelector(".convo-term"), null, "no open-outside button");
  b.click(); await tick();
  assert.deepEqual(switched, [["t1", "terminal"]]);
  assert.ok(!calls.some((c) => c[0] === "open_terminal"));
});

/** Conversations with three agents (t1 t2 t3) and an office terminal t9, a stub xterm, and views in a Map storage. */
const convosEnv = async ({ defaultView = () => "chat", remembered = {}, motion = () => false } = {}) => {
  const e = await termEnv(); globalThis.innerWidth = 3000;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { AgentViews } = await import("../renderer/ui/views.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const vstore = new Map(); const views = new AgentViews({ storage: { getItem: (k) => vstore.get(k) ?? null, setItem: (k, v) => vstore.set(k, v) } });
  for (const [a, v] of Object.entries(remembered)) views.set(a, v);
  Object.assign(e.state, { rooms: [{ id: "r1", machine: null, name: "api", folder: "/work/api" }], inbox: [],
    people: ["t1", "t2", "t3"].map((a) => ({ address: a, room: "r1", name: a, state: "idle", since: 1 })) });
  const closedCb = [], requests = [];
  globalThis.Terminal = function () { this.cols = 90; this.rows = 20; this.loadAddon = () => {}; this.open = () => {}; this.onData = () => {}; this.onFocus = () => {}; this.onBlur = () => {}; this.write = () => {}; this.dispose = () => {}; this.focus = () => {}; this.scrollToBottom = () => { globalThis.__scrolledDown = (globalThis.__scrolledDown ?? 0) + 1; }; this.registerLinkProvider = () => {}; this.attachCustomKeyEventHandler = () => {}; this.textarea = null; };
  globalThis.FitAddon = { FitAddon: function () { this.fit = () => {}; } };
  const c = new Conversations({ host: e.dom.window.document.getElementById("ui"), getState: () => e.state, markdown: createMarkdown(e.dom.window),
    request: async (op, a) => { requests.push([op, a]); return []; }, connected: () => true, term: e.term, views, defaultView,
    onClose: (a) => closedCb.push(a), drafts: { get: () => "", set() {} }, motion });
  const { TerminalDrawer: T } = await import("../renderer/ui/terminal.js");
  const done = () => { delete globalThis.Terminal; delete globalThis.FitAddon; };
  return { e, c, views, closedCb, requests, T, done };
};

test("conversations: an agent opens in its remembered view, else the default, else chat", async () => {
  let x = await convosEnv({ remembered: { t1: "terminal" } });
  assert.ok(x.c.open("t1") instanceof x.T); assert.ok(!(x.c.open("t2") instanceof x.T)); x.done();
  x = await convosEnv({ defaultView: () => "terminal", remembered: { t2: "chat" } });
  assert.ok(x.c.open("t1") instanceof x.T); assert.ok(!(x.c.open("t2") instanceof x.T)); x.done();
  x = await convosEnv();
  assert.ok(x.c.open("t9", { kind: "terminal" }) instanceof x.T, "an office terminal still opens as asked");
  x.done();
});

test("conversations: switching swaps the drawer in its place, remembers the view, and never reports a close", async () => {
  const x = await convosEnv(); const { c } = x;
  c.open("t3"); c.open("t2"); c.open("t1"); await tick();   // left to right: t1 t2 t3
  assert.deepEqual(c.addresses, ["t1", "t2", "t3"]);
  const old = c.panels[1];
  c.switchView("t2", "terminal"); await tick();
  assert.deepEqual(c.addresses, ["t1", "t2", "t3"], "same place");
  assert.ok(c.panels[1] instanceof x.T); assert.equal(old.root.isConnected, false, "the old drawer is gone");
  assert.equal(c.active, c.panels[1]); assert.equal(x.views.get("t2"), "terminal");
  assert.deepEqual(x.closedCb, [], "no close reported (the scene keeps its selection)");
  c.switchView("t2", "terminal"); assert.ok(c.panels[1] instanceof x.T, "already terminal: nothing happens");
  c.switchView("t2", "chat"); assert.ok(!(c.panels[1] instanceof x.T)); assert.equal(x.views.get("t2"), "chat");
  c.switchView("t7", "terminal"); assert.deepEqual(c.addresses, ["t1", "t2", "t3"], "no drawer: nothing");
  x.done();
});

test("conversations: switching a folded drawer unfolds it and makes it active", async () => {
  const x = await convosEnv(); const { c } = x;
  c.open("t2"); c.open("t1"); await tick();
  c.fold();                                  // t1 (active) folds; t2 becomes active
  assert.ok(c.panels[1].root.classList.contains("folded"));
  c.switchView("t1", "terminal"); await tick();
  const p = c.panels[1];
  assert.ok(p instanceof x.T); assert.equal(p.root.classList.contains("folded"), false); assert.equal(c.active, p);
  x.done();
});

test("conversations: the switch buttons go back and forth, never asking the backend to open a terminal", async () => {
  const x = await convosEnv(); const { c } = x;
  c.open("t1"); await tick();
  c.panels[0].root.querySelector("header .convo-switch").click(); await tick();
  assert.ok(c.panels[0] instanceof x.T);
  c.panels[0].switchBtn.click(); await tick();
  assert.ok(!(c.panels[0] instanceof x.T)); assert.equal(c.panels.length, 1);
  assert.ok(!x.requests.some((r) => r[0] === "open_terminal"));
  // back from the terminal the chat asks the backend to check the session (it may have been resumed there)
  const posts = x.requests.filter((r) => r[0] === "posts").map((r) => r[1]);
  assert.deepEqual(posts[0], { address: "t1" }, "a plain open does not check");
  assert.deepEqual(posts.at(-1), { address: "t1", check: true });
  x.done();
});

test("conversations: flip (Cmd+↑ / ↓) turns the active drawer over, only where its switch button could", async () => {
  const x = await convosEnv(); const { c } = x;
  c.drafts = { get: () => "first\nsecond", set() {} };
  assert.equal(c.flip(), false, "no drawer: nothing");
  c.open("t2"); c.open("t1"); await tick();   // t1 active
  c.active.input.setSelectionRange(2, 8, "backward");
  assert.equal(c.flip(), true); await tick();
  assert.ok(c.panels[0] instanceof x.T); assert.equal(c.panels[0].address, "t1"); assert.equal(c.active, c.panels[0]);
  assert.ok(!(c.panels[1] instanceof x.T), "only the active one");
  assert.equal(c.flip(), true); await tick();
  assert.ok(!(c.panels[0] instanceof x.T), "and back");
  const { selectionStart, selectionEnd, selectionDirection } = c.active.input;
  assert.deepEqual([selectionStart, selectionEnd, selectionDirection], [2, 8, "backward"]);
  c.panels[0].switchBtn.disabled = true;
  assert.equal(c.flip(), false, "a disabled switch button: nothing"); assert.ok(!(c.panels[0] instanceof x.T));
  x.done();
});

test("conversations: flip(dir) on an active mod panel turns its faces; on an agent drawer still switches chat ⇄ terminal", async () => {
  const x = await convosEnv(); const { c } = x;
  x.e.state.mods = [{ id: "f", name: "Chat", icon: "icon.png", enabled: true, status: "running", area: null, panel: "panel/index.html", faces: ["chat", "list"] }];
  c.open("mod:f"); await tick();
  const { ModPanel } = await import("../renderer/ui/modpanel.js");
  assert.ok(c.active instanceof ModPanel, "the mod panel is active");
  const seen = []; const real = c.active.turn.bind(c.active);
  c.active.turn = (d) => { seen.push(d); return real(d); };
  assert.equal(c.flip(), true); assert.equal(c.flip(-1), true);
  assert.deepEqual(seen, [1, -1], "dir goes to turn(); default 1");
  c.active.turn = () => false;
  assert.equal(c.flip(), false, "a panel that cannot turn: false");
  c.open("t1"); await tick();
  assert.equal(c.flip(-1), true); await tick();
  assert.ok(c.active instanceof x.T, "an agent drawer still goes chat → terminal");
  x.done();
});

test("conversations: changing the default leaves open drawers alone; only an agent never opened picks it up", async () => {
  let def = "chat";
  const x = await convosEnv({ defaultView: () => def }); const { c } = x;
  const p1 = c.open("t1"); def = "terminal"; c.update();
  assert.equal(c.panels.find((p) => p.address === "t1"), p1, "the open chat stays");
  c.open("t1"); assert.equal(c.panels.find((p) => p.address === "t1"), p1, "reopening an open one keeps its view");
  assert.ok(c.open("t2") instanceof x.T, "a new one takes the new default");
  x.done();
});

test("conversations: an agent opened in chat counts as opened: a later Terminal default does not apply to it", async () => {
  let def = "chat";
  const x = await convosEnv({ defaultView: () => def }); const { c } = x;
  c.open("t1"); c.close("t1");
  assert.equal(x.views.get("t1"), "chat", "opening records the view it opened in");
  def = "terminal";
  assert.ok(!(c.open("t1") instanceof x.T), "t1 was opened before: it keeps chat");
  assert.ok(c.open("t2") instanceof x.T, "t2 never opened: the default");
  assert.equal(x.views.get("t2"), "terminal");
  c.open("t9", { kind: "terminal" });
  assert.equal(x.views.get("t9"), null, "an office terminal is not an agent: nothing recorded");
  x.done();
});

test("terminal drawer: an agent whose status drops for a moment keeps its name, switch and quiet output", async () => {
  const e = await termEnv(); agentState(e);
  const d = e.mkDrawer({ onSwitch: () => {} });
  d.open("t1"); await tick();
  const ada = e.state.people.shift();          // turn end: herdr-core clears the status, the person leaves people[]
  e.state.shells.push({ address: "t1", room: "r1", tab: "1", title: "zsh", embedded: false });
  d.update();
  assert.equal(d.nameEl.textContent, "Ada"); assert.equal(d.switchBtn.hidden, false);
  e.term.emitData("s1", new Uint8Array([65]));
  assert.deepEqual(e.active, [], "still no typing animation");
  e.state.people.unshift(ada); e.state.shells.pop(); d.update();
  assert.equal(d.nameEl.textContent, "Ada");
  // it really became an office terminal (its agent exited into the shell): the drawer follows
  e.state.people.shift(); e.state.shells.push({ address: "t1", room: "r1", tab: "1", title: "zsh", embedded: true }); d.update();
  assert.equal(d.switchBtn.hidden, true); assert.equal(d.nameEl.textContent, "api");
  e.term.emitData("s1", new Uint8Array([66]));
  assert.deepEqual(e.active, ["t1"]);
});

test("terminal drawer: output is buffered only while an attach is in flight, and only the returned session's is kept", async () => {
  const e = await termEnv();
  let release; e.term.attach = (a, c, r) => { e.calls.push(["attach", a, c, r]); return new Promise((res) => { release = () => res({ session: "s1" }); }); };
  const d = e.mkDrawer();
  d.open("t9"); await tick();
  e.term.emitData("s1", new Uint8Array([1])); e.term.emitData("other", new Uint8Array([2]));
  assert.equal(e.xt.writes.length, 0, "nothing written before attach resolves");
  release(); await tick();
  assert.deepEqual(e.xt.writes.map((b) => b[0]), [1], "the returned session's early data is written, another session's dropped");
  assert.equal(d.early.length, 0);
});

test("terminal drawer: a drawer without a session retains nothing (failed attach, lost stream)", async () => {
  const e = await termEnv(); e.term.failAttach("boom"); const d = e.mkDrawer();
  d.open("t9"); await tick();
  e.term.emitData("s1", new Uint8Array([1])); e.term.emitData("zz", new Uint8Array([2]));
  assert.equal(d.early.length, 0, "no buffer after a failed attach");
  const e2 = await termEnv(); const d2 = e2.mkDrawer();
  d2.open("t9"); await tick(); e2.term.emitEnd("s1", "server_stop");
  e2.term.emitData("s1", new Uint8Array([3])); e2.term.emitData("zz", new Uint8Array([4]));
  assert.equal(d2.early.length, 0, "no buffer after a lost stream");
  d2.reconnectBtn.click(); await tick();
  assert.equal(e2.xt.writes.length, 0, "a reconnect does not replay stale chunks");
});

test("terminal drawer: closing unsubscribes from the term client", async () => {
  const e = await termEnv(); const d = e.mkDrawer();
  assert.equal(e.term.subs, 2);
  d.open("t9"); await tick();
  d.close();
  assert.equal(e.term.subs, 0, "onData and onEnd both unsubscribed");
});

test("termClient: ops map to term_* requests, base64 output becomes bytes, a lost connection ends every attached session", async () => {
  const { termClient } = await import("../renderer/ui/terminal.js");
  const ls = new Map(), reqs = [];
  const backend = {
    on: (ev, f) => { ls.set(ev, [...(ls.get(ev) ?? []), f]); },
    request: async (op, a) => { reqs.push([op, a]); if (op === "term_attach") return { session: `s${reqs.length}` }; if (op === "term_input" && a.data === "boom") throw new Error("x"); return null; },
  };
  const emit = (ev, m) => (ls.get(ev) ?? []).forEach((f) => f(m));
  const term = termClient(backend);
  const got = [], ended = [];
  const unData = term.onData((s, b) => got.push([s, [...b]]));
  term.onEnd((s, r) => ended.push([s, r]));
  const { session } = await term.attach("t9", 80, 24);
  assert.deepEqual(reqs[0], ["term_attach", { address: "t9", cols: 80, rows: 24 }]);
  term.input(session, "ls\r"); term.input(session, "boom"); term.resize(session, 100, 30); term.focus(session, true);
  assert.deepEqual(reqs.slice(1), [["term_input", { session, data: "ls\r" }], ["term_input", { session, data: "boom" }], ["term_resize", { session, cols: 100, rows: 30 }], ["term_focus", { session, on: true }]]);
  await tick();   // a failed fire-and-forget op never rejects unhandled
  emit("term", { type: "term", session, data: Buffer.from("你好").toString("base64") });
  assert.deepEqual(got, [[session, [...Buffer.from("你好")]]]);
  assert.ok(got[0] && ArrayBuffer.isView(new Uint8Array(got[0][1])));
  unData(); emit("term", { type: "term", session, data: "QQ==" });
  assert.equal(got.length, 1, "unsubscribed");
  emit("term_end", { type: "term_end", session: "zz", reason: "exited" });
  assert.deepEqual(ended, [["zz", "exited"]]);
  const b = await term.attach("t10", 80, 24);
  emit("status", "connected"); assert.equal(ended.length, 1);
  emit("status", "disconnected");
  assert.deepEqual(ended.slice(1).sort(), [[session, "connection"], [b.session, "connection"]].sort());
  emit("status", "connecting"); assert.equal(ended.length, 3, "once per session");
  const c = await term.attach("t11", 80, 24); term.detach(c.session);
  assert.deepEqual(reqs.at(-1), ["term_detach", { session: c.session }]);
  emit("status", "disconnected"); assert.equal(ended.length, 3, "a detached session is not ended again");
});

test("terminal drawer: a resize while the attach is in flight reaches the shell once it is attached", async () => {
  const e = await termEnv();
  let release; e.term.attach = (a, c, r) => { e.calls.push(["attach", a, c, r]); return new Promise((res) => { release = () => res({ session: "s1" }); }); };
  const d = e.mkDrawer();
  d.open("t9"); await tick();
  e.xt.fitted = { cols: 70, rows: 30 }; d.layoutChanged();   // Conversations applies prefW while the attach is pending
  assert.ok(!e.calls.some((c) => c[0] === "resize"), "nothing sent without a session");
  release(); await tick();
  assert.deepEqual(e.calls.filter((c) => c[0] === "attach" || c[0] === "resize"), [["attach", "t9", 100, 30], ["resize", "s1", 70, 30]]);
  d.layoutChanged();
  assert.equal(e.calls.filter((c) => c[0] === "resize").length, 1, "no repeat for the same size");
});

test("terminal drawer: waits to attach until the shell is in the world", async () => {
  const e = await termEnv(); const shell = e.state.shells[0]; e.state.shells = [];
  const d = e.mkDrawer();
  d.open("t9"); await tick();
  assert.ok(!e.calls.some((c) => c[0] === "attach"), "not attached before the world knows the shell");
  assert.match(d.noteEl.textContent, /连接中/);
  e.state.shells = [{ ...shell, embedded: false }]; d.update(); await tick();
  assert.ok(!e.calls.some((c) => c[0] === "attach"), "only an office terminal");
  e.state.shells = [shell]; d.update(); await tick();
  assert.deepEqual(e.calls.filter((c) => c[0] === "attach"), [["attach", "t9", 100, 30]]);
  assert.equal(d.noteEl.hidden, true);
  d.update(); await tick();
  assert.equal(e.calls.filter((c) => c[0] === "attach").length, 1, "attached once");
});

test("terminal drawer: a shell that never shows up gives the failure note and a reconnect", async () => {
  const e = await termEnv(); e.state.shells = [];
  const d = e.mkDrawer({ waitMs: 5 });
  d.open("t9"); await new Promise((r) => setTimeout(r, 30));
  assert.ok(!e.calls.some((c) => c[0] === "attach"));
  assert.match(d.noteEl.textContent, /连不上/); assert.equal(d.reconnectBtn.hidden, false);
  assert.ok(d.isOpen);
});

test("terminal drawer: a lost backend link re-attaches by itself when the backend is back", async () => {
  const e = await termEnv(); const d = e.mkDrawer();
  d.open("t9"); await tick();
  e.term.emitEnd("s1", "connection");
  assert.match(d.noteEl.textContent, /connection/);
  d.reconnected(); await tick();
  assert.equal(e.calls.filter((c) => c[0] === "attach").length, 2);
  assert.equal(d.noteEl.hidden, true);
  e.term.emitEnd("s1", "server_stop"); d.reconnected(); await tick();
  assert.equal(e.calls.filter((c) => c[0] === "attach").length, 2, "other ends wait for the person's reconnect");
});

test("panel: click the name to rename; Enter saves through rename, Esc cancels without closing, the name shows at once", async () => {
  const { dom, panel, calls, ref } = await panelWith(world([], "idle"));
  panel.open("t1"); await tick();
  const ev = (type, init) => new dom.window.KeyboardEvent(type, { bubbles: true, cancelable: true, ...init });
  panel.nameEl.click();
  assert.equal(panel.renaming, true);
  assert.equal(panel.nameInput.value, "A");
  panel.nameInput.value = "  Ann  ";
  panel.nameInput.dispatchEvent(ev("keydown", { key: "Enter" }));
  assert.equal(panel.renaming, false);
  assert.equal(panel.nameEl.textContent, "Ann", "optimistic");
  await tick();
  assert.deepEqual(calls.find((c) => c[0] === "rename"), ["rename", { address: "t1", name: "Ann" }]);
  // the world now says the old name (not yet updated) -> back to the world's name once the op settled
  assert.equal(panel.nameEl.textContent, "A");
  ref.state = { ...ref.state, people: [{ ...ref.state.people[0], name: "Ann" }] }; panel.update();
  assert.equal(panel.nameEl.textContent, "Ann");
  // Esc cancels and does not reach the window (the drawer stays open)
  let reached = false;
  dom.window.addEventListener("keydown", () => { reached = true; });
  panel.nameEl.click(); panel.nameInput.value = "Zed";
  panel.nameInput.dispatchEvent(ev("keydown", { key: "Escape" }));
  assert.equal(reached, false);
  assert.equal(panel.renaming, false);
  assert.equal(calls.filter((c) => c[0] === "rename").length, 1);
  assert.equal(panel.isOpen, true);
  // unchanged name: nothing sent
  panel.nameEl.click(); panel.nameInput.dispatchEvent(ev("keydown", { key: "Enter" })); await tick();
  assert.equal(calls.filter((c) => c[0] === "rename").length, 1);
});

test("fake world: rename changes the name; empty falls back to the title", async () => {
  let w = demoWorld();
  const ops = fakeOps(() => w, () => {}, { setWorld: (x) => { w = x; } });
  const a = w.people[0].address;
  await ops("rename", { address: a, name: "Zoe" });
  assert.equal(w.people[0].name, "Zoe");
  await ops("rename", { address: a, name: "" });
  assert.equal(w.people[0].name, w.people[0].title || a);
});

test("agents: app ids map to Herdr's programs (match list included); unknown -> the generic agent; every icon file exists", async () => {
  const { AGENTS, agentFor } = await import("../renderer/agents.js");
  const fs = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  assert.equal(agentFor("claude-code").id, "claude");
  assert.equal(agentFor("codex").id, "codex");
  assert.equal(agentFor("cursor-agent").id, "cursor");
  assert.equal(agentFor("Gemini").id, "gemini");
  assert.equal(agentFor(null).id, "agent");
  assert.equal(agentFor("nope").id, "agent");
  for (const id of Object.keys(AGENTS)) assert.ok(fs.existsSync(fileURLToPath(agentFor(id).icon)), id);
});

test("name tags: Space-safe targets, colours, and tags placed over drawn agents only (terminals and gone people skipped)", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div><input id=i><input id=c type=checkbox><button id=b></button><textarea id=t></textarea></body>");
  globalThis.document = dom.window.document;
  const { NameTags, typingTarget, tagColors } = await import("../renderer/ui/nametags.js");
  const d = dom.window.document;
  assert.equal(typingTarget(d.getElementById("i")), true);
  assert.equal(typingTarget(d.getElementById("t")), true);
  assert.equal(typingTarget(d.getElementById("c")), false);
  assert.equal(typingTarget(d.getElementById("b")), false);
  assert.equal(typingTarget(null), false);
  assert.deepEqual(tagColors(0xff0000, 0.5), { bg: "rgba(255, 0, 0, 0.5)", ink: "#fff" });
  assert.equal(tagColors("#f5e6a0").ink, "#1d1b26", "light space colour -> dark text");
  assert.match(tagColors(null).bg, /^rgba\(/);
  // a fake camera: project() maps world x/y straight to NDC
  class V { set(x, y, z) { Object.assign(this, { x, y, z }); return this; } project() { this.x /= 10; this.y /= 10; this.z = 0.5; return this; } }
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100 }) };
  const state = { people: [{ address: "t1", room: "r1", name: "Ann", app: "claude-code", state: "idle" }, { address: "t2", room: "r2", name: "Bo", app: "codex", state: "done" }] };
  const heads = [{ address: "t1", x: 0, y: 0, z: 0 }, { address: "ts9", x: 1, y: 1, z: 0 }];
  globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
  const tags = new NameTags({ host: d.getElementById("ui"), getState: () => state, THREE: { Vector3: V },
    getOffice: () => ({ camera: {}, core: { canvas }, people: { heads: () => heads } }), zoneColor: (id) => (id === "r1" ? 0x3366cc : null) });
  tags.show();
  assert.equal(tags.shown, true);
  const els = [...d.querySelectorAll(".nametag")];
  assert.equal(els.length, 1, "only the drawn agent; the office terminal ts9 has no tag");
  assert.equal(els[0].querySelector(".tag-name").textContent, "Ann");
  assert.equal(els[0].querySelector(".tag-agent").title, "Claude Code");
  assert.ok(els[0].querySelector("img.tag-img"), "Claude's icon keeps its own colours");
  assert.equal(els[0].style.getPropertyValue("--tag-bg"), "rgba(51, 102, 204, 0.72)");
  // centred on x; just above the head: y = (1 - lift / 10) / 2 * 100 with a small lift
  const [, tx, ty] = els[0].style.transform.match(/translate\(([\d.]+)px, ([\d.]+)px\)/).map(Number);
  assert.equal(tx, 100); assert.ok(ty < 50 && ty > 48, `y ${ty}`);
  heads.splice(0, 1, { address: "t2", x: 0, y: 0, z: 0 });
  tags.frame();
  assert.equal(d.querySelectorAll(".nametag").length, 1);
  assert.equal(d.querySelector(".tag-name").textContent, "Bo");
  assert.ok(d.querySelector(".tag-glyph") == null && d.querySelector("img.tag-img"), "Codex keeps its colours too");
  tags.hide();
  assert.equal(tags.shown, false);
  // the secretary at reception is in no list of heads or people, but wears a name tag like everyone
  state.secretary = { enabled: true, person: { address: "tsec", room: null, name: "Secretary", app: "codex", state: "idle" } };
  let head = { address: "secretary", x: 2, y: 0, z: 0 };
  const office0 = tags.getOffice;
  tags.getOffice = () => { const o = office0(); return { ...o, people: { ...o.people, secretaryHead: () => head } }; };
  tags.show();
  assert.deepEqual([...d.querySelectorAll(".tag-name")].map((e) => e.textContent).sort(), ["Bo", "Secretary"]);
  // high only above the "!": they have no bubble when they are done
  const lift = (st) => { state.secretary.person.state = st; tags.frame(); return tags.tags.get("secretary").w.y; };
  assert.equal(lift("done"), lift("idle")); assert.ok(lift("blocked") > lift("idle"));
  head = null; tags.frame();
  assert.deepEqual([...d.querySelectorAll(".tag-name")].map((e) => e.textContent), ["Bo"], "gone with the figure");
  tags.hide(); delete state.secretary; tags.getOffice = office0;
  // pinned (the quick radial pointing at someone): only that tag, an office terminal included, until unpinned
  state.shells = [{ address: "ts9", room: "r1", title: "zsh", embedded: true }];
  heads.push({ address: "t1", x: 0, y: 0, z: 0 });
  tags.pin("ts9");
  assert.equal(tags.shown, true);
  assert.deepEqual([...d.querySelectorAll(".tag-name")].map((e) => e.textContent), ["zsh"]);
  assert.equal(d.querySelector(".tag-agent").title, "Shell");
  assert.ok(tags.anchor("ts9"));
  tags.show();
  assert.equal(d.querySelectorAll(".nametag").length, 3, "Space still shows everyone (and the pinned one)");
  tags.hide();
  assert.equal(d.querySelectorAll(".nametag").length, 1);
  tags.pin(null);
  assert.equal(tags.shown, false);
});

test("panel: the header shows the agent's type icon with its state dot; the person's own messages keep You · time outside their bubble", async () => {
  const st = { rooms: [{ id: "r1", machine: null, name: "api" }], people: [{ address: "t1", room: "r1", name: "A", app: "codex", state: "idle", since: 10 }], inbox: [] };
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document;
  const { ConversationPanel } = await import("../renderer/ui/conversation.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const panel = new ConversationPanel({
    host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window),
    request: async (op) => (op === "posts" ? [{ id: "a", at: Date.now(), kind: "done", markdown: "ok" }, { id: "b", at: Date.now() - 1000, kind: "prompt", markdown: "do it" }] : null),
  });
  panel.open("t1"); await tick(); await tick();
  assert.equal(panel.agentEl.querySelector(".tag-agent").title, "Codex");
  assert.ok(panel.agentEl.querySelector(".convo-dot.idle"));
  assert.equal(panel.modelEl.hidden, true);
  Object.assign(st.people[0], { model: "GPT-6.2-Sol", effort: "Medium" }); panel.update();
  assert.equal(panel.modelEl.textContent, "GPT-6.2-Sol · Medium");
  assert.equal(panel.subEl.parentElement, panel.modelEl.parentElement);
  assert.equal(panel.subEl.textContent, "本机 · api · codex");
  assert.equal(panel.modelEl.hidden, false);
  Object.assign(st.people[0], { model: "GPT-6", effort: null }); panel.update();
  assert.equal(panel.modelEl.textContent, "GPT-6");
  const prompt = panel.mdEl.querySelector(".convo-post.prompt");
  assert.match(prompt.querySelector(".post-head").textContent, /你/, "You · time stays, above the bubble");
  assert.equal(prompt.querySelector(".prompt-bubble").textContent.trim(), "do it", "only the text is in the bubble");
  assert.equal(prompt.querySelector(".prompt-bubble .post-head"), null);
  assert.ok(panel.mdEl.querySelector(".convo-post.done .post-head"), "answers keep their tag row");
});

test("whenPerson: runs once the new agent is in the world, gives up after a while", async () => {
  const { whenPerson } = await import("../renderer/ui/conversations.js");
  const q = []; const timers = { set: (f) => q.push(f) };
  const st = { people: [] }; const got = [];
  whenPerson(() => st, "a1", (a) => got.push(a), { timers, tries: 3 });
  assert.deepEqual(got, []); assert.equal(q.length, 1, "not there yet: checks again later");
  q.shift()();
  st.people.push({ address: "a1" }); q.shift()();
  assert.deepEqual(got, ["a1"]); assert.equal(q.length, 0);
  whenPerson(() => st, "a1", (a) => got.push(a), { timers });
  assert.deepEqual(got, ["a1", "a1"], "already there: right away");
  const expired = [];
  whenPerson(() => ({ people: [] }), "zz", (a) => got.push(a), { timers, tries: 2, onTimeout: (a) => expired.push(a) });
  while (q.length) q.shift()();
  assert.equal(got.length, 2, "never showed up: never runs");
  assert.deepEqual(expired, ["zz"]);
});

test("conversations: refreshPosts re-reads the posts of the open chats only", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document; globalThis.innerWidth = 3000;
  const { Conversations } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  const st = { rooms: [{ id: "r1", machine: null, name: "api" }], people: ["t1", "t2", "t3"].map((a) => ({ address: a, room: "r1", name: a, state: "idle", since: 1 })), inbox: [] };
  const asked = [];
  const c = new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => st, connected: () => true, markdown: createMarkdown(dom.window), request: async (op, a) => { if (op === "posts") asked.push(a.address); return []; }, drafts: { get: () => "", set() {} } });
  c.open("t1"); c.open("t2");
  await new Promise((r) => setImmediate(r));
  asked.length = 0;
  c.refreshPosts();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(asked.sort(), ["t1", "t2"]);
});

test("terminal: WebGL draws when it can; no addon, or one that throws, leaves the DOM renderer; a lost context disposes it", async () => {
  const { useWebgl } = await import("../renderer/ui/terminal.js");
  const loaded = [];
  const term = { loadAddon: (a) => loaded.push(a) };
  assert.equal(useWebgl(term, undefined), false);
  assert.equal(useWebgl(term, class { constructor() { throw new Error("no WebGL2"); } }), false);
  assert.equal(loaded.length, 0);
  let lost = null, disposed = 0;
  class Gl { onContextLoss(fn) { lost = fn; } dispose() { disposed++; } }
  assert.equal(useWebgl(term, Gl), true);
  assert.equal(loaded.length, 1);
  lost(); assert.equal(disposed, 1, "back to the DOM renderer");
});

test("conversations: with motion the drawer turns over in place — the old face stays until it has turned away", async () => {
  const x = await convosEnv({ motion: () => true }); const { c, e } = x;
  c.open("t1"); await tick();
  const old = c.panels[0];
  c.switchView("t1", "terminal"); await tick();
  const p = c.panels[0];
  assert.ok(p instanceof x.T); assert.equal(c.panels.length, 1);
  assert.ok(old.root.isConnected && old.isOpen, "the old face is still there, turning away");
  assert.ok(old.root.classList.contains("flip-out")); assert.ok(p.root.classList.contains("flip-in"));
  assert.deepEqual(x.closedCb, []);
  const end = (el) => el.dispatchEvent(new e.dom.window.Event("animationend", { bubbles: true }));
  end(old.root);
  assert.equal(old.root.isConnected, false); assert.equal(old.isOpen, false);
  assert.deepEqual(x.closedCb, [], "still no close reported");
  end(p.root);
  assert.ok(p.root.classList.contains("flip-in"), "kept: removing it would replay the drawer's slide-in, a flash");
  c.switchView("t1", "chat"); await tick();
  assert.ok(p.root.classList.contains("flip-out") && !p.root.classList.contains("flip-in"), "turned in before, it now turns away");
  end(p.root); assert.equal(p.root.isConnected, false);
  x.done();
});

test("conversations: an unfolded strip shows the newest — the chat scrolls to the bottom, the terminal to its live end", async () => {
  const x = await convosEnv(); const { c } = x;
  c.open("t2"); c.open("t1"); await tick();
  const chat = c.panels[0];
  let top = 0;
  Object.defineProperty(chat.body, "scrollHeight", { get: () => 900 });
  Object.defineProperty(chat.body, "scrollTop", { get: () => top, set: (v) => { top = v; } });
  c.fold(); await tick();
  assert.ok(chat.root.classList.contains("folded"));
  top = 0; chat.stickBottom = false;              // the hidden body lost its scroll
  chat.root.click(); await tick();
  assert.equal(chat.root.classList.contains("folded"), false);
  assert.equal(top, 900, "at the bottom"); assert.equal(chat.stickBottom, true);
  top = 100; c._layout();
  assert.equal(top, 100, "a layout of an open drawer leaves the scroll alone");
  c.switchView("t1", "terminal"); await tick();
  globalThis.__scrolledDown = 0;
  c.fold(); await tick(); c.panels.find((p) => p.address === "t1").root.click(); await tick();
  assert.equal(globalThis.__scrolledDown, 1, "the terminal at its live end");
  delete globalThis.__scrolledDown;
  x.done();
});

test("planLayout with MIN_LEFT_FREE (the welcome tour): open drawers leave 400 px on the left; the most recently used stays open in a narrow window", async () => {
  globalThis.innerWidth = 1440;
  const { planLayout, STRIP_W, MIN_LEFT_FREE } = await import("../renderer/ui/conversations.js");
  assert.equal(MIN_LEFT_FREE, 400);
  const left = (plan, ps) => 1440 - Math.max(...ps.map((p) => plan.rights.get(p) + plan.widths.get(p)));
  // 1440: two 600 px drawers would leave 1440 − 2 × 612 − 12 = 204 px: the older one folds
  let plan = planLayout(["a", "b"], ["b", "a"], 1440, undefined, MIN_LEFT_FREE);
  assert.deepEqual(["a", "b"].map((p) => plan.widths.get(p)), [STRIP_W, 600]);
  assert.ok(left(plan, ["a", "b"]) >= MIN_LEFT_FREE, `left free: ${left(plan, ["a", "b"])}`);
  // a narrower one still opens next to it while the left stays free (strips count)
  const t = { prefW: 340 };
  plan = planLayout(["a", t, "b"], ["b", t, "a"], 1440, undefined, MIN_LEFT_FREE);
  assert.deepEqual(["a", t, "b"].map((p) => plan.widths.get(p)), [STRIP_W, 340, 600]);
  assert.ok(left(plan, ["a", t, "b"]) >= MIN_LEFT_FREE);
  // a window too narrow for even one drawer and 400 px: the most recently used still opens
  plan = planLayout(["a", "b"], ["a", "b"], 800, undefined, MIN_LEFT_FREE);
  assert.deepEqual(["a", "b"].map((p) => plan.widths.get(p)), [drawerWOf(800), STRIP_W]);
  function drawerWOf(w) { return Math.min(Math.max(340, w * 0.42), 600, w - 24); }
});

test("planLayout by default (a real office): drawers fold only for lack of room; Conversations takes minLeftFree as an option and a setter", async () => {
  const dom = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = dom.window.document; globalThis.innerWidth = 1440;
  const { planLayout, STRIP_W, Conversations, MIN_LEFT_FREE } = await import("../renderer/ui/conversations.js");
  const { createMarkdown } = await import("../renderer/ui/markdown.js");
  // 1440: two 600 px drawers fit (leaving 204 px), a third does not
  let plan = planLayout(["a", "b"], ["b", "a"], 1440);
  assert.deepEqual(["a", "b"].map((p) => plan.widths.get(p)), [600, 600]);
  plan = planLayout(["a", "b", "c"], ["c", "b", "a"], 1440);
  assert.deepEqual(["a", "b", "c"].map((p) => plan.widths.get(p)), [STRIP_W, 600, 600]);
  const st = { rooms: [{ id: "r1", machine: null, name: "api" }], people: ["t1", "t2"].map((a) => ({ address: a, room: "r1", name: a, state: "idle", since: 1 })), inbox: [] };
  const c = new Conversations({ host: dom.window.document.getElementById("ui"), getState: () => st, markdown: createMarkdown(dom.window), request: async () => [], drafts: { get: () => "", set() {} } });
  const folded = () => c.panels.filter((p) => p.root.classList.contains("folded")).map((p) => p.address);
  assert.equal(c.minLeftFree, 0);
  c.open("t1"); c.open("t2");
  assert.deepEqual(folded(), [], "both open in a real office");
  c.minLeftFree = MIN_LEFT_FREE;
  assert.deepEqual(folded(), ["t1"], "the tour's rule folds the older one at once");
  c.minLeftFree = 0;
  assert.deepEqual(folded(), [], "and the tour's end opens it again");
});

test("conversations: when an agent leaves, its chat panel or terminal drawer closes automatically", async () => {
  const x = await convosEnv(); const { c, e } = x;
  c.open("t1"); c.open("t2"); c.open("t3", { kind: "terminal" }); await tick();
  c.fold(); // fold t3 (active); t2 becomes active
  assert.deepEqual(c.addresses, ["t2", "t1", "t3"]);
  // t1 and t3 leave (one open chat, one folded terminal drawer)
  e.state.people = e.state.people.filter((p) => p.address === "t2");
  c.update();
  assert.deepEqual(c.addresses, ["t2"]);
  assert.deepEqual(x.closedCb.sort(), ["t1", "t3"]);
  assert.equal(c.address, "t2");
  // t2 leaves too: all drawers gone, none active
  e.state.people = [];
  c.update();
  assert.deepEqual(c.addresses, []);
  assert.equal(c.address, null);
  assert.equal(e.dom.window.document.querySelectorAll("aside.convo").length, 0);
  x.done();
});

test("panel: a new long approval starts at the top and preserves the entire request", async () => {
  const { panel, ref } = await panelWith(world([ASK]));
  panel.open("t1"); await tick();
  panel.approvalEl.scrollTop = 120;
  const question = "Environment: local\n\nReason: 发布\n\n$ set -e\n" + "  echo test\n".repeat(70) + "git status";
  ref.state = world([{ ...ASK, question, askId: "next" }]);
  panel.update();
  assert.equal(panel.approvalEl.scrollTop, 0);
  assert.equal(panel.approvalEl.querySelector(".ap-question").textContent, question);
  panel.close();
});

test("panel: a working Codex shows progress and the running tool, never its session title", async () => {
  const state = world([], "working");
  const person = state.people[0];
  Object.assign(person, { app: "codex", title: "修复升级状态与截图误读 | herdr-office" });
  const { panel } = await panelWith(state);
  panel.open("t1"); await tick();
  const live = () => panel.mdEl.querySelector(".convo-live")?.textContent;
  assert.equal(live(), "正在工作…");
  person.activity = "找到图标了。\nRunning npm test";
  panel.update();
  assert.equal(live(), person.activity);
  person.state = "done";
  panel.update();
  assert.equal(live(), undefined);
  panel.close();
});

test("a waiting plan: its own box without buttons, and its own inbox line", () => {
  const e = { ...UNREADABLE, plan: true };
  const v = approvalView(e);
  assert.equal(v.mode, "plan");
  assert.deepEqual([v.buttons, v.askId], [[], null]);
  assert.deepEqual(approveRequest("t1", "1", null, e), { refuse: "no-ask-id" });
  assert.equal(inboxItems({ people: [], rooms: [], inbox: [e] })[0].line, "计划写好了，等你批准");
});

test("panel: while herdr holds a message back it says why, keeps what is typed meanwhile, and another agent can be written to", async () => {
  const { panel, calls, ref } = await panelWith(world([], "idle")); ref.state.people.push({ ...ref.state.people[0], address: "t2", name: "B" });
  const kept = new Map(); panel.drafts = { get: (a) => kept.get(a) ?? "", set: (a, v) => kept.set(a, v) }; panel.holdMs = 5;
  const waiting = new Map(), plain = panel.request; panel.request = (op, args) => (op === "send" ? new Promise((r) => { calls.push([op, args]); waiting.set(args.address, r); }) : plain(op, args));
  const type = (v) => { panel.input.value = v; panel.input.dispatchEvent(new (panel.input.ownerDocument.defaultView.Event)("input")); };
  panel.open("t1"); await tick(); type("one"); panel.sendBtn.click(); await new Promise((r) => setTimeout(r, 20));
  assert.match(panel.noteEl.textContent, /草稿/); assert.equal(panel.noteEl.querySelector("button").textContent, "切到终端"); assert.equal(panel.sendBtn.disabled, true);
  type("one and more"); waiting.get("t1")(null); await tick(); await tick();
  assert.match(panel.noteEl.textContent, /已发送/); assert.equal(panel.input.value, "one and more", "typed since: stays"); assert.equal(kept.get("t1"), "one and more");
  type("two"); panel.sendBtn.click(); await tick(); panel.open("t2"); await tick(); assert.equal(panel.sendBtn.disabled, false, "B is not held up"); type("hi"); panel.sendBtn.click(); await tick();
  waiting.get("t1")(null); await tick(); await tick(); assert.equal(kept.get("t1"), "", "sent while away: not offered again"); assert.equal(panel.input.value, "hi");
  assert.deepEqual(calls.filter((c) => c[0] === "send").map((c) => c[1].address), ["t1", "t1", "t2"]);
});
