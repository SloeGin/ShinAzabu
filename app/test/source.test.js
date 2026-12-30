// The page with a source that can do less than herdr (Orca): what it cannot do is not offered; a bot's chats; the choice in Settings.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { botsWorld, demoWorld, fakeOps } from "../renderer/fakeworld.js";
import { can, groupsOf } from "../renderer/source.js";
import { knownWorld } from "../renderer/worldname.js";

const dom = new JSDOM("<!doctype html><div id=ui></div>", { url: "http://localhost/", pretendToBeVisual: true });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, innerWidth: 1400, innerHeight: 900 });
globalThis.getComputedStyle ??= dom.window.getComputedStyle;
const { Dock } = await import("../renderer/ui/dock.js");
const { Conversations } = await import("../renderer/ui/conversations.js");
const { QuickRadial } = await import("../renderer/ui/radial.js");
const { SettingsForm } = await import("../renderer/ui/settings.js");
const { SecretarySettings } = await import("../renderer/ui/secretary-settings.js");
const { inboxItems } = await import("../renderer/ui/inbox.js");
const { SourceCard } = await import("../renderer/ui/source-card.js");

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const host = () => { const e = document.createElement("div"); document.body.append(e); return e; };
const texts = (root, sel = "button") => [...root.querySelectorAll(sel)].filter((b) => !b.hidden && !b.closest("[hidden]")).map((b) => b.textContent);
const button = (root, text) => [...root.querySelectorAll("button")].find((b) => b.textContent === text && !b.hidden);
function drawers(world, more = {}) {
  const calls = []; let w = world;
  const answers = { posts: () => [], send: () => ({ ok: true }), reveal: () => ({ ok: true }), ...more.answers };
  const panel = new Conversations({ host: host(), getState: () => w, connected: () => true, markdown: { render: (text, el) => { el.textContent = text; } }, motion: () => false, defaultView: () => more.view ?? "chat",
    request: async (op, a) => { calls.push([op, a]); return answers[op]?.(a) ?? null; } });
  return { panel, calls, of: (op) => calls.filter(([o]) => o === op).map(([, a]) => a), set: (next) => { w = next; panel.update(); }, get world() { return w; } };
}
const WAITS = "b-review", HOME = "b-review-home", GROUP = "bot-group-member-review-1";
const waiting = (w) => w.people.find((p) => p.address === WAITS);

test("what a source cannot do; without one, as in an old world, everything can be done", () => {
  assert.equal(can(demoWorld(), "hire"), true); assert.equal(can(demoWorld(), "reveal"), false); assert.equal(can(null, "rooms"), true);
  const w = botsWorld();
  assert.deepEqual(["hire", "terminal", "rooms", "ports", "machines", "files", "rename", "stop", "secretary", "reveal", "groups", "projects"].filter((x) => can(w, x)), ["reveal", "groups", "projects"]); assert.equal(can(demoWorld(), "groups"), false);
  assert.ok(knownWorld("bots"));
});

test("the bots' world: seven bots, three projects and those without, two groups, one bot in both", () => {
  const w = botsWorld();
  assert.equal(w.people.length, 7); assert.equal(w.rooms.length, 4); assert.equal(w.groups.length, 2);
  assert.ok(w.people.some((p) => groupsOf(w, p.address).length === 2));
  assert.equal(waiting(w).state, "blocked"); assert.equal(waiting(w).focus, GROUP); assert.equal(waiting(w).at, w.groups[0].id);
  assert.deepEqual(botsWorld(), botsWorld(), "deterministic");
});

test("the spaces list: no hire, close, new space or dismiss of the office's own", () => {
  const w = botsWorld(), d = new Dock({ host: host(), getState: () => w, getFloor: () => null, request: async () => null, actions: { newRoom() {}, hire() {}, settings() {} } });
  d.toggleList(true);
  assert.deepEqual([...new Set(texts(d.list, ".dock-act"))], ["管理"]); assert.deepEqual(texts(d.list, ".dock-add"), ["＋ 新建 bot", "＋ 新建组群"]);
  button(d.list, "管理").click();
  assert.ok(d.list.querySelector(".dock-mname")); assert.equal(d.list.querySelector(".dock-end"), null);
  const empty = new Dock({ host: host(), getState: () => ({ ...w, rooms: [], people: [] }), getFloor: () => null, request: async () => null, actions: {} });
  empty.update(); assert.equal(empty.empty.hidden, true, "the source's own card says what is the matter");
});

