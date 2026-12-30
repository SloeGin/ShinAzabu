// What in Settings needs the person: on the menu, on the tabs and at the top of Settings.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import "./zh.js";
import { Attention, problems } from "../renderer/ui/attention.js";
import { HubSettings } from "../renderer/ui/hub-settings.js";
import { SettingsForm } from "../renderer/ui/settings.js";
import { Dock } from "../renderer/ui/dock.js";

const HUB = (more = {}) => ({ hook: "on", hub: "up", remote: true, file: "/s.json", text: "OURS", wrong: [], ...more });
const REMOTE = (more = {}) => ({ on: true, hub: "up", state: { on: true, broker: "up", why: "", online: true, mode: "sofa", asleep: false }, voice: { on: true }, voiceState: { state: "active", why: "", by: null }, ...more });
const ids = (h, r) => problems(h, r).map((p) => `${p.tab}:${p.id}`);
function page(t) { const dom = new JSDOM("<!doctype html><body></body>"); globalThis.document = dom.window.document; t.after(() => { delete globalThis.document; }); return dom; }

test("only what needs the person counts", () => {
  assert.deepEqual(ids(HUB(), REMOTE()), []); assert.deepEqual(ids(null, null), []);
  assert.deepEqual(ids(HUB({ hook: "off", hub: "off", remote: false }), REMOTE({ on: false })), [], "never switched on");
  assert.deepEqual(ids(HUB({ hub: "stopped" }), { hub: "stopped" }), [], "stopped by hand");
  assert.deepEqual(ids(HUB(), REMOTE({ state: { on: true, broker: "up", online: false } })), [], "a remote that is off is no fault");
  for (const [hook, id] of [["partly", "hook"], ["unreadable", "unreadable"], ["hooks-disabled", "disabled"], ["off", "hook-gone"]]) assert.deepEqual(ids(HUB({ hook }), REMOTE()), [`agent:${id}`]);
  assert.deepEqual(ids(HUB({ hub: "down" }), { hub: "down" }), ["agent:down"]); assert.deepEqual(ids(HUB({ hub: "old" }), null), ["agent:old"]);
  assert.deepEqual(ids(HUB(), REMOTE({ state: { on: true, broker: "down", why: "login" }, voiceState: { state: "waiting", why: "failed", by: null } })), ["remote:broker", "remote:voice"]);
});

test("what may pass by itself is told only when it lasts; the rest at once, and it goes when it is put right", async () => {
  const clock = { t: 0 }, seen = [], x = { hub: HUB({ hub: "down", hook: "partly" }), remote: null };
  const a = new Attention({ now: () => clock.t, connected: () => true, onChange: (l) => seen.push(l.map((p) => p.id)), request: async (op) => { if (op === "remote_status") throw new Error("none"); return x.hub; } });
  await a.look(); assert.deepEqual(seen, [["hook"]]); clock.t = 5000; await a.look(); assert.equal(seen.length, 1); clock.t = 11_000; await a.look(); assert.deepEqual(seen.at(-1), ["hook", "down"]);
  x.hub = HUB(); await a.look(); assert.deepEqual(seen.at(-1), []);
});

test("an outdated hook: which line, what is different, and one button", async (t) => {
  page(t); const s = new HubSettings({ connected: () => true, request: async () => HUB({ hook: "partly", wrong: [{ event: "PermissionRequest", what: "time", from: 130, to: 250 }, { event: "Stop", what: "missing" }, { event: "PreToolUse", what: "more" }] }) });
  document.body.append(s.el); await s.refresh(); clearTimeout(s.timer); const text = s.el.textContent;
  for (const w of [/PermissionRequest.*130 秒.*250 秒/, /Stop.*缺少/, /PreToolUse.*多出/, /\/s\.json/]) assert.match(text, w);
  assert.ok([...s.el.querySelectorAll("button")].some((b) => b.textContent === "更新 hook…"));
});
test("a file that cannot be read, or that turns all hooks off: which file and what to change", async (t) => {
  page(t); for (const [hook, w] of [["unreadable", /\/s\.json.*JSON/], ["hooks-disabled", /\/s\.json.*disableAllHooks/]]) {
    const s = new HubSettings({ connected: () => true, request: async () => HUB({ hook }) }); document.body.append(s.el); await s.refresh(); clearTimeout(s.timer); assert.match(s.el.textContent, w);
  }
});

test("Settings: a mark on the tab, a list above, and a way there", async (t) => {
  page(t); const s = new SettingsForm({ host: document.body, connected: () => true, request: async () => ({}) }), list = problems(HUB({ hook: "partly" }), REMOTE({ state: { on: true, broker: "down", why: "login" } }));
  s.setAttention(list); const marked = () => [...s.tabs].filter(([, b]) => b.querySelector(".attn")).map(([k]) => k); assert.deepEqual(marked(), ["agent", "remote"]);
  const rows = () => [...s.attention.querySelectorAll(".attn-row")]; assert.equal(rows().length, 2); rows()[1].querySelector("button").click(); assert.equal(s.tab, "remote"); assert.deepEqual(marked(), ["agent", "remote"]);
  s.setAttention([]); assert.deepEqual(marked(), []); assert.equal(s.attention.hidden, true); clearTimeout(s.remote.timer); clearTimeout(s.answering.timer);
});
test("the menu: a mark that says how many", (t) => {
  page(t); const d = new Dock({ host: document.body, getState: () => ({}), getFloor: () => null, request: async () => ({}), connected: () => true, zoneColor: () => "#000", actions: {} });
  assert.equal(d.setBtn.querySelector(".attn"), null); d.setAttention(problems(HUB({ hook: "partly" }), REMOTE())); d.update();
  assert.equal(d.setBtn.querySelector(".attn").textContent, "!"); assert.match(d.setBtn.title, /1/); assert.equal(d.setBtn.getAttribute("aria-label"), d.setBtn.title); d.setAttention([]); assert.equal(d.setBtn.querySelector(".attn"), null);
});
test("the way there ends at the part to use, though it is below the edge", async (t) => {
  const dom = page(t), seen = []; dom.window.HTMLElement.prototype.scrollIntoView = function () { seen.push(this.className); };
  const s = new SettingsForm({ host: document.body, connected: () => true, request: async () => HUB({ hook: "partly" }) }); await s.goTo("agent"); assert.deepEqual([s.tab, seen], ["agent", ["set-rows"]]); clearTimeout(s.answering.timer);
});
