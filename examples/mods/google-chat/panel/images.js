// The pictures of the conversation on the page: asked for as they come near the view, put together from the parts the
// process sends, held as blob: URLs until the page leaves the conversation.

const TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const NEAR = "300px 0px";
const IDLE_MS = 60000; // nothing at all came for so long: what is still missing will not come
const PARTS_MAX = 200;

/**
 * @param {{ win: Window, timers: object, ask: (key: string) => void, changed: (key: string) => void }} o
 *   ask: ask the process for a picture; changed: a picture's state changed, draw it.
 * state(key): { url } | { error } | { loading: true }; watch(el, key): asks once el is near the view; onPart(msg): an
 * image message; again(): asks for what had not come (the process forgot); clear(): forgets everything.
 */
export function createImages({ win, timers, ask, changed }) {
  let pics = new Map(); // key → { url } | { error } | { parts: (Uint8Array|undefined)[] | null }
  let observer = null;
  let idle = null;

  const waiting = () => [...pics].filter(([, p]) => !p.url && !p.error).map(([key]) => key);

  function stir() {
    if (idle) timers.clearTimeout(idle);
    idle = waiting().length ? timers.setTimeout(() => {
      idle = null;
      for (const key of waiting()) { pics.set(key, { error: "timeout" }); changed(key); }
    }, IDLE_MS) : null;
  }

  function want(key) {
    if (pics.has(key)) return;
    pics.set(key, { parts: null });
    ask(key);
    stir();
  }

  const bytesOf = (data) => Uint8Array.from(win.atob(data), (c) => c.charCodeAt(0));

  return {
    state(key) {
      const p = pics.get(key);
      return p?.url ? { url: p.url } : p?.error ? { error: p.error } : { loading: true };
    },
    watch(el, key) {
      if (pics.has(key)) return;
      if (!win.IntersectionObserver) return want(key);
      observer ??= new win.IntersectionObserver((seen) => {
        for (const e of seen) {
          if (!e.isIntersecting) continue;
          observer?.unobserve(e.target);
          want(e.target.dataset.key);
        }
      }, { root: win.document.getElementById("scroll"), rootMargin: NEAR });
      observer.observe(el);
    },
    onPart(m) {
      const p = pics.get(m.key);
      if (!p || p.url || p.error) return;
      const { part, parts, mime, data } = m;
      if (m.error || !TYPES.has(mime)) {
        pics.set(m.key, { error: String(m.error || "notImage") });
      } else {
        if (!Number.isInteger(parts) || parts < 1 || parts > PARTS_MAX || !Number.isInteger(part) || part < 0 || part >= parts || typeof data !== "string") return;
        if (p.parts?.length !== parts) p.parts = Array.from({ length: parts });
        p.parts[part] ??= bytesOf(data);
        if (p.parts.includes(undefined)) return stir();
        pics.set(m.key, { url: win.URL.createObjectURL(new win.Blob(p.parts, { type: mime })) });
      }
      stir();
      changed(m.key);
    },
    again() {
      for (const key of waiting()) { pics.set(key, { parts: null }); ask(key); }
      stir();
    },
    clear() {
      for (const p of pics.values()) if (p.url) win.URL.revokeObjectURL(p.url);
      pics = new Map();
      observer?.disconnect();
      observer = null;
      stir();
    },
  };
}
