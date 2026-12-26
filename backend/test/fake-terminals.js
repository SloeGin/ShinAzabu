// A Terminals in memory (src/contracts/terminals.d.ts), without herdr's records, labels or documents.
import { EventEmitter } from "node:events";

const fail = (kind, more = {}) => Object.assign(new Error(kind), { kind, ...more });
export const terminal = (address, more = {}) => ({ address, life: "live", turn: 0, reported: null, title: "", name: "", cwd: null, pid: 1, foreground: null, argv: null,
  createdAt: null, parent: null, room: null, tab: null, marks: {}, ...more });

class FakeStream extends EventEmitter {
  async open() { this.emit("data", Buffer.from("$ ")); return {}; }
  write() {} resize() {} focus() {} credit() {}
  close() { this.emit("end", { reason: "detached" }); }
}

export class FakeTerminals extends EventEmitter {
  /** rooms: [{ id, machine, tabs: [[address, …], …] }] */
  constructor({ rooms = [], gone = [], refuse = false, down = false, unlisted = null } = {}) {
    super();
    Object.assign(this, { refuse, down, unlisted, n: 0, keysSent: [], sent: [] });
    this.ready = new Promise((r) => { this.isReady = r; });
    this.all = new Map(gone.map((a) => [a, terminal(a, { life: "finished" })]));
    this.rooms = new Map();
    for (const { id, machine, tabs } of rooms) {
      this.rooms.set(id, { id, machine, name: id, folder: "/w", tabs: tabs.map((list, i) => ({ id: `${id}-tab${i}`, name: "", terminals: list })) });
      for (const tab of this.rooms.get(id).tabs) for (const a of tab.terminals) this.all.set(a, terminal(a, { room: id, tab: tab.id }));
    }
  }
  start() {
    const names = [...new Set([...this.rooms.values()].map((r) => r.machine).filter(Boolean)), ...(this.unlisted ? [this.unlisted] : [])];
    this.emit("machines", names.map((name) => ({ name, state: "connected" })));
    this.emit("terminals", structuredClone([...this.all.values()]));
    for (const m of [null, ...names]) this.emit("rooms", m, m && m === this.unlisted ? null : structuredClone([...this.rooms.values()].filter((r) => r.machine === m)), 1);
    this.isReady();
  }
  stop() {}
  #at(address) { if (this.down) throw fail("down", { unsent: true }); const x = this.all.get(address); if (!x) throw fail("not_found"); return x; }
  #tell(address) { const x = this.all.get(address); this.emit("terminal", address, x ? structuredClone(x) : null); }
  #new(machine, more) { const address = `${machine ? `${machine}/` : ""}n${++this.n}`; this.all.set(address, terminal(address, more)); this.#tell(address); return address; }
  async list({ all = false } = {}) { return structuredClone([...this.all.values()].filter((x) => all || x.life === "live")); }
  async look(address) { return structuredClone(this.#at(address)); }
  async read(address) { this.#at(address); return ""; }
  async send(address, text) { this.#at(address); this.sent.push([address, text]); return this.refuse ? { ok: false, reason: "draft" } : { turn: 1 }; }
  async keys(address, keys) { this.#at(address); this.keysSent.push([address, keys]); }
  async interrupt(address) { this.#at(address); }
  async end(address) { this.#at(address).life = "finished"; this.#tell(address); }
  async remove(address) { this.#at(address); this.all.delete(address); this.#tell(address); }
  async mark(address, marks) { Object.assign(this.#at(address).marks, marks); this.#tell(address); }
  openStream() { return new FakeStream(); }
  async run({ argv = null, cwd = null, marks = {} }) { return { address: this.#new(null, { argv, cwd, marks }) }; }
  async addToRoom(id, { argv = null, cwd, name = "", marks = {} }) {
    const room = this.rooms.get(id);
    if (!room) throw fail("not_found");
    const tab = `${id}-tab${room.tabs.length}`, address = this.#new(room.machine, { argv, cwd, name, marks, room: id, tab });
    room.tabs.push({ id: tab, name, terminals: [address] });
    return { address };
  }
  async createRoom({ machine, folder, name, terminalName = "", ...more }) {
    const id = `${machine ? `${machine}/` : ""}made${++this.n}`;
    this.rooms.set(id, { id, machine, name, folder, tabs: [] });
    return { ...await this.addToRoom(id, { cwd: folder, name: terminalName, ...more }), room: id };
  }
  async closeRoom(id) {
    const mine = [...this.all.values()].filter((x) => x.room === id && x.life === "live");
    for (const x of mine) await this.end(x.address);
    this.rooms.delete(id);
    return { closed: mine.length };
  }
  async rename(address, name) {
    const x = this.#at(address), tab = this.rooms.get(x.room)?.tabs.find((t) => t.terminals[0] === address);
    x.name = name; if (tab) tab.name = name;
    this.#tell(address);
    return { tab: !!tab };
  }
  async exec() { return { code: 1, stdout: "" }; }
  async putFile(_address, path) { return path; }
  async addMachine({ target, name }) { return { name: name ?? target }; }
  async sshTarget(machine) { return machine; }
}
