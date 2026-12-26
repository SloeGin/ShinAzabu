// Which theme the office opens with, and one reload when the saved language or theme is not the one on screen.
import test from "node:test";
import assert from "node:assert/strict";
import { themeId, savedTheme, saveTheme, syncChoices, THEME_KEY } from "../renderer/theme-choice.js";

const themes = { azabu: {}, ship: {} };
const memory = (o = {}) => { const m = new Map(Object.entries(o)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m }; };
const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };

test("the flag wins over the saved theme; the tour is always in azabu; anything unknown is azabu", () => {
  const id = (o) => themeId({ themes, ...o });
  assert.equal(id({}), "azabu"); assert.equal(id({ saved: "ship" }), "ship"); assert.equal(id({ saved: "ship", override: "azabu" }), "azabu"); assert.equal(id({ override: "ship", world: "demo" }), "ship");
  assert.equal(id({ saved: "ship", override: "ship", world: "welcome" }), "azabu");
  for (const bad of [null, undefined, 7, "", "gone", "toString", "__proto__", {}]) assert.equal(id({ saved: bad }), "azabu", String(bad));
  assert.equal(id({ saved: "ship", override: "gone" }), "ship", "an unknown flag is ignored");
});
test("the copy for the next start; blocked storage is not an error", () => {
  const s = memory(); assert.equal(savedTheme(s), null); saveTheme("ship", s); assert.equal(s.m.get(THEME_KEY), "ship"); assert.equal(savedTheme(s), "ship");
  saveTheme("ship", blocked); assert.equal(savedTheme(blocked), null); assert.equal(savedTheme(undefined), null);
});

/** One start of the page: what the config says against what is on screen. */
async function start({ config, shown = { language: "en", theme: "azabu" }, session = memory(), fixed = false }) {
  const saved = {}; let reloads = 0;
  await syncChoices({ config: async () => config, shown, fixed, themes, session, save: (k, v) => { saved[k] = v; }, reload: () => { reloads++; } });
  return { saved, reloads, session };
}
test("the config's language and theme are adopted with one reload", async () => {
  assert.deepEqual((({ saved, reloads }) => ({ saved, reloads }))(await start({ config: { language: "zh", theme: "ship" } })), { saved: { language: "zh", theme: "ship" }, reloads: 1 });
  assert.equal((await start({ config: { theme: "ship" } })).reloads, 1); assert.equal((await start({ config: { language: "en", theme: "azabu" } })).reloads, 0); assert.equal((await start({ config: {} })).reloads, 0);
});
test("a config that cannot be adopted never reloads twice", async () => {
  for (const theme of [7, "gone", null]) assert.equal((await start({ config: { theme } })).reloads, 0, String(theme));
  const session = memory(), config = { theme: "ship" };       // the copy could not be kept: the next start shows azabu again
  assert.equal((await start({ config, session })).reloads, 1); assert.equal((await start({ config, session })).reloads, 0);
  assert.equal((await start({ config, session: blocked })).reloads, 0, "without a guard it does not start");
});
test("--theme is left alone", async () => { assert.equal((await start({ config: { theme: "ship" }, fixed: true })).reloads, 0); });
test("no answer from the backend: an error for the caller, nothing saved", async () => {
  await assert.rejects(syncChoices({ config: async () => { throw new Error("down"); }, shown: { language: "en", theme: "azabu" }, themes, session: memory(), save: () => assert.fail(), reload: () => assert.fail() }), /down/);
});

test("every scene option main.js sends (--theme among them) gets through the preload's list", async () => {
  const { readFile } = await import("node:fs/promises"), read = (f) => readFile(new URL(`../${f}`, import.meta.url), "utf8");
  const main = await read("main.js"), list = /for \(const k of (\[[^\]]+\])/.exec(await read("preload.cjs"))[1], passes = JSON.parse(list);
  const block = main.slice(main.indexOf("let sceneOverrides"), main.indexOf("].filter((")), sent = [...block.matchAll(/^\s*\["(\w+)",/gm)].map((m) => m[1]);
  assert.ok(sent.includes("theme") && sent.length > 15); assert.deepEqual(sent.filter((k) => !passes.includes(k)), []);
});

test("an imported theme in the config is wanted once, and not brought back after main refused it", async () => {
  const run = async (shownTheme, refused, session = new Map()) => { const saved = []; let reloads = 0; await syncChoices({ config: async () => ({ language: "en", theme: "bamboo" }), shown: { language: "en", theme: shownTheme }, themes: { azabu: 1, ship: 1 }, imported: (id) => id !== refused, session: { getItem: (k) => session.get(k) ?? null, setItem: (k, v) => session.set(k, v) }, save: (k, v) => saved.push([k, v]), reload: () => reloads++ }); return [saved, reloads]; };
  assert.deepEqual(await run("bamboo", null), [[], 0], "on screen already"); assert.deepEqual(await run("azabu", "bamboo"), [[], 0], "refused: the office's own stays, the choice is kept");
  const session = new Map(); assert.deepEqual(await run("azabu", null, session), [[["theme", "bamboo"]], 1]); assert.deepEqual(await run("azabu", null, session), [[], 0], "no loop");
});
