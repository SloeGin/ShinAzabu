// @ts-check
// Pure derivation: Orca's bots, chats and groups → people, rooms and groups. A room is a project; a bot is one person, however
// many chats it has, and does what its most urgent chat does.
import { t } from "../../i18n.js";

/** @import { Agent, Bot, Chat, Group, Project, State } from "./shapes.js" */
/** @typedef {{ id: string, title: string, kind: "home" | "group" | "own", group?: string, state: State, at: number }} BotChat at: its last activity */

/** The chat a bot has as a member of a group: its id starts so, and its title is the group's name. */
const GROUP_CHAT = "bot-group-member-";
const RANK = { blocked: 3, working: 2, done: 1, idle: 0 };
const APPS = /** @type {Record<string, string>} */ ({ claude: "claude-code", kiro: "kiro-cli" });
export const NO_PROJECT = "orca:none";

/** Groups from the group chats' titles: two of one name are one then. @param {Map<string, Chat[]>} chats @returns {Group[]} */
function byTitle(chats) {
  /** @type {Map<string, Group>} */ const found = new Map();
  for (const [bot, list] of chats) for (const c of list) {
    if (c.closed || !c.id.startsWith(GROUP_CHAT)) continue;
    const id = `title:${c.title}`, g = found.get(id) ?? { id, name: c.title, members: [] };
    g.members.push({ bot, chat: c.id }); found.set(id, g);
  }
  return [...found.values()];
}

/**
 * @param {{ bots: Bot[], chats: Map<string, Chat[]>, agents: Agent[], projects: Project[], hidden?: Set<string>, projectOf: Map<string, string>,
 *   groups: Group[] | null, seen: Record<string, number>, asking?: Map<string, number> }} from
 *   groups null: Orca does not tell them; asking: chats whose bot asks something through the hub, and since when
 */
export function sceneOf({ bots, chats, agents, projects, hidden = new Set(), projectOf, groups, seen, asking = new Map() }) {
  const shut = (/** @type {Project} */ p) => p.repos.length > 0 && p.repos.every((r) => hidden.has(r)), closed = projects.filter(shut); projects = projects.filter((p) => !shut(p));
  const doing = new Map(agents.map((a) => [a.id, a])), named = new Map(projects.map((p) => [p.id, p.name]));
  const here = new Set(bots.map((b) => b.id)), all = groups ?? byTitle(chats);
  const groupOf = new Map(all.flatMap((g) => g.members.map((m) => /** @type {[string, Group]} */ ([m.chat, g]))));
  const people = bots.map((b) => {
    /** @type {BotChat[]} */
    const list = (chats.get(b.id) ?? []).filter((c) => !c.closed).map((c) => {
      const a = doing.get(c.id), group = groupOf.get(c.id);
      return { id: c.id, title: group?.name ?? c.title, kind: c.id.startsWith(GROUP_CHAT) ? "group" : c.home ? "home" : "own", ...(group && { group: group.id }), state: asking.has(c.id) ? "blocked" : a?.state ?? "idle", at: a?.at || c.at };
    });
    list.sort((x, y) => Number(y.kind === "home") - Number(x.kind === "home") || y.at - x.at);
    const seenAt = seen[b.id] ?? 0, of = (/** @type {BotChat} */ c) => (c.state === "done" && c.at <= seenAt ? "idle" : c.state);
    let focus = list[0] ?? null;   // nothing goes on: its own first chat
    for (const c of list) if (RANK[of(c)] > RANK[of(focus)] || (RANK[of(c)] > 0 && of(c) === of(focus) && c.at > focus.at)) focus = c;
    const asks = !!focus && asking.has(focus.id), state = (b.paused && !asks) || !focus ? "idle" : of(focus), project = projectOf.get(b.id);
    return {
      address: b.id, room: project && named.has(project) ? `orca:${project}` : NO_PROJECT, tab: null, name: b.name, app: APPS[b.agent] ?? b.agent, state,
      seenTurn: seenAt, turn: Math.max(0, ...list.map((c) => doing.get(c.id)?.at ?? 0)), since: (focus && asking.get(focus.id)) ?? focus?.at ?? 0, created: 0, parent: null,
      activity: null, title: focus?.title ?? "", background: null,
      paused: b.paused, chats: list, focus: focus?.id ?? null, at: state !== "idle" && focus?.group ? focus.group : null,
    };
  });
  /** @param {string} id @param {string} name */
  const room = (id, name) => ({ id, machine: null, name, folder: null, madeIn: null, tabs: [], online: true });
  const used = new Set(people.map((p) => p.room));
  return {
    rooms: [...projects.map((p) => room(`orca:${p.id}`, p.name)), room(NO_PROJECT, t("没有项目"))].filter((r) => used.has(r.id)),
    people,
    closed: closed.map((p) => ({ id: `orca:${p.id}`, name: p.name })),
    groups: all.map((g) => ({ id: g.id, name: g.name, members: g.members.map((m) => m.bot).filter((b) => here.has(b)) })).filter((g) => g.members.length),
  };
}