test("the ring on a project's sign", () => {
  globalThis.requestAnimationFrame ??= () => 0; globalThis.cancelAnimationFrame ??= () => {};
  const w = botsWorld(), r = new QuickRadial({ host: host(), getState: () => w, request: async () => null });
  r.open(w.rooms[0].id, 400, 400);
  assert.deepEqual(r.slices.map((s) => s.key), ["find", "fire", "close", "hire"]); r.close(); r.open("orca:none", 400, 400); assert.deepEqual(r.slices.map((s) => s.key), ["find", "fire", "hire"], "no project is no project to close"); r.close();
  const all = new QuickRadial({ host: host(), getState: () => demoWorld(), request: async () => null }); all.open(demoWorld().rooms[0].id, 400, 400);
  assert.deepEqual(all.slices.map((s) => s.key), ["find", "fire", "close", "hire"]); all.close();
});

test("a bot opens as a chat, whatever the setting; no terminal, no renaming; it can be opened in Orca", async () => {
  const d = drawers(botsWorld(), { view: "terminal" }), p = d.panel.open("b-lead"); await tick();
  assert.equal(d.panel.viewOf("b-lead"), "chat");
  assert.equal(p.switchBtn.hidden, true); assert.equal(d.panel.flip(), false);
  assert.equal(p.startRename(), false); assert.equal(p.nameEl.classList.contains("editable"), false);
  assert.equal(p.revealBtn.hidden, false); p.revealBtn.click(); await tick();
  assert.deepEqual(d.of("reveal"), [{ address: "b-lead", chat: p.chat }]);
  const h = drawers(demoWorld()), q = h.panel.open("t1"); assert.equal(q.revealBtn.hidden, true); assert.equal(q.switchBtn.hidden, false); assert.equal(q.chatsEl.hidden, true);
  await tick(); assert.deepEqual(h.of("posts"), [{ address: "t1" }], "as before");
});

test("Orca has no window: it says so", async () => {
  const d = drawers(botsWorld(), { answers: { reveal: () => ({ ok: false, error: "没有窗口" }) } }), p = d.panel.open("b-lead"); await tick();
  p.revealBtn.click(); await tick(); assert.match(p.noteEl.textContent, /没有窗口/);
});

test("a drawer opens on the chat that decides; every chat has a tab, a draft and posts of its own", async () => {
  const d = drawers(botsWorld(), { answers: { posts: ({ chat }) => [{ id: chat, at: 5, kind: "done", markdown: `from ${chat}`, noTime: true }] } });
  const p = d.panel.open(WAITS); await tick();
  assert.equal(p.chat, GROUP); assert.deepEqual(d.of("posts").at(-1), { address: WAITS, chat: GROUP });
  const tabs = () => [...p.chatsEl.querySelectorAll("[role=tab]")];
  assert.deepEqual(tabs().map((b) => b.dataset.chat).slice(0, 2), [HOME, GROUP], "its own first");
  assert.equal(tabs()[1].getAttribute("aria-selected"), "true"); assert.equal(tabs()[1].dataset.state, "blocked");
  assert.match(p.mdEl.textContent, new RegExp(`from ${GROUP}`)); assert.equal(p.mdEl.querySelector(".post-time").textContent, "", "Orca does not tell when");
  const type = (text) => { p.input.value = text; p.input.dispatchEvent(new dom.window.Event("input")); };
  type("for the group"); tabs()[0].click(); await tick();
  assert.equal(p.chat, HOME); assert.equal(p.input.value, ""); assert.match(p.mdEl.textContent, new RegExp(`from ${HOME}`));
  type("for you"); tabs()[1].click(); assert.equal(p.input.value, "for the group"); tabs()[0].click(); assert.equal(p.input.value, "for you");
  assert.equal(p.sendBtn.disabled, false, "it waits in another chat, not in this one");
  await p._send(); assert.deepEqual(d.of("send"), [{ address: WAITS, chat: HOME, text: "for you" }]);
  tabs()[1].click(); await tick(); assert.equal(p.sendBtn.disabled, true, "here it waits for an answer");
});

