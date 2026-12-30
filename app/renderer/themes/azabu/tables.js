// The office's tables for groups: a wooden one on a rug of the group's colour, or the long table in the middle, which the shell draws and
// which only gets name plates and the group's name on its whiteboard. Each has an acrylic sign, like a space's.
import { toon, toonMat, ctex, cy, bx, vplane, FONT_SANS } from "../../scene/style.js";
import { add, group, rrect, slab, flat, bake, free } from "../shared/shapes.js";
import { TABLE } from "../shared/capsule.js";
import { namePlate, headcount, liveKey } from "../shared/nameplate.js";
import { zoneColor } from "../../layout.js";
import { LONG_TABLE } from "./tables-plan.js";

const R = () => globalThis.THREE, PI = Math.PI, hex = (c) => "#" + c.toString(16).padStart(6, "0");
const C = { border: 0xa89a82, stripe: 0xd8ccb4, dark: 0x2e3242, metal: 0x9aa0ad, wood: 0xa67e55, base: 0x6a5444, acrylic: 0xbfe3e0, pot: 0xb8673e, leaf: 0x5f8a56 };
/** The largest size from `most` down at which the text fits. */
function fit(k, text, room, most, least) { let q = most; do { k.font = `800 ${q}px ${FONT_SANS}`; q -= 4; } while (q > least && k.measureText(text).width > room); }

const signTexture = (g) => ctex(512, 366, (k, w, h) => {
  const r = 26;
  k.beginPath(); k.moveTo(r, 4); k.arcTo(w - 4, 4, w - 4, h - 4, r); k.arcTo(w - 4, h - 4, 4, h - 4, r); k.arcTo(4, h - 4, 4, 4, r); k.arcTo(4, 4, w - 4, 4, r); k.closePath();
  k.fillStyle = "rgba(214,226,230,0.78)"; k.fill(); k.lineWidth = 6; k.strokeStyle = "rgba(255,255,255,0.95)"; k.stroke();
  k.save(); k.clip(); k.fillStyle = hex(g.color); k.fillRect(0, 0, w, 78); k.restore();
  k.fillStyle = "#2e3242"; k.font = `bold 34px ${FONT_SANS}`; k.textAlign = "left"; k.fillText("● GROUP", 30, 54);
  k.textAlign = "center"; fit(k, g.name, w - 60, 108, 40); k.fillText(g.name, w / 2, 214, w - 50);
  k.font = `bold 44px ${FONT_SANS}`; k.fillStyle = "#4b5266"; k.fillText(`${headcount(g)} 在席`, w / 2, 304);
});
/** The board's heading (props.js hub: "今週のスプリント") under the group's name. */
const boardTexture = (g) => ctex(700, 110, (k, w, h) => { k.fillStyle = "#b3aea4"; k.fillRect(0, 0, w, h); k.fillStyle = "#3a68d4"; k.textAlign = "left"; k.textBaseline = "middle"; fit(k, g.name, w - 40, 84, 36); k.fillText(g.name, 16, h / 2, w - 30); });

