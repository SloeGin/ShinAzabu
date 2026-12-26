// Which of the agents' conversation goes into the secretary's backup: every finished turn, ask and prompt that Posts
// notices, and (backfill) the turns that ended while the office was closed, read from the transcripts. Only while the
// secretary is on, and only of spaces that are allowed at that moment; passive mode writes nothing.
import { createHash } from "node:crypto";
import { KEEP_MS } from "./store.js";

const TURNS = 200;                 // asked of a transcript: a night's work in the Herdr app is more than a panel shows
const SAME_TEXT_MS = 10 * 60_000;  // a turn's live time and its transcript's differ: other clocks, a late notice
const GONE_MS = 10 * 60_000;       // a terminal missing from its machine's list this long is gone
const AGAIN_MS = 2 * 60_000;       // the same words of the same turn number, prompt unknown: told again, or a new turn
const SCREEN_MS = 2 * 60_000;      // a reply read from the screen has other line breaks and marks: only the time tells
const RETRY_MS = 60_000;           // a transcript that stays unreadable is asked for at most this often

const busy = (p) => p.state === "working" || p.state === "blocked";
const machineOf = (p) => { const i = p.address.indexOf("/"); return i < 0 ? null : p.address.slice(0, i); };
const isFar = (p) => machineOf(p) != null;
const trim = (s) => String(s ?? "").trim();
const hash = (s) => (s ? createHash("sha256").update(s).digest("hex") : null);

export class Recorder {
  /**
   * store: Store; getConfig() → the live config; getWorld() → world.get(); history: Conversations.history;
   * terminals() → Map of address → its terminal; ready(): the world has its first state, so what is seen can be saved.
   */
  constructor({ store, getConfig, getWorld, history, terminals = () => new Map(), ready = () => true, passive = false, log = () => {}, now = Date.now }) {
    Object.assign(this, { store, getConfig, getWorld, history, terminals, ready, passive, log, now });
    this.queued = new Map();    // address -> prompt records sent before a turn ended but not that turn's: still to be answered
    this.refused = new Map();   // address -> hashes of the office's prompts sent while recording was off, not answered yet
    this.asked = new Map();     // address -> { id, prompt }: its newest turn's record and the hash of that turn's prompt
    // address -> { room, movedAt, clock, before, seenAt, created, turn, state }: the last space it was in, when it came
    // there from another one or from none (0: it was there when first seen), its last change of status then by its own
    // machine's clock, the same of the space before that, when it was first seen, when its terminal was made.
    // room, movedAt, clock and created are saved: a move must also be known after a restart.
    this.where = new Map();
    this.saved = null;          // what places.json has; null: not read yet
    this.unsaved = null;        // why it could not be written
    this.lost = false;          // it had nothing: any agent older than this run may have come from another space
    this.startedAt = now();
    this.missing = new Map();   // address in `where` whose terminal is not listed -> since when
    this.filled = new Set();    // "address room" whose transcript was gone through
    this.unsure = new Set();    // ... whose newest turn looked unfinished: gone through again when the agent stops
    this.reading = new Set();   // ... is being read
    this.failed = new Map();    // ... could not be read, or not written down -> { n, at }
    this.rebased = new Map();   // a time that turned out later than the clock -> when that was noticed (see #early)
  }

