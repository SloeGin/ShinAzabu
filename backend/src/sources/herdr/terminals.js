// @ts-check
// herdr-core as a Terminals (contracts/terminals.d.ts): the office's requests as herdr's RPC, labels, herdr-app documents
// and the hc program.
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import { t } from "../../i18n.js";
import { AttachStream } from "./attach.js";
import { CoreClient, findHc } from "./client.js";
import { HerdrFeed } from "./feed.js";
import { CoreLines } from "./lines.js";
import { bare, machineOf, NAME, qualify, SPACE, TAB, terminalsOf, toLabels, toRooms, toTerminal } from "./records.js";

/** @import { Machine, Marks, SendResult, Terminal } from "../../contracts/terminals.d.ts" */
/** line: a connection of its own, for what may take long (lines.js). @typedef {{ call(method: string, params?: object, opts?: { timeoutMs?: number, line?: string }): Promise<any>, stop?(): void }} Rpc */
/** @typedef {{ events: CoreClient, docs: CoreClient, local: CoreClient }} Clients */
/** @typedef {{ code: number, stdout: string, stderr: string, timedOut?: boolean }} RunResult */

const DOC = "herdr-app";
const MAX_TRIES = 5;
export const ADD_TIMEOUT_MS = 90000;
export const PUT_TIMEOUT_MS = 120000;
const SEND_MS = 90000;
const MACHINES_MS = 15000;
const REMOTE_DOCS_MS = 5000;
const REREAD_MS = [1200, 3000];

const deferred = () => {
  /** @type {() => void} */
  let resolve = () => {};
  const promise = new Promise((/** @type {(v?: any) => void} */ r) => { resolve = r; });
  return { promise, resolve };
};
const hex = (/** @type {string} */ prefix) => prefix + crypto.randomBytes(16).toString("hex");
const on = (/** @type {string | null | undefined} */ machine) => (machine ? { on: machine } : {});

/** @type {(cmd: string, args: string[], opts: { timeout: number }) => Promise<RunResult>} */
const defaultRun = (cmd, args, { timeout }) => new Promise((resolve) => {
  const child = execFile(cmd, args, { timeout, maxBuffer: 1 << 20, env: process.env }, (err, stdout, stderr) =>
    resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? ""), timedOut: !!err?.killed }));
  child.stdin?.end();                                   // no answers: a question fails the command instead of hanging
});

/** Where `hc put` says the file landed: JSON {path|dest|file} or the last non-empty output line. @param {string} stdout */
export function landedPath(stdout) {
  const s = String(stdout ?? "").trim();
  try { const o = JSON.parse(s); const p = o?.path ?? o?.dest ?? o?.file ?? o?.landed; if (typeof p === "string" && p) return p; } catch { /* plain text */ }
  return s.split("\n").map((l) => l.trim()).filter(Boolean).pop() ?? "";
}

/** A tab with one terminal in it, as Herdr writes it. */
const tabOf = (/** @type {string} */ id, /** @type {string} */ name, /** @type {string} */ address) =>
  ({ id, name, root: { type: "row", id, children: [{ type: "block", id: hex("p"), content: { terminal: bare(address) } }] } });

