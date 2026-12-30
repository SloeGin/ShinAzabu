// Where the office's people come from: herdr's terminals, or Orca's bots. One at a time (config.source). Everything that
// knows a source's names and calls is in sources/<id>/; main.js, the services shared by all and the page see only this.
import type { Board } from "../model/board.js";
import type { Terminals } from "./terminals.d.ts";

/** What a person can do with this source; the page hides the rest and the backend refuses it. */
export interface Can {
  hire: boolean; terminal: boolean; rooms: boolean; ports: boolean; machines: boolean; files: boolean; rename: boolean;
  /** Stop what an agent is doing. */
  stop: boolean;
  secretary: boolean;
  /** Bring an agent up in the source's own app. */
  reveal: boolean;
  /** Make and end groups and change who is in them. */
  groups: boolean;
  /** Close a project, and open it again. */
  projects: boolean;
}
export interface SourceInfo {
  id: "herdr" | "orca"; can: Can;
  /** Chosen by SHINAZABU_SOURCE: Settings cannot change it. */
  fixed?: boolean;
  /** Whether the person let the office change groups. broken: the link they made is not taken any more. */
  link?: "none" | "ok" | "broken";
}
/** away: it was there and does not answer now; what it last said is still shown. */
export interface SourceStatus { state: "missing" | "stopped" | "starting" | "away"; text: string }

/**
 * Helpers a person has at work, too many or too short-lived to be people themselves: how many, and if the source likes, which. What counts as one is the
 * source's to say; the theme draws them (balloons, drones …). Both whole numbers; leave `buddies` out when there are none.
 */
export interface Buddies {
  /** At work now. While there is one the person stays at the desk: no strolling, not called to a group's place. */
  working: number;
  /** Failed and still worth a look. The source says when it is over: leave it out of the count and it goes. */
  failed: number;
  /**
   * Which ones, for a list the person opens with a click on them. Leave it out and they cannot be clicked. It need not hold all: the
   * counts above are what the office shows. The page gets it as it is, an imported theme never.
   */
  list?: Buddy[];
}
/** One of them in the list. name and note are shown as plain text. */
export interface Buddy { id: string; name: string; state: "working" | "failed"; /** What it does or why it failed. */ note?: string }
/** What the office shows as a paper person. More of its fields: sources/<id>/. */
export interface Person { address: string; room: string; state: string; buddies?: Buddies; [k: string]: any }

export interface Scene {
  rooms: any[]; people: Person[]; shells: any[];
  /** The secretary's person while it is there. */
  secretary: any;
  machines: any[]; forwards: Record<string, any>; docVersions: Record<string, number>;
  /** Groups of people, beside their rooms; a source without them leaves this out. */
  groups?: { id: string; name: string; members: string[] }[];
  /** Projects the person closed. */
  closed?: { id: string; name: string }[];
}

export interface Source extends SourceInfo {
  board: Board;
  /** What the page may ask of it, by name. */
  ops: Record<string, (args: any, client?: any) => unknown>;
  /** Of these, what only reads: allowed for --shot and --perf. */
  passiveOps: string[];
  /** The first full scene is there. */
  ready: Promise<void>;
  start(): void;
  /** Every published state. */
  observe(state: any): void;
  stop(): Promise<void>;
  /** Run a program on this computer. */
  exec(machine: null, argv: string[], opts?: any): Promise<{ code: number | null; stdout: string }>;
  /** For the secretary, who works in a terminal; null: none with this source. */
  terminals: Terminals | null;
  conversations: any;
}
