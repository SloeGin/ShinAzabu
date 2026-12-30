// What agents ask through the hub, as the office's people have it. The hub itself is tested in hub/.
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { FakeTerminals } from "./fake-terminals.js";
import { ScreenAgents } from "../src/services/screen-agents.js";
import { TerminalPeople } from "../src/sources/herdr/people.js";
import { HubAgents, HubAsks } from "../src/services/hub-asks.js";
import { Inbox } from "../src/services/inbox.js";
import { World } from "../src/model/world.js";

const ASK = (id, more = {}) => ({ id, kind: "approval", app: "claude-code", origin: { terminal: "a", pid: 50, cwd: "/w", session: "s" }, runs: [{ label: "command", text: `run ${id}` }], says: "", more: [], rules: [],
  cut: false, choices: ["allow", "deny"], questions: [], until: 9e15, ...more });
class Client extends EventEmitter {
  taken = []; take(id) { this.taken.push(id); } released = []; confirmed = []; answers = []; result = { ok: true };
  release(id) { this.released.push(id); } confirm(id) { this.confirmed.push(id); }
  async answer(id, a) { this.answers.push([id, a]); return this.result; }
}
const settle = () => new Promise((r) => setTimeout(r, 40));
async function setup() {
  const terminals = new FakeTerminals({ rooms: [{ id: "r", machine: null, tabs: [["a", "b"]] }] }), clock = { t: 1000 };
  let screen = 0;
  terminals.read = async () => { screen++; return "Do you want to proceed?\n❯ 1. Yes\n  2. No\n"; };
  const put = (address, state, pid) => { Object.assign(terminals.all.get(address), { foreground: { pid, name: "claude", cwd: "/w" }, reported: state && { app: "claude-code", state, since: 5, turn: 1, subagents: 0 } }); terminals.emit("terminal", address, structuredClone(terminals.all.get(address))); };
  const client = new Client(), folk = new TerminalPeople({ terminals }), hub = new HubAsks({ client, people: folk, now: () => clock.t });
  const agents = new HubAgents({ inner: new ScreenAgents({ terminals }), hub }), world = new World({ agents });
  const inbox = new Inbox({ agents, world, hub, conversations: { markSeen: async () => {} }, now: () => clock.t });
  for (const e of ["terminals", "terminal"]) terminals.on(e, (...a) => { folk.terminal(...a); if (e === "terminal" && !a[1]) hub.gone(a[0]); world[e === "terminal" ? "setTerminal" : "setTerminals"](...a); });
  terminals.on("rooms", (...a) => world.setRooms(...a)); terminals.on("machines", (m) => world.setMachines(m));
  terminals.start(); put("a", "working", 50); put("b", "working", 60);
  const tick = async () => { await settle(); await inbox.tick(); return world.inbox; };
  const state = (address) => world.get().people.find((p) => p.address === address)?.state;
  return { terminals, client, hub, inbox, world, clock, put, tick, state, screens: () => screen };
}

test("an ask makes its person blocked, is shown whole, and gives the state back", async () => {
  const { client, tick, state, screens } = await setup();
  client.emit("asks", [ASK("1"), ASK("2")]);
  const [e, ...rest] = await tick();
  assert.equal(rest.length, 0);
  assert.deepEqual([e.address, e.kind, e.askId, e.readable, e.waiting, e.ask.id, e.question, e.options], ["a", "ask", "1", true, 2, "1", "run 1", []]);
  assert.deepEqual(e.open, [{ id: "1", question: false }, { id: "2", question: false }], "those behind it are held as well");
  assert.equal(state("a"), "blocked"); assert.equal(state("b"), "working"); assert.equal(screens(), 0, "the screen is not read");
  client.emit("asks", [ASK("2")]);
  assert.equal((await tick())[0].askId, "2");
  client.emit("asks", []);
  assert.deepEqual(await tick(), []); assert.equal(state("a"), "working");
});

test("only the program in the front of the terminal is the person", async () => {
  const { client, terminals, tick } = await setup();
  client.emit("asks", [ASK("1", { origin: { terminal: "a", pid: 51 } }), ASK("2", { origin: { terminal: null, pid: 50 } }), ASK("3", { origin: { terminal: "zz", pid: 50 } }), ASK("4", { origin: { terminal: "a", pid: null } })]);
  assert.deepEqual(await tick(), []);
  assert.deepEqual(client.released.sort(), ["1", "2", "3", "4"]);
  // the list is a little behind: the terminal is looked at again before an ask is let go
  terminals.all.get("a").foreground.pid = 77;
  client.emit("asks", [ASK("5", { origin: { terminal: "a", pid: 77 } }), ASK("6", { app: "codex", origin: { terminal: "b", pid: null } })]);
  assert.deepEqual((await tick()).map((e) => [e.address, e.askId]).sort(), [["a", "5"], ["b", "6"]]);
  assert.equal(client.released.length, 4);
});

