// Per-agent posts for the conversation panel, as Hakoniwa's office conversation does it (feed mod, role "agent", last: 5):
// every time an agent stops to ask (blocked) or finishes (done, or working → idle) a post is recorded with what it said then;
// the panel shows the newest few plus a live "working" line (that one is not stored). The person's own prompts are
// posts too (kind "prompt"): what they sent from the office, and for Claude Code the turn's prompt read from its
// transcript when the reply is read (typed in the terminal); the same text twice in a row is kept once.
import { FRAME } from "../../../hub/src/claude-turn.js";
import { t } from "../i18n.js";
import { agentsIn } from "../model/world.js";

export const MAX_POSTS = 5;           // the default turns kept (Settings → Agent: chatHistory, 1–20)
export const MIN_HISTORY = 1, MAX_HISTORY = 20;
/** Settings' chatHistory → the turns kept per agent: an integer 1–20, MAX_POSTS when absent or not a number. */
export function clampHistory(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && v !== null && v !== "" && typeof v !== "boolean" ? Math.min(MAX_HISTORY, Math.max(MIN_HISTORY, n)) : MAX_POSTS;
}
export const SETTLE_MS = 700;      // let the screen finish drawing before reading the reply
export const ASK_WAIT_MS = 1200;   // the inbox reads a new ask within ~0.5 s
export const POSTS_GONE_MS = 10 * 60 * 1000;   // a gone agent's posts are kept this long (it may only have blinked out)

const snapshot = ({ address, name, app, room, kind }) => ({ address, name, app, room, ...(kind ? { kind } : {}) });

export class Posts {
  /**
   * world: World (setPostsVersion, get().inbox); fetchReply(address) → Promise<{markdown, source}>;
   * max: the turns kept per agent, a number or a function read live (the setting can change while running);
   * fetchHistory(address, n) → Promise<{ session, turns } | turns | null> (Conversations.history): an agent's older
   * turns from its transcript and the session they are from, read when its panel lists posts and fewer turns were
   * filled in than are kept now, or when it asks to check the session;
   * onRecord({ kind, person: { address, name, app, room, kind? }, text, source, at, turn, prompt?, promptAt?, endedAt? }): told of every
   * finished turn, ask and prompt sent from the office as it happens (the secretary's backup), before the duplicate
   * checks here; never of what is only read because a panel opened. prompt, promptAt: the turn's, with kind "done"
   * (null when unknown), as is endedAt, when the answer came by the transcript: at can be hours later (a slept laptop).
   * timers / now injectable for tests.
   */
  constructor({ world, fetchReply, fetchHistory = null, now = Date.now, timers = globalThis, log = () => {}, max = MAX_POSTS, onRecord = null }) {
    Object.assign(this, { world, fetchReply, fetchHistory, now, timers, log, max, onRecord });
    this.filled = new Map();     // address -> the turn count its history was last filled in for
    this.session = new Map();    // address -> the session its posts are from (as the transcript script names it)
    this.prev = null;            // address -> { state, turn } of the agents at the last look
    this.last = new Map();       // address -> { state, turn, goneAt } last known, kept while an agent is briefly gone
    this.byAddr = new Map();     // address -> posts, newest first
    this.ver = new Map();
    this.seq = 0;
    this.pending = new Set();
  }

  /** Call with every new world state: records transitions (the first look records nothing, like the feed). */
  observe(state) {
    const people = agentsIn(state);
    const now = new Map(people.map((p) => [p.address, { state: p.state, turn: Number(p.turn) || 0, since: p.since ?? null, plan: !!p.plan }]));
    const first = !this.prev, t = this.now();
    this.prev = now;
    // an agent can drop out for a moment (its status blinked off): its posts and last state stay; only one gone for a
    // while is forgotten
    for (const [a, w] of this.last) if (!now.has(a) && w.goneAt == null) w.goneAt = t;
    for (const [a, w] of [...this.last]) if (w.goneAt != null && t - w.goneAt > POSTS_GONE_MS) { this.last.delete(a); this.byAddr.delete(a); this.ver.delete(a); this.filled.delete(a); this.session.delete(a); }
    const before = new Map(this.last);
    for (const [a, w] of now) this.last.set(a, { ...w, goneAt: null });
    if (first) return;
    for (const p of people) {
      const w = before.get(p.address);
      if (w === undefined) continue;
      const was = w.state, turn = Number(p.turn) || 0;
      // an agent that only reports done (Codex, no "working" for a turn typed in its terminal) stays done while nobody
      // looks at it; its turn counter going up is the next finished turn
      // one whose subagents still run (background) wakes up and ends another turn with the same counter: its end moved
      const nextTurn = p.state === "done" && was === "done" && (turn > w.turn || (!!p.background && (p.since ?? null) !== w.since));
      if (was === p.state && !nextTurn) continue;
      // a plan that starts to wait, or whose panel was closed: the turn that brought it was recorded when it ended
      if ((p.plan || w.plan) && was !== "working" && p.state !== "working" && turn === w.turn) continue;
      // as it is now: by the time the reply is read the agent may be gone, or moved to another space
      const ended = { person: snapshot(p), at: t, turn };
      if (p.state === "blocked" && !p.plan) this.#later(ASK_WAIT_MS, () => this.#addAsk(p.address, p.since, ended, was === "working"));
      else if (p.state === "done" || p.plan || (was === "working" && p.state === "idle")) this.#later(SETTLE_MS, () => this.#addReply(p.address, "done", p.since, turn, { ended }));
    }
  }

