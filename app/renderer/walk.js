// F5 · Walk paths on one machine's floor (pure: no THREE, no DOM). A coarse occupancy grid of the floor plan
// (amenities, columns, the hub, desks, pod sign ends) and 8-connected A* with string pulling, so a sticker person
// walks from the elevator to a chair (and back) round desks and furniture. Chairs are not obstacles: people walk
// along their own chair lane to their chair. Also the elevator door points and the overflow waiting spots.
import { planFloor } from "./scene/floorplan.js";
import { toWorld, podAcross } from "./layout.js";

export const GRID = Object.freeze({ step: 0.2, pad: 0.18 });

/** Obstacle rects (world x/z) of a plan: the floor's amenities, columns and hub, every desk and each pod's sign end. */
export function obstacles(p) {
  const P = planFloor(p.floor.w, p.floor.d), cx = p.center.x, cz = p.center.z, S = p.pod, out = [];
  for (const r of [...P.amenities, ...P.columns, P.hub]) out.push({ name: r.name, x0: r.x0 + cx, x1: r.x1 + cx, z0: r.z0 + cz, z1: r.z1 + cz });
  const A = podAcross(S);
  for (const z of Object.values(p.zones ?? {})) {
    const [hw, hd] = z.axis === "z" ? [S.deskD / 2, S.deskW / 2] : [S.deskW / 2, S.deskD / 2];
    for (const dk of z.deskList) out.push({ name: `desk:${z.id}:${dk.slot}`, x0: dk.pos[0] - hw, x1: dk.pos[0] + hw, z0: dk.pos[1] - hd, z1: dk.pos[1] + hd });
    // the +along end: sign, snake plant and low cabinet across the whole pod width
    const a = toWorld(z.origin, z.ry, z.len - S.margin - S.sign, -A / 2), b = toWorld(z.origin, z.ry, z.len, A / 2);
    out.push({ name: `sign:${z.id}`, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[1], b[1]), z1: Math.max(a[1], b[1]) });
  }
  return out;
}

/** Occupancy grid over the floor: { x0, z0, nx, nz, step, blocked: Uint8Array (i * nz + j), rects } */
export function walkGrid(p, { step = GRID.step, pad = GRID.pad } = {}) {
  const x0 = p.center.x - p.floor.w / 2, z0 = p.center.z - p.floor.d / 2;
  const nx = Math.round(p.floor.w / step), nz = Math.round(p.floor.d / step);
  const blocked = new Uint8Array(nx * nz), rects = obstacles(p);
  for (const r of rects) {
    for (let i = Math.max(0, Math.floor((r.x0 - pad - x0) / step)); i < Math.min(nx, Math.ceil((r.x1 + pad - x0) / step)); i++)
      for (let j = Math.max(0, Math.floor((r.z0 - pad - z0) / step)); j < Math.min(nz, Math.ceil((r.z1 + pad - z0) / step)); j++) blocked[i * nz + j] = 1;
  }
  // the outer edge of the floor (glass walls) is never walked
  for (let i = 0; i < nx; i++) { blocked[i * nz] = 1; blocked[i * nz + nz - 1] = 1; }
  for (let j = 0; j < nz; j++) { blocked[j] = 1; blocked[(nx - 1) * nz + j] = 1; }
  return { x0, z0, nx, nz, step, blocked, rects };
}
export const cellOf = (g, x, z) => [Math.max(0, Math.min(g.nx - 1, Math.floor((x - g.x0) / g.step))), Math.max(0, Math.min(g.nz - 1, Math.floor((z - g.z0) / g.step)))];
const centre = (g, i, j) => [g.x0 + (i + 0.5) * g.step, g.z0 + (j + 0.5) * g.step];
export const isFree = (g, x, z) => { const [i, j] = cellOf(g, x, z); return !g.blocked[i * g.nz + j]; };

/** Nearest free cell to (x, z) (breadth-first rings), or null. */
export function nearestFree(g, x, z) {
  const [ci, cj] = cellOf(g, x, z);
  if (!g.blocked[ci * g.nz + cj]) return [ci, cj];
  for (let r = 1; r < Math.max(g.nx, g.nz); r++) {
    let best = null, bd = Infinity;
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
      if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || i < 0 || j < 0 || i >= g.nx || j >= g.nz || g.blocked[i * g.nz + j]) continue;
      const [px, pz] = centre(g, i, j), d = (px - x) ** 2 + (pz - z) ** 2;
      if (d < bd) { bd = d; best = [i, j]; }
    }
    if (best) return best;
  }
  return null;
}

/** Straight line (x0,z0)→(x1,z1) crosses no blocked cell (sampled at a quarter cell). */
export function lineFree(g, ax, az, bx, bz) {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / (g.step / 4));
  for (let k = 0; k <= n; k++) { const t = n ? k / n : 0; if (!isFree(g, ax + (bx - ax) * t, az + (bz - az) * t)) return false; }
  return true;
}

