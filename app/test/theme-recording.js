// Records what today's office is, as plain JSON: the plans of a set of worlds, the walking data on them, and every object
// of the built scene. theme-unchanged.test.js compares it with fixtures/theme/*.json, written before the theme interface.
//
// How to read the values is all in TODAY below: when a value moves to another place in the code, only its reader changes.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { plan, takeOver, floorWorld, terminalMembers, RETIRE } from "./with-azabu.js";
import { walkGrid, waitingSpots, idleSpots, findPath } from "../renderer/walk.js";
import { THEMES } from "../renderer/themes/index.js";
import { demoWorld, busyWorld } from "../renderer/fakeworld.js";

const NOW = 1_800_000_000_000;
const PLAN_KEYS = ["floor", "center", "page", "pages", "entrance", "zoneRects", "hub", "pod", "order", "zones", "seats", "overflow", "gen", "retired"];
const ZONE_KEYS = ["id", "name", "machine", "online", "color", "rug", "chair", "palette", "rect", "lane", "axis", "u", "origin", "ry", "len", "across", "cols", "desks", "sign", "deskList"];
const DESK_KEYS = ["slot", "col", "row", "pos", "facing", "chair", "occupant"];
const SEAT_KEYS = ["zone", "slot", "pos", "facing", "chair", "desk", "approach", "color"];
const pickKeys = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));
const mapValues = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));

const TODAY = {
  plan: (rooms, people, prev, opts) => plan(rooms, people, prev, opts),
  takeOver,
  // Written out in the order the recording was made in (large worlds are kept as a hash of their JSON). The place a theme
  // remembers is in `own` now; a desk's and seat's seatY, stand and a desk's approach came with the interface (people tests).
  planJson: (p) => ({
    ...pickKeys(p, PLAN_KEYS),
    zones: mapValues(p.zones, (z) => ({ ...pickKeys(z, ZONE_KEYS), deskList: z.deskList.map((d) => pickKeys(d, DESK_KEYS)) })),
    seats: mapValues(p.seats, (x) => pickKeys(x, SEAT_KEYS)),
    retired: { rooms: mapValues(p.retired.rooms, ({ own, desks, t, gen }) => ({ ...pickKeys(own, ["lane", "u", "len"]), desks, floor: own.floor, t, gen })), seats: p.retired.seats },
  }),
  walk(p) {
    const g = walkGrid(p);
    const { seatY, ...secretary } = p.secretary;
    return { g, obstacles: p.obstacles, doors: p.doors, waiting: waitingSpots(p, 12, g), idle: idleSpots(p, g), secretary };
  },
  async scene(ctx, p) {
    const { azabu } = THEMES, shell = azabu.buildShell(ctx, p, { detail: 3 });
    return { shell, desks: azabu.buildDesks(ctx, p, { detail: 3 }), setSlot: (which, spec) => shell.setModSlot(which, spec) };
  },
};

// ---------------------------------------------------------------- worlds
const rooms = (n) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, machine: null, name: `space-${i}`, online: true }));
const STATES = ["working", "idle", "blocked", "done"];
function people(counts, parents = false) {
  const out = []; let k = 0;
  counts.forEach((c, i) => { for (let j = 0; j < c; j++) { out.push({ address: `t${i}-${j}`, room: `r${i}`, state: STATES[k++ % 4], parent: parents && j ? `t${i}-${j >> 1}` : null }); } });
  return out;
}
const step = (n, counts, opts = {}, extra = {}) => ({ rooms: rooms(n), people: people(counts), opts: { now: NOW, ...opts }, ...extra });
const each = (n, c) => step(n, Array(n).fill(c));
const local = (w) => { const f = floorWorld(w, null); return { rooms: f.rooms, people: [...f.people, ...terminalMembers(f.terminals)], opts: { now: NOW } }; };
const without = (s, id, at) => ({ rooms: s.rooms.filter((r) => r.id !== id), people: s.people.filter((p) => p.room !== id), opts: { now: at } });

export function worlds() {
  const five = step(5, [3, 2, 4, 1, 2]), later = (ms) => ({ ...five, opts: { now: NOW + ms } });
  return [
    { name: "empty", steps: [step(0, [])] },
    { name: "one", steps: [step(1, [1])] },
    { name: "demo", steps: [local(demoWorld())] },
    { name: "busy", steps: [local(busyWorld())] },
    { name: "grow", steps: Array.from({ length: 12 }, (_, i) => step(i + 1, Array.from({ length: i + 1 }, (_x, j) => 1 + (j * 3) % 5))) },
    { name: "repack", steps: [each(4, 4), each(5, 4)] },
    { name: "tight", steps: [each(46, 2), each(47, 2)] },
    { name: "pages", steps: [each(70, 2), { ...each(70, 2), opts: { now: NOW, page: 1 } }] },
    { name: "return", steps: [five, without(five, "r1", NOW + 1000), later(2000), without(five, "r1", NOW + 3000), later(3000 + RETIRE.ttlMs + 1000)] },
    { name: "takeover", steps: [five, { rooms: [...five.rooms.filter((r) => r.id !== "r2"), { id: "new", machine: null, name: "new", online: true }], people: [...five.people.filter((p) => p.room !== "r2"), { address: "n0", room: "new", state: "idle", parent: null }], opts: { now: NOW + 1000 }, takeOver: [["new", "r2"]] }] },
    { name: "forget", steps: [five, { ...five, people: five.people.filter((p) => p.address !== "t2-1"), opts: { now: NOW + 1000, forget: ["t2-1"] } }, later(2000)] },
    { name: "overflow", steps: [step(1, [60])] },
    { name: "subagents", steps: [{ rooms: rooms(3), people: people([5, 7, 2], true), opts: { now: NOW } }] },
    { name: "floor", steps: [step(2, [2, 3], { minFloor: { w: 24, d: 24 } })] },
  ];
}
/** Every world's plans, step by step (the same input for all three recordings). */
export function plansOf(world) {
  let prev = null;
  return world.steps.map((s) => (prev = TODAY.plan(s.rooms, s.people, s.takeOver ? TODAY.takeOver(prev, s.takeOver) : prev, s.opts)));
}

