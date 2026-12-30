// @ts-check
// Where each space is on the ship (pure). Two rows, one on each side of the corridor, in whole columns of desks from the first
// place at the left. A space on the ship never moves because of another one: spec "Places stay" (docs/development.md, Themes).

/** page: a lasting number, not the page's position. side: −1 far, 1 near. u: the first column. cols: how many.
 * @typedef {{ page: number, side: number, u: number, cols: number }} At */
/** own: where it was, if anywhere. present: it was there in the last plan (else it is coming back). every: a group, at the same place on every page.
 * @typedef {{ id: string, cols: number, own?: At, present?: boolean, every?: boolean }} Need */
/** The page number of what is on every page. */
export const EVERY = -1;

/** Lengths of the ship, metres. Before the first place, after the last one, along a column, and a space's two margins. */
export const LENGTHS = Object.freeze([22, 26, 30, 38, 46, 54, 62]);
export const HEAD = 8.6, TAIL = 10.6, PITCH = 1.62, MARGIN = 0.35;
/** Columns between two spaces. */
const GAP = 1;
/** How many columns one side of a ship of this length holds. */
export const capacity = (/** @type {number} */ length) => Math.floor((length - HEAD - TAIL - 2 * MARGIN) / PITCH + 1e-9);
const MOST = capacity(LENGTHS[LENGTHS.length - 1]);

const hit = (/** @type {At} */ a, /** @type {At} */ b) => (a.page === b.page || a.page === EVERY || b.page === EVERY) && a.side === b.side && a.u < b.u + b.cols + GAP && b.u < a.u + a.cols + GAP;

/**
 * kept: the places of spaces that closed a moment ago. least: the shortest ship wanted (--floor).
 * A group that finds no room gets no place; spaces always do.
 * → at: everybody's place; pages: the pages that exist, in order; length(page): that page's ship.
 * @param {Need[]} needs @param {{ own?: unknown }[]} kept @param {{ least?: number }} [opts]
 */
export function placeAll(needs, kept, { least = 0 } = {}) {
  const all = place(needs, kept, least), deal = all.failed ? place(needs.filter((n) => !n.every), kept, least) : all;
  if (all.failed || kept.length || needs.some((n) => n.own)) return deal;
  // nobody has a place yet: larger spaces first may need a shorter ship
  const other = place([...needs].sort((a, b) => b.cols - a.cols), kept, least), size = (/** @type {typeof deal} */ d) => d.pages.reduce((s, p) => s + d.length(p), 0);
  return !other.failed && size(other) < size(deal) ? other : deal;
}
/** @param {Need[]} needs @param {{ own?: unknown }[]} kept @param {number} least */
function place(needs, kept, least) {
  /** @type {Map<string, At>} */ const live = new Map();
  const ghosts = kept.map((k) => /** @type {At | undefined} */ (k.own)).filter((k) => !!k);
  const clear = (/** @type {At} */ a, /** @type {string} */ id) => a.u >= 0 && a.u + a.cols <= MOST && ![...live].some(([o, b]) => o !== id && hit(a, b));
  const stillKept = () => ghosts.filter((k) => ![...live.values()].some((a) => hit(a, k)));
  const length = (/** @type {number} */ page) => {
    const end = Math.max(0, ...[...live.values(), ...stillKept()].filter((a) => page === EVERY || a.page === page || a.page === EVERY).map((a) => a.u + a.cols));
    return LENGTHS.find((l) => l >= least && capacity(l) >= end) ?? LENGTHS[LENGTHS.length - 1];
  };
  const pagesNow = () => {
    const used = [...new Set([...live.values()].map((a) => a.page).filter((p) => p !== EVERY))].sort((a, b) => a - b);
    return used.length ? used : [Math.min(...(ghosts.length ? ghosts.map((k) => k.page) : [0]))];
  };
  let failed = false;

  /** The first place for a space that has none, by the opening order; `first`: the page it would rather stay on. */
  const open = (/** @type {string} */ id, /** @type {number} */ cols, /** @type {number | null} */ first = null) => {
    const every = first === EVERY, pages = every ? [EVERY] : pagesNow().sort((a, b) => Number(b === first) - Number(a === first) || a - b);
    for (const page of pages) {
      const now = capacity(length(page)), keep = stillKept();
      /** @type {At[]} */ const all = [];
      for (let u = 0; u + cols <= MOST; u++) for (const side of [1, -1]) { const a = { page, side, u, cols }; if (clear(a, id)) all.push(a); }
      const fits = all.filter((a) => a.u + a.cols <= now);
      const found = fits.find((a) => !keep.some((k) => hit(a, k))) ?? fits[0] ?? all[0];
      if (found) return found;
    }
    if (every) return null;
    const page = Math.max(...pages, ...ghosts.map((k) => k.page)) + 1;
    for (let u = 0; u + cols <= MOST; u++) for (const side of [1, -1]) if (clear({ page, side, u, cols }, id)) return { page, side, u, cols };
    failed = true;                                   // the groups are in the way
    return { page, side: 1, u: 0, cols };
  };
  /** Longer where it is: free columns on its right, else on its left too, at this length; else a longer ship. Null: it cannot. */
  const grow = (/** @type {string} */ id, /** @type {At} */ was, /** @type {number} */ cols) => {
    const now = capacity(length(was.page));
    for (let d = 0; d <= cols - was.cols; d++) { const a = { ...was, u: was.u - d, cols }; if (a.u + cols <= now && clear(a, id)) return a; }
    for (let d = 0; d <= cols - was.cols; d++) { const a = { ...was, u: was.u - d, cols }; if (clear(a, id)) return a; }
    return null;
  };

  // who was there stays, at most as large as before; then who comes back; then those who need more; then the new ones
  const rest = [], larger = [];
  for (const n of [...needs.filter((x) => x.own && x.present), ...needs.filter((x) => x.own && !x.present)]) {
    const own = /** @type {At} */ (n.own), a = { ...own, cols: Math.min(own.cols, n.cols) };
    if (!clear(a, n.id)) { rest.push(n); continue; }
    live.set(n.id, a);
    if (n.cols > a.cols) larger.push(n);
  }
  for (const n of larger) {
    const was = /** @type {At} */ (live.get(n.id)), a = grow(n.id, was, n.cols);
    if (!a) live.delete(n.id);
    const next = a ?? open(n.id, n.cols, was.page);
    if (next) live.set(n.id, next);
  }
  const fresh = [...rest, ...needs.filter((x) => !x.own)];
  for (const n of [...fresh.filter((x) => x.every), ...fresh.filter((x) => !x.every)]) { const a = open(n.id, n.cols, n.every ? EVERY : null); if (a) live.set(n.id, a); }
  return { at: Object.fromEntries(live), pages: pagesNow(), length, failed };
}
