// The secretary's settings: the helpers, the Settings tab and the switch on each space.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { SECRETARY, secretaryPerson, agentsOf, isSecretaryAddress, secretaryFigure } from "../renderer/secretary.js";
import { describe, inboxItems } from "../renderer/ui/inbox.js";
import { manageItems, floorRooms, GUARD_MS } from "../renderer/ui/dock.js";

const tick = () => new Promise((r) => setImmediate(r));
const dom = () => {
  const d = new JSDOM("<!doctype html><body><div id=ui></div></body>");
  globalThis.document = d.window.document;
  return { d, host: d.window.document.getElementById("ui") };
};
const PERSON = { address: "tsec", room: null, kind: "secretary", name: "秘书", app: "claude-code", state: "blocked" };
const sec = (over = {}) => ({ enabled: false, app: null, spaces: {}, status: "off", error: null, person: null, standup: null, ...over });

test("helpers: the secretary is found by address, and only there", () => {
  const st = { people: [{ address: "t1", room: "r1", name: "A" }], secretary: sec({ enabled: true, person: PERSON }) };
  assert.equal(SECRETARY, "secretary");
  assert.equal(secretaryPerson(st), PERSON);
  assert.deepEqual(agentsOf(st).map((p) => p.address), ["t1", "tsec"]);
  assert.equal(st.people.length, 1, "the world's list is left as it is");
  assert.equal(isSecretaryAddress(st, SECRETARY), true);
  assert.equal(isSecretaryAddress(st, "tsec"), true);
  assert.equal(isSecretaryAddress(st, "t1"), false);
  assert.equal(isSecretaryAddress(st, null), false);
  // an older backend publishes no secretary at all
  assert.equal(secretaryPerson({ people: [] }), null);
  assert.equal(secretaryPerson(null), null);
  assert.deepEqual(agentsOf(undefined), []);
  assert.equal(isSecretaryAddress({}, undefined), false);
});

test("secretaryFigure: at reception while on, unless the start failed; a list or report not looked at yet makes them wave", () => {
  const fig = (over) => secretaryFigure({ people: [], secretary: sec(over) });
  assert.equal(secretaryFigure({ people: [] }), null, "an older backend"); assert.equal(secretaryFigure(null), null);
  assert.equal(fig({ person: PERSON }), null, "switched off");
  assert.equal(fig({ enabled: true, status: "failed", error: "x" }), null);
  assert.deepEqual(fig({ enabled: true, status: "starting" }), { state: null, attention: false });
  assert.deepEqual(fig({ enabled: true, status: "ready", person: PERSON, standup: { phase: "idle", unseen: false } }), { state: "blocked", attention: false });
  assert.deepEqual(fig({ enabled: true, status: "ready", person: { ...PERSON, state: "idle" }, standup: { phase: "picking", unseen: true } }), { state: "idle", attention: true });
});

test("describe and the inbox name the secretary; lists of people do not pick them up", () => {
  const st = {
    rooms: [{ id: "r1", machine: null, name: "api" }], people: [{ address: "t1", room: "r1", name: "A" }],
    inbox: [{ address: "tsec", kind: "ask", since: 1, readable: false, question: "" }], secretary: sec({ enabled: true, person: PERSON }),
  };
  assert.equal(describe(st, "tsec").person, PERSON);
  assert.equal(describe(st, "tsec").machine, null);
  const [it] = inboxItems(st);
  assert.equal(it.name, "秘书");
  assert.equal(it.roomName, "");
  assert.deepEqual(manageItems(st, null), []);
  assert.deepEqual(floorRooms(st, null).map((r) => r.people), [1]);
});

// ---- the Settings tab ----
async function tabEnv({ secretary = sec(), request = null, connected } = {}) {
  const { d, host } = dom();
  const { SecretarySettings } = await import("../renderer/ui/secretary-settings.js");
  const calls = [], notes = [], ref = { st: secretary === null ? {} : { secretary } }, clock = { now: 0 };
  const view = new SecretarySettings({
    request: request ?? (async (op, args) => { calls.push([op, args]); return null; }),
    getState: () => ref.st, note: (text, kind) => notes.push([text, kind]), now: () => clock.now, ...(connected ? { connected } : {}),
  });
  host.append(view.el);
  view.render();
  const q = (s) => view.el.querySelector(s);
  const button = (act) => q(`button[data-act="${act}"]`);
  const app = (v) => q(`.dlg-seg-btn[data-value="${v}"]`);
  const set = (over) => { ref.st = { secretary: sec(over) }; view.render(); };
  return { d, view, calls, notes, ref, clock, q, button, app, set, box: q("input.sec-enable") };
}

