// @ts-check
// A bot's chats: what was said in them, as the drawer's posts, and sending to them.
import crypto from "node:crypto";
import { FRAME } from "../../../../hub/src/claude-turn.js";
import { clampHistory } from "../../services/posts.js";
import { t } from "../../i18n.js";
import { OrcaError } from "./shapes.js";

/** @import { Entry } from "./shapes.js" */
/** @typedef {{ id: string, key: string }[]} Known */

const READ = 100;   // entries, tools among them: the most Orca gives

/** What a person's message says: Orca wraps one to a group in directions for the bot. @param {string} text @returns {{ text: string, remote?: true }} */
export function said(text) {
  if (text.startsWith(FRAME)) return { text: text.slice(FRAME.length), remote: true };
  if (!text.startsWith("You are responding in the shared group ")) return { text };
  const end = text.lastIndexOf("\n</quoted_room_history>"), rest = text.slice(end < 0 ? 0 : end);
  const at = /\n[^\n]+ \(room message [^)\n]+\):\n/.exec(rest);
  return { text: (at && rest.slice(at.index + at[0].length).trim()) || t("（组群里轮到 TA 说话）") };
}

/**
 * Entries, the oldest first → posts, the newest first: each prompt, and each finished turn's last words. Orca gives no times: `at`
 * is the chat's last activity. before: what the last reading gave, so that the same post keeps its id.
 * @param {Entry[]} entries @param {{ chat: string, at: number, max: number, working: boolean, before?: Known }} opts
 */
export function postsOf(entries, { chat, at, max, working, before = [] }) {
  /** @type {any[]} */ const list = [];
  let last = "";
  const end = () => { if (last.trim()) list.push({ kind: "done", markdown: last }); last = ""; };
  for (const e of entries) {
    if (e.kind === "message" && e.role === "assistant") last = e.text ?? "";
    else if (e.kind === "message") { end(); const s = said(e.text ?? ""); list.push({ kind: "prompt", ...s, markdown: s.text }); }
    else if (e.kind === "question" && e.pending) { end(); list.push({ kind: "blocked", question: true, markdown: e.text }); }
  }
  if (!working) end();
  // the entries are a window that moves on: the start of this list is somewhere in the one before
  const keys = list.map((p) => `${p.kind}\n${p.markdown}`);
  const old = before.filter((b) => !b.key.startsWith("blocked\n"));   // an answered question is gone, and the last turn can have said more since
  let from = 0;
  while (from < old.length && !old.slice(from).every((b, i) => i >= keys.length || b.key === keys[i] || from + i === old.length - 1)) from++;
  const known = keys.map((key, i) => ({ key, id: (old[from + i]?.key === key && old[from + i].id) || `${chat}#${crypto.randomUUID()}` }));
  const posts = list.map((p, i) => ({ id: known[i].id, at, noTime: true, source: "orca", since: null, ...p })).reverse();
  let n = 0, cut = posts.length;
  for (let i = 0; i < posts.length; i++) if (posts[i].kind !== "prompt" && ++n > max) { cut = i; break; }
  return { posts: posts.slice(0, Math.min(cut, max * 2)), known };
}

export class Talk {
  /** @type {Map<string, Known>} */ #known = new Map();
  /** bot → what its chats were like when the page was last told to read them. @type {Map<string, string>} */ #told = new Map();
  #away = false;
  /** One message after the other in each chat. @type {Map<string, Promise<any>>} */ #line = new Map();
  /** @param {{ world: import("./world.js").BotWorld, max: () => unknown }} deps */
  constructor({ world, max }) { this.world = world; this.max = max; }

  /** @param {string} address @param {string} [chat] without one: the chat that decides what the bot does */
  #chat(address, chat) {
    const p = this.world.scene().people.find((x) => x.address === address);
    return { p, chat: p?.chats.find((c) => c.id === (chat ?? p.focus)) ?? null };
  }
  /** @param {{ address: string, chat?: string }} a */
  async posts({ address, chat }) {
    const { p, chat: c } = this.#chat(address, chat);
    if (!p || (!chat && !c)) return [];
    if (!c) throw new Error(t("这个对话已经不在了"));
    if (!this.world.cli) return [];
    if (!await this.world.reachable()) throw new Error(t("Orca 没有回应"));
    const { entries } = await this.world.cli.read(c.id, READ);
    const r = postsOf(entries, { chat: c.id, at: c.at, max: clampHistory(this.max()), working: c.state === "working", before: this.#known.get(c.id) });
    this.#known.set(c.id, r.known);
    return r.posts;
  }
  /** Tell the page to read a bot's posts again when one of its chats went on. @param {any} state */
  observe(state) {
    const here = new Set(), back = this.#away && !state.source?.status; this.#away = !!state.source?.status;
    for (const p of state.people) {
      here.add(p.address);
      const now = JSON.stringify(p.chats?.map((/** @type {any} */ c) => [c.id, c.at, c.state])), was = this.#told.get(p.address);
      this.#told.set(p.address, now);
      if (was !== undefined && (back || was !== now)) this.world.setPostsVersion(p.address, (this.world.postsVer[p.address] ?? 0) + 1);
    }
    for (const a of this.#told.keys()) if (!here.has(a)) this.#told.delete(a);
  }
  /** @param {{ address: string, chat?: string, text: string }} a @returns {Promise<{ ok: true } | { ok: false, reason: "refused" | "unsure", error: string }>} */
  async send({ address, chat, text }) {
    const { chat: c } = this.#chat(address, chat), cli = this.world.cli;
    if (!c || !cli) return { ok: false, reason: "refused", error: t("这个对话已经不在了") };
    const sent = (this.#line.get(c.id) ?? Promise.resolve()).then(async () => {
      if (!await this.world.reachable()) throw new OrcaError("stopped", "orca: not running");
      try { return await cli.send(c.id, text); } catch (e) {
        if (!(e instanceof OrcaError) || !e.requestId) throw e;
        const id = e.requestId;   // asks what became of that one; Orca never takes it twice
        return cli.send(c.id, text, id).catch((again) => { throw new OrcaError(again instanceof OrcaError ? again.kind : "shape", "orca: no word of that message", id); });
      }
    });
    const quiet = sent.catch(() => {}); this.#line.set(c.id, quiet);
    quiet.then(() => { if (this.#line.get(c.id) === quiet) this.#line.delete(c.id); });
    try { await sent; this.world.soon(); return { ok: true }; } catch (e) {
      if (e instanceof OrcaError && (e.requestId || e.kind === "timeout" || e.kind === "shape")) return { ok: false, reason: "unsure", error: t("没有等到回应，不确定是否已发出，请在 Orca 里确认") };
      return { ok: false, reason: "refused", error: e instanceof OrcaError && e.kind === "stopped" ? t("Orca 没有运行") : /** @type {any} */ (e)?.message ?? "" };
    }
  }
  /** @param {{ address: string, chat?: string }} a */
  async reveal({ address, chat }) {
    const { p, chat: c } = this.#chat(address, chat), cli = this.world.cli;
    if (!p || !c || !cli) return { ok: false, error: t("这个对话已经不在了") };
    if (!await this.world.reachable()) return { ok: false, error: t("Orca 没有运行") };
    try { await cli.open(c.id, p.address); return { ok: true }; } catch (e) {
      const window = await cli.window().catch(() => true);
      return { ok: false, error: window ? /** @type {any} */ (e)?.message ?? "" : t("Orca 在后台运行，没有窗口。请在手机上的 Orca 里查看，或打开 Orca。") };
    }
  }
}
