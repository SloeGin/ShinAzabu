// @ts-check
// The border between the office's page and the frame an imported theme runs in (pure). forFrame: all a theme may ever know. fromFrame: a
// theme can send whatever it likes, so every message is rebuilt from the parts that make sense, or dropped.
import { buddiesOf, listed } from "../buddies.js";
import { groupsOfWorld } from "../groups.js";
import { roomName } from "../layout.js";
import { SECRETARY, secretaryFigure } from "../secretary.js";

const MAX_HEADS = 500, FAR = 1e6, SLOTS = /** @type {const} */ (["near", "meeting"]);
/** @param {any} v @returns {any[]} */ const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
/** @param {any} v */ const copy = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

/**
 * The world as the frame gets it. Of an agent: address, space, kind, state, whose helper they are, the group they are busy in, how many buddies they have and whether there is a list of them. No names, titles, activity, folders,
 * conversations. Always new objects.
 * @param {any} w
 */
export function forFrame(w) {
  const at = w?.weather && typeof w.weather === "object" ? { kind: w.weather.kind ?? null, fog: w.weather.fog ?? null } : null;
  const groups = groupsOfWorld({ groups: list(w?.groups), people: list(w?.people) });
  return {
    ...(groups.length ? { groups } : {}),
    machines: list(w?.machines).map((m) => ({ name: m.name ?? null, state: m.state ?? null, temporary: m.temporary === true })),
    rooms: list(w?.rooms).map((r) => ({ id: r.id, machine: r.machine ?? null, name: roomName(r), online: r.online !== false })),
    people: list(w?.people).map((p) => ({ address: p.address, room: p.room, kind: p.kind ?? null, state: p.state ?? null, parent: p.parent ?? null, ...(p.at != null ? { at: p.at } : {}), ...(buddiesOf(p) ? { buddies: { ...buddiesOf(p), ...(listed(p) ? { listed: true } : {}) } } : {}) })),
    shells: list(w?.shells).filter((s) => s.embedded === true).map((s) => ({ address: s.address, room: s.room, embedded: true })),
    mods: list(w?.mods).map((m) => ({ id: m.id, name: m.name ?? "", version: m.version ?? null, icon: m.icon ?? null, enabled: m.enabled === true, status: m.status ?? null, area: m.area ?? null, glass: m.glass !== false, manifestArea: copy(m.manifestArea), state: m.state ?? null, unread: Number(m.unread) || 0 })),
    usage: list(w?.usage).map((u) => ({ app: u.app, name: u.name, code: u.code, icon: u.icon ?? null, stale: u.stale === true, windows: list(u.windows).map((x) => ({ span: x.span, left: x.left, timeLeft: x.timeLeft ?? null, resetsAt: x.resetsAt ?? null })) })),
    weather: at, secretary: secretaryFigure(w ?? {}),
  };
}

/** What the page itself knows, to hold the frame's words against. @param {any} w */
export function knownOf(w) {
  return {
    addresses: new Set([SECRETARY, ...[...list(w?.people), ...list(w?.shells)].map((p) => String(p.address))]), rooms: new Set(list(w?.rooms).map((r) => String(r.id))), groups: new Set(list(w?.groups).map((g) => String(g.id))),
    mods: new Set(list(w?.mods).map((m) => String(m.id))), machines: new Set([null, ...[...list(w?.machines).map((m) => m.name), ...list(w?.rooms).map((r) => r.machine)].filter((m) => m != null).map(String)]),
  };
}

