// The train's work places (contracts/theme.d.ts Desks): tables with benches face to face for spaces, salons for groups, and what stands in
// the free ends of the later carriages. Each is one baked group and is built anew only when it changes; screens and signs stay live.
import { bx, cy, ic, basic, toon, toonMat, decal } from "../../scene/style.js";
import { standFor, standMesh } from "../../scene/stands.js";
import { headcount } from "../shared/nameplate.js";
import { makeLeafKit } from "../shared/plants.js";
import { C, T1, group, slab, upright, flat, rrect, bake, free, armchair, cup, tableLamp } from "./kit.js";
import { patternKit } from "./patterns.js";
import { createScreens, STATES } from "./screens.js";
import { buildSign } from "./sign.js";
import { DECOR } from "./rooms.js";
import { SIGN, SEAT_Y } from "./arrange.js";

const PI = Math.PI, OFFLINE = 0x777777, LAMP = 0xe8c98a, LID = [0.66, 0.42];
const mix = (a, b, k) => new (globalThis.THREE.Color)(a).lerp(new (globalThis.THREE.Color)(b), k).getHex();

/** A bench for one that looks along +z of its group; the cushion ends at z = 0. */
function bench(p, x, z, facing, cloth) {
  const w = 1.0, g = group(p, x - 0.025 * Math.sin(facing), 0, z, facing); bx(g, w, 0.266, 0.5, C.wood, 0, 0.036, -0.33, T1); slab(g, w, 0.18, 0.56, 0.06, C.green, 0, 0.32, -0.28, T1);
  const b = group(g, 0, 0.48, -0.56); b.rotation.x = -0.1; upright(b, (q) => rrect(w + 2 * q, 0.13 + 2 * q, 0.05), 0.62, C.green, 0, 0, 0, T1); bx(b, w + 0.06, 0.07, 0.18, C.woodLight, 0, 0.625, 0, T1);
  bx(b, w * 0.66, 0.26, 0.15, cloth, 0, 0.34, 0.002); for (const s of [-1, 1]) bx(b, 0.03, 0.4, 0.14, C.greenDark, s * w * 0.36, 0.06, 0.002);
}

/** One space. robots: the slots where an office terminal's robot stands, on a crate instead of a bench. */
function buildSpace(root, plan, z, robots, { pick, patterns, screens }) {
  const T = globalThis.THREE, g = group(root), oz = plan.center.z, half = z.desks <= 2, color = z.online ? z.color : OFFLINE, stands = []; g.name = `space ${z.id}`;
  bx(g, z.rect.x1 - z.rect.x0 - 0.1, 0.012, 2.2, mix(color, 0x5a4038, 0.62), (z.rect.x0 + z.rect.x1) / 2, 0.004, oz - 1.62);
  for (const t of z.tables) {
    slab(g, t.wide, 0.055, 2.16, 0.05, C.woodLight, t.x, 0.7, oz - 1.63, T1); bx(g, t.wide - 0.12, 0.03, 0.02, C.brass, t.x, 0.712, oz - 0.545);
    for (const s of [-2.3, -0.85]) { cy(g, 0.05, 0.05, 0.622, C.brass, t.x, 0.055, oz + s, 0.008, 10); cy(g, 0.17, 0.2, 0.03, C.woodDark, t.x, 0.026, oz + s, 0.008, 14); }
    tableLamp(g, t.x, 0.77, oz - 2.55, basic(LAMP));
  }
  const cells = z.deskList.map((d) => {
    const f = Math.sin(d.facing) > 0 ? 1 : -1, t = z.tables[d.slot >> 2];
    if (robots.has(d.slot)) { const [a] = Object.entries(plan.seats).find(([, s]) => s.zone === z.id && s.slot === d.slot) ?? []; const s = standMesh(standFor(a)); s.name = "stand"; s.position.set(d.chair[0], 0.018, d.chair[1]); s.rotation.y = d.facing + PI; root.add(s); stands.push(s); } else bench(g, d.chair[0], d.chair[1], d.facing, patterns.cloth());
    // the laptop: its screen toward the person
    const x = t.x - f * (half ? 0 : 0.13), lid = group(g, x, 0.77, d.chair[1], d.facing + PI); bx(lid, 0.3, 0.03, 0.16, C.brass, 0, 0, -0.02, 0.006); bx(lid, 0.05, 0.08, 0.04, C.brass, 0, 0.03, -0.03); bx(lid, LID[0], LID[1], 0.05, C.woodDark, 0, 0.112, 0, 0.012);
    bx(g, 0.15, 0.016, 0.4, C.black, x - f * 0.18, 0.774, d.chair[1], 0.005);
    const face = new T.Mesh(new T.PlaneGeometry(0.57, 0.33), screens.faces.off); face.name = "screen"; face.position.set(0, 0.322, 0.039); face.userData = { live: true, zone: z.id, slot: d.slot }; lid.add(face);
    const hit = new T.Mesh(new T.BoxGeometry(0.75, 0.6, 0.3), pick); hit.position.set(0, 0.3, 0); hit.userData = { live: true }; lid.add(hit); return { slot: d.slot, face, hit };
  });
  const sign = buildSign(g, { x: z.sign.pos[0], y: 0.1, z: z.sign.pos[1], wide: half ? SIGN.half : SIGN.wide, tall: SIGN.tall, color, pick, data: { room: z.id } });
  bake(g, "desk"); return { group: g, cells, sign, dispose() { for (const s of stands) root.remove(s); free(g); } };
}

