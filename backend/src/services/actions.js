import { readFileSync } from "node:fs";
import crypto from "node:crypto";
import { shellQuote } from "../platform/shell.js";
import { t } from "../i18n.js";
import { CODEX_ARGV, listSessions, resumeArgv, RESUME_ID } from "./sessions.js";

const hex = (prefix) => prefix + crypto.randomBytes(16).toString("hex");
const machineOf = (address) => { const i = address.indexOf("/"); return i < 0 ? null : address.slice(0, i); };
// a machine's herdr-app document names its own terminals and spaces without the machine: Herdr can't find (or clean up) others
const bare = (id) => (id && id.includes("/") ? id.slice(id.indexOf("/") + 1) : id);
const AGENTS = { claude: ["claude"], codex: CODEX_ARGV, antigravity: ["agy"], kiro: ["kiro-cli", "chat"], opencode: ["opencode"] };
const MAX_TRIES = 5;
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
export const MAX_NAME = 60;
const firstTerminal = (node) => {
  if (!node) return null;
  if (node.content?.terminal) return node.content.terminal;
  for (const c of node.children ?? []) { const x = firstTerminal(c); if (x) return x; }
  return null;
};

/** User actions against the core. `core` is the rpc CoreClient. */
export class Actions {
  constructor({ core, world }) { this.core = core; this.world = world; }

  send(address, text) { return this.core.call("terminal.send", { terminal: address, text }); }
  interrupt(address) { return this.core.call("terminal.interrupt", { terminal: address }); }

