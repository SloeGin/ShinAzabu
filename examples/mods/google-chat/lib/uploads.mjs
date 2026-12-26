// Pictures the person attached, on their way from the page: they come in parts (a panel message holds 256 KiB at
// most) and stay in memory only, until their message is sent or the page is gone.
const TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const MAX = 20 * 1024 * 1024;
const PART_MIN = 100000; // bytes of a part that is not the last, at the least: bounds the number of parts
const HELD_MAX = 10 * MAX;

export function createUploads({ max = MAX, heldMax = HELD_MAX } = {}) {
  const files = new Map(); // id → { conv, name, mime, parts, got: Buffer[], size }
  const held = () => [...files.values()].reduce((n, f) => n + f.size, 0);
  return {
    /** Takes a part. → { next } (how many there are now), or { error }: "type", "size" or "lost" (one is missing). */
    part({ id, conv, name, mime, part, parts, data }) {
      const no = (error) => { files.delete(id); return { error }; };
      if (!TYPES.has(mime)) return no("type");
      if (!Number.isInteger(parts) || parts < 1 || parts > Math.ceil(max / PART_MIN)) return no("size");
      if (part === 0) files.set(id, { conv, name: String(name || "image").slice(0, 200), mime, parts, got: [], size: 0 });
      const f = files.get(id);
      if (!f || f.conv !== conv || f.parts !== parts || part !== f.got.length || typeof data !== "string") return no("lost");
      const bytes = Buffer.from(data, "base64");
      f.got.push(bytes);
      f.size += bytes.length;
      if (f.size > max || held() > heldMax) return no("size");
      return { next: f.got.length };
    },
    /** The files with these ids, taken out: [{ name, mime, bytes }], or null when one is not (wholly) here. */
    take(conv, ids) {
      const list = ids.map((id) => files.get(id));
      for (const id of ids) files.delete(id);
      if (list.some((f) => !f || f.conv !== conv || f.got.length !== f.parts)) return null;
      return list.map((f) => ({ name: f.name, mime: f.mime, bytes: Buffer.concat(f.got) }));
    },
    clear() { files.clear(); },
  };
}
