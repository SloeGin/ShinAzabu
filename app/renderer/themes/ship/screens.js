// What the blue tablets show: one drawing per state, and the lines that run while somebody works.
import { ctex, mulberry32, FONT_SANS } from "../../scene/style.js";

export const STATES = Object.freeze(["off", "idle", "working", "blocked", "done"]);
const INK = { off: ["#16305f", "#1e3d75"], idle: ["#1f55ad", "#3f7ad6"], working: ["#1d63d8", "#8fd0ff"], blocked: ["#1d4fae", "#ffb25c"], done: ["#1b62b8", "#8ff0c8"] };

function draw(state) {
  const [bg, fg] = INK[state];
  return ctex(512, 280, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(190,225,255,.16)"; g.lineWidth = 2;
    for (let x = 0; x <= w; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y <= h; y += 35) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.strokeStyle = g.fillStyle = fg; g.lineWidth = 6;
    if (state === "idle" || state === "working") {
      g.beginPath(); g.arc(122, 140, 78, 0, 7); g.stroke(); g.beginPath(); g.arc(122, 140, 48, 0.4, 4.4); g.stroke();
      g.beginPath(); g.moveTo(44, 140); g.lineTo(200, 140); g.moveTo(122, 62); g.lineTo(122, 218); g.stroke();
      if (state === "idle") { g.beginPath(); g.moveTo(250, 140); g.lineTo(460, 140); g.stroke(); }
    } else if (state !== "off") {
      g.beginPath(); g.arc(w / 2, h / 2, 100, 0, 7); g.fill(); g.fillStyle = g.strokeStyle = bg;
      if (state === "blocked") { g.font = `900 150px ${FONT_SANS}`; g.textAlign = "center"; g.fillText("!", w / 2, h / 2 + 54); }
      else { g.lineWidth = 24; g.lineCap = g.lineJoin = "round"; g.beginPath(); g.moveTo(w / 2 - 46, h / 2 + 2); g.lineTo(w / 2 - 12, h / 2 + 36); g.lineTo(w / 2 + 50, h / 2 - 34); g.stroke(); }
    }
  });
}

/** → { faces: { state: material }, lines: material, update(dt), dispose() } */
export function createScreens() {
  const T = globalThis.THREE, faces = Object.fromEntries(STATES.map((k) => [k, new T.MeshBasicMaterial({ map: draw(k), color: 0xe2e8f2 })]));
  const map = ctex(256, 256, (g, w, h) => { const rnd = mulberry32(5); g.clearRect(0, 0, w, h); g.fillStyle = INK.working[1]; for (let y = 6; y < h; y += 26) g.fillRect(rnd() < 0.3 ? 28 : 0, y, 60 + rnd() * 165, 11); });
  map.wrapS = map.wrapT = T.RepeatWrapping;
  const lines = new T.MeshBasicMaterial({ map, color: 0xe2e8f2, transparent: true, depthWrite: false });
  return {
    faces, lines,
    update(dt) { map.offset.y = (map.offset.y - dt * 0.12 + 1) % 1; },
    dispose() { for (const m of [...Object.values(faces), lines]) { m.map.dispose(); m.dispose(); } },
  };
}