  /** The room and since when this agent's work there may be recorded (the latest of `bounds`), and up to when it may not by
   *  the clock of its own machine, if that is another one; null: not to be recorded. */
  #access(id, rooms, p) {
    const s = this.getConfig()?.secretary;
    if (this.passive || !s?.enabled || id == null || !Object.hasOwn(s.spaces ?? {}, id)) return null;
    const room = (rooms ?? []).find((r) => r.id === id);
    const bounds = [Number(s.spaces[id]?.allowedAt) || 0, Number(s.enabledAt) || 0];
    const far = machineOf(p), clock = far == null ? 0 : Math.max(Number(s.spaces[id]?.clocks?.[far]) || 0, Number(s.enabledClocks?.[far]) || 0);
    return room ? { room, bounds, clock, since: Math.max(...bounds) } : null;
  }

  /**
   * bound, or if it is later than the clock (which was set back since) the moment that was noticed: observe() looks at
   * all of them, so what is new comes after it.
   */
  #since(bound) {
    const now = this.now(), since = this.rebased.get(bound) ?? bound;
    if (since <= now) return since;
    this.rebased.set(bound, now);
    return now;
  }
  /**
   * Whether something of a live event is from before the bound. Between a clock set back and the bound a time says too
   * little, as it was passed twice: there only what is from just now counts as new.
   */
  #early(at, bound) { return at < this.#since(bound) || (at < bound && Math.abs(this.now() - at) > AGAIN_MS); }

  /** From Posts: { kind, person, text, source, at, turn, prompt?, promptAt?, endedAt? }. */
  event(told) {
    let p = told.person;
    if (this.passive || !p || p.kind === "secretary") return;
    // the transcript's time, not when it was noticed: a later backfill knows the turn by it
    const e = { ...told, at: told.endedAt ?? told.at }, w = this.where.get(p.address);
    // an answer drawn again can be from before the agent came here; one that ended just before belongs where it ended
    const own = e.kind === "done" && e.source === "transcript" && (p.app !== "claude-code" || told.endedAt != null);
    if (own && w?.before && w.room === p.room && (e.at < this.#since(w.movedAt) || e.at <= w.clock)) e.person = p = { ...p, room: w.before.room };
    const access = this.#access(p.room, this.getWorld()?.rooms, p), text = trim(e.text), prompt = trim(e.prompt);
    // a terminal on another machine and its transcript go by that machine's clock, not by this one
    const early = (at, bounds) => bounds.some((b) => (b === w?.created && isFar(p) ? at < b : this.#early(at, b)));
    const clock = Math.max(access?.clock ?? 0, this.#visit(w, p.room)?.clock ?? 0);
    if (!access || (own && e.at <= clock) || early(e.at, [...access.bounds, ...(own ? this.#came(w, p.room) : [])])) {   // off means not recorded, also when read just after
      if (e.kind === "prompt") this.refused.set(p.address, [...(this.refused.get(p.address) ?? []), hash(text)]);
      if (e.kind === "done") this.#wasRefused(p.address, prompt);
      return;
    }
    const records = this.store.records();
    if (e.kind !== "done") { this.#add(records, access.room, p, { ...e, text }); return; }
    if (this.#told(records, e, text, prompt)) return;
    const bounds = [...access.bounds, this.#movedAt(w, p.room), w?.created ?? 0];
    this.#turn(records, access.room, p, { ...e, text, prompt }, { early: (at) => at <= clock || early(at, bounds), live: true });
  }

  /** The agent's stay in this space; it may have moved on before its last reply here was read. */
  #visit(w, room) { return w?.room !== room && w?.before?.room === room ? w.before : w; }
  /** When it came to this space from another one. */
  #movedAt(w, room) { return this.#visit(w, room)?.movedAt ?? 0; }
  /** What the agent said before this may have been said in another space. */
  #came(w, room) { return w ? [this.#movedAt(w, room), w.created ?? w.seenAt] : []; }

  /** Whether this prompt was sent from the office while recording was off; asked once, as its turn ends. */
  #wasRefused(address, prompt) {
    const list = this.refused.get(address) ?? [], i = prompt ? list.indexOf(hash(prompt)) : -1;
    if (i >= 0) this.refused.set(address, list.filter((_, k) => k !== i));
    return i >= 0;
  }

  /** The same finished turn told again: only the agent's newest turn can be, its counter may start over one day. */
  #told(records, { person: p, at, turn, source }, text, prompt) {
    const done = records.filter((r) => r.kind === "done" && r.room === p.room && r.app === p.app);
    const last = done.findLast((r) => r.address === p.address && r.turn != null);
    if (last && last.turn === turn && last.text === text) {
      const asked = this.asked.get(p.address), was = asked?.id === last.id ? asked.prompt : null;
      if (was && prompt ? was === hash(prompt) : Math.abs(at - last.at) <= AGAIN_MS) return true;
    }
    // Codex and Antigravity give the answer's own time: the same one is the same answer, though a redraw raised the
    // turn or the session was resumed in another terminal. Claude Code's can be the office's clock, which agents share.
    return source === "transcript" && done.some((r) => r.source === "transcript" && r.at === at && r.text === text
      && (r.address === p.address || p.app !== "claude-code"));
  }

  #add(records, room, p, r) {
    const out = this.store.append({
      at: r.at, room: room.id, roomName: room.name, machine: room.machine ?? null, folder: room.folder,
      address: p.address, name: p.name, app: p.app, kind: r.kind, text: r.text, source: r.source ?? null, turn: r.turn ?? null,
    });
    records.push(out);
    return out;
  }

  /** A finished turn: its prompt, then its reply. early(at): whether a prompt of then is not the secretary's to read. */
  #turn(records, room, p, { at, text, prompt, promptAt, source, turn }, { early, live }) {
    const secret = this.#wasRefused(p.address, prompt) || (promptAt != null && early(promptAt));
    // told by its text among the unanswered ones: was it recorded when it was sent?
    const mine = records.filter((x) => x.address === p.address && x.room === room.id);
    const waiting = new Set((this.queued.get(p.address) ?? []).map((x) => x.id));
    const lastDone = mine.findLastIndex((x) => x.kind === "done");
    const open = mine.filter((x, i) => x.kind === "prompt" && (i > lastDone || waiting.has(x.id)));
    const i = prompt && !secret ? open.findIndex((x) => x.text === prompt) : -1;
    if (prompt && !secret && i < 0) this.#add(records, room, p, { at: live ? at : promptAt ?? at, kind: "prompt", text: prompt, source, turn });
    // what was sent before this turn's prompt went into the turn too. When it can't be told, forget them all: a prompt
    // recorded twice is better than one missing. An older turn (backfill) says nothing about the others, nor does a
    // prompt from before: those here were sent after it.
    this.queued.set(p.address, live && !secret ? (i < 0 ? [] : open.slice(i + 1)) : open.filter((_, k) => k !== i));
    const { id } = this.#add(records, room, p, { at, kind: "done", text, source, turn });
    if (turn != null) this.asked.set(p.address, { id, prompt: hash(prompt) });
  }

  /** Where the agents were when the office was last open. */
  #recall() {
    if (this.saved != null) return;
    let places = null;
    try { places = this.store.readPlaces(); } catch (e) { this.log("secretary: places.json is unreadable, every agent counts as just moved:", e?.message ?? e); }
    this.lost = !places;
    this.saved = places ? JSON.stringify(places) : "";
    for (const [address, { room, created, movedAt, clock }] of Object.entries(places ?? {})) {
      this.where.set(address, { room, created, movedAt, clock, before: null, seenAt: this.now(), turn: NaN, state: null, recalled: true });
    }
  }

  /** Saves it if it changed; only while the secretary is on. */
  #remember(state) {
    this.#dropGone(state);
    if (!this.getConfig()?.secretary?.enabled || !this.ready() || (this.lost && !this.where.size)) return;
    const places = Object.fromEntries([...this.where].map(([a, { created, room, movedAt, clock }]) => [a, { created, room, movedAt, clock }]));
    const body = JSON.stringify(places);
    if (body === this.saved) return;
    this.store.writePlaces(places);
    this.saved = body;
  }

  /** Forgets agents whose terminal is gone. One not listed because its machine or the core does not answer is not. */
  #dropGone(state) {
    const listed = this.terminals(), answers = new Set();
    for (const address of listed.keys()) answers.add(machineOf({ address }));
    for (const address of this.where.keys()) {
      const x = listed.get(address), far = machineOf({ address });
      if (x && x.life !== "finished") { this.missing.delete(address); continue; }
      if (!answers.has(far) || (far != null && !(state?.machines ?? []).some((m) => m.name === far && m.state === "connected"))) { this.missing.delete(address); continue; }
      if (!this.missing.has(address)) this.missing.set(address, this.now());
      if (this.now() - this.missing.get(address) < GONE_MS) continue;
      this.missing.delete(address); this.where.delete(address);
    }
  }

  /**
   * Call with every new world state, also while the secretary is off (it follows who moves where): goes through the
   * transcript of each agent seen in an allowed space, once, and again when turns may have ended unseen.
   */
  async observe(state) {
    if (this.passive) return;
    this.#recall();
    const reads = [], here = new Set((state?.people ?? []).map((p) => p.address));
    const forget = (address) => { for (const m of [this.filled, this.failed, this.unsure]) for (const key of m.keys()) if (key.startsWith(`${address} `)) m.delete(key); };
    for (const address of this.where.keys()) if (!here.has(address)) forget(address);   // it may work on while out of sight
    for (const p of state?.people ?? []) {
      let was = this.where.get(p.address);
      if (was && was.created !== (p.created ?? null)) { was = undefined; forget(p.address); }   // the address again, for another terminal
      const turn = Number(p.turn) || 0;
      // an agent out of every space for a while has not moved: what counts is the last one it had, if any
      const moved = !!was && p.room != null && was.room !== p.room;
      const now = moved || (!was && this.lost && (isFar(p) || !(p.created > this.startedAt)));   // moved now, or treated so
      this.where.set(p.address, {
        room: p.room ?? was?.room ?? null, movedAt: now ? this.now() : was?.movedAt ?? 0, clock: now ? (isFar(p) && Number(p.since)) || 0 : was?.clock ?? 0,
        // moved while the office was closed: which of its turns were in the old space can't be told
        before: moved ? was.recalled ? null : { room: was.room, movedAt: was.movedAt, clock: was.clock } : was?.before ?? null,
        seenAt: was?.seenAt ?? this.now(), created: p.created ?? null, turn, state: p.state, since: p.since ?? null,
        // kept while it works on: the turn number may stand still until it stops
        background: !!p.background || (busy(p) && !!was?.background),
        recalled: !!was?.recalled && p.room == null,
      });
      // so that a bound the clock was set back behind is noticed now, not when a turn has ended
      for (const b of [...(this.#access(p.room, state.rooms, p)?.bounds ?? []), ...this.#came(this.where.get(p.address), p.room)]) if (b !== p.created || !isFar(p)) this.#since(b);
      // Posts tells a finished turn by the state's change, and one per look: not the turn that ended with the next prompt
      // already queued (working all along), nor all of those that ended while the core was away
      const told = p.state === "done" || (was?.state === "working" && p.state === "idle");
      if (was && turn > was.turn + (told ? 1 : 0)) forget(p.address);
      // a Claude turn can end and a subagent wake the agent before the next look: only the transcript has that turn
      if (was?.state === "working" && !busy(p) && p.app === "claude-code") forget(p.address);
      // while its subagents or shells still run the turn number stands still: only the end of its last turn tells
      if (was && !busy(p) && (p.background || was.background) && was.since !== (p.since ?? null)) forget(p.address);
      const key = `${p.address} ${p.room}`;
      if (!busy(p) && this.unsure.delete(key)) this.filled.delete(key);
      if (p.kind === "secretary" || this.filled.has(key) || this.reading.has(key) || !this.#access(p.room, state.rooms, p)) continue;
      const f = this.failed.get(key);
      // the first failure is tried again at once, then after 2 s, 4 s ...: the world changes many times a second
      if (f && f.n > 1 && this.now() - f.at < Math.min(RETRY_MS, 1000 * 2 ** (f.n - 1))) continue;
      this.reading.add(key);
      reads.push(this.#backfill(p, key).catch((e) => {
        // read, but not written (a full disk): waits as long as one that can't be read; counted from f, the read has cleared it
        this.failed.set(key, { n: (f?.n ?? 0) + 1, at: this.now() });
        this.log("secretary: backfill failed:", e?.message ?? e);
      }).finally(() => this.reading.delete(key)));
    }
    try { this.#remember(state); this.unsaved = null; } catch (e) {   // tried again at the next look, told once
      const why = e?.message ?? String(e);
      if (why !== this.unsaved) this.log("secretary: places.json could not be saved:", why);
      this.unsaved = why;
    }
    await Promise.all(reads);
  }

  async #backfill(p, key) {
    let got = null;
    try { got = await this.history(p.address, TURNS); } catch { /* the machine went away */ }
    if (!got) { this.failed.set(key, { n: (this.failed.get(key)?.n ?? 0) + 1, at: this.now() }); return; }
    this.failed.delete(key);
    // the read can take seconds: the space may be sealed since, or the agent on to something else (then what was read
    // can't be told from the turn that just ended: read again at the next look)
    const world = this.getWorld(), access = this.#access(p.room, world?.rooms, p);
    if (!access) return;
    const live = world.people.find((x) => x.address === p.address);
    if (live && (live.room !== p.room || live.app !== p.app || live.turn !== p.turn || busy(live) !== busy(p) || ((live.background || p.background) && live.since !== p.since))) return;
    // turns from before the agent came to this space, or its terminal was made (a resumed session), may be another
    // space's; those past the keeping time were recorded and are gone
    const w = this.where.get(p.address), clock = Math.max(access.clock, this.#visit(w, p.room)?.clock ?? 0);
    const from = Math.max(access.since, ...this.#came(w, p.room), this.now() - KEEP_MS);
    // A time that cannot be right (the clock was set back since) says nothing about access: such a turn is left out. It is
    // later than now, or than a turn after it.
    const wrong = new Set();
    let next = this.now();
    for (const tn of got.turns ?? []) if (tn.at != null) { if (tn.at > next) wrong.add(tn.at); else next = tn.at; }
    // Nor can a turn have ended after the running one began, unless its prompt was waiting: told when that one is over.
    // It only matters if access changed, or the agent came here, since the running one began.
    const doubt = p.since <= clock || p.since < Math.max(...access.bounds, this.#movedAt(w, p.room));
    const running = busy(p) && p.since && doubt ? p.since : Infinity;
    let later = false;
    const turns = (got.turns ?? []).filter((tn) => tn.at != null && trim(tn.reply) && !(tn.last && busy(p))).reverse()
      .map((tn) => ({ ...tn, reply: trim(tn.reply), prompt: trim(tn.prompt) }));
    const records = this.store.records();
    const known = this.#recorded(turns, records, p, world.people);
    for (const tn of turns) {
      if (known.has(tn) || tn.at < from || tn.at <= clock || wrong.has(tn.at)) continue;
      if (tn.at > running) { later = true; continue; }
      // the newest turn is the one the agent's counter is at: its live event may still come
      const turn = tn.last ? Number(p.turn) || 0 : null;
      this.#turn(records, access.room, p, { ...tn, text: tn.reply, source: "transcript", turn }, { early: (at) => at < from || at <= clock || at > tn.at, live: false });
    }
    // the running turn, or one that just ended and whose successor is not in the transcript yet
    if (later || (busy(p) && got.turns?.some((tn) => tn.last))) this.unsure.add(key);
    if (live) this.filled.add(key);   // gone meanwhile: what it does out of sight is read when it is back
  }

  /** The turns (oldest first) that have a record. Each record stands for one turn at most. */
  #recorded(turns, records, p, people) {
    // a session can be resumed in another terminal, but what an agent still here said is its own
    const others = new Set(people.map((x) => x.address).filter((a) => a !== p.address));
    const free = [], asked = new Map();
    for (const r of records) {
      if (r.kind === "prompt") asked.set(r.address, r.text);
      if (r.kind === "done" && r.room === p.room && r.app === p.app && !others.has(r.address)) free.push({ r, prompt: asked.get(r.address) });
    }
    const sameText = (tn, { r }) => r.text === tn.reply && Math.abs(r.at - tn.at) <= SAME_TEXT_MS;
    const sameScreen = (tn, { r }) => r.address === p.address && r.source === "screen" && Math.abs(r.at - tn.at) <= SCREEN_MS;
    const samePrompt = (tn, f) => !!tn.prompt && f.prompt === tn.prompt;
    const known = new Set();
    // the surest pairs first, or "Done." of a missing turn takes the record of the next "Done." and its prompt is lost
    for (const same of [(tn, f) => samePrompt(tn, f) && sameText(tn, f), sameText, (tn, f) => samePrompt(tn, f) && sameScreen(tn, f), sameScreen]) {
      for (const tn of turns) {
        if (known.has(tn)) continue;
        const i = free.findIndex((f) => same(tn, f));
        if (i >= 0) { free.splice(i, 1); known.add(tn); }
      }
    }
    return known;
  }
}
