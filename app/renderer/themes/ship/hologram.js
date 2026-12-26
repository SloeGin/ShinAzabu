// The projector beside the secretary: a curved blue pane with the mods that have no place on the floor (name, icon, unread), up to
// six, then "+n". The way to the mods, as the reception computer is in the first theme. No mods: the projector alone.
import { basic, cy, FONT_SANS } from "../../scene/style.js";
import { C, add, group, slab, bake } from "./kit.js";

const PANE = Object.freeze({ w: 2.84, h: 1.3, y: 2.2, px: [1420, 650], bend: 2.6, most: 6 }), TURN = 0.72;
const LIGHT = "#eaf8ff";

function box(k, x, y, w, h, r) { k.beginPath(); k.moveTo(x + r, y); k.arcTo(x + w, y, x + w, y + h, r); k.arcTo(x + w, y + h, x, y + h, r); k.arcTo(x, y + h, x, y, r); k.arcTo(x, y, x + w, y, r); k.closePath(); }
function fit(k, text, width) { let s = String(text); if (k.measureText(s).width <= width) return s; while (s.length > 1 && k.measureText(s + "…").width > width) s = s.slice(0, -1); return s.trimEnd() + "…"; }
function drawPane(k, w, h, mods) {
  k.clearRect(0, 0, w, h); k.textBaseline = "alphabetic";
  box(k, 6, 6, w - 12, h - 12, 70); const bg = k.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, "rgba(22,62,140,.86)"); bg.addColorStop(1, "rgba(36,100,190,.74)"); k.fillStyle = bg; k.fill(); k.lineWidth = 7; k.strokeStyle = "rgba(176,228,255,.95)"; k.stroke();
  k.save(); k.clip(); k.fillStyle = "rgba(190,230,255,.05)"; for (let y = 0; y < h; y += 14) k.fillRect(0, y, w, 5); k.restore();
  const shown = mods.slice(0, PANE.most), more = mods.length - shown.length, cols = 3, rows = Math.ceil(shown.length / cols), big = rows === 1;
  k.fillStyle = "#d8f1ff"; k.font = `700 46px ${FONT_SANS}`; k.textAlign = "left"; k.fillText("MODS", 78, 88); k.fillStyle = "rgba(176,228,255,.6)"; k.fillRect(220, 70, w - 300 - (more ? 110 : 0), 4);
  if (more) { k.fillStyle = "#d8f1ff"; k.textAlign = "right"; k.fillText(`+${more}`, w - 78, 88); }
  const size = big ? 250 : 150, name = big ? 46 : 36;
  shown.forEach((m, i) => {
    const inRow = Math.min(cols, shown.length - Math.floor(i / cols) * cols), x = w / 2 + ((i % cols) - (inRow - 1) / 2) * w * 0.3, y = big ? 285 : 205 + Math.floor(i / cols) * 250, s = size / 2;
    box(k, x - s, y - s, size, size, size * 0.22); k.fillStyle = "rgba(150,212,255,.22)"; k.fill(); k.lineWidth = 4; k.strokeStyle = "rgba(190,234,255,.7)"; k.stroke();
    if (m.icon) { const iw = m.icon.naturalWidth || 1, ih = m.icon.naturalHeight || 1, q = (size * 0.66) / Math.max(iw, ih); k.drawImage(m.icon, x - (iw * q) / 2, y - (ih * q) / 2, iw * q, ih * q); }
    else { k.fillStyle = LIGHT; k.textAlign = "center"; k.font = `800 ${Math.round(size * 0.55)}px ${FONT_SANS}`; k.fillText([...m.name][0]?.toUpperCase() ?? "?", x, y + size * 0.2); }
    k.fillStyle = LIGHT; k.textAlign = "center"; k.font = `700 ${name}px ${FONT_SANS}`; k.fillText(fit(k, m.name, w * 0.28), x, y + s + name * 1.25);
    if (m.unread > 0) { const n = m.unread > 99 ? "99+" : String(m.unread), r = big ? 40 : 30; k.font = `800 ${Math.round(r * (n.length > 2 ? 0.85 : 1.25))}px ${FONT_SANS}`; k.fillStyle = "#ffb25c"; k.beginPath(); k.arc(x + s - 6, y - s + 8, r, 0, 7); k.fill(); k.fillStyle = "#1c2438"; k.textBaseline = "middle"; k.fillText(n, x + s - 6, y - s + 10); k.textBaseline = "alphabetic"; }
  });
}

/** → { group, entry: where the mods' ring opens, showMods(list), pick(ray), update(dt, t) } */
export function createHologram(parent, x, z) {
  const T = globalThis.THREE, g = group(parent, x, 0, z, TURN), still = group(g); g.userData.live = true;
  slab(still, 1.5, 0.12, 1.5, 0.75, C.white, 0, 0, 0); cy(still, 0.3, 0.52, 0.62, C.shell, 0, 0.12, 0, 0.016, 40); cy(still, 0.66, 0.4, 0.14, C.white, 0, 0.74, 0, 0.016, 48); cy(still, 0.56, 0.56, 0.012, basic(0x24508f), 0, 0.882, 0, 0, 48);
  const ring = add(still, new T.TorusGeometry(0.47, 0.018, 8, 48), basic(0x9fe0ff)); ring.rotation.x = Math.PI / 2; ring.position.y = 0.9; cy(still, 0.14, 0.14, 0.03, basic(0xc8f0ff), 0, 0.885, 0, 0, 32);
  bake(still, "hologram");
  const entry = new T.Mesh(new T.CylinderGeometry(0.8, 0.8, 1.0, 16), new T.MeshBasicMaterial({ visible: false })); entry.position.y = 0.5; entry.name = "hologram entry"; g.add(entry);
  const canvas = document.createElement("canvas"); [canvas.width, canvas.height] = PANE.px;
  const geo = new T.PlaneGeometry(PANE.w, PANE.h, 32, 1), q = geo.attributes.position; for (let i = 0; i < q.count; i++) q.setZ(i, PANE.bend - Math.sqrt(PANE.bend ** 2 - q.getX(i) ** 2));
  const pane = add(g, geo, new T.MeshBasicMaterial({ map: new T.CanvasTexture(canvas), transparent: true, depthWrite: false, side: T.DoubleSide, fog: false }), false); pane.position.y = PANE.y; pane.renderOrder = 3; pane.name = "hologram pane"; pane.visible = false;
  const fan = new T.Shape(); fan.moveTo(-0.3, 0); fan.lineTo(0.3, 0); fan.lineTo(1.3, 0.66); fan.lineTo(-1.3, 0.66); fan.closePath();
  const beam = add(g, new T.ShapeGeometry(fan), new T.MeshBasicMaterial({ color: 0x7fc4ff, transparent: true, opacity: 0.13, depthWrite: false, side: T.DoubleSide, fog: false }), false); beam.position.y = 0.9; beam.renderOrder = 2; beam.visible = false;
  return {
    group: g, entry,
    showMods(mods) { pane.visible = beam.visible = mods.length > 0; if (!mods.length) return; drawPane(canvas.getContext("2d"), canvas.width, canvas.height, mods); pane.material.map.needsUpdate = true; },
    pick(ray) { const h = ray.intersectObjects(pane.visible ? [entry, pane] : [entry], false)[0]; return h ? { distance: h.distance } : null; },
    update(_dt, t) { pane.position.y = PANE.y + Math.sin(t * 0.8) * 0.02; },
  };
}
