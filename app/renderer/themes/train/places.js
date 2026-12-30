// @ts-check
// Where each space and group is on the train (pure). Everything stands in one row at the far side of its carriage, counted in units of
// 0.2 m from the carriage's first free place. Nobody is moved because of somebody else: "Places stay" in docs/development.md, Themes.

/** page: a lasting number, not the page's position. car: 0, 1, 2. u: the first unit. n: how many.
 * @typedef {{ page: number, car: number, u: number, n: number }} At */
/** own: where it was, if anywhere. present: it was there in the last plan (else it is coming back). every: a group, at the same place on every page.
 * @typedef {{ id: string, n: number, own?: At, present?: boolean, every?: boolean }} Need */
/** The page number of what is on every page. */
export const EVERY = -1;

/** Metres: a unit; what a carriage after the first can be long; what stays free at each of its ends; between two carriages. */
export const UNIT = 0.2, LENGTHS = Object.freeze([14, 19, 23.8]), END = 0.6, JOINT = 1.0, CARS = 3;
const LONGEST = LENGTHS[LENGTHS.length - 1];
/** Units for spaces in the first carriage, which is always the longest, and in a later one. */
export const FIRST = 48, room = (/** @type {number} */ length) => Math.floor((length - 2 * END) / UNIT + 1e-9);
const MOST = room(LONGEST), holds = (/** @type {number} */ car) => (car ? MOST : FIRST), GAP = 1;
/** A table with its benches is 3 m for four desks, 2 m for one or two. */
export const deskUnits = (/** @type {number} */ desks) => (desks <= 2 ? 10 : 15 * Math.ceil(desks / 4));
/** Seats on the sofa of a salon: all but the two armchairs, two at least. */
export const sofaSeats = (/** @type {number} */ members) => Math.max(2, 2 * Math.ceil(members / 2) - 2);
export const salonUnits = (/** @type {number} */ members) => 13 + 4 * sofaSeats(members);

const samePage = (/** @type {At} */ a, /** @type {At} */ b) => a.page === b.page || a.page === EVERY || b.page === EVERY;
const hit = (/** @type {At} */ a, /** @type {At} */ b) => samePage(a, b) && a.car === b.car && a.u < b.u + b.n + GAP && b.u < a.u + a.n + GAP;

/**
 * kept: the places of spaces that closed a moment ago. least: the shortest train wanted (--floor).
 * A group that finds no room gets no place; if one keeps a space from having any, all groups lose theirs. Spaces always have one.
 * → at: everybody's place; pages: the pages that exist, in order; length(page): the lengths of that page's carriages.
 * @param {Need[]} needs @param {{ own?: unknown }[]} kept @param {{ least?: number }} [opts]
 */
