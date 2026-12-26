// The border between the office and an imported theme's frame: what may go in, and what is believed of what comes out.
import test from "node:test";
import assert from "node:assert/strict";
import { forFrame, fromFrame, knownOf } from "../renderer/frame/protocol.js";
import { fakeWorld, fakeUsage } from "../renderer/fakeworld.js";
import { plan, floorWorld, terminalMembers } from "../renderer/layout.js";

const w = { ...fakeWorld("demo"), usage: fakeUsage("3"), weather: { kind: "rain", fog: "light", place: "SECRETplace", source: "city" } };
/** Every text of the world marked, but the ids that tie it together. */
const KEEP = new Set(["id", "address", "room", "parent", "machine", "kind", "state", "status", "area", "version", "icon", "embedded", "span", "fog", "model", "code", "app"]);
const marked = (v, k = "", path = "") => (Array.isArray(v) ? v.map((x) => marked(x, k, path)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([a, x]) => [a, marked(x, a, `${path}.${a}`)])) : typeof v === "string" && !KEEP.has(k) ? `SECRET${path}.${k}:${v}` : v);

test("into the frame: spaces, machines, mods by name; of an agent only address, space, kind and state", () => {
  const m = marked({ ...w, token: "tok", conversations: { t1: [{ text: "hello" }] }, people: w.people.map((p) => ({ ...p, summary: "s", sessionId: "q", cwd: "/Users/x" })) }), f = forFrame(m), left = [];
  const walk = (v, path) => { if (typeof v === "string") { if (v.includes("SECRET")) left.push(path); } else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${path}.${Array.isArray(v) ? "#" : k}`); }; walk(f, "");
  assert.deepEqual([...new Set(left)].sort(), [".machines.#.name", ".mods.#.name", ".rooms.#.name", ".usage.#.name"]);
  assert.deepEqual(Object.keys(f).sort(), ["machines", "mods", "people", "rooms", "secretary", "shells", "usage", "weather"]);
  for (const p of f.people) assert.deepEqual(Object.keys(p).sort(), ["address", "kind", "parent", "room", "state"]); for (const r of f.rooms) assert.ok(!("folder" in r));
  assert.deepEqual(f.weather, { kind: "rain", fog: "light" }); assert.deepEqual(Object.keys(f.secretary).sort(), ["attention", "state"]);
});
test("a space without a name is called by its folder's last part, the folder itself stays out", () => {
  const f = forFrame({ rooms: [{ id: "r", machine: null, name: "", folder: "/Users/me/private/app" }] }); assert.equal(f.rooms[0].name, "app"); assert.ok(!JSON.stringify(f).includes("private"));
});
test("the floor plan is the same from what the frame gets", async () => {
  const { THEMES } = await import("../renderer/themes/index.js"), at = (x) => { const f = floorWorld(x, null); return plan(f.rooms, [...f.people, ...terminalMembers(f.terminals)], null, { theme: THEMES.ship }); };
  const a = at(w), b = at(forFrame(w)); assert.deepEqual(b.seats, a.seats); assert.deepEqual(b.zones, a.zones);
});
test("odd worlds do no harm", () => { for (const x of [null, {}, { rooms: null, people: [null, 7], mods: [{}], usage: "x", weather: 3 }]) assert.ok(forFrame(x)); });

const known = knownOf(w), P = w.people[0].address, R = w.rooms[0].id, m16 = () => Float32Array.from({ length: 16 }, (_, i) => i);
const state = (over = {}) => ({ k: "state", proj: m16(), world: m16(), heads: [{ address: P, x: 1, y: 2, z: 3 }], secretary: null, recs: { [P]: { x: 1, y: 0, z: 3, zone: R } }, ...over });
test("out of the frame: a state is copied, and only known people are in it", () => {
  const s = state({ heads: [{ address: P, x: 1, y: 2, z: 3, evil: 1 }, { address: "stranger", x: 0, y: 0, z: 0 }], recs: { [P]: { x: 1, y: 0, z: 3, zone: R, name: "x" }, stranger: { x: 0, y: 0, z: 0, zone: R } }, extra: "x" }), o = fromFrame(s, known);
  assert.deepEqual(o.heads, [{ address: P, x: 1, y: 2, z: 3 }]); assert.deepEqual(o.recs, { [P]: { x: 1, y: 0, z: 3, zone: R } }); assert.ok(!("extra" in o)); assert.notEqual(o.proj, s.proj);
});
test("out of the frame: what does not fit is dropped whole", () => {
  for (const bad of [null, 7, "x", {}, { k: "send", address: P, text: "rm" }, { k: "__proto__" }, state({ proj: m16().fill(NaN) }), state({ world: new Float32Array(15) }), state({ proj: Array(16).fill(1e30) }), state({ heads: "x" }), state({ heads: Array(501).fill({ address: P, x: 0, y: 0, z: 0 }) }), state({ heads: [{ address: P, x: Infinity, y: 0, z: 0 }] }),
    { k: "click", type: "person", address: "stranger" }, { k: "click", type: "hire", address: P }, { k: "click", type: "sign", room: R, x: NaN, y: 1 }, { k: "click", type: "sign", room: "no", x: 1, y: 1 }, { k: "click", type: "thing", thing: "mod:unknown", x: 1, y: 1 }, { k: "area", id: "unknown", error: "x" }, { k: "failed" }]) assert.equal(fromFrame(bad, known), null, JSON.stringify(bad)?.slice(0, 90));
});
test("out of the frame: clicks, model results, plans and failures, in the office's own words", () => {
  assert.deepEqual(fromFrame({ k: "click", type: "person", address: P, name: "Forged" }, known), { k: "click", type: "person", address: P }); assert.deepEqual(fromFrame({ k: "click", type: "person", address: "secretary" }, known), { k: "click", type: "person", address: "secretary" });
  assert.deepEqual(fromFrame({ k: "click", type: "sign", room: R, x: 5, y: 6 }, known), { k: "click", type: "sign", room: R, x: 5, y: 6 }); for (const thing of ["reception", "mod:hello-fax"]) assert.equal(fromFrame({ k: "click", type: "thing", thing, x: 1, y: 1 }, known).thing, thing);
  assert.deepEqual(fromFrame({ k: "area", id: "hello-fax", fits: ["near", "roof"] }, known), { k: "area", id: "hello-fax", fits: ["near"] }); assert.equal(fromFrame({ k: "area", id: "hello-fax", error: "x\u202ey".repeat(200) }, known).error.length, 200);
  const d = { machine: null, center: { x: 0, z: 0 }, page: 0, pages: 1, seats: { [P]: { pos: [1, 2] }, stranger: { pos: [1, 2] } }, zones: { [R]: { rect: { x0: 0, x1: 1, z0: 0, z1: 1 }, color: 0xff00ff } }, modSlots: { near: { plot: { x0: 0, x1: 1, z0: 0, z1: 1 } }, meeting: { plot: { x0: 0, x1: 1, z0: 0, z1: 1 } } } };
  assert.deepEqual(fromFrame({ k: "plan", gen: 2, plan: d }, known).plan, { ...d, seats: { [P]: { pos: [1, 2] } } }); assert.deepEqual(fromFrame({ k: "plan", gen: 0, plan: null, machine: null }, known), { k: "plan", gen: 0, plan: null });
  for (const bad of [{ ...d, pages: 1e9 }, { ...d, page: 2 }, { ...d, center: null }, { ...d, machine: "elsewhere" }, { ...d, modSlots: {} }]) assert.equal(fromFrame({ k: "plan", gen: 1, plan: bad }, known), null);
  assert.deepEqual(fromFrame({ k: "ready", meta: { slotNames: { near: { zh: "近", en: "Near\n" }, meeting: { zh: "会", en: "M" } }, weatherHint: { zh: "天", en: "W" }, look: 1 } }, known).meta, { slotNames: { near: { zh: "近", en: "Near" }, meeting: { zh: "会", en: "M" } }, weatherHint: { zh: "天", en: "W" } });
  assert.equal(fromFrame({ k: "failed", why: "e".repeat(999) }, known).why.length, 300); assert.deepEqual(fromFrame({ k: "pong", n: 4 }, known), { k: "pong", n: 4 }); for (const k of ["key", "press"]) assert.equal(fromFrame({ k, key: "a", x: 1, y: 1, button: 0 }, known), null, "the page gets presses and keys itself");
  for (const [cursor, is] of [["grab", "grab"], ["pointer", "pointer"], ["", ""], ["url(https://x/y), auto", null]]) assert.equal(fromFrame({ k: "cursor", cursor }, known)?.cursor ?? null, is);
});
