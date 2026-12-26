// Which mods stand behind the office's one mod entry object (the reception computer), and how they are shown (pure: no
// THREE, no DOM).

/** A mod reached through the reception computer: enabled, usable, and with no area of its own on the floor. */
export const atReception = (m) => !!m && !!m.enabled && (m.area ?? null) === null && m.status !== "invalid";
/** A mod's unread count: a whole number, 0 when it has none. */
export const unreadOf = (m) => Math.max(0, Math.floor(Number(m?.unread) || 0));
/** Those mods, the ones with the most unread first (else in their own order). */
export const receptionMods = (mods) => mods.filter(atReception).sort((a, b) => unreadOf(b) - unreadOf(a));
/** An unread count as shown. */
export const unreadText = (n) => (n > 99 ? "99+" : String(n));
/** A mod's icon, as the office page loads it, or null. */
export const modIconUrl = (m) => (m?.icon ? `shinazabu-mod://${m.id}/${m.icon}` : null);
