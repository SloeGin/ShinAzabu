// @ts-check
// One machine's floor (pure: no THREE, no DOM): seating (who has which slot) + the theme's arrangement (where the slots are)
// = the plan everything else reads (contracts/theme.d.ts). plan stays pure: time only enters as opts.now. Also the spaces'
// colours and names, and the world split per machine. Deterministic: colours come from an FNV-1a hash of the id / address.

import { seat } from "./seating.js";
import { choose, groupsOfWorld, seatMembers } from "./groups.js";
import { hash32 } from "./hash.js";
export { hash32 };

/**
 * Space colours: Prompt v4 §7 candy palette for the sign; rug = the same hue, muted and darker (large lit area). No red:
 * red means close / dismiss (the quick radial, the space list), so no space wears it. Violet took coral's place (same
 * slot, so every other space keeps its colour).
 */
export const ZONE_PALETTE = Object.freeze([
  { name: "violet", sign: 0xb59cff, rug: 0x8a7bb4, chair: 0x6a5c94 },
  { name: "mustard", sign: 0xffd36e, rug: 0xc29a52, chair: 0x9c7a3e },
  { name: "sky", sign: 0x7fd1ff, rug: 0x6f97b0, chair: 0x52788f },
  { name: "mint", sign: 0x9be38f, rug: 0x7ea36e, chair: 0x5f8352 },
  { name: "lilac", sign: 0xf6a5ff, rug: 0xa07fae, chair: 0x7f628c },
  { name: "orange", sign: 0xff9f5a, rug: 0xc07a4c, chair: 0x9a5e38 },
  { name: "blue", sign: 0x6f8cff, rug: 0x6474b0, chair: 0x4c5a8f },
  { name: "teal", sign: 0x5fd0b8, rug: 0x55a08f, chair: 0x3f8070 },
].map((c) => Object.freeze(c)));

export const zoneColor = (roomId) => ZONE_PALETTE[hash32(roomId) % ZONE_PALETTE.length];
export const seatColor = (address) => ZONE_PALETTE[hash32("seat:" + address) % ZONE_PALETTE.length].sign;

/** Display name of a room (name, else the folder's last part, else the id). */
export function roomName(r) {
  const n = typeof r?.name === "string" ? r.name.trim() : "";
  if (n) return n;
  return String(r?.folder ?? "").split("/").filter(Boolean).pop() || String(r?.id ?? "?");
}

/**
 * plan(rooms, people, prev, opts) → Plan. rooms / people: this machine's only (the caller splits the world per machine).
 * opts: { theme, groups?: the floor's groups (floorWorld), center = {x: 0, z: 0}, page = 0, minFloor?: {w, d}, now?, forget? } (see seating.js seat).
 * @param {any[]} rooms @param {any[]} people @param {any} prev
 * @param {{ theme: import("./contracts/theme.d.ts").Theme, center?: { x: number, z: number }, page?: number, minFloor?: { w: number, d: number } | null, now?: number, forget?: Iterable<string>, groups?: import("./groups.js").WorldGroup[] }} opts
 * @returns {import("./contracts/theme.d.ts").Plan}
 */
export function plan(rooms, people, prev, { theme, center = { x: 0, z: 0 }, page = 0, minFloor = null, now, forget, groups = [] }) {
  const s = seat(rooms, people, prev, { theme: theme.id, slots: theme.slots, now, forget });
  const byId = new Map(groups.map((g) => [g.id, g])), had = prev?.groups ?? {}, own = prev?.theme === theme.id;
  const open = theme.groups ? choose(groups, people, Object.keys(had), theme.groups.most) : [];
  const wants = open.map((id) => ({ id, members: Math.min(byId.get(id)?.members.length ?? 0, theme.groups?.seats ?? 0), own: own ? had[id]?.own : undefined }));
  const a = theme.arrange(s.needs, own ? prev : null, { center, page, minFloor, away: s.away, groups: wants });
  /** @type {Record<string, any>} */ const seats = {};
  /** @type {Record<string, import("./contracts/theme.d.ts").Zone>} */ const zones = {};
  for (const [id, at] of Object.entries(a.zones)) {
    const room = s.byId.get(id), slots = s.slotsOf.get(id) ?? new Map(), who = new Map([...slots].map(([address, slot]) => [slot, address]));
    const z = zones[id] = { ...at, name: roomName(room), machine: room.machine ?? null, online: room.online !== false, color: zoneColor(id).sign,
      deskList: at.deskList.map((dk) => ({ ...dk, occupant: who.get(dk.slot) ?? null })) };
    for (const [address, slot] of slots) {
      const dk = z.deskList[slot];
      seats[address] = { zone: id, slot, pos: dk.chair, facing: dk.facing, chair: dk.chair, desk: dk.pos, approach: dk.approach, seatY: dk.seatY, stand: dk.stand, color: seatColor(address) };
    }
  }
  for (const [id, r] of Object.entries(s.dealt.rooms)) r.own = a.places ? a.places[id] : a.zones[id]?.own;
  /** @type {Record<string, import("./contracts/theme.d.ts").Group>} */ const places = {}, who = new Map(people.map((p) => [String(p.address), p]));
  for (const id of open) {
    const g = byId.get(id), at = a.groups?.[id];
    if (!g || !at) continue;
    const was = Object.fromEntries((had[id]?.members ?? []).map((/** @type {any} */ m) => [m.address, m.seat])), busy = new Set(g.members.filter((m) => who.get(m)?.at === id));
    const seatOf = seatMembers(g.members, at.seats.length, was, busy);
    places[id] = { ...at, name: g.name, color: zoneColor(id).sign, members: g.members.map((m) => ({ address: m, name: who.get(m)?.name ?? "", seat: seatOf[m], here: busy.has(m) && seatOf[m] !== null })) };
  }
  return { ...a, zones, groups: places, dealt: s.dealt, theme: theme.id, order: s.order, seats, overflow: s.overflow, gen: s.gen, retired: s.retired };
}

