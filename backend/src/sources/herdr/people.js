// @ts-check
// Whose an ask is, among herdr's terminals (services/hub-asks.js People).

/** @import { Terminal, Terminals } from "../../contracts/terminals.d.ts" */
/** @import { Ask } from "../../../../hub/src/ask.d.ts" */

export class TerminalPeople {
  /** @param {{ terminals: Pick<Terminals, "look"> }} deps */
  constructor({ terminals }) {
    this.terminals = terminals;
    /** The terminals as last told. @type {Map<string, Terminal>} */
    this.known = new Map();
  }
  /** Told by Terminals: all of them, or one. @param {Terminal[] | string} a @param {Terminal | null} [one] */
  terminal(a, one) {
    if (Array.isArray(a)) this.known = new Map(a.map((x) => [x.address, x]));
    else if (one) this.known.set(a, one); else this.known.delete(a);
  }
  /** What the core says its agent does. @param {string} address */
  state(address) { return this.known.get(address)?.reported?.state; }
  /**
   * A program started in a person's terminal has the same environment, so for Claude the process counts as well.
   * @param {Ask} ask @returns {Promise<string | null>}
   */
  async whose({ app, origin: { terminal, pid } }) {
    if (!terminal) return null;
    const right = (/** @type {Terminal | null | undefined} */ x) => !!x && x.life === "live" && (app === "codex" || (pid != null && x.foreground?.pid === pid));
    if (right(this.known.get(terminal))) return terminal;
    if (!this.known.has(terminal)) return null;
    try { return right(await this.terminals.look(terminal)) ? terminal : null; } catch { return null; }
  }
}
