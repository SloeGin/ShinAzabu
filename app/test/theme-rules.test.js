// The rules about how a theme looks (tools/theme-kit/rules.mjs): each one catches the fault it is there for.
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { corridorTheme } from "./corridor-theme.js";
import { rulesFor, three } from "../../tools/theme-kit/rules.mjs";

const T = await three();
const box = (g, [w, h, d], [x, y, z], color = 0x808080) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color })); m.position.set(x, y, z); g.add(m); return m; };
/** The corridor with something added to its shell or changed in its plan. */
const withShell = (change) => ({ ...corridorTheme, buildShell: (ctx, plan, opts) => { const s = corridorTheme.buildShell(ctx, plan, opts); change(s.group, plan); return s; } });
const withPlan = (change) => ({ ...corridorTheme, arrange: (...q) => { const a = corridorTheme.arrange(...q); change(a); return a; } });
const sofa = (g, p, back) => { const z = p.center.z; box(g, [2, 0.49, 1], [p.center.x, 0.245, z]); return z + 0.52 - back; };
const sofaTheme = (back) => { const t = withPlan((a) => { a.spots.push({ id: "s", kind: "sofa", pos: [a.center.x, a.center.z + 0.52 - back], facing: 0, sit: true, seatY: 0.49, front: [a.center.x, a.center.z + 1], via: [] }); });
  return { ...t, buildShell: withShell((g, p) => sofa(g, p, back)).buildShell }; };

/** The corridor with a board for the usage. keep: the faulty one leaves old textures behind; min: … or needs that many. */
const withUsage = ({ keep = false, min = 0 } = {}) => ({ ...corridorTheme, buildShell: (ctx, plan, opts) => {
  const s = corridorTheme.buildShell(ctx, plan, opts), dispose = s.dispose; let m = null;
  const drop = () => { if (!m) return; s.group.remove(m); m.geometry.dispose(); m.material.dispose(); if (!keep) m.material.map.dispose(); m = null; };
  return { ...s, setUsage(l) { if (l.length < min) throw new Error("no usage"); drop(); if (!l.length) return; m = box(s.group, [1, 1, 0.1], [plan.center.x, 2, plan.center.z]); m.material.map = new T.CanvasTexture(document.createElement("canvas")); }, dispose() { drop(); dispose(); } };
} });
/** The corridor with something of its desks replaced: change(desks, scene) → the new functions. */
const withDesks = (change) => ({ ...corridorTheme, buildDesks: (ctx, ...q) => { const d = corridorTheme.buildDesks(ctx, ...q); return { ...d, ...change(d, ctx.scene) }; } });
const FAULTS = {
  "no two faces lie in one plane, where they would flicker": withShell((g, p) => { box(g, [1, 1, 1], [p.center.x, 0.5, p.center.z], 0xaa0000); box(g, [1, 1, 0.5], [p.center.x + 0.5, 0.5, p.center.z], 0x00aa00); }),
  "legs hang free before a sofa": sofaTheme(0.3),
  "feet do not go through the floor": withPlan((a) => { a.secretary = { ...a.secretary, seatY: 0.3 }; }),
  "signs are big enough to click": { ...corridorTheme, buildDesks: (...q) => { const d = corridorTheme.buildDesks(...q); return { ...d, pickSign: (ray) => { const h = d.pickSign(ray); return h && ray.ray.at(h.distance, new T.Vector3()).y < 0.1 ? h : null; } }; } },
  "where the shell shows the usage, it takes none to three, and frees what it drew": withUsage({ keep: true }),
  "where the theme shows working buddies, it takes one to many, stays cheap, and frees what it drew": { ...corridorTheme, buildBuddies: (ctx) => ({ set(l) { if (l.length) box(ctx.scene, [0.1, 0.1, 0.1], [0, 3, 0]); }, update() {}, dispose() {} }) },
  "nobody walks through a sign": withPlan((a) => { for (const z of Object.values(a.zones)) { const d = z.deskList[0]; z.sign = { ...z.sign, pos: [d.chair[0], (d.chair[1] + d.approach[1]) / 2] }; } }),
  "nothing hides the secretary": withShell((g, p) => box(g, [2.5, 2.2, 0.2], [p.secretary.pos[0] + 0.5, 1.1, p.secretary.pos[1] + 1])),
  "large surfaces do not glow": withShell((g, p) => box(g, [6, 0.02, 6], [p.center.x, 0.02, p.center.z], 0xffffff)),
  "the whole floor is in the first view": { ...corridorTheme, arrange: (...q) => { const a = corridorTheme.arrange(...q), { home } = a.scale; return { ...a, scale: { ...a.scale, home: { ...home, position: home.position.map((v, i) => home.target[i] + (v - home.target[i]) * 0.6) } } }; } },
  "instanced meshes that share a material all have colours of their own, or none has": withShell((g) => {
    const T = globalThis.THREE, m = new T.MeshBasicMaterial(), many = () => { const o = new T.InstancedMesh(new T.BoxGeometry(0.1, 0.1, 0.1), m, 1); g.add(o); return o; };
    many(); many().setColorAt(0, new T.Color(0xff0000));
  }),
  "few draw calls": withShell((g, p) => { for (let i = 0; i < 200; i++) box(g, [0.1, 0.1, 0.1], [p.center.x + i * 0.013, 3 + i * 0.017, p.center.z]); }),
};
/** The corridor with its group places changed: change(place, its number, the arrangement). */
const withPlaces = (change) => withPlan((a) => { Object.values(a.groups).forEach((g, i) => change(g, i, a)); });
Object.assign(FAULTS, {
  "groups: how many places and seats is said in whole numbers": { ...corridorTheme, groups: { most: 0, seats: 6 } },
  "groups: each has its place on every page, with a seat for every member": withPlaces((g) => { g.seats = g.seats.slice(0, 4); }),
  "groups: every seat can be reached from the doors and from every desk, and has room": withPlaces((g) => { g.seats[2] = { ...g.seats[2], chair: [g.seats[0].chair[0] + 0.3, g.seats[0].chair[1]] }; }),
  "groups: their places keep clear of everything else and inside the floor": withPlaces((g, i, a) => { const z = Object.values(a.zones)[0]; if (z) g.rect = { ...z.rect }; }),
  "groups: a group that comes, grows, shrinks or goes moves no other group": { ...corridorTheme, arrange: (n, p, o) => { const a = corridorTheme.arrange(n, p, o), by = o.groups.reduce((s, g) => s + g.members, 0) * 0.01; for (const g of Object.values(a.groups)) g.rect = { ...g.rect, x0: g.rect.x0 + by }; return a; } },
  "groups: a group that comes, grows or goes moves no space": { ...corridorTheme, arrange: (n, p, o) => { const a = corridorTheme.arrange(n, p, o), by = o.groups.length * 0.1; for (const z of Object.values(a.zones)) for (const d of z.deskList) d.pos = [d.pos[0] + by, d.pos[1]]; return a; } },
  "groups: no two faces of their places lie in one plane": withDesks((d, scene) => ({ setState(p, ...q) { const r = d.setState(p, ...q); for (const g of Object.values(p.groups)) { const m = box(scene, [1, 0.06, 1], [g.seats[0].chair[0], 0.76, g.seats[0].chair[1]], 0x123456); m.name = "flicker"; box(m, [1, 0.06, 0.5], [0.3, 0, 0], 0x654321); } return r; } })),
  "groups: a sign one can click, a place that follows who is there, and nothing left behind": withDesks((d) => ({ pickGroup: () => null })),
});
for (const [name, faulty] of Object.entries(FAULTS)) test(`rule: ${name}`, async () => {
  const of = (theme) => { const r = rulesFor(theme).find((x) => x.name === name); assert.ok(r, "rule not found"); return r; };
  await of(corridorTheme).run();
  await assert.rejects(async () => of(faulty).run(), { name: "AssertionError" });
});
test("the group rules: a texture left behind is found; a theme without places for groups keeps them all", async () => {
  const leaky = withDesks((d, scene) => { let m = null; return { setState(p, ...q) { if (m) { scene.remove(m); m = null; } if (Object.keys(p.groups).length) { m = box(scene, [0.1, 0.1, 0.1], [0, 5, 0]); m.material.map = new T.CanvasTexture(document.createElement("canvas")); } return d.setState(p, ...q); }, dispose() { if (m) scene.remove(m); d.dispose(); } }; });
  await assert.rejects(async () => rulesFor(leaky).find((r) => r.name.startsWith("groups: a sign one can click")).run(), /never disposed/);
  const { groups, ...none } = corridorTheme; assert.ok(groups);
  for (const r of rulesFor(none).filter((x) => x.name.startsWith("groups:"))) await r.run();
});
test("rule: a sofa one sits on the edge of is fine", async () => { await rulesFor(sofaTheme(0)).find((x) => x.name === "legs hang free before a sofa").run(); });

