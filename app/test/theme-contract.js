// The theme rules (tools/theme-kit/rules.mjs) as tests: themeContract(name, theme) adds one per rule.
// exceptions: rules a theme does not keep, by name, with the reason: { "keeps places": "why" }.
import test from "node:test";
import { rulesFor } from "../../tools/theme-kit/rules.mjs";

export function themeContract(name, theme, { exceptions = {} } = {}) {
  const rules = rulesFor(theme), known = new Set(rules.map((r) => r.name));
  for (const what of Object.keys(exceptions)) if (!known.has(what)) throw new Error(`${name}: an exception to a rule that does not exist: ${what}`);
  for (const { name: what, run } of rules) test(`${name}: ${what}`, exceptions[what] ? { skip: exceptions[what] } : {}, run);
}
