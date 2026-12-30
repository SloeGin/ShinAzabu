// The spaceship's tables for groups: a white table with a lit rim on a plate of the group's colour. Over its middle floats a ring with a
// dot for every member, bright while they are here. The furniture is one baked group; plates, dots and the sign are redrawn when
// somebody comes or goes.
import { toonMat, basic, ctex, cy, decal, vplane, FONT_SANS } from "../../scene/style.js";
import { TABLE } from "../shared/capsule.js";
import { namePlate, headcount, liveKey } from "../shared/nameplate.js";
import { C, LIT, add, box, group, rrect, slab, flat, chair, bake, free } from "./kit.js";
import { signWidth } from "./arrange.js";
import { SIGN, colours, darker } from "./desks.js";

const PI = Math.PI, R = () => globalThis.THREE, TOP = 0.77;

function signTexture(g, w) {
  return ctex(Math.round(280 * (w / SIGN.h)), 280, (k, W, H) => {
    const a = Math.min(230, W * 0.36); k.fillStyle = darker(g.color, 0.34); k.fillRect(0, 0, W, H); k.fillStyle = darker(g.color, 0.95); k.fillRect(0, 0, a, H); k.fillRect(0, H - 14, W, 14);
    k.textBaseline = "middle"; k.textAlign = "center"; k.fillStyle = "#141a2a"; k.font = `800 92px ${FONT_SANS}`; k.fillText(headcount(g), a / 2, H / 2, a - 20);
    k.textAlign = "left"; k.fillStyle = "#ffffff"; const room = W - a - 48; let q = 138; do { k.font = `800 ${q}px ${FONT_SANS}`; q -= 4; } while (q > 46 && k.measureText(g.name).width > room); k.fillText(g.name, a + 24, H / 2, room);
  });
}

