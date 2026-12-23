// Reads and checks a mod's mod.json, and finds mods in <configDir>/mods/. A mod is a folder named by its id.
// Every path in the manifest is relative to the mod folder and must stay inside it. `icon` defaults to "icon.png"
// when mod.json has none; the file must exist and be a .png or .svg. Reasons are short English strings shown in Settings.

import { readFile, readdir, stat } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";

export const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const FACE_RE = /^[a-z0-9][a-z0-9-]{0,19}$/;
const MAX_SHOW = 20;

const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string";
const optStr = (v) => v === undefined || isStr(v);

class Bad extends Error {}
const bad = (reason) => { throw new Bad(reason); };

/** A relative path that stays inside dir; returns it normalised with "/" separators. */
function inside(dir, p, field) {
  if (!isStr(p) || !p) bad(`${field} must be a path`);
  if (isAbsolute(p) || p.includes("\\")) bad(`${field} must be a relative path inside the mod folder`);
  const rel = relative(dir, resolve(dir, p));
  if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) bad(`${field} must stay inside the mod folder`);
  return rel.split(sep).join("/");
}

function checkArea(dir, a) {
  if (!isObj(a)) bad("area must be an object");
  const model = inside(dir, a.model, "area.model");
  if (!isStr(a.entry) || !a.entry) bad("area.entry must be a node name");
  if (a.glass !== undefined && typeof a.glass !== "boolean") bad("area.glass must be true or false");
  if (!isObj(a.states) || !isObj(a.states.idle)) bad("area.states needs an idle state");
  for (const [name, s] of Object.entries(a.states)) {
    if (!isObj(s)) bad(`area.states.${name} must be an object`);
    for (const k of ["clip", "enter", "then"]) if (!optStr(s[k])) bad(`area.states.${name}.${k} must be a string`);
    for (const k of ["clip", "enter", "then"]) if (s[k]?.includes("{")) bad(`area.states.${name}.${k}: only an event's play may use {count}`);
  }
  const events = a.events ?? {};
  if (!isObj(events)) bad("area.events must be an object");
  for (const [name, e] of Object.entries(events)) {
    if (!isObj(e)) bad(`area.events.${name} must be an object`);
    for (const k of ["play", "then"]) if (!optStr(e[k])) bad(`area.events.${name}.${k} must be a string`);
    if (e.then?.includes("{")) bad(`area.events.${name}.then: only an event's play may use {count}`);
    // play may name its clip by the unread count, once: "arrive{count}" plays arrive1..arriveN
    if (/[{}]/.test(e.play?.replace("{count}", "") ?? ""))
      bad(`area.events.${name}.play: the only placeholder is {count}, once`);
  }
  const bindings = a.bindings ?? [];
  if (!Array.isArray(bindings)) bad("area.bindings must be a list");
  for (const b of bindings) {
    if (!isObj(b) || b.count !== "unread" || !Array.isArray(b.show) || b.show.length > MAX_SHOW || !b.show.every(isStr))
      bad(`each area binding needs show (up to ${MAX_SHOW} node names) and count "unread"`);
  }
  return { model, entry: a.entry, glass: a.glass ?? true, states: a.states, events, bindings };
}

async function build(dir, id) {
  let raw;
  try { raw = await readFile(join(dir, "mod.json"), "utf8"); } catch { bad("mod.json not found"); }
  let m;
  try { m = JSON.parse(raw); } catch (e) { bad(`mod.json is not valid JSON: ${e.message}`); }
  if (!isObj(m)) bad("mod.json must be an object");
  if (!isStr(m.id) || !ID_RE.test(m.id)) bad("id must be lowercase letters, digits and dashes (up to 40)");
  if (m.id !== id) bad(`id "${m.id}" must equal the folder name "${id}"`);
  if (!isStr(m.name) || !m.name) bad("name must be a string");
  if (!isStr(m.version) || !m.version) bad("version must be a string");
  const main = m.main == null ? null : inside(dir, m.main, "main");
  const panel = m.panel == null ? null : inside(dir, m.panel, "panel");
  let faces = null;
  if (m.faces != null) {
    if (!panel) bad("faces needs panel");
    if (!Array.isArray(m.faces) || m.faces.length < 2 || m.faces.length > 6 || !m.faces.every((f) => isStr(f) && FACE_RE.test(f)) || new Set(m.faces).size !== m.faces.length)
      bad("faces must be 2 to 6 unique ids (lowercase letters, digits and dashes, up to 20)");
    faces = m.faces;
  }
  const icon = inside(dir, m.icon ?? "icon.png", "icon");
  if (!/\.(png|svg)$/.test(icon)) bad("icon must be a .png or .svg file");
  const st = await stat(join(dir, icon)).catch(() => null);
  if (!st?.isFile()) bad(`icon ${icon} not found`);
  const area = m.area == null ? null : checkArea(dir, m.area);
  return { id: m.id, name: m.name, version: m.version, dir, main, panel, faces, icon, area };
}

/** → { ok: true, mod } or { ok: false, id (the folder name), reason } */
export async function readManifest(dir) {
  const id = basename(resolve(dir));
  try { return { ok: true, mod: await build(dir, id) }; }
  catch (e) { if (e instanceof Bad) return { ok: false, id, reason: e.message }; throw e; }
}

/** Every folder in modsDir, read; files are skipped; a missing dir is []. Sorted by id. */
export async function scanMods(modsDir) {
  let entries;
  try { entries = await readdir(modsDir, { withFileTypes: true }); } catch { return []; }
  const dirs = entries.filter((e) => e.isDirectory() || (e.isSymbolicLink())).map((e) => e.name);
  const out = [];
  for (const name of dirs) {
    const dir = join(modsDir, name);
    if (!(await stat(dir).catch(() => null))?.isDirectory()) continue;
    out.push(await readManifest(dir));
  }
  return out.sort((a, b) => (a.ok ? a.mod.id : a.id).localeCompare(b.ok ? b.mod.id : b.id));
}
