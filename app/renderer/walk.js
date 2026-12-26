// @ts-check
// F5 · Walk paths on one machine's floor (pure: no THREE, no DOM). A coarse occupancy grid of the plan's obstacles and
// 8-connected A* with string pulling, so a sticker person walks from a door to a chair (and back) round desks and
// furniture. Chairs are not obstacles: people walk along their own chair lane to their chair. What stands where comes
// with the plan (contracts/theme.d.ts); here it is only checked against the grid.

export const GRID = Object.freeze({ step: 0.2, pad: 0.18 });

/** Occupancy grid over the floor: { x0, z0, nx, nz, step, blocked: Uint8Array (i * nz + j), rects } */
export function walkGrid(p, { step = GRID.step, pad = GRID.pad } = {}) {
  const x0 = p.center.x - p.floor.w / 2, z0 = p.center.z - p.floor.d / 2;
  const nx = Math.round(p.floor.w / step), nz = Math.round(p.floor.d / step);
  const blocked = new Uint8Array(nx * nz), rects = p.obstacles;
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
    /** @type {number[] | null} */ let best = null; let bd = Infinity;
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

/** The first n of the plan's waiting places that are free (n or fewer): where people without a desk stand. */
export function waitingSpots(p, n, g = walkGrid(p)) {
  const out = [];
  for (const w of p.waiting) { if (out.length >= n) break; if (isFree(g, w.pos[0], w.pos[1])) out.push({ pos: w.pos, facing: w.facing }); }
  return out;
}

const mm = (v) => Math.round(v * 1000) / 1000;
/**
 * The plan's spots an idle agent can get to: { id, kind, pos: [x, z], facing, sit, seatY?, approach: [x, z], via: [[x, z]…] }.
 * pos is where the person stands / sits (often inside a piece of furniture's footprint); approach is the free point
 * nearest the spot's `front`; a walk there = A* to approach, then via, then pos; back out the same way reversed. A spot
 * whose front is walled in is left out.
 */
export function idleSpots(p, g = walkGrid(p)) {
  const out = [];
  for (const { front, via, ...spot } of p.spots) {
    const f = nearestFree(g, front[0], front[1]);
    if (!f) continue;
    const [x, z] = centre(g, f[0], f[1]), approach = [mm(x), mm(z)];
    if (Math.hypot(approach[0] - front[0], approach[1] - front[1]) > 0.8) continue;
    out.push({ ...spot, approach, via });
  }
  return out;
}
