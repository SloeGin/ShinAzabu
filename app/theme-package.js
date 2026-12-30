// Reads a theme folder without running anything in it: theme.json, which files there are, what they import.
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { basename, extname, join, posix, relative, resolve, sep } from "node:path";

export const ID_RE = /^[a-z][a-z0-9-]{0,39}$/, API = 1, MAX_BYTES = 5 * 1024 * 1024, MAX_FILES = 100;
const BUILT_IN = new Set(["azabu", "ship", "train"]), TYPES = new Set([".js", ".json", ".png", ".webp", ".md"]);
const MAX_SIDE = 4096, MAX_LINE = 1000;
// control characters, and the marks that turn the direction of writing (a name could pass for another)
const UNSEEN = /[\p{Cc}\p{Zl}\p{Zp}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
// short and without quotation marks: these words stand in the office's own windows
const text = (v, max = 40) => typeof v === "string" && v.trim() !== "" && v.length <= max && !UNSEEN.test(v) && !/["“”„«»「」『』]/.test(v);
const PART = /^[A-Za-z0-9._-]{1,80}$/;
/** A name out of a stranger's folder, fit to stand in a reason. */
export const shown = (s) => String(s).replace(/[^A-Za-z0-9._:@\/-]+/g, "?").slice(0, 60);
/** Files an agent takes as instructions; the theme's reviewer must never meet one. */
const FOR_AGENTS = /^(claude(\.local)?|agents(\.override)?|gemini|skill)\.md$/i;

/** Reasons theme.json is not one; id: the folder's name. */
export function checkManifest(m, id) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return ["theme.json: must be an object"];
  const bad = [];
  if (typeof m.id !== "string" || !ID_RE.test(m.id)) bad.push("theme.json: id must start with a letter, then lowercase letters, digits and dashes (up to 40)");
  else if (m.id !== id) bad.push(`theme.json: id "${shown(m.id)}" must equal the folder name "${shown(id)}"`);
  if (BUILT_IN.has(m.id)) bad.push(`theme.json: "${m.id}" is a theme of the office's own`);
  if (!text(m.name?.zh) || !text(m.name?.en)) bad.push("theme.json: name needs zh and en, each up to 40 characters, without quotation marks");
  for (const k of ["version", "author"]) if (!text(m[k], k === "version" ? 20 : 40)) bad.push(`theme.json: ${k} must be a text of up to ${k === "version" ? 20 : 40} characters, without quotation marks`);
  if (m.supports !== undefined && !(Array.isArray(m.supports) && m.supports.length <= 20 && m.supports.every((f) => typeof f === "string" && /^[a-z][a-z-]{0,19}$/.test(f)))) bad.push("theme.json: supports must be a list of parts, such as [\"groups\", \"buddies\"]");
  if (m.api !== API) bad.push(`theme.json: api is ${shown(JSON.stringify(m.api) ?? "missing")}, this office has ${API}`);
  return bad;
}
/**
 * The code with comments, and what is inside texts, templates and patterns, blanked: same length, same lines, quotes kept.
 * → { plain, open }, open: where something begins that never ends, or −1. Code inside ${…} stays.
 */
function blank(code) {
  const out = code.split(""), wipe = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== "\n") out[k] = " "; }, stack = [];
  let i = 0, last = "";                                             // last: the token before, to tell a pattern from a division
  const template = () => { const from = i; for (; i < code.length; i++) { if (code[i] === "\\") i++; else if (code[i] === "`") { wipe(from, i); i++; last = "`"; return true; } else if (code[i] === "$" && code[i + 1] === "{") { wipe(from, i); i += 2; stack.push("${"); last = "{"; return true; } } return false; };
  while (i < code.length) {
    const c = code[i], start = i;
    if (code.startsWith("//", i)) { while (i < code.length && !/[\n\r\u2028\u2029]/.test(code[i])) i++; wipe(start, i); continue; }
    if (code.startsWith("/*", i)) { const e = code.indexOf("*/", i + 2); if (e < 0) return { plain: out.join(""), open: start }; i = e + 2; wipe(start, i); continue; }
    if (c === '"' || c === "'") {
      for (i++; code[i] !== c; i++) { if (code[i] === "\\") { if (code[i + 1] === "\r" && code[i + 2] === "\n") i++; i++; } else if (i >= code.length || code[i] === "\n" || code[i] === "\r") return { plain: out.join(""), open: start }; }
      i++; wipe(start + 1, i - 1); last = c; continue;
    }
    if (c === "`") { i++; if (!template()) return { plain: out.join(""), open: start }; continue; }
    if (c === "}" && stack.pop() === "${") { i++; if (!template()) return { plain: out.join(""), open: start }; continue; }
    if (c === "/" && (/^$|^[^\w$)\]}"'`]$/.test(last) || /^(return|typeof|case|in|of|do|else|void|delete|throw|new|instanceof|yield|await)$/.test(last))) {
      let set = false;
      for (i++; code[i] !== "/" || set; i++) { if (code[i] === "\\") i++; else if (code[i] === "[") set = true; else if (code[i] === "]") set = false; else if (i >= code.length || code[i] === "\n") return { plain: out.join(""), open: start }; }
      i++; wipe(start, i); last = ")"; continue;
    }
    const word = /^[\w$\u0080-\uffff]+/.exec(code.slice(i, i + 200))?.[0];
    if (word?.trim()) { i += word.length; last = word; continue; }
    if (c === "{") stack.push("{");
    if (c.trim()) last = c;
    i++;
  }
  return { plain: out.join(""), open: stack.includes("${") ? code.length : -1 };
}
/** What a file asks for from elsewhere: [{ line, what }], what = the path as written, or null for a form that is not allowed or cannot be read. */
export function importsOf(code) {
  const { plain, open } = blank(code), line = (i) => code.slice(0, i).split("\n").length, out = [];
  for (const m of plain.matchAll(/(?<![\w$.])(?:import|export)\b(?:(?:(?!(?<![\w$.])(?:import|export)\b)[^`;()=])*?\bfrom)?\s*(["'])( *)\1/g)) { const end = m.index + m[0].length - 1; out.push({ line: line(m.index), what: code.slice(end - m[2].length, end) }); }
  for (const m of plain.matchAll(/(?<![\w$.])(?:import\s*[(.]|require\s*\()/g)) out.push({ line: line(m.index), what: null });
  if (open >= 0) out.push({ line: line(open), what: null });
  return out.sort((a, b) => a.line - b.line);
}

/** Names that lead out of a theme's own files. In the office most of them are shut; they are worth a question all the same. */
const REACHES = /(?<![\w$.])(window|document|globalThis|navigator|localStorage|sessionStorage|indexedDB|caches|fetch|XMLHttpRequest|WebSocket|WebTransport|EventSource|RTCPeerConnection|Worker|SharedWorker|BroadcastChannel|postMessage|addEventListener|eval|Function|setTimeout|setInterval|importScripts)(?![\w$])/g;
/** What a person may want to ask the author about: [{ file, line, what }]. Never a reason to refuse. @param {Map<string, Buffer>} files */
export function adviceOn(files) {
  const out = [];
  for (const [file, buf] of files) {
    if (!file.endsWith(".js")) continue;
    const code = buf.toString("utf8"), { plain } = blank(code);
    plain.split("\n").forEach((l, i) => {
      const seen = new Set();
      for (const m of l.matchAll(REACHES)) if (!/[{,]\s*$/.test(l.slice(0, m.index)) || !/^\s*:/.test(l.slice(m.index + m[0].length))) seen.add(m[0]);
      for (const what of seen) out.push({ file, line: i + 1, what });
    });
    code.split("\n").forEach((l, i) => { if (l.length > MAX_LINE) out.push({ file, line: i + 1, what: `a line of more than ${MAX_LINE} characters` }); });
  }
  return out.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
}

/** SHA-256 over every path and its bytes, each with its length: what a person's yes is tied to. @param {Map<string, Buffer>} files */
export function packageHash(files) {
  const h = createHash("sha256"), put = (/** @type {Buffer} */ b) => { const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(b.length)); h.update(n).update(b); };
  for (const k of [...files.keys()].sort()) { put(Buffer.from(k, "utf8")); put(/** @type {Buffer} */ (files.get(k))); }
  return h.digest("hex");
}

/** A plain file's bytes: a link is not followed, and no more than max bytes are read, whatever was there a moment ago. */
export async function readPlain(file, max) {
  let f;
  try { f = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)); } catch (e) { throw e.code === "ELOOP" || e.code === "EMLINK" ? new Error("links are not allowed") : e; }
  try {
    if (!(await f.stat()).isFile()) throw new Error("not a file");
    const buf = Buffer.alloc(max + 1); let n = 0;
    for (;;) { const { bytesRead } = await f.read(buf, n, buf.length - n, null); if (!bytesRead) break; n += bytesRead; if (n > max) throw new Error("too large"); }
    return Buffer.from(buf.subarray(0, n));
  } finally { await f.close(); }
}

/** A picture's [width, height] from its header, or null when it is not what its name says. */
function sides(b, type) {
  if (type === ".png") return b.length >= 24 && b.toString("latin1", 0, 8) === "\x89PNG\r\n\x1a\n" && b.toString("latin1", 12, 16) === "IHDR" ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null;
  if (b.length < 30 || b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WEBP") return null;
  switch (b.toString("latin1", 12, 16)) {
    case "VP8X": return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
    case "VP8 ": return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    case "VP8L": { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1]; }
    default: return null;
  }
}

/** → { ok: true, manifest, files: Map<path, Buffer>, hash } or { ok: false, reasons } */
export async function readPackage(dir) {
  const root = resolve(dir), files = new Map(), reasons = []; let bytes = 0;
  const walk = async (at) => {
    for (const e of (await readdir(at, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name === ".DS_Store") continue;
      const full = join(at, e.name), path = relative(root, full).split(sep).join("/"), rel = shown(path);
      if (!PART.test(e.name)) { reasons.push(`${rel}: file and folder names may only have letters, digits, dots, dashes and underscores`); continue; }
      if (e.name.startsWith(".")) { reasons.push(`${rel}: hidden files are not allowed`); continue; }
      if (FOR_AGENTS.test(e.name)) { reasons.push(`${rel}: a theme holds no instructions for agents`); continue; }
      if (e.isSymbolicLink()) { reasons.push(`${rel}: links are not allowed`); continue; }
      if (e.isDirectory()) { if (e.name === "node_modules") reasons.push(`${rel}: no packages; a theme is its own files`); else await walk(full); continue; }
      if (!e.isFile() || !TYPES.has(extname(e.name))) { reasons.push(`${rel}: only .js, .json, .png, .webp and .md files`); continue; }
      if (files.size >= MAX_FILES) { reasons.push(`more than ${MAX_FILES} files`); return; }
      let body; try { body = await readPlain(full, MAX_BYTES - bytes); } catch (x) { if (x.message === "too large") { reasons.push("more than 5 MB"); return; } reasons.push(`${rel}: ${x.message}`); continue; }
      bytes += body.length; files.set(path, body);
      const type = extname(e.name), side = type === ".png" || type === ".webp" ? sides(body, type) : [1, 1];
      if (!side) reasons.push(`${rel}: not a ${type.slice(1)} picture`);
      else if (Math.max(...side) > MAX_SIDE) reasons.push(`${rel}: ${side.join(" × ")}, more than ${MAX_SIDE} a side`);
    }
  };
  try { const at = await lstat(root); if (at.isSymbolicLink()) return { ok: false, reasons: [`${dir}: a link, not a folder`] }; if (!at.isDirectory()) return { ok: false, reasons: [`${dir}: not a folder`] }; await walk(root); }
  catch (e) { return { ok: false, reasons: [`${dir}: ${e.code === "ENOENT" ? "no such folder" : e.message}`] }; }
  let manifest = null;
  if (!files.has("theme.json")) reasons.push("theme.json: missing");
  else try { manifest = JSON.parse(files.get("theme.json").toString("utf8")); reasons.push(...checkManifest(manifest, basename(root))); } catch (e) { reasons.push(`theme.json: not valid JSON${/ at position \d+/.exec(e.message)?.[0] ?? ""}`); }
  if (!files.has("index.js")) reasons.push("index.js: missing");
  for (const [rel, buf] of files) if (rel.endsWith(".js")) for (const { line, what } of importsOf(buf.toString("utf8"))) {
    if (what === null) { reasons.push(`${rel}:${line}: only plain imports at the top of a file; no import(), import.meta or require, and no text or comment left open`); continue; }
    const to = /^\.\.?\//.test(what) ? posix.normalize(posix.join(posix.dirname(rel), what)) : null;
    if (to === null || to.startsWith("../")) reasons.push(`${rel}:${line}: imports "${shown(what)}"; a theme imports only its own files, the rest comes in the sdk`);
    else if (!to.endsWith(".js") || !files.has(to)) reasons.push(`${rel}:${line}: imports "${shown(what)}", which is not in the folder`);
  }
  if (files.has("index.js")) {
    const code = files.get("index.js").toString("utf8");
    for (const m of blank(code).plain.matchAll(/(?<![\w$.])export(?![\w$])(?!\s+default(?![\w$]))/g)) reasons.push(`index.js:${code.slice(0, m.index).split("\n").length}: only \`export default\``);
  }
  return reasons.length ? { ok: false, reasons } : { ok: true, manifest, files, hash: packageHash(files) };
}
