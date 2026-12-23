// The Google Chat mod's sync loop: every 15 s, which conversations changed, then only those. Keeps each
// conversation's name, unread messages and latest message in memory (nothing is written to disk). The ChatApi and
// the timers are injected. Logs carry counts and HTTP statuses only, never names, text or space names.

import { conversationName, unreadOf } from "./model.mjs";
import { AuthError } from "./auth.mjs";

const POLL_MS = 15000;
const BACKOFF_S = [30, 60, 120, 240, 300];
const UNREAD_READ = 100; // unread counting reads at most this many messages per conversation
const PAGE = 50; // the chat face's page
const PARALLEL = 4;
const THREAD_READ = 1000; // a thread is read up to this many messages

const ms = (t) => {
  const n = Date.parse(t);
  return Number.isNaN(n) ? 0 : n;
};
const after = (a, b) => ms(a) > (b ? ms(b) : -Infinity);
const newest = (list) => list.reduce((a, b) => (!a || ms(b.createTime) >= ms(a.createTime) ? b : a), null);
const statusOf = (e) => (typeof e?.status === "number" ? e.status : "network");
/** The conversation is gone for this person: left, removed, or permissions changed. */
const gone = (e) => e?.status === 403 || e?.status === 404;
/** Worth backing off for: 429, 5xx, or a network error (no HTTP status). */
const transient = (e) => typeof e?.status !== "number" || e.status === 429 || e.status >= 500;
const STREAK_MAX = 3; // a conversation failing this many rounds in a row no longer holds the poll back
/** The sign-in is no good: stop and ask to sign in again. A 401 after the client's own retry counts too. */
const signedOut = (e) => e instanceof AuthError || e?.name === "AuthError" || e?.status === 401;

/** Runs fn over items, at most n at a time. */
async function each(items, n, fn) {
  let i = 0;
  const worker = async () => { while (i < items.length) await fn(items[i++]); };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}

class Abort extends Error {
  constructor(cause) { super("abort"); this.cause = cause; }
}

export class Sync {
  /**
   * @param {{ api: object, me: string, timers?: { setTimeout: Function, clearTimeout: Function },
   *   onChange?: (convs: object[], info: { fresh: { conv: object, msg: object }[], round?: boolean }) => void,
   *   onSignedOut?: (reason: string) => void, log?: (line: string) => void }} o
   */
  constructor({ api, me, timers = globalThis, onChange = () => {}, onSignedOut = () => {}, log = () => {} }) {
    this.api = api;
    this.me = me;
    this.timers = timers;
    this.onChange = onChange;
    this.onSignedOut = onSignedOut;
    this.log = log;
    this.map = new Map(); // space name -> conversation state
    this.people = new Map(); // users/… -> Promise<{ name, photoUrl } | null>
    this.known = new Set(); // conversations whose messages were loaded once
    this.startIds = null; // conversations in the first successful spaces.list: their old unread is never fresh
    this.streak = new Map(); // space name -> rounds in a row with a 429 / 5xx / network error
    this.failures = 0;
    this.synced = false; // a first round got through
    this.started = false;
    this.stopped = false;
    this.out = false; // signed out: nothing is kept
    this.timer = null;
    this.running = null;
  }

  start() {
    if (this.started || this.stopped) return;
    this.started = true;
    this.tick();
  }

  stop() {
    this.stopped = true;
    if (this.timer) this.timers.clearTimeout(this.timer);
    this.timer = null;
  }

  /** The current poll delay: 15 s, or the backoff after failed rounds. */
  delay() {
    return this.failures ? BACKOFF_S[Math.min(this.failures, BACKOFF_S.length) - 1] * 1000 : POLL_MS;
  }

