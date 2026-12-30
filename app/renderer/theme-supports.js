// @ts-check
// The optional parts a theme can have, and which of them a source of people makes use of. Without a part the office still works, with
// something plainer in its place; Settings says so. theme.json lists a theme's parts ("supports"); tools/theme-kit/check.mjs compares
// the list with the code.

/** groups: a place for each group (Theme.groups). buddies: the helpers people have at work (Theme.buildBuddies). */
export const FEATURES = Object.freeze(["groups", "buddies"]);

/** What each source needs to look right. Add "buddies" to Orca's once its bots tell their helpers (backend/src/sources/orca/bots.js). */
const NEEDS = Object.freeze({ herdr: [], orca: ["groups"] });
/** @param {string | undefined} source @returns {readonly string[]} */
export const needsOf = (source) => (source && Object.hasOwn(NEEDS, source) ? NEEDS[/** @type {keyof typeof NEEDS} */ (source)] : []);

/** The parts a theme's code has. @param {{ groups?: any, buildBuddies?: any }} theme @returns {string[]} */
export const supportsOf = (theme) => FEATURES.filter((f) => !!(f === "groups" ? theme.groups : theme.buildBuddies));
/** A list from theme.json, only the words this office knows; null: the theme does not say. @param {any} list @returns {string[] | null} */
export const known = (list) => (Array.isArray(list) ? FEATURES.filter((f) => list.includes(f)) : null);

/** What the source needs and the theme has not; null: the theme does not say. @param {string | undefined} source @param {readonly string[] | null | undefined} supports */
export function lacking(source, supports) { const needs = needsOf(source); return !needs.length ? [] : supports ? needs.filter((f) => !supports.includes(f)) : null; }

export const SUPPORTS_RULE = "supports in theme.json names the optional parts the theme has";
/** @param {any} manifest @param {any} theme */
export function checkSupports(manifest, theme) {
  const has = supportsOf(theme), said = manifest.supports;
  if (!Array.isArray(said) || said.length !== has.length || has.some((f) => !said.includes(f))) throw new Error(`write "supports": ${JSON.stringify(has)} (now ${JSON.stringify(said) ?? "missing"}), or build what is missing`);
}
