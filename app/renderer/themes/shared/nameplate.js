// A little folded name plate on a table: bright while its member is there, grey while they are away. Read from both sides.
import { ctex, toon, FONT_SANS } from "../../scene/style.js";
import { add, box, group } from "./shapes.js";

const PI = Math.PI, hex = (c) => "#" + c.toString(16).padStart(6, "0");
/** member: { name, here }. (x, y, z): the middle of its foot; facing: one of its two sides. */
export function namePlate(p, member, x, y, z, facing, color) {
  const T = globalThis.THREE, { name, here } = member, g = group(p, x, y, z, facing), map = ctex(384, 150, (k, w, h) => {
    k.fillStyle = here ? "#f3f0e8" : "#a9a69f"; k.fillRect(0, 0, w, h); k.fillStyle = here ? hex(color) : "#7d7b77"; k.fillRect(0, 0, w, 26);
    k.fillStyle = here ? "#1d2233" : "#4f4e4c"; k.textAlign = "center"; k.textBaseline = "middle";
    let q = 74; do { k.font = `800 ${q}px ${FONT_SANS}`; q -= 4; } while (q > 30 && k.measureText(name).width > w - 30);
    k.fillText(name, w / 2, 90, w - 24);
  });
  const mat = new T.MeshBasicMaterial({ map, color: here ? 0xd2d2d2 : 0xa8a8a8 });
  for (const s of [0, PI]) { const f = add(group(g, 0, 0, 0, s), new T.PlaneGeometry(0.42, 0.165), mat, false); f.position.set(0, 0.09, 0.034); f.rotation.x = -0.38; }
  box(g, 0.42, 0.01, 0.13, toon(0x8d8b86), 0, 0.003, 0, 0);
  return g;
}
/** "here / members", as every sign of a group says it. */
export const headcount = (g) => `${g.members.filter((m) => m.here).length} / ${g.members.length}`;
/** What of a group is drawn apart from the furniture: it changes when somebody comes or goes. */
export const liveKey = (g) => JSON.stringify([g.name, g.color, g.members.map((m) => [m.name, m.seat, m.here])]);