test("an answer of a chat that is not shown any more changes nothing", async () => {
  let slow; const d = drawers(botsWorld(), { answers: { posts: ({ chat }) => (chat === GROUP ? new Promise((r) => { slow = r; }) : [{ id: "x", at: 1, kind: "done", markdown: "home" }]) } });
  const p = d.panel.open(WAITS); await tick(); p.chatsEl.querySelector("[role=tab]").click(); await tick(); slow([{ id: "y", at: 1, kind: "done", markdown: "late" }]); await tick();
  assert.equal(p.mdEl.textContent.includes("late"), false); assert.ok(p.mdEl.textContent.includes("home"));
});

test("a chat that is gone gives way to the one that decides", async () => {
  const w = botsWorld(), d = drawers(w), p = d.panel.open(WAITS); await tick(); p.chatsEl.querySelector("[role=tab]").click();
  d.set({ ...w, people: w.people.map((x) => (x.address === WAITS ? { ...x, chats: x.chats.filter((c) => c.id !== HOME) } : x)) });
  assert.equal(p.chat, GROUP);
});

const change = (w, address, more) => ({ ...w, people: w.people.map((x) => (x.address === address ? { ...x, ...more } : x)) });
test("a bot without a chat: said so, asked for once, and nothing can be sent", async () => {
  const w = change(botsWorld(), "b-lead", { chats: [], focus: null }), d = drawers(w), p = d.panel.open("b-lead");
  for (let i = 0; i < 10; i++) { await tick(); d.set({ ...w }); }
  assert.ok(d.of("posts").length <= 1, `${d.of("posts").length} times`);
  assert.equal(p.sendBtn.disabled, true); assert.equal(p.input.disabled, true); assert.match(p.input.placeholder, /还没有对话/);
  p.input.value = "x"; await p._send(); assert.deepEqual(d.of("send"), []);
  d.set(botsWorld()); assert.equal(p.input.disabled, false); assert.ok(p.chat);
});

test("the chat is closed while one writes: the text stays, it is said, and the first Enter sends nothing", async () => {
  const w = botsWorld(), d = drawers(w), p = d.panel.open(WAITS); await tick(); p.chatsEl.querySelector("[role=tab]").click();
  p.input.value = "half a thought"; p.input.dispatchEvent(new dom.window.Event("input"));
  const left = waiting(w).chats.filter((c) => c.id !== HOME && c.id !== GROUP), other = { id: "other", title: "Other", kind: "own", state: "idle", at: 1 };
  d.set({ ...change(w, WAITS, { chats: [other, ...left], focus: "other", state: "idle" }), inbox: [] }); await tick();
  assert.equal(p.chat, "other"); assert.equal(p.input.value, "half a thought"); assert.match(p.noteEl.textContent, /对话已经关了/);
  await p._send(); assert.deepEqual(d.of("send"), []); assert.match(p.noteEl.textContent, /再发一次/);
  await p._send(); assert.deepEqual(d.of("send"), [{ address: WAITS, chat: "other", text: "half a thought" }]);
});

test("a bot that is deleted leaves with a word; people of herdr and a change of the source as before", async () => {
  const gone = [], w = botsWorld(), d = drawers(w); d.panel.onLeft = (name) => gone.push(name);
  const name = w.people.find((p) => p.address === "b-lead").name; d.panel.open("b-lead"); await tick();
  d.set({ ...w, people: w.people.filter((p) => p.address !== "b-lead") }); assert.deepEqual(gone, [name]);
  d.panel.open(WAITS); await tick(); d.set(demoWorld()); assert.deepEqual(gone, [name]);
  d.panel.open("t1"); await tick(); d.set({ ...demoWorld(), people: demoWorld().people.filter((p) => p.address !== "t1") }); assert.deepEqual(gone, [name]);
});

test("called again to somebody who waits elsewhere: the chat they wait in", async () => {
  const d = drawers(botsWorld()), p = d.panel.open(WAITS); await tick(); p.chatsEl.querySelector("[role=tab]").click(); assert.equal(p.chat, HOME);
  d.panel.open(WAITS); assert.equal(p.chat, GROUP);
});

test("not sure whether it arrived: said so, the text stays, and no terminal is offered", async () => {
  const d = drawers(botsWorld(), { answers: { send: () => ({ ok: false, reason: "unsure", error: "x" }) } }), p = d.panel.open("b-lead"); await tick();
  p.input.value = "hello"; await p._send();
  assert.match(p.noteEl.textContent, /不确定有没有送到，请先看看对话再决定要不要重发/); assert.equal(p.input.value, "hello"); assert.equal(p.noteEl.querySelector("button"), null);
});

