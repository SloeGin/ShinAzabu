import { currentActivity, currentModel } from "../screen/activity.js";
import { runningAgents, SEEN_END } from "../model/rooms.js";
import { extract, lastReply, lastPrompt, turnEndAt, transcriptScript, historyScript, history, codexTranscriptScript, codexHistory, agyTranscriptScript, agyHistory, sessionOf, modelScript, claudeModel } from "../screen/reply.js";

const HISTORY_BYTES = 2_000_000;
const MODEL_WORKING_MS = 15_000;   // a working Claude's session log is read again this often for its model and effort
const MODEL_RETRY_MS = 60_000;     // ... and an idle one's, while the last read told nothing
const machineOf = (address) => { const i = address.indexOf("/"); return i < 0 ? null : address.slice(0, i); };

/** Per-person conversation text: live activity, final reply, "seen" marker. `core` is the rpc CoreClient. */
export class Conversations {
  constructor({ core, world, now = Date.now }) {
    this.core = core; this.world = world; this.now = now;
    this.claudeModels = new Map();   // address → what #claudeModel last read
  }

  /** Read working activity and supported CLI model indicators, including while idle. */
  async tick() {
    await this.#backgroundTurns();
    const people = this.world.get().people.filter((p) => p.state === "working" || ["codex", "claude-code", "antigravity"].includes(p.app));
    const models = [];
    await Promise.all(people.map(async (p) => {
      try {
        const pid = this.world.terminals.get(p.address)?.foreground?.pid;
        const r = await this.core.call("terminal.read", { terminal: p.address, lines: 80 });
        const pane = this.world.terminals.get(p.address);
        if (pane?.status?.app !== p.app || pane?.foreground?.pid !== pid) return;
        const shown = currentModel(r?.text, p.app);
        if (p.app === "claude-code") models.push(this.#claudeModel(p, pid, shown));
        else this.world.setModel(p.address, shown);
        if (p.state !== "working") return;
        if (p.app === "codex") {
          // The pane can finish or start another turn while the remote screen is in flight.
          if (pane?.status?.state !== "working" || (Number(pane.turn) || 0) !== p.turn) return;
        }
        const live = currentActivity(r?.text, p.app);
        // Codex titles name the session and can bear no relation to the active task.
        this.world.setActivity(p.address, live ?? (p.app === "codex" ? null : p.title || null));
      } catch { /* keep the last activity */ }
    }));
    await Promise.all(models);
    for (const a of this.claudeModels.keys()) if (!this.world.terminals.has(a)) this.claudeModels.delete(a);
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
      const params = { argv: ["sh", "-c", modelScript, "x", String(pid)], timeout: 5 };
      const on = machineOf(p.address);
      if (on) params.on = on;
      const r = await this.core.call("machine.exec", params, { timeoutMs: 8000 });
      const info = r?.code === 0 ? claudeModel(Buffer.from(r.stdout ?? "", "base64").toString("utf8")) : null;
      const pane = this.world.terminals.get(p.address);
      if (!info || pane?.status?.app !== p.app || pane.foreground?.pid !== pid) return;
      m.known = true;
      this.world.setModel(p.address, info);
    } catch { /* keep the last answer */ }
  }

  /**
   * herdr-core keeps a Claude agent "working" while a background shell ("1 shell still running") or a subagent (no
   * message; it is in the terminal's records) it started still runs, though its turn is over. For those (only), read
   * the transcript: a closed turn counts as done (World.turnEnded). Anything else clears the mark.
   */
  async #backgroundTurns() {
    await Promise.all([...this.world.terminals.values()].map(async (t) => {
      const s = t.status, pid = t.foreground?.pid;
      const candidate = t.state === "live" && s?.state === "working" && s.app === "claude-code" && (/\bstill running\b/i.test(s.msg ?? "") || runningAgents(t) > 0) && pid != null;
      if (!candidate) { this.world.setTurnEnded(t.address, null); return; }
      try {
        const params = { argv: ["sh", "-c", transcriptScript, "x", String(pid)], timeout: 15 };
        const on = machineOf(t.address);
        if (on) params.on = on;
        const r = await this.core.call("machine.exec", params, { timeoutMs: 20000 });
        this.world.setTurnEnded(t.address, r?.code === 0 ? turnEndAt(Buffer.from(r.stdout ?? "", "base64").toString("utf8")) : null);
      } catch { /* keep the last answer */ }
    }));
    for (const a of this.world.turnEnded.keys()) if (!this.world.terminals.has(a)) this.world.setTurnEnded(a, null);
  }

  async reply(address, { rollout } = {}) {
    const person = this.world.get().people.find((p) => p.address === address);
    if (person?.app === "codex" || person?.app === "antigravity") {
      const history = rollout === undefined ? await this.history(address, 1) : rollout;
      const latest = history?.turns?.[0];
      if (latest?.last) return { markdown: latest.reply, source: "transcript", prompt: latest.prompt || null, at: latest.at };
    }
    // pid comes from the World's raw terminal (foreground.pid): no extra round trip
    const pid = this.world.terminals.get(address)?.foreground?.pid;
    if (person?.app === "claude-code" && pid != null) {
      try {
        const params = { argv: ["sh", "-c", transcriptScript, "x", String(pid)], timeout: 15 };
        const on = machineOf(address);
        if (on) params.on = on;
        const r = await this.core.call("machine.exec", params, { timeoutMs: 20000 });
        if (r && r.code === 0) {
          const jsonl = Buffer.from(r.stdout ?? "", "base64").toString("utf8");
          const md = lastReply(jsonl);
          if (md) return { markdown: md, source: "transcript", prompt: lastPrompt(jsonl) || null };
        }
      } catch { /* fall through to the screen */ }
    }
    const r = await this.core.call("terminal.read", { terminal: address, lines: 200 });
    return { markdown: extract(r?.text, "done", { app: person?.app }), source: "screen" };
  }

  /**
   * The agent's last `n` turns from its transcript (newest first, see screen/reply.js history / codexHistory / agyHistory),
   * for the conversation panel's older posts, and the session they are from: { session, turns }. null when there is
   * none to read (not Claude Code, Codex or Antigravity,
   * no pid, the read failed).
   */
  async history(address, n) {
    const person = this.world.get().people.find((p) => p.address === address);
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
      const params = { argv: ["sh", "-c", read.script, "x", String(pid), String(read.arg)], timeout: 15 };
      const on = machineOf(address);
      if (on) params.on = on;
      const r = await this.core.call("machine.exec", params, { timeoutMs: 20000 });
      if (!r || r.code !== 0) return null;
      const text = Buffer.from(r.stdout ?? "", "base64").toString("utf8");
      return { session: sessionOf(text), turns: read.parse(text, n) };
    } catch { return null; }
  }

  async markSeen(address) {
    const turn = this.world.terminals.get(address)?.turn ?? 0;
    const end = this.world.turnEnded.get(address);
    await this.core.call("terminal.label", { terminal: address, labels: { "herdr.seen": String(turn), ...(end ? { [SEEN_END]: String(end) } : {}) } });
  }
}
