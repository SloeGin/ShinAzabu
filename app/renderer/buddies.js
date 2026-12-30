// @ts-check
// Working buddies (pure): helpers a person has at work: two numbers, and which ones if the source says so. What counts as one is the source's to say
// (backend/src/contracts/source.d.ts Person), what one looks like the theme's (contracts/theme.d.ts Buddies).

/** @typedef {{ working: number, failed: number }} Count */
const MOST = 999;
/** @param {any} v */ const whole = (v) => (typeof v === "number" && v > 0 ? Math.min(MOST, Math.floor(v)) : 0);

/** @param {any} person @returns {Count | null} null: none */
export function buddiesOf(person) {
  const b = person?.buddies, working = whole(b?.working), failed = whole(b?.failed);
  return working + failed ? { working, failed } : null;
}
/** @typedef {{ id: string, name: string, state: "working" | "failed", note: string }} Buddy */
/** Which ones, as far as the source says; [] when it does not. @param {any} person @returns {Buddy[]} */
export function buddyList(person) {
  const l = person?.buddies?.list, text = (/** @type {any} */ v) => (typeof v === "string" ? v : "");
  return Array.isArray(l) ? l.filter((b) => b?.id && typeof b.id === "string" && (b.state === "working" || b.state === "failed")).map((b) => ({ id: b.id, name: text(b.name), state: b.state, note: text(b.note) })) : [];
}
/** Whether there is a list to open (in an imported theme's frame only this is known). @param {any} person */
export const listed = (person) => person?.buddies?.listed === true || buddyList(person).length > 0;
/** Whether somebody works for this person now: then they stay at their desk. @param {any} person */
export const helped = (person) => !!buddiesOf(person)?.working;

/**
 * How many to draw when `most` fit: each one, or with more of them `most` and the number of all. Failed ones come first, but one
 * that works is always among them.
 * @param {Count} count @param {number} most @returns {Count & { number: number | null }}
 */
export function drawnBuddies({ working, failed }, most) {
  const all = working + failed;
  if (all <= most) return { failed, working, number: null };
  const f = Math.min(failed, working ? most - 1 : most);
  return { failed: f, working: Math.min(working, most - f), number: all };
}