/** A salon: the sofa at the windows, a low table before it, in a long one two with a way between, and an armchair at each end. */
function buildSalon(root, plan, s, { pick }) {
  const T = globalThis.THREE, g = group(root), oz = plan.center.z, { x0, x1, row } = s.sofa, w = x1 - x0, cx = (x0 + x1) / 2, long = w + 2.4; g.name = `group ${s.id}`;
  flat(g, rrect(long, 2.3, 0.2), decal(toonMat({ color: 0x5a2a3a })), cx, 0.014, oz - 1.55); flat(g, rrect(long - 0.3, 2.0, 0.14), decal(toonMat({ color: 0x74384a })), cx, 0.022, oz - 1.55);
  const so = group(g, cx, 0, oz - 2.115); bx(so, w, 0.26, 0.5, C.woodDark, 0, 0.036, -0.3, T1); for (let i = 0; i < row / 2; i++) slab(so, 1.57, 0.2, 0.58, 0.07, C.velvet, -w / 2 + 0.8 + i * 1.6, 0.3, -0.29, T1);
  upright(group(so, 0, 0.48, -0.53), (e) => rrect(w + 2 * e, 0.13 + 2 * e, 0.06), 0.46, C.velvet, 0, 0, 0, T1); bx(so, w + 0.1, 0.06, 0.1, C.woodLight, 0, 0.948, -0.480, T1);
  for (let i = 0; i < row * 2; i++) for (const y of [0.62, 0.8]) ic(so, 0.018, C.gold, -w / 2 + 0.2 + i * (w - 0.4) / (row * 2 - 1), y, -0.455); for (const e of [-1, 1]) slab(so, 0.13, 0.6, 0.56, 0.05, C.velvetDark, e * (w / 2 + 0.09), 0.037, -0.3, T1);
  for (const c of s.seats) if (Math.abs(Math.sin(c.facing)) > 0.5) armchair(g, c.chair[0] - 0.025 * Math.sin(c.facing), c.chair[1], c.facing);
  const hits = [], hitOf = (o) => { o.userData = { live: true, group: s.id }; hits.push(o); return o; };
  for (const t of s.tables) {
    const tw = t.x1 - t.x0, m = (t.x0 + t.x1) / 2, n = Math.max(1, Math.round(tw / 0.8)); slab(g, tw, 0.05, 0.62, 0.14, C.woodLight, m, 0.56, oz - 1.25, T1); for (const a of [-1, 1]) for (const b of [-0.2, 0.2]) bx(g, 0.05, 0.52, 0.05, C.woodDark, m + a * (tw / 2 - 0.2), 0.03, oz - 1.25 + b);
    for (let i = 0; i < n; i++) cup(g, m + (i - (n - 1) / 2) * tw / n + 0.12, 0.632, oz - 1.4, i % 2 ? C.white : 0x9db7b0); tableLamp(g, m, 0.625, oz - 1.2, basic(LAMP));
    const h = hitOf(new T.Mesh(new T.BoxGeometry(tw, 0.3, 0.62), pick)); h.position.set(m, 0.6, oz - 1.25); g.add(h);
  }
  const sign = buildSign(g, { x: s.sign.pos[0], y: 0.06, z: s.sign.pos[1], wide: s.signWide, tall: 0.66, color: s.color, pick, data: { group: s.id } }); hits.push(sign.hit);
  bake(g, "salon"); return { group: g, sign, hits, dispose: () => free(g) };
}

