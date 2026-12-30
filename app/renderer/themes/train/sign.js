// The signs of spaces and groups: a cream board with round corners; its thin edge and the sayagata along its foot are in the space's
// colour, darkened.
import { toon, ctex, outlineMaterial, FONT_SERIF, FONT_SANS } from "../../scene/style.js";
import { T1, group, add, extr, rrect } from "./kit.js";
import { sayagata } from "./patterns.js";

const DARK = 0.66, INSET = 0.05, PX = 320;
/** @param {number} color @param {number} [k] */
export const darker = (color, k = DARK) => new globalThis.THREE.Color(color).multiplyScalar(k);

function draw(w, tall, name, count, color) {
  return ctex(Math.round(PX * w / tall), PX, (g, W, H) => {
    const c = `#${darker(color).getHexString()}`, band = 92, mid = (H - band) * 0.53; g.fillStyle = "#efe6cf"; g.fillRect(0, 0, W, H); sayagata(g, 0, H - band, W, band, 82, c); g.fillStyle = c; g.fillRect(0, H - band - 7, W, 7);
    g.textBaseline = "middle"; g.textAlign = "right"; g.font = `700 62px ${FONT_SANS}`; const num = count ? g.measureText(count).width + 26 : 0; if (count) g.fillText(count, W - 32, mid);
    const room = W - 64 - num; let s = 160; g.fillStyle = "#2a2624"; g.textAlign = "center"; do { s -= 6; g.font = `700 ${s}px ${FONT_SERIF}`; } while (s > 40 && g.measureText(name).width > room); g.fillText(name, 32 + room / 2, mid, room);
  });
}
/** (x, z): the middle of its foot, y: how high it hangs. pick: an unseen material; data: what a click on it finds. */
export function buildSign(p, { x, y, z, wide, tall, color, pick, data }) {
  const T = globalThis.THREE, s = group(p, x, y, z), board = (q, d, m, shadow) => { add(s, extr(rrect(wide + 2 * q, tall + 2 * q, 0.07 + q), d), m, shadow).position.set(0, tall / 2, -d / 2); };
  board(0, 0.05, toon(darker(color).getHex()), true); board(T1, 0.04, outlineMaterial(), false);
  for (const u of [-1, 1]) add(s, new T.BoxGeometry(0.05, y, 0.05), toon(0x4c2b1d)).position.set(u * wide * 0.36, -y / 2, -0.004);
  const w = wide - INSET, h = tall - INSET, geo = new T.ShapeGeometry(rrect(w, h, 0.05), 6), U = geo.attributes.uv, P = geo.attributes.position; for (let i = 0; i < U.count; i++) U.setXY(i, P.getX(i) / w + 0.5, P.getY(i) / h + 0.5);
  const face = new T.Mesh(geo, new T.MeshBasicMaterial({ color: 0xd0d0d0 })); face.position.set(0, tall / 2, 0.03); face.userData.live = true; s.add(face);
  const hit = new T.Mesh(new T.BoxGeometry(wide + 0.1, tall + 0.2, 0.25), pick); hit.position.set(0, tall / 2, 0); hit.userData = { ...data, live: true }; s.add(hit);
  let shown = "";
  return {
    hit,
    label(name, count) { const key = JSON.stringify([name, count]); if (key === shown) return; shown = key; face.material.map?.dispose(); face.material.map = draw(w, h, name, count, color); face.material.needsUpdate = true; },
    corners() { face.updateWorldMatrix(true, false); const out = []; for (const a of [-wide / 2, wide / 2]) for (const b of [-tall / 2, tall / 2]) for (const c of [-0.06, 0]) out.push(new T.Vector3(a, b, c).applyMatrix4(face.matrixWorld)); return out; },
  };
}