  /** The turns kept per agent now (the live setting). */
  get limit() { return clampHistory(typeof this.max === "function" ? this.max() : this.max); }

  /**
   * Newest first, the newest `limit` turns. Nothing recorded yet for an agent that is not working: its current
   * reply / ask becomes the first post. Older turns come from its transcript the first time it is listed (after a
   * restart or a resume nothing is recorded yet), and again when the setting grew since: only agents whose panel is
   * open ask, so a changed setting costs nothing for the others.
   * check: read the transcript first and compare its session with the one the posts are from (the drawer switched
   * from the agent's terminal, where the person may have resumed another session): another session drops the posts
   * and builds them again from it.
   */
  async list(address, { check = false } = {}) {
    const p = agentsIn(this.world.get()).find((x) => x.address === address);
    // Share the first transcript read between the current reply and the older turns.
    const seedFromHistory = (p?.app === "codex" || p?.app === "antigravity") && p.state !== "blocked" && p.state !== "working" && !this.byAddr.get(address)?.length;
    let pre;
    if ((check || seedFromHistory) && this.fetchHistory && p) {
      try { pre = await this.fetchHistory(address, this.limit); } catch { pre = null; }
      const now = pre && !Array.isArray(pre) ? pre.session ?? null : null, was = this.session.get(address);
      if (now && was && now !== was) {
        this.log(`posts: ${address} is on another session now; reading its history again`);
        this.byAddr.delete(address); this.filled.delete(address);
      }
    }
    if (!this.byAddr.get(address)?.length && p && p.state !== "working") {
      if (p.state === "blocked" && !p.plan) await this.#addAsk(address, p.since);
      else await this.#addReply(address, "done", p.since, Number(p.turn) || 0, { seeded: true, rollout: pre });
    }
    const max = this.limit;
    if (pre !== null && this.fetchHistory && p && (this.filled.get(address) ?? 0) < max) await this.#fill(address, max, p.state, pre);
    else if (pre && !Array.isArray(pre) && pre.session && !this.session.has(address)) this.session.set(address, pre.session);
    const have = this.byAddr.get(address);
    if (!have) return [];
    const kept = this.#trim(have, max);
    if (kept.length !== have.length) this.byAddr.set(address, kept);
    return kept.map(({ seeded, full, ...x }) => (x.kind === "prompt" && x.text.startsWith(FRAME) ? { ...x, remote: true, text: x.text.slice(FRAME.length), markdown: x.text.slice(FRAME.length) } : x));   // copies, without the internal marks
  }

