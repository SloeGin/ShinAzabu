// Which agent runs in a terminal, what state it is in, and what it asks. Joined with terminals.d.ts by the address.
import type { EventEmitter } from "node:events";
import type { Terminal } from "./terminals.d.ts";

export interface AgentStatus {
  /** "claude-code", "codex", … */
  app: string;
  state: "working" | "blocked" | "done" | "idle";
  /** When the state began (ms). */
  since: number | null;
  turn: number;
  /** Subagents at work now. */
  subagents: number;
  msg?: string;
  model?: string;
}

export interface PlanOption { n: number; label: string; kind: "yes" | "no" | "other"; cont?: string }
/** A question with numbered options (screen/approve.js approvalPlan, with its question). */
export interface Plan {
  readable: boolean;
  options: PlanOption[] | null;
  yes: number | null;
  no: number | null;
  question?: string;
}

export interface Agents extends EventEmitter {
  /**
   * The agent in this terminal, or null. It takes the terminal, so a list just read from the core gives fresh states
   * without another request.
   */
  status(terminal: Terminal): AgentStatus | null;
  readAsk(address: string, opts: { app: string | null }): Promise<{ screen: string; plan: Plan }>;
  /** Picks one of the options readAsk gave, by its number. */
  answer(address: string, key: string): Promise<void>;

  /** A status changed though its terminal did not. */
  on(event: "change", listener: (address: string) => void): this;
}