  /** Throws on a resume id that is not a plain session id (it becomes part of an argv). */
  #checkResume(resume) {
    if (resume != null && resume !== "" && !RESUME_ID.test(String(resume))) throw new Error(t("无效的会话 id"));
  }

  async #run({ app, cwd, machine, space, tab, name, resume }) {
    const params = { cwd, labels: { "herdr.space": space, "herdr.tab": tab }, keep: true, no_parent: true };
    if (name) params.labels["herdr.display"] = name;
    if (app === "shell") params.labels["shinazabu.embedded"] = "1"; // an office terminal: desk + drawer
    if (app === "codex" && process.env.SHINAZABU_CODEX_SERVER !== "0") {
      params.argv = agentArgv(["sh", "-c", codexPane, "shinazabu-codex-pane", ...(resume ? ["resume", String(resume)] : [])], "codex");
    } else if (AGENTS[app]) params.argv = agentArgv((resume && resumeArgv(app, String(resume))) || AGENTS[app]);
    if (machine) params.on = machine;
    const r = await this.core.call("terminal.run", params);
    return r?.address ?? r?.terminal?.address;
  }

  /** A tab of its own in the room's space (a new tab in Herdr, never a split of the space's first tab). */
  async hire({ room, app = "shell", name, resume }) {
    this.#checkResume(resume);
    const machine = room.machine ?? null, space = bare(room.id), tab = hex("tb"), pane = hex("p");
    const address = await this.#run({ app, cwd: room.folder, machine, space, tab, name, resume });
    const entry = { id: tab, name: name ?? "", root: { type: "row", id: tab, children: [{ type: "block", id: pane, content: { terminal: bare(address) } }] } };
    await this.#writeOrEnd(machine, address, (value) => {
      const spaces = value?.spaces ?? [];
      if (!spaces.some((x) => x.id === space)) throw new Error(t("未知房间 {id}", { id: room.id }));
      return { ...(value ?? {}), spaces: spaces.map((x) => (x.id !== space ? x : { ...x, tabs: [...(x.tabs ?? []), entry] })) };
    });
    return { address };
  }

  /** The `hire` op: the room comes from the world by id (never from the client), and must be known and online. */
  hireRoom({ roomId, app = "shell", name, resume } = {}) {
    const room = this.world.get().rooms.find((r) => r.id === roomId);
    if (!room) return Promise.reject(new Error(t("未知房间 {id}", { id: roomId })));
    if (room.online === false) return Promise.reject(new Error(t("房间 {name} 的机器离线", { name: room.name || roomId })));
    return this.hire({ room, app, name, resume });
  }

  async newRoom({ machine = null, folder, name = "", app = "shell", resume }) {
    this.#checkResume(resume);
    const space = hex("sp"), tab = hex("tb"), pane = hex("p");
    const address = await this.#run({ app, cwd: folder, machine, space, tab, name, resume });
    const entry = { id: space, name, folder, tabs: [{ id: tab, name: "", root: { type: "row", id: tab, children: [{ type: "block", id: pane, content: { terminal: bare(address) } }] } }] };
    await this.#writeOrEnd(machine, address, (value) => ({ ...(value ?? {}), spaces: [...(value?.spaces ?? []), entry] }));
    return { address, room: machine ? `${machine}/${space}` : space };
  }

  /**
   * Write `edit(value)` into the machine's herdr-app document (retrying a version conflict). When it can't be written,
   * the terminal just started for it is ended and removed (no orphan Herdr would adopt elsewhere), and the error thrown.
   */
  async #writeOrEnd(machine, address, edit) {
    const on = machine ? { on: machine } : {};
    try {
      let lastErr;
      for (let i = 0; i < MAX_TRIES; i++) {
        const doc = await this.core.call("doc.get", { name: "herdr-app", ...on });
        const value = edit(doc?.value);
        try {
          await this.core.call("doc.set", { name: "herdr-app", ...on, value, version: doc?.version ?? 0 });
          return;
        } catch (e) {
          if (e?.kind !== "conflict") throw e;
          lastErr = e;
        }
      }
      throw lastErr;
    } catch (e) {
      await this.core.call("terminal.kill", { terminal: address }).catch(() => {});
      await this.core.call("terminal.rm", { terminal: address }).catch(() => {});
      throw e;
    }
  }

  /**
   * Close a space, as Herdr's space.close: end every terminal in it (core ends their dependent children), then take it
   * out of that machine's herdr-app document. Terminals go first: a labelled live terminal of a space the document no
   * longer has would come back as a new space. The room comes from the world by id (never from the client).
   */
  async closeRoom({ roomId } = {}) {
    const room = this.world.get().rooms.find((r) => r.id === roomId);
    if (!room) throw new Error(t("未知房间 {id}", { id: roomId }));
    if (room.online === false) throw new Error(t("房间 {name} 的机器离线", { name: room.name || roomId }));
    const machine = room.machine ?? null, space = bare(room.id), on = machine ? { on: machine } : {};
    const inSpace = [...this.world.terminals.values()].filter((t) => t.state === "live" && t.labels?.["herdr.space"] === space && machineOf(t.address) === machine);
    for (const t of inSpace) await this.core.call("terminal.kill", { terminal: t.address }).catch(() => {});
    let lastErr = null;
    for (let i = 0; i < MAX_TRIES; i++) {
      const doc = await this.core.call("doc.get", { name: "herdr-app", ...on });
      const spaces = doc?.value?.spaces ?? [];
      if (!spaces.some((x) => x.id === space)) return { closed: inSpace.length };
      const value = { ...(doc?.value ?? {}), spaces: spaces.filter((x) => x.id !== space) };
      try {
        await this.core.call("doc.set", { name: "herdr-app", ...on, value, version: doc?.version ?? 0 });
        return { closed: inSpace.length };
      } catch (e) {
        if (e?.kind !== "conflict") throw e;
        lastErr = e;
      }
    }
    throw lastErr ?? new Error(t("关闭空间失败"));
  }

  /**
   * Rename an agent: its herdr.display label (what the office shows first; "" removes it, so the name falls back to
   * its tab's, then its title). When the agent is its tab's first terminal, the tab in that machine's herdr-app
   * document gets the same name, as Herdr's tab.rename does, so Herdr shows it too. -> { name, tab }
   */
  async rename({ address, name } = {}) {
    const n = String(name ?? "").replace(/\s+/g, " ").trim();
    if (/[\u0000-\u001f\u007f]/.test(String(name ?? "").replace(/[\t\n\r]/g, " "))) throw new Error(t("名字只能是一行文字"));
    if (n.length > MAX_NAME) throw new Error(t("名字太长了（最多 {max} 个字符）", { max: MAX_NAME }));
    const term = this.world.terminals.get(String(address));
    if (!term || term.state !== "live") throw new Error(t("这个人已经离开了"));
    await this.core.call("terminal.label", { terminal: term.address, labels: { "herdr.display": n } });
    const tab = term.labels?.["herdr.tab"], space = term.labels?.["herdr.space"];
    if (!tab || !space) return { name: n, tab: false };
    const machine = machineOf(term.address), on = machine ? { on: machine } : {}, own = bare(term.address);
    // the tab name is a courtesy to Herdr: the label is already set, so a failed document write is not an error
    for (let i = 0; i < MAX_TRIES; i++) {
      try {
        const doc = await this.core.call("doc.get", { name: "herdr-app", ...on });
        const sp = (doc?.value?.spaces ?? []).find((x) => x.id === space);
        const tb = sp?.tabs?.find((x) => x.id === tab);
        if (!tb || firstTerminal(tb.root) !== own) return { name: n, tab: false };
        if ((tb.name ?? "") === n) return { name: n, tab: true };
        const value = {
          ...doc.value,
          spaces: doc.value.spaces.map((x) => (x !== sp ? x : { ...x, tabs: x.tabs.map((y) => (y !== tb ? y : { ...y, name: n })) })),
        };
        await this.core.call("doc.set", { name: "herdr-app", ...on, value, version: doc?.version ?? 0 });
        return { name: n, tab: true };
      } catch (e) {
        if (e?.kind !== "conflict") return { name: n, tab: false };
      }
    }
    return { name: n, tab: false };
  }

  async #execArgv(machine, argv) {
    const params = { argv, timeout: 10 };
    if (machine) params.on = machine;
    const r = await this.core.call("machine.exec", params, { timeoutMs: 15000 });
    return Buffer.from(r?.stdout ?? "", "base64").toString("utf8");
  }

  async #exec(machine, line) {
    return (await this.#execArgv(machine, ["sh", "-c", line])).split("\n").filter(Boolean);
  }

  /** The `list_sessions` op: ≤ 3 recent sessions of `app` in `folder` on `machine` that no live agent has open. */
  listSessions({ machine = null, folder, app } = {}) {
    return listSessions({ machine, folder, app }, (m, argv) => this.#execArgv(m, argv));
  }

  async listDirs({ machine = null, prefix = "" }) {
    // "~" must stay unquoted-expandable: quote only the rest.
    const q = prefix === "~" || prefix.startsWith("~/") ? `"$HOME"${prefix.length > 1 ? shellQuote(prefix.slice(1)) : ""}` : shellQuote(prefix);
    const lsLine = `ls -1dp -- ${q}* 2>/dev/null`;
    const [dirs, repos] = await Promise.all([
      this.#exec(machine, lsLine).catch(() => []),
      this.#exec(machine, 'find "$HOME/workspace" -maxdepth 2 -name .git 2>/dev/null').catch(() => []),
    ]);
    const recent = [];
    for (const t of this.world.terminals.values()) {
      if (t.state !== "live" || (machineOf(t.address) ?? null) !== (machine ?? null)) continue;
      const cwd = t.foreground?.cwd ?? t.cwd;
      if (cwd && !recent.includes(cwd)) recent.push(cwd);
    }
    for (const g of repos) {
      const d = g.replace(/\/\.git$/, "");
      if (!recent.includes(d)) recent.push(d);
    }
    return { dirs, recentFolders: recent };
  }


  /** End a live agent or an office terminal the world knows (never a plain shell or an unknown address). */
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
    await this.core.call("terminal.kill", { terminal: address });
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
    try { r = await this.core.call("terminal.get", { terminal: address }); } catch { return { busy: true, what: null }; }
    const fg = r?.foreground, pid = r?.pid;
    if (!fg || pid == null) return { busy: true, what: null };
    return fg.pid === pid ? { busy: false, what: null } : { busy: true, what: fg.name ?? null };
  }
}