class Bad extends Error {}
/** @param {any} v @param {number} [max] */ const num = (v, max = FAR) => { if (typeof v !== "number" || !(Math.abs(v) <= max)) throw new Bad(); return v; };
/** @param {any} v @param {number} from @param {number} to */ const whole = (v, from, to) => { if (!Number.isInteger(v) || v < from || v > to) throw new Bad(); return v; };
/** @param {Set<any>} set @param {any} v */ const oneOf = (set, v) => { if (!set.has(v)) throw new Bad(); return v; };
/** One line of plain text. @param {any} v @param {number} [max] */ const line = (v, max = 200) => { if (typeof v !== "string") throw new Bad(); return v.slice(0, 4 * max).replace(/[\p{Cc}\p{Zl}\p{Zp}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, " ").trim().slice(0, max); };
/** @param {any} v */ const matrix = (v) => { if (!(v instanceof Float32Array) || v.length !== 16) throw new Bad(); v.forEach((x) => num(x)); return Array.from(v); };
/** @param {any} v */ const xyz = (v) => ({ x: num(v.x), y: num(v.y), z: num(v.z) });
/** @param {any} v */ const rect = (v) => ({ x0: num(v.x0), x1: num(v.x1), z0: num(v.z0), z1: num(v.z1) });
/** @param {any} v */ const words = (v) => ({ zh: line(v.zh), en: line(v.en) });
/** The entries whose key is known. @param {any} v @param {Set<any>} keys @param {(x: any) => any} f */
const entries = (v, keys, f) => { if (!v || typeof v !== "object") throw new Bad(); const all = Object.keys(v); if (all.length > 5000) throw new Bad(); return Object.fromEntries(all.filter((k) => keys.has(k)).map((k) => [k, f(v[k])])); };

/** @type {Record<string, (m: any, known: ReturnType<typeof knownOf>) => any>} */
const READ = {
  ready: (m) => ({ meta: { slotNames: { near: words(m.meta.slotNames.near), meeting: words(m.meta.slotNames.meeting) }, weatherHint: words(m.meta.weatherHint) } }),
  state: (m, known) => {
    if (!Array.isArray(m.heads) || m.heads.length > MAX_HEADS) throw new Bad();
    return {
      proj: matrix(m.proj), world: matrix(m.world), heads: m.heads.filter((/** @type {any} */ h) => known.addresses.has(h.address)).map((/** @type {any} */ h) => ({ address: h.address, ...xyz(h) })),
      secretary: m.secretary ? { address: SECRETARY, ...xyz(m.secretary) } : null,
      recs: entries(m.recs, known.addresses, (r) => ({ ...xyz(r), zone: known.rooms.has(r.zone) ? r.zone : null })),
    };
  },
  plan: (m, known) => {
    const p = m.plan, gen = whole(m.gen, 0, Number.MAX_SAFE_INTEGER); if (p === null) return { gen, plan: null };
    const pages = whole(p.pages, 1, 1000);
    return { gen, plan: {
      machine: oneOf(known.machines, p.machine), center: { x: num(p.center.x), z: num(p.center.z) }, page: whole(p.page, 0, pages - 1), pages,
      seats: entries(p.seats, known.addresses, (s) => ({ pos: [num(s.pos[0]), num(s.pos[1])] })), zones: entries(p.zones, known.rooms, (z) => ({ rect: rect(z.rect), color: whole(z.color, 0, 0xffffff) })), ...(p.groups ? { groups: entries(p.groups, known.groups, (g) => ({ rect: rect(g.rect) })) } : {}),
      modSlots: Object.fromEntries(SLOTS.map((k) => [k, { plot: rect(p.modSlots[k].plot) }])),
    } };
  },
  click: (m, known) => {
    if (m.type === "person") return { type: "person", address: oneOf(known.addresses, m.address) };
    const at = { x: num(m.x, 1e5), y: num(m.y, 1e5) };
    if (m.type === "sign") return { type: "sign", room: oneOf(known.rooms, m.room), ...at };
    if (m.type === "buddies") return { type: "buddies", address: oneOf(known.addresses, m.address), ...at };
    if (m.type === "group") return { type: "group", group: oneOf(known.groups, m.group), ...at };
    if (m.type === "thing" && (m.thing === "reception" || (typeof m.thing === "string" && m.thing.startsWith("mod:") && known.mods.has(m.thing.slice(4))))) return { type: "thing", thing: m.thing, ...at };
    throw new Bad();
  },
  cursor: (m) => ({ cursor: oneOf(new Set(["", "pointer", "grab", "grabbing"]), m.cursor) }),
  area: (m, known) => ({ id: oneOf(known.mods, m.id), ...(m.error != null ? { error: line(m.error) } : { fits: SLOTS.filter((k) => m.fits.includes(k)) }) }),
  pong: (m) => ({ n: whole(m.n, 0, Number.MAX_SAFE_INTEGER) }),
  failed: (m) => ({ why: line(m.why, 300) }),
};
/** @param {any} m a message from the frame @param {ReturnType<typeof knownOf>} known @returns {any} the message made anew, or null */
export function fromFrame(m, known) {
  try { return Object.hasOwn(READ, m.k) ? { k: m.k, ...READ[m.k](m, known) } : null; } catch { return null; }
}
