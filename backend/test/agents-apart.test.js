import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { World } from "../src/model/world.js";
import { Conversations } from "../src/services/conversation.js";
import { Leftovers } from "../src/services/leftover.js";
import { Inbox } from "../src/services/inbox.js";
import { approvalPlan } from "../src/screen/approve.js";
import { FakeTerminals } from "./fake-terminals.js";

// The two interfaces apart: states and asks from a source of their own (as agents' hooks would give them), over terminals
// that report nothing about agents.
class FakeAgents extends EventEmitter {
  states = new Map(); asks = new Map(); answered = [];
  set(address, status, ask = null) { this.states.set(address, status); this.asks.set(address, ask); this.emit("change", address); }
  status(terminal) { return this.states.get(terminal.address) ?? null; }
  async readAsk(address) { const x = this.asks.get(address); if (!x) throw new Error("no ask"); return structuredClone(x); }
  async answer(address, key) { this.answered.push([address, key]); }
}

async function setup() {
  const terminals = new FakeTerminals({ rooms: [{ id: "r1", machine: null, tabs: [["t1"], ["t2"]] }] }), agents = new FakeAgents();
  const world = new World({ agents });
  world.setMachines([]);
  world.setRooms(null, [...terminals.rooms.values()], 1);
  world.setTerminals(await terminals.list());
  terminals.on("terminal", (address, x) => world.setTerminal(address, x));
  const conversations = new Conversations({ terminals, world });
  return { terminals, agents, world, conversations, inbox: new Inbox({ agents, world, conversations }) };
}
const status = (state, turn = 1) => ({ app: "claude-code", state, since: 5, turn, subagents: 0 });

test("agents apart: an ask is shown and answered without the terminal's screen or keys", async () => {
  const { terminals, agents, world, inbox } = await setup();
  assert.deepEqual([world.get().people, world.get().shells.map((s) => s.address)], [[], ["t1", "t2"]]);
  const screen = "Do you want to proceed?\n❯ 1. Yes\n  2. No";
  agents.set("t1", status("blocked"), { screen, plan: { ...approvalPlan(screen), question: "Do you want to proceed?" } });
  await inbox.tick();
  const [entry] = world.get().inbox;
  assert.equal(world.get().people[0].state, "blocked");
  assert.deepEqual([entry.address, entry.readable, entry.question, entry.options.length], ["t1", true, "Do you want to proceed?", 2]);
  assert.deepEqual(await inbox.answer("t1", "yes", entry.askId), { ok: true, key: "1" });
  assert.deepEqual([agents.answered, terminals.keysSent], [[["t1", "1"]], []]);
});

test("agents apart: a finished turn is news until it is seen, by the agent's own count of turns", async () => {
  const { agents, world, conversations } = await setup();
  agents.set("t1", status("done", 3));
  assert.deepEqual([world.get().people[0].state, world.get().people[0].turn], ["done", 3]);
  await conversations.markSeen("t1");
  assert.equal(world.get().people[0].state, "idle");
  agents.set("t1", status("done", 4));
  assert.equal(world.get().people[0].state, "done");
});

test("agents apart: a shell whose agent is back by its own source is not made an office terminal", async () => {
  const { terminals, agents } = await setup(), due = [];
  const l = new Leftovers({ terminals, agents, timers: { setTimeout: (fn) => due.push(fn), clearTimeout() {} } });
  const leave = async (address) => {
    l.observe({ people: [{ address }], shells: [] });
    l.observe({ people: [], shells: [{ address, embedded: false }] });
    due.pop()(); await l.idle();
    return (await terminals.look(address)).marks.embedded === true;
  };
  agents.set("t1", status("working"));
  assert.deepEqual([await leave("t1"), await leave("t2")], [false, true]);
});
