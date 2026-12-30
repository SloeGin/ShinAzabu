// The fake worlds' names (--world), for the page and for main.js: a name that is none of these must never open the real office.
export const WORLD_NAMES = Object.freeze(["demo", "busy", "welcome", "bots"]);
/** Made-up subscriptions for a fake world (--usage). */
export const USAGE_NAMES = Object.freeze(["0", "1", "3", "low", "stale"]);
const MAX_SPACES = 60, MAX_PEOPLE = 24;

/** "sizes:8,2,2" → [8, 2, 2]: that many spaces with that many people; null for anything else. */
export function sizesOf(name) {
  const m = /^sizes:(\d{1,2}(?:,\d{1,2})*)$/.exec(name ?? ""); if (!m) return null;
  const sizes = m[1].split(",").map(Number);
  return sizes.length <= MAX_SPACES && sizes.every((n) => n >= 1 && n <= MAX_PEOPLE) ? sizes : null;
}
/** "bots:3,8,12" → [3, 8, 12]: bots in groups of these sizes. */
export function groupSizesOf(name) {
  const m = /^bots:(\d{1,2}(?:,\d{1,2}){0,7})$/.exec(name ?? ""), sizes = m ? m[1].split(",").map(Number) : [];
  return m && sizes.every((n) => n >= 1 && n <= MAX_PEOPLE) ? sizes : null;
}
export const knownWorld = (name) => WORLD_NAMES.includes(name) || sizesOf(name) !== null || groupSizesOf(name) !== null;
/** What --ask shows in a fake world (fakeworld.js fakeAsk). */
export const ASK_NAMES = ["told", "long", "tall", "question", "remote", "terminal"];