const chosen = (view) => [...view.el.querySelectorAll('.dlg-seg-btn[aria-checked="true"]')].map((b) => b.dataset.value);

test("Secretary tab: Claude is preselected and one tick turns the secretary on with it", async () => {
  const { calls, box, view, set, q } = await tabEnv();
  assert.deepEqual([...view.el.querySelectorAll(".dlg-seg-btn")].map((b) => b.dataset.value), ["claude", "codex", "antigravity", "kiro"], "Hire's types, no Shell");
  assert.deepEqual(chosen(view), ["claude"]);
  assert.equal(box.disabled, false);
  assert.deepEqual(calls, [], "a preselection alone sends nothing");
  box.click(); await tick();
  assert.deepEqual(calls, [["secretary_set", { app: "claude", enabled: true }]]);
  assert.equal(box.checked, false, "not on until the world says so");
  set({ app: "claude", enabled: true, status: "starting" });
  assert.equal(box.checked, true);
  assert.match(q(".sec-status").textContent, /正在启动/);
  box.click(); await tick();
  assert.deepEqual(calls.at(-1), ["secretary_set", { enabled: false }]);
});

test("Secretary tab: a choice while off only selects; a tick right after uses it before the answer is there", async () => {
  const { calls, waiting, request } = holdable();
  const { box, app, view, set, ref } = await tabEnv({ request });
  app("codex").click();
  assert.deepEqual(calls, [["secretary_set", { app: "codex" }]]);
  assert.deepEqual(chosen(view), ["codex"]);
  box.click();
  assert.deepEqual(calls.at(-1), ["secretary_set", { app: "codex", enabled: true }]);
  // the reply can be there before the world is
  waiting[0].resolve(null); await tick();
  assert.deepEqual(chosen(view), ["codex"]);
  set({ app: "codex" });
  assert.deepEqual(chosen(view), ["codex"]);
  // once the world has shown the choice, the world counts again
  ref.st = { secretary: sec({ app: "kiro" }) }; view.render();
  assert.deepEqual(chosen(view), ["kiro"]);
});

test("Secretary tab: a saved type is shown and used; a refused choice goes back", async () => {
  const { calls, waiting, request } = holdable();
  const { box, app, view, set, notes } = await tabEnv({ request });
  set({ app: "antigravity" });
  assert.deepEqual(chosen(view), ["antigravity"]);
  app("kiro").click(); app("codex").click();
  waiting[0].reject(new Error("no")); await tick();
  assert.deepEqual(chosen(view), ["codex"], "a later choice stands");
  waiting[1].reject(new Error("秘书没有打开")); await tick();
  assert.deepEqual(chosen(view), ["antigravity"]);
  assert.deepEqual(notes.at(-1), ["没有改成：秘书没有打开", "err"]);
  box.click();
  assert.deepEqual(calls.at(-1), ["secretary_set", { app: "antigravity", enabled: true }]);
});

test("Secretary tab: type, then switch with its sentence; the replacing hint only while on", async () => {
  const { box, q, set } = await tabEnv();
  const after = (a, b) => !!(a.compareDocumentPosition(b) & 4);   // b follows a
  assert.ok(after(q(".dlg-seg"), box), "read from top to bottom");
  assert.match(q(".sec-scope").textContent, /只备份.*打开了开关的空间/);
  assert.equal(q(".sec-need-app"), null);
  assert.equal(q(".sec-type-hint").hidden, true);
  set({ app: "claude", enabled: true, status: "ready" });
  assert.equal(q(".sec-type-hint").hidden, false);
});

test("Secretary tab: failed shows the error; a refused op is shown and the switch goes back", async () => {
  const { q, box, notes, set } = await tabEnv({ request: async () => { throw new Error("秘书没有打开"); } });
  set({ app: "codex", enabled: true, status: "failed", error: "秘书的程序又退出了" });
  assert.match(q(".sec-status").textContent, /启动失败/);
  assert.equal(q(".sec-error").textContent, "秘书的程序又退出了");
  assert.equal(q(".sec-error").hidden, false);
  set({ app: "codex" });
  assert.equal(q(".sec-error").hidden, true);
  box.click(); await tick();
  assert.deepEqual(notes.at(-1), ["没有改成：秘书没有打开", "err"]);
  assert.equal(box.checked, false);
});

