// The smallest complete theme, in plain boxes: a long bay that grows to the right in steps, spaces in single rows on both sides of a
// corridor, one door at the far end, no idle spots, one light. The office's tests use it too: if something shared needs more than
// the theme interface says, this theme breaks. Start from it, then make it a place.

/** @typedef {import("../../../app/renderer/contracts/theme.d.ts").Theme} Theme */
/** @typedef {import("../../../app/renderer/contracts/theme.d.ts").ArrangedZone} Zone */
/** @typedef {import("../../../app/renderer/contracts/theme.d.ts").SpaceNeed} SpaceNeed */
/** @typedef {{ page: number, side: number, u: number, len: number }} At  where a space is: u from the first desk place, side −1 | 1 */

const LENGTHS = [24, 36, 48, 60], DEPTH = 14, LEFT = -12;          // the left end stays at x = −12
const HEAD = 7.5, TAIL = 4, GAP = 0.8, DESK_W = 1.4, PAD = 0.4;     // before and after the desks; between spaces; a desk; a space's margin
const GROUPS = { most: 2, seats: 6 };                               // groups meet at tables in the middle of the corridor, one behind the other
const room = (len) => len - HEAD - TAIL;
const LAST = room(LENGTHS[LENGTHS.length - 1]);

/** Put every space somewhere: where it was if it can, else at the first free place. @param {SpaceNeed[]} needs @param {Record<string, At>} was @param {SpaceNeed[]} ghosts */
function place(needs, was, ghosts) {
  /** @type {(At & { id: string })[]} */ const used = [];
  /** @type {Record<string, At>} */ const at = {};
  const free = (/** @type {At} */ a) => a.u >= 0 && a.u + a.len <= LAST && used.every((b) => b.page !== a.page || b.side !== a.side || a.u >= b.u + b.len + GAP - 1e-6 || b.u >= a.u + a.len + GAP - 1e-6);
  const put = (/** @type {string} */ id, /** @type {At} */ a) => { used.push({ id, ...a }); at[id] = a; };
  const len = (/** @type {SpaceNeed} */ n) => n.desks * DESK_W + 2 * PAD;
  const rest = [];
  const grows = (/** @type {SpaceNeed} */ n) => Number(!!was[n.id] && len(n) > was[n.id].len);       // those stay clear of everybody else's place
  for (const n of [...needs].sort((a, b) => grows(a) - grows(b))) { const w = was[n.id], a = w && { ...w, len: len(n) }; if (a && free(a)) put(n.id, a); else rest.push(n); }
  for (const g of ghosts) { const a = /** @type {At | undefined} */ (g.own); if (a && free(a)) used.push({ id: "", ...a }); }
  for (const n of rest) {
    const L = len(n);
    /** @type {At[]} */ const tries = [];
    const pages = 1 + Math.max(0, ...used.map((b) => b.page + 1));
    for (let page = 0; page < pages; page++) for (const side of [-1, 1])
      for (const u of [0, ...used.filter((b) => b.page === page && b.side === side).map((b) => b.u + b.len + GAP)]) tries.push({ page, side, u: Math.round(u * 1000) / 1000, len: L });
    put(n.id, /** @type {At} */ (tries.filter(free).sort((a, b) => a.page - b.page || a.u - b.u || a.side - b.side)[0]));
  }
  return at;
}
const lengthFor = (/** @type {At[]} */ all, least = 0) => LENGTHS.find((l) => l >= least && all.every((a) => a.u + a.len <= room(l) + 1e-6)) ?? LENGTHS[LENGTHS.length - 1];

