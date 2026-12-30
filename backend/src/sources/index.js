// @ts-check
// Which source the office runs on, and what the page may ask of one source or the other.
import { herdrSource } from "./herdr/source.js";
import path from "node:path";
import { orcaSource } from "./orca/source.js";
import { Serve } from "./orca/serve.js";

/** The backend ends with this code when its source changes: the app starts it again at once (app/mode.js restartDelay). */
export const RESTART = 75;
/** @type {Record<string, (deps: any) => import("../contracts/source.d.ts").Source>} */
const MAKE = { herdr: herdrSource, orca: orcaSource };
export const SOURCES = Object.freeze(Object.keys(MAKE));

/** @param {Record<string, string | undefined>} env @param {{ source?: unknown }} config */
export function sourceId(env, config) {
  for (const id of [env.SHINAZABU_SOURCE, config?.source]) if (typeof id === "string" && Object.hasOwn(MAKE, id)) return id;
  return "herdr";
}
/** @param {string} id @param {any} deps */
export const makeSource = (id, deps) => MAKE[id](deps);

/** Ends the Orca that an office which died, or closed too fast, had started: also when the next one runs on herdr. Runs no `orca`.
 *  @param {{ configDir: string, env: NodeJS.ProcessEnv, log: (...a: any[]) => void }} deps */
export const sweepOrca = ({ configDir, env, log }) => new Serve({ file: path.join(configDir, "orca-serve.json"), env, log, up: async () => false }).sweep();

/** What only some sources can do: refused with a reason, not as an unknown operation. */
export const SOURCE_OPS = new Set([
  "send", "approve", "ask_shown", "ask_answer", "ask_release", "ask_here", "interrupt", "hire", "new_room", "theme_review", "term_attach", "term_input", "term_resize",
  "term_focus", "term_detach", "dismiss", "dismiss_check", "forward_start", "forward_stop", "list_dirs", "list_sessions", "reply", "posts", "close_room", "put_files",
  "ssh_hosts", "add_machine", "mark_seen", "rename", "set_shown", "reveal", "orca_start",
  "orca_link", "orca_unlink", "orca_open", "group_new", "group_join", "group_leave", "group_close", "group_room", "group_send", "group_replies", "project_close", "project_open",
  "secretary_set", "secretary_space", "secretary_clear", "secretary_open", "secretary_standup", "secretary_watch",
]);
