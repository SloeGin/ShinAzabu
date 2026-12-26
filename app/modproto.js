// shinazabu-mod://<id>/<path>: the only way the renderer reads a mod's files (pure Node: unit-tested in test/modproto.test.js).
// Served: mod.json; anything under panel/ when mod.json names a panel; the manifest's area.model (≤ 5 MB) and icon
// (default icon.png); no file over 20 MB. The id must match the mod id pattern; path segments may not be empty, ".", ".." or hold an
// encoded slash, backslash or NUL. The first root holding <id>/mod.json wins. The file's realpath must lie inside the
// mod folder's realpath: the mod folder itself may be a symlink (a repo linked into mods/), its files may not leave it.
// app/ ships apart from backend/, so the manifest is read here with a small parse of its own.

import fs from "node:fs";
import path from "node:path";

export const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const MAX_MODEL_BYTES = 5 * 1024 * 1024;
export const MAX_SERVED_BYTES = 20 * 1024 * 1024;   // any file served (a panel's files, the icon, mod.json)

const TYPES = {
  html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8", json: "application/json; charset=utf-8", svg: "image/svg+xml", png: "image/png",
  jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", woff2: "font/woff2", glb: "model/gltf-binary",
};

/** The Content-Type for a file name, by extension; unknown → application/octet-stream. */
export function contentType(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  return TYPES[ext] ?? "application/octet-stream";
}

/** The CSP a mod's panel pages are served with: everything from the mod's own origin only. */
export function panelCsp(id) {
  return `default-src shinazabu-mod://${id}; img-src shinazabu-mod://${id} data: blob:; style-src shinazabu-mod://${id} 'unsafe-inline'`;
}

/**
 * The headers of every shinazabu-mod:// response, errors included (kind and file null). Every response carries the mod's
 * panel CSP plus `sandbox allow-scripts`: whatever same-mod document a panel frame ends up showing (an SVG, an icon, a
 * 404 page), it runs with the same limits and an opaque origin. The CSP is ignored for subresources the office page loads.
 */
export function responseHeaders(kind, file, id) {
  const csp = typeof id === "string" && ID_RE.test(id) ? `${panelCsp(id)}; sandbox allow-scripts` : "default-src 'none'; sandbox";
  return {
    "Content-Type": file ? contentType(file) : "text/plain; charset=utf-8",
    "Content-Security-Policy": csp,
    "X-Content-Type-Options": "nosniff",
    "Access-Control-Allow-Origin": "*",
  };
}

const modId = (url) => (typeof url === "string" ? /^shinazabu-mod:\/\/([a-z0-9][a-z0-9-]{0,39})\//.exec(url)?.[1] ?? null : null);
const blank = (url) => url === "" || url === "about:blank";
/** An imported theme's page (renderer/frame/scene.html): entered once from a blank frame, never left. */
const SCENE_PAGE = /^shinazabu-scene:\/\/[0-9a-f]{64}\/scene\.html$/;

/**
 * May a subframe go from fromUrl (its current URL) to toUrl? A fresh frame ("" or about:blank) may load about:blank or
 * any mod's page (the office page opens the panel); a mod's frame may move only within shinazabu-mod://<its id>/. Anything
 * else (another mod, http(s), file, data, javascript, blob, about:*) is refused. The office opens each panel in a new iframe.
 */
export function allowFrameNav(fromUrl, toUrl) {
  if (typeof fromUrl !== "string" || typeof toUrl !== "string") return false;
  if (blank(fromUrl)) return toUrl === "about:blank" || modId(toUrl) !== null || SCENE_PAGE.test(toUrl);
  const from = modId(fromUrl);
  return from !== null && modId(toUrl) === from;
}

// the URL's path as checked segments, or null
function segments(rawPath) {
  const out = [];
  for (const raw of rawPath.slice(1).split("/")) {
    let s;
    try { s = decodeURIComponent(raw); } catch { return null; }
    if (!s || s === "." || s === ".." || /[/\\\0]/.test(s)) return null;
    out.push(s);
  }
  return out;
}

// a manifest path, normalised with "/" separators, or null when it is not a plain relative path inside the folder
function manifestPath(p) {
  if (typeof p !== "string" || !p || p.includes("\\") || p.includes("\0") || path.posix.isAbsolute(p)) return null;
  const n = path.posix.normalize(p);
  if (n === "." || n === ".." || n.startsWith("../")) return null;
  return n;
}

function readManifest(dir, id) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, "mod.json"), "utf8"));
    return m && typeof m === "object" && !Array.isArray(m) && m.id === id ? m : null;
  } catch { return null; }
}

/**
 * Resolve a shinazabu-mod:// URL against the mod roots (searched in order).
 * @returns {{ file: string, kind: "panel"|"model"|"icon"|"manifest" } | null}
 */
export function resolveModUrl(url, roots) {
  if (typeof url !== "string") return null;
  const u = /^shinazabu-mod:\/\/([^/?#]*)(\/[^?#]*)(?:[?#].*)?$/s.exec(url);
  if (!u || !ID_RE.test(u[1])) return null;
  const id = u[1];
  const segs = segments(u[2]);
  if (!segs) return null;
  const rel = segs.join("/");

  const dir = (roots ?? []).map((r) => path.join(r, id)).find((d) => fs.existsSync(path.join(d, "mod.json")));
  if (!dir) return null;
  const m = readManifest(dir, id);
  if (!m) return null;

  let kind = null;
  if (rel === "mod.json") kind = "manifest";
  else if (segs[0] === "panel" && segs.length > 1 && m.panel != null) kind = "panel";
  else if (m.area && typeof m.area === "object" && rel === manifestPath(m.area.model)) kind = "model";
  else if (rel === manifestPath(m.icon ?? "icon.png")) kind = "icon";
  if (!kind) return null;

  const file = path.join(dir, ...segs);
  try {
    const realDir = fs.realpathSync(dir);
    const real = fs.realpathSync(file);
    if (!real.startsWith(realDir + path.sep)) return null;
    const st = fs.statSync(real);
    if (!st.isFile()) return null;
    if (kind === "model" && st.size > MAX_MODEL_BYTES) return null;
    if (st.size > MAX_SERVED_BYTES) return null;
    return { file: real, kind };
  } catch { return null; }
}

/** A resolved file's bytes, or null when it cannot be read or is (by now) over max: never reads past max + 1 bytes. */
export async function readServed(file, max = MAX_SERVED_BYTES) {
  let fh;
  try {
    fh = await fs.promises.open(file, "r");
    const st = await fh.stat();
    if (!st.isFile() || st.size > max) return null;
    const buf = Buffer.alloc(Math.min(st.size, max) + 1);
    let n = 0;
    while (n < buf.length) {
      const { bytesRead } = await fh.read(buf, n, buf.length - n, n);
      if (!bytesRead) break;
      n += bytesRead;
    }
    return n > max ? null : buf.subarray(0, n);
  } catch { return null; } finally { await fh?.close().catch(() => {}); }
}