/** @type {Theme["arrange"]} */
function arrange(needs, prev, opts) {
  const { x: ox, z: oz } = opts.center;
  /** @type {Record<string, At>} */
  const was = { .../** @type {any} */ (prev?.own)?.at };
  for (const n of needs) if (n.own) was[n.id] = /** @type {At} */ (n.own);
  let at = place(needs, was, opts.away);
  const bare = place(needs, was, []), size = (/** @type {Record<string, At>} */ m) => [Math.max(0, ...Object.values(m).map((a) => a.page)), lengthFor(Object.values(m))];
  if (size(at).join() !== size(bare).join()) at = bare;                     // an empty place is kept only while it costs nothing
  const pages = 1 + Math.max(0, ...Object.values(at).map((a) => a.page)), page = Math.max(0, Math.min(pages - 1, opts.page));
  const w = lengthFor(Object.values(at), opts.minFloor?.w), left = LEFT + ox, right = left + w;
  /** @type {Record<string, Zone>} */ const zones = {};
  const obstacles = [];
  for (const n of needs) {
    const a = at[n.id];
    if (a.page !== page) continue;
    const x0 = left + HEAD + a.u, z = (/** @type {number} */ v) => oz + a.side * v;
    const deskList = Array.from({ length: n.desks }, (_, slot) => {
      const x = x0 + PAD + DESK_W * (slot + 0.5);
      return { slot, pos: /** @type {[number, number]} */ ([x, z(5.4)]), facing: a.side < 0 ? Math.PI : 0, chair: /** @type {[number, number]} */ ([x, z(4.4)]), seatY: 0.5,
        stand: /** @type {[number, number]} */ ([x + 0.5, z(4.2)]), approach: /** @type {[number, number]} */ ([x, z(3)]) };
    });
    zones[n.id] = { id: n.id, desks: n.desks, deskList, own: a,
      rect: { x0, x1: x0 + a.len, z0: Math.min(z(3.6), z(6.2)), z1: Math.max(z(3.6), z(6.2)) }, sign: { pos: [x0 + 0.2, z(3.7)], facing: 0 } };
    for (const d of deskList) obstacles.push({ name: `desk:${n.id}:${d.slot}`, x0: d.pos[0] - 0.6, x1: d.pos[0] + 0.6, z0: d.pos[1] - 0.4, z1: d.pos[1] + 0.4 });
  }
  const slot = (/** @type {number} */ side) => {
    const box = { x0: left + 1, x1: left + 4.8, z0: oz + (side < 0 ? -5.5 : 2.5), z1: oz + (side < 0 ? -2.5 : 5.5) };
    obstacles.push({ name: "slot", ...box });
    return { box, plot: box, facing: side < 0 ? 0 : Math.PI };
  };
  const modSlots = { near: slot(1), meeting: slot(-1) };
  /** @type {Record<string, import("../../../app/renderer/contracts/theme.d.ts").ArrangedGroup>} */ const groups = {};
  const taken = opts.groups.map((g) => g.own);
  for (const g of opts.groups) {
    const i = /** @type {number} */ (g.own ?? [0, 1].find((k) => !taken.includes(k))); taken.push(i);       // the first or the second table, and that one for good
    const x = left + 9.5 + i * 5;
    const seats = Array.from({ length: GROUPS.seats }, (_, k) => {
      const at = (/** @type {number} */ z, dx = 0) => /** @type {[number, number]} */ ([x + ((k >> 1) - 1) * 0.9 + dx, oz + (k % 2 ? -z : z)]);
      return { chair: at(0.9), facing: k % 2 ? 0 : Math.PI, seatY: 0.5, stand: at(1.05, 0.45), approach: at(1.4) };
    });
    groups[g.id] = { id: g.id, rect: { x0: x - 2, x1: x + 1.6, z0: oz - 1.3, z1: oz + 1.3 }, sign: { pos: [x - 1.75, oz], facing: 0 }, seats, own: i };
    obstacles.push({ name: `table:${g.id}`, x0: x - 1.4, x1: x + 1.4, z0: oz - 0.4, z1: oz + 0.4 }, { name: `sign:${g.id}`, x0: x - 2.1, x1: x - 1.4, z0: oz - 0.1, z1: oz + 0.1 });
  }
  const far = 0.4 + w * 0.03;                   // the camera steps back as the bay grows
  return {
    floor: { w, d: DEPTH }, center: { x: left + w / 2, z: oz }, page, pages, zones, groups, obstacles, modSlots,
    doors: [{ i: 0, inside: [right - 0.1, oz], outside: [right - 1, oz] }],
    waiting: Array.from({ length: 24 }, (_, i) => ({ pos: /** @type {[number, number]} */ ([right - 1.5 - 0.6 * (i % 4), oz + (i < 12 ? -1 : 1) * (1.5 + 0.6 * Math.floor((i % 12) / 4))]), facing: 0 })),
    spots: [], secretary: { pos: [left + 6, oz + 5], facing: Math.PI, seatY: 0.5, stand: [left + 6, oz + 4.2] },
    scale: { size: 24, shadow: w / 2 + 2, minDistance: 8, maxDistance: 90, closeUp: 28, home: { position: [left + w / 2 + 20 * far, 1 + 23 * far, oz + 34 * far], target: [left + w / 2, 1, oz] } },
    places: at, own: { at },
  };
}

