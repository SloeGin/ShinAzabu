import { currentActivity } from "../screen/activity.js";
import { extract, lastReply, lastPrompt, turnEnded, transcriptScript, history, codexTranscriptScript, codexHistory, agyTranscriptScript, agyHistory, sessionOf } from "../screen/reply.js";

const HISTORY_BYTES = 2_000_000;
const machineOf = (address) => { const i = address.indexOf("/"); return i < 0 ? null : address.slice(0, i); };

/** Per-person conversation text: live activity, final reply, "seen" marker. `core` is the rpc CoreClient. */
export class Conversations {
  constructor({ core, world, now = Date.now }) { this.core = core; this.world = world; this.now = now; }

  /** For each working person: read the screen tail and publish what the agent is doing. */
  async tick() {
    await this.#backgroundTurns();
    const working = this.world.get().people.filter((p) => p.state === "working");
    await Promise.all(working.map(async (p) => {
      try {
        const r = await this.core.call("terminal.read", { terminal: p.address, lines: 80 });
        if (p.app === "codex") {
          // The pane can finish or start another turn while the remote screen is in flight.
          const pane = this.world.terminals.get(p.address);
          if (pane?.status?.state !== "working" || (Number(pane.turn) || 0) !== p.turn) return;
        }
        const live = currentActivity(r?.text, p.app);
        // Codex titles name the session and can bear no relation to the active task.
        this.world.setActivity(p.address, live ?? (p.app === "codex" ? null : p.title || null));
      } catch { /* keep the last activity */ }
    }));
  }

  /**
   * herdr-core keeps a Claude agent "working" while a background shell it started still runs ("1 shell still running"),
   * though its turn is over. For those (only), read the transcript: a closed turn counts as done (World.turnEnded).
   * Any other status message, or another state, clears the mark: a new turn has begun.
   */
  async #backgroundTurns() {
    await Promise.all([...this.world.terminals.values()].map(async (t) => {
      const s = t.status, pid = t.foreground?.pid;
      const candidate = t.state === "live" && s?.state === "working" && s.app === "claude-code" && /\bstill running\b/i.test(s.msg ?? "") && pid != null;
      if (!candidate) { this.world.setTurnEnded(t.address, false); return; }
      try {
        const params = { argv: ["sh", "-c", transcriptScript, "x", String(pid)], timeout: 15 };
        const on = machineOf(t.address);
        if (on) params.on = on;
        const r = await this.core.call("machine.exec", params, { timeoutMs: 20000 });
        this.world.setTurnEnded(t.address, r?.code === 0 && turnEnded(Buffer.from(r.stdout ?? "", "base64").toString("utf8")));
      } catch { /* keep the last answer */ }
    }));
    for (const a of this.world.turnEnded) if (!this.world.terminals.has(a)) this.world.setTurnEnded(a, false);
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
      ? { script: transcriptScript, arg: HISTORY_BYTES, parse: history }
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
    await this.core.call("terminal.label", { terminal: address, labels: { "herdr.seen": String(turn) } });
  }
}
