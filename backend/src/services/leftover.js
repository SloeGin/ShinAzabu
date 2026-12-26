// @ts-check
// An agent that exits (ctrl-c, /exit) leaves its interactive shell running: the Herdr app's tab turns into that shell.
// Without a status the world holds it back (roomsFrom wasAgent), so it would drop out of the office. Instead it becomes an office terminal, like a Hire → Shell one: marked embedded in the
// core (so it survives restarts), it gets a robot desk, opens in the terminal drawer and can be closed from Manage.
//
// herdr-core also clears a status for a moment whenever the root shell is in the foreground (e.g. as a turn ends), so
// a shell that was an agent is only a candidate: after CONFIRM_MS a fresh list must still show it live, with
// no status and no office mark, before it is marked.

export const CONFIRM_MS = 6000;
export const AGENT_MEMORY_MS = 10 * 60 * 1000;   // how long an address counts as "was an agent" after it last was one

/** Watches world states; marks shells that were agents, once the core confirms it. Not used in passive mode. */
export class Leftovers {
  /** @param {{ terminals: import("../contracts/terminals.d.ts").Terminals, agents: import("../contracts/agents.d.ts").Agents, log?: (...a: any[]) => void, now?: () => number, timers?: any, confirmMs?: number }} deps */
  constructor({ terminals, agents, log = () => {}, now = Date.now, timers = globalThis, confirmMs = CONFIRM_MS }) {
    this.terminals = terminals; this.agents = agents; this.log = log; this.now = now; this.timers = timers; this.confirmMs = confirmMs;
    this.wasAgent = new Map();   // address → when it was last an agent
    this.waiting = new Map();    // address → confirm timer
    this.tasks = new Set();
  }

  observe(state) {
    const t = this.now();
    for (const p of state?.people ?? []) { this.wasAgent.set(p.address, t); this.#cancel(p.address); }
    for (const [a, at] of this.wasAgent) if (t - at > AGENT_MEMORY_MS) this.wasAgent.delete(a);
    for (const s of state?.shells ?? []) {
      if (s.embedded || !this.wasAgent.has(s.address) || this.waiting.has(s.address)) continue;
      const timer = this.timers.setTimeout(() => { this.waiting.delete(s.address); this.#confirm(s.address); }, this.confirmMs);
      timer?.unref?.();
      this.waiting.set(s.address, timer);
    }
  }

  #cancel(address) {
    const timer = this.waiting.get(address);
    if (timer == null) return;
    this.timers.clearTimeout(timer);
    this.waiting.delete(address);
  }

  #confirm(address) {
    const task = (async () => {
      const x = (await this.terminals.list()).find((y) => y.address === address);
      const shell = x && x.life === "live" && !this.agents.status(x) && x.room && !x.marks.embedded && x.marks.secretary == null;
      if (!shell) return;                                        // an agent again, gone, or already an office terminal
      await this.terminals.mark(address, { embedded: true });
      this.wasAgent.delete(address);
    })().catch((e) => this.log(`leftover shell ${address}: ${e?.message ?? e}`))
      .finally(() => this.tasks.delete(task));
    this.tasks.add(task);
  }

  stop() { for (const timer of this.waiting.values()) this.timers.clearTimeout(timer); this.waiting.clear(); }

  /** Resolves when every confirm in flight has settled (tests). */
  async idle() { while (this.tasks.size) await Promise.all([...this.tasks]); }
}