/** Signature of what people walk by: equal keys ⇒ the walking grid, doors and idle spots can stay. */
export function layoutKey(p) {
  if (!p) return "";
  return JSON.stringify([p.theme, p.floor.w, p.floor.d, p.page, p.order.filter((id) => p.zones[id]).map((id) => {
    const z = p.zones[id];           // online is state (setState), not geometry
    return [id, z.name, z.color, z.rect, z.deskList.map((d) => [d.pos, d.facing, d.chair, d.approach])];
  }), p.obstacles, p.doors, p.waiting, p.spots, Object.values(p.groups ?? {}).map((g) => [g.id, g.rect, g.seats.map((/** @type {any} */ s) => s.chair)])]);
}

/** Signature of everything that can change a plan (rooms, people address/room/parent, page, minFloor); states excluded.
 * @param {any[]} rooms @param {any[]} people @param {{ page?: number, minFloor?: { w: number, d: number } | null, groups?: import("./groups.js").WorldGroup[] }} [opts] */
export function planInputsKey(rooms, people, { page = 0, minFloor = null, groups = [] } = {}) {
  return JSON.stringify([page, minFloor ? [minFloor.w, minFloor.d] : null,
    (rooms ?? []).map((r) => [r?.id, r?.name, r?.folder, r?.machine ?? null, r?.online !== false]),
    (people ?? []).map((p) => [p?.address, p?.room, p?.parent ?? null, ...(groups.length ? [p?.at ?? null, p?.name ?? null] : [])]),
    groups.map((g) => [g.id, g.name, g.members])]);
}

// ------------------------------------------------------------------ the world, per machine

/** Machines with a floor: local (null) first, then by name (world.machines, minus temporary, plus rooms' machines). */
export function machineList(world) {
  const names = new Set();
  for (const m of world?.machines ?? []) if (m && m.name != null && !m.temporary) names.add(String(m.name));
  for (const r of world?.rooms ?? []) if (r?.machine != null) names.add(String(r.machine));
  return [null, ...[...names].sort((a, b) => a.localeCompare(b))];
}
/** A remote machine that is listed but not connected: its floor is grey. */
export function machineDown(world, machine) {
  const ms = (world?.machines ?? []).find((x) => x?.name === machine);
  return Boolean(machine != null && ms && ms.state && ms.state !== "connected");
}
/**
 * One machine's rooms, people (agents only), groups and terminals (its office terminals: world.shells with embedded);
 * rooms of a machine that is not connected count as offline.
 */
export function floorWorld(world, machine) {
  const m = machine ?? null;
  const down = machineDown(world, m);
  const rooms = (world?.rooms ?? []).filter((r) => (r?.machine ?? null) === m).map((r) => (down ? { ...r, online: false } : r));
  const ids = new Set(rooms.map((r) => String(r.id)));
  const people = (world?.people ?? []).filter((p) => ids.has(String(p?.room)));
  const terminals = (world?.shells ?? []).filter((s) => s?.embedded === true && ids.has(String(s?.room)));
  // groups are the source's own, on this computer
  return { rooms, people, terminals, groups: m === null ? groupsOfWorld(world) : [] };
}
/** Office terminals as desk members for plan() and the scene: kind "terminal", always "working" (the monitor runs code). */
export function terminalMembers(terminals) {
  return (terminals ?? []).map((s) => ({ address: s.address, room: s.room, tab: s.tab, name: s.title || s.address, kind: "terminal", state: "working" }));
}