export function placeAll(needs, kept, { least = 0 } = {}) {
  const all = place(needs, kept, least), deal = all.failed ? place(needs.filter((n) => !n.every), kept, least) : all;
  if (all.failed || kept.length || needs.some((n) => n.own)) return deal;
  // nobody has a place yet: larger spaces first may need a shorter train
  const other = place([...needs].sort((a, b) => b.n - a.n), kept, least), size = (/** @type {typeof deal} */ d) => d.pages.reduce((s, p) => s + d.length(p).reduce((a, b) => a + b, 0), 0);
  return !other.failed && size(other) < size(deal) - 1e-9 ? other : deal;
}
/** @param {Need[]} needs @param {{ own?: unknown }[]} kept @param {number} least */
function place(needs, kept, least) {
  /** @type {Map<string, At>} */ const live = new Map();
  const ghosts = kept.map((k) => /** @type {At | undefined} */ (k.own)).filter((k) => !!k);
  const clear = (/** @type {At} */ a, /** @type {string} */ id) => a.u >= 0 && a.u + a.n <= holds(a.car) && ![...live].some(([o, b]) => o !== id && hit(a, b));
  const stillKept = () => ghosts.filter((k) => ![...live.values()].some((a) => hit(a, k)));
  const length = (/** @type {number} */ page) => {
    const here = [...live.values(), ...stillKept()].filter((a) => page === EVERY || a.page === page || a.page === EVERY), out = [LONGEST];
    const last = Math.max(0, ...here.map((a) => a.car));
    // only the last one can be short: if one before it grew, everybody behind it would move
    for (let car = 1; car <= last; car++) { const end = Math.max(0, ...here.filter((a) => a.car === car).map((a) => a.u + a.n)); out.push(car < last ? LONGEST : LENGTHS.find((l) => room(l) >= end) ?? LONGEST); }
    while (out.reduce((a, b) => a + b, 0) + JOINT * (out.length - 1) < least) {
      const end = out.length - 1; if (out[end] < LONGEST) out[end] = LENGTHS[LENGTHS.indexOf(out[end]) + 1]; else if (out.length < CARS) out.push(LENGTHS[0]); else break;
    }
    return out;
  };
  const pagesNow = () => {
    const used = [...new Set([...live.values()].map((a) => a.page).filter((p) => p !== EVERY))].sort((a, b) => a - b);
    return used.length ? used : [Math.min(...(ghosts.length ? ghosts.map((k) => k.page) : [0]))];
  };
  /** Whether it is inside a carriage that is there now. */
  const inside = (/** @type {At} */ a, /** @type {number[]} */ now) => a.car < now.length && a.u + a.n <= (a.car ? room(now[a.car]) : FIRST);
  let failed = false;

  /** All free places in these carriages, in this order. */
  const free = (/** @type {string} */ id, /** @type {number} */ page, /** @type {number} */ n, cars = [0, 1, 2]) => {
    /** @type {At[]} */ const all = [];
    for (const car of cars) for (let u = 0; u + n <= holds(car); u++) { const a = { page, car, u, n }; if (clear(a, id)) all.push(a); }
    return all;
  };
  const best = (/** @type {At[]} */ all, /** @type {number[]} */ now) => { const fits = all.filter((a) => inside(a, now)), keep = stillKept(); return fits.find((a) => !keep.some((k) => hit(a, k))) ?? fits[0] ?? all[0]; };
  /** The first place for a space that has none, by the opening order; `first`: the page it would rather stay on. */
  const open = (/** @type {string} */ id, /** @type {number} */ n, /** @type {number | null} */ first = null) => {
    if (first === EVERY) { for (const car of [1, 2, 0]) { const a = best(free(id, EVERY, n, [car]), length(EVERY)); if (a) return a; } return null; }
    const pages = pagesNow().sort((a, b) => Number(b === first) - Number(a === first) || a - b);
    for (const page of pages) { const a = best(free(id, page, n), length(page)); if (a) return a; }
    const page = Math.max(...pages, ...ghosts.map((k) => k.page)) + 1, a = free(id, page, n)[0];
    if (!a) failed = true;                           // the groups are in the way
    return a ?? { page, car: 1, u: 0, n };
  };
  /** Longer where it is: free room on its right, else on its left too, in this carriage; else a longer carriage. Null: it cannot. */
  const grow = (/** @type {string} */ id, /** @type {At} */ was, /** @type {number} */ n) => {
    const now = length(was.page);
    for (const long of [false, true]) for (let d = 0; d <= n - was.n; d++) { const a = { ...was, u: was.u - d, n }; if ((long || inside(a, now)) && clear(a, id)) return a; }
    return null;
  };

  // who was there stays, at most as large as before; then who comes back; then those who need more; then the new ones
  const rest = [], larger = [];
  for (const n of [...needs.filter((x) => x.own && x.present), ...needs.filter((x) => x.own && !x.present)]) {
    const own = /** @type {At} */ (n.own), a = { ...own, n: Math.min(own.n, n.n) };
    if (!clear(a, n.id)) { rest.push(n); continue; }
    live.set(n.id, a);
    if (n.n > a.n) larger.push(n);
  }
  for (const n of larger) {
    const was = /** @type {At} */ (live.get(n.id)), a = grow(n.id, was, n.n);
    if (!a) live.delete(n.id);
    const next = a ?? open(n.id, n.n, was.page);
    if (next) live.set(n.id, next);
  }
  const fresh = [...rest, ...needs.filter((x) => !x.own)];
  for (const n of [...fresh.filter((x) => x.every), ...fresh.filter((x) => !x.every)]) { const a = open(n.id, n.n, n.every ? EVERY : null); if (a) live.set(n.id, a); }
  return { at: Object.fromEntries(live), pages: pagesNow(), length, failed };
}
