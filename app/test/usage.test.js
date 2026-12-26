import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { usageFeed, tone, TONES, drawIcon } from "../renderer/scene/usage.js";
import { fakeUsage } from "../renderer/fakeworld.js";
import { USAGE_NAMES } from "../renderer/worldname.js";
import { launchError } from "../mode.js";

const entry = (app, left = 50, more = {}) => ({ app, name: app, code: app.slice(0, 4).toUpperCase(), icon: app, windows: [{ span: "5H", left, timeLeft: null, resetsAt: null }], at: 1, stale: false, ...more });
const shell = () => { const got = []; return { got, setUsage: (l) => got.push(l) }; };
const settle = () => new Promise((r) => setTimeout(r, 0));

test("a tone for how much is left", () => {
  assert.deepEqual([100, 50, 49, 20, 19, 0].map((n) => tone(n, false)), ["good", "good", "low", "low", "out", "out"]);
  assert.equal(tone(100, true), "stale");
  for (const k of ["good", "low", "out", "stale"]) assert.match(TONES[k], /^#[0-9a-f]{6}$/);
});

test("the shell hears of a change once, and again when an icon has come", async () => {
  const s = shell(), done = {}, asked = [];
  const feed = usageFeed({ shell: () => s, loadIcon: (url) => { asked.push(url); return new Promise((r) => { done[url] = r; }); } });
  feed.set([entry("claude")]);
  assert.deepEqual(s.got.at(-1), [{ app: "claude", name: "claude", code: "CLAU", icon: null, windows: [{ span: "5H", left: 50, timeLeft: null, resetsAt: null }], stale: false }]);
  feed.set([entry("claude", 50, { at: 2 })]); assert.equal(s.got.length, 1, "read again, the same");
  const img = { naturalWidth: 1 }; assert.match(asked[0], /assets\/agents\/claude\.svg$/); done[asked[0]](img); await settle();
  assert.equal(s.got.length, 2); assert.equal(s.got[1][0].icon, img);
  feed.set([entry("claude", 49)]); assert.equal(s.got.length, 3); assert.equal(asked.length, 1, "an icon is loaded once");
  feed.set([]); feed.set(null); feed.set(undefined); assert.equal(s.got.length, 4); assert.deepEqual(s.got[3], []);
});

test("a new shell hears what stands; one that shows no usage is left alone; a missing icon stays null", async () => {
  let now = {}; const feed = usageFeed({ shell: () => now, loadIcon: async () => null });
  feed.set([entry("codex")]); await settle();
  const s = shell(); now = s; feed.built(s); assert.equal(s.got[0][0].icon, null); assert.equal(s.got.length, 1);
  feed.built({});
});

test("without an icon its first letter is drawn", () => {
  const calls = [], k = new Proxy({}, { get: (t, n) => t[n] ?? ((...a) => calls.push([n, ...a])), set: (t, n, v) => { t[n] = v; return true; } });
  drawIcon(k, null, "Claude", 10, 10, 20); assert.ok(calls.some((c) => c[0] === "fillText" && c[1] === "C"));
  const img = { naturalWidth: 20, naturalHeight: 10 }; drawIcon(k, img, "Claude", 10, 10, 20); assert.deepEqual(calls.at(-1), ["drawImage", img, 0, 5, 20, 10]);
});

test("--usage: made-up subscriptions, for a fake world only", () => {
  assert.deepEqual(USAGE_NAMES, ["0", "1", "3", "low", "stale"]);
  assert.deepEqual(USAGE_NAMES.map((n) => fakeUsage(n).length), [0, 1, 3, 3, 3]);
  assert.ok(fakeUsage("3").some((e) => e.windows.length === 1 && e.windows[0].span === "MO"));
  assert.ok(fakeUsage("low")[0].windows[0].left < 20); assert.ok(fakeUsage("stale").every((e) => e.stale));
  for (const usage of USAGE_NAMES) assert.equal(launchError({ world: "demo", usage }), null);
  assert.match(launchError({ world: "demo", usage: "2" }), /--usage 2.*0, 1, 3, low, stale/); assert.match(launchError({ world: "demo", usage: "" }), /--usage/);
  assert.match(launchError({ usage: "3" }), /--usage.*fake world/);
});

test("every option main.js hands to the page gets past the preload's list", async () => {
  const { readFile } = await import("node:fs/promises"), read = (f) => readFile(new URL(`../${f}`, import.meta.url), "utf8");
  const main = await read("main.js"), list = main.slice(main.indexOf("let sceneOverrides = Object.fromEntries(["), main.indexOf("].filter(([, v])"));
  const sent = [...list.matchAll(/^ {2}\["(\w+)", /gm)].map((m) => m[1]), let_ = [.../for \(const k of \[([^\]]*)\]/.exec(await read("preload.cjs"))[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  assert.ok(sent.length > 20); assert.deepEqual(sent.filter((k) => !let_.includes(k)), []);
});
