// @ts-check
// herdr-core's terminals, labels and herdr-app documents ↔ the office's shapes (contracts/terminals.d.ts). Pure.
// Terminals that run now carry these label names, so none may change.

/** @import { Terminal, Marks, RoomRecord } from "../../contracts/terminals.d.ts" */

const EMBEDDED = "shinazabu.embedded", SEEN = "herdr.seen", SEEN_END = "shinazabu.seen_end", SECRETARY = "shinazabu.secretary", FORWARD = "office.forward";
export const SPACE = "herdr.space", TAB = "herdr.tab", NAME = "herdr.display";

/** The machine in front of an address or id; "" for this one. @param {string} id */
export const machineOf = (id) => { const i = id.indexOf("/"); return i < 0 ? "" : id.slice(0, i); };
/** A machine's own document and terminals name each other without the machine. @param {string} id */
export const bare = (id) => (id.includes("/") ? id.slice(id.indexOf("/") + 1) : id);
/** @param {string | null} machine @param {string} id */
export const qualify = (machine, id) => (machine ? `${machine}/${id}` : id);

/** @param {Record<string, string>} l @returns {Marks} */
function toMarks(l) {
  /** @type {Marks} */
  const m = {};
  if (l[EMBEDDED] === "1") m.embedded = true;
  if (l[SEEN] != null) m.seenTurn = Number(l[SEEN]) || 0;
  if (l[SEEN_END] != null) m.seenEnd = Number(l[SEEN_END]);
  if (l[SECRETARY] != null) m.secretary = l[SECRETARY];
  if (l[FORWARD]) {
    m.forward = { room: l[FORWARD], machine: l[`${FORWARD}.machine`] ?? null, port: Number(l[`${FORWARD}.port`]), local: Number(l[`${FORWARD}.local`]), boot: l[`${FORWARD}.boot`] ?? null };
  }
  return m;
}

/** @param {Marks} m @returns {Record<string, string>} */
export function toLabels(m) {
  /** @type {Record<string, string>} */
  const l = {};
  if (m.embedded != null) l[EMBEDDED] = m.embedded ? "1" : "";
  if (m.seenTurn != null) l[SEEN] = String(m.seenTurn);
  if (m.seenEnd != null) l[SEEN_END] = String(m.seenEnd);
  if (m.secretary != null) l[SECRETARY] = m.secretary;
  if (m.forward) {
    const f = m.forward;
    l[FORWARD] = f.room;
    if (f.machine != null) l[`${FORWARD}.machine`] = f.machine;
    l[`${FORWARD}.port`] = String(f.port);
    l[`${FORWARD}.local`] = String(f.local);
    if (f.boot != null) l[`${FORWARD}.boot`] = f.boot;
  }
  return l;
}

/** Subagents at work now: herdr keeps them in a terminal's records, by id. @param {any} raw @returns {number} */
export const runningAgents = (raw) => Object.values(raw.records ?? {}).filter((/** @type {any} */ r) => r?.state === "working").length;

/** @param {any} raw @returns {Terminal} */
export function toTerminal(raw) {
  const machine = machineOf(raw.address), l = raw.labels ?? {}, s = raw.status, turn = Number(raw.turn) || 0, fg = raw.foreground;
  return {
    address: raw.address,
    life: raw.state === "live" || raw.state === "finished" ? raw.state : "lost",
    turn,
    reported: s && typeof s === "object" ? {
      app: s.app ?? null, state: s.state, since: raw.status_ms ?? null, turn,
      subagents: runningAgents(raw),
      ...(s.msg != null ? { msg: s.msg } : {}), ...(s.model != null ? { model: s.model } : {}),
    } : null,
    title: raw.title ?? "",
    name: l[NAME] || l.display || "",
    cwd: raw.cwd ?? null,
    pid: raw.pid ?? null,
    foreground: fg ? { pid: fg.pid ?? null, name: fg.name ?? "", cwd: fg.cwd ?? null } : null,
    argv: raw.argv ?? null,
    createdAt: raw.created_ms ?? null,
    parent: raw.parent ? (raw.parent.includes("/") ? raw.parent : qualify(machine, raw.parent)) : null,
    room: l[SPACE] ? qualify(machine, l[SPACE]) : null,
    tab: l[TAB] ? qualify(machine, l[TAB]) : null,
    marks: toMarks(l),
  };
}

/** Every terminal id in a tab's layout, in order. @returns {string[]} */
export const terminalsOf = (/** @type {any} */ node) => (!node ? [] : node.content?.terminal ? [node.content.terminal] : (node.children ?? []).flatMap(terminalsOf));

/** The rooms in a machine's herdr-app document ("" : this one's); null when it has no list. @param {string} machine @param {any} doc @returns {RoomRecord[] | null} */
export function toRooms(machine, doc) {
  if (!Array.isArray(doc?.spaces)) return null;
  return doc.spaces.map((/** @type {any} */ sp) => ({
    id: qualify(machine, sp.id), machine: machine || null, name: sp.name ?? "", folder: sp.folder ?? "",
    tabs: (sp.tabs ?? []).map((/** @type {any} */ tab) => ({ id: qualify(machine, tab.id), name: tab.name ?? "", terminals: terminalsOf(tab.root).map((id) => qualify(machine, id)) })),
  }));
}
