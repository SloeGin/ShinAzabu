// What every theme must keep (app/renderer/contracts/theme.d.ts, docs/theme-prompt.md). rulesFor(theme) → [{ name, run }]; run throws
// when the rule is broken. The app's tests (app/test/theme-contract.js) and check.mjs run the same list.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { plan } from "../../app/renderer/layout.js";
import { takeOver } from "../../app/renderer/seating.js";
import { walkGrid, findPath, nearestFree, waitingSpots, idleSpots } from "../../app/renderer/walk.js";
import { MOD_PALETTE } from "../../app/renderer/scene/modarea.js";
import { CAMERA } from "../../app/renderer/scene/camera.js";
import { deriveView, boundsOf } from "../../app/renderer/scene/bounds.js";
import { LightRegistry, Fader, isSharedTexture } from "../../app/renderer/scene/style.js";
import { RENDER } from "../../app/renderer/scene/core.js";
import { coplanar } from "./coplanar.mjs";

const NOW = 1_800_000_000_000, EPS = 1e-6;
const room = (i) => ({ id: `r${i}`, machine: null, name: `space-${i}`, online: true });
const rooms = (n) => Array.from({ length: n }, (_, i) => room(i));
/** 1–6 people in each space, in a fixed mix. */
const people = (rs) => rs.flatMap((r) => Array.from({ length: 1 + (Number(r.id.slice(1)) * 5) % 6 }, (_, j) => ({ address: `${r.id}-${j}`, room: r.id, state: "working", parent: j % 3 === 2 ? `${r.id}-0` : null })));
const COUNTS = [0, 1, 2, 5, 8, 20, 47, 70];
const inside = (a, b) => a.x0 >= b.x0 - EPS && a.x1 <= b.x1 + EPS && a.z0 >= b.z0 - EPS && a.z1 <= b.z1 + EPS;
const overlap = (a, b) => a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.z0 < b.z1 - EPS && b.z0 < a.z1 - EPS;
const at = ([x, z]) => ({ x0: x, x1: x, z0: z, z1: z });
const deepFreeze = (o) => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); } return o; };
const moved = (a, b) => Object.keys(a.zones).filter((id) => b.zones[id] && a.page === b.page && a.zones[id].deskList.some((d, i) => b.zones[id].deskList[i] && d.pos.join() !== b.zones[id].deskList[i].pos.join()));

/** three.js as globalThis.THREE, and a canvas that draws nothing. */
export async function three() {
  if (!globalThis.THREE) {
    const code = await readFile(new URL("../../app/renderer/vendor/three/three.min.js", import.meta.url), "utf8");
    new Function("window", "self", code + "\n;globalThis.THREE = THREE;").call(globalThis, undefined, undefined);
  }
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : String(k).startsWith("create") ? () => ({ addColorStop() {} }) : k === "measureText" ? (s) => ({ width: String(s).length * 30 }) : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  return globalThis.THREE;
}

