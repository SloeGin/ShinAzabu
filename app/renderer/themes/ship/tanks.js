// By the airlock, facing it: three square storage tanks with what is left of the agent subscriptions. Icon, ticker code and numbers are
// printed on the white wall; in the wall is a window, and behind it, close to the glass, stands a real column of liquid for each number:
// the lower it stands, the less is left. A mark behind the glass shows how much of the time is left: green while the liquid reaches
// it, red when it does not (used up early at this pace). No reading: an empty tank with nothing printed on it.
import { bx, cy, rod, ctex, toonMat, outlineMaterial, FONT_SANS } from "../../scene/style.js";
import { TONES, tone, drawIcon } from "../../scene/usage.js";
import { C, add, group, slab, rrect, extr, upright } from "./kit.js";

const PI = Math.PI, W = 0.82, D = 0.6, BOTTOM = 0.08, TOP = 1.54, STEP = 0.9, MOST = 3;
/** The window in a tank's wall, in metres: its width, bottom, height, and how deep one sees. */
export const WINDOW = Object.freeze({ w: 0.56, y: 0.46, h: 0.76, deep: 0.17 });
const BAR = 0.05, HALF = (WINDOW.w - BAR) / 2, INSIDE = 0x596275, AHEAD = 0xd8202c, IN_STEP = 0x08793c, MARK_H = 0.022, INK = "#262b3a", SOFT = "#5d6475";
const LABEL = Object.freeze({ w: 0.62, y: 0.11, h: 1.4, px: [560, 1264] }), PPM = LABEL.px[0] / LABEL.w;
const middles = (n) => (n === 1 ? [0] : [-(HALF + BAR) / 2, (HALF + BAR) / 2]);

/** What is printed on the wall and on the glass; the rest stays clear. entry: scene/usage.js, or null. */
export function drawLabels(k, w, h, entry) {
  k.clearRect(0, 0, w, h);
  const px = (x) => w / 2 + x * PPM, py = (y) => h - (y - LABEL.y) * PPM, top = py(WINDOW.y + WINDOW.h), tall = WINDOW.h * PPM, n = entry?.windows.length === 1 ? 1 : 2, wide = (n === 1 ? WINDOW.w : HALF) * PPM;
  for (const m of middles(n)) {
    const x = px(m) - wide / 2;
    k.fillStyle = "rgba(255,255,255,.2)"; k.beginPath(); k.moveTo(x + wide * 0.12, top + tall); k.lineTo(x + wide * 0.12, top + tall * 0.3); k.lineTo(x + wide * 0.36, top); k.lineTo(x + wide * 0.56, top); k.lineTo(x + wide * 0.3, top + tall * 0.42); k.lineTo(x + wide * 0.3, top + tall); k.closePath(); k.fill();
    k.fillStyle = "rgba(255,255,255,.75)"; for (const q of [0.25, 0.5, 0.75]) k.fillRect(x + wide - 40, top + tall * q - 3, 40, 6);
    k.lineWidth = 9; k.strokeStyle = INK; k.strokeRect(x, top, wide, tall);
  }
  if (!entry) return;
  drawIcon(k, entry.icon, entry.code, 78, 108, 124, INK);
  k.fillStyle = INK; k.textAlign = "left"; k.textBaseline = "middle"; k.font = `800 122px ${FONT_SANS}`; k.fillText(entry.code, 160, 114);
  middles(n).forEach((m, i) => {
    const win = entry.windows[i], x = px(m); k.textAlign = "center"; k.textBaseline = "middle";
    k.fillStyle = INK; k.font = `800 ${n === 1 ? 118 : 96}px ${FONT_SANS}`; k.fillText(`${win.left}%`, x, top + tall + 84);
    k.fillStyle = SOFT; k.font = `700 78px ${FONT_SANS}`; k.fillText(win.span, x, top + tall + 184);
  });
}

/** The tank's outline from above where the window is: the front (−y here) cut in by the window's depth. */
function notched() {
  const s = new globalThis.THREE.Shape(), a = W / 2, b = D / 2, r = 0.1, q = WINDOW.w / 2;
  s.moveTo(-q, -b); s.lineTo(-q, -b + WINDOW.deep); s.lineTo(q, -b + WINDOW.deep); s.lineTo(q, -b);
  s.lineTo(a - r, -b); s.absarc(a - r, -b + r, r, -PI / 2, 0); s.lineTo(a, b - r); s.absarc(a - r, b - r, r, 0, PI / 2);
  s.lineTo(-a + r, b); s.absarc(-a + r, b - r, r, PI / 2, PI); s.lineTo(-a, -b + r); s.absarc(-a + r, -b + r, r, PI, PI * 1.5); s.closePath(); return s;
}

