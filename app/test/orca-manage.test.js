// Bots, groups and projects of Orca from the page: the rings on the signs, the spaces list, the form of a new group, the link in Settings.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { botsWorld, demoWorld } from "../renderer/fakeworld.js";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/", pretendToBeVisual: true });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, innerWidth: 1400, innerHeight: 900 });
globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
const { QuickRadial } = await import("../renderer/ui/radial.js");
const { Dock } = await import("../renderer/ui/dock.js");
const { NewGroupForm } = await import("../renderer/ui/new_group.js");
const { SourceSettings } = await import("../renderer/ui/source-settings.js");
const tick = () => new Promise((r) => setTimeout(r, 5)), click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
const host = () => document.body.appendChild(document.createElement("div"));
const linked = (link = "ok") => { const w = botsWorld(); w.source = { ...w.source, link }; return w; };
function ring(w = linked(), answer = { ok: true }) {
  const calls = [], note = (k) => (...a) => { calls.push([k, ...a]); }; let now = 1000;
  const r = new QuickRadial({ host: host(), getState: () => w, now: () => now, request: async (op, a) => { calls.push([op, a]); return answer; }, tags: { pin() {}, anchor: () => null },
    actions: { hire: note("hire"), fire: note("fire"), group: note("group"), linkFirst: note("linkFirst"), toast: note("toast"), open: note("open") } });
  const pick = (key) => { const s = r.slices.find((x) => x.key === key); assert.ok(s, `${key} in ${r.slices.map((x) => x.key)}`); click(s.path); };
  return { r, calls, pick, keys: () => r.slices.map((s) => s.key), later: (ms) => { now += ms; }, w };
}

test("a group's ring: group chat, join, leave, close", async () => {
  const o = ring(); o.r.openGroup("g-launch", 500, 400); assert.deepEqual(o.keys(), ["chat", "join", "close", "leave"]); assert.equal(o.r.slices[0].hint, "群聊");
  o.pick("chat"); assert.deepEqual(o.calls, [["group", "g-launch"]]); assert.equal(o.r.isOpen, false);
});
test("join offers those who are not in it, and one click does it", async () => {
  const o = ring(); o.r.openGroup("g-launch", 500, 400); o.pick("join"); assert.deepEqual(o.keys().sort(), ["b-errands", "b-notes", "b-review", "b-test"]);
  o.pick("b-test"); await tick(); assert.deepEqual(o.calls, [["group_join", { group: "g-launch", address: "b-test" }]]);
});
test("leave offers its members and asks once; the last one cannot leave", async () => {
  const o = ring(); o.r.openGroup("g-launch", 500, 400); o.pick("leave"); assert.deepEqual(o.keys().sort(), ["b-lead", "b-research", "b-writer"]);
  o.pick("b-lead"); o.pick("b-lead"); assert.deepEqual(o.calls, [], "a double click is no yes"); o.later(2000); o.pick("b-lead"); await tick();
  assert.deepEqual(o.calls, [["group_leave", { group: "g-launch", address: "b-lead" }]]);
  const w = linked(); w.groups[1].members = ["b-lead"]; const p = ring(w); p.r.openGroup("g-launch", 500, 400); assert.equal(p.r.slices.find((s) => s.key === "leave").disabled, true);
});
test("holding a member's slice never dismisses", () => {
  const o = ring(); o.r.openGroup("g-launch", 500, 400); o.pick("leave"); o.pick("b-lead"); o.later(2000); o.r._holdDown(o.r.slices.find((s) => s.key === "b-lead")); assert.equal(o.r.holding, null);
});
test("closing a group asks and says that it is for good; Orca's no is shown", async () => {
  const o = ring(linked(), { ok: false, error: "nein" }); o.r.openGroup("g-launch", 500, 400); o.pick("close"); assert.match(o.r.centerEl.textContent + o.r.slices.find((s) => s.key === "close").warn, /不能恢复/);
  o.later(2000); o.pick("close"); await tick(); assert.deepEqual(o.calls[0], ["group_close", { group: "g-launch" }]); assert.equal(o.calls[1][0], "toast"); assert.match(o.calls[1][1].body, /nein/);
});
test("without a link a change leads to the settings, and looking still works", async () => {
  for (const link of ["none", "broken"]) for (const key of ["join", "leave", "close"]) { const o = ring(linked(link)); o.r.openGroup("g-launch", 500, 400); o.pick(key); assert.deepEqual(o.calls, [["linkFirst"]]); assert.equal(o.r.isOpen, false); }
  const o = ring(linked("none")); o.r.openGroup("g-launch", 500, 400); o.pick("chat"); assert.deepEqual(o.calls, [["group", "g-launch"]]);
});
test("a group that goes closes its ring", () => { const o = ring(); o.r.openGroup("g-launch", 500, 400); o.w.groups.pop(); o.r.update(); assert.equal(o.r.isOpen, false); });

test("a project's ring: hire and dismiss lead to Orca, close hides it", async () => {
  const o = ring(), room = o.w.rooms[0].id; o.r.open(room, 500, 400); o.pick("hire"); o.r.open(room, 500, 400); o.pick("fire"); o.pick("b-lead");
  assert.deepEqual(o.calls, [["hire", room], ["fire", "b-lead"]]); assert.equal(o.r.isOpen, false);
  o.r.open(room, 500, 400); o.pick("close"); o.later(2000); o.pick("close"); await tick(); assert.deepEqual(o.calls[2], ["project_close", { room }]);
});

