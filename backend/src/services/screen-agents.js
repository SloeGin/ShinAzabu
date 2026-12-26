// @ts-check
// The agents as the core itself reports them, and what they ask as their screens show it (contracts/agents.d.ts).
import { EventEmitter } from "node:events";
import { approvalPlan, planIsAsk } from "../screen/approve.js";

/** @import { Terminal, Terminals } from "../contracts/terminals.d.ts" */
/** @import { Plan, PlanOption } from "../contracts/agents.d.ts" */

const RULE = /^\s*[─━╌┄┈╭┌╔│]/;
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

export class ScreenAgents extends EventEmitter {
  /** @param {{ terminals: Terminals }} deps */
  constructor({ terminals }) { super(); this.terminals = terminals; }

  /** @param {Terminal} terminal */
  status(terminal) { return terminal.reported; }

  /** @param {string} address @param {{ app: string | null }} opts @returns {Promise<{ screen: string, plan: Plan }>} */
  async readAsk(address, { app }) {
    const codex = app === "codex";
    const screen = await this.terminals.read(address, codex ? CODEX_WINDOW : OPTION_WINDOW);
    // The longer history is for the command only. Never pick options from an older dialog.
    const lines = screen.split(/\r?\n/);
    /** @type {Plan} */
    const plan = approvalPlan(lines.slice(-OPTION_WINDOW).join("\n"));
    if (planIsAsk(plan)) {
      const command = (plan.options ?? []).some((/** @type {PlanOption} */ o) => CODEX_NO.test(o.label + " " + (o.cont ?? "")));
      plan.question = questionOf(lines, codex, command);
      if (command && !plan.question) plan.readable = false;
    }
    return { screen, plan };
  }

  /** @param {string} address @param {string} key */
  answer(address, key) { return this.terminals.keys(address, [key]); }
}
