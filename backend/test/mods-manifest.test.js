import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readManifest, scanMods } from "../src/mods/manifest.js";

const GOOD = {
  id: "hello-fax", name: "Hello Fax", version: "0.1.0", main: "main.js", panel: "panel/index.html", icon: "icon.svg",
  area: {
    model: "area.glb", entry: "Fax", glass: true,
    states: { idle: { clip: "idle" }, unread: { enter: "print", then: "waiting" } },
    events: { newMessage: { play: "print", then: "waiting" } },
    bindings: [{ show: ["Paper1", "Paper2"], count: "unread" }],
  },
};
const root = () => mkdtempSync(join(tmpdir(), "mods-"));
const put = (base, id, manifest, { icon = "icon.svg" } = {}) => {
  const dir = join(base, id); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "mod.json"), typeof manifest === "string" ? manifest : JSON.stringify(manifest));
  if (icon) writeFileSync(join(dir, icon), "<svg/>");
  return dir;
};
const withArea = (patch) => ({ ...GOOD, area: { ...GOOD.area, ...patch } });

test("valid manifest -> mod with defaults (glass true, events {}, bindings [])", async () => {
  const base = root(); const dir = put(base, "hello-fax", GOOD);
  const r = await readManifest(dir);
  assert.equal(r.ok, true);
  assert.deepEqual(r.mod, { ...GOOD, faces: null, dir });
  const min = { id: "tiny", name: "Tiny", version: "1", icon: "icon.png", area: { model: "a.glb", entry: "E", states: { idle: {} } } };
  const d2 = put(base, "tiny", min, { icon: "icon.png" });
  const m = (await readManifest(d2)).mod;
  assert.equal(m.main, null); assert.equal(m.panel, null);
  assert.equal(m.area.glass, true); assert.deepEqual(m.area.events, {}); assert.deepEqual(m.area.bindings, []);
  const d3 = put(base, "noarea", { id: "noarea", name: "N", version: "1" }, { icon: "icon.png" });
  const n = (await readManifest(d3)).mod;
  assert.equal(n.area, null); assert.equal(n.icon, "icon.png");
});

test("id must match the folder and the id pattern", async () => {
  const base = root();
  let r = await readManifest(put(base, "other", GOOD));
  assert.equal(r.ok, false); assert.equal(r.id, "other"); assert.match(r.reason, /id/);
  r = await readManifest(put(base, "Bad_Id", { ...GOOD, id: "Bad_Id" }));
  assert.equal(r.ok, false); assert.equal(r.id, "Bad_Id");
  r = await readManifest(put(base, "x".repeat(41), { ...GOOD, id: "x".repeat(41) }));
  assert.equal(r.ok, false);
});

test("paths must stay inside the folder (../x, /abs -> invalid)", async () => {
  const base = root();
  for (const [k, v] of [["main", "../x.js"], ["main", "/abs.js"], ["panel", "a/../../p.html"], ["icon", "../icon.svg"]]) {
    const r = await readManifest(put(base, "hello-fax", { ...GOOD, [k]: v }));
    assert.equal(r.ok, false, `${k}=${v}`); assert.match(r.reason, new RegExp(k));
  }
  const r = await readManifest(put(base, "hello-fax", withArea({ model: "../m.glb" })));
  assert.equal(r.ok, false); assert.match(r.reason, /area\.model/);
});

test("icon must exist and end in .png or .svg", async () => {
  const base = root();
  let r = await readManifest(put(base, "hello-fax", GOOD, { icon: null }));
  assert.equal(r.ok, false); assert.match(r.reason, /icon/);
  r = await readManifest(put(base, "hello-fax", { ...GOOD, icon: "icon.jpg" }, { icon: "icon.jpg" }));
  assert.equal(r.ok, false); assert.match(r.reason, /icon/);
});

test("area needs entry and an idle state", async () => {
  const base = root();
  for (const patch of [{ entry: undefined }, { entry: "" }, { states: { unread: {} } }, { states: undefined }, { model: undefined }]) {
    const r = await readManifest(put(base, "hello-fax", withArea(patch)));
    assert.equal(r.ok, false, JSON.stringify(patch)); assert.match(r.reason, /area/);
  }
});

test("a state's clip/enter/then and an event's play/then are strings", async () => {
  const base = root();
  for (const patch of [
    { states: { idle: { clip: 1 } } }, { states: { idle: {}, u: { enter: true } } }, { states: { idle: {}, u: { then: [] } } },
    { events: { e: { play: 3 } } }, { events: { e: { then: {} } } }, { events: { e: "print" } },
  ]) {
    const r = await readManifest(put(base, "hello-fax", withArea(patch)));
    assert.equal(r.ok, false, JSON.stringify(patch)); assert.match(r.reason, /area/);
  }
});

