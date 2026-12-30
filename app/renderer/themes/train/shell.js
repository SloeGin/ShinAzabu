// The sea train without its desks (contracts/theme.d.ts Shell): carriages, what stands in the first one, door, sign, boards and the sea.
import { bx, ctex, glowSprite, FONT_SANS } from "../../scene/style.js";
import { LOGOS } from "../../scene/logo.js";
import { TONES, tone, drawIcon } from "../../scene/usage.js";
import { makeLeafKit } from "../shared/plants.js";
import { C, T1, group, bake, free, viewSeat, sideTable } from "./kit.js";
import { patternKit } from "./patterns.js";
import { buildCarriages, SIGN_H, SIGN_W } from "./carriage.js";
import { dining, luggage, counter, postcards, doorPlant } from "./rooms.js";
import { createSea } from "./sea.js";
import { createSun } from "./sun.js";
import { FAR, SHOP, AISLE } from "./arrange.js";

const PI = Math.PI, INK = Object.freeze({ mid: "#d9b25c", hi: "#f3e2ae", lo: "#a47c38", name: "#f0dfb4", jp: "#d9b25c", line: "#d9b25c" });
const DOOR_SECONDS = 0.6, DOOR_WAY = 1.08, CARDS = [12.55, -0.95];

/** The signboard over the counter: the train's only logo. */
function signboard(p) {
  const T = globalThis.THREE, w = SIGN_W + 0.14, h = SIGN_H + 0.12, map = ctex(2048, Math.round(2048 * h / w), (g, a, b) => { g.fillStyle = "#4c2b1d"; g.fillRect(0, 0, a, b); const s = a / w; g.translate(0.07 * s, 0.06 * s); LOGOS.wide.draw(g, SIGN_W * s, SIGN_H * s, INK); });
  bx(p, w, h, 0.07, C.gold, SHOP, 2.36, -2.62, T1);
  const o = new T.Mesh(new T.PlaneGeometry(w - 0.06, h - 0.06), new T.MeshBasicMaterial({ map, color: 0xcccccc })); o.position.set(SHOP, 2.36 + h / 2, -2.576); o.userData.live = true; o.name = "logo"; p.add(o); return o;
}
const BOARD = [256, 300], PAPER = "#efe6cf";
/** The white line on a bar: how much of the window's time is left. */
export const MARK = "#ffffff";
/** One board: icon and short name, below them a bar and the number for each window; null: dark. */
export function drawBoard(g, u) {
  g.fillStyle = "#1d2422"; g.fillRect(0, 0, ...BOARD); if (!u) return;
  drawIcon(g, u.icon, u.code, 52, 52, 60, PAPER); g.fillStyle = PAPER; g.font = `800 54px ${FONT_SANS}`; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(u.code, 96, 56, 150);
  u.windows.slice(0, 2).forEach((q, j) => {
    const y = 130 + j * 88, color = TONES[tone(q.left, u.stale)]; g.fillStyle = PAPER; g.font = `700 38px ${FONT_SANS}`; g.textAlign = "left"; g.fillText(q.span, 20, y); g.textAlign = "right"; g.fillText(`${q.left}%`, 236, y);
    g.fillStyle = "#3a4340"; g.fillRect(20, y + 26, 216, 24); g.fillStyle = color; g.fillRect(20, y + 26, 2.16 * q.left, 24);
    if (q.timeLeft != null) { const x = 23 + 2.1 * q.timeLeft; g.fillStyle = "#1d2422"; g.fillRect(x - 6, y + 18, 12, 40); g.fillStyle = MARK; g.fillRect(x - 3, y + 18, 6, 40); }
  });
}
/** Three framed boards on the wall behind the counter: what is left of each subscription. */
function boards(p) {
  const T = globalThis.THREE;
  const all = [-1, 0, 1].map((i) => {
    const g = group(p, SHOP + i * 0.6, 0, FAR + 0.09); bx(g, 0.56, 0.66, 0.06, C.woodDark, 0, 1.6, 0, T1); bx(g, 0.52, 0.62, 0.066, C.brass, 0, 1.62, 0.007);
    const map = ctex(BOARD[0], BOARD[1], () => {}), o = new T.Mesh(new T.PlaneGeometry(0.48, 0.58), new T.MeshBasicMaterial({ map, color: 0xdddddd })); o.position.set(0, 1.93, 0.047); o.userData.live = true; o.name = "board"; g.add(o); return map;
  });
  const draw = (/** @type {import("../../contracts/theme.d.ts").Usage[]} */ list) => all.forEach((map, i) => { drawBoard(map.image.getContext("2d"), list[i] ?? null); map.needsUpdate = true; });
  draw([]); return draw;
}

