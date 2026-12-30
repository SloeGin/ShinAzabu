import { readFile } from "node:fs/promises";
import { join } from "node:path";

const TYPES = { js: "text/javascript; charset=utf-8", json: "application/json; charset=utf-8", png: "image/png", webp: "image/webp" };

// What the scene's frame may read beside the theme: the scene, the themes' shared parts, three.js, pictures. Not the page's own files.
const SCENE_FILE = /^(scene\.html|frame\/(scene|shut)\.js|(scene|themes|assets|vendor\/three)\/[\w-][\w./-]*|(layout|groups|buddies|seating|walk|characters|hash|agents|secretary|i18n|i18n-en|floor-plans)\.js)$/;
const SCENE_TYPES = { ...TYPES, html: "text/html; charset=utf-8", svg: "image/svg+xml" };
/**
 * shinazabu-scene://<hash>/…: a page of its own per theme version. /theme/<path>: the theme's files as they were hashed
 * (files(hash) → Map | null: only a theme that was agreed to and started); else the scene's own files under root. The page is
 * /scene.html, so that the scene's relative addresses (assets/…) hold there as they do in the office's page.
 */
export function serveScene({ files, root }) {
  return async (request) => {
    const no = () => new Response("not found", { status: 404, headers: { "Content-Type": "text/plain", "X-Content-Type-Options": "nosniff" } });
    const m = /^shinazabu-scene:\/\/([0-9a-f]{64})\/([^?#]*)$/.exec(request.url), of = m && files(m[1]);
    let rel; try { rel = decodeURIComponent(m?.[2] ?? ""); } catch { return no(); }
    if (!of || request.method !== "GET" || rel.split("/").some((x) => x === "" || x.startsWith("."))) return no();
    const own = rel.startsWith("theme/"), type = (own ? TYPES : SCENE_TYPES)[rel.split(".").pop()];
    if (!type || (!own && !SCENE_FILE.test(rel))) return no();
    let body = own ? of.get(rel.slice(6)) : null;
    if (!own) try { body = await readFile(join(root, rel === "scene.html" ? "frame/scene.html" : rel)); } catch { return no(); }
    return body ? new Response(body, { status: 200, headers: { "Content-Type": type, "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } }) : no();
  };
}