test("only the chat that is done is read by looking at it", async () => {
  const w = botsWorld(), d = drawers(w, { answers: { posts: () => [{ id: "x", at: 1, kind: "done", markdown: "ok" }] } }), done = w.people.find((p) => p.state === "done");
  const p = d.panel.open(done.address); await tick(); p.input.focus(); await tick();
  assert.equal(d.of("mark_seen").length, 1);
  const other = done.chats.find((c) => c.id !== done.focus); assert.ok(other);
  const e = drawers(w), q = e.panel.open(done.address); q.input.blur(); [...q.chatsEl.querySelectorAll("[role=tab]")].find((b) => b.dataset.chat === other.id).click(); q.input.focus(); await tick();
  assert.equal(e.of("mark_seen").length, 0);
});

test("a bot that waits without telling us, or whose question was handed over, is answered in Orca", async () => {
  const w = botsWorld(), entry = { address: WAITS, kind: "ask", since: 1, question: "", askId: null, options: [], readable: false };
  const d = drawers({ ...w, inbox: [entry] }), p = d.panel.open(WAITS); await tick();
  assert.match(p.approvalEl.textContent, /Orca/); assert.doesNotMatch(p.approvalEl.textContent, /终端/);
  button(p.approvalEl, "在 Orca 里打开").click(); await tick(); assert.deepEqual(d.of("reveal"), [{ address: WAITS, chat: GROUP }]);
  assert.match(inboxItems({ ...w, inbox: [entry] })[0].line, /Orca/);
  const ask = { id: "1", kind: "question", app: "claude-code", origin: { chat: GROUP }, runs: [], says: "", more: [], rules: [], cut: false, choices: [], until: 9e15, questions: [{ header: "", question: "Which?", multi: false, freeText: true, options: [{ label: "A", description: "" }] }] };
  d.set({ ...w, inbox: [{ ...entry, ask, askId: "1", readable: true }] });
  assert.ok(button(p.approvalEl, "交给 Orca 回答"));
  d.set({ ...w, inbox: [{ ...entry, ask, askId: "1", terminal: true }] });
  assert.match(p.approvalEl.textContent, /已交给 Orca/); assert.doesNotMatch(p.approvalEl.textContent, /终端/); assert.ok(button(p.approvalEl, "在 Orca 里打开"));
});

test("dropped files are refused", async () => {
  const d = drawers(botsWorld()), p = d.panel.open("b-lead"); await tick();
  assert.equal(await p.dropFiles([{ path: "/a", dir: false }]), false); assert.deepEqual(d.of("put_files"), []); assert.ok(p.noteEl.textContent);
});

test("the card: not installed, not running, nobody yet; while people sit there one line", () => {
  let w = botsWorld(); const starts = [], c = new SourceCard({ host: host(), getState: () => w, start: () => starts.push(1) });
  const show = (status, people = []) => { w = { ...botsWorld(), people, rooms: people.length ? botsWorld().rooms : [], source: { ...botsWorld().source, status } }; c.update(); return c; };
  show({ state: "missing", text: "没有找到 Orca" }); assert.equal(c.card.hidden, false); assert.match(c.card.textContent, /没有找到 Orca/); assert.equal(c.startBtn.hidden, true);
  show({ state: "stopped", text: "Orca 没有运行" }); assert.match(c.card.textContent, /Orca 没有运行/); assert.equal(c.startBtn.hidden, false); c.startBtn.click(); assert.equal(starts.length, 1);
  show({ state: "starting", text: "正在启动" }); assert.equal(c.startBtn.hidden, true);
  show(null); assert.match(c.card.textContent, /还没有 bot/);
  show({ state: "away", text: "Orca 没有回应" }, botsWorld().people); assert.equal(c.card.hidden, true); assert.equal(c.line.hidden, false); assert.match(c.line.textContent, /没有回应/);
  show(null, botsWorld().people); assert.equal(c.card.hidden && c.line.hidden, true);
  w = { rooms: [], people: [] }; c.update(); assert.equal(c.card.hidden && c.line.hidden, true, "herdr has its own");
  const no = new SourceCard({ host: host(), getState: () => ({ ...botsWorld(), people: [], source: { ...botsWorld().source, status: { state: "stopped", text: "x" } } }) }); no.update(); assert.equal(no.startBtn.hidden, true, "nothing to start it with");
});