function dock(w) {
  const calls = [], act = (k) => (...a) => { calls.push([k, ...a]); };
  const d = new Dock({ host: host(), getState: () => w, getFloor: () => null, request: async (op, a) => { calls.push([op, a]); return { ok: true }; }, actions: { newBot: act("newBot"), newGroup: act("newGroup"), linkFirst: act("linkFirst"), settings() {}, toast: act("toast") } });
  d.toggleList(true); return { d, calls, press: (text) => { const b = [...d.list.querySelectorAll("button")].find((x) => x.textContent === text); assert.ok(b, text); b.click(); } };
}
test("the spaces list: a new bot, a new group, and the closed projects", async () => {
  const w = linked(); w.closed = [{ id: "orca:old", name: "Old shop" }]; const o = dock(w);
  assert.match(o.d.list.textContent, /已关闭的项目.*Old shop/s); o.press("重新打开"); await tick(); assert.deepEqual(o.calls, [["project_open", { room: "orca:old" }]]);
  o.press("＋ 新建 bot"); assert.equal(o.calls.at(-1)[0], "newBot"); o.d.toggleList(true); o.press("＋ 新建组群"); assert.equal(o.calls.at(-1)[0], "newGroup");
  const h = dock(demoWorld()); assert.equal([...h.d.list.querySelectorAll("button")].some((b) => /bot|组群/.test(b.textContent)), false);
});

test("a new group: a name and two bots at least; Orca's no keeps what was typed", async () => {
  const w = linked(), calls = []; let answer = { ok: false, error: "nein" }, made = null;
  const f = new NewGroupForm({ host: host(), getState: () => w, request: async (op, a) => { calls.push([op, a]); return answer; }, onCreated: (id) => { made = id; } });
  f.open(); assert.equal(f.body.querySelectorAll("input[type=checkbox]").length, 7);
  await f.submit(); assert.match(f.noteEl.textContent, /名字/); f.name.value = "Prices"; await f.submit(); assert.match(f.noteEl.textContent, /两个/); assert.deepEqual(calls, []);
  const box = (a) => f.body.querySelector(`input[value="${a}"]`); for (const a of ["b-lead", "b-test"]) { box(a).checked = true; box(a).dispatchEvent(new dom.window.Event("change", { bubbles: true })); }
  f.update(); assert.equal(box("b-lead").checked, true, "a change of the world keeps the choice");
  await f.submit(); assert.deepEqual(calls, [["group_new", { name: "Prices", members: ["b-lead", "b-test"] }]]); assert.match(f.noteEl.textContent, /nein/); assert.equal(f.isOpen, true); assert.equal(f.name.value, "Prices");
  answer = { ok: true, group: "g9" }; await f.submit(); assert.equal(made, "g9"); assert.equal(f.isOpen, false);
});

test("a new group whose form was closed meanwhile: its result is told, and the next form is left alone", async () => {
  const w = linked(), said = []; let free, made = 0;
  const f = new NewGroupForm({ host: host(), getState: () => w, request: () => new Promise((ok, no) => { free = { ok, no }; }), onCreated: () => { made++; }, toast: (x) => said.push(x) });
  const send = async () => { f.open(); f.name.value = "Prices"; for (const a of ["b-lead", "b-test"]) f.chosen.add(a); const p = f.submit(); await tick(); f.close(); return p; };
  let p = f.submit; p = send(); await tick(); f.open(); f.name.value = "Next"; free.ok({ ok: true }); await p; assert.equal(f.isOpen, true); assert.equal(f.name.value, "Next"); assert.equal(made, 1); f.close();
  p = send(); await tick(); free.ok({ ok: false, error: "nein" }); await p; assert.match(said[0].body, /nein/);
  p = send(); await tick(); free.no(new Error("timeout: group_new")); await p; assert.match(said[1].body, /不确定/);
});

test("no answer is said to be none, not in the words of the program", async () => {
  const lost = async () => { throw new Error("timeout: x"); }, w = linked(); w.closed = [{ id: "orca:old", name: "Old" }]; const said = [];
  const d = new Dock({ host: host(), getState: () => w, getFloor: () => null, request: lost, actions: { settings() {}, toast: (x) => said.push(x) } }); d.toggleList(true); d.list.querySelector("[data-act=reopen]").click(); await tick(); assert.match(said[0].body, /不确定/);
  const s = new SourceSettings({ getState: () => w, request: lost }); s.sync(); s.linkBtn.click(); await tick();
  assert.equal(s.linkSaid.closest("[hidden]"), null, "a failed disconnect is seen"); assert.match(s.linkSaid.textContent, /不确定/);
});

test("the link in Settings: only with Orca, hidden while typed, gone once taken", async () => {
  let w = demoWorld(); const calls = []; let answer = { ok: false, error: "nein" };
  const s = new SourceSettings({ getState: () => w, request: async (op, a) => { calls.push([op, a]); return answer; } });
  assert.equal(s.linkEl.hidden, true); w = linked("none"); s.sync(); assert.equal(s.linkEl.hidden, false); assert.equal(s.linkForm.hidden, true);
  s.linkBtn.click(); assert.equal(s.linkForm.hidden, false); assert.equal(s.linkInput.type, "password"); assert.match(s.linkForm.textContent, /Local-only link/);
  s.linkInput.value = "orca://x"; s.linkGo.click(); await tick(); assert.deepEqual(calls, [["orca_link", { link: "orca://x" }]]); assert.match(s.linkEl.textContent, /nein/);
  answer = { ok: true }; s.linkInput.value = "orca://y"; s.linkGo.click(); await tick(); assert.equal(s.linkInput.value, ""); assert.equal(s.linkForm.hidden, true);
  w = linked("ok"); s.sync(); assert.match(s.linkEl.textContent, /已连接/); s.linkBtn.click(); await tick(); assert.equal(calls.at(-1)[0], "orca_unlink");
  w = linked("broken"); s.sync(); assert.match(s.linkEl.textContent, /重新连接/);
});
