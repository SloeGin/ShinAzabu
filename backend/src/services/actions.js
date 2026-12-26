// @ts-check
import { lstatSync, readFileSync } from "node:fs";
import path from "node:path";
import { shellQuote } from "../platform/shell.js";
import { t } from "../i18n.js";
import { secretarysIn } from "../model/rooms.js";
import { CODEX_ARGV, listSessions, resumeArgv, RESUME_ID } from "./sessions.js";

const machineOf = (address) => { const i = address.indexOf("/"); return i < 0 ? null : address.slice(0, i); };
const AGENTS = { claude: ["claude"], codex: CODEX_ARGV, antigravity: ["agy"], kiro: ["kiro-cli", "chat"], opencode: ["opencode"] };
/**
 * The core runs an argv without a shell, with its own PATH: a core started over ssh or from a desktop launcher (common on
 * Linux) often lacks ~/.local/bin, nvm or npm-global dirs, so `claude` is "No such file or directory". On the core's PATH the
 * agent runs as before; otherwise it runs through the person's login + interactive shell ($SHELL, else passwd), which sets
 * PATH as their terminal does. $0 is the command for that shell, $@ the plain argv.
 */
const LAUNCH = String.raw`program=$1; shift
command -v "$program" >/dev/null 2>&1 && exec "$@"
s=$SHELL; [ -n "$s" ] || s=$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7); [ -n "$s" ] || s=/bin/sh
exec "$s" -lic "$0"`;
export const agentArgv = (argv, program = argv[0]) => ["sh", "-c", LAUNCH, "exec " + argv.map(shellQuote).join(" "), program, ...argv];
// Send the script itself via terminal.run so an SSH target needs only sh and Codex.
const codexPane = readFileSync(new URL("./codex-pane.sh", import.meta.url), "utf8");
/** The argv a terminal running agent `app` starts with (resume: a session id to go on with); undefined: a plain shell. */
export function launchArgv(app, resume) {
  if (app === "codex" && process.env.SHINAZABU_CODEX_SERVER !== "0") {
    return agentArgv(["sh", "-c", codexPane, "shinazabu-codex-pane", ...(resume ? ["resume", String(resume)] : [])], "codex");
  }
  return AGENTS[app] ? agentArgv((resume && resumeArgv(app, String(resume))) || AGENTS[app]) : undefined;
}
/** Reads and nothing else: no commands, no web, no settings or servers of the folder. The words come first: --tools takes all that follows it. */
const REVIEW_ARGV = ["claude", "Read REVIEW.md in this folder and follow it.", "--restricted", "--strict-mcp-config", "--tools", "Read,Glob,Grep"];
export const MAX_NAME = 60;
/** User actions. */
export class Actions {
  /** @param {{ terminals: import("../contracts/terminals.d.ts").Terminals, world: import("../model/world.js").World, checksDir?: string | null }} deps */
  constructor({ terminals, world, checksDir = null }) { this.terminals = terminals; this.world = world; this.checksDir = checksDir; }

  send(address, text) { return this.terminals.send(address, text); }
  interrupt(address) { return this.terminals.interrupt(address); }