test("the card's button starts Orca once, says what else begins, and why it did not work", async () => {
  let w = { ...botsWorld(), people: [], rooms: [], source: { ...botsWorld().source, status: { state: "stopped", text: "Orca 没有运行" } } }, end; const calls = [];
  const c = new SourceCard({ host: host(), getState: () => w, start: () => { calls.push(1); return new Promise((ok, no) => { end = { ok, no }; }); } }); c.update();
  assert.match(c.card.textContent, /机器人的定时任务也可能会开始运行。/);
  c.startBtn.click(); c.startBtn.click(); assert.equal(calls.length, 1); assert.equal(c.startBtn.disabled, true);
  end.ok({ ok: false, error: "Orca 没有启动：no room" }); await tick(); assert.match(c.card.textContent, /Orca 没有启动：no room/); assert.equal(c.startBtn.disabled, false);
  c.startBtn.click(); assert.doesNotMatch(c.card.textContent, /no room/); end.no(new Error("offline")); await tick(); assert.match(c.card.textContent, /offline/);
  c.startBtn.click(); end.ok({ ok: true }); await tick(); assert.doesNotMatch(c.card.textContent, /offline/);
  w = { ...w, source: { ...w.source, status: { state: "missing", text: "没有找到 Orca" } } }; c.update(); assert.doesNotMatch(c.card.textContent, /定时任务/);
});