/** → { setUsage(list) }; what it built goes with the shell. */
export function tanks(parent, plan) {
  const T = globalThis.THREE, l = group(parent, plan.own.tail + 5.72, 0, plan.center.z + 4.35, PI / 2), end = WINDOW.y + WINDOW.h, front = D / 2;
  slab(l, 2.7, 0.08, 0.56, 0.06, C.dark, 0, 0, 0, 0);
  const all = Array.from({ length: MOST }, (_, i) => {
    const x = (i - 1) * STEP;
    // one outline around the whole; the wall itself in three parts, the middle one with the window
    slab(l, W, WINDOW.y - BOTTOM, D, 0.1, C.white, x, BOTTOM, 0, 0); slab(l, W, TOP - end, D, 0.1, C.white, x, end, 0, 0); upright(l, notched, WINDOW.h, C.white, x, WINDOW.y, 0, 0, 6);
    const line = add(l, extr(rrect(W + 0.028, D + 0.028, 0.114), TOP - BOTTOM + 0.028, 6), outlineMaterial()); line.rotation.x = -PI / 2; line.position.set(x, BOTTOM - 0.014, 0);
    // dark inside, so that one looks into the tank: back, sides and floor, up to just behind the glass
    const deep = WINDOW.deep - 0.02, mid = front - 0.02 - deep / 2;
    bx(l, WINDOW.w - 0.004, WINDOW.h - 0.004, 0.01, INSIDE, x, WINDOW.y + 0.002, front - WINDOW.deep + 0.006); bx(l, WINDOW.w - 0.024, 0.004, deep - 0.012, INSIDE, x, WINDOW.y + 0.001, mid + 0.006);
    for (const q of [-1, 1]) bx(l, 0.01, WINDOW.h - 0.006, deep - 0.01, INSIDE, x + q * (WINDOW.w / 2 - 0.006), WINDOW.y + 0.003, mid + 0.005);
    slab(l, 0.62, 0.08, 0.42, 0.08, C.grey, x, 1.53, 0); cy(l, 0.09, 0.09, 0.08, C.orange, x, 1.6, 0, 0.01, 20);
    const g = group(l, x, 0, 0); g.userData.live = true; g.userData.app = null;
    const bar = group(g); bx(bar, BAR, WINDOW.h, 0.02, C.white, 0, WINDOW.y, front - 0.01); bx(bar, BAR - 0.004, WINDOW.h - 0.01, deep - 0.014, INSIDE, 0, WINDOW.y + 0.005, mid + 0.006);
    const column = (at, wide) => {
      const m = add(g, extr(rrect(wide - 0.026, 0.12, 0.05), 1, 8), toonMat({ color: 0xffffff }), false); m.rotation.x = -PI / 2; m.position.set(at, WINDOW.y, front - 0.085); m.name = "liquid"; m.visible = false;
      const top = add(m, new T.ShapeGeometry(rrect(wide - 0.044, 0.102, 0.042), 8), new T.MeshBasicMaterial({ color: 0xffffff }), false); top.name = "surface"; return m;
    };
    // inside the tank, between the glass and the liquid
    const mark = (at, wide) => { const m = bx(g, wide - 0.026, MARK_H, 0.01, new T.MeshBasicMaterial({ color: IN_STEP }), at, 0, front - 0.015); m.name = "time left"; m.castShadow = m.visible = false; return m; };
    const marks = { two: middles(2).map((at) => mark(at, HALF)), one: [mark(0, WINDOW.w)] };
    const two = middles(2).map((at) => column(at, HALF)), one = [column(0, WINDOW.w)];
    const map = ctex(...LABEL.px, (k, w, h) => drawLabels(k, w, h, null)); map.anisotropy = 8;
    const label = new T.Mesh(new T.PlaneGeometry(LABEL.w, LABEL.h), new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, color: 0xe6e6e6 })); label.name = "tank front"; label.position.set(0, LABEL.y + LABEL.h / 2, front + 0.006); g.add(label);
    return { g, bar, one, two, marks, map };
  });
  for (const x of [-STEP / 2, STEP / 2]) rod(l, [x - 0.2, 1.57, -0.1], [x + 0.2, 1.57, -0.1], 0.03, C.grey);
  return {
    setUsage(list) {
      all.forEach(({ g, bar, one, two, marks, map }, i) => {
        const entry = list[i] ?? null; if (!entry && !g.userData.app) return;
        g.userData.app = entry?.app ?? null; const single = entry?.windows.length === 1; bar.visible = !single;
        for (const m of [...one, ...two, ...marks.one, ...marks.two]) m.visible = false;
        entry?.windows.forEach((win, j) => {
          const at = (single ? marks.one : marks.two)[j]; if (at && win.timeLeft != null) { at.visible = true; at.material.color.set(win.left < win.timeLeft ? AHEAD : IN_STEP); at.position.y = WINDOW.y + Math.max(MARK_H / 2, Math.min(WINDOW.h - MARK_H / 2, WINDOW.h * win.timeLeft / 100)); }
          const m = (single ? one : two)[j], left = Math.max(0, Math.min(100, win.left)); if (!m || !left) return;
          m.visible = true; m.scale.z = WINDOW.h * left / 100; m.material.color.set(TONES[tone(win.left, entry.stale)]); m.material.emissive.copy(m.material.color).multiplyScalar(0.3);
          m.children[0].position.z = 1 + 0.006 / m.scale.z; // always 6 mm above the column: closer, the two flicker
          const top = m.children[0].material.color.copy(m.material.color); top.lerp(new T.Color(0xffffff), 0.2);
        });
        drawLabels(map.image.getContext("2d"), ...LABEL.px, entry); map.needsUpdate = true;
      });
    },
  };
}
