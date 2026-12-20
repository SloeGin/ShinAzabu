import { approvalPlan, planIsAsk, pickKey, needsApprovalRead, answeredPlan, readSeenNext, unreadableGap, rereadDue, ANSWERED_SHOW_MS } from "../screen/approve.js";

const RULE = /^\s*[─━╌┄┈╭┌╔│]/;
const sig = (plan) => (plan?.options ?? []).map((o) => `${o.n}:${o.label}`).join("|");
// What the person is shown: the question text and the option lines. An answer is only pressed for this exact id.
const askIdOf = (plan) => `${plan.question}\n--\n${sig(plan)}`;

// Codex has no top rule. Keep the entire dialog, including wrapped reasons and shell indentation.
const CODEX_HEADER = /^\s*Would you like\b/i;
const CODEX_NO = /tell Codex what to do differently/i;
const OPTION_WINDOW = 60;
const CODEX_WINDOW = 400;
function questionOf(lines, codex, command) {
  let first = -1;
  for (let i = lines.length - 1; i >= 0; i--) if (/^\s*(?:[❯>›»▶▸→*]\s*)?1[.)]\s+\S/.test(lines[i])) { first = i; break; }
  if (first < 0) return "";
  if (codex || command) {
    for (let i = first - 1; i >= 0; i--) {
      // Match the opening words so a wrapped heading stays intact.
      if (CODEX_HEADER.test(lines[i])) return lines.slice(i, first).join("\n").trim();
      if (/^\s*(?:›\s*)?\d+[.)]\s+No, and tell Codex/i.test(lines[i])) break;
    }
    if (command) return ""; // the top of this request was cut off
  }
  let start = first;
  while (start > Math.max(0, lines.length - OPTION_WINDOW) && !RULE.test(lines[start - 1]) && !/^\s*[●⏺•]/.test(lines[start - 1])) start--;
  return lines.slice(start, first).join("\n").trim();
}

/**
 * Pending asks and finished work, for the UI. Episode key (as approve.js: id|since) = `${address}|${person.since}`;
 * ask identity includes both the question and the numbered options. Unreadable or changed ask -> no keys are sent.
 */
export class Inbox {
  constructor({ core, world, conversations, now = Date.now }) {
    this.core = core; this.world = world; this.conversations = conversations; this.now = now;
    this.entries = new Map();   // address -> { key, at, plan, screen, tries, answered, answeredAt, busy }
    this.readSeen = new Map();  // address -> { key, at }
    this.running = false; this.last = "";
  }

  async #read(address) {
    const codex = this.world.get().people.some((p) => p.address === address && p.app === "codex");
    const r = await this.core.call("terminal.read", { terminal: address, lines: codex ? CODEX_WINDOW : OPTION_WINDOW });
    const screen = String(r?.text ?? "");
    // The longer history is for the command only. Never pick options from an older dialog.
    const lines = screen.split(/\r?\n/);
    const plan = approvalPlan(lines.slice(-OPTION_WINDOW).join("\n"));
    if (planIsAsk(plan)) {
      const command = plan.options.some((o) => CODEX_NO.test(o.label + " " + (o.cont ?? "")));
      plan.question = questionOf(lines, codex, command);
      if (command && !plan.question) plan.readable = false;
    }
    return { screen, plan };
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const people = this.world.get().people;
      const blocked = people.filter((p) => p.state === "blocked");
      const live = new Set(blocked.map((p) => p.address));
      for (const a of [...this.entries.keys()]) if (!live.has(a)) { this.entries.delete(a); this.readSeen.delete(a); }
      await Promise.all(blocked.map((p) => this.#refresh(p)));
      this.#publish(people);
    } finally { this.running = false; }
  }