test("the usage rule: a shell that shows it well keeps the rule, one that cannot show none breaks it", async () => {
  const of = (theme) => rulesFor(theme).find((r) => r.name.startsWith("where the shell shows the usage"));
  await of(withUsage()).run(); await of(corridorTheme).run();
  await assert.rejects(async () => of(withUsage({ min: 1 })).run(), /no usage/);
});

/** The corridor with its tall mod place `w` along x and `d` along z about the same middle, looking to `facing`. */
const withModPlace = (w, d, facing) => withPlan((a) => { const { box: b } = a.modSlots.meeting, x = (b.x0 + b.x1) / 2, z = (b.z0 + b.z1) / 2, box = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 }; a.modSlots = { ...a.modSlots, meeting: { box, plot: box, facing } }; });
test("a mod place turned by 90° has its box turned with it", async () => {
  const check = (w, d, facing) => rulesFor(withModPlace(w, d, facing)).find((r) => r.name.startsWith("mod slots")).run();
  for (const f of [0, Math.PI]) await check(3.8, 3, f);
  for (const f of [Math.PI / 2, -Math.PI / 2]) await check(3, 3.8, f);
  for (const [w, d, f] of [[3, 3.8, 0], [3.8, 3, Math.PI / 2], [3.8, 3.8, 0], [3.8, 3, Math.PI / 4]]) await assert.rejects(async () => check(w, d, f), /meeting/, `${w} × ${d}, ${f}`);
});