test("Secretary tab: says what is backed up, that this is no sandbox, what stays, and Claude Code's trust question", async () => {
  const { view, q, set } = await tabEnv();
  const text = () => view.el.textContent;
  assert.match(text(), /只备份.*打开了开关的空间.*从打开的那一刻起/);
  assert.match(text(), /不是沙箱/);
  assert.match(text(), /agent 程序自己的会话记录/);
  assert.match(text(), /换类型.*正在运行的/);
  set({ app: "codex" });
  assert.equal(q(".sec-trust").hidden, true);
  set({});
  assert.equal(q(".sec-trust").hidden, false);
  assert.match(q(".sec-trust").textContent, /信任.*终端视图/);
  set({ app: "claude", enabled: true, status: "ready" });
  assert.equal(q(".sec-trust").hidden, true, "it has been answered");
});

test("Secretary tab: Open folder and Edit soul send secretary_open", async () => {
  const { calls, button } = await tabEnv({ secretary: sec({ app: "claude" }) });
  button("folder").click(); button("soul-edit").click(); await tick();
  assert.deepEqual(calls, [["secretary_open", { what: "folder" }], ["secretary_open", { what: "soul" }]]);
});

test("Secretary tab: each clear needs a second click, GUARD_MS on", async () => {
  const { calls, button, clock, q } = await tabEnv({ secretary: sec({ app: "claude" }) });
  for (const [what, warn] of [["soul", /默认/], ["memory", /清空记忆/], ["records", /全部备份记录.*报告/]]) {
    const b = button(`clear-${what}`), n = calls.length;
    const label = b.textContent;
    b.click(); await tick();
    assert.notEqual(b.textContent, label, "asks first");
    assert.ok(b.classList.contains("danger"));
    assert.match(q(".sec-warn").textContent, warn);
    b.click(); await tick();
    assert.equal(calls.length, n, "a double click is not a yes");
    clock.now += GUARD_MS;
    b.click(); await tick();
    assert.deepEqual(calls.at(-1), ["secretary_clear", { what }]);
    assert.equal(calls.length, n + 1);
    assert.equal(b.textContent, label);
    assert.equal(q(".sec-warn").hidden, true);
  }
});

test("Secretary tab: nothing to press without a connection or a backend that has a secretary", async () => {
  let online = true;
  const { view, box, button, app, set, ref, q } = await tabEnv({ secretary: null, connected: () => online });
  assert.deepEqual(chosen(view), [], "nothing is preselected for a backend with no secretary");
  assert.equal(box.disabled, true);
  assert.equal(app("claude").disabled, true);
  assert.equal(button("clear-records").disabled, true);
  assert.equal(q(".sec-none").hidden, false);
  set({ app: "claude" });
  assert.equal(q(".sec-none").hidden, true);
  assert.equal(box.disabled, false);
  online = false; view.render();
  assert.equal(box.disabled, true);
  assert.equal(button("folder").disabled, true);
});

test("Settings has a Secretary tab that the form's Save never sends", async () => {
  const { host } = dom();
  const { SettingsForm } = await import("../renderer/ui/settings.js");
  const calls = [], ref = { st: { secretary: sec() } };
  const form = new SettingsForm({ host, getState: () => ref.st, request: async (op, args) => { calls.push([op, args]); return op === "settings_get" ? { secretary: { enabled: true } } : {}; } });
  await form.open();
  const tab = form.tabs.get("secretary");
  assert.equal(tab.textContent, "秘书");
  tab.click();
  const pane = form.panes.get("secretary");
  assert.equal(pane.hidden, false);
  pane.querySelector('.dlg-seg-btn[data-value="codex"]').click(); await tick();
  assert.deepEqual(calls.at(-1), ["secretary_set", { app: "codex" }]);
  ref.st = { secretary: sec({ app: "codex" }) };
  form.update();   // app.js calls this on every world change
  assert.equal(pane.querySelector("input.sec-enable").disabled, false);
  const clear = pane.querySelector('button[data-act="clear-records"]');
  clear.click();
  assert.ok(clear.classList.contains("danger"));
  form.close(); await form.open();
  assert.equal(clear.classList.contains("danger"), false, "a question does not outlive the panel it was asked in");
  await form.submit();
  const saved = calls.find((c) => c[0] === "settings_set")[1];
  assert.equal("secretary" in saved.settings, false);
});

