import os from "node:os";
// Pure derivation: herdr-app docs + core terminals + machines -> rooms, people, shells.

export const isEmbedded = (labels) => labels?.["shinazabu.embedded"] === "1";

/** Started through the agent launcher (Herdr's or actions.js agentArgv): an agent, also before it reports a status. */
const isAgentLaunch = (argv) => argv?.[0] === "sh" && argv[1] === "-c" && String(argv[3] ?? "").startsWith("exec ");

const machineOf = (address) => {
  const i = address.indexOf("/");
  return i < 0 ? "" : address.slice(0, i);
};
const qualify = (machine, id) => (machine ? `${machine}/${id}` : id);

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
const firstTerminal = (node) => {
  if (!node) return null;
  if (node.content?.terminal) return node.content.terminal;
  for (const c of node.children ?? []) {
    const t = firstTerminal(c);
    if (t) return t;
  }
  return null;
};

/** Label: the end (ms) of the last turn seen while the core still called the agent working (see roomsFrom). */
export const SEEN_END = "shinazabu.seen_end";

/** How many subagents of this terminal's agent are at work (the core keeps them in its records, by id). */
export const runningAgents = (t) => Object.values(t?.records ?? {}).filter((r) => r?.state === "working").length;

/**
 * turnEnded: address → end (ms, 0 when unknown) of agents herdr-core calls working whose turn already ended (a
 * background shell or a subagent still runs). The core's turn number goes up only once it stops calling them working,
 * so whether such a turn was seen is told by its end (SEEN_END).
 *
 * Every shell in a space is an office terminal (embedded: a desk, a drawer, Manage), whoever opened it. Not yet: an
 * agent still starting, and one that just lost its status (wasAgent: addresses), until services/leftover.js labels it.
 */
export function roomsFrom({ docs = {}, terminals = [], machines = [], turnEnded = new Map(), wasAgent = new Set() } = {}) {
  const online = (m) => !m || machines.some((x) => x.name === m && x.state === "connected");
  const rooms = [];
  const liveTerms = new Map(terminals.filter((t) => t.state === "live").map((t) => [t.address, t]));
  // Where a space is now (as Herdr says): its first terminal's live folder (the program's, else the shell's), else
  // the folder it was made in. New shells start there and its ports are matched against it.
  const liveFolder = (machine, sp) => {
    const tid = firstTerminal(sp.tabs?.[0]?.root);
    const t = tid && liveTerms.get(qualify(machine, tid));
    return (t && (t.foreground?.cwd ?? t.cwd)) || sp.folder || "";
  };
  const roomName = (machine, sp) => {
    if (sp.name) return sp.name;
    const dir = liveFolder(machine, sp);
    return (dir && dirName(machine, dir)) || "~";
  };
  const tabName = new Map(); // qualified tab id -> name
  for (const [machine, doc] of Object.entries(docs)) {
    for (const sp of doc?.spaces ?? []) {
      const tabs = (sp.tabs ?? []).map((t) => ({ id: qualify(machine, t.id), name: t.name ?? "" }));
      for (const t of tabs) tabName.set(t.id, t.name);
      rooms.push({
        id: qualify(machine, sp.id),
        machine: machine || null,
        name: roomName(machine, sp),
        folder: liveFolder(machine, sp),
        madeIn: sp.folder ?? "",
        tabs,
        online: online(machine),
      });
    }
  }

  const live = terminals.filter((t) => t.state === "live");
  const byAddr = new Map(live.map((t) => [t.address, t]));
  const place = (t) => {
    const m = machineOf(t.address);
    const sp = t.labels?.["herdr.space"], tb = t.labels?.["herdr.tab"];
    return { room: sp ? qualify(m, sp) : null, tab: tb ? qualify(m, tb) : null };
  };
  const parentAddr = (t) => (t.parent ? (t.parent.includes("/") ? t.parent : qualify(machineOf(t.address), t.parent)) : null);

  const people = [], shells = [];
  for (const t of live) {
    let { room, tab } = place(t);
    const parent = parentAddr(t);
    const pt = parent && byAddr.get(parent);
    if (pt && t.status && typeof t.status === "object") {
      const pp = place(pt);
      if (pp.room) ({ room, tab } = pp);
    }
    if (t.status && typeof t.status === "object") {
      const turn = Number(t.turn) || 0;
      const seenTurn = Number(t.labels?.["herdr.seen"]) || 0;
      const end = t.status.state === "working" ? turnEnded.get(t.address) : undefined;
      let state = t.status.state, background = null, seen = seenTurn >= turn;
      if (end !== undefined) {
        const n = runningAgents(t);
        state = "done"; background = t.status.msg ?? (n ? `${n} agent${n > 1 ? "s" : ""} still running` : null);
        if (end) seen = Number(t.labels?.[SEEN_END]) === end;
      }
      if (state === "done" && seen) state = "idle";
      const tn = tabName.get(tab) ?? "";
      const name = t.labels?.["herdr.display"] || t.labels?.display ||
        (tn && !/^\d+$/.test(tn) ? tn : "") || t.title || t.address;
      people.push({
        address: t.address, room, tab, name, app: t.status.app ?? null, state,
        seenTurn, turn, since: end || (t.status_ms ?? null), parent: parent ?? null,
        activity: null, title: t.title ?? "", background,
      });
    } else if (room) {
      shells.push({ address: t.address, room, tab, title: t.title ?? "", embedded: isEmbedded(t.labels) || !(wasAgent.has(t.address) || isAgentLaunch(t.argv)) });
    }
  }
  return { rooms, people, shells };
}
