// @ts-check
const IDLE_MS = 60_000;

/**
 * The core answers one connection's requests one after another, so whatever takes long holds back everything behind it: a
 * request to an ssh machine that went silent (up to 45 s), a message to a terminal in which the person has a draft (until 60 s
 * after their last key), a command. So each machine's requests go over a connection of their own, and what may take long names a
 * line of its own ({ line }), closed when it has not been used for a while. Everything else local stays on `main`.
 * Has only call(): what the services need of a CoreClient.
 */
export class CoreLines {
  /**
   * main: the local CoreClient (its owner starts it); make() → a new, unstarted CoreClient for one line.
   * @param {{ main: any, make: () => any, timers?: { setTimeout: (fn: () => void, ms: number) => any, clearTimeout: (id: any) => void } }} deps
   */
  constructor({ main, make, timers = globalThis }) {
    this.main = main; this.make = make; this.timers = timers;
    /** key → { client: Promise<started CoreClient>, uses: calls not answered yet, idle: timer }. @type {Map<string, { client: Promise<any>, uses: number, idle: any }>} */
    this.lines = new Map();
  }

  /** @param {string} method @param {any} [params] @param {{ timeoutMs?: number, line?: string }} [opts] */
  async call(method, params = {}, opts) {
    const { line, ...rest } = opts ?? {}, sent = Object.keys(rest).length ? rest : undefined;
    const machine = params.on || machineOf(params.terminal);
    if (!(machine || line) || !this.main.established) return this.main.call(method, params, sent);
    const l = this.#line(line ? `${machine ?? ""}#${line}` : machine);
    this.timers.clearTimeout(l.idle); l.uses++;
    try {
      let client;
      try { client = await l.client; } catch (/** @type {any} */ e) { throw Object.assign(e, { unsent: true }); }
      return await client.call(method, params, sent);
    } finally {
      l.uses--;
      if (line && !l.uses) { l.idle = this.timers.setTimeout(() => this.#close(l), IDLE_MS); l.idle?.unref?.(); }
    }
  }

  /** @param {string} key */
  #line(key) {
    let l = this.lines.get(key);
    if (!l) {
      const client = this.make();
      l = { uses: 0, idle: null, client: client.start().then(() => client, (/** @type {any} */ e) => { this.lines.delete(key); client.stop(); throw e; }) };
      this.lines.set(key, l);
    }
    return l;   // once started, a CoreClient reconnects by itself
  }

  /** @param {{ client: Promise<any>, idle: any }} l */
  #close(l) {
    this.timers.clearTimeout(l.idle);
    for (const [key, x] of this.lines) if (x === l) this.lines.delete(key);
    l.client.then((c) => c.stop(), () => {});
  }
  stop() { for (const l of [...this.lines.values()]) this.#close(l); }
}

const machineOf = (/** @type {unknown} */ address) => {
  const i = typeof address === "string" ? address.indexOf("/") : -1;
  return typeof address === "string" && i > 0 ? address.slice(0, i) : null;
};
