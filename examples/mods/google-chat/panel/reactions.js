// A message's reactions with the person's own changes on them, before Google has answered.

/** An emoji without its variation selectors: ❤️ and ❤ are the same reaction. */
export const bare = (e) => String(e ?? "").replace(/\uFE0F/g, "");

/**
 * The reactions as they will be once the changes are through.
 * @param {{ emoji: string|null, label: string, count: number, mine: boolean }[]} reactions
 * @param {Map<string, boolean>} changes  emoji → whether the person's reaction is to be there
 */
export function overlay(reactions, changes) {
  const out = (Array.isArray(reactions) ? reactions : []).map((r) => ({ ...r }));
  for (const [emoji, on] of changes) {
    const r = out.find((x) => x.emoji && bare(x.emoji) === bare(emoji));
    if (!r) {
      if (on) out.push({ emoji, label: emoji, count: 1, mine: true });
    } else if (!!r.mine !== on) {
      r.count += on ? 1 : -1;
      r.mine = on;
    }
  }
  return out.filter((r) => r.count > 0);
}
