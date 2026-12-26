// @ts-check
import { agentsIn } from "../model/world.js";
import { currentActivity, currentModel, planPanelOpen } from "../screen/activity.js";
import { extract, lastReply, lastPrompt, turnEndAt, transcriptScript, historyScript, history, codexTranscriptScript, codexHistory, agyTranscriptScript, agyHistory, sessionOf, modelScript, claudeModel, planScript, planWaiting } from "../screen/reply.js";

const HISTORY_BYTES = 2_000_000;
const MODEL_WORKING_MS = 15_000;   // a working Claude's session log is read again this often for its model and effort
const MODEL_RETRY_MS = 60_000;     // ... and an idle one's, while the last read told nothing
const PLAN_RETRY_MS = 15_000;      // an open plan panel whose log does not say (yet) that the plan waits
const machineOf = (address) => { const i = address.indexOf("/"); return i < 0 ? null : address.slice(0, i); };

/** Per-person conversation text: live activity, final reply, "seen" marker. */
export class Conversations {
  /** @param {{ terminals: import("../contracts/terminals.d.ts").Terminals, world: import("../model/world.js").World, now?: () => number }} deps */
  constructor({ terminals, world, now = Date.now }) {
    this.terminals = terminals; this.world = world; this.now = now;
    this.claudeModels = new Map();   // address → what #claudeModel last read
    this.planLooks = new Map();      // address → { key, at }: when #planWaits last asked the log
  }

  /** Read working activity and supported CLI model indicators, including while idle. */
  async tick() {
    await this.#backgroundTurns();
    const people = agentsIn(this.world.get()).filter((p) => p.state === "working" || ["codex", "claude-code", "antigravity"].includes(p.app));
    const models = [];
    await Promise.all(people.map(async (p) => {
      try {
        const pid = this.world.terminals.get(p.address)?.foreground?.pid;
        const text = await this.terminals.read(p.address, 80);
        const pane = this.world.terminals.get(p.address);
        if (this.world.statusOf(p.address)?.app !== p.app || pane?.foreground?.pid !== pid) return;
        const shown = currentModel(text, p.app);
        if (p.app === "claude-code") models.push(this.#claudeModel(p, pid, shown));
        else this.world.setModel(p.address, shown);
        if (p.app === "claude-code") models.push(this.#planWaits(p, pid, text));
        if (p.state !== "working") return;
        if (p.app === "codex") {
          // The pane can finish or start another turn while the remote screen is in flight.
          if (this.world.statusOf(p.address)?.state !== "working" || this.world.turnOf(p.address) !== p.turn) return;
        }
        const live = currentActivity(text, p.app);
        // Codex titles name the session and can bear no relation to the active task.
        this.world.setActivity(p.address, live ?? (p.app === "codex" ? null : p.title || null));
      } catch { /* keep the last activity */ }
    }));
    await Promise.all(models);
    for (const a of this.claudeModels.keys()) if (!this.world.terminals.has(a)) this.claudeModels.delete(a);
    for (const a of this.planLooks.keys()) if (!this.world.terminals.has(a)) this.planLooks.delete(a);
  }

  /**
   * A plan drafted in Claude Code's plan panel waits for the person, though the core says "done". Both must say so:
   * the panel is open on the screen, and the session log has the plan waiting (asked once, while the panel stays open).
   */
  async #planWaits(p, pid, screen) {
    if (p.state === "working" || pid == null || !planPanelOpen(screen)) {
      this.planLooks.delete(p.address);
      this.world.setPlanWaiting(p.address, false);
      return;
    }
    if (p.plan) return;
    const key = `${pid}|${p.turn}`, was = this.planLooks.get(p.address), now = this.now();
    if (was?.key === key && now - was.at < PLAN_RETRY_MS) return;
    this.planLooks.set(p.address, { key, at: now });
    try {
      const r = await this.terminals.exec(machineOf(p.address), ["sh", "-c", planScript, "x", String(pid)], { timeoutS: 5, waitMs: 8000 });
      const pane = this.world.terminals.get(p.address);
      if (pane?.foreground?.pid !== pid || this.world.turnOf(p.address) !== p.turn) return;   // another turn meanwhile
      this.world.setPlanWaiting(p.address, r.code === 0 && planWaiting(r.stdout));
    } catch { /* asked again later */ }
  }

  /**
   * Claude Code's screen seldom shows its model and never surely its effort, but its session log has both on every
   * answer. The log is read when a turn starts or ends, and now and then while it works; an idle agent's is left alone
   * once read. `shown` is what the screen says (/model): news only when it changes, as the line stays on the screen.
   */
  async #claudeModel(p, pid, shown) {
    let m = this.claudeModels.get(p.address);
    if (m?.pid !== pid) this.claudeModels.set(p.address, m = { pid, key: null, at: 0, known: false, shown: null });
    if (shown && shown.model !== m.shown) { m.shown = shown.model; this.world.setModel(p.address, shown); }
    if (pid == null) return;
    const working = p.state === "working", key = `${p.turn}|${working}`, now = this.now();
    const wait = working ? MODEL_WORKING_MS : m.known ? Infinity : MODEL_RETRY_MS;
    if (m.key === key && now - m.at < wait) return;
    m.key = key; m.at = now; m.known = false;
    try {
      const r = await this.terminals.exec(machineOf(p.address), ["sh", "-c", modelScript, "x", String(pid)], { timeoutS: 5, waitMs: 8000 });
      const info = r.code === 0 ? claudeModel(r.stdout) : null;
      const pane = this.world.terminals.get(p.address);
      if (!info || this.world.statusOf(p.address)?.app !== p.app || pane?.foreground?.pid !== pid) return;
      m.known = true;
      this.world.setModel(p.address, info);
    } catch { /* keep the last answer */ }
  }

