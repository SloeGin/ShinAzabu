// What the laptops show, one drawing for each state; while somebody works, lines run over it.
import { ctex, mulberry32, FONT_SANS } from "../../scene/style.js";

export const STATES = Object.freeze(["off", "idle", "working", "blocked", "done"]);
const GROUND = Object.freeze({ off: "#24262b", idle: "#4d6f9c", working: "#1f5f78", blocked: "#d97a22", done: "#46a656" }), W = 256, H = 148;

function draw(g, state) {
  g.fillStyle = GROUND[state]; g.fillRect(0, 0, W, H); g.fillStyle = g.strokeStyle = "#f3efe2"; g.lineCap = g.lineJoin = "round";
  if (state === "working") { const rnd = mulberry32(5); g.fillStyle = "#8fe6f2"; for (let y = 6; y < H; y += 18.5) g.fillRect(rnd() < 0.4 ? 34 : 14, y, 50 + rnd() * 150, 9); }
  if (state === "idle") { g.globalAlpha = 0.5; g.fillRect(24, H / 2 - 5, 70, 10); g.globalAlpha = 1; }
  if (state === "blocked") { g.font = `900 120px ${FONT_SANS}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("!", W / 2, H / 2 + 6); }
  if (state === "done") { g.lineWidth = 20; g.beginPath(); g.moveTo(W / 2 - 42, H / 2 + 2); g.lineTo(W / 2 - 12, H / 2 + 32); g.lineTo(W / 2 + 46, H / 2 - 32); g.stroke(); }
}
/** → { faces: { state: material }, update(dt), dispose() } */
export function createScreens() {
  const T = globalThis.THREE, faces = Object.fromEntries(STATES.map((k) => [k, Object.assign(new T.MeshBasicMaterial({ map: ctex(W, H, (g) => draw(g, k)), color: 0xdadada }), { name: k })])), run = faces.working.map; run.wrapT = T.RepeatWrapping;
  return { faces, update(dt) { run.offset.y = (run.offset.y - dt * 0.12 + 1) % 1; }, dispose() { for (const m of Object.values(faces)) { m.map.dispose(); m.dispose(); } } };
}
