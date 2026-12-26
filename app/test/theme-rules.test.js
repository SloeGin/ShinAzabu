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
const FAULTS = {
  "no two faces lie in one plane, where they would flicker": withShell((g, p) => { box(g, [1, 1, 1], [p.center.x, 0.5, p.center.z], 0xaa0000); box(g, [1, 1, 0.5], [p.center.x + 0.5, 0.5, p.center.z], 0x00aa00); }),
  "legs hang free before a sofa": sofaTheme(0.3),
  "feet do not go through the floor": withPlan((a) => { a.secretary = { ...a.secretary, seatY: 0.3 }; }),
  "signs are big enough to click": { ...corridorTheme, buildDesks: (...q) => { const d = corridorTheme.buildDesks(...q); return { ...d, pickSign: (ray) => { const h = d.pickSign(ray); return h && ray.ray.at(h.distance, new T.Vector3()).y < 0.1 ? h : null; } }; } },
  "where the shell shows the usage, it takes none to three, and frees what it drew": withUsage({ keep: true }),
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
for (const [name, faulty] of Object.entries(FAULTS)) test(`rule: ${name}`, async () => {
  const of = (theme) => { const r = rulesFor(theme).find((x) => x.name === name); assert.ok(r, "rule not found"); return r; };
  await of(corridorTheme).run();
  await assert.rejects(async () => of(faulty).run(), { name: "AssertionError" });
});
test("rule: a sofa one sits on the edge of is fine", async () => { await rulesFor(sofaTheme(0)).find((x) => x.name === "legs hang free before a sofa").run(); });

test("the usage rule: a shell that shows it well keeps the rule, one that cannot show none breaks it", async () => {
  const of = (theme) => rulesFor(theme).find((r) => r.name.startsWith("where the shell shows the usage"));
  await of(withUsage()).run(); await of(corridorTheme).run();
  await assert.rejects(async () => of(withUsage({ min: 1 })).run(), /no usage/);
});
