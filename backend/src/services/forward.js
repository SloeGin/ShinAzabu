// @ts-check
import net from "node:net";
import { REMOTE_SCAN, parseScan, forwardHost, splitPorts, localStart, forwardsFrom, toKill } from "../forward/logic.js";
import { t } from "../i18n.js";

const SCAN_TIMEOUT_S = 10;
const SCAN_FAILS = 3;       // failed scans in a row before a machine's last port list gives way to "cannot scan"

function listenFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

/**
 * Port forwarding: scans ssh machines for listening ports, runs `ssh -N -L` as local terminals marked
 * as forwards, and owns their lifetime. `notify({level,title,body})` emits toasts.
 */
export class Forwards {
  /** @param {{ terminals: import("../contracts/terminals.d.ts").Terminals, world: import("../model/world.js").World, boot: string, platform?: string, notify?: (n: any) => void, freePort?: (port: number) => Promise<any>, passive?: boolean, log?: (...a: any[]) => void }} deps */
  constructor({ terminals, world, boot, platform, notify = () => {}, freePort = listenFree, passive = false, log = () => {} }) {
    this.terminals = terminals; this.world = world; this.boot = boot; this.platform = platform;
    this.passive = passive; // another instance may own these forwards: scan and publish, never kill
    this.notify = notify; this.freePort = freePort; this.log = log;
    this.shown = null;
    this.scans = {};        // machine -> {ok, home, ports, error?}
    this.fails = {};        // machine -> failed scans in a row
    this.missing = {};      // forward address -> consecutive scans without its remote port
    this.known = new Map(); // live forward address -> forward, to notice ssh dying
    this.stopping = new Set();
    this.running = null;
    this.targets = null;
  }

  setShown(roomId) { this.shown = roomId ?? null; }

  #forwards() { return forwardsFrom([...this.world.terminals.values()]); }
  #room(id) { return this.world.get().rooms.find((r) => r.id === id) ?? null; }