test("an answer goes to the ask that was shown, of the person it was shown for", async () => {
  const { client, hub, tick, put, clock, screens } = await setup();
  client.emit("asks", [ASK("1")]); await tick(); put("a", "blocked", 50);
  assert.deepEqual(await hub.answer({ address: "b", id: "1", answer: { choice: "allow" } }), { ok: false, reason: "gone" });
  assert.deepEqual(await hub.answer({ address: "a", id: "9", answer: { choice: "allow" } }), { ok: false, reason: "gone" });
  assert.deepEqual(client.answers, []);
  assert.deepEqual(await hub.answer({ address: "a", id: "1", answer: { choice: "allow" } }), { ok: true });
  client.emit("asks", []);
  assert.deepEqual(await tick(), [], "its dialog may stand on the screen a moment longer"); assert.equal(screens(), 0);
  clock.t += 25_000; assert.equal((await tick())[0].askId.includes("proceed"), true, "still blocked: something else is asked");
  client.emit("asks", [ASK("3")]); await tick(); client.result = { ok: false, reason: "undelivered" };
  assert.deepEqual(await hub.answer({ address: "a", id: "3", answer: { choice: "allow" } }), client.result);
});

test("shown, and let go: only asks of the office's people", async () => {
  const { client, hub, tick, put, screens } = await setup();
  client.emit("asks", [ASK("1")]); await tick();
  hub.shown(["1", "nope", 5]); assert.deepEqual(client.confirmed, ["1"]);
  hub.release({ address: "b", id: "1" }); assert.deepEqual(client.released, []);
  hub.release({ address: "a", id: "1" }); assert.deepEqual(client.released, ["1"]);
  put("a", "blocked", 50); client.emit("asks", []);
  const [e] = await tick(); assert.equal(e.ask, undefined); assert.equal(e.readable, true); assert.ok(screens() > 0, "read from the screen again");
});

test("answered in the terminal: the core says so, and the ask goes, but not for a moment between two", async () => {
  const { client, tick, put, clock, state } = await setup();
  client.emit("asks", [ASK("1")]); await tick(); put("a", "working", 50); clock.t += 5000; await tick();
  assert.deepEqual(client.released, [], "the core has not seen the dialog yet");
  put("a", "blocked", 50); await tick(); put("a", "working", 50); clock.t += 1000; await tick(); put("a", "blocked", 50); clock.t += 5000; await tick();
  assert.deepEqual(client.released, []);
  put("a", "working", 50); await tick(); clock.t += 2500; await tick(); assert.deepEqual(client.released, ["1"]);
  client.emit("asks", []); await tick(); assert.equal(state("a"), "working");
});
const Q = (id, more = {}) => ASK(id, { kind: "question", runs: [], choices: [], questions: [{ header: "H", question: "Which?", options: [{ label: "A", description: "" }], multi: false, freeText: true }], ...more });
test("a held question does not show in the terminal: what the core sees there does not end it", async () => {
  const { client, tick, put, clock } = await setup();
  client.emit("asks", [Q("1")]); await tick(); put("a", "blocked", 50); await tick(); put("a", "working", 50); await tick(); clock.t += 9000;
  assert.equal((await tick())[0].askId, "1"); assert.deepEqual(client.released, []);
});
test("a question given to the terminal is still shown, until it is answered there", async () => {
  const { client, hub, tick, put, clock, state, screens } = await setup();
  client.emit("asks", [Q("1")]); await tick(); hub.release({ address: "a", id: "1" }); client.emit("asks", []);
  let [e] = await tick(); assert.deepEqual([e.terminal, e.readable, e.askId, e.ask.id, e.open], [true, false, null, "1", undefined]); assert.equal(state("a"), "blocked");
  put("a", "blocked", 50); clock.t += 60_000; [e] = await tick(); assert.equal(e.terminal, true); assert.equal(screens(), 0);
  put("a", "working", 50); await tick(); clock.t += 2500; assert.deepEqual(await tick(), []); assert.equal(state("a"), "working");
  // never seen there: it is not shown for ever
  client.emit("asks", [Q("2")]); await tick(); hub.release({ address: "a", id: "2" }); client.emit("asks", []); assert.equal((await tick())[0].terminal, true);
  clock.t += 11_000; assert.deepEqual(await tick(), []);
  // its time ran out: the hub gives it to the terminal as well; the next ask takes its place
  client.emit("asks", [Q("3", { until: clock.t + 5000 })]); await tick(); clock.t += 5000; client.emit("asks", []); assert.equal((await tick())[0].terminal, true);
  client.emit("asks", [ASK("4")]); assert.equal((await tick())[0].askId, "4"); client.emit("asks", []); assert.deepEqual(await tick(), []);
  // answered here, or gone: nothing waits in the terminal
  client.emit("asks", [Q("5")]); await tick(); client.emit("asks", []); assert.deepEqual(await tick(), []);
});
const AT = (a, at) => ({ ...a, at });
test("what the remote is asked is shown as that, approvals and questions, until it is over or moved here", async () => {
  for (const make of [ASK, Q]) {
    const { client, hub, tick, state, screens, put } = await setup(); client.emit("asks", [AT(make("1"), "remote")]); let [e] = await tick(); assert.deepEqual([e.remote, e.readable, e.askId, e.ask.id, e.open], [true, false, null, "1", undefined]); assert.equal(state("a"), "blocked");
    hub.shown(["1"]); hub.here({ address: "b" }); assert.deepEqual(client.taken, []); hub.here({ address: "a" }); assert.deepEqual(client.taken, ["1"]); assert.equal((await tick())[0].remote, true, "the hub moves it, not we");
    client.emit("asks", [AT(make("1"), "office")]); [e] = await tick(); assert.deepEqual([e.remote, e.askId, e.readable], [undefined, "1", true]); client.emit("asks", [AT(make("1"), "remote")]); assert.equal((await tick())[0].remote, true);
    put("a", "blocked", 50); client.emit("closed", "1", "answered", "remote"); client.emit("asks", []); assert.deepEqual(await tick(), [], "its dialog may stand a moment longer"); assert.equal(screens(), 0);
  }
});
test("asks here come before those at the remote; a while after the remote's answer the screen counts again", async () => {
  const { client, tick, put, clock } = await setup(); client.emit("asks", [AT(ASK("1"), "remote"), AT(ASK("2"), "office")]); const [e] = await tick(); assert.deepEqual([e.askId, e.waiting], ["2", 1]); put("a", "blocked", 50); client.emit("closed", "1", "answered", "remote"); client.emit("closed", "2", "gone", null); client.emit("asks", []); assert.deepEqual(await tick(), []); clock.t += 4000; assert.equal((await tick())[0].readable, true);
});
test("a question that is given back, by whomever, stands in the terminal; one that is over does not", async () => {
  const { client, tick } = await setup(); client.emit("asks", [AT(Q("1"), "remote")]); await tick(); client.emit("closed", "1", "released", null); client.emit("asks", []); assert.equal((await tick())[0].terminal, true); client.emit("asks", [AT(Q("2"), "remote")]); await tick(); client.emit("closed", "2", "gone", null); client.emit("asks", []); assert.deepEqual(await tick(), []);
});
test("an approval the remote has, answered in the terminal: it is let go", async () => {
  const { client, tick, put, clock } = await setup(); client.emit("asks", [AT(ASK("1"), "remote")]); await tick(); put("a", "blocked", 50); await tick(); put("a", "working", 50); await tick(); clock.t += 2500; await tick(); assert.deepEqual(client.released, ["1"]);
});