/** @returns {{ name: string, run: () => void | Promise<void> }[]} */
export function rulesFor(theme) {
  const run = (rs, ps, prev = null, opts = {}) => plan(rs, ps, prev, { theme, now: NOW, ...opts });
  const pagesOf = (n) => { const rs = rooms(n), ps = people(rs), first = run(rs, ps); return Array.from({ length: first.pages }, (_, page) => (page ? run(rs, ps, null, { page }) : first)); };
  const rules = [], rule = (name, run) => { rules.push({ name, run }); };

  rule("everybody has a place on some page", () => {
    for (const n of COUNTS) {
      const ps = pagesOf(n), seen = ps.flatMap((p) => Object.keys(p.zones));
      assert.equal(new Set(seen).size, n, `${n} spaces`); assert.equal(seen.length, n);
      const seated = new Set(ps.flatMap((p) => Object.keys(p.seats)));
      for (const x of people(rooms(n))) assert.ok(seated.has(x.address), `${n} spaces: ${x.address}`);
    }
  });
  rule("everything can be reached from every door", () => {
    for (const n of [0, 5, 20, 70]) for (const p of pagesOf(n)) {
      const g = walkGrid(p);
      const reach = (what, to) => {
        const f = nearestFree(g, ...to);
        assert.ok(f && Math.hypot(g.x0 + (f[0] + 0.5) * g.step - to[0], g.z0 + (f[1] + 0.5) * g.step - to[1]) <= 0.8, `${n} spaces, ${what}: no free floor at ${to}`);
        for (const d of p.doors) assert.ok(findPath(g, d.outside, to), `${n} spaces, ${what}: no way from door ${d.i}`);
      };
      assert.ok(p.doors.length >= 1);
      for (const [a, s] of Object.entries(p.seats)) { reach(a, s.approach); reach(a, s.pos); }
      for (const w of waitingSpots(p, 6, g)) reach("waiting", w.pos);
      const idle = idleSpots(p, g);      // leaves out a spot whose front is walled in; most must be usable
      for (const s of idle) reach(s.id, s.approach);
      assert.ok(idle.length >= p.spots.length * 0.8, `${n} spaces: ${idle.length} of ${p.spots.length} idle spots can be used`);
      for (const [which, { plot: r, facing }] of Object.entries(p.modSlots)) {
        const dx = Math.sin(facing), dz = Math.cos(facing);
        reach(which, [(r.x0 + r.x1) / 2 + dx * ((r.x1 - r.x0) / 2 + 0.5), (r.z0 + r.z1) / 2 + dz * ((r.z1 - r.z0) / 2 + 0.5)]);
      }
    }
  });
  rule("people without a desk have somewhere to wait", () => {
    const p = run(rooms(1), Array.from({ length: theme.slots.max + 5 }, (_, i) => ({ address: `a${i}`, room: "r0", parent: null })));
    assert.equal(p.overflow.length, 5); assert.equal(waitingSpots(p, 5).length, 5);
  });
  rule("spaces and mod slots keep clear of each other and inside the floor", () => {
    for (const n of COUNTS) for (const p of pagesOf(n)) {
      const f = { x0: p.center.x - p.floor.w / 2, x1: p.center.x + p.floor.w / 2, z0: p.center.z - p.floor.d / 2, z1: p.center.z + p.floor.d / 2 };
      const areas = [...Object.values(p.zones).map((z) => [z.id, z.rect]), ...Object.entries(p.modSlots).map(([k, s]) => [k, s.plot])];
      areas.forEach(([a, r], i) => { assert.ok(inside(r, f), `${n} spaces: ${a} leaves the floor`); for (const [b, q] of areas.slice(i + 1)) assert.ok(!overlap(r, q), `${n} spaces: ${a} overlaps ${b}`); });
      for (const o of p.obstacles) assert.ok(inside(o, f), `${o.name} leaves the floor`);
      for (const z of Object.values(p.zones)) {
        assert.equal(z.deskList.length, z.desks); z.deskList.forEach((d, i) => assert.equal(d.slot, i));
        for (const d of z.deskList) assert.ok(inside(at(d.pos), z.rect) && inside(at(d.chair), z.rect), `${z.id} desk ${d.slot}`);
        for (const o of p.obstacles) if (!o.name?.includes(z.id)) assert.ok(!overlap(z.rect, o), `${z.id} on ${o.name}`);
      }
    }
  });
  rule("pure: the same input gives the same plan, and the last plan is left as it was", () => {
    const rs = rooms(8), ps = people(rs), prev = deepFreeze(run(rs, ps)), more = rooms(9);
    assert.deepEqual(run(more, people(more), prev), run(more, people(more), prev)); assert.deepEqual(run(rs, ps), prev);
  });
  rule("what the theme arranged is not written to", () => {
    const rs = rooms(5), ps = people(rs), frozen = { ...theme, arrange: (...q) => deepFreeze(theme.arrange(...q)) };
    const p = plan(rs, ps, null, { theme: frozen, now: NOW });
    assert.equal(p.zones.r0.name, "space-0"); assert.equal(p.zones.r0.deskList[p.seats["r0-0"].slot].occupant, "r0-0");
  });
  rule("a sitting spot says how high its seat is, a standing one does not", () => {
    for (const n of [0, 20]) for (const s of pagesOf(n)[0].spots) assert.equal(s.sit, Number.isFinite(s.seatY), s.id);
  });
  rule("a name, a state or a machine going offline moves nobody", () => {
    const rs = rooms(8), ps = people(rs), a = run(rs, ps), b = run(rs.map((r) => ({ ...r, name: "x", online: false })), ps.map((x) => ({ ...x, state: "done" })), a);
    assert.deepEqual(moved(a, b), []); assert.deepEqual(b.seats, a.seats);
  });
  rule("keeps places", () => {      // a space opens or closes, also when the floor grows or shrinks for it
    let p = run([], []);
    for (let n = 1; n <= 30; n++) { const q = run(rooms(n), people(rooms(n)), p); assert.deepEqual(moved(p, q), [], `space ${n} opens`); p = q; }
    let rs = rooms(30);
    for (const gone of [3, 0, 17, 29, 11]) { rs = rs.filter((r) => r.id !== `r${gone}`); const q = run(rs, people(rs), p); assert.deepEqual(moved(p, q), [], `space ${gone} closes`); p = q; }
  });
  rule("a space that grows moves nobody else", () => {
    const rs = rooms(12); let ps = people(rs), p = run(rs, ps);
    for (const r of [0, 5, 11, 3]) for (let k = 0; k < 9; k++) {
      ps = [...ps, { address: `more-${r}-${k}`, room: `r${r}`, state: "working", parent: null }];
      const q = run(rs, ps, p); assert.deepEqual(moved(p, q).filter((id) => id !== `r${r}`), [], `space ${r} takes ${k + 1} more`); p = q;
    }
  });
  rule("a space that was away a moment gets its place back, its people their slots", () => {
    const rs = rooms(5), ps = people(rs), a = run(rs, ps), left = rs.filter((r) => r.id !== "r2");
    const mid = run(left, people(left), a, { now: NOW + 1000 }), back = run(rs, ps, mid, { now: NOW + 2000 });
    assert.deepEqual(moved(a, back), []); assert.deepEqual(back.zones.r2.deskList.map((d) => d.pos), a.zones.r2.deskList.map((d) => d.pos)); assert.equal(back.seats["r2-1"].slot, a.seats["r2-1"].slot);
  });
  rule("people of a space that was away a moment get their slots back, wherever it is", () => {
    const rs = rooms(5), ps = people(rs), a = run(rs, ps), left = rs.filter((r) => r.id !== "r2");
    const back = run(rs, ps, run(left, people(left), a, { now: NOW + 1000 }), { now: NOW + 2000 });
    for (const [who, s] of Object.entries(a.seats)) assert.equal(back.seats[who].slot, s.slot, who);
  });
  const slotOf = (...plans) => Object.fromEntries(plans.flatMap((p) => Object.entries(p.seats).map(([who, s]) => [who, `${s.zone}/${s.slot}`])));
  /** Two pages, and people at desks that a fresh deal would not give them: every space lost its first person. */
  const paged = () => {
    const rs = rooms(70), all = people(rs), ps = all.filter((x) => !x.address.endsWith("-0")).map((x) => ({ ...x, parent: null })), start = run(rs, all);
    assert.ok(start.pages > 1); const a = run(rs, ps, start, { now: NOW + 1000 }), b = run(rs, ps, a, { page: 1, now: NOW + 2000 });
    return { rs, ps, a, b, late: NOW + 10 * 60 * 1000 };      // late: every reserved desk is forgotten
  };
  rule("a page turned and back: everybody has the desk they had", () => {
    const { rs, ps, a, b, late } = paged(), c = run(rs, ps, b, { page: 0, now: late }), d = run(rs, ps, c, { page: 1, now: late + 1000 });
    assert.deepEqual(slotOf(c), slotOf(a)); assert.deepEqual(slotOf(d), slotOf(b));
  });
  rule("a space that closes on a page nobody looks at gets its people's desks back", () => {
    const { rs, ps, a, b } = paged(), id = Object.keys(a.zones).find((x) => Object.values(a.seats).some((s) => s.zone === x && s.slot > 0));
    const left = rs.filter((r) => r.id !== id), mid = run(left, ps.filter((x) => x.room !== id), b, { page: 1, now: NOW + 3000 });
    const back = run(rs, ps, mid, { page: 0, now: NOW + 4000 }), was = Object.entries(slotOf(a)).filter(([, s]) => s.startsWith(`${id}/`));
    assert.ok(was.length); for (const [who, s] of was) assert.equal(slotOf(back)[who] ?? s, s, who);
    assert.ok(back.dealt.rooms[id]); for (const [who, s] of was) assert.equal(`${back.dealt.seats[who].zone}/${back.dealt.seats[who].slot}`, s, who);
  });
  rule("a space that takes over a closed one gets its place", () => {
    const rs = rooms(5), a = run(rs, people(rs)), left = rs.filter((r) => r.id !== "r2");
    const next = [...left, { ...room(9), id: "new" }], q = run(next, [...people(left), { address: "n", room: "new", parent: null }], takeOver(a, [["new", "r2"]]));
    const [x, z] = q.zones.new.deskList[0].pos; assert.ok(inside(at([x, z]), a.zones.r2.rect), "in the closed space's place");
  });
  rule("after another theme, everybody keeps the slot that still fits", () => {
    const other = { id: "other", slots: { max: 100, step: 1, distance: () => 0 }, arrange: (needs) => ({ floor: { w: 1, d: 1 }, center: { x: 0, z: 0 }, page: 0, pages: 1,
      zones: Object.fromEntries(needs.map((n) => [n.id, { id: n.id, desks: n.desks, own: { junk: true }, deskList: Array.from({ length: n.desks }, (_, slot) => ({ slot, pos: [0, 0], chair: [0, 0] })) }])), own: { junk: true } }) };
    const rs = rooms(6), ps = people(rs), a = plan(rs, ps, null, { theme: other, now: NOW }), b = run(rs, ps, a);
    for (const [who, s] of Object.entries(a.seats)) if (s.slot < Math.min(theme.slots.max, b.zones[s.zone].desks)) assert.equal(b.seats[who].slot, s.slot, who);
    assert.deepEqual(b.overflow, []);
  });
  rule("the shell's key changes with everything the shell is built from, and with nothing else", () => {
    const seen = new Map();
    for (const n of [...COUNTS, 6, 9]) for (const p of pagesOf(n)) {
      const base = JSON.stringify([p.floor, p.center, p.doors, p.secretary, p.modSlots, p.spots]), key = theme.shellKey(p);
      if (seen.has(key)) assert.equal(seen.get(key), base, `${n} spaces: same key, another shell`); seen.set(key, base);
    }
    const a = run(rooms(2), people(rooms(2))), b = run(rooms(2), people(rooms(2)), a, { center: { x: 3, z: 4 } });
    assert.notEqual(theme.shellKey(a), theme.shellKey(b), "the floor moved");
    const built = new Map();
    for (const n of [0, 1, 2, 3, 4]) { const p = run(rooms(n), people(rooms(n))), of = JSON.stringify([p.floor, p.center]), key = theme.shellKey(p); if (built.has(of)) assert.equal(built.get(of), key, "a space alone rebuilds nothing"); built.set(of, key); }
    assert.ok(built.size < 5, "two of these floors are the same");
  });
  rule("mod slots: the right box, inside the plot; the shell gives a group there and takes it back", async () => {
    const T = await three();
    for (const n of [0, 20]) {
      const p = pagesOf(n)[0], ctx = context(T), shell = theme.buildShell(ctx, p, { detail: 3 });
      for (const which of ["near", "meeting"]) {
        const { box, plot, facing } = p.modSlots[which];
        const side = Math.abs(Math.sin(facing)), [w, d] = side > 0.5 ? [3, 3.8] : [3.8, 3];
        assert.ok(Math.min(side, 1 - side) < 1e-6, `${which}: facing ${facing}; only quarter turns are possible`);
        assert.ok(Math.abs(box.x1 - box.x0 - w) < 1e-3 && Math.abs(box.z1 - box.z0 - d) < 1e-3, `${which}: the box is ${(box.x1 - box.x0).toFixed(2)} × ${(box.z1 - box.z0).toFixed(2)}; for this facing it must be ${w} along x and ${d} along z`); assert.ok(inside(box, plot));
        assert.equal(shell.modSlotGroup(which), null);
        const g = shell.setModSlot(which, { glass: true }); assert.equal(shell.modSlotGroup(which), g);
        g.updateWorldMatrix(true, true);
        const c = new T.Vector3().setFromMatrixPosition(g.matrixWorld), front = new T.Vector3(0, 0, 1).transformDirection(g.matrixWorld);
        assert.ok(Math.hypot(c.x - (box.x0 + box.x1) / 2, c.z - (box.z0 + box.z1) / 2) < 1e-3, `${which}: at the box's centre`);
        assert.ok(Math.abs(front.x - Math.sin(facing)) < 1e-6 && Math.abs(front.z - Math.cos(facing)) < 1e-6, `${which}: turned to its front`);
        assert.equal(shell.setModSlot(which, null), null); assert.equal(shell.modSlotGroup(which), null);
      }
      assert.ok(shell.modEntry?.isObject3D, "something opens the other mods");
      shell.dispose();
    }
  });
  rule("the logo is there, inside the first view and turned to it", async () => {
    const T = await three();
    for (const n of [0, 20, 47]) {
      const p = pagesOf(n)[0], shell = theme.buildShell(context(T), p, { detail: 3 }), { logo } = shell, s = deriveView(boundsOf(p)).s, h = p.scale?.home;
      let up = logo; while (up && up !== shell.group) up = up.parent;
      assert.equal(up, shell.group, "part of the shell"); logo.updateWorldMatrix(true, false);
      const target = new T.Vector3(...(h?.target ?? [p.center.x, CAMERA.target[1], p.center.z])), cam = new T.PerspectiveCamera(CAMERA.fov, 1.6, 0.5, 800);
      cam.position.copy(h ? new T.Vector3(...h.position) : new T.Vector3(...CAMERA.position).sub(new T.Vector3(...CAMERA.target)).multiplyScalar(s).add(target)); cam.lookAt(target); cam.updateMatrixWorld(true);
      const box = new T.Box3().setFromObject(logo), mid = box.getCenter(new T.Vector3()), at = mid.clone().project(cam);
      assert.ok(Math.abs(at.x) < 1 && Math.abs(at.y) < 1, `${n} spaces: outside the view at ${at.x.toFixed(2)}, ${at.y.toFixed(2)}`);
      assert.ok(new T.Vector3(0, 0, 1).transformDirection(logo.matrixWorld).dot(cam.position.clone().sub(mid).normalize()) > 0.2, `${n} spaces: turned away`);
      shell.dispose();
    }
  });
  rule("shell and desks leave nothing behind", async () => {
    const T = await three(), ctx = context(T);
    for (const n of [0, 8, 47]) {
      const rs = rooms(n), ps = people(rs), p = run(rs, ps), shell = theme.buildShell(ctx, p, { detail: 3 }), desks = theme.buildDesks(ctx, p, { detail: 3 });
      desks.setState(p, ps); assert.equal(desks.desks, Object.values(p.zones).reduce((s, z) => s + z.desks, 0));
      for (const a of Object.keys(p.seats)) assert.ok(desks.seatAnchor(a)?.position, a);
      const less = rs.slice(1), q = run(less, people(less), p); desks.setState(q, people(less), { force: true });
      shell.setModSlot("near", { glass: true }); shell.setDoorOpen(0, true); shell.update(0.1, 0.1); desks.update(0.1, 0.1);
      desks.dispose(); shell.dispose();
      assert.deepEqual([ctx.scene.children.length, ctx.lights.lamps.length, ctx.fader.mats.size, ctx.fader.hide.size, ctx.weather.roofs.length], [0, 0, 0, 0, 0], `${n} spaces`);
    }
  });
  rule("it has a name, and names its mod places and its weather, in both languages", () => {
    for (const x of [theme.name, theme.weatherHint, theme.slotNames.near, theme.slotNames.meeting]) assert.ok(x.zh.trim() && x.en.trim());
  });
  rule("where the shell shows the mods and the weather itself, it takes any number and any kind", async () => {
    const T = await three(), shell = theme.buildShell(context(T), pagesOf(0)[0], { detail: 3 });
    for (const n of [0, 1, 9]) shell.showMods?.(Array.from({ length: n }, (_, i) => ({ id: `m${i}`, name: "A mod with quite a long name", icon: null, unread: i * 60 })));
    for (const w of [{ kind: "rain", fog: "heavy" }, { kind: "snow", fog: null }, { kind: "fog", fog: "light" }, null]) { shell.setWeather?.(w); shell.update(0.1, 0.1); }
    shell.dispose();
  });
  rule("where the shell shows the usage, it takes none to three, and frees what it drew", async () => {
    const T = await three(), shell = theme.buildShell(context(T), pagesOf(0)[0], { detail: 3 });
    if (!shell.setUsage) { shell.dispose(); return; }
    const w = (span, left) => ({ span, left, timeLeft: left ? 100 - left : null, resetsAt: null }), some = [["claude", "Claude", "CLDE", [w("5H", 0), w("WK", 100)]], ["antigravity", "Antigravity", "AGY", [w("WK", 5)]], ["kiro", "Kiro", "KIRO", [w("MO", 49)]]].map(([app, name, code, windows], i) => ({ app, name, code, icon: null, windows, stale: i === 1 }));
    const maps = () => { const s = new Set(); shell.group.traverse((o) => { for (const m of [o.material].flat()) if (m?.map && !isSharedTexture(m.map)) s.add(m.map); }); return s; };
    const count = () => { let n = 0; shell.group.traverse(() => { n++; }); return n; };
    shell.setUsage([]); const before = maps(), left = new Set(); let most = 0;
    for (const n of [1, 3, 0, 2, 3, 3]) {
      shell.setUsage(some.slice(0, n)); shell.update(0.1, 0.1);
      for (const m of maps()) if (!before.has(m) && !left.has(m)) { left.add(m); m.addEventListener("dispose", () => left.delete(m)); }
      if (n === 3) { most ||= count(); assert.equal(count(), most, "three subscriptions again, and more objects than the first time"); }
    }
    shell.dispose(); assert.equal(left.size, 0, `${left.size} textures drawn for the usage were never disposed`);
  });
  rule("the look answers every hour and weather, and colours every palette key", () => {
    const { presets, aliases, choose, daylight, sticker, modPalette } = theme.look;
    for (let h = 0; h < 24; h++) for (const real of [null, { kind: "rain" }, { kind: "snow" }, { kind: "fog", fog: "heavy" }]) assert.ok(presets[choose({ minutes: h * 60, real, forced: null }).name], `${h} h`);
    for (const p of Object.keys(presets)) { assert.ok(daylight[p] > 0, p); assert.equal(sticker[p].length, 3, p); }
    for (const a of Object.values(aliases)) assert.ok(presets[a], a);
    for (const k of Object.keys(MOD_PALETTE)) assert.ok(Number.isInteger(modPalette[k]), k);
  });

  // ---- places for groups, in a theme that has them (Theme.groups)

  const MOST = theme.groups?.most ?? 0, SEATS = theme.groups?.seats ?? 0;
  /** Groups g0, g1, … of these sizes; the first person of the first space is in g0 and busy there. */
  const groupsOf = (sizes, name = "group") => sizes.map((n, i) => ({ id: `g${i}`, name: `${name}-${i}`, last: i, members: Array.from({ length: n }, (_, j) => (i + j ? `m${i}-${j}` : "r0-0")) }));
  const busy = (ps) => ps.map((x) => (x.address === "r0-0" ? { ...x, at: "g0", name: "Bot" } : x));
  const withGroups = (n, sizes, prev = null, opts = {}) => run(rooms(n), busy(people(rooms(n))), prev, { groups: groupsOf(sizes), ...opts });
  const MIXES = MOST ? [[1], [Math.min(3, SEATS)], Array.from({ length: MOST }, (_, i) => Math.max(1, Math.min(SEATS, [3, 8, SEATS, 6][i % 4]))), Array(MOST).fill(SEATS)] : [];
  const groupRule = (name, run) => rule(name, () => (MOST ? run() : undefined));
  const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  rule("groups: how many places and seats is said in whole numbers", () => { if (theme.groups) assert.ok(Number.isInteger(MOST) && MOST > 0 && Number.isInteger(SEATS) && SEATS > 0, `most ${MOST}, seats ${SEATS}`); });
  groupRule("groups: each has its place on every page, with a seat for every member", () => {
    for (const n of [0, 1, 5, 20, 70]) for (const sizes of MIXES) {
      const first = withGroups(n, sizes);
      for (let page = 0; page < first.pages; page++) {
        const p = page ? withGroups(n, sizes, null, { page }) : first;
        sizes.forEach((size, i) => {
          const g = p.groups[`g${i}`], what = `${n} spaces, a group of ${size}, page ${page + 1}`;
          assert.ok(g, `${what}: no place`); assert.ok(g.seats.length >= size, `${what}: ${g.seats.length} seats`); assert.deepEqual(g.rect, first.groups[`g${i}`].rect, `${what}: elsewhere than on the first page`);
          for (const s of g.seats) { assert.ok([...s.chair, ...s.stand, ...s.approach, s.facing, s.seatY].every(Number.isFinite), what); assert.ok(s.seatY >= 0.47, `${what}: seatY ${s.seatY}; a sitting person reaches 0.47 below the seat`); }
        });
      }
      const zones = Array.from({ length: first.pages }, (_, page) => Object.keys((page ? withGroups(n, sizes, null, { page }) : first).zones)).flat(); assert.equal(new Set(zones).size, n, `${n} spaces: the groups cost a space its place`);
    }
  });
  groupRule("groups: every seat can be reached from the doors and from every desk, and has room", () => {
    for (const n of [1, 8, 20]) for (const sizes of MIXES) {
      const p = withGroups(n, sizes), g = walkGrid(p), from = [...p.doors.map((d) => [`door ${d.i}`, d.outside]), ...Object.values(p.zones).map((z) => [`the desks of ${z.id}`, z.deskList[0].approach])];
      for (const [id, { seats }] of Object.entries(p.groups)) seats.forEach((s, i) => {
        const what = `${n} spaces, groups of ${sizes.join(", ")}: seat ${i} of ${id}`, f = nearestFree(g, ...s.approach);
        assert.ok(f && gap([g.x0 + (f[0] + 0.5) * g.step, g.z0 + (f[1] + 0.5) * g.step], s.approach) <= 0.4, `${what}: its approach is not on free floor`);
        assert.ok(gap(s.approach, s.chair) <= 3, `${what}: the approach is ${gap(s.approach, s.chair).toFixed(1)} m off`);
        for (const [who, at] of from) assert.ok(findPath(g, at, s.approach), `${what}: no way from ${who}`);
        for (const o of seats.slice(i + 1)) assert.ok(gap(o.chair, s.chair) >= 0.6, `${what}: ${gap(o.chair, s.chair).toFixed(2)} m from another; 0.6 are needed`);
      });
    }
  });
  groupRule("groups: their places keep clear of everything else and inside the floor", () => {
    for (const n of [0, 5, 20]) for (const sizes of MIXES) {
      const p = withGroups(n, sizes), f = { x0: p.center.x - p.floor.w / 2, x1: p.center.x + p.floor.w / 2, z0: p.center.z - p.floor.d / 2, z1: p.center.z + p.floor.d / 2 }, all = Object.values(p.groups);
      all.forEach((g, i) => {
        const what = `${n} spaces, groups of ${sizes.join(", ")}: ${g.id}`;
        assert.ok(inside(g.rect, f), `${what} leaves the floor`); for (const s of g.seats) assert.ok(inside(at(s.chair), g.rect), `${what}: a seat is outside its rect`);
        for (const [name, r] of [...Object.values(p.zones).map((z) => [z.id, z.rect]), ...Object.entries(p.modSlots).map(([k, s]) => [k, s.plot]), ...all.slice(i + 1).map((o) => [o.id, o.rect]), ...p.obstacles.filter((o) => !o.name?.includes(g.id)).map((o) => [o.name, o])]) assert.ok(!overlap(g.rect, r), `${what} overlaps ${name}`);
      });
    }
  });
  groupRule("groups: a group that comes, grows, shrinks or goes moves no other group", () => {
    let p = withGroups(5, []);
    const steps = [...Array.from({ length: MOST }, (_, i) => Array(i + 1).fill(2)), ...Array.from({ length: SEATS }, (_, k) => [k + 1, ...Array(MOST - 1).fill(2)]), [1, ...Array(MOST - 1).fill(2)], Array(MOST - 1).fill(2)];
    let was = [];
    for (const sizes of steps) {
      const q = withGroups(5, sizes, p);
      if (p.floor.w === q.floor.w && p.floor.d === q.floor.d) sizes.forEach((n, i) => { if (was[i] === n) assert.deepEqual(q.groups[`g${i}`].rect, p.groups[`g${i}`].rect, `groups of ${was.join(", ")}, then ${sizes.join(", ")}: g${i} moved`); });
      p = q; was = sizes;
    }
  });
  groupRule("groups: a group that comes, grows or goes moves no space", () => {
    for (const n of [1, 8, 20]) { let p = withGroups(n, []); for (const sizes of [...MIXES, []]) { const q = withGroups(n, sizes, p); assert.deepEqual(moved(p, q), [], `${n} spaces, groups of ${sizes.join(", ")}`); p = q; } }
  });

  // ---- how it looks

  /** The page with n spaces, drawn: fn(plan, shell, desks, scene, camera of the first view). */
  const drawn = async (n, fn, sizes = []) => {
    const T = await three(), rs = rooms(n), ps = busy(people(rs)), p = run(rs, ps, null, { groups: groupsOf(sizes) }), ctx = context(T), shell = theme.buildShell(ctx, p, { detail: 3 }), desks = theme.buildDesks(ctx, p, { detail: 3 });
    desks.setState(p, ps); shell.update(0.1, 0.1); desks.update(0.1, 0.1); ctx.scene.updateMatrixWorld(true);
    try { return await fn(p, shell, desks, ctx.scene, firstView(T, p)); } finally { desks.dispose(); shell.dispose(); }
  };
  const where = (v) => (v.isVector3 ? v.toArray() : v).map((x) => +x.toFixed(2)).join(", ");
  const flicker = async (n, sizes) => drawn(n, async (p, shell, desks, scene) => {
      const bad = coplanar(await three(), scene);
      assert.ok(!bad.length, `${n} spaces, ${bad.length} places: ${bad.map((b) => `${b.materials.join(" and ")} at (${b.at.join(", ")}), facing (${b.normal.join(", ")})`).join("\n")}`);
  }, sizes);
  rule("no two faces lie in one plane, where they would flicker", async () => { for (const n of [1, 8]) await flicker(n, []); });
  groupRule("groups: no two faces of their places lie in one plane", async () => {
    const T = await three(), seen = new Set(), key = (b) => `${b.at.join()}|${b.materials.join()}`;
    await drawn(2, (p, shell, desks, scene) => { for (const b of coplanar(T, scene)) seen.add(b.materials.join()); });     // what the rest of the office already has is another rule's
    for (const sizes of MIXES.slice(1)) await drawn(2, (p, shell, desks, scene) => { const bad = coplanar(T, scene).filter((b) => !seen.has(b.materials.join())); assert.ok(!bad.length, bad.map(key).join("\n")); }, sizes);
  });
  groupRule("groups: a sign one can click, a place that follows who is there, and nothing left behind", async () => {
    const T = await three(), ctx = context(T), rs = rooms(3), ps = busy(people(rs)), sizes = MIXES[2];
    const p = run(rs, ps, null, { groups: groupsOf(sizes) }), desks = theme.buildDesks(ctx, p, { detail: 3 }), cam = firstView(T, p), ray = new T.Raycaster(); ray.camera = cam;
    const right = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    desks.setState(p, ps); ctx.scene.updateMatrixWorld(true); assert.equal(typeof desks.pickGroup, "function", "buildDesks gives no pickGroup");
    for (const g of Object.values(p.groups)) {
      let hits = 0;
      for (let a = -2; a <= 2.001; a += 0.05) for (let b = -0.5; b <= 2.501; b += 0.05) { ray.set(cam.position, new T.Vector3(g.sign.pos[0], 0, g.sign.pos[1]).addScaledVector(right, a).addScaledVector(up, b).sub(cam.position).normalize()); if (desks.pickGroup(ray)?.group === g.id) hits++; }
      assert.ok(hits * 0.0025 >= 0.2, `${g.id}: around its sign ${(hits * 0.0025).toFixed(2)} m² answer a click from the first view; 0.2 are needed`);
    }
    // textures that came with the groups must go with them
    const maps = () => { const s = new Set(); ctx.scene.traverse((o) => { for (const m of [o.material].flat()) if (m?.map && !isSharedTexture(m.map)) s.add(m.map); }); return s; };
    const nobody = run(rs, ps, p, { groups: [] }); desks.setState(nobody, ps); const before = maps(), left = new Set();
    for (const [who, groups] of [[ps, sizes], [ps.map((x) => ({ ...x, at: null })), sizes], [ps, sizes.map((n) => Math.max(1, n - 2))], [ps, sizes]]) {
      desks.setState(run(rs, who, p, { groups: groupsOf(groups) }), who);
      for (const m of maps()) if (!before.has(m) && !left.has(m)) { left.add(m); m.addEventListener("dispose", () => left.delete(m)); }
    }
    desks.setState(nobody, ps); ctx.scene.updateMatrixWorld(true);
    ray.set(cam.position, new T.Vector3(p.groups.g0.sign.pos[0], 0.3, p.groups.g0.sign.pos[1]).sub(cam.position).normalize()); assert.equal(desks.pickGroup(ray), null, "a group that is gone still answers a click");
    desks.dispose(); assert.equal(ctx.scene.children.length, 0); assert.equal(left.size, 0, `${left.size} textures drawn for groups were never disposed`);
  });
  rule("legs hang free before a sofa", async () => {
    const T = await three();
    await drawn(1, (p, shell) => {
      const ray = new T.Raycaster(); ray.camera = new T.PerspectiveCamera();
      const top = (x, z) => { ray.set(new T.Vector3(x, 1.2, z), new T.Vector3(0, -1, 0)); return ray.intersectObject(shell.group, true)[0]?.point.y ?? 0; };
      for (const s of p.spots) if (s.sit && s.kind === "sofa") {
        const f = [Math.sin(s.facing), Math.cos(s.facing)], at = (back, side) => top(s.pos[0] - f[0] * back + f[1] * side, s.pos[1] - f[1] * back - f[0] * side);
        for (const side of [-0.2, 0, 0.2]) assert.ok(at(0, side) < s.seatY - 0.3, `${s.id}: the legs are inside the sofa; people sit at the front edge of the cushion, 2 cm before it`);
        assert.ok(Math.abs(at(0.2, 0) - s.seatY) < 0.06, `${s.id}: the seat is ${at(0.2, 0).toFixed(2)} high, seatY says ${s.seatY}`);
      }
    });
  });
  rule("feet do not go through the floor", () => {
    const p = run(rooms(5), people(rooms(5)));
    for (const [what, y] of [["secretary", p.secretary.seatY], ...p.spots.filter((s) => s.sit).map((s) => [s.id, s.seatY]), ...Object.values(p.seats).map((s) => [`${s.zone} desk ${s.slot}`, s.seatY])])
      assert.ok(y >= 0.47, `${what}: seatY ${y}; a sitting person reaches 0.47 below the seat`);
  });
  rule("signs are big enough to click", async () => {
    const T = await three();
    await drawn(5, (p, shell, desks, scene, cam) => {
      const right = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 1), ray = new T.Raycaster(); ray.camera = cam;
      for (const z of Object.values(p.zones)) {
        let r0 = 9, r1 = -9, u0 = 9, u1 = -9;
        for (let a = -2; a <= 2.001; a += 0.05) for (let b = -0.5; b <= 2.501; b += 0.05) {
          const q = new T.Vector3(z.sign.pos[0], 0, z.sign.pos[1]).addScaledVector(right, a).addScaledVector(up, b);
          ray.set(cam.position, q.sub(cam.position).normalize());
          if (desks.pickSign(ray)?.room === z.id) { r0 = Math.min(r0, a); r1 = Math.max(r1, a); u0 = Math.min(u0, b); u1 = Math.max(u1, b); }
        }
        assert.ok(r1 - r0 >= 0.55 && u1 - u0 >= 0.3, `${z.id}: seen from the first view, ${Math.max(0, r1 - r0).toFixed(2)} × ${Math.max(0, u1 - u0).toFixed(2)} m answer a click; 0.6 × 0.35 are needed`);
      }
    });
  });
  rule("nobody walks through a sign", async () => {
    const T = await three(), LOW = 1.6;              // what hangs higher than a person is no obstacle
    /** Convex outline on the floor, counter-clockwise. */
    const hull = (pts) => { const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (l) => { const o = []; for (const p of l) { while (o.length > 1 && (o.at(-1)[0] - o.at(-2)[0]) * (p[1] - o.at(-2)[1]) - (o.at(-1)[1] - o.at(-2)[1]) * (p[0] - o.at(-2)[0]) <= 1e-9) o.pop(); o.push(p); } o.pop(); return o; }; return [...half(s), ...half(s.reverse())]; };
    const within = (h, x, z) => h.length > 2 && h.every(([ax, az], i) => { const [bx, bz] = h[(i + 1) % h.length]; return (bx - ax) * (z - az) - (bz - az) * (x - ax) > 0; });
    const through = (n, sizes) => drawn(n, (p, shell, desks) => {
      const g = walkGrid(p), spots = idleSpots(p, g), ray = new T.Raycaster(); ray.camera = new T.PerspectiveCamera();
      const signs = [], untold = new Set();
      for (const id of Object.keys(p.zones)) { const o = desks.outline({ sign: id }); if (o) signs.push([id, hull(o.filter((c) => c.y < LOW).map((c) => [c.x, c.z]))]); else untold.add(id); }
      for (const id of Object.keys(p.groups)) { const o = desks.outline({ group: id }); if (o) signs.push([id, hull(o.filter((c) => c.y < LOW).map((c) => [c.x, c.z]))]); }
      const hits = (a, b) => {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.ceil(len / 0.04);
        for (let i = 0; i <= steps; i++) { const k = steps ? i / steps : 0, x = a[0] + (b[0] - a[0]) * k, z = a[1] + (b[1] - a[1]) * k, s = signs.find(([, h]) => within(h, x, z)); if (s) return s[0]; }
        if (untold.size && len > 1e-6) for (const y of [0.3, 0.6, 0.9, 1.2]) { ray.set(new T.Vector3(a[0], y, a[1]), new T.Vector3((b[0] - a[0]) / len, 0, (b[1] - a[1]) / len)); const h = desks.pickSign(ray); if (h && h.distance <= len && untold.has(h.room)) return h.room; }
        return null;
      };
      const goals = [...p.doors.map((d) => [`door ${d.i}`, [d.outside, d.inside]]), ...spots.map((s) => [s.id, [s.approach, ...s.via, s.pos]]), ...waitingSpots(p, 3, g).map((w, i) => [`waiting place ${i}`, [w.pos]]), ...Object.values(p.groups).flatMap((q) => q.seats.map((s, i) => [`seat ${i} of ${q.id}`, [s.approach, s.chair]]))];
      const legs = Object.entries(p.seats).flatMap(([who, s]) => [[`${who}, at the desk`, [s.pos, s.approach]], ...goals.map(([to, way]) => [`${who} to ${to}`, [...(findPath(g, s.approach, way[0]) ?? []), ...way]])]);
      for (const [what, way] of legs) for (let i = 1; i < way.length; i++) { const id = hits(way[i - 1], way[i]); assert.ok(!id, `${n} spaces, ${what}: through the sign of ${id}, near (${way[i].map((v) => v.toFixed(1)).join(", ")}); stand it beside the way out, and make it an obstacle`); }
    }, sizes);
    for (const n of [1, 5, 20]) await through(n, []);
    for (const sizes of MIXES) await through(5, sizes);
  });
  rule("nothing hides the secretary", async () => {
    const T = await three();
    for (const [n, sizes] of [[1, []], [20, []], [3, MIXES.at(-1) ?? []]]) await drawn(n, (p, shell, desks, scene, cam) => {
      for (const [what, [x, z], y] of [["sitting", p.secretary.pos, p.secretary.seatY + 0.75], ["standing", p.secretary.stand, 1.3]]) {
        const head = new T.Vector3(x, y, z), d = head.clone().sub(cam.position), ray = new T.Raycaster(cam.position, d.clone().normalize(), 0.1, d.length() - 0.15); ray.camera = cam;
        const hit = ray.intersectObject(scene, true).find((h) => shown(h.object) && !h.object.isSprite && !h.object.isPoints && !h.object.isLine && !h.object.material.transparent);
        assert.ok(!hit, `${n} spaces, ${what}: something at (${hit && where(hit.point)}) is between the first view and their head`);
      }
    }, sizes);
  });
  rule("large surfaces do not glow", async () => {
    const T = await three(), ch = (c, i) => ((c >> (16 - 8 * i)) & 255) / 255, light = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const lit = (l) => [0, 1, 2].map((i) => ch(l.ambient.color, i) * l.ambient.intensity + ch(l.hemi.sky, i) * l.hemi.intensity + ch(l.dir.color, i) * l.dir.intensity);
    const lamps = Object.entries(theme.look.presets).filter(([, l]) => l.ambient && l.hemi && l.dir).map(([name, l]) => [name, lit(l)]);
    await drawn(2, (p, shell, desks, scene, cam) => {
      const seen = (v) => { const d = v.clone().sub(cam.position), ray = new T.Raycaster(cam.position, d.clone().normalize(), 0.1, d.length() - 0.02); ray.camera = cam; return !ray.intersectObject(shell.group, true).some((h) => h.object.isMesh && shown(h.object) && !h.object.material.transparent); };
      const A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3(), out = 1;
      shell.group.traverseVisible((o) => {
        const m = o.material;
        if (!o.isMesh || o.isInstancedMesh || !m?.color || m.map || m.transparent || m.side === T.BackSide) return;
        const [name, worst] = (m.isMeshBasicMaterial ? [["any light", [1, 1, 1]]] : lamps).map(([k, l]) => [k, light([0, 1, 2].map((i) => ch(m.color.getHex(), i) * l[i]))]).sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
        if (worst < RENDER.bloom.threshold + 0.01) return;
        const P = o.geometry.attributes.position, I = o.geometry.index;
        for (let i = 0; i < (I ? I.count : P.count); i += 3) {
          [A, B, C].forEach((v, k) => v.fromBufferAttribute(P, I ? I.getX(i + k) : i + k).applyMatrix4(o.matrixWorld));
          const mid = A.clone().add(B).add(C).divideScalar(3), area = B.clone().sub(A).cross(C.clone().sub(A)).length() / 2;
          if (area > 2 && Math.abs(mid.x - p.center.x) < p.floor.w / 2 + out && Math.abs(mid.z - p.center.z) < p.floor.d / 2 + out && mid.y < 6 && seen(mid))
            assert.fail(`#${m.color.getHexString()} at (${where(mid)}) reaches ${worst.toFixed(2)} in ${name}; from ${RENDER.bloom.threshold} on a surface glows`);
        }
      });
    });
  });
  rule("the whole floor is in the first view", async () => {
    const T = await three();
    for (const n of [0, 6, 20]) {
      const p = pagesOf(n)[0], cam = firstView(T, p), { center: c, floor: f } = p;
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const at = new T.Vector3(c.x + x * f.w / 2, 0, c.z + z * f.d / 2), s = at.clone().project(cam);
        assert.ok(Math.abs(s.x) <= 1 && Math.abs(s.y) <= 1, `${n} spaces: the floor's corner at (${where(at)}) is outside the picture (${s.x.toFixed(2)}, ${s.y.toFixed(2)}; the edges are at ±1)`);
      }
    }
  });
  rule("instanced meshes that share a material all have colours of their own, or none has", () => drawn(5, (p, shell, desks, scene) => {
    const has = new Map();                      // three.js r128 keeps one program per material: the other kind of mesh then crashes the page
    scene.traverse((o) => {
      if (!o.isInstancedMesh) return;
      for (const m of [o.material].flat()) { const own = !!o.instanceColor; assert.ok((has.get(m) ?? own) === own, `${o.name || o.parent?.name || "an InstancedMesh"} (#${m.color?.getHexString()}): give the meshes with setColorAt a material of their own`); has.set(m, own); }
    });
  }));
  rule("where the theme shows working buddies, it takes one to many, stays cheap, and frees what it drew", async () => {
    if (!theme.buildBuddies) return;
    const T = await three(), ctx = context(T), rs = rooms(20), ps = people(rs), p = run(rs, ps), b = theme.buildBuddies(ctx), left = new Set();
    const list = (f) => Object.entries(p.seats).map(([address, s], i) => ({ address, chair: s.chair, stand: s.stand, facing: s.facing, seatY: s.seatY, ...f(i) })), go = (s) => { for (let i = 0; i < s * 10; i++) b.update(0.1, i / 10); };
    const drawn = () => { let n = 0; ctx.scene.traverseVisible((o) => { if (o.isMesh || o.isPoints || o.isSprite || o.isLine) n++; for (const m of [o.material].flat()) if (m?.map && !isSharedTexture(m.map) && !left.has(m.map)) { left.add(m.map); m.map.addEventListener("dispose", () => left.delete(m.map)); } }); return n; };
    for (const f of [() => ({ working: 1, failed: 0 }), () => ({ working: 23, failed: 0 }), () => ({ working: 0, failed: 999 }), (i) => ({ working: i % 9, failed: 1 + i % 3 })]) { const l = list(f); b.set(l); go(2); const n = drawn(); assert.ok(n <= 20 + 2 * l.length, `${n} drawn objects for ${l.length} people; use instanced meshes`); }
    b.set([]); go(10); b.dispose(); assert.equal(ctx.scene.children.length, 0, "something stays in the scene after dispose"); assert.equal(left.size, 0, `${left.size} textures were never disposed`);
  });
  rule("few draw calls", () => drawn(0, (p, shell) => {
    let n = 0; shell.group.traverseVisible((o) => { if (o.isMesh || o.isPoints || o.isSprite || o.isLine) n++; });
    assert.ok(n < 150, `the shell is ${n} drawn objects; merge what never moves (sdk.shapes.bake), 150 is the most`);
  }));
  return rules;
}
const context = (T) => ({ scene: new T.Scene(), lights: new LightRegistry(), fader: new Fader(), weather: { name: "day", roofs: [] }, now: () => new Date(2026, 11, 4, 12, 0) });
/** Whether an object and everything above it is visible. */
const shown = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
/** The camera as the office opens. */
export function firstView(T, p) {
  const h = p.scale?.home, target = new T.Vector3(...(h?.target ?? [p.center.x, CAMERA.target[1], p.center.z])), cam = new T.PerspectiveCamera(CAMERA.fov, 1.6, 0.5, 800);
  cam.position.copy(h ? new T.Vector3(...h.position) : new T.Vector3(...CAMERA.position).sub(new T.Vector3(...CAMERA.target)).multiplyScalar(deriveView(boundsOf(p)).s).add(target));
  cam.lookAt(target); cam.updateMatrixWorld(true); return cam;
}