test("binding = { show: string[] <= 20, count: \"unread\" }", async () => {
  const base = root();
  const bad = [
    [{ show: "P", count: "unread" }], [{ show: [1], count: "unread" }], [{ show: ["P"], count: "read" }],
    [{ show: Array.from({ length: 21 }, (_, i) => "P" + i), count: "unread" }], "x",
  ];
  for (const bindings of bad) {
    const r = await readManifest(put(base, "hello-fax", withArea({ bindings })));
    assert.equal(r.ok, false, JSON.stringify(bindings)); assert.match(r.reason, /binding/);
  }
  const ok = await readManifest(put(base, "hello-fax", withArea({ bindings: [{ show: Array.from({ length: 20 }, (_, i) => "P" + i), count: "unread" }] })));
  assert.equal(ok.ok, true);
});

test("unparseable mod.json -> invalid with the parse message; missing file too", async () => {
  const base = root();
  const r = await readManifest(put(base, "broken", "{ nope"));
  assert.equal(r.ok, false); assert.equal(r.id, "broken"); assert.match(r.reason, /mod\.json/); assert.match(r.reason, /JSON|position|token/i);
  const empty = join(base, "empty"); mkdirSync(empty);
  const e = await readManifest(empty);
  assert.equal(e.ok, false); assert.match(e.reason, /mod\.json/);
  const a = await readManifest(put(base, "arr", "[]"));
  assert.equal(a.ok, false);
});

test("scanMods skips files, reads every folder, returns [] for a missing dir, sorted by id", async () => {
  const base = root();
  assert.deepEqual(await scanMods(join(base, "none")), []);
  put(base, "zeta", { id: "zeta", name: "Z", version: "1" }, { icon: "icon.png" });
  put(base, "alpha", { id: "alpha", name: "A", version: "1" }, { icon: "icon.png" });
  put(base, "bad", "{");
  writeFileSync(join(base, "readme.txt"), "hi");
  const list = await scanMods(base);
  assert.deepEqual(list.map((r) => [r.ok, r.ok ? r.mod.id : r.id]), [[true, "alpha"], [false, "bad"], [true, "zeta"]]);
});

test("the hello-fax sample (examples/mods/hello-fax) has a valid manifest, and the files it names exist", async () => {
  const dir = fileURLToPath(new URL("../../examples/mods/hello-fax", import.meta.url));
  const r = await readManifest(dir);
  assert.equal(r.ok, true, r.reason);
  const m = r.mod;
  assert.deepEqual([m.id, m.main, m.panel, m.icon], ["hello-fax", "main.mjs", "panel/index.html", "icon.svg"]);
  assert.equal(m.area.model, "area.glb");
  assert.equal(m.area.entry, "Fax");
  assert.deepEqual(m.area.states, { idle: { clip: "idle" }, unread: { enter: "print", then: "waiting" } });
  assert.deepEqual(m.area.events, { newMessage: { play: "print", then: "waiting" } });
  assert.deepEqual(m.area.bindings, [{ show: ["Paper1", "Paper2", "Paper3", "Paper4", "Paper5"], count: "unread" }]);
  for (const f of [m.main, m.panel, m.icon, m.area.model, "panel/panel.js", "panel/panel.css"]) assert.ok(existsSync(join(dir, f)), f);
});

test("an event's play may name clips by count: \"arrive{count}\"; nothing else may use a placeholder", async () => {
  const base = root();
  const ok = await readManifest(put(base, "hello-fax", withArea({ events: { newMessage: { play: "arrive{count}", then: "waiting" } } })));
  assert.equal(ok.ok, true, ok.reason);
  assert.equal(ok.mod.area.events.newMessage.play, "arrive{count}");
  for (const patch of [
    { events: { e: { play: "arrive{n}" } } }, { events: { e: { play: "a{count}{count}" } } },
    { events: { e: { play: "print", then: "wait{count}" } } },
    { states: { idle: { clip: "idle{count}" } } }, { states: { idle: {}, u: { enter: "p{count}" } } },
  ]) {
    const r = await readManifest(put(root(), "hello-fax", withArea(patch)));
    assert.equal(r.ok, false, JSON.stringify(patch)); assert.match(r.reason, /\{count\}/);
  }
});

test("faces: a list of 2-6 unique ids beside panel; anything else is invalid", async () => {
  const base = root();
  const ok = await readManifest(put(base, "hello-fax", { ...GOOD, faces: ["chat", "list"] }));
  assert.equal(ok.ok, true); assert.deepEqual(ok.mod.faces, ["chat", "list"]);
  assert.equal((await readManifest(put(root(), "hello-fax", GOOD))).mod.faces, null);
  for (const faces of [["one"], ["a", "b", "c", "d", "e", "f", "g"], ["a", "a"], ["Chat", "x"], ["a", 3], "chat"]) {
    const r = await readManifest(put(root(), "hello-fax", { ...GOOD, faces }));
    assert.equal(r.ok, false, JSON.stringify(faces)); assert.match(r.reason, /faces/);
  }
  const { panel, ...noPanel } = GOOD;
  const r = await readManifest(put(root(), "hello-fax", { ...noPanel, faces: ["a", "b"] }));
  assert.equal(r.ok, false); assert.match(r.reason, /faces needs panel/);
});