export class HerdrTerminals extends EventEmitter {
  #rpc; #hc; #feed; #openStream; #run; #clients; #timers; #log; #retryMs; #reconcileMs;
  #stopped = true;
  /** @type {any[]} */
  #ticks = [];
  /** @type {any[]} */
  #rereads = [];
  /** @type {Machine[]} */
  #machines = [];
  /** Machines whose document has been read. @type {Set<string>} */
  #docsRead = new Set();
  /** Machines whose document is being read. @type {Set<string>} */
  #polling = new Set();
  #resyncing = false;
  #has = { machines: deferred(), terminals: deferred(), rooms: deferred() };
  /** @type {Promise<void>} */
  ready = Promise.all([this.#has.machines.promise, this.#has.terminals.promise, this.#has.rooms.promise]).then(() => {});

  /** Over the real core. @param {{ hc?: string, env?: Record<string, string | undefined>, log?: (...a: any[]) => void }} [opts] */
  static connect({ env = process.env, hc = findHc(env), log } = {}) {
    const make = () => new CoreClient({ command: hc });
    const clients = { events: make(), docs: make(), local: make() };
    return new HerdrTerminals({
      rpc: new CoreLines({ main: clients.local, make }),   // a silent ssh machine holds back only its own requests
      hc, clients, log, retryMs: Number(env.SHINAZABU_RETRY_MS) || undefined, reconcileMs: Number(env.SHINAZABU_RECONCILE_MS) || undefined,
    });
  }

  /**
   * rpc: requests to the core; hc: the hc program; clients: the connections, which start() opens (tests of requests alone
   * need none); feed: herdr's own terminals.
   * @param {{ rpc: Rpc, hc: string, clients?: Clients, feed?: HerdrFeed, openStream?: () => AttachStream, run?: typeof defaultRun,
   *   timers?: any, log?: (...a: any[]) => void, retryMs?: number, reconcileMs?: number }} deps
   */
  constructor({ rpc, hc, clients, feed = new HerdrFeed(), timers = globalThis, log = () => {}, retryMs = 2000, reconcileMs = 10000, openStream = () => new AttachStream({ command: hc }), run = defaultRun }) {
    super();
    this.#rpc = rpc; this.#hc = hc; this.#clients = clients; this.#feed = feed; this.#openStream = openStream; this.#run = run;
    this.#timers = timers; this.#log = log; this.#retryMs = retryMs; this.#reconcileMs = reconcileMs;
    feed.onCleared = () => this.#rereadSoon();
  }

  // ---- the connections ----

  start() {
    if (!this.#clients || !this.#stopped) return;
    this.#stopped = false;
    const { events, docs, local } = this.#clients;
    events.on("snapshot", (list) => { this.#feed.snapshot(list); this.#tellAll(); this.#has.terminals.resolve(); });
    events.on("event", (e) => this.#onEvent(e));
    events.on("missed", () => this.#resync());
    docs.on("event", (e) => { if (e?.type === "doc" && (e.data?.name ?? DOC) === DOC) this.#readLocalDoc(); });
    docs.on("snapshot", () => this.#readLocalDoc());
    for (const [name, c] of /** @type {const} */ ([["events", events], ["docs", docs], ["rpc", local]])) {
      c.on("down", () => this.#log(`${name} connection down`));
      c.on("up", () => this.#log(`${name} connection up`));
    }
    this.#connect(events, docs, local);
    this.#ticks = [
      this.#timers.setInterval(this.#readMachines, MACHINES_MS),
      // corrects anything the event stream did not carry (a foreground's folder) or lost
      this.#timers.setInterval(this.#guard("reconcile", async () => { if (await this.#reread()) this.#log("reconcile: terminals corrected"); }), this.#reconcileMs),
      this.#timers.setInterval(() => { for (const m of this.#remotes()) this.#readRemoteDoc(m); }, REMOTE_DOCS_MS),
    ];
    for (const x of this.#ticks) x.unref?.();
  }

  stop() {
    this.#stopped = true;
    for (const x of this.#ticks) this.#timers.clearInterval(x);
    for (const x of this.#rereads) this.#timers.clearTimeout(x);
    this.#ticks = []; this.#rereads = [];
    for (const c of Object.values(this.#clients ?? {})) c.stop();
    this.#rpc.stop?.();
  }

  /** @param {CoreClient} events @param {CoreClient} docs @param {CoreClient} local */
  async #connect(events, docs, local) {
    await this.#attempt("rpc", local, () => this.#readMachines());
    await Promise.all([
      this.#attempt("events", events, () => events.subscribe({})),
      this.#attempt("docs", docs, () => docs.subscribe({ docs: [DOC] })),
    ]);
  }

  /** Once started, a client reconnects by itself. @param {string} name @param {CoreClient} client @param {() => any} after */
  async #attempt(name, client, after) {
    while (!this.#stopped) {
      try { await client.start(); await after(); return; } catch (/** @type {any} */ e) {
        this.#log(`${name}: core not reachable (${e?.message ?? e}); retrying`);
        client.stop();
        await new Promise((r) => this.#timers.setTimeout(r, this.#retryMs));
      }
    }
  }

  async #resync() {
    if (this.#resyncing || !this.#clients) return;
    this.#resyncing = true;
    const { events } = this.#clients;
    try { events.stop(); await this.#attempt("events resync", events, () => events.subscribe({})); } finally { this.#resyncing = false; }
  }

  /** One at a time: a call while it runs does nothing. @param {string} name @param {() => Promise<unknown>} fn */
  #guard(name, fn) {
    let busy = false;
    return () => {
      if (busy) return;
      busy = true;
      Promise.resolve().then(fn).catch((e) => this.#log(name, "failed:", e?.message ?? e)).finally(() => { busy = false; });
    };
  }

  /** @param {any} e */
  #onEvent(e) {
    try {
      const change = this.#feed.event(e);
      if (change) this.emit("terminal", change.address, change.terminal);
      if (e?.type === "created" || e?.type === "removed") this.#readRemoteDoc(machineOf(e.terminal));
    } catch (/** @type {any} */ err) { this.#log("event handling failed:", err?.message ?? err); }
  }
  #tellAll() { this.emit("terminals", this.#feed.list()); }

  async #reread() {
    const r = await this.#rpc.call("terminal.list", {});
    const changed = Array.isArray(r?.terminals) && this.#feed.reconcile(r.terminals);
    if (changed) this.#tellAll();
    return changed;
  }
  #rereadNow = this.#guard("reread", () => this.#reread());
  /** An agent's status cleared (its shell was in front for a moment, as when a turn ends): herdr may report it again without an event. */
  #rereadSoon() {
    if (this.#stopped || this.#rereads.length) return;
    this.#rereads = REREAD_MS.map((ms) => {
      const x = this.#timers.setTimeout(() => { this.#rereadNow(); this.#rereads = this.#rereads.filter((y) => y !== x); }, ms);
      x.unref?.();
      return x;
    });
  }

  #remotes() { return this.#machines.filter((m) => m.name && m.state === "connected").map((m) => m.name); }
  #readMachines = this.#guard("machine.list", async () => {
    this.#machines = (await this.#rpc.call("machine.list", {}))?.machines ?? [];
    this.emit("machines", this.#machines);
    this.#has.machines.resolve();
    await Promise.all(this.#remotes().filter((m) => !this.#docsRead.has(m)).map((m) => this.#readRemoteDoc(m)));
  });

  /** @param {string} machine "" for this one */
  async #readDoc(machine) {
    const d = await this.#rpc.call("doc.get", { name: DOC, ...on(machine) });
    this.#docsRead.add(machine);
    this.emit("rooms", machine || null, toRooms(machine, d?.value), d?.version ?? 0);
  }
  #readLocalDoc = this.#guard("local doc", async () => { await this.#readDoc(""); this.#has.rooms.resolve(); });
  /** @param {string} machine */
  async #readRemoteDoc(machine) {
    if (!machine || this.#polling.has(machine)) return;
    this.#polling.add(machine);
    try { await this.#readDoc(machine); } catch { /* offline: the last rooms stay */ } finally { this.#polling.delete(machine); }
  }

  // ---- one terminal ----

  /** @param {{ all?: boolean }} [opts] @returns {Promise<Terminal[]>} */
  async list({ all = false } = {}) {
    const r = await this.#rpc.call("terminal.list", all ? { all: true } : {});
    return (r?.terminals ?? []).map(toTerminal);
  }
  /** @param {string} address */
  async look(address) {
    const r = await this.#rpc.call("terminal.get", { terminal: address });
    return r ? toTerminal({ ...r, address }) : null;
  }
  /** @param {string} address @param {number} lines @returns {Promise<string>} */
  async read(address, lines) { return String((await this.#rpc.call("terminal.read", { terminal: address, lines }))?.text ?? ""); }
  /** herdr waits while the person has a draft in that terminal (until 60 s after their last key), then types it. @param {string} address @param {string} text @param {{ timeoutMs?: number }} [opts] @returns {Promise<SendResult>} */
  send(address, text, { timeoutMs = SEND_MS } = {}) { return this.#rpc.call("terminal.send", { terminal: address, text }, { timeoutMs, line: `send ${address}` }); }
  /** herdr types them after ~3 s of quiet there. @param {string} address @param {string[]} keys */
  async keys(address, keys) { await this.#rpc.call("terminal.keys", { terminal: address, keys }, { line: `keys ${address}` }); }
  /** @param {string} address */
  interrupt(address) { return this.#rpc.call("terminal.interrupt", { terminal: address }); }
  /** @param {string} address */
  async end(address) { await this.#rpc.call("terminal.kill", { terminal: address }); }
  /** @param {string} address */
  async remove(address) { await this.#rpc.call("terminal.rm", { terminal: address }); }
  /** @param {string} address @param {Marks} marks */
  async mark(address, marks) { await this.#rpc.call("terminal.label", { terminal: address, labels: toLabels(marks) }); }
  openStream() { return this.#openStream(); }

  // ---- starting one ----

  /** @param {{ argv?: string[], cwd?: string, labels: Record<string, string>, machine?: string | null, keep?: boolean }} opts @returns {Promise<string>} */
  async #start({ argv, cwd, labels, machine, keep }) {
    const r = await this.#rpc.call("terminal.run", { ...(argv ? { argv } : {}), ...(cwd != null ? { cwd } : {}), labels, ...(keep ? { keep: true } : {}), no_parent: true, ...on(machine) });
    return r?.address ?? r?.terminal?.address;
  }

  /** @param {{ argv?: string[], cwd?: string, marks?: Marks, keep?: boolean }} opts */
  async run({ argv, cwd, marks = {}, keep = false }) { return { address: await this.#start({ argv, cwd, keep, labels: toLabels(marks) }) }; }

  /** A new tab in Herdr, never a split of the space's first one. @param {string} room @param {{ argv?: string[], cwd: string, name?: string, marks?: Marks }} opts */
  async addToRoom(room, { argv, cwd, name = "", marks = {} }) {
    const machine = machineOf(room), space = bare(room), tab = hex("tb");
    const address = await this.#start({ argv, cwd, machine, keep: true, labels: { [SPACE]: space, [TAB]: tab, ...(name ? { [NAME]: name } : {}), ...toLabels(marks) } });
    await this.#placed(machine, address, (value) => {
      const spaces = value?.spaces ?? [];
      if (!spaces.some((x) => x.id === space)) throw new Error(t("未知房间 {id}", { id: room }));
      return { ...(value ?? {}), spaces: spaces.map((x) => (x.id !== space ? x : { ...x, tabs: [...(x.tabs ?? []), tabOf(tab, name, address)] })) };
    });
    return { address };
  }

  /** @param {{ machine: string | null, folder: string, name: string, argv?: string[], terminalName?: string, marks?: Marks }} opts */
  async createRoom({ machine, folder, name, argv, terminalName = "", marks = {} }) {
    const space = hex("sp"), tab = hex("tb");
    const address = await this.#start({ argv, cwd: folder, machine, keep: true, labels: { [SPACE]: space, [TAB]: tab, ...(terminalName ? { [NAME]: terminalName } : {}), ...toLabels(marks) } });
    await this.#placed(machine, address, (value) => ({ ...(value ?? {}), spaces: [...(value?.spaces ?? []), { id: space, name, folder, tabs: [tabOf(tab, "", address)] }] }));
    return { address, room: qualify(machine, space) };
  }

  /**
   * Puts a terminal just started into its machine's document. When that can't be written, the terminal is ended and
   * removed (no orphan Herdr would adopt elsewhere), and the error thrown.
   * @param {string | null} machine @param {string} address @param {(value: any) => any} edit
   */
  async #placed(machine, address, edit) {
    try { await this.#edit(machine, edit); } catch (e) {
      await this.end(address).catch(() => {});
      await this.remove(address).catch(() => {});
      throw e;
    }
  }

  /** Writes edit(value) into a machine's herdr-app document, again when it changed meanwhile. edit → null: nothing to write. @param {string | null} machine @param {(value: any) => any} edit */
  async #edit(machine, edit) {
    let last;
    for (let i = 0; i < MAX_TRIES; i++) {
      const doc = await this.#rpc.call("doc.get", { name: DOC, ...on(machine) });
      const value = edit(doc?.value);
      if (value == null) return;
      try { await this.#rpc.call("doc.set", { name: DOC, ...on(machine), value, version: doc?.version ?? 0 }); return; } catch (/** @type {any} */ e) {
        if (e?.kind !== "conflict") throw e;
        last = e;
      }
    }
    throw last;
  }

  // ---- rooms ----

  /**
   * As Herdr's space.close: end every terminal in it (core ends their dependent children), then take it out of that
   * machine's document. Terminals go first: a labelled live terminal of a space the document no longer has would come
   * back as a new space.
   * @param {string} room
   */
  async closeRoom(room) {
    const mine = this.#feed.list().filter((x) => x.life === "live" && x.room === room), space = bare(room);
    for (const x of mine) await this.end(x.address).catch(() => {});
    await this.#edit(machineOf(room), (value) => {
      const spaces = value?.spaces ?? [];
      return spaces.some((x) => x.id === space) ? { ...value, spaces: spaces.filter((x) => x.id !== space) } : null;
    });
    return { closed: mine.length };
  }

  /**
   * The label is what the office shows first ("" removes it). When the terminal is its tab's first one, the tab gets the
   * same name, as Herdr's tab.rename does, so Herdr shows it too.
   * @param {string} address @param {string} name
   */
  async rename(address, name) {
    await this.#rpc.call("terminal.label", { terminal: address, labels: { [NAME]: name } });
    const labels = this.#feed.raw.get(address)?.labels, tab = labels?.[TAB], space = labels?.[SPACE];
    if (!tab || !space) return { tab: false };
    let named = false;
    // a courtesy to Herdr: the label is already set, so a failed document write is not an error
    try {
      await this.#edit(machineOf(address), (value) => {
        const sp = (value?.spaces ?? []).find((x) => x.id === space), tb = sp?.tabs?.find((x) => x.id === tab);
        named = !!tb && terminalsOf(tb.root)[0] === bare(address);
        if (!named || (tb.name ?? "") === name) return null;
        return { ...value, spaces: value.spaces.map((x) => (x !== sp ? x : { ...x, tabs: x.tabs.map((y) => (y !== tb ? y : { ...y, name })) })) };
      });
    } catch { named = false; }
    return { tab: named };
  }

  // ---- machines ----

  /** @param {string | null} machine @param {string[]} argv @param {{ timeoutS?: number, waitMs?: number, line?: string }} [opts] */
  async exec(machine, argv, { timeoutS, waitMs, line = "exec" } = {}) {
    const r = await this.#rpc.call("machine.exec", { argv, ...on(machine), ...(timeoutS != null ? { timeout: timeoutS } : {}) }, { ...(waitMs != null ? { timeoutMs: waitMs } : {}), line });
    return { code: r?.code ?? null, stdout: Buffer.from(r?.stdout ?? "", "base64").toString("utf8") };
  }

  /** @param {string} address @param {string} localPath */
  async putFile(address, localPath) {
    const r = await this.#run(this.#hc, ["put", "--json", address, localPath], { timeout: PUT_TIMEOUT_MS });
    const landed = r.code === 0 ? landedPath(r.stdout) : "";
    if (!landed) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() ?? "");
    return landed;
  }

  /**
   * As Herdr's Add machine does, but with no terminal: a machine that needs a password, a new host key or herdr-core
   * installed fails at once instead of waiting for an answer, and the error says what to run in the person's own terminal.
   * @param {{ target: string, name: string | null }} opts
   */
  async addMachine({ target, name }) {
    const r = await this.#run(this.#hc, ["machine", "add", "--json", ...(name ? ["--name", name] : []), target], { timeout: ADD_TIMEOUT_MS });
    if (r.code === 0) {
      if (!this.#stopped) this.#readMachines();
      /** @type {any} */
      let out = null; try { out = JSON.parse(r.stdout); } catch { /* plain output */ }
      return { name: out?.name ?? out?.machine?.name ?? name ?? target };
    }
    const why = (r.stderr || r.stdout).trim().split("\n").filter(Boolean).slice(-3).join(" ").slice(0, 400);
    const command = `hc machine add ${name ? `--name ${name} ` : ""}${target}`;
    throw Object.assign(new Error(t("{head}{why}。如果要输密码、确认主机指纹或安装 herdr-core，请在自己的终端里运行：{cmd}",
      { head: t(r.timedOut ? "等了太久没加好" : "没加好"), why: why ? t("：{why}", { why }) : "", cmd: command })), { command });
  }

  /** @param {string} machine @returns {Promise<string>} */
  async sshTarget(machine) {
    const r = await this.#rpc.call("machine.list", {});
    const m = (r?.machines ?? []).find((/** @type {any} */ x) => x.name === machine);
    if (!m) throw new Error(t("未知机器 {machine}", { machine }));
    if (m.via) throw new Error(t("不支持通过跳板机 (via {via}) 连接的机器 {machine}", { via: m.via, machine }));
    if (!m.target) throw new Error(t("{machine} 不是 ssh 机器", { machine }));
    return m.target;
  }
}