test("a stranger's ask stays at the remote, and goes back to its own dialog when the computer is to answer", async () => {
  const { client, hub, tick } = await setup(), of = (at) => [ASK("1", { at, origin: { terminal: null, pid: 50 } }), ASK("2", { at, app: "codex", origin: { terminal: null, pid: null } })];
  client.emit("asks", of("remote")); assert.deepEqual(await tick(), []); assert.deepEqual(client.released, [], "nobody at the office has a say in it");
  hub.shown(["1", "2"]); assert.deepEqual(client.confirmed, []);
  client.emit("asks", of("office")); await settle(); assert.deepEqual(client.released.sort(), ["1", "2"]);
});

test("what comes back from the remote calls the person, unless it was taken here or answered in the terminal", async () => {
  const { client, hub, tick, put, clock } = await setup(), called = []; hub.on("called", (a) => called.push(a));
  const away = (id, more = {}) => ASK(id, { at: "remote", ...more }), here = (id) => ASK(id, { at: "office" });
  client.emit("asks", [away("1")]); await tick(); assert.deepEqual(called, [], "it is asked there");
  client.emit("asks", [here("1")]); client.emit("asks", [here("1")]); await tick(); assert.deepEqual(called, ["a"], "once");
  client.emit("asks", [away("2")]); await tick(); hub.here({ address: "a" }); client.emit("asks", [here("2")]); await tick(); assert.equal(called.length, 1, "taken here");
  client.emit("asks", [away("3")]); await tick(); client.emit("closed", "3", "released", null); client.emit("asks", []); assert.equal(called.length, 2, "straight to the terminal: nobody shows it here");
  client.emit("asks", [away("4")]); await tick(); client.emit("closed", "4", "answered", "remote"); client.emit("asks", []); assert.equal(called.length, 2);
  client.emit("asks", [away("5")]); await tick(); put("a", "blocked", 50); await tick(); put("a", "working", 50); await tick(); clock.t += 2100; await tick(); assert.deepEqual(client.released, ["5"]);
  client.emit("closed", "5", "released", null); assert.equal(called.length, 2, "answered in the terminal");
});

test("a question its agent does not wait for is held like an approval, and let go it leaves nothing behind", async () => {
  const { client, hub, tick, put } = await setup(); put("a", "idle", 50);
  client.emit("asks", [ASK("1", { app: "codex", kind: "question", later: true, choices: [], questions: [{ header: "", question: "Which?", multi: false, freeText: true, options: [{ label: "A", description: "" }] }] })]);
  const [e] = await tick(); assert.deepEqual(e.open, [{ id: "1", question: false }]);
  hub.release({ address: "a", id: "1" }); client.emit("closed", "1", "released", null); client.emit("asks", []);
  assert.deepEqual(await tick(), [], "a message can be written");
});
