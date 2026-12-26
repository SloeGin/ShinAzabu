// @ts-check
import { agentsIn } from "../model/world.js";
import { planIsAsk, pickKey, needsApprovalRead, answeredPlan, readSeenNext, unreadableGap, rereadDue, ANSWERED_SHOW_MS } from "../screen/approve.js";

const sig = (plan) => (plan?.options ?? []).map((o) => `${o.n}:${o.label}`).join("|");
// What the person is shown: the question text and the option lines. An answer is only pressed for this exact id.
const askIdOf = (plan) => `${plan.question}\n--\n${sig(plan)}`;

/**
 * Pending asks and finished work, for the UI. Episode key (as approve.js: id|since) = `${address}|${person.since}`;
 * ask identity includes both the question and the numbered options. Unreadable or changed ask -> no keys are sent.
 */
export class Inbox {
  /** @param {{ agents: import("../contracts/agents.d.ts").Agents, world: import("../model/world.js").World, conversations: { markSeen(address: string): Promise<unknown> }, now?: () => number }} deps */
  constructor({ agents, world, conversations, now = Date.now }) {
    this.agents = agents; this.world = world; this.conversations = conversations; this.now = now;
    this.entries = new Map();   // address -> { key, at, plan, screen, tries, answered, answeredAt, busy }
    this.readSeen = new Map();  // address -> { key, at }
    this.running = false; this.last = "";
  }

  /** @param {string} address */
  #read(address) { return this.agents.readAsk(address, { app: agentsIn(this.world.get()).find((p) => p.address === address)?.app ?? null }); }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const people = agentsIn(this.world.get());
      const blocked = people.filter((p) => p.state === "blocked" && !p.plan);   // a plan's numbered lines are no options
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
      if (p.plan) {   // answered in the chat or the terminal: no keys
        asks.push({ address: p.address, kind: "ask", plan: true, since: p.since, question: "", askId: null, options: [], readable: false });
      } else if (p.state === "blocked") {
        const e = this.entries.get(p.address);
        if (!e) continue;
        if (e.answeredAt != null && now - e.answeredAt < ANSWERED_SHOW_MS) continue; // we answered it: wait for the state to catch up
        if (e.answered) continue; // answered in the terminal
        const ok = planIsAsk(e.plan);
        asks.push({ address: p.address, kind: "ask", since: p.since, question: ok ? e.plan.question : "",
          askId: ok ? e.askId : null,
          options: ok ? e.plan.options.map((o) => ({ key: String(o.n), label: o.label, kind: o.kind })) : [], readable: ok });
      } else if (p.state === "done" && p.kind !== "secretary") {   // its finished turns are no news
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
        this.#publish(agentsIn(this.world.get()));
        return { ok: false, reason: "changed" };
      }
      const key = want === "yes" || want === "no" ? pickKey(plan.options, want) : (plan.options.find((o) => String(o.n) === String(want))?.n ?? null);
      if (key == null) return { ok: false, reason: "no-option" };
      await this.agents.answer(address, String(key));
      const cur = this.entries.get(address);
      if (cur) { cur.answeredAt = this.now(); cur.answeredAskId = id; }
      this.#publish(agentsIn(this.world.get()));
      return { ok: true, key: String(key) };
    } finally { e.busy = false; }
  }

  /** Mark a done entry as seen (it leaves the inbox on the next tick). */
  async dismiss(address) { await this.conversations.markSeen(address); await this.tick(); }
}
