// The pictures of messages: which there are, and their bytes, in memory only. The page asks for a picture by its key
// (message name + "#" + number); only pictures of messages it was sent have one, so it cannot name an address itself.
import { isGifUrl } from "./api.mjs";

const TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const MAX = 10 * 1024 * 1024;
const CACHE_MAX = 50 * 1024 * 1024;

const https = (u) => (typeof u === "string" && u.startsWith("https://") ? u : null);

/** An attachment that shows as a picture: uploaded to Chat (not a Drive file), of a type the panel shows. */
export function isPicture(a) {
  return a?.source !== "DRIVE_FILE" && TYPES.has(String(a?.contentType).toLowerCase()) && typeof a?.attachmentDataRef?.resourceName === "string";
}
export const gifsOf = (m) => (Array.isArray(m?.attachedGifs) ? m.attachedGifs : []).map((g) => https(g?.uri)).filter(Boolean);

/** @param {{ api: { media: Function, gif: Function }, log?: (why: string) => void, max?: number, cacheMax?: number }} o */
export function createMedia({ api, log = () => {}, max = MAX, cacheMax = CACHE_MAX }) {
  const sources = new Map(); // key → () => Promise<{ mime, bytes } | null>
  const cache = new Map(); // key → { mime, bytes }, the least recently used first
  const loading = new Map(); // key → the promise of a download on its way
  let held = 0;

  function keep(key, got) {
    if (got.bytes.length > cacheMax) return;
    cache.set(key, got);
    held += got.bytes.length;
    for (const [k, v] of cache) {
      if (held <= cacheMax) break;
      cache.delete(k);
      held -= v.bytes.length;
    }
  }

  return {
    /** A message's pictures for the page: [{ key, name, url }]. */
    note(message) {
      const list = [
        ...(message.attachment || []).filter(isPicture)
          .map((a) => ({ name: a.contentName || "image", url: https(a.downloadUri), load: () => api.media(a.attachmentDataRef.resourceName, max, log) })),
        ...gifsOf(message).filter(isGifUrl).map((uri) => ({ name: "GIF", url: uri, load: () => api.gif(uri, max) })),
      ];
      return list.map(({ name, url, load }, i) => {
        const key = `${message.name}#${i}`;
        sources.set(key, load);
        return { key, name, url };
      });
    },
    has: (key) => sources.has(key),
    /** A picture's bytes, or null when it is none. Throws when it cannot be read (code "tooBig" over the limit). */
    async get(key) {
      const hit = cache.get(key);
      if (hit) {
        cache.delete(key);
        cache.set(key, hit);
        return hit;
      }
      if (!loading.has(key)) {
        loading.set(key, sources.get(key)().then((got) => {
          if (got) keep(key, got);
          return got;
        }).finally(() => loading.delete(key)));
      }
      return loading.get(key);
    },
    clear() {
      sources.clear();
      cache.clear();
      held = 0;
    },
  };
}