function buildTable(parent, g, pick) {
  const T = R(), root = group(parent), { straight: L, middle: [cx, cz] } = g.table, k = colours({ online: true, color: g.color });
  root.name = `group ${g.id}`;
  const cap = (r, S) => rrect(L + 2 * r, 2 * r, r, 0, 0, S);
  flat(root, cap(TABLE.half), decal(toonMat({ color: k.plate })), cx, 0.01, cz).name = "floor";
  const edge = cap(TABLE.half); edge.holes.push(cap(TABLE.half - 0.08, T.Path)); flat(root, edge, basic(k.deep), cx, 0.016, cz).name = "floor";
  for (const u of L > 1.5 ? [-L / 2, L / 2] : [0]) { cy(root, 0.42, 0.5, 0.1, k.deep, cx + u, 0, cz, 0.012, 40); cy(root, 0.2, 0.34, 0.6, k.white, cx + u, 0.1, cz, 0.014, 40); }
  slab(root, L + 2 * TABLE.top, 0.09, 2 * TABLE.top, TABLE.top, k.white, cx, TOP - 0.09, cz, 0.016);
  const rim = cap(TABLE.top - 0.08); rim.holes.push(cap(TABLE.top - 0.115, T.Path)); flat(root, rim, basic(LIT), cx, TOP + 0.004, cz);
  cy(root, 0.23, 0.23, 0.008, basic(0x24508f), cx, TOP, cz, 0, 40);
  for (const s of g.seats) chair(root, s.chair[0], s.chair[1], s.facing, toonMat({ color: k.deep }));
  const soft = parseInt(darker(g.color, 0.72).slice(1), 16);          // as light as a colour can be without a blaze around it
  const beam = add(root, new T.CylinderGeometry(0.36, 0.2, 0.5, 40, 1, true), new T.MeshBasicMaterial({ color: soft, transparent: true, opacity: 0.2, depthWrite: false, side: T.DoubleSide }), false); beam.position.set(cx, TOP + 0.26, cz); beam.userData.live = true;
  const halo = add(root, new T.TorusGeometry(0.36, 0.014, 8, 56), basic(soft), false); halo.rotation.x = PI / 2; halo.position.set(cx, TOP + 0.51, cz);
  const sw = signWidth(g.rect), s = group(root, g.sign.pos[0], SIGN.y, g.sign.pos[1]); s.rotation.x = -SIGN.lean;
  box(s, sw, SIGN.h, 0.07, k.white, 0, 0, 0, 0.012); slab(root, sw - 0.3, 0.07, 0.24, 0.1, k.deep, g.sign.pos[0], 0, g.sign.pos[1] - 0.1, 0.01);
  const face = vplane(s, sw - 0.06, SIGN.h - 0.05, new T.MeshBasicMaterial({ color: 0xe6e6e6 }), 0, SIGN.h / 2, 0.037); face.userData.live = true;
  const hitSign = new T.Mesh(new T.BoxGeometry(sw + 2 * SIGN.past, SIGN.h + 2 * SIGN.past, 0.5), pick); hitSign.position.y = SIGN.h / 2; s.add(hitSign);
  const hitTop = new T.Mesh(new T.BoxGeometry(L + 2 * TABLE.top, 0.2, 2 * TABLE.top), pick); hitTop.position.set(cx, TOP, cz); root.add(hitTop);
  for (const h of [hitSign, hitTop]) h.userData = { live: true, group: g.id };
  bake(root, "table");
  let shown = null, live = null;
  return {
    hits: [hitSign, hitTop],
    show(now) {
      const key = liveKey(now); if (key === shown) return; shown = key;
      face.material.map?.dispose(); face.material.map = signTexture(now, sw); face.material.needsUpdate = true;
      if (live) free(live); live = group(root); live.userData.live = true;
      now.members.forEach((m, i) => {
        const a = (i / now.members.length) * PI * 2, dot = add(live, new T.SphereGeometry(0.05, 14, 10), basic(m.here ? LIT : 0x6d7690), false); dot.position.set(cx + 0.36 * Math.sin(a), TOP + 0.51, cz + 0.36 * Math.cos(a));
        const seat = m.seat == null ? null : now.seats[m.seat]; if (seat) namePlate(live, m, seat.plate[0], TOP + 0.006, seat.plate[1], seat.out, now.color);
      });
      bake(live, "plate");
    },
    corners() { face.updateWorldMatrix(true, false); const out = []; for (const x of [-sw / 2, sw / 2]) for (const y of [-SIGN.h / 2, SIGN.h / 2]) for (const q of [-0.07, 0]) out.push(new T.Vector3(x, y, q).applyMatrix4(face.matrixWorld)); return out; },
    dispose() { for (const h of [hitSign, hitTop]) { h.geometry.dispose(); h.parent.remove(h); } free(root); },
  };
}

/** → { setState(plan), pick(ray) → { group, distance } | null, corners(id): the sign's, dispose } */
export function createTables(parent) {
  const units = new Map(), pick = new (R().MeshBasicMaterial)({ visible: false }), keyOf = (g) => JSON.stringify([g.rect, g.sign, g.table, g.color]);
  return {
    setState(plan) {
      const now = plan.groups ?? {};
      for (const [id, u] of units) if (!now[id] || u.key !== keyOf(now[id])) { u.table.dispose(); units.delete(id); }
      for (const g of Object.values(now)) { if (!units.has(g.id)) units.set(g.id, { key: keyOf(g), table: buildTable(parent, g, pick) }); units.get(g.id).table.show(g); }
    },
    pick(ray) { const h = units.size ? ray.intersectObjects([...units.values()].flatMap((u) => u.table.hits), false)[0] : null; return h ? { group: h.object.userData.group, distance: h.distance } : null; },
    corners: (id) => units.get(id)?.table.corners() ?? null,
    dispose() { for (const u of units.values()) u.table.dispose(); units.clear(); pick.dispose(); },
  };
}
