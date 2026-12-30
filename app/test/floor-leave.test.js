// Leaving a disconnected floor: offered on the floor itself, the tab stays away until the machine is connected again.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { Floors } from "../renderer/floors.js";
import { demoWorld } from "../renderer/fakeworld.js";
import { memoryStorage } from "../renderer/ui/views.js";

const M = "10.0.0.20";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const office = () => ({ people: { selected: null, select() {}, clear() {} }, applyPlan() {} });
const world = (state) => { const w = demoWorld(); return { ...w, machines: w.machines.map((m) => ({ ...m, state })) }; };

async function setup({ storage = memoryStorage(), state = "disconnected", go = true } = {}) {
  const dom = new JSDOM("<nav></nav><div hidden></div>");
  globalThis.document = dom.window.document;
  const host = document.querySelector("nav"), notice = document.querySelector("div");
  const f = new Floors({ office: office(), host, notice, fade: null, storage });
  f.setWorld(world(state));
  if (go) { f.switchTo(M); await wait(600); }
  const tabs = () => [...host.querySelectorAll(".floor-tab .name")].map((e) => e.textContent);
  const button = () => (notice.hidden ? null : notice.querySelector("button"));
  return { f, notice, tabs, button, storage };
}

test("the notice is on a disconnected floor only", async () => {
  const s = await setup();
  assert.match(s.notice.textContent, new RegExp(`${M} 离线`));
  assert.equal(s.button().textContent, "离开楼层");
  s.f.setWorld(world("connected"));
  assert.equal(s.button(), null, "gone once it is connected");
  s.f.setWorld(world("disconnected"));
  s.f.switchTo(null); await wait(600);
  assert.equal(s.button(), null, "never on the local floor");
});

test("leaving goes back to local and takes the tab away until the machine is connected again", async () => {
  const s = await setup();
  s.button().click();
  assert.ok(!s.tabs().includes(M), "tab gone at once");
  assert.equal(s.button(), null);
  await wait(600);
  assert.equal(s.f.current, null);
  s.f.setWorld(world("connecting"));
  assert.ok(!s.tabs().includes(M), "still away while connecting");
  s.f.setWorld(world("connected"));
  assert.ok(s.tabs().includes(M), "back");
  assert.equal(s.f.current, null, "without switching to it");
  s.f.setWorld(world("disconnected"));
  assert.ok(s.tabs().includes(M), "the next disconnect starts afresh");
});

test("a floor that was left stays away after a restart, also past a world that does not list it", async () => {
  const s = await setup();
  s.button().click(); await wait(600);
  const next = await setup({ storage: s.storage, go: false });
  assert.ok(!next.tabs().includes(M));
  next.f.setWorld({ rooms: [], people: [], machines: [] });
  next.f.setWorld(world("disconnected"));
  assert.ok(!next.tabs().includes(M));
});

test("going to a left floor on purpose (inbox, notification) brings its tab back", async () => {
  const s = await setup();
  s.button().click(); await wait(600);
  s.f.switchTo(M); await wait(600);
  assert.equal(s.f.current, M);
  assert.ok(s.tabs().includes(M));
  assert.ok(s.button(), "and it can be left again");
});
