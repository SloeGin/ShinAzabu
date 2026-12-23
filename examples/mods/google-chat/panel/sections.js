// The list's two sections: direct messages (group chats too, as Google Chat has them) and Spaces.

/** @returns {{ id: "dm"|"space", rows: object[], unread: number }[]} without empty ones; the order within is kept */
export function sections(convs) {
  const of = (id, rows) => ({ id, rows, unread: rows.reduce((n, c) => n + (c.unread || 0), 0) });
  return [
    of("dm", convs.filter((c) => c.kind !== "SPACE")),
    of("space", convs.filter((c) => c.kind === "SPACE")),
  ].filter((s) => s.rows.length);
}