// ---- the switch on each space ----
async function dockEnv({ request } = {}) {
  const { d, host } = dom();
  const { Dock } = await import("../renderer/ui/dock.js");
  const calls = [], clock = { now: 0 };
  const rooms = [{ id: "r1", machine: null, name: "api", online: true }, { id: "r2", machine: null, name: "empty one", online: true },
    { id: "vps/r3", machine: "vps", name: "far", online: false }];
  const ref = { st: { rooms, people: [{ address: "t1", room: "r1", name: "A", state: "idle" }], secretary: sec() }, floor: null };
  const dock = new Dock({ host, getState: () => ref.st, getFloor: () => ref.floor, now: () => clock.now,
    request: request ?? (async (op, args) => { calls.push([op, args]); return null; }),
    actions: { newRoom() {}, hire() {}, settings() {}, look() {}, ports() {} } });
  dock.toggleList(true);
  const sw = (id) => [...dock.list.querySelectorAll('button[data-act="sec"]')].find((b) => b.dataset.room === id) ?? null;
  const set = (over) => { ref.st = { ...ref.st, secretary: sec(over) }; dock.update(); };
  return { d, dock, ref, calls, clock, sw, set };
}

test("spaces list: no switch while the secretary is off; on → one per space, off by default", async () => {
  const { dock, sw, set, ref, calls } = await dockEnv();
  assert.equal(sw("r1"), null);
  ref.st = { rooms: ref.st.rooms, people: [] }; dock.update();   // an older backend
  assert.equal(sw("r1"), null);
  set({ enabled: true, app: "claude" });
  for (const [id, name] of [["r1", "api"], ["r2", "empty one"]]) {
    const b = sw(id);
    assert.equal(b.getAttribute("role"), "switch");
    assert.equal(b.getAttribute("aria-checked"), "false");
    assert.ok(b.getAttribute("aria-label").includes(name));
    assert.equal(b.tagName, "BUTTON");
  }
  ref.floor = "vps"; dock.update();
  assert.ok(sw("vps/r3"), "also on another machine, offline or not");
  assert.equal(sw("vps/r3").disabled, false);
  sw("vps/r3").click(); await tick();
  assert.deepEqual(calls, [["secretary_space", { roomId: "vps/r3", allowed: true }]]);
  assert.equal(sw("vps/r3").getAttribute("aria-checked"), "false", "the state on screen is the backend's");
  set({ enabled: true, app: "claude", spaces: { "vps/r3": 5 } });
  assert.equal(sw("vps/r3").getAttribute("aria-checked"), "true");
});

test("spaces list: turning a space off needs a second click and says what goes and what stays", async () => {
  const { dock, sw, set, clock, calls } = await dockEnv();
  set({ enabled: true, app: "claude", spaces: { r1: 5 } });
  sw("r1").focus();
  sw("r1").click(); await tick();
  assert.equal(calls.length, 0);
  assert.match(dock.list.textContent, /没做完的条目会去掉.*报告.*记忆保留/);
  assert.ok(sw("r1").classList.contains("danger"));
  assert.equal(globalThis.document.activeElement, sw("r1"), "the keyboard stays on the switch through the redraw");
  sw("r1").click(); await tick();
  assert.equal(calls.length, 0, "a double click is not a yes");
  clock.now += GUARD_MS;
  sw("r1").click(); await tick();
  assert.deepEqual(calls, [["secretary_space", { roomId: "r1", allowed: false }]]);
  assert.doesNotMatch(dock.list.textContent, /记忆保留/);
});

test("spaces list: a refused switch is a note on the space, and stays as the backend says", async () => {
  const { dock, sw, set } = await dockEnv({ request: async () => { throw new Error("秘书没有打开"); } });
  set({ enabled: true, app: "claude" });
  sw("r1").click(); await tick();
  assert.match(dock.list.querySelector('.dock-room[data-room="r1"] .dock-note.err').textContent, /秘书没有打开/);
  assert.equal(sw("r1").getAttribute("aria-checked"), "false");
});