  /** One round. A round already running is joined, not doubled. */
  tick() {
    if (this.stopped) return this.running || Promise.resolve();
    if (!this.running) {
      this.running = this.#round().catch((e) => {
        this.log(`google-chat sync: round threw (${e?.name || "error"})`);
      }).finally(() => {
        this.running = null;
        this.#schedule();
      });
    }
    return this.running;
  }

  /** Conversations by last activity, newest first. */
  convs() {
    if (this.out) return [];
    return [...this.map.values()].sort((a, b) => ms(b.lastActiveTime) - ms(a.lastActiveTime)).map((c) => this.#view(c));
  }

  /**
   * A page of a conversation's messages, oldest first: the latest 50, or with `before` (a createTime: the oldest message
   * the page shows) the 50 created before it. No page tokens: a refresh in between does not restart "Load earlier".
   * hasEarlier: a next page exists (the latest page), or 50 came back (an earlier page).
   * @returns {Promise<{ messages: object[], hasEarlier: boolean }>}
   */
  async messages(convId, { before } = {}) {
    const c = this.map.get(convId);
    if (!c) throw new Error("unknown conversation");
    const r = await this.#guard(() => this.api.listMessages(convId, { pageSize: PAGE, desc: true, ...(before ? { before } : {}) }));
    const list = r.messages.slice().reverse();
    await this.#name(list);
    if (before) return { messages: list, hasEarlier: list.length >= PAGE };
    const top = newest(list);
    if (top && (!c.last || ms(top.createTime) > ms(c.last.createTime))) c.last = top;
    return { messages: list, hasEarlier: !!r.nextPageToken };
  }

  /** A thread's messages, oldest first. */
  async thread(convId, thread) {
    const r = await this.#guard(() => this.api.listMessages(convId, { thread, pageSize: THREAD_READ }));
    await this.#name(r.messages);
    return r.messages;
  }

  /** Writes `time` (default: the conversation's newest message time) as the person's lastReadTime. */
  async markRead(convId, time = this.map.get(convId)?.last?.createTime) {
    const c = this.map.get(convId);
    if (!c || !time || (c.lastReadTime && ms(time) <= ms(c.lastReadTime))) return;
    await this.#guard(() => this.api.setReadState(convId, time));
    c.lastReadTime = time;
    c.unread = unreadOf(c.unread, time, this.me);
    if (!this.stopped) this.onChange(this.convs(), { fresh: [] });
  }

  #view(c) {
    return { id: c.id, kind: c.kind, name: c.name, lastActiveTime: c.lastActiveTime, lastReadTime: c.lastReadTime,
      unread: c.unread, last: c.last, photoUrl: c.photoUrl, user: c.user,
      threading: c.space?.spaceThreadingState ?? null };
  }

  #schedule() {
    if (this.timer) this.timers.clearTimeout(this.timer);
    this.timer = null;
    if (!this.started || this.stopped) return;
    this.timer = this.timers.setTimeout(() => { this.timer = null; return this.tick(); }, this.delay());
  }

  /** Runs an API call made outside a round; a dead sign-in ends the sync. */
  async #guard(fn) {
    try {
      return await fn();
    } catch (e) {
      if (signedOut(e)) this.#signOut(e);
      throw e;
    }
  }

  #signOut(e) {
    if (this.stopped) return;
    this.stop();
    this.out = true;
    this.map.clear();
    const reason = typeof e?.reason === "string" && e.reason ? e.reason : "unauthorized";
    this.log(`google-chat sync: signed out (${statusOf(e)})`);
    this.onSignedOut(reason);
  }

  async #round() {
    let failed = false;
    const fresh = [];
    try {
      const spaces = await this.api.listSpaces();
      if (this.stopped) return;
      if (!this.startIds) this.startIds = new Set(spaces.map((s) => s?.name).filter(Boolean));
      const seen = new Set();
      for (const s of spaces) {
        if (!s?.name || seen.has(s.name)) continue;
        seen.add(s.name);
      }
      for (const id of [...this.map.keys()]) if (!seen.has(id)) this.#drop(id);

      const work = [];
      for (const s of spaces) {
        if (!s?.name || !seen.delete(s.name)) continue;
        let c = this.map.get(s.name);
        if (!c) {
          c = { id: s.name, kind: s.spaceType, name: null, lastActiveTime: null, lastReadTime: null, unread: [],
            last: null, photoUrl: null, user: null, lastSeen: null, members: null, loaded: false, lastTried: false };
          work.push({ c, s, isNew: true });
        } else if (s.lastActiveTime !== c.lastActiveTime) {
          work.push({ c, s, isNew: false });
        } else {
          c.space = s;
        }
      }

      let errors = 0;
      const hit = new Set(); // conversations with a 429 / 5xx / network error this round
      const one = async (fn, c) => {
        if (this.stopped) return;
        try {
          await fn();
        } catch (e) {
          if (signedOut(e)) throw new Abort(e);
          if (gone(e)) {
            this.log(`google-chat sync: a conversation answered ${e.status}; skipped`);
            this.#drop(c.id);
          } else if (transient(e)) {
            errors++;
            hit.add(c.id);
            this.log(`google-chat sync: a conversation failed (${statusOf(e)})`);
          } else {
            // Another 4xx: skipped this round, tried again next round, no backoff.
            this.log(`google-chat sync: a conversation answered ${e.status}; skipped`);
          }
        }
      };

      // New conversations: read state, members, then messages if active after the read time.
      await each(work, PARALLEL, ({ c, s, isNew }) => one(async () => {
        if (isNew) {
          const lastReadTime = await this.api.readState(c.id);
          c.lastReadTime = lastReadTime;
          c.space = s;
          if (s.spaceType !== "SPACE") c.members = await this.api.members(c.id);
          this.map.set(c.id, c);
          if (after(s.lastActiveTime, lastReadTime)) await this.#load(c, fresh);
          else {
            c.loaded = true;
            this.known.add(c.id);
          }
        } else {
          c.space = s;
          await this.#load(c, fresh);
        }
        c.lastActiveTime = s.lastActiveTime;
      }, c));

      // Read state again where there is unread: read on another device clears it here.
      const unread = [...this.map.values()].filter((c) => c.unread.length && !work.some((w) => w.isNew && w.c === c));
      await each(unread, PARALLEL, (c) => one(async () => {
        const t = await this.api.readState(c.id);
        if (t !== c.lastReadTime) {
          c.lastReadTime = t;
          c.unread = unreadOf(c.unread, t, this.me);
        }
      }, c));

      // Names: a space's own (it may be renamed); for others, the members, with names looked up once per person.
      await each([...this.map.values()].filter((c) => c.kind === "SPACE" || !c.name), PARALLEL, (c) => this.#nameConv(c));

      // Backoff for this round's transient errors, except from a conversation that has failed STREAK_MAX rounds in a
      // row: it is still tried every round, but one broken conversation does not pin the poll at 5 minutes.
      for (const id of [...this.streak.keys()]) if (!hit.has(id)) this.streak.delete(id);
      for (const id of hit) {
        const n = (this.streak.get(id) || 0) + 1;
        this.streak.set(id, n);
        if (n < STREAK_MAX) failed = true;
      }
      if (errors) this.log(`google-chat sync: ${errors} conversation(s) failed`);
    } catch (e) {
      const cause = e instanceof Abort ? e.cause : e;
      if (signedOut(cause)) {
        this.#signOut(cause);
        return;
      }
      if (this.stopped) return;
      // 429 / 5xx / network: back off. Another 4xx (the Chat API disabled, the app not configured) is not the network:
      // backing off would not help, so the poll stays as it was (the process tells the person).
      if (transient(cause)) this.failures++;
      this.log(`google-chat sync: round failed (${statusOf(cause)}); next in ${this.delay() / 1000} s`);
      return;
    }
    if (this.stopped) return;
    this.failures = failed ? this.failures + 1 : 0;
    if (failed) this.log(`google-chat sync: next in ${this.delay() / 1000} s`);
    const report = this.synced;
    this.synced = true;
    const views = new Map(this.convs().map((v) => [v.id, v]));
    // Fresh and still unread: one read on another device during this round is not news.
    const still = (f) => views.get(f.id)?.unread.some((m) => m.name === f.msg.name);
    const out = report ? fresh.filter(still).map((f) => ({ conv: views.get(f.id), msg: f.msg })) : [];
    this.onChange([...views.values()], { fresh: out, round: true });
    // Then the newest message of conversations that have none loaded (read at start), for their list rows.
    if (await this.#fillLast() && !this.stopped) this.onChange(this.convs(), { fresh: [] });
  }

  /**
   * Conversations loaded without any message (read when first seen: nothing was fetched) get their newest message, once
   * (pageSize 1, newest first), for the list row. It changes no unread and is never fresh. A 429 / 5xx / network error
   * is tried next round, without backoff; another error is not tried again. → whether any conversation got one.
   */
  async #fillLast() {
    let got = false;
    const todo = [...this.map.values()].filter((c) => c.loaded && !c.last && !c.lastTried);
    await each(todo, PARALLEL, async (c) => {
      if (this.stopped) return;
      try {
        const r = await this.api.listMessages(c.id, { pageSize: 1, desc: true });
        c.lastTried = true;
        const top = newest(r.messages);
        if (!top) return;
        await this.#name([top]);
        if (this.map.get(c.id) !== c || c.last) return;
        c.last = top;
        got = true;
      } catch (e) {
        if (signedOut(e)) return this.#signOut(e);
        if (!transient(e)) c.lastTried = true;
        this.log(`google-chat sync: a newest message could not be read (${statusOf(e)})`);
      }
    });
    return got;
  }

  /** Fetches a conversation's messages since the last one seen (or after its read time), newest 100 at most. */
  async #load(c, fresh) {
    const since = c.lastSeen || c.lastReadTime || undefined;
    const r = await this.api.listMessages(c.id, { after: since, pageSize: UNREAD_READ, desc: true });
    const list = r.messages;
    await this.#name(list);
    const have = new Set(c.unread.map((m) => m.name));
    const add = list.filter((m) => !have.has(m.name));
    // Fresh: after the first sync only. A conversation's first load counts only when it appeared after start (a new
    // DM): not when it was in the first spaces.list (however many rounds it takes to load), nor when it comes back
    // after being skipped.
    const report = this.synced && (c.loaded || (!this.startIds?.has(c.id) && !this.known.has(c.id)));
    for (const m of unreadOf(add, c.lastReadTime, this.me)) if (report) fresh.push({ id: c.id, msg: m });
    c.unread = unreadOf([...c.unread, ...add], c.lastReadTime, this.me);
    const top = newest(list);
    if (top && (!c.last || ms(top.createTime) >= ms(c.last.createTime))) c.last = top;
    if (top && (!c.lastSeen || ms(top.createTime) > ms(c.lastSeen))) c.lastSeen = top.createTime;
    c.loaded = true;
    this.known.add(c.id);
  }

  #drop(id) {
    this.map.delete(id);
  }

  /** A person's { name, photoUrl } or null, looked up once. A failed lookup (not a 403/404) is tried again next time. */
  person(user) {
    let p = this.people.get(user);
    if (!p) {
      p = this.api.person(user).catch((e) => {
        if (signedOut(e)) throw e;
        if (!gone(e)) this.people.delete(user);
        return null;
      });
      this.people.set(user, p);
    }
    return p;
  }

  /** Gives senders without a displayName the person's name. */
  async #name(list) {
    await each(list.filter((m) => m?.sender?.name && !m.sender.displayName && m.sender.type !== "BOT"), PARALLEL, async (m) => {
      const p = await this.person(m.sender.name).catch(() => null);
      if (p?.name) m.sender.displayName = p.name;
    });
  }

  async #nameConv(c) {
    if (c.kind === "SPACE" || !c.members) {
      c.name = conversationName(c.space, c.members || [], this.me);
      return;
    }
    const humans = c.members.filter((m) => m?.name && m.name !== this.me && m.type !== "BOT");
    const found = new Map();
    await each(humans, PARALLEL, async (m) => {
      const p = await this.person(m.name).catch(() => null);
      if (p) found.set(m.name, p);
    });
    const members = c.members.map((m) => (m && !m.displayName && found.get(m.name)?.name ? { ...m, displayName: found.get(m.name).name } : m));
    c.name = conversationName(c.space, members, this.me);
    if (c.kind !== "DIRECT_MESSAGE") return;
    c.user = humans[0]?.name ?? null;
    c.photoUrl = found.get(humans[0]?.name)?.photoUrl || null;
  }
}