  /**
   * Put the transcript's turns older than what is recorded under it: a turn is taken when it is older than the oldest
   * recorded post and its text is not recorded already (the seeded first post is the transcript's last turn).
   */
  async #fill(address, max, state, pre = null) {
    let r = pre;
    if (!r) try { r = await this.fetchHistory(address, max); } catch { /* the terminal went away */ }
    if (this.prev && !this.last.has(address)) return;   // gone for good meanwhile
    // a read that failed (another machine still connecting after a restart, a dropped ssh link) is tried again at the
    // next list: only a read that answered counts as filled
    if (r == null) return;
    this.filled.set(address, max);
    const turns = Array.isArray(r) ? r : r?.turns ?? null;
    if (r && !Array.isArray(r) && r.session) this.session.set(address, r.session);
    if (!Array.isArray(turns) || !turns.length) return;
    const list = this.byAddr.get(address) ?? [];
    const oldest = list.length ? Math.min(...list.map((x) => x.at)) : Infinity;
    // each recorded post stands for one transcript entry, the newest with its text (the same prompt sent twice is two);
    // a post seeded when the panel opened takes the transcript's time (it was stamped with the moment it was read)
    const known = new Map();
    for (const x of list) { const k = `${x.kind === "prompt" ? "prompt" : "done"}\n${x.kind === "prompt" ? x.full ?? x.text : x.markdown}`; known.set(k, [...(known.get(k) ?? []), x]); }
    const seen = (k, at) => {
      const x = known.get(k)?.shift();
      if (x?.seeded) { if (at != null) x.at = at; delete x.seeded; }
      return !!x;
    };
    const older = (at) => at == null || at < oldest;
    const add = [];
    for (const tn of turns) {
      // the transcript's last turn of an agent still working is not finished: its reply is not one yet
      const reply = String(tn.reply ?? "").trim(), prompt = String(tn.prompt ?? "").trim();
      if (reply && !(tn.last && state === "working") && !seen(`done\n${reply}`, tn.at) && older(tn.at))
        add.push({ id: `${address}#h${++this.seq}`, at: tn.at ?? oldest, kind: "done", markdown: reply, source: "transcript", since: null, turn: null });
      if (prompt && !seen(`prompt\n${prompt}`, tn.promptAt ?? tn.at) && older(tn.promptAt ?? tn.at))
        add.push({ id: `${address}#h${++this.seq}`, at: tn.promptAt ?? tn.at ?? oldest, kind: "prompt", text: prompt, markdown: prompt, source: "transcript", since: null });
    }
    if (!add.length) return;
    // no new posts version: the list() that asked returns them, and nothing newer happened
    this.byAddr.set(address, this.#trim([...list, ...add], max));
  }
  /** The newest `max` answers / asks, with the prompts among them (at most 2·max posts). */
  #trim(list, max) {
    let n = 0, cut = list.length;
    for (let i = 0; i < list.length; i++) if (list[i].kind !== "prompt" && ++n > max) { cut = i; break; }
    return list.slice(0, Math.min(cut, max * 2));
  }

  stop() { for (const t of this.pending) this.timers.clearTimeout(t); this.pending.clear(); }

  #later(ms, fn) {
    const t = this.timers.setTimeout(() => { this.pending.delete(t); fn().catch((e) => this.log("post failed:", e?.message ?? e)); }, ms);
    t?.unref?.();
    this.pending.add(t);
  }
  #record(event) {
    if (!this.onRecord || !event.person) return;
    try { this.onRecord(event); } catch (e) { this.log("record failed:", e?.message ?? e); }
  }
  /** ended: { person, at, turn } when the agent just stopped, null when read because a panel opened. */
  async #addAsk(address, since, ended = null, worked = false) {
    const entry = (this.world.get().inbox ?? []).find((e) => e.address === address);
    // its turn is over, and the question is in its last words
    if (entry?.ask?.later) { await this.#addReply(address, "done", since, ended?.turn ?? null, { ended: worked ? ended : null }); return; }
    const text = entry?.question?.trim() ? entry.question.trim() : t("需要你决定。");
    if (ended) this.#record({ kind: "blocked", ...ended, text, source: "ask" });
    if (entry?.ask?.kind === "question") { this.#push(address, { kind: "blocked", question: true, markdown: text, source: "ask", since }); return; }
    this.#push(address, { kind: "blocked", markdown: "```\n" + text.replace(/```/g, "ˋˋˋ") + "\n```", source: "ask", since });
  }
  /** seeded: read because a panel opened, not because a turn just ended (the transcript's time replaces its own). */
  async #addReply(address, kind, since, turn = null, { seeded = false, rollout, ended = null } = {}) {
    let r;
    try { r = await this.fetchReply(address, { rollout }); } catch { /* the terminal went away */ }
    const md = String(r?.markdown ?? ""), source = r?.source ?? null, prompt = r?.prompt;
    // Codex and Antigravity with neither a reply nor a transcript show their welcome screen: no completed turn
    const welcome = !md.trim() && source !== "transcript" && (ended?.person.app === "codex" || ended?.person.app === "antigravity");
    if (ended && !welcome) this.#record({ kind: "done", ...ended, at: r?.at ?? ended.at, text: md.trim(), source, prompt: prompt ?? null, promptAt: r?.promptAt ?? null, endedAt: r?.endedAt ?? null });
    const app = agentsIn(this.world.get()).find((p) => p.address === address)?.app;
    if (app === "codex" || app === "antigravity") {
      if (!md.trim()) return; // welcome screen, no completed turn
      const top = this.byAddr.get(address)?.[0];
      // A redraw can change the status timestamp without a new answer.
      if (top?.kind === kind && top.markdown === md &&
          (r?.at != null ? top.at === r.at : source === "screen" || top.turn === turn)) return;
    }
    if (app === "claude-code" && source === "transcript" && !seeded) await this.#addMissed(address);
    if (prompt) this.addPrompt(address, prompt, { source: "transcript", seeded });
    this.#push(address, { kind, markdown: md.trim() ? md : t("完成了。"), source, since, turn, ...(r?.at != null ? { at: r.at } : {}), ...(seeded ? { seeded } : {}) });
  }
  /**
   * The state is looked at every few seconds, and a finished subagent wakes its agent at once: a turn can end and the
   * next begin in between. The transcript's turns after the last recorded answer, but its newest (recorded by the
   * caller), are put in their place.
   */
  async #addMissed(address) {
    const prev = (this.byAddr.get(address) ?? []).find((x) => x.kind === "done");
    if (prev?.since == null || !this.fetchHistory) return;
    let r;
    try { r = await this.fetchHistory(address, this.limit); } catch { return; }
    const known = this.session.get(address);
    if (!Array.isArray(r?.turns) || (known && r.session && r.session !== known)) return;
    const list = [...(this.byAddr.get(address) ?? [])];
    const put = (post) => {
      if (list.some((x) => x.kind === post.kind && (x.full ?? x.markdown) === post.markdown)) return;
      const i = list.findIndex((x) => x.at <= post.at);
      list.splice(i < 0 ? list.length : i, 0, { id: `${address}#${++this.seq}`, source: "transcript", since: null, ...post });
    };
    for (const tn of [...r.turns].reverse()) {
      if (tn.last || tn.at == null || tn.at <= prev.since) continue;
      if (tn.prompt) put({ at: tn.promptAt ?? tn.at, kind: "prompt", text: tn.prompt, markdown: tn.prompt });
      put({ at: tn.at, kind: "done", markdown: tn.reply, turn: null });
    }
    this.byAddr.set(address, list);   // the caller's push trims it and tells the panel
  }
  /** The person said something to this agent (sent from the office, or found in its transcript). */
  addPrompt(address, text, { source = "office", seeded = false } = {}) {
    const t = String(text ?? "").trim();
    if (!t) return;
    if (source === "office" && this.onRecord) {
      const p = agentsIn(this.world.get()).find((x) => x.address === address);
      if (p) this.#record({ kind: "prompt", person: snapshot(p), text: t, source, at: this.now(), turn: Number(p.turn) || 0 });
    }
    const last = (this.byAddr.get(address) ?? []).find((x) => x.kind === "prompt");
    const had = last ? last.full ?? last.text : null;
    if (had === t || last?.text === t) return;           // sent from the office and found again in the transcript
    // the transcript's prompt carries what was answered to the agent's questions since: only that is new
    const rest = source === "transcript" && had && t.startsWith(`${had}\n\n`) ? t.slice(had.length + 2) : "";
    const isAnswer = rest.split("\n", 1)[0].includes(" → "), said = isAnswer ? rest : t;
    this.#push(address, { kind: "prompt", text: said, markdown: said, ...(isAnswer ? { full: t } : {}), source, since: null, ...(seeded ? { seeded } : {}) });
  }
  #push(address, post) {
    if (this.prev && !this.last.has(address)) return;  // gone for good meanwhile
    const list = this.byAddr.get(address) ?? [];
    const top = list[0];
    // one post per episode: a reply read twice for the same done / ask (list() racing a transition) is kept once
    if (top && top.kind === post.kind && top.since === post.since && top.since != null && (top.turn ?? null) === (post.turn ?? null)) return;
    list.unshift({ id: `${address}#${++this.seq}`, at: this.now(), ...post });
    this.byAddr.set(address, this.#trim(list, this.limit));
    const v = (this.ver.get(address) ?? 0) + 1;
    this.ver.set(address, v);
    this.world.setPostsVersion?.(address, v);
  }
}