function form(world, answers = {}) {
  const calls = [], f = new SettingsForm({ host: host(), getState: () => world, connected: () => true, onSaved() {}, request: async (op, a) => { calls.push([op, a]); return answers[op]?.(a) ?? (op === "settings_get" ? {} : null); } });
  return { f, calls };
}
test("Settings: the source has a page of its own, marked as experimental; its own button changes it, and says so plainly", async () => {
  let w = botsWorld(), end; const { f, calls } = form(null, { source_set: () => new Promise((ok, no) => { end = { ok, no }; }) }); f.getState = f.source.getState = () => w; await f.open();
  const pane = f.panes.get("source"); assert.equal(pane.querySelector(".dlg-section").textContent, "数据源"); assert.equal(f.panes.get("general").querySelector(".source-settings"), null);
  f.showTab("source"); const lab = pane.querySelector(".experimental"); assert.match(lab.textContent, /实验性功能/); assert.ok(lab.getAttribute("role") === "note"); assert.equal(f.tabs.get("source").hidden, false); f.showTab("general");
  const el = pane.querySelector(".source-settings"), pick = (text) => button(el, text), wrote = () => calls.filter(([op]) => op !== "settings_get"), s = f.source;
  assert.equal(s.wait.hidden, true); assert.equal(s.linkEl.hidden, false, "Orca's groups");
  pick("herdr").click(); assert.equal(s.wait.hidden, false); assert.match(s.wait.textContent, /还没有切换/); assert.equal(s.state.textContent, "现在用的是 Orca"); assert.equal(s.go.textContent, "切换到 herdr"); assert.equal(s.linkEl.hidden, true, "nothing of the side that is left");
  await f.submit(); assert.deepEqual(wrote(), [], "Save does not pass over it"); assert.equal(f.isOpen, true); assert.match(f.noteEl.textContent, /数据源还没有切换/); assert.equal(f.tab, "source"); assert.equal(pane.hidden, false, "its page is shown");
  pick("Orca").click(); assert.equal(s.wait.hidden, true); assert.equal(s.linkEl.hidden, false);
  pick("herdr").click(); s.go.click(); s.go.click(); assert.deepEqual(wrote(), [["source_set", { id: "herdr" }]]); assert.equal(s.go.disabled, true); assert.match(s.wait.textContent, /正在切换/);
  end.ok({ restart: true }); await tick(); assert.match(s.wait.textContent, /正在切换/, "until the other side's people are there"); assert.equal(s.go.disabled, true);
  w = { rooms: [], people: [], source: { id: "herdr", can: {} } }; f.update(); assert.equal(s.wait.hidden, true); assert.equal(s.seg.value, "herdr"); assert.equal(f.isOpen, true);
  pick("Orca").click(); assert.equal(s.linkEl.hidden, true, "Orca's groups come after the change"); assert.match(s.wait.textContent, /组群/);
  s.go.click(); end.no(new Error("nein")); await tick(); assert.match(s.wait.textContent, /没有改成：nein/); assert.equal(s.go.disabled, false);
  f.close(); await f.open(); assert.equal(s.seg.value, "herdr", "closed: forgotten"); assert.equal(s.wait.hidden, true);
  const fixed = form({ ...botsWorld(), source: { ...botsWorld().source, fixed: true } }); await fixed.f.open();
  assert.ok([...fixed.f.source.seg.buttons.values()].every((b) => b.disabled)); assert.match(fixed.f.source.el.textContent, /SHINAZABU_SOURCE/);
  const old = form({ rooms: [], people: [] }); await old.f.open(); assert.equal(old.f.source.el.hidden, true, "a backend that has no choice"); assert.equal(old.f.tabs.get("source").hidden, true, "no empty page");
  old.f.showTab("mods"); const down = new (old.f.tabBar.ownerDocument.defaultView.KeyboardEvent)("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }); old.f.tabBar.dispatchEvent(down); assert.equal(old.f.tab, "keys", "the arrows pass over it");
});

test("Settings → Secretary with Orca: none for now, and nothing to press", () => {
  const w = botsWorld(), s = new SecretarySettings({ request: async () => null, getState: () => w, note() {} }); s.render();
  assert.match(s.none.textContent, /用 Orca 时暂时没有秘书，资料都保留着/); assert.equal(s.none.hidden, false); assert.deepEqual(texts(s.el), []);
});

test("the bots' world answers by chat", async () => {
  const w = botsWorld(), request = fakeOps(() => w), a = await request("posts", { address: WAITS, chat: HOME }), b = await request("posts", { address: WAITS, chat: GROUP });
  assert.notEqual(a[0].id, b[0].id); assert.ok(a.every((x) => x.noTime)); assert.deepEqual(await request("send", { address: WAITS, chat: HOME, text: "x" }), { ok: true }); request.stop?.();
});

test("a theme without a part the source uses: said where the source is changed and on the theme's card, and nothing is refused", async () => {
  const { needsOf, supportsOf } = await import("../renderer/theme-supports.js"), { THEMES } = await import("../renderer/themes/index.js"), { corridorTheme } = await import("./corridor-theme.js");
  assert.deepEqual([needsOf("herdr"), needsOf("orca"), needsOf(undefined)], [[], ["groups"], []]); assert.deepEqual([supportsOf(THEMES.azabu), supportsOf(THEMES.ship), supportsOf(corridorTheme)], [["groups", "buddies"], ["groups", "buddies"], ["groups"]]);
  const mine = { ...corridorTheme, supports: [] }, card = (id, supports) => ({ id, name: { zh: id, en: id }, version: "1", author: "x", preview: null, state: "ready", reasons: [], supports });
  const make = async (w, theme) => { const calls = [], f = new SettingsForm({ host: host(), getState: () => w.now, connected: () => true, onSaved() {}, theme, imports: { list: async () => [card("plain", []), card("full", ["groups"]), card("old", null)], pick: async () => "use", folder() {} }, request: async (op, a) => { calls.push([op, a]); return {}; } }); await f.open(); await f.themeSeg.rescan(); return { f, calls }; };
  const w = { now: { rooms: [], people: [], source: { id: "herdr", can: {} } } }, { f, calls } = await make(w, mine), s = f.source, lack = (id) => { const e = f.themeSeg.buttons.get(id).querySelector(".theme-lacks"); return e.hidden ? "" : e.textContent; };
  assert.equal(s.lacks.hidden, true); assert.deepEqual(["azabu", "plain", "full", "old"].map(lack), ["", "", "", ""], "herdr needs nothing");
  button(s.el, "Orca").click(); assert.equal(s.lacks.hidden, false); assert.match(s.lacks.textContent, /走廊.*组群/); assert.match(s.lacks.textContent, /仍然可以/); assert.equal(s.go.disabled, false); s.go.click(); await tick(); assert.ok(calls.some(([op]) => op === "source_set"));
  w.now = botsWorld(); f.update(); assert.equal(s.lacks.hidden, false, "also afterwards"); assert.equal(lack("azabu"), ""); assert.equal(lack("full"), ""); assert.match(lack("plain"), /Orca.*组群/); assert.match(lack("old"), /没有说明/); assert.equal(f.themeSeg.buttons.get("plain").disabled, false);
  assert.equal((await make(w, THEMES.azabu)).f.source.lacks.hidden, true); assert.match((await make(w, { ...corridorTheme, supports: null })).f.source.lacks.textContent, /没有说明/);
});