export default function corridor(/** @type {any} */ sdk) {
  const box = (/** @type {any} */ parent, /** @type {number[]} */ [w, h, d], /** @type {number[]} */ [x, y, z], color = 0xb9b2a4) => {
    const T = sdk.THREE, m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color }));
    m.position.set(x, y, z); parent.add(m); return m;
  };
  const empty = (/** @type {any} */ g) => { g.traverse((/** @type {any} */ o) => { o.geometry?.dispose(); o.material?.dispose(); }); g.parent?.remove(g); };

  /** @type {Theme["buildShell"]} */
  function buildShell(ctx, plan) {
    const T = sdk.THREE, group = new T.Group(), c = plan.center;
    ctx.scene.add(group);
    box(group, [plan.floor.w, 0.2, plan.floor.d], [c.x, -0.1, c.z]);
    const door = box(group, [0.1, 2, 1.4], [plan.doors[0].inside[0], 1, plan.doors[0].inside[1]]);
    const modEntry = box(group, [0.6, 1, 0.6], [plan.secretary.pos[0], 0.5, plan.secretary.pos[1] - 0.8], 0x3a68d4);
    const logo = box(group, [2.4, 0.8, 0.1], [c.x, 2, c.z - plan.floor.d / 2 + 0.1], 0x3a68d4);
    /** @type {Record<string, any>} */ const taken = {};
    return {
      group, outdoor: null, modEntry, logo,
      setDoorOpen(i, open) { if (i === 0) door.visible = !open; },
      setModSlot(which, spec) {
        if (!spec) { if (taken[which]) empty(taken[which]); taken[which] = null; return null; }
        if (!taken[which]) {
          const { box: b, facing } = plan.modSlots[which], g = taken[which] = new T.Group();
          g.position.set((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2); g.rotation.y = facing; group.add(g);
        }
        return taken[which];
      },
      modSlotGroup: (which) => taken[which] ?? null,
      pickModEntry(ray) { const hit = ray.intersectObject(modEntry, false)[0]; return hit ? { distance: hit.distance } : null; },
      update() {}, dispose() { empty(group); },
    };
  }

  const SCREEN = { off: 0x101010, idle: 0x406080, working: 0x40c0ff, blocked: 0xffa030, done: 0x50d080 };
  /** @type {Theme["buildDesks"]} */
  function buildDesks(ctx, first, { detail }) {
    const T = sdk.THREE, group = new T.Group();
    ctx.scene.add(group);
    /** @type {Map<string, any>} */ const units = new Map(), crates = new Map();          // a terminal's robot stands on a crate, not on a chair
    /** @type {Map<string, any>} */ const tables = new Map();
    let plan = first, desks = 0;
    const nearest = (/** @type {any} */ ray, /** @type {string} */ kind) => {
      const all = [...units.values()].flatMap((u) => u.children.filter((/** @type {any} */ o) => o.userData.kind === kind));
      return ray.intersectObjects(all, false)[0] ?? null;
    };
    const anchor = (/** @type {any} */ s) => ({ position: new T.Vector3(s.chair[0], s.seatY, s.chair[1]), facing: s.facing });
    /** A table for each group, one block a seat: lit while its member is there. */
    const showGroups = (/** @type {Record<string, import("../../../app/renderer/contracts/theme.d.ts").Group>} */ groups) => {
      for (const [id, u] of tables) if (!groups[id] || u.userData.key !== JSON.stringify([groups[id].rect, groups[id].color])) { empty(u); tables.delete(id); }
      for (const g of Object.values(groups)) {
        let u = tables.get(g.id);
        if (!u) {
          u = new T.Group(); u.userData = { key: JSON.stringify([g.rect, g.color]) }; group.add(u); tables.set(g.id, u);
          const x = (g.rect.x0 + g.rect.x1) / 2 + 0.2, z = (g.rect.z0 + g.rect.z1) / 2;
          box(u, [2.8, 0.7, 0.8], [x, 0.35, z], 0x8a8478).userData = { group: g.id };
          box(u, [0.6, 0.6, 0.1], [g.sign.pos[0], 0.6, g.sign.pos[1]], g.color).userData = { group: g.id };
          g.seats.forEach((s, i) => { box(u, [0.3, 0.06, 0.1], [s.chair[0], 0.76, z + Math.sign(s.chair[1] - z) * 0.25]).userData = { seat: i }; });
        }
        for (const o of u.children) if (o.userData.seat != null) { const m = g.members.find((y) => y.seat === o.userData.seat); o.visible = !!m; o.material.color.setHex(m?.here ? g.color : 0x55524c); }
      }
    };
    return {
      detail, get desks() { return desks; },
      setState(p, people, { force = false } = {}) {
        plan = p; desks = 0; showGroups(p.groups);
        const built = [], removed = [], state = new Map(people.map((x) => [String(x.address), x.state]));
        for (const [id, u] of units) if (force || JSON.stringify(p.zones[id]?.rect) !== u.userData.key || p.zones[id].desks !== u.userData.desks) { empty(u); units.delete(id); if (!p.zones[id]) removed.push(id); }
        for (const z of Object.values(p.zones)) {
          let u = units.get(z.id);
          if (!u) {
            u = new T.Group(); u.userData = { key: JSON.stringify(z.rect), desks: z.desks }; group.add(u); units.set(z.id, u); built.push(z.id);
            box(u, [0.8, 0.5, 0.1], [z.sign.pos[0], 0.4, z.sign.pos[1]], z.color).userData = { kind: "sign", room: z.id };
            for (const d of z.deskList) { box(u, [1.2, 0.7, 0.8], [d.pos[0], 0.35, d.pos[1]], 0x8a8478); box(u, [1, 0.05, 0.6], [d.pos[0], 0.75, d.pos[1]]).userData = { kind: "screen", slot: d.slot }; }
          }
          desks += z.desks;
          for (const o of u.children) if (o.userData.kind === "screen") {
            const who = z.deskList[o.userData.slot].occupant, s = who == null || !z.online ? "off" : state.get(who) ?? "idle";
            o.userData.address = who; o.material.color.setHex(SCREEN[/** @type {keyof typeof SCREEN} */ (s)] ?? SCREEN.idle);
          }
        }
        const robots = new Map(people.filter((x) => x.kind === "terminal" && p.seats[x.address]).map((x) => [String(x.address), p.seats[x.address]]));
        for (const [a, m] of crates) if (!robots.has(a)) { group.remove(m); crates.delete(a); }
        for (const [a, s] of robots) {
          if (!crates.has(a)) { const m = sdk.stands.standMesh(sdk.stands.standFor(a)); group.add(m); crates.set(a, m); }
          crates.get(a).position.set(s.chair[0], 0, s.chair[1]); crates.get(a).rotation.y = s.facing + Math.PI;
        }
        return { built, removed };
      },
      seatAnchor(address) { const s = plan.seats[address]; return s ? anchor(s) : null; },
      deskAnchor(zone, slot) { const d = plan.zones[zone]?.deskList[slot]; return d ? anchor(d) : null; },
      pickScreen(ray) { const h = nearest(ray, "screen"); return h?.object.userData.address ? { address: h.object.userData.address, distance: h.distance } : null; },
      pickSign(ray) { const h = nearest(ray, "sign"); return h ? { room: h.object.userData.room, distance: h.distance } : null; },
      pickGroup(ray) { const h = ray.intersectObjects([...tables.values()].flatMap((u) => u.children.filter((/** @type {any} */ o) => o.userData.group)), false)[0]; return h ? { group: h.object.userData.group, distance: h.distance } : null; },
      outline: () => null, update() {}, dispose() { for (const m of crates.values()) group.remove(m); empty(group); units.clear(); tables.clear(); crates.clear(); },
    };
  }

  const cabin = Object.freeze({
    key: "cabin", sky: ["#000008", "#000010", "#000018"], skyMid: 0.5, fog: { color: 0x000010, density: 0.001 },
    ambient: { color: 0xffffff, intensity: 0.6 }, hemi: { sky: 0xffffff, ground: 0x8090a0, intensity: 0.3 },
    dir: { color: 0xffffff, intensity: 0.5, position: [-6, 18, 12], shadow: true }, particles: null,
  });
  return {
    slotNames: { near: { zh: "甲", en: "A" }, meeting: { zh: "乙", en: "B" } }, weatherHint: { zh: "没有天气", en: "No weather" },
    slots: { max: 8, step: 1, distance: (a, b) => Math.abs(a - b) }, groups: GROUPS, arrange,
    shellKey: (p) => `${p.floor.w}@${p.center.x},${p.center.z}`,
    look: { presets: { cabin }, aliases: { day: "cabin" }, choose: () => ({ name: "cabin", overlay: null }), daylight: { cabin: 1 }, sticker: { cabin: [0.75, 0.76, 0.78] }, modPalette: { ...sdk.MOD_PALETTE, wood: 0xe6e1d7 } },
    buildShell, buildDesks,
  };
}