  /** Throws on a resume id that is not a plain session id (it becomes part of an argv). */
  #checkResume(resume) {
    if (resume != null && resume !== "" && !RESUME_ID.test(String(resume))) throw new Error(t("无效的会话 id"));
  }

  /** How to start `app`: without argv it is a shell, which is an office terminal (desk + drawer). */
  #start(app, resume) {
    const argv = launchArgv(app, resume);
    return { ...(argv ? { argv } : {}), marks: app === "shell" ? { embedded: true } : {} };
  }

  /** A tab of its own in the room. */
  async hire({ room, app = "shell", name, resume }) {
    this.#checkResume(resume);
    return this.terminals.addToRoom(room.id, { cwd: room.folder, name, ...this.#start(app, resume) });
  }

  /** The `hire` op: the room comes from the world by id (never from the client), and must be known and online. */
  hireRoom(/** @type {any} */ { roomId, app = "shell", name, resume } = {}) {
    const room = this.world.get().rooms.find((r) => r.id === roomId);
    if (!room) return Promise.reject(new Error(t("未知房间 {id}", { id: roomId })));
    if (room.online === false) return Promise.reject(new Error(t("房间 {name} 的机器离线", { name: room.name || roomId })));
    return this.hire({ room, app, name, resume });
  }

  async newRoom(/** @type {any} */ { machine = null, folder, name = "", app = "shell", resume }) {
    this.#checkResume(resume);
    return this.terminals.createRoom({ machine, folder, name, terminalName: name, ...this.#start(app, resume) });
  }

  /**
   * The `theme_review` op: a Claude that can only read, in a space of its own, on a copy of an imported theme that the app's main process prepared
   * (theme-library.js). Only a real folder directly inside theme-checks: this is no way to start an agent anywhere else.
   */
  async reviewTheme(/** @type {any} */ { folder } = {}) {
    const name = typeof folder === "string" ? path.basename(folder) : "";
    let ok = !!this.checksDir && /^[a-z0-9][a-z0-9-]*-[0-9a-f]{8}$/.test(name) && folder === path.join(this.checksDir, name);
    try { ok = ok && lstatSync(folder).isDirectory() && lstatSync(path.join(folder, "REVIEW.md")).isFile(); } catch { ok = false; }
    if (!ok) throw new Error(t("不是待检查的主题文件夹"));
    return this.terminals.createRoom({ machine: null, folder, name: t("检查主题 {id}", { id: name.slice(0, -9) }), terminalName: "", argv: agentArgv(REVIEW_ARGV), marks: {} });
  }

  /** Close a space and end what runs in it. The room comes from the world by id (never from the client). */
  async closeRoom(/** @type {any} */ { roomId } = {}) {
    const room = this.world.get().rooms.find((r) => r.id === roomId);
    if (!room) throw new Error(t("未知房间 {id}", { id: roomId }));
    if (room.online === false) throw new Error(t("房间 {name} 的机器离线", { name: room.name || roomId }));
    return this.terminals.closeRoom(room.id);
  }

  /** Rename an agent; "" removes the name, so it falls back to its tab's, then its title. -> { name, tab } */
  async rename(/** @type {any} */ { address, name } = {}) {
    const n = String(name ?? "").replace(/\s+/g, " ").trim();
    if (/[\u0000-\u001f\u007f]/.test(String(name ?? "").replace(/[\t\n\r]/g, " "))) throw new Error(t("名字只能是一行文字"));
    if (n.length > MAX_NAME) throw new Error(t("名字太长了（最多 {max} 个字符）", { max: MAX_NAME }));
    const term = this.world.terminals.get(String(address));
    if (!term || term.life !== "live") throw new Error(t("这个人已经离开了"));
    return { name: n, ...await this.terminals.rename(term.address, n) };
  }

  async #execArgv(machine, argv) { return (await this.terminals.exec(machine, argv, { timeoutS: 10, waitMs: 15000 })).stdout; }

  async #exec(machine, line) {
    return (await this.#execArgv(machine, ["sh", "-c", line])).split("\n").filter(Boolean);
  }

  /** The `list_sessions` op: ≤ 3 recent sessions of `app` in `folder` on `machine` that no live agent has open. */
  listSessions(/** @type {any} */ { machine = null, folder, app } = {}) {
    return listSessions({ machine, folder, app }, (m, argv) => this.#execArgv(m, argv));
  }

  async listDirs(/** @type {any} */ { machine = null, prefix = "" }) {
    // "~" must stay unquoted-expandable: quote only the rest.
    const q = prefix === "~" || prefix.startsWith("~/") ? `"$HOME"${prefix.length > 1 ? shellQuote(prefix.slice(1)) : ""}` : shellQuote(prefix);
    const lsLine = `ls -1dp -- ${q}* 2>/dev/null`;
    const [dirs, repos] = await Promise.all([
      this.#exec(machine, lsLine).catch(() => []),
      this.#exec(machine, 'find "$HOME/workspace" -maxdepth 2 -name .git 2>/dev/null').catch(() => []),
    ]);
    const recent = [], ofSecretary = secretarysIn(this.world.terminals.values(), this.world.secretarys);
    for (const t of this.world.terminals.values()) {
      if (t.life !== "live" || ofSecretary(t) || (machineOf(t.address) ?? null) !== (machine ?? null)) continue;
      const cwd = t.foreground?.cwd ?? t.cwd;
      if (cwd && !recent.includes(cwd)) recent.push(cwd);
    }
    for (const g of repos) {
      const d = g.replace(/\/\.git$/, "");
      if (!recent.includes(d)) recent.push(d);
    }
    return { dirs, recentFolders: recent };
  }


  /** The agent ("person") or office terminal ("shell") a dismiss may end, else it throws. */
  #endable(address) {
    const st = this.world.get();
    const roomOk = (r) => st.rooms.some((x) => x.id === r);
    const person = st.people.find((p) => p.address === address && roomOk(p.room));
    if (person) return { person };
    if (st.shells.some((s) => s.address === address && s.embedded && roomOk(s.room))) return { shell: true };
    throw new Error(t("不能结束 {address}", { address }));
  }

  async dismiss(address) {
    this.#endable(address);
    await this.terminals.end(address);
    return null;
  }

  /**
   * Before a dismiss: would it cut something short? -> { busy, what }. An agent is busy while working or waiting for an
   * approval; an office terminal while another program (what: its name) is in its foreground, read fresh from the core
   * (the world's copy may be minutes old). A terminal that can't be read counts as busy.
   */
  async dismissCheck(address) {
    const { person } = this.#endable(address);
    if (person) return { busy: person.state === "working" || person.state === "blocked", what: null };
    let r;
    try { r = await this.terminals.look(address); } catch { return { busy: true, what: null }; }
    const fg = r?.foreground, pid = r?.pid;
    if (!fg || pid == null) return { busy: true, what: null };
    return fg.pid === pid ? { busy: false, what: null } : { busy: true, what: fg.name || null };
  }
}
