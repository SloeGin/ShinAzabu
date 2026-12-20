// The welcome tour's script: a state machine over the fake world. It hears fake ops after they resolved (the world
// already holds what fakeOps added), terminal events and its own timers, and edits the world immutably via setWorld.
import { WELCOME } from "../fakeworld.js";
import * as lines from "./lines.js";

export const STEPS = ["welcome", "camera", "space", "message", "close", "find", "ask", "terminal", "tidy", "shell", "dev", "done", "end"];
/** Steps read page by page with Next (the intro); every other step moves on from what the person does. */
export const PAGES = { welcome: 6 };
/** How long after `npm run dev` printed its last line their agent finishes. */
export const DONE_AFTER_MS = 4000;
const CAMERA_KINDS = ["rotate", "pan", "zoom"];
const COLLEAGUE_OPTIONS = [{ key: "1", label: "Yes", kind: "yes" }, { key: "2", label: "Yes, and don't ask again for src/auth", kind: "yes" }, { key: "3", label: "No", kind: "no" }];
const fenced = (s) => "```\n" + s + "\n```";

export class Tour {
  #getWorld; #setWorld; #schedule; #cancel; #finish;
  #fns = new Set();
  #timers = new Set();
  #posts = new Map();   // address → posts, oldest first
  #asks = new Map();    // address → the inbox entry the tour put up
  #waiting = false;     // the step's action happened; its timer runs
  #finished = false;
  #n = 0;
  step = "welcome";
  page = 0;
  own = null;
  shell = null;
  ownRoom = null;
  stray = null;
  /** Their agent finished its task (the dev step's end): its terminal shows the summary and an idle prompt from then on. */
  ownFinished = false;
  /** The camera step's checklist: which moves the person has made. */
  camera = { rotate: false, pan: false, zoom: false };

