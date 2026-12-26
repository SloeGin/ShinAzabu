// The spaceship without its desks (contracts/theme.d.ts Shell): puts hull, rooms, hologram and the view outside together.
import { ctex, basic, toon } from "../../scene/style.js";
import { LOGOS } from "../../scene/logo.js";
import { COOL, add, group, rrect, bake, free, inward, extr } from "./kit.js";
import { buildHull } from "./hull.js";
import { lounge, secretaryDesk, kitchen, cargo, pods, garden } from "./rooms.js";
import { tanks } from "./tanks.js";
import { createHologram } from "./hologram.js";
import { createOutside } from "./outside.js";

const INK = Object.freeze({ mid: "#c9d8f2", hi: "#ffffff", lo: "#a9c2ee", name: "#ffffff", jp: "#ffc79a", line: "#6f8fcf" });
const DOOR_SECONDS = 0.7;
/** A leaf pushed together to the share k of its width: its straight edge, 1.15 up and down, must get lower to stay inside the round frame. */
const leafHeight = (/** @type {number} */ k) => Math.min(1, (0.15 + Math.sqrt(1.26 ** 2 - (1 - k) ** 2)) / 1.15);

/** The logo on a lit panel over the sofas: the only one on the ship. */
function logoPanel(g, { x, y, z, w }) {
  const T = globalThis.THREE, p = group(g, x, y, z), h = 2.0;
  for (const [geo, m, at] of [[extr(rrect(w + 0.09, h + 0.09, 0.54), 0.06), basic(COOL), 0], [extr(rrect(w, h, 0.5), 0.1), toon(0x24427c), 0]]) { const a = add(p, inward(geo), m, false); a.position.z = at; a.name = "wall"; }
  const lw = w - 0.36, logo = new T.Mesh(new T.PlaneGeometry(lw, lw / LOGOS.standard.ratio), new T.MeshBasicMaterial({ map: ctex(1536, 512, (k, a, b) => LOGOS.standard.draw(k, a, b, INK)), transparent: true, color: 0xdadfe8 }));
  logo.position.z = 0.112; logo.userData.live = true; logo.name = "wall logo"; p.add(logo); return logo;
}

/** @type {import("../../contracts/theme.d.ts").Theme["buildShell"]} */
export function buildShell(ctx, plan) {
  const g = group(ctx.scene), L = plan.own.left, oz = plan.center.z;
  g.name = "ship";
  const { doors, logoWall } = buildHull(g, plan), logo = logoPanel(g, logoWall);
  lounge(g, plan); secretaryDesk(g, plan); kitchen(g, plan); cargo(g, plan);
  const store = tanks(g, plan);
  const place = (which) => { const { box: b, facing } = plan.modSlots[which], s = group(g, (b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2, facing); s.userData.live = true; return s; };
  const filled = { meeting: place("meeting"), near: place("near") }, taken = { meeting: null, near: null };
  pods(filled.meeting); const leaves = garden(filled.near); bake(filled.meeting); bake(filled.near);
  const holo = createHologram(g, L + 3.0, oz + 2.5), outside = createOutside(g, plan);
  bake(g);
  let open = 0, want = 0, disposed = false;
  const hour = () => { const d = ctx.now?.() ?? new Date(); outside.setTime(d.getHours() * 60 + d.getMinutes()); };
  hour();
  return {
    group: g, outdoor: null, logo, modEntry: holo.entry,
    setDoorOpen(i, o) { if (i === 0) want = o ? 1 : 0; },
    setModSlot(which, spec) {
      if (disposed || !filled[which]) return null;
      filled[which].visible = !spec;
      if (!spec) { if (taken[which]) g.remove(taken[which]); return (taken[which] = null); }
      return (taken[which] ??= place(which));
    },
    modSlotGroup: (which) => taken[which] ?? null,
    pickModEntry: (ray) => (disposed ? null : holo.pick(ray)),
    showMods: (mods) => holo.showMods(mods), setWeather: (real) => outside.setWeather(real),
    setUsage(list) { if (!disposed) store.setUsage(list); },
    update(dt, t) {
      if (disposed) return;
      if (open !== want) { open = want > open ? Math.min(want, open + dt / DOOR_SECONDS) : Math.max(want, open - dt / DOOR_SECONDS); const k = 1 - 0.95 * open * open * (3 - 2 * open); for (const d of doors) d.scale.set(open ? k : 1, leafHeight(k), 1); }
      hour(); holo.update(dt, t); outside.update(dt, t);
    },
    dispose() { if (disposed) return; disposed = true; for (const s of Object.values(taken)) if (s) g.remove(s); free(g); leaves.dispose(); },
  };
}