/** @type {import("../../contracts/theme.d.ts").Theme["buildDesks"]} */
export function buildDesks(ctx, first, { detail = 3 } = {}) {
  const T = globalThis.THREE, root = group(ctx.scene), pick = new T.MeshBasicMaterial({ visible: false }), patterns = patternKit(), screens = createScreens(), leaves = makeLeafKit(), tools = { pick, patterns, screens };
  root.name = "tables";
  /** @type {Map<string, any>} */ const spaces = new Map(); /** @type {Map<string, any>} */ const salons = new Map(); /** @type {Map<string, any>} */ const byAddress = new Map();
  let plan = first, decor = null, decorKey = "[]", working = false, gone = false;
  /** Bring a set of built things to what the plan wants: [id, key, build]. → which were built and removed. */
  function follow(have, want, force) {
    const keys = new Map(want.map(([id, key]) => [id, key])), built = [], removed = [];
    for (const [id, u] of have) if (force || keys.get(id) !== u.key) { u.dispose(); have.delete(id); removed.push(id); }
    for (const [id, key, build] of want) if (!have.has(id)) { have.set(id, Object.assign(build(), { key })); built.push(id); }
    return { built, removed };
  }
  const nearest = (ray, list) => (gone || !list.length ? null : ray.intersectObjects(list, false)[0] ?? null);
  const anchor = (s, out) => ({ position: (out ?? new T.Vector3()).set(s.chair[0], SEAT_Y, s.chair[1]), facing: s.facing });
  return {
    detail, get desks() { return gone ? 0 : Object.values(plan.zones).reduce((n, z) => n + (spaces.has(z.id) ? z.desks : 0), 0); },
    setState(p, people, { force = false } = {}) {
      if (gone) return { built: [], removed: [] };
      plan = p ?? plan;
      const known = new Map((people ?? []).map((x) => [String(x.address), x])), seats = Object.entries(plan.seats), robots = {}, count = {}, who = new Map(seats.map(([a, s]) => [`${s.zone} ${s.slot}`, a]));
      for (const [a, s] of seats) if (known.get(a)?.kind === "terminal") (robots[s.zone] ??= new Map()).set(s.slot, a); else if (known.has(a)) count[s.zone] = (count[s.zone] ?? 0) + 1;
      const out = follow(spaces, Object.values(plan.zones).map((z) => { const r = robots[z.id] ?? new Map(); return [z.id, JSON.stringify([z.rect, z.desks, z.color, z.online, plan.center.z, [...r]]), () => buildSpace(root, plan, z, new Set(r.keys()), tools)]; }), force);
      follow(salons, Object.values(plan.groups ?? {}).map((g) => [g.id, JSON.stringify([g.rect, g.sofa, g.color, plan.center.z]), () => buildSalon(root, plan, g, tools)]), force);
      const now = JSON.stringify([plan.own.decor, plan.center.z]);
      if (now !== decorKey) { decorKey = now; if (decor) free(decor); decor = null; if (plan.own.decor.length) { decor = group(root); decor.name = "decor"; for (const d of plan.own.decor) DECOR[d.kind](group(decor, (d.x0 + d.x1) / 2, 0, plan.center.z), leaves); bake(decor); } }
      byAddress.clear(); working = false;
      for (const [id, s] of spaces) {
        const z = plan.zones[id]; s.sign.label(z.name ?? "", String(count[id] ?? 0));
        for (const c of s.cells) { const a = who.get(`${id} ${c.slot}`), x = a == null ? null : known.get(String(a)), state = !x || !z.online ? "off" : STATES.includes(x.state) ? x.state : "idle"; c.face.material = screens.faces[state]; working ||= state === "working"; c.hit.userData.address = x ? a : null; if (x) byAddress.set(a, c.hit); }
      }
      for (const [id, s] of salons) { const g = plan.groups[id]; s.sign.label(g.name ?? "", headcount(g)); }
      root.updateMatrixWorld(true);
      return out;
    },
    pickGroup(ray) { const h = nearest(ray, [...salons.values()].flatMap((s) => s.hits)); return h ? { group: h.object.userData.group, distance: h.distance } : null; },
    seatAnchor(address, out) { const s = plan.seats[address]; return s ? { ...anchor(s, out), zone: s.zone, slot: s.slot, chair: s.chair, desk: s.desk, approach: s.approach } : null; },
    deskAnchor(zone, slot) { const d = plan.zones[zone]?.deskList[slot]; return d ? { ...anchor(d), desk: d.pos } : null; },
    pickScreen(ray) { const h = nearest(ray, [...byAddress.values()]); return h ? { address: h.object.userData.address, distance: h.distance } : null; },
    pickSign(ray) { const h = nearest(ray, [...spaces.values()].map((s) => s.sign.hit)); return h ? { room: h.object.userData.room, distance: h.distance } : null; },
    outline(target) {
      const plain = (l) => l?.map(({ x, y, z }) => ({ x, y, z })) ?? null;
      if (target?.group != null) return plain(salons.get(target.group)?.sign.corners()); if (target?.sign != null) return plain(spaces.get(target.sign)?.sign.corners());
      const h = target?.computer != null ? byAddress.get(target.computer) : null; if (!h) return null;
      const out = []; for (const x of [-0.5, 0.5]) for (const y of [-0.19, 0.24]) for (const z of [-0.03, 0.04]) out.push(new T.Vector3(x * LID[0], y, z).applyMatrix4(h.matrixWorld)); return plain(out);
    },
    update(dt) { if (!gone && working) screens.update(dt); },
    dispose() { if (gone) return; gone = true; for (const m of [spaces, salons]) { for (const u of m.values()) u.dispose(); m.clear(); } if (decor) free(decor); byAddress.clear(); free(root); pick.dispose(); patterns.dispose(); screens.dispose(); leaves.dispose(); },
  };
}