  constructor({ getWorld, setWorld, schedule = (ms, fn) => setTimeout(fn, ms), cancel = clearTimeout, finish }) {
    this.#getWorld = getWorld; this.#setWorld = setWorld; this.#schedule = schedule; this.#cancel = cancel; this.#finish = finish;
    const at = Date.now(), blog = WELCOME.blogAgent;   // the blog agent's short past, so its chat never shows fakeOps' made-up one
    this.#posts.set(blog, [{ id: `${blog}#tour-p0`, at: at - 40 * 60e3, kind: "prompt", markdown: lines.blogPrompt, source: "office" },
      { id: `${blog}#tour-0`, at: at - 30 * 60e3, kind: "done", markdown: lines.blogReply, source: "transcript" }]);
  }

  onChange(fn) { this.#fns.add(fn); return () => this.#fns.delete(fn); }

  next() {
    const pages = PAGES[this.step];
    if (this.step === "end") return this.end();
    if (!pages) return;
    if (this.page < pages - 1) { this.page++; this.#emit(); } else this.#go("camera");
  }

  skip() {
    if (this.step === "end") return;
    this.#stop();
    this.#go("end");
  }

  end() {
    if (this.step !== "end") this.skip();
    if (this.#finished) return;
    this.#finished = true;
    this.#finish?.();
  }

  posts(address) {
    if (!address || ![this.own, WELCOME.colleague, WELCOME.blogAgent].includes(address)) return null;
    const list = [...(this.#posts.get(address) ?? [])].reverse();
    const a = this.#asks.get(address);
    return a ? [{ id: `${address}#tour-ask`, at: a.since, kind: "blocked", markdown: fenced(a.question), source: "ask" }, ...list] : list;
  }

  ask(address) { return this.#asks.get(address) ?? null; }

  on(ev) {
    // looking at their finished agent (its chat or terminal with the focus, as in the real app) turns it idle and takes
    // its done entry out of the inbox; heard on the end card too, as the done step's pick ends it before the drawer looks
    if (ev.type === "op" && ev.op === "mark_seen" && ev.args?.address != null && ev.args.address === this.own) this.#seen();
    if (this.step === "end") return;
    if (ev.type === "op") this.#op(ev.op, ev.args ?? {}, ev.result);
    else if (ev.type === "camera" && this.step === "camera" && CAMERA_KINDS.includes(ev.kind)) {
      if (this.camera[ev.kind]) return;
      this.camera = { ...this.camera, [ev.kind]: true };
      if (CAMERA_KINDS.every((k) => this.camera[k])) this.#go("space"); else this.#emit();
    } else if (ev.type === "menu" && this.step === "terminal" && ev.address === this.own && [1, 2, 3].includes(Number(ev.choice))) {
      this.#dropAsk(this.own);
      this.#person(this.own, { state: "working" });
      this.#go("tidy");
    } else if (ev.type === "drawers" && this.step === "close" && ev.open === 0) {
      this.#go("find");
    } else if (ev.type === "drawers" && this.step === "tidy" && ev.open === 0) {
      this.#go("shell");
    } else if (ev.type === "pick" && this.step === "done" && ev.address != null && ev.address === this.own) {
      // picked = looked at: it stops cheering and leaves the inbox now, whether or not its drawer gets the focus to send
      // mark_seen (the end card comes up over it)
      this.#seen();
      if (this.step === "done") this.#go("end");
    } else if (ev.type === "autotyped" && this.step === "dev" && ev.address === this.shell && !this.#waiting) {
      this.#waiting = true;
      this.#later(DONE_AFTER_MS, () => {
        this.ownFinished = true;
        this.#person(this.own, { state: "done", since: Date.now() });
        const w = this.#getWorld();
        this.#setWorld({ ...w, inbox: [...(w.inbox ?? []), { address: this.own, kind: "done", since: Date.now(), question: "", options: [], readable: false }] });
        this.#post(this.own, "done", lines.ownDone, "transcript");
        this.#go("done");
      });
    }
  }

  #op(op, args, result) {
    const colleague = WELCOME.colleague;
    if (op === "send" && args.address && [this.own, colleague, WELCOME.blogAgent].includes(args.address)) this.#post(args.address, "prompt", String(args.text ?? ""), "office");
    if (op === "new_room" && this.step === "space" && args.app === "akemi" && result?.address) {
      this.own = result.address; this.ownRoom = result.room;
      this.#person(this.own, { state: "idle", name: "akemi" });
      this.#go("message");
    } else if (op === "send" && this.step === "message" && args.address === this.own && !this.#waiting) {
      this.#waiting = true;
      this.#person(this.own, { state: "working", name: lines.ownSummary });
      this.#post(this.own, "done", lines.ownReply, "transcript");
      this.#later(4000, () => this.#go("close"));
    } else if (op === "send" && this.step === "find" && args.address === colleague && !this.#waiting) {
      this.#waiting = true;
      this.#person(colleague, { state: "working" });
      this.#later(3000, () => {
        this.#person(colleague, { state: "blocked" });
        const opts = COLLEAGUE_OPTIONS.map((o) => `${o.key}:${o.label}`).join("|");
        this.#putAsk({ address: colleague, kind: "ask", since: Date.now(), question: lines.colleagueAsk, askId: `${lines.colleagueAsk}\n--\n${opts}`,
          options: COLLEAGUE_OPTIONS.map((o) => ({ ...o })), readable: true });
        this.#go("ask");
      });
    } else if (op === "approve" && result?.ok && this.step === "ask" && args.address === colleague && this.#asks.has(colleague)) {
      this.#dropAsk(colleague);
      this.#person(colleague, { state: "working" });
      this.#post(colleague, "done", String(args.want) === "3" ? lines.colleagueAfterNo : lines.colleagueAfterYes, "transcript");
      this.#later(3000, () => {
        this.#person(this.own, { state: "blocked" });
        this.#putAsk({ address: this.own, kind: "ask", since: Date.now(), question: lines.ownQuestion, askId: null, options: [], readable: false });
        this.#go("terminal");
      });
    } else if (op === "hire" && this.step === "shell" && args.app === "shell" && result?.address) {
      if (args.roomId === this.ownRoom) { this.shell = result.address; this.stray = null; this.#go("dev"); }
      else { this.stray = { room: args.roomId, address: result.address }; this.#emit(); }
    }
  }

  #seen() {
    const w = this.#getWorld(), p = w.people?.find((x) => x.address === this.own);
    if (!this.ownFinished || p?.state !== "done") return;
    this.#setWorld({ ...w, people: w.people.map((x) => (x === p ? { ...x, state: "idle", since: Date.now() } : x)),
      inbox: (w.inbox ?? []).filter((x) => !(x.address === this.own && x.kind === "done")) });
    if (this.step === "done") this.#go("end");   // seen before it was picked (its drawer was open): the step is done all the same
    else this.#emit();
  }
  #go(step) { this.step = step; this.page = 0; this.#waiting = false; this.#emit(); }
  #emit() { for (const fn of [...this.#fns]) fn({ step: this.step, page: this.page }); }
  #later(ms, fn) {
    const t = this.#schedule(ms, () => { this.#timers.delete(t); if (this.step !== "end") fn(); });
    this.#timers.add(t);
  }
  #stop() { for (const t of this.#timers) this.#cancel(t); this.#timers.clear(); }
  #person(address, patch) {
    const w = this.#getWorld();
    this.#setWorld({ ...w, people: w.people.map((p) => (p.address === address ? { ...p, ...patch } : p)) });
  }
  #post(address, kind, markdown, source) {
    const list = this.#posts.get(address) ?? [];
    this.#posts.set(address, [...list, { id: `${address}#tour${++this.#n}`, at: Date.now(), kind, markdown, source }]);
  }
  /** Asks go before done entries, as fakeInbox orders them. */
  #putAsk(e) {
    this.#asks.set(e.address, e);
    const w = this.#getWorld(), inbox = (w.inbox ?? []).filter((x) => !(x.address === e.address && x.kind === "ask"));
    this.#setWorld({ ...w, inbox: [...inbox.filter((x) => x.kind === "ask"), e, ...inbox.filter((x) => x.kind !== "ask")] });
  }
  #dropAsk(address) {
    this.#asks.delete(address);
    const w = this.#getWorld();
    this.#setWorld({ ...w, inbox: (w.inbox ?? []).filter((x) => !(x.address === address && x.kind === "ask")) });
  }
}
