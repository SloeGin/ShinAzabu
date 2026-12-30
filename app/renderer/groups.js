// @ts-check
// Groups of people (Orca's bots) and their places in the office (pure): which groups have one, and who sits where there. What a
// place looks like is the theme's (contracts/theme.d.ts ArrangedGroup).

import { helped } from "./buddies.js";

/** @typedef {{ id: string, name: string, members: string[], last: number }} WorldGroup last: ms, when a chat of it last moved */

/** The world's groups with the members that are there; one with nobody is left out. An already prepared list stays as it is.
 * @param {any} world @returns {WorldGroup[]} */
export function groupsOfWorld(world) {
  const people = new Map((world?.people ?? []).filter((/** @type {any} */ p) => p?.address != null).map((/** @type {any} */ p) => [String(p.address), p]));
  return (Array.isArray(world?.groups) ? world.groups : []).filter((/** @type {any} */ g) => g?.id != null && Array.isArray(g.members)).map((/** @type {any} */ g) => {
    const members = g.members.map(String).filter((/** @type {string} */ a) => people.has(a));
    const times = members.flatMap((/** @type {string} */ a) => people.get(a).chats ?? []).filter((/** @type {any} */ c) => c.group === g.id).map((/** @type {any} */ c) => Number(c.at) || 0);
    return { id: String(g.id), name: String(g.name ?? ""), members, last: Number.isFinite(g.last) ? g.last : Math.max(0, ...times) };
  }).filter((/** @type {WorldGroup} */ g) => g.members.length);
}

/**
 * The world as the scene shows it: an open group chat calls its members to the group's place, and whoever works, has buddies at work, or waits for an
 * answer in the middle of it, is at the desk. `at` says so from here on (in the world it is the group somebody is busy in).
 * @param {any} world @param {string | null} open the group whose chat is open @returns {any}
 */
export function gathered(world, open) {
  if (!world?.groups?.length) return world;
  const called = new Set(open == null ? [] : world.groups.find((/** @type {any} */ g) => g?.id === open)?.members ?? []);
  return { ...world, people: (world.people ?? []).map((/** @type {any} */ p) => ({ ...p, at: called.has(p.address) && p.state !== "working" && p.state !== "blocked" && !helped(p) ? open : null })) };
}

/**
 * The groups with a place, at most `most`. Those with somebody busy in them come first, then the latest; one that has a place
 * (prev) keeps it as long as no busy one is without.
 * @param {WorldGroup[]} groups @param {any[]} people @param {string[]} prev @param {number} most @returns {string[]}
 */
export function choose(groups, people, prev, most) {
  const busy = new Set(people.map((p) => p?.at).filter((x) => x != null));
  const rank = [...groups].sort((a, b) => Number(busy.has(b.id)) - Number(busy.has(a.id)) || b.last - a.last).map((g) => g.id);
  const out = prev.filter((id) => rank.includes(id)).slice(0, most);
  for (const id of rank) if (out.length < most && !out.includes(id)) out.push(id);
  for (const id of rank) {
    if (!busy.has(id) || out.includes(id)) continue;
    const quiet = [...out].filter((x) => !busy.has(x)).sort((a, b) => rank.indexOf(b) - rank.indexOf(a))[0];
    if (quiet === undefined) break;
    out[out.indexOf(quiet)] = id;
  }
  return out;
}

/**
 * Who sits where: a member keeps the seat (prev). With more members than seats the busy ones come first, and somebody who is
 * not busy makes room.
 * @param {string[]} members @param {number} seats @param {Record<string, number | null>} prev @param {Set<string>} busy @returns {Record<string, number | null>}
 */
export function seatMembers(members, seats, prev, busy) {
  /** @type {(string | null)[]} */ const at = Array(seats).fill(null);
  for (const a of members) { const s = prev[a]; if (s != null && s < seats && at[s] === null) at[s] = a; }
  const left = members.filter((a) => !at.includes(a));
  for (const a of [...left.filter((x) => busy.has(x)), ...left.filter((x) => !busy.has(x))]) {
    let s = at.indexOf(null);
    if (s < 0 && busy.has(a)) s = at.findIndex((x) => x !== null && !busy.has(x));
    if (s >= 0) at[s] = a;
  }
  return Object.fromEntries(members.map((a) => [a, at.includes(a) ? at.indexOf(a) : null]));
}