/**
 * Path from `from` to `to` ([x, z]): 8-connected A* (no corner cutting) between the nearest free cells, then string
 * pulling. Returns world points starting at `from` and ending exactly at `to`, or null when unreachable.
 * The endpoints may sit inside an obstacle's padding (a chair next to its desk): the path leaves / enters it straight.
 */
export function findPath(g, from, to) {
  const s = nearestFree(g, from[0], from[1]), e = nearestFree(g, to[0], to[1]);
  if (!s || !e) return null;
  const N = g.nx * g.nz, nz = g.nz, si = s[0] * nz + s[1], ei = e[0] * nz + e[1];
  const gs = new Float64Array(N).fill(Infinity), came = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const heap = [];   // binary heap of [f, idx]
  const push = (f, i) => { heap.push([f, i]); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  const h = (i) => { const dx = Math.abs(Math.floor(i / nz) - e[0]), dz = Math.abs((i % nz) - e[1]); return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz); };
  gs[si] = 0; push(h(si), si);
  const D = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  while (heap.length) {
    const [, cur] = pop();
    if (closed[cur]) continue;
    if (cur === ei) break;
    closed[cur] = 1;
    const ci = Math.floor(cur / nz), cj = cur % nz;
    for (const [di, dj, c] of D) {
      const ni = ci + di, nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= g.nx || nj >= nz) continue;
      const n = ni * nz + nj;
      if (g.blocked[n] || closed[n]) continue;
      if (di && dj && (g.blocked[ci * nz + nj] || g.blocked[ni * nz + cj])) continue;   // no corner cutting
      const ng = gs[cur] + c;
      if (ng < gs[n]) { gs[n] = ng; came[n] = cur; push(ng + h(n), n); }
    }
  }
  if (si !== ei && came[ei] < 0) return null;
  const cells = [];
  for (let k = ei; k >= 0; k = k === si ? -1 : came[k]) cells.push(centre(g, Math.floor(k / nz), k % nz));
  cells.reverse();
  // string pulling over the free cells, then the exact endpoints
  const pts = [cells[0]];
  let a = 0;
  while (a < cells.length - 1) {
    let b = cells.length - 1;
    while (b > a + 1 && !lineFree(g, cells[a][0], cells[a][1], cells[b][0], cells[b][1])) b--;
    pts.push(cells[b]); a = b;
  }
  const out = [[from[0], from[1]], ...pts, [to[0], to[1]]];
  // drop points closer than a few cm to the next one
  return out.filter((q, i) => i === 0 || i === out.length - 1 || Math.hypot(q[0] - out[i - 1][0], q[1] - out[i - 1][1]) > 0.05);
}
export const pathLength = (pts) => pts.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) : 0), 0);

/**
 * The elevator: door i's centre inside the core (where a person appears / disappears) and the point just outside
 * it on the landing. → [{ i, inside: [x, z], outside: [x, z] }]
 */
export function elevatorDoors(p) {
  const P = planFloor(p.floor.w, p.floor.d), cx = p.center.x, cz = p.center.z;
  return P.doors.map((d) => { const z = (d.z0 + d.z1) / 2 + cz, x = d.x + cx; return { i: d.i, inside: [x - 0.45, z], outside: [x + 0.55, z] }; });
}

/**
 * Where overflow people (no desk on this page) stand: a loose row in front of the reception waiting sofas, facing
 * the room, more rows behind if needed; only free cells. → [{ pos: [x, z], facing }] (n spots or fewer if full).
 */
export function waitingSpots(p, n, g = walkGrid(p)) {
  const P = planFloor(p.floor.w, p.floor.d), cx = p.center.x, cz = p.center.z, w = P.waiting, out = [];
  for (let row = 0; row < 4 && out.length < n; row++) {
    const z = w.z0 + cz - 0.55 - row * 0.5;
    for (let x = w.x0 + cx + 0.25 + (row % 2) * 0.25; x <= w.x1 + cx + 1.2 && out.length < n; x += 0.55) {
      if (isFree(g, x, z)) out.push({ pos: [Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000], facing: Math.PI / 4 });
    }
  }
  return out;
}

/**
 * Where an idle agent may wander (pure). Each spot: { id, kind, pos: [x, z], facing, sit, seatY?, approach: [x, z],
 * via: [[x, z]…] }. pos is where the person stands / sits (often inside an amenity's footprint: the copier's front,
 * the sofa seat); approach is a walkable point in front of the amenity, via the lane inside it (between counter and
 * high table, beside the lounge's coffee table). A walk there = A* to approach, then via, then pos; back out the
 * same way reversed. facing: the seats' convention (dx = sin, dz = cos). Kinds: printer, sink, coffee, fridge,
 * vending, bar (pantry high-table stools), sofa, hub (the long table's chairs), plant, window.
 */