  async #refresh(p) {
    const now = this.now(), key = `${p.address}|${p.since}`;
    let e = this.entries.get(p.address);
    if (e && e.key !== key) e = null; // new waiting episode
    if (e?.busy) return;
    const hidden = e?.answeredAt != null && now - e.answeredAt < ANSWERED_SHOW_MS;
    if (e && !hidden && !needsApprovalRead(e, key, now) && !rereadDue(e, key, now)) return;
    if (e && hidden && now - (e.at ?? 0) < 1000) return;
    let screen, plan;
    try { ({ screen, plan } = await this.#read(p.address)); } catch { if (!e) this.entries.set(p.address, { key, at: now, plan: null, screen: "", tries: 1 }); else e.at = now; return; }
    const at = this.now();
    // the entry may have been replaced or changed while we awaited: update the current one in place, never copy from a stale object
    let cur = this.entries.get(p.address);
    if (!cur || cur.key !== key) { cur = { key, tries: 0 }; this.entries.set(p.address, cur); }
    if (planIsAsk(plan)) {
      this.readSeen.set(p.address, readSeenNext(plan, key, at));
      const id = askIdOf(plan);
      if (cur.answeredAt != null && cur.answeredAskId !== id) { cur.answeredAt = null; cur.answeredAskId = null; } // a different ask in the same episode
      Object.assign(cur, { at, plan, screen, askId: id, tries: 0, answered: false });
    } else {
      const answered = answeredPlan(plan, this.readSeen.get(p.address), key, at);
      Object.assign(cur, { at, plan, screen, askId: null, answered, tries: answered ? cur.tries : (cur.tries ?? 0) + 1 });
    }
  }

  #publish(people) {
    const now = this.now(), asks = [], dones = [];
    for (const p of people) {
      if (p.state === "blocked") {
        const e = this.entries.get(p.address);
        if (!e) continue;
        if (e.answeredAt != null && now - e.answeredAt < ANSWERED_SHOW_MS) continue; // we answered it: wait for the state to catch up
        if (e.answered) continue; // answered in the terminal
        const ok = planIsAsk(e.plan);
        asks.push({ address: p.address, kind: "ask", since: p.since, question: ok ? e.plan.question : "",
          askId: ok ? e.askId : null,
          options: ok ? e.plan.options.map((o) => ({ key: String(o.n), label: o.label, kind: o.kind })) : [], readable: ok });
      } else if (p.state === "done") {
        dones.push({ address: p.address, kind: "done", since: p.since, question: "", options: [], readable: false });
      }
    }
    const by = (a, b) => (a.since ?? 0) - (b.since ?? 0);
    const list = [...asks.sort(by), ...dones.sort(by)], j = JSON.stringify(list);
    if (j !== this.last) { this.last = j; this.world.setInbox(list); }
  }

  /** want: "yes" | "no" | an option key ("2"); askId: the id the caller displayed. -> { ok, key } or { ok:false, reason }.
   *  Sends keys only for a re-read, readable ask whose askId (question + options) equals the one shown. */
  async answer(address, want, askId) {
    const e = this.entries.get(address);
    if (!askId) return { ok: false, reason: "no-ask-id" };
    if (!e || !planIsAsk(e.plan)) return { ok: false, reason: "unreadable" };
    if (e.busy) return { ok: false, reason: "busy" };
    e.busy = true;
    try {
      let screen, plan;
      try { ({ screen, plan } = await this.#read(address)); } catch { return { ok: false, reason: "unreadable" }; }
      if (!planIsAsk(plan)) return { ok: false, reason: "unreadable" };
      const id = askIdOf(plan);
      if (id !== askId) {
        const cur = this.entries.get(address);
        if (cur) Object.assign(cur, { plan, screen, askId: id, at: this.now() });
        this.#publish(this.world.get().people);
        return { ok: false, reason: "changed" };
      }
      const key = want === "yes" || want === "no" ? pickKey(plan.options, want) : (plan.options.find((o) => String(o.n) === String(want))?.n ?? null);
      if (key == null) return { ok: false, reason: "no-option" };
      await this.core.call("terminal.keys", { terminal: address, keys: [String(key)] });
      const cur = this.entries.get(address);
      if (cur) { cur.answeredAt = this.now(); cur.answeredAskId = id; }
      this.#publish(this.world.get().people);
      return { ok: true, key: String(key) };
    } finally { e.busy = false; }
  }

  /** Mark a done entry as seen (it leaves the inbox on the next tick). */
  async dismiss(address) { await this.conversations.markSeen(address); await this.tick(); }
}