  async #scan(machine) {
    let entry;
    try {
      const r = await this.terminals.exec(machine, ["sh", "-c", REMOTE_SCAN], { timeoutS: SCAN_TIMEOUT_S });
      if (r.code !== 0) throw new Error(`scan exited with ${r.code}`);
      entry = { ok: true, ...parseScan(r.stdout) };
    } catch (/** @type {any} */ e) {
      entry = { ok: false, error: String(e?.message ?? e), home: "", ports: [] };
    }
    if (entry.ok) this.fails[machine] = 0;
    else {
      const n = this.fails[machine] = (this.fails[machine] ?? 0) + 1;
      if (n === 1 || n === SCAN_FAILS) this.log(`ports: scan of ${machine} failed (${n} in a row): ${entry.error}`);
      // one slow answer or a short drop: the last list stays; the caller still sees that this scan failed
      if (n < SCAN_FAILS && this.scans[machine]?.ok) return entry;
    }
    this.scans[machine] = entry;
    return entry;
  }

  tick() {
    if (this.running) return this.running;
    this.running = this.#tick().finally(() => { this.running = null; });
    return this.running;
  }

  async #tick() {
    const forwards = this.#forwards();
    const want = new Set(forwards.filter((f) => f.live && f.machine).map((f) => f.machine));
    const shownMachine = this.shown ? this.#room(this.shown)?.machine : null;
    if (shownMachine) want.add(shownMachine);
    const results = await Promise.all([...want].map(async (m) => [m, await this.#scan(m)]));
    for (const [m, r] of results) {
      if (!r.ok) continue; // unreachable machine: never count its ports as missing
      const open = new Set(r.ports.map((p) => p.port));
      for (const f of forwards) if (f.machine === m && f.live) this.missing[f.address] = open.has(f.port) ? 0 : (this.missing[f.address] ?? 0) + 1;
    }
    if (!this.passive) await this.#reap();
    this.#publish();
  }

  async #reap() {
    const w = this.world.get();
    const forwards = this.#forwards();
    const ready = new Set(w.machines.filter((m) => m.name && m.state === "connected" && this.world.roomsArrived(m.name)).map((m) => m.name));
    const kills = toKill({ forwards, spaceIds: new Set(w.rooms.map((r) => r.id)), readyMachines: ready, boot: this.boot, missing: this.missing });
    for (const k of kills) {
      const f = forwards.find((x) => x.address === k.address);
      await this.stop(k.address);
      if (f && k.reason === "remote") this.notify({ level: "info", title: t("转发已停止 · {port}", { port: f.port }), body: t("{machine} 上的 {port} 端口不再监听", { machine: f.machine, port: f.port }) });
    }
    const live = new Map(this.#forwards().filter((f) => f.live && !this.stopping.has(f.address)).map((f) => [f.address, f]));
    // ssh that ended on its own (failed to bind, connection lost)
    for (const [addr, f] of this.known) {
      if (live.has(addr) || this.stopping.has(addr)) continue;
      let why = "";
      try {
        why = (await this.terminals.read(addr, 3)).trim().split("\n").filter(Boolean).pop() ?? "";
      } catch {}
      this.notify({ level: "warning", title: t("转发已断开 · {port}", { port: f.port }), body: why || `localhost:${f.local} → ${f.machine}:${f.port}` });
      await this.stop(addr);
    }
    // finished forwards nobody was tracking: clean up
    for (const f of this.#forwards()) if (!f.live && !live.has(f.address) && !this.stopping.has(f.address)) await this.stop(f.address);
    this.known = live;
    const addrs = new Set(this.#forwards().map((f) => f.address));
    for (const a of this.stopping) if (!addrs.has(a)) this.stopping.delete(a);
    for (const a of Object.keys(this.missing)) if (!addrs.has(a)) delete this.missing[a];
  }

  /**
   * { mine, other, ok, scanned } for a room, from the latest scan of its machine (scanned: false before its first scan,
   * so the panel says "scanning" rather than "cannot scan"). A port is the space's when its process runs
   * under the space's folder or an agent's folder in it. Plain shells don't count (one parked in ~/workspace would claim
   * every project), nor does a folder that holds another space's folder (it is a parent of several projects).
   */
  ports(roomId) {
    const room = this.#room(roomId);
    const scan = room?.machine ? this.scans[room.machine] : null;
    if (!scan?.ok) return { mine: [], other: [], ok: false, scanned: !!scan };
    const w = this.world.get();
    const dirs = [room.folder];
    for (const p of w.people) {
      if (p.room !== room.id) continue;
      const t = this.world.terminals.get(p.address);
      dirs.push(t?.foreground?.cwd ?? t?.cwd);
    }
    const others = w.rooms.filter((r) => r.machine === room.machine && r.id !== room.id).map((r) => (r.folder || "").replace(/\/+$/, "")).filter(Boolean);
    const narrow = dirs.filter(Boolean).map((d) => d.replace(/\/+$/, "")).filter((d) => !others.some((o) => o !== d && o.startsWith(d + "/")));
    return { ...splitPorts(scan.ports, narrow, scan.home), ok: true, scanned: true };
  }

  #publish() {
    const out = {};
    for (const r of this.world.get().rooms) {
      if (!r.machine) continue;
      out[r.id] = { ...this.ports(r.id), forwards: this.#forwards().filter((f) => f.live && f.space === r.id).map((f) => ({ address: f.address, port: f.port, local: f.local })) };
    }
    this.world.setForwards(out);
  }

  async start(roomId, port) {
    const room = this.#room(roomId);
    if (!room?.machine) throw new Error(t("这个房间在本机，不需要转发"));
    const target = await this.terminals.sshTarget(room.machine);
    const p = (this.scans[room.machine]?.ports ?? []).find((x) => x.port === port);
    const host = p ? forwardHost(p.addr) : "127.0.0.1";
    const used = new Set(this.#forwards().filter((f) => f.live).map((f) => f.local));
    const first = localStart(port);
    let local = first;
    while (used.has(local) || !(await this.freePort(local))) {
      local++;
      if (local > first + 50) throw new Error(t("本机没有空闲端口 ({a}–{b})", { a: first, b: first + 50 }));
    }
    const { address } = await this.terminals.run({
      argv: ["ssh", "-N", "-o", "ExitOnForwardFailure=yes", "-o", "BatchMode=yes", "-o", "ServerAliveInterval=30", "-o", "ServerAliveCountMax=3",
        "-L", `127.0.0.1:${local}:${host}:${port}`, target],
      marks: { forward: { room: roomId, machine: room.machine, port, local, boot: this.boot } },
    });
    return { address, local };
  }

  async stop(address) {
    this.stopping.add(address);
    this.known.delete(address);
    await this.terminals.end(address).catch(() => {});
    await this.terminals.remove(address).catch(() => {});
    delete this.missing[address];
  }

  /** On exit: every forward of this run stops. */
  async stopAll() {
    if (this.passive) return;
    await Promise.all(this.#forwards().filter((f) => f.boot === this.boot).map((f) => this.stop(f.address)));
  }
}