  /**
   * The core keeps a Claude agent "working" while a background shell ("1 shell still running") or a subagent (no
   * message; the core counts them) it started still runs, though its turn is over. For those (only), read
   * the transcript: a closed turn counts as done (World.turnEnded). Anything else clears the mark.
   */
  async #backgroundTurns() {
    await Promise.all([...this.world.terminals.values()].map(async (t) => {
      const s = this.world.statusOf(t.address), pid = t.foreground?.pid;
      const candidate = t.life === "live" && s?.state === "working" && s.app === "claude-code" && (/\bstill running\b/i.test(s.msg ?? "") || s.subagents > 0) && pid != null;
      if (!candidate) { this.world.setTurnEnded(t.address, null); return; }
      try {
        const r = await this.terminals.exec(machineOf(t.address), ["sh", "-c", transcriptScript, "x", String(pid)], { timeoutS: 15, waitMs: 20000 });
        this.world.setTurnEnded(t.address, r.code === 0 ? turnEndAt(r.stdout) : null);
      } catch { /* keep the last answer */ }
    }));
    for (const a of this.world.turnEnded.keys()) if (!this.world.terminals.has(a)) this.world.setTurnEnded(a, null);
  }

  async reply(address, /** @type {any} */ { rollout } = {}) {
    const person = agentsIn(this.world.get()).find((p) => p.address === address);
    if (person?.app === "codex" || person?.app === "antigravity") {
      const history = rollout === undefined ? await this.history(address, 1) : rollout;
      const latest = history?.turns?.[0];
      if (latest?.last) return { markdown: latest.reply, source: "transcript", prompt: latest.prompt || null, promptAt: latest.promptAt ?? null, at: latest.at };
    }
    // pid comes from the World's terminal (foreground.pid): no extra round trip
    const pid = this.world.terminals.get(address)?.foreground?.pid;
    if (person?.app === "claude-code" && pid != null) {
      try {
        const r = await this.terminals.exec(machineOf(address), ["sh", "-c", transcriptScript, "x", String(pid)], { timeoutS: 15, waitMs: 20000 });
        if (r.code === 0) {
          const jsonl = r.stdout;
          const md = lastReply(jsonl);
          if (md) {
            const prompt = lastPrompt(jsonl) || null, [turn] = history(jsonl, 1);
            return { markdown: md, source: "transcript", prompt, promptAt: prompt && turn?.prompt === prompt ? turn.promptAt : null,
              endedAt: turn?.reply === md ? turn.at : null };   // not `at`: a post is stamped with when it was noticed
          }
        }
      } catch { /* fall through to the screen */ }
    }
    return { markdown: extract(await this.terminals.read(address, 200), "done", { app: person?.app }), source: "screen" };
  }

  /**
   * The agent's last `n` turns from its transcript (newest first, see screen/reply.js history / codexHistory / agyHistory),
   * for the conversation panel's older posts, and the session they are from: { session, turns }. null when there is
   * none to read (not Claude Code, Codex or Antigravity,
   * no pid, the read failed).
   */
  async history(address, n) {
    const person = agentsIn(this.world.get()).find((p) => p.address === address);
    const pid = this.world.terminals.get(address)?.foreground?.pid;
    const read = person?.app === "claude-code"
      // a longer tail than reply's: up to 20 turns, each possibly long
      ? { script: historyScript, arg: HISTORY_BYTES, parse: history }
      // a rollout's prompt and turn-end lines only: two a turn, with room for stray matches
      : person?.app === "codex" ? { script: codexTranscriptScript, arg: 400, parse: codexHistory }
      // the transcript's prompt and reply lines only
      : person?.app === "antigravity" ? { script: agyTranscriptScript, arg: 400, parse: agyHistory } : null;
    if (!read || pid == null) return null;
    try {
      const r = await this.terminals.exec(machineOf(address), ["sh", "-c", read.script, "x", String(pid), String(read.arg)], { timeoutS: 15, waitMs: 20000 });
      if (r.code !== 0) return null;
      const text = r.stdout;
      return { session: sessionOf(text), turns: read.parse(text, n) };
    } catch { return null; }
  }

  async markSeen(address) {
    const turn = this.world.turnOf(address);
    const end = this.world.turnEnded.get(address);
    await this.terminals.mark(address, { seenTurn: turn, ...(end ? { seenEnd: end } : {}) });
  }
}