export const SOFA_SEAT_Y = 0.44, STOOL_SEAT_Y = 0.66, CHAIR_SEAT_Y = 0.49;
export function idleSpots(p, g = walkGrid(p)) {
  const P = planFloor(p.floor.w, p.floor.d), cx = p.center.x, cz = p.center.z, out = [];
  const PI = Math.PI, L = -p.floor.w / 2, B = -p.floor.d / 2;
  const W = ([x, z]) => [Math.round((x + cx) * 1000) / 1000, Math.round((z + cz) * 1000) / 1000];
  const add = (id, kind, at, facing, { front, via = [], sit = false, seatY } = {}) => {
    const pos = W(at), f0 = W(front ?? at), f = nearestFree(g, f0[0], f0[1]);
    if (!f) return;
    const approach = [Math.round((g.x0 + (f[0] + 0.5) * g.step) * 1000) / 1000, Math.round((g.z0 + (f[1] + 0.5) * g.step) * 1000) / 1000];
    if (Math.hypot(approach[0] - f0[0], approach[1] - f0[1]) > 0.8) return;      // its front is walled in: skip it
    out.push({ id, kind, pos, facing, sit, ...(sit ? { seatY } : {}), approach, via: via.map(W) });
  };
  // printer corner (−x glass): stand at the copier's front (it faces +x), come in from the corner's open side
  const pr = P.printer;
  add("printer", "printer", [pr.x0 + 1.4, pr.z0 + 0.7], -PI / 2, { front: [pr.x1 + 0.35, pr.z0 + 0.7] });
  // pantry (−z glass, right corner): in at the gap between high table and fridge, then along the counter lane
  const pt = P.pantry, c0 = pt.x0 + 0.3, fx = pt.x1 - 1.85, tx = (pt.x0 + fx - 0.4) / 2, door = pt.x0 + 3.25, lane = pt.z0 + 1.38;
  const inPantry = (x) => ({ front: [door, pt.z1 + 0.35], via: [[door, lane], [x, lane]] });
  add("sink", "sink", [c0 + 0.5, pt.z0 + 1.05], PI, inPantry(c0 + 0.5));
  add("coffee", "coffee", [c0 + 1.3, pt.z0 + 1.05], PI, inPantry(c0 + 1.3));
  add("fridge", "fridge", [fx, pt.z0 + 1.2], PI, inPantry(fx));
  add("vending", "vending", [pt.x1 - 0.81, pt.z0 + 1.25], PI, inPantry(pt.x1 - 0.81));
  for (const u of [-0.6, 0.6]) add(`bar${u}`, "bar", [tx + u, pt.z0 + 2.95], PI, { front: [tx + u, pt.z1 + 0.35], sit: true, seatY: STOOL_SEAT_Y });
  // lounge sofa (faces +z): down the side of the coffee table, then onto the seat; the cat has the left cushion
  const lg = P.lounge, lc = (lg.x0 + lg.x1) / 2, side = lc + 0.95;
  for (const u of [0, 0.62]) add(`sofa${u}`, "sofa", [lc + u, lg.z0 + 1.08], 0, { front: [side, lg.z1 + 0.35], via: [[side, lg.z0 + 1.6], [lc + u, lg.z0 + 1.6]], sit: true, seatY: SOFA_SEAT_Y });
  // the hub's long table: the +z row (faces −z) from the open side; of the −z row only the chair clear of the whiteboard
  const hb = P.hub, hx = (hb.x0 + hb.x1) / 2, hz = (hb.z0 + hb.z1) / 2;
  for (let i = 0; i < 4; i++) { const u = -1.2 + i * 0.8; add(`hub+${i}`, "hub", [hx + u, hz + 1.0], PI, { front: [hx + u, hb.z1 + 0.35], sit: true, seatY: CHAIR_SEAT_Y }); }
  add("hub-3", "hub", [hx + 1.2, hz - 0.7], 0, { front: [hx + 1.2, hb.z0 - 0.35], sit: true, seatY: CHAIR_SEAT_Y });
  // plants: monsteras on the window side (even back fillers), fiddle-leaf figs on the left glass (every third)
  P.backFill.forEach((r, i) => { if (i % 2 === 0) add(`plant-b${i}`, "plant", [(r.x0 + r.x1) / 2, r.z1 + 0.45], PI); });
  P.leftFill.forEach((r, i) => { if (i % 3 === 1) add(`plant-l${i}`, "plant", [L + 1.35, (r.z0 + r.z1) / 2], -PI / 2); });
  // windows: step into the gaps between the left-glass fillers / the window-side fillers and look out
  for (let i = 0; i + 1 < P.leftFill.length; i++) { const z = (P.leftFill[i].z1 + P.leftFill[i + 1].z0) / 2; add(`window-l${i}`, "window", [L + 0.55, z], -PI / 2, { front: [L + 1.3, z] }); }
  for (let i = 0; i + 1 < P.backFill.length; i++) {
    const x = (P.backFill[i].x1 + P.backFill[i + 1].x0) / 2;
    if (P.backFill[i + 1].x0 - P.backFill[i].x1 < 1.2) add(`window-b${i}`, "window", [x, B + 0.6], PI, { front: [x, B + 1.9] });
  }
  return out;
}