function buildTable(parent, g, pick) {
  const T = R(), root = group(parent), pal = zoneColor(g.id), hits = [];
  root.name = `group ${g.id}`;
  const hit = (p, w, h, d, x, y, z) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), pick); m.position.set(x, y, z); m.userData = { live: true, group: g.id }; p.add(m); hits.push(m); };
  let top = LONG_TABLE.top, board = null;
  if (g.long) {
    const [cx, cz] = g.middle;
    board = vplane(root, 1.78, 0.28, toonMat({ color: 0xc4c4c4 }), cx - 0.2, 1.8, cz - 1.45 + 0.036); board.userData.live = true;
    hit(root, 1.9, 1.05, 0.1, cx - 0.2, 1.475, cz - 1.45); hit(root, 3.4, 0.2, 1.1, cx, top, cz + LONG_TABLE.z);
  } else {
    const { straight: L, k, ry, middle: [cx, cz] } = g.table, q = group(root, cx, 0, cz, ry), cap = (r) => rrect(L + 2 * r * k, 2 * r * k, r * k);
    for (const [r, y, c] of [[1.64, 0.012, C.border], [1.56, 0.016, pal.rug], [1.42, 0.02, C.stripe], [1.38, 0.024, pal.rug]]) flat(q, cap(r), toon(c), 0, y, 0).name = "floor";
    for (const u of L > 1.4 ? [-L / 2, L / 2] : [0]) { cy(q, 0.3, 0.36, 0.05, C.dark, u, 0.026, 0, 0.012, 32); cy(q, 0.06, 0.08, 0.62, C.dark, u, 0.07, 0, 0, 16); }
    slab(q, L + 2 * TABLE.top * k, 0.055, 2 * TABLE.top * k, TABLE.top * k, C.wood, 0, 0.69, 0, 0.018); top = 0.747;
    cy(q, 0.075, 0.06, 0.1, C.pot, 0, top, 0, 0, 16);
    for (const [x, y, r] of [[0, 0.17, 0.1], [0.05, 0.14, 0.07], [-0.05, 0.15, 0.075]]) add(q, new T.IcosahedronGeometry(r, 1), C.leaf).position.set(x, top + y, 0);
    for (const s of g.seats) {
      const c = group(root, s.chair[0], 0, s.chair[1], s.facing);
      bx(c, 0.46, 0.07, 0.44, pal.chair, 0, 0.42, 0, 0.012); bx(c, 0.44, 0.44, 0.06, pal.chair, 0, 0.51, -0.21, 0.012); cy(c, 0.025, 0.025, 0.36, C.metal, 0, 0.06, 0, 0, 10); cy(c, 0.2, 0.22, 0.035, C.dark, 0, 0.026, 0, 0.008, 20);
    }
    hit(q, L + 2 * TABLE.top * k, 0.2, 2 * TABLE.top * k, 0, 0.72, 0);
  }
  const s = group(root, g.sign.pos[0], 0, g.sign.pos[1], g.sign.facing), mat = toonMat({ transparent: true, emissive: 0xffffff, emissiveIntensity: 0.2, depthWrite: false });
  bx(s, 1.06, 0.07, 0.2, C.base, 0, 0.042, 0, 0.012); for (const x of [-1, 1]) bx(s, 0.025, 1.18, 0.025, C.metal, x * 0.5, 0.07, 0, 0); bx(s, 1.04, 0.014, 0.03, C.acrylic, 0, 1.255, 0, 0);
  for (const side of [0, 1]) { const f = vplane(s, 0.95, 0.64, mat, 0, 0.93, side ? -0.008 : 0.008, side * PI); f.renderOrder = 3; f.userData.live = true; }
  hit(s, 1.08, 1.3, 0.16, 0, 0.66, 0); const onSign = hits.at(-1);
  bake(root, "table"); root.updateMatrixWorld(true);
  let shown = null, live = null;
  return {
    hits,
    show(now) {
      const key = liveKey(now); if (key === shown) return; shown = key;
      mat.map?.dispose(); mat.map = mat.emissiveMap = signTexture(now); mat.needsUpdate = true;
      if (board) { board.material.map?.dispose(); board.material.map = boardTexture(now); board.material.needsUpdate = true; }
      if (live) free(live); live = group(root); live.userData.live = true;
      for (const m of now.members) { const seat = m.seat == null ? null : now.seats[m.seat]; if (seat) namePlate(live, m, seat.plate[0], top + 0.002, seat.plate[1], seat.out, now.color); }
      bake(live, "plate"); root.updateMatrixWorld(true);
    },
    corners() { const out = []; for (const x of [-0.54, 0.54]) for (const y of [-0.65, 0.65]) for (const z of [-0.08, 0.08]) { const v = new T.Vector3(x, y, z).applyMatrix4(onSign.matrixWorld); out.push({ x: v.x, y: v.y, z: v.z }); } return out; },
    dispose() { for (const h of hits) { h.geometry.dispose(); h.parent.remove(h); } free(root); },
  };
}

/** → { setState(plan), pick(ray) → { group, distance } | null, corners(id): the sign's, dispose } */
export function createTables(parent) {
  const units = new Map(), keyOf = (g) => JSON.stringify([g.rect, g.sign, g.table ?? null, g.color]);
  let pick = null;
  return {
    setState(plan) {
      const now = plan.groups ?? {};
      for (const [id, u] of units) if (!now[id] || u.key !== keyOf(now[id])) { u.table.dispose(); units.delete(id); }
      for (const g of Object.values(now)) { pick ??= new (R().MeshBasicMaterial)({ visible: false }); if (!units.has(g.id)) units.set(g.id, { key: keyOf(g), table: buildTable(parent, g, pick) }); units.get(g.id).table.show(g); }
    },
    pick(ray) { const h = units.size ? ray.intersectObjects([...units.values()].flatMap((u) => u.table.hits), false)[0] : null; return h ? { group: h.object.userData.group, distance: h.distance } : null; },
    corners: (id) => units.get(id)?.table.corners() ?? null,
    dispose() { for (const u of units.values()) u.table.dispose(); units.clear(); pick?.dispose(); },
  };
}
