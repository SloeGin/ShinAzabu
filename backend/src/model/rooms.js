// @ts-check
import os from "node:os";
import { t as tr } from "../i18n.js";
// Pure derivation: room records + terminals + agents' statuses + machines -> rooms, people, shells, and the secretary apart.

/** @import { RoomRecord, Terminal, Machine } from "../contracts/terminals.d.ts" */
/** @import { AgentStatus } from "../contracts/agents.d.ts" */

/** Started through the agent launcher (actions.js agentArgv, or Herdr's): an agent, also before it reports a status. */
const isAgentLaunch = (argv) => argv?.[0] === "sh" && argv[1] === "-c" && String(argv[3] ?? "").startsWith("exec ");

const machineOf = (address) => {
  const i = address.indexOf("/");
  return i < 0 ? "" : address.slice(0, i);
};
const qualify = (machine, id) => (machine ? `${machine}/${id}` : id);
/**
 * → t => the secretary it is, or was started by at any depth: { key, address } (key: its mark, with the machine
 * in front on another one), else null. Ended ones count on the way up, and so do the `known` ones (address → the same)
 * that are not listed any more: what a secretary started is still its own when its terminal is gone.
 * @param {Iterable<Terminal>} terminals @param {Map<string, { key: string, address: string }>} known
 */
export function secretarysIn(terminals, known = new Map()) {
  /** @type {Map<string | null, Terminal>} */
  const byAddr = new Map([...terminals].map((t) => [t.address, t]));
  return (/** @type {Terminal | undefined} */ t) => {
    for (const seen = new Set(); t && !seen.has(t);) {
      const key = t.marks.secretary, up = t.parent;
      if (key != null) return { key: qualify(machineOf(t.address), key), address: t.address };
      if (up != null && !byAddr.has(up)) return known.get(up) ?? null;
      seen.add(t);
      t = byAddr.get(up);
    }
    return null;
  };
}

const isHome = (machine, dir) => {
  const d = dir.replace(/\/+$/, "");
  if (!machine) return d === os.homedir().replace(/\/+$/, "");
  return /^\/(home|Users)\/[^/]+$/.test(d);
};
const dirName = (machine, dir) => {
  const d = dir.replace(/\/+$/, "");
  if (!d) return "";
  return isHome(machine, d) ? "~" : d.slice(d.lastIndexOf("/") + 1);
};

/**
 * records: room records by machine ("" for this one), null for a machine without a list; statuses: address → the status of
 * the agent in it (held for a moment after it cleared, see World).
 * turnEnded: address → end (ms, 0 when unknown) of agents the core calls working whose turn already ended (a
 * background shell or a subagent still runs). The core's turn number goes up only once it stops calling them working,
 * so whether such a turn was seen is told by its end (marks.seenEnd).
 * plans: address → turn, of agents whose plan waits for the person (Claude Code's plan panel; the core says "done"):
 * blocked, with plan: true, seen or not, while that turn is the last one.
 * secretaryKey: the mark of this office's secretary; another office's secretary is nobody here.
 * secretarys: see secretarysIn.
 *
 * Every shell in a space is an office terminal (embedded: a desk, a drawer, Manage), whoever opened it. Not yet: an
 * agent still starting, and one that just lost its status (wasAgent: addresses), until services/leftover.js marks it.
 * @param {{ records?: Record<string, RoomRecord[] | null>, terminals?: Terminal[], statuses?: Map<string, AgentStatus | null>, machines?: Machine[],
 *   turnEnded?: Map<string, number>, plans?: Map<string, number>, secretaryKey?: string | null, secretarys?: Map<string, any>, wasAgent?: Set<string> }} from
 */
export function roomsFrom({ records = {}, terminals = [], statuses = new Map(), machines = [], turnEnded = new Map(), plans = new Map(), secretaryKey = null, secretarys = undefined, wasAgent = new Set() } = {}) {
  const online = (m) => !m || machines.some((x) => x.name === m && x.state === "connected");
  const live = terminals.filter((t) => t.life === "live");
  const byAddr = new Map(live.map((t) => [t.address, t]));
  /** @type {any[]} */
  const rooms = [];
  // Where a space is now: its first live terminal's folder (the program's, else the shell's), else
  // the folder it was made in, which may be gone by now (a closed terminal stays in the record until the
  // core takes it out). New shells start there and its ports are matched against it.
  const liveFolder = (/** @type {RoomRecord} */ r) => {
    const t = r.tabs.flatMap((tab) => tab.terminals).map((a) => byAddr.get(a)).find(Boolean);
    return (t && (t.foreground?.cwd ?? t.cwd)) || r.folder;
  };
  const roomName = (/** @type {RoomRecord} */ r) => {
    if (r.name) return r.name;
    const dir = liveFolder(r);
    return (dir && dirName(r.machine, dir)) || "~";
  };
  const tabName = new Map(); // tab id -> name
  for (const [machine, list] of Object.entries(records)) {
    for (const r of list ?? []) {
      for (const tab of r.tabs) tabName.set(tab.id, tab.name);
      rooms.push({
        id: r.id, machine: r.machine, name: roomName(r), folder: liveFolder(r), madeIn: r.folder,
        tabs: r.tabs.map(({ id, name }) => ({ id, name })), online: online(machine),
      });
    }
  }

  const ofSecretary = secretarysIn(terminals, secretarys);   // in no list
  const agent = (/** @type {Terminal} */ t, /** @type {AgentStatus} */ status, /** @type {any} */ { room, tab, name }) => {
    const turn = t.turn || status.turn;
    const seenTurn = t.marks.seenTurn ?? 0;
    const end = status.state === "working" ? turnEnded.get(t.address) : undefined;
    /** @type {string} */
    let state = status.state;
    /** @type {string | null} */
    let background = null;
    let seen = seenTurn >= turn;
    if (end !== undefined) {
      const n = status.subagents;
      state = "done"; background = status.msg ?? (n ? `${n} agent${n > 1 ? "s" : ""} still running` : null);
      if (end) seen = t.marks.seenEnd === end;
    }
    const plan = (state === "done" || state === "idle") && plans.get(t.address) === turn;
    if (plan) state = "blocked";
    else if (state === "done" && seen) state = "idle";
    return {
      address: t.address, room, tab, name, app: status.app, state,
      seenTurn, turn, since: end || status.since, created: t.createdAt, parent: t.parent,
      activity: null, title: t.title, background, ...(plan ? { plan } : {}),
    };
  };

  /** @type {any[]} */
  const people = [];
  /** @type {any[]} */
  const shells = [];
  /** @type {any} */
  let secretary = null;
  for (const t of live) {
    const status = statuses.get(t.address) ?? null;
    if (ofSecretary(t)) {
      // local only: on another machine the same key (the same path there) is that machine's office's
      if (!secretary && !machineOf(t.address) && secretaryKey != null && t.marks.secretary === secretaryKey && status) {
        secretary = { ...agent(t, status, { room: null, tab: null, name: tr("秘书") }), kind: "secretary" };
      }
      continue;
    }
    let { room, tab } = t;
    const from = t.parent && byAddr.get(t.parent);
    if (from && status && from.room) ({ room, tab } = from);
    if (status) {
      const tn = tabName.get(tab) ?? "";
      people.push(agent(t, status, { room, tab, name: t.name || (tn && !/^\d+$/.test(tn) ? tn : "") || t.title || t.address }));
    } else if (room) {
      shells.push({ address: t.address, room, tab, title: t.title, embedded: !!t.marks.embedded || !(wasAgent.has(t.address) || isAgentLaunch(t.argv)) });
    }
  }
  return { rooms, people, shells, secretary };
}
