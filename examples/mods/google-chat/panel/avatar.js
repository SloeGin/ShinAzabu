// The colour of an avatar without a photo: one of the eight of panel.css (.avatar.c0 … .c7), by the person's id, so a
// person has the same one everywhere and every time.

const COLORS = 8;

/** FNV-1a over the id, 0 … 7. */
export function colorIndex(id) {
  let h = 0x811c9dc5;
  for (const ch of String(id ?? "")) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) % COLORS;
}
