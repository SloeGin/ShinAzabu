// For tests: the real herdr adapter over a stubbed core, so that a service's test still sees herdr's own requests.
import { World } from "../src/model/world.js";
import { roomsFrom } from "../src/model/rooms.js";
import { ScreenAgents } from "../src/services/screen-agents.js";
import { toRooms, toTerminal } from "../src/sources/herdr/records.js";
import { HerdrFeed } from "../src/sources/herdr/feed.js";
import { HerdrTerminals } from "../src/sources/herdr/terminals.js";

/** core: { call(method, params, opts) }; raw: Map of herdr's terminals by address, or world: what was fed to it; run(cmd, args, opts): the hc binary. */
export const overHerdr = (core, { world = null, raw = new Map(), ...more } = {}) =>
  new HerdrTerminals({ rpc: core, hc: "/bin/hc", feed: world ? feedOf(world) : Object.assign(new HerdrFeed(), { raw }), ...more });

/** A world whose agents are what herdr reports. */
export const newWorld = (options = {}) => new World({ agents: new ScreenAgents({ terminals: null }), ...options });

// Filling a world with herdr's own records, as main.js does through the adapter.
const feeds = new WeakMap();
const feedOf = (world) => { if (!feeds.has(world)) feeds.set(world, new HerdrFeed()); return feeds.get(world); };
export const feedRaw = (world, list) => { const f = feedOf(world); f.snapshot(list); world.setTerminals(f.list()); };
export const feedReread = (world, list) => { const f = feedOf(world), changed = f.reconcile(list); if (changed) world.setTerminals(f.list()); return changed; };
export const feedEvent = (world, e) => { const c = feedOf(world).event(e); if (c) world.setTerminal(c.address, c.terminal); };
export const feedDoc = (world, machine, doc, version) => world.setRooms(machine || null, toRooms(machine || "", doc), version);

/** roomsFrom, given herdr's documents and terminals. */
export const roomsFromRaw = ({ docs = {}, terminals = [], ...more }) => {
  const list = terminals.map(toTerminal);
  return roomsFrom({ records: Object.fromEntries(Object.entries(docs).map(([m, d]) => [m, toRooms(m, d)])), terminals: list, statuses: new Map(list.map((x) => [x.address, x.reported])), ...more });
};

const fail = (kind) => Object.assign(new Error(kind), { kind });

/** A core in memory, answering as herdr-core does. seed: { terminals: raw records, docs: { "": doc, vps: doc }, sendAnswer }. */
export function memoryCore({ terminals = [], docs = {}, machines = [], sendAnswer = null } = {}) {
  const c = { calls: [], raw: new Map(terminals.map((x) => [x.address, structuredClone(x)])), docs: structuredClone(docs), versions: {}, n: 0, onEvent() {} };
  const at = (p) => { const x = c.raw.get(p.terminal); if (!x) throw fail("not_found"); return x; };
  c.call = async (method, p = {}, opts) => {
    c.calls.push({ method, params: structuredClone(p), opts });
    const on = p.on ?? "", version = c.versions[on] ?? 1;
    switch (method) {
      case "terminal.list": return { terminals: structuredClone([...c.raw.values()].filter((x) => p.all || x.state === "live")) };
      case "terminal.get": return structuredClone(at(p));
      case "terminal.run": {
        const address = `${on ? `${on}/` : ""}n${++c.n}`;
        c.raw.set(address, { address, state: "live", labels: { ...p.labels }, argv: p.argv, cwd: p.cwd, status: null, parent: null });
        c.onEvent({ type: "created", terminal: address, data: structuredClone(c.raw.get(address)) });
        return { address };
      }
      case "terminal.label": Object.assign(at(p).labels, p.labels); return {};
      case "terminal.kill": at(p).state = "finished"; c.onEvent({ type: "finished", terminal: p.terminal, data: {} }); return {};
      case "terminal.rm": c.raw.delete(at(p).address); c.onEvent({ type: "removed", terminal: p.terminal, data: {} }); return {};
      case "terminal.send": at(p); return sendAnswer ?? { turn: 1 };
      case "machine.list": return { machines: structuredClone(machines) };
      case "doc.get": return { value: structuredClone(c.docs[on]), version };
      case "doc.set":
        if (p.version !== version) throw fail("conflict");
        c.docs[on] = structuredClone(p.value); c.versions[on] = version + 1;
        return { version: version + 1 };
      default: throw new Error(`no ${method}`);
    }
  };
  return c;
}
