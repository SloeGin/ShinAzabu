// @ts-check
// Orca's answers, one function for each: what the office needs of them. Orca changes often, so an entry that cannot be used is
// left out, a field that is not what it was gets a plain value, and only a missing list is an error (the last data then stays).

/** kind: stopped (Orca does not run), timeout, refused (Orca's own words in the message), shape (not an answer we know). */
export class OrcaError extends Error {
  /** @param {"stopped" | "timeout" | "refused" | "shape"} kind @param {string} message @param {string} [requestId] a sent message that may have arrived */
  constructor(kind, message, requestId) { super(message); this.name = "OrcaError"; this.kind = kind; if (requestId) this.requestId = requestId; }
}

const text = (/** @type {unknown} */ x) => (typeof x === "string" ? x : "");
const time = (/** @type {unknown} */ x) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);
/** @param {any} result @param {string} key @returns {any[]} */
function list(result, key) {
  const l = result?.[key];
  if (!Array.isArray(l)) throw new OrcaError("shape", `orca: no ${key}`);
  return l.filter((x) => x && typeof x === "object");
}
/** @template T @param {T[]} l @param {(x: T) => string} id */
const known = (l, id) => { const seen = new Set(); return l.filter((x) => { const i = id(x); if (!i || seen.has(i)) return false; seen.add(i); return true; }); };

/** @typedef {{ id: string, name: string, agent: string, paused: boolean, specialty: string }} Bot */
/** @typedef {{ id: string, title: string, at: number, home: boolean, closed: boolean, lastAsked: string, lastSaid: string }} Chat */
/** @typedef {"working" | "blocked" | "done" | "idle"} State */
/** @typedef {{ id: string, agent: string, state: State, at: number, said: string }} Agent */
/** @typedef {{ kind: "message" | "tool" | "question", role?: "user" | "assistant", text?: string, name?: string, state?: string, pending?: boolean }} Entry */
/** @typedef {{ id: string, name: string, members: { bot: string, chat: string }[] }} Group */

/** @returns {"ready" | "stopped"} */
export const status = (/** @type {any} */ r) => (r?.runtime?.reachable === true && r.runtime.state === "ready" ? "ready" : "stopped");
/** @returns {Bot[]} */
export const bots = (/** @type {any} */ r) => known(list(r, "bots"), (b) => text(b.id)).map((b) => ({ id: b.id, name: text(b.name).trim() || b.id, agent: text(b.agent), paused: b.paused === true, specialty: text(b.specialty) }));
/** @returns {Chat[]} */
export const chats = (/** @type {any} */ r) => known(list(r, "chats"), (c) => text(c.id)).map((c) => ({ id: c.id, title: text(c.title), at: time(c.lastActivityAt), home: c.home === true, closed: c.closed === true, lastAsked: text(c.lastAsked), lastSaid: text(c.lastSaid) }));
/** @returns {Agent[]} */
export const agents = (/** @type {any} */ r) => known(list(r, "agents"), (a) => text(a.orcaSessionId)).map((a) => ({
  id: a.orcaSessionId, agent: text(a.agent), at: time(a.updatedAt), said: text(a.lastAssistantMessage),
  state: a.state === "waiting" ? "blocked" : ["working", "blocked", "done"].includes(a.state) ? a.state : "idle",
}));
/** @typedef {{ id: string, name: string, repos: string[] }} Project */
/** @returns {Project[]} */
export const projects = (/** @type {any} */ r) => known(list(r, "projects"), (p) => text(p.id)).map((p) => ({ id: p.id, name: text(p.displayName).trim() || p.id, repos: Array.isArray(p.sourceRepoIds) ? p.sourceRepoIds.filter(text) : [] }));
/** @returns {Set<string>} */
export const hidden = (/** @type {any} */ r) => new Set(list(r, "repos").filter((x) => text(x.id) && x.hiddenAt).map((x) => x.id));
/** @returns {{ entries: Entry[], limited: boolean }} */
export const read = (/** @type {any} */ r) => ({
  limited: r?.limited === true,
  entries: list(r, "entries").flatMap((/** @returns {Entry[]} */ (e) => {
    if (e.kind === "message" && (e.role === "user" || e.role === "assistant") && text(e.text)) return [{ kind: "message", role: e.role, text: e.text }];
    if (e.kind === "tool") return [{ kind: "tool", name: text(e.name), state: text(e.state) }];
    if (e.kind === "question" && text(e.text)) return [{ kind: "question", text: e.text, pending: e.pending === true }];
    return [];
  })),
});
/** queued: the chat is busy and takes it after its present turn. */
export const sent = (/** @type {any} */ r) => ({ requestId: text(r?.receipt?.requestId) || null, queued: r?.receipt?.delivery === "admitted_queued" });
/** What internal.cjs prints. @returns {{ projects: Map<string, string>, groups: Group[] | null }} */
export function inner(/** @type {any} */ r) {
  /** @type {Map<string, string>} */ const of = new Map();
  for (const p of Array.isArray(r?.projects) ? r.projects : []) if (text(p?.id) && text(p?.projectId)) of.set(p.id, p.projectId);
  return {
    projects: of,
    groups: !Array.isArray(r?.groups) ? null : known(list(r, "groups"), (g) => text(g.id)).map((g) => ({
      id: g.id, name: text(g.name).trim() || g.id,
      members: known(Array.isArray(g.members) ? g.members : [], (m) => text(m?.bot)).map((m) => ({ bot: m.bot, chat: text(m.chat) })),
    })),
  };
}