test("secretary strings have English text", async () => {
  const { EN } = await import("../renderer/i18n-en.js");
  for (const f of ["ui/secretary-settings.js", "ui/dock.js", "ui/settings.js", "fakeworld.js"]) {
    const src = fs.readFileSync(new URL(`../renderer/${f}`, import.meta.url), "utf8");
    const keys = [...src.matchAll(/\bt\("((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`));
    assert.deepEqual(keys.filter((k) => !Object.hasOwn(EN, k)), [], f);
  }
});

// ---- fix round 1 ----
const holdable = () => {
  const calls = [], waiting = [];
  const request = (op, args) => { calls.push([op, args]); return new Promise((resolve, reject) => waiting.push({ resolve, reject })); };
  return { calls, waiting, request };
};

test("spaces list: a double click on Confirm stop reading does not allow the space again", async () => {
  const { calls, waiting, request } = holdable();
  const { sw, set, clock } = await dockEnv({ request });
  const on = { enabled: true, app: "claude", spaces: { r1: 5 } }, off = { enabled: true, app: "claude" };
  set(on);
  sw("r1").click(); clock.now += GUARD_MS; sw("r1").click();
  set(off);   // the world shows the space off before the op has answered
  clock.now += 150; sw("r1").click(); await tick();
  clock.now += GUARD_MS; sw("r1").click(); await tick();
  assert.deepEqual(calls.map((c) => c[1].allowed), [false], "nothing while the op is on its way");
  waiting[0].resolve(null); await tick();
  sw("r1").click(); await tick();
  assert.deepEqual(calls.map((c) => c[1].allowed), [false, true], "and it works again afterwards");
});

test("spaces list: an answer that comes at once still leaves GUARD_MS before the space can be allowed again", async () => {
  const { dock, sw, set, clock, calls } = await dockEnv();
  set({ enabled: true, app: "claude", spaces: { r1: 5 } });
  sw("r1").click(); clock.now += GUARD_MS; sw("r1").click(); await tick();
  set({ enabled: true, app: "claude" });
  clock.now += 150; sw("r1").click(); await tick();
  assert.deepEqual(calls.map((c) => c[1].allowed), [false]);
  clock.now += GUARD_MS; sw("r1").click(); await tick();
  assert.deepEqual(calls.map((c) => c[1].allowed), [false, true]);
  assert.ok(dock.listOpen);
});

test("spaces list: a refused or failed switch can be pressed again", async () => {
  for (const message of ["秘书没有打开", "timeout: secretary_space"]) {
    const { calls, waiting, request } = holdable();
    const { sw, set } = await dockEnv({ request });
    set({ enabled: true, app: "claude" });
    sw("r1").click(); sw("r1").click();
    assert.equal(calls.length, 1);
    waiting[0].reject(new Error(message)); await tick();
    sw("r1").click();
    assert.equal(calls.length, 2, message);
  }
});

const keydown = (d, el, repeat) => {
  const e = new d.window.KeyboardEvent("keydown", { key: "Enter", repeat, bubbles: true, cancelable: true });
  el.dispatchEvent(e);
  return e.defaultPrevented;   // a prevented keydown makes no click
};

test("a held Enter does not click a guarded button again", async () => {
  const dock = await dockEnv();
  dock.set({ enabled: true, app: "claude", spaces: { r1: 5 } });
  assert.equal(keydown(dock.d, dock.sw("r1"), false), false);
  assert.equal(keydown(dock.d, dock.sw("r1"), true), true);
  const tab = await tabEnv({ secretary: sec({ app: "claude" }) });
  for (const what of ["soul", "memory", "records"]) {
    assert.equal(keydown(tab.d, tab.button(`clear-${what}`), false), false);
    assert.equal(keydown(tab.d, tab.button(`clear-${what}`), true), true, what);
  }
});

test("spaces list: an armed question does not outlive the list", async () => {
  const { dock, sw, set, clock, calls } = await dockEnv();
  set({ enabled: true, app: "claude", spaces: { r1: 5 } });
  sw("r1").click();
  dock.toggleList(false); dock.toggleList(true);
  assert.equal(sw("r1").classList.contains("danger"), false);
  clock.now += GUARD_MS;
  sw("r1").click(); await tick();
  assert.equal(calls.length, 0, "it asks again");
});

test("the warnings are read with their button", async () => {
  const { d, dock, sw, set } = await dockEnv();
  globalThis.document = d.window.document;
  set({ enabled: true, app: "claude", spaces: { r1: 5 } });
  assert.equal(sw("r1").getAttribute("aria-describedby"), null);
  sw("r1").click();
  assert.match(dock.list.querySelector(`#${sw("r1").getAttribute("aria-describedby")}`).textContent, /没做完的条目会去掉/);
  const tab = await tabEnv({ secretary: sec({ app: "claude" }) });
  const b = tab.button("clear-memory");
  assert.equal(b.getAttribute("aria-describedby"), null);
  b.click();
  assert.match(tab.view.el.querySelector(`#${b.getAttribute("aria-describedby")}`).textContent, /清空记忆/);
  assert.equal(tab.button("clear-soul").getAttribute("aria-describedby"), null);
  tab.view.forget(); tab.view.render();
  assert.equal(b.getAttribute("aria-describedby"), null);
});

test("fix round 1 texts: the trust hint, and a space is a space in the refusal", async () => {
  const { view } = await tabEnv({ secretary: sec({ app: "claude" }) });
  assert.match(view.el.querySelector(".sec-trust").textContent, /在终端视图里接受，TA 才能修改自己的文件。/);
  const { EN } = await import("../renderer/i18n-en.js");
  assert.equal(EN["未知房间 {id}"], "Unknown space {id}");
});