// ---------------------------------------------------------------- JSON
const round = (v) => (typeof v === "number" ? (Number.isFinite(v) ? Math.round(v * 1000) / 1000 + 0 : String(v)) : Array.isArray(v) ? v.map(round)
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, round(x)])) : v);
const json = (v) => JSON.parse(JSON.stringify(round(v)));
const hash = (v) => createHash("sha256").update(typeof v === "string" ? v : JSON.stringify(v)).digest("hex").slice(0, 16);
/** An object whole for the small worlds, as a hash for the large ones (a fixture stays readable and small). */
const BIG = new Set(["tight", "pages", "grow"]);
const keep = (name, v) => { const j = json(v); return BIG.has(name) ? { hash: hash(j) } : j; };

export const recordPlans = () => Object.fromEntries(worlds().map((w) => [w.name, plansOf(w).map((p) => keep(w.name, TODAY.planJson(p)))]));

export const recordWalk = () => Object.fromEntries(worlds().map((w) => [w.name, plansOf(w).map((p) => {
  const { g, ...places } = TODAY.walk(p);
  const paths = Object.fromEntries(Object.entries(p.seats).map(([a, s]) => [a, findPath(g, places.doors[0].outside, s.pos)]));
  return keep(w.name, { grid: { nx: g.nx, nz: g.nz, blocked: hash([...g.blocked].join("")) }, ...places, paths: hash(json(paths)) });
})]));

// ---------------------------------------------------------------- the scene
async function three() {
  if (!globalThis.THREE) {
    const code = await readFile(new URL("../renderer/vendor/three/three.min.js", import.meta.url), "utf8");
    new Function("window", "self", code + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
  }
  if (!globalThis.document) {
    const grad = { addColorStop() {} };
    const ctx = new Proxy({}, {
      get: (t, k) => (k in t ? t[k] : k === "createLinearGradient" || k === "createRadialGradient" ? () => grad : k === "measureText" ? (s) => ({ width: String(s).length * 30 }) : () => {}),
      set: (t, k, v) => { t[k] = v; return true; },
    });
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  }
  return globalThis.THREE;
}
const material = (m) => (Array.isArray(m) ? m.map(material).join("+") : m ? [m.type, m.color?.getHexString() ?? "", m.emissive?.getHexString() ?? "", round(m.opacity), m.transparent ? "t" : "", m.map ? "map" : "", m.side, m.visible ? "" : "hidden"].join(",") : "");
const attr = (a) => (a ? hash(Array.from(a.array, (v) => Math.round(v * 1000)).join()) : "");
/** One line per object: name, type, world matrix, geometry, material, instances, light. */
function lines(scene) {
  const out = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => out.push([o.name, o.type, o.visible ? "" : "hidden", o.matrixWorld.elements.map(round).join(","), o.geometry ? `${o.geometry.type}:${o.geometry.attributes.position?.count}:${attr(o.geometry.attributes.position)}` : "",
    material(o.material), o.isInstancedMesh ? `${o.count}:${attr(o.instanceMatrix)}:${attr(o.instanceColor)}` : "", o.isLight ? `${o.color.getHexString()}:${round(o.intensity)}:${round(o.distance ?? 0)}` : "", o.renderOrder,
    `${o.castShadow ? "c" : ""}${o.receiveShadow ? "r" : ""}`].join("|")));
  return out;
}
const SCENES = [["empty"], ["demo"], ["busy"], ["tight"], ["demo", "near"], ["demo", "meeting"]];
export async function recordScene() {
  const T = await three(), out = {};
  const { LightRegistry, Fader } = await import("../renderer/scene/style.js");
  for (const [name, slot] of SCENES) {
    const w = worlds().find((x) => x.name === name), p = plansOf(w).at(-1);
    const ctx = { scene: new T.Scene(), lights: new LightRegistry(), fader: new Fader(), weather: { name: "day", roofs: [] }, now: () => new Date(2026, 11, 4, 12, 0) };
    const { shell, desks, setSlot } = await TODAY.scene(ctx, p);
    desks.setState(p, w.steps.at(-1).people);
    if (slot) setSlot(slot, { glass: false });
    const built = lines(ctx.scene);
    shell.update(0.1, 0.1); desks.update(0.1, 0.1);
    const counts = { objects: built.length, lights: ctx.lights.lamps.length ?? ctx.lights.lamps.size, faderMats: ctx.fader.mats.size, faderHide: ctx.fader.hide.size, roofs: ctx.weather.roofs.length };
    // demo keeps one short hash per object, so a difference says which object it is
    out[slot ? `${name}+${slot}` : name] = { ...counts, hash: hash(built), afterUpdate: hash(lines(ctx.scene)),
      ...(name === "demo" && !slot ? { each: built.map((l) => `${l.split("|", 2).join("|")} ${hash(l).slice(0, 8)}`) } : {}) };
    desks.dispose(); shell.dispose();
    out[slot ? `${name}+${slot}` : name].left = ctx.scene.children.length;
  }
  return out;
}