/** @type {import("../../contracts/theme.d.ts").Theme["buildShell"]} */
export function buildShell(ctx, plan) {
  const T = globalThis.THREE, g = group(ctx.scene), { left: L, right, cars, view, small } = plan.own, oz = plan.center.z, body = group(g, L, 0, oz), patterns = patternKit(), leaves = makeLeafKit();
  g.name = "sea train";
  const paper = buildCarriages(body, cars.map((c) => [c.x0 - L, c.x1 - L]), patterns);
  counter(group(body, SHOP, 0, 0), patterns, FAR); postcards(body, ...CARDS); doorPlant(body, leaves);
  for (const x of view) viewSeat(body, x - L, 1.755);
  small.forEach((x, i) => sideTable(body, x - L, 2.1, i % 2 ? C.white : 0x9db7b0));
  const logo = signboard(body), setUsage = boards(body);

  // the gate at the right end stays shut; the door at the left end slides into the wall
  const gate = group(body, right - L - 0.07, 0, AISLE); bx(gate, 0.07, 0.96, 1.2, C.woodLight, 0, 0.024, 0, T1); for (const s of [-1, 1]) patterns.panel(group(gate, 0, 0, 0, s * PI / 2), 0.84, 0.5, 0, 0.52, 0.066, "dark", 0.22);
  const door = group(g, L + 0.07, 0, oz + AISLE); door.name = "door"; door.userData.live = true; bx(door, 0.05, 2.07, 1.1, C.woodLight, 0, 0.018, 0); bx(door, 0.12, 0.2, 0.04, C.brass, 0, 0.8, -0.46);
  { const q = group(door, 0, 0, 0, PI / 2); patterns.panel(q, 0.72, 0.95, 0, 1.42, 0.04, "lit", 0.24); patterns.panel(q, 0.72, 0.5, 0, 0.48, 0.04, "dark", 0.24); }
  bake(door);

  const place = (which) => { const { box: b, facing } = plan.modSlots[which], s = group(g, (b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2, facing); s.userData.live = true; return s; };
  const filled = { meeting: place("meeting"), near: place("near") }, taken = { meeting: null, near: null };
  filled.meeting.name = "meeting"; filled.near.name = "near"; luggage(filled.meeting); dining(filled.near); bake(filled.meeting); bake(filled.near);

  // three lights to a carriage; the glow of each paper lamp goes with the nearest
  const lamps = cars.flatMap((c) => [1 / 6, 0.5, 5 / 6].map((k) => ({ x: c.x0 + (c.x1 - c.x0) * k, reach: (c.x1 - c.x0) / 6 }))).map(({ x, reach }) => {
    const sprites = paper.filter(([v]) => Math.abs(L + v - x) <= reach).map(([v, y, z]) => { const s = glowSprite(0xffcf8a, 0.75, 0.5); s.position.set(L + v, y, oz + z); g.add(s); return s; });
    return ctx.lights.add({ type: "stall", point: { color: 0xffc98c, intensity: 0.6, distance: 8.5, x, y: 2.5, z: oz - 0.4, parent: g }, sprites, pools: [], glows: [] });
  });
  const entry = new T.Mesh(new T.BoxGeometry(0.7, 1.7, 0.7), new T.MeshBasicMaterial({ visible: false })); entry.position.set(L + CARDS[0], 0.85, oz + CARDS[1]); entry.userData.live = true; g.add(entry);
  const sea = createSea(ctx, g, { left: L, z: oz }), sun = createSun(body, filled.near, { cars: cars.map((c) => [c.x0 - L, c.x1 - L]), patterns }); sun.set(sea.sun());
  bake(g);

  let open = 0, want = 0, gone = false;
  return {
    group: g, outdoor: null, logo, modEntry: entry,
    setDoorOpen(i, o) { if (i === 0) want = o ? 1 : 0; },
    setModSlot(which, spec) {
      if (gone || !filled[which]) return null;
      filled[which].visible = !spec;
      if (!spec) { if (taken[which]) g.remove(taken[which]); return (taken[which] = null); }
      return (taken[which] ??= place(which));
    },
    modSlotGroup: (which) => taken[which] ?? null,
    pickModEntry(ray) { const h = gone ? null : ray.intersectObject(entry, false)[0]; return h ? { distance: h.distance } : null; },
    setWeather: (real) => sea.setWeather(real),
    setUsage(list) { if (!gone) setUsage(list); },
    update(dt, t) {
      if (gone) return;
      if (open !== want) { open = want > open ? Math.min(want, open + dt / DOOR_SECONDS) : Math.max(want, open - dt / DOOR_SECONDS); door.position.z = oz + AISLE - DOOR_WAY * open * open * (3 - 2 * open); }
      sea.update(dt, t); sun.set(sea.sun());
    },
    dispose() { if (gone) return; gone = true; for (const s of Object.values(taken)) if (s) g.remove(s); for (const l of lamps) ctx.lights.remove(l); sea.dispose(); sun.dispose(); patterns.dispose(); free(g); leaves.dispose(); },
  };
}
