// What the office needs of a core that hosts terminals: herdr (sources/herdr/), or another one in its place. Any
// implementation has to pass test/terminals-contract.js.
import type { EventEmitter } from "node:events";
import type { AgentStatus } from "./agents.d.ts";

/** What the office notes on a terminal. The core keeps it, so it outlives the office. */
export interface Marks {
  /** An office terminal: a desk, a drawer, Manage. */
  embedded?: boolean;
  seenTurn?: number;
  /** The end (ms) of the last turn seen while the core still called the agent working. */
  seenEnd?: number;
  /** Which office's secretary it is. */
  secretary?: string;
  forward?: ForwardMark;
}
export interface ForwardMark { room: string; machine: string | null; port: number; local: number; boot: string | null }

export interface Terminal {
  /** On another machine: "<machine>/…". Otherwise without a "/". */
  address: string;
  life: "live" | "finished" | "lost";
  /** The core's own count of turns, 0 when it has none. It goes on while there is no status. */
  turn: number;
  /** What the core itself says of an agent. Only an Agents reads it. */
  reported: AgentStatus | null;
  title: string;
  /** Given by the person; "" when none. */
  name: string;
  cwd: string | null;
  pid: number | null;
  foreground: { pid: number | null; name: string; cwd: string | null } | null;
  argv: string[] | null;
  createdAt: number | null;
  /** The address of the terminal that started it. */
  parent: string | null;
  room: string | null;
  tab: string | null;
  marks: Marks;
}

/** folder: the one it was made in. terminals: addresses in layout order, some of them gone. */
export interface RoomRecord {
  id: string;
  machine: string | null;
  name: string;
  folder: string;
  tabs: { id: string; name: string; terminals: string[] }[];
}

export interface Machine { name: string; target?: string; via?: string; state: string }

/** ok: false: the core refused the text (why: error or reason). Whatever else the core answers is passed on. */
export interface SendResult { turn?: number; ok?: boolean; error?: string; reason?: string; [more: string]: unknown }

/**
 * Every rejection of a Terminals has a kind. unsent: the request surely never reached the core (absent when unsure:
 * the secretary sends a text again only when it cannot have arrived).
 */
export interface TerminalsError extends Error {
  kind: "down" | "timeout" | "blocked" | "status_mismatch" | "finished" | "not_found" | "unsupported" | "error" | (string & {});
  unsent?: boolean;
}

export interface StreamEnd { reason: string; exit_code?: number; signal?: string }
/** A terminal's live screen. Listen first, then open: the first data can come together with the answer to open. */
export interface AttachStream extends EventEmitter {
  open(opts: { address: string; cols: number; rows: number; display?: object }): Promise<unknown>;
  write(data: string | Uint8Array): void;
  resize(cols: number, rows: number): void;
  focus(on: boolean): void;
  /** n bytes of data were taken: the core may send as many more. */
  credit(n: number): void;
  close(): void;
  on(event: "data", listener: (data: Buffer) => void): this;
  /** Once, after a successful open. */
  on(event: "end", listener: (end: StreamEnd) => void): this;
}

export interface Terminals extends EventEmitter {
  /** Connects, and keeps trying by itself. */
  start(): void;
  stop(): void;
  /** The machines, the first terminals and the local rooms are there. */
  readonly ready: Promise<void>;

  /** All of them: the first state, after a reconnect, or when a re-read differs. */
  on(event: "terminals", listener: (list: Terminal[]) => void): this;
  /** One changed, or is gone (null). */
  on(event: "terminal", listener: (address: string, terminal: Terminal | null) => void): this;
  /** null for the rooms: the machine answered, but has no list of them. */
  on(event: "rooms", listener: (machine: string | null, rooms: RoomRecord[] | null, version: number) => void): this;
  on(event: "machines", listener: (list: Machine[]) => void): this;

  /** Fresh from the core. all: finished ones too. */
  list(opts?: { all?: boolean }): Promise<Terminal[]>;
  look(address: string): Promise<Terminal | null>;
  read(address: string, lines: number): Promise<string>;
  /** May take over a minute: the person's own draft in that terminal goes first. */
  send(address: string, text: string, opts?: { timeoutMs?: number }): Promise<SendResult>;
  keys(address: string, keys: string[]): Promise<void>;
  interrupt(address: string): Promise<unknown>;
  end(address: string): Promise<void>;
  /** Forgets one that has ended. */
  remove(address: string): Promise<void>;
  /** Changes these marks and keeps the others. */
  mark(address: string, marks: Marks): Promise<void>;
  openStream(): AttachStream;

  /** On this machine, in no room. keep: it outlives its program's end. */
  run(opts: { argv?: string[]; cwd?: string; marks?: Marks; keep?: boolean }): Promise<{ address: string }>;
  /** In a tab of its own. Without argv: a shell. */
  addToRoom(room: string, opts: { argv?: string[]; cwd: string; name?: string; marks?: Marks }): Promise<{ address: string }>;
  createRoom(opts: { machine: string | null; folder: string; name: string; argv?: string[]; terminalName?: string; marks?: Marks }): Promise<{ address: string; room: string }>;
  /** Ends its terminals, then removes the room. */
  closeRoom(room: string): Promise<{ closed: number }>;
  /** tab: its tab got the name too (when it is the first terminal there). */
  rename(address: string, name: string): Promise<{ tab: boolean }>;

  /** Runs a program without a terminal (machine null: here). waitMs: how long to wait for the answer. */
  /** line: commands of one name may wait for each other, never for another name's (a slow one names its own). */
  exec(machine: string | null, argv: string[], opts?: { timeoutS?: number; waitMs?: number; line?: string }): Promise<{ code: number | null; stdout: string }>;
  /** Copies a local file beside a terminal on another machine → where it landed. */
  putFile(address: string, localPath: string): Promise<string>;
  /** Rejects with what the person can do about it (command: what to run by hand). */
  addMachine(opts: { target: string; name: string | null }): Promise<{ name: string }>;
  /** What to give ssh to reach it. */
  sshTarget(machine: string): Promise<string>;
}
