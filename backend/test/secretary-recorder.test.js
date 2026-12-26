import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/secretary/store.js";
import { Recorder } from "../src/secretary/recorder.js";

const MIN = 60_000, NOW = new Date(2026, 11, 22, 12, 0).getTime();
const ALLOWED = NOW - 600 * MIN;
const ANN = { address: "t1", name: "Ann", app: "claude-code", room: "r1" };

function setup(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "office-recorder-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const clock = { now: NOW };
  const store = new Store({ dir: path.join(dir, "secretary"), now: () => clock.now });
  const config = { secretary: { enabled: true, app: "claude", enabledAt: ALLOWED, spaces: { r1: { allowedAt: ALLOWED } } } };
  const world = {
    rooms: [{ id: "r1", name: "office", folder: "/w/office", machine: null }, { id: "box/r2", name: "api", folder: "/srv/api", machine: "box" }],
    people: [{ ...ANN, state: "idle", turn: 7, created: ALLOWED - MIN }],
  };
  if (!options.passive) store.writePlaces({});   // an office that has run before, but did not see these agents
  const h = { dir, clock, store, config, world, turns: [], reads: [], logs: [] };
  h.history = async (address, n) => { h.reads.push(address); return { session: "s", turns: h.turns.slice(0, n) }; };
  h.open = (more = {}) => new Recorder({ store, getConfig: () => config, getWorld: () => world, terminals: () => h.terminals ?? new Map(world.people.map((p) => [p.address, { life: "live" }])), history: (a, n) => h.history(a, n), now: () => clock.now, log: (...a) => h.logs.push(a.join(" ")), ...options, ...more });
  h.rec = h.open();
  h.event = (kind, text, more = {}) => h.rec.event({ kind, person: ANN, text, source: kind === "prompt" ? "office" : "transcript", at: clock.now, turn: 7, ...more });
  h.observe = () => h.rec.observe(structuredClone(world));
  h.texts = () => store.records().map((r) => [r.kind, r.text]);
  return h;
}
// oldest first here, newest first as Conversations.history gives them
const transcript = (...turns) => turns.map(([prompt, reply, ago, long = 1], i) => ({ prompt, reply, at: ago == null ? null : NOW - ago * MIN, promptAt: ago == null ? null : NOW - (ago + long) * MIN, last: i === turns.length - 1 })).reverse();

// ---- live events ----

test("recorder: nothing is written unless the secretary is on, the space is allowed and known", (t) => {
  const cases = {
    "no settings": (h) => { delete h.config.secretary; },
    "off": (h) => { h.config.secretary.enabled = false; },
    "no spaces": (h) => { delete h.config.secretary.spaces; },
    "not allowed": (h) => { h.config.secretary.spaces = { "box/r2": { allowedAt: ALLOWED } }; },
    "unknown room": (h) => { h.world.rooms = []; },
  };
  for (const [name, change] of Object.entries(cases)) {
    const h = setup(t); change(h);
    for (const kind of ["prompt", "done", "blocked"]) h.event(kind, "secret");
    assert.deepEqual(h.store.records(), [], name);
  }
  const h = setup(t);
  h.event("done", "x", { person: { ...ANN, room: null } });
  h.event("done", "x", { person: { ...ANN, room: "constructor" } });
  h.event("done", "x", { person: { ...ANN, kind: "secretary" } });
  assert.deepEqual(h.store.records(), []);
});

test("recorder: passive mode writes nothing and reads nothing", async (t) => {
  const h = setup(t, { passive: true });
  h.turns = transcript(["p", "r", 5]);
  h.event("done", "x"); await h.observe();
  assert.deepEqual(h.reads, []);
  assert.equal(fs.existsSync(h.store.dir), false);
});

test("recorder: once a space is allowed its events are stored with its name, folder and machine", (t) => {
  const h = setup(t), person = { address: "box/t3", name: "Bo", app: "kiro", room: "box/r2" };
  h.event("done", "before", { person });
  h.config.secretary.spaces["box/r2"] = { allowedAt: NOW };
  h.event("done", "after", { person, source: "screen" });
  const [{ id, rec, ...r }, ...more] = h.store.records();
  assert.deepEqual(more, []);
  assert.deepEqual(r, { at: NOW, room: "box/r2", roomName: "api", machine: "box", folder: "/srv/api", address: "box/t3", name: "Bo", app: "kiro", kind: "done", text: "after", source: "screen", turn: 7 });
});

test("recorder: a turn that ended before the space was allowed is not recorded, however late it is read", (t) => {
  const h = setup(t);
  h.config.secretary.spaces.r1.allowedAt = NOW;
  h.event("done", "old answer drawn again", { at: NOW - 1, prompt: "old" });
  assert.deepEqual(h.store.records(), []);
});

test("recorder: a prompt sent from the office is not recorded again with its turn; one typed in the terminal is", (t) => {
  const h = setup(t);
  h.event("prompt", "fix it"); h.event("done", "fixed", { prompt: "fix it" });
  h.event("done", "tested", { prompt: "test it", turn: 8 });
  h.event("done", "again", { prompt: "test it", turn: 9 });
  assert.deepEqual(h.texts(), [["prompt", "fix it"], ["done", "fixed"], ["prompt", "test it"], ["done", "tested"], ["prompt", "test it"], ["done", "again"]]);
});

test("recorder: a prompt queued while the agent worked is recorded once", (t) => {
  const h = setup(t);
  h.event("prompt", "A"); h.event("prompt", "B");
  h.event("done", "a", { prompt: "A" }); h.event("done", "b", { prompt: "B", turn: 8 });
  assert.deepEqual(h.texts(), [["prompt", "A"], ["prompt", "B"], ["done", "a"], ["done", "b"]]);
});

test("recorder: the same finished turn told twice is one record; the same words of another turn are two", (t) => {
  const h = setup(t);
  h.event("done", "Done."); h.clock.now += 5000; h.event("done", "Done.");
  assert.equal(h.store.records().length, 1);
  h.event("done", "Done.", { turn: 8 });
  assert.equal(h.store.records().length, 2);
});

test("recorder: Codex drawing an old answer again raises the turn but is no new work", (t) => {
  const h = setup(t), person = { ...ANN, app: "codex" };
  h.event("done", "Done.", { person, at: NOW - 5 }); h.event("done", "Done.", { person, at: NOW - 5, turn: 8 });
  h.event("done", "Done.", { person: { ...person, address: "t2" }, at: NOW - 5, turn: 1 });   // resumed elsewhere
  assert.equal(h.store.records().length, 1);
});

test("recorder: two agents finishing at the same moment with the same words are two records", (t) => {
  const h = setup(t);
  h.event("done", "Done."); h.event("done", "Done.", { person: { ...ANN, address: "t2" } });
  assert.equal(h.store.records().length, 2);
});

// ---- backfill ----

test("backfill: a long turn recorded live is not added again", async (t) => {
  const h = setup(t);
  h.clock.now = NOW - 10 * MIN; h.event("prompt", "long job");
  h.clock.now = NOW - 2 * MIN; h.event("done", "finished", { prompt: "long job" });
  h.turns = transcript(["long job", "finished", 2.02, 8]);
  await h.open().observe(h.world);
  assert.deepEqual(h.texts(), [["prompt", "long job"], ["done", "finished"]]);
});

test("backfill: missing turns are added in order, prompt before reply, once per agent", async (t) => {
  const h = setup(t);
  h.turns = transcript(["one", "first", 30], ["", "no prompt", 20], ["two", "second", 10]);
  await h.observe(); await h.observe();
  assert.deepEqual(h.texts(), [["prompt", "one"], ["done", "first"], ["done", "no prompt"], ["prompt", "two"], ["done", "second"]]);
  assert.deepEqual(h.reads, ["t1"]);
  const [p, d] = h.store.records();
  assert.deepEqual([p.at, d.at, d.source, d.roomName, d.name], [NOW - 31 * MIN, NOW - 30 * MIN, "transcript", "office", "Ann"]);
  await h.open().observe(h.world);
  assert.equal(h.store.records().length, 5, "nor after another start");
});

test("backfill: an unfinished last turn is left to the live event", async (t) => {
  for (const state of ["working", "blocked"]) {
    const h = setup(t);
    h.world.people[0].state = state;
    h.turns = transcript(["one", "first", 30], ["two", "let me look", 1]);
    await h.observe();
    assert.deepEqual(h.texts(), [["prompt", "one"], ["done", "first"]], state);
  }
});

test("backfill: turns before the space was allowed or the secretary turned on, or without a time, are not added", async (t) => {
  for (const [allowedAt, enabledAt] of [[NOW - 15 * MIN, ALLOWED], [ALLOWED, NOW - 15 * MIN]]) {
    const h = setup(t);
    Object.assign(h.config.secretary, { enabledAt, spaces: { r1: { allowedAt } } });
    h.turns = transcript(["p0", "no time", null], ["p1", "early", 20], ["p2", "late", 10]);
    await h.observe();
    assert.deepEqual(h.texts(), [["prompt", "p2"], ["done", "late"]]);
  }
});

test("backfill: not in a space that is not allowed or unknown, and as soon as it is", async (t) => {
  const h = setup(t), { spaces } = h.config.secretary, { rooms } = h.world;
  h.turns = transcript(["p", "r", 5]);
  h.config.secretary.spaces = {}; await h.observe();
  h.config.secretary.spaces = spaces; h.world.rooms = []; await h.observe();
  assert.deepEqual(h.reads, []);
  h.world.rooms = rooms; await h.observe();
  assert.equal(h.store.records().length, 2);
});

test("backfill: a space sealed while the transcript is read gets nothing", async (t) => {
  const h = setup(t);
  h.history = async () => { h.config.secretary.spaces = {}; return { session: "s", turns: transcript(["p", "secret", 5]) }; };
  await h.observe();
  assert.deepEqual(h.store.records(), []);
});

test("backfill: an agent that came from another space does not bring that space's turns along", async (t) => {
  const h = setup(t);
  h.world.people[0].room = "box/r2"; await h.observe();
  h.world.people[0].room = "r1";
  h.turns = transcript(["p", "secret of r2", 5]);
  await h.observe();
  assert.deepEqual(h.store.records(), []);
});

test("backfill: a session resumed under a new address is not recorded again", async (t) => {
  const h = setup(t);
  h.clock.now = NOW - 5 * MIN; h.event("done", "first", { prompt: "one" });
  h.world.people = [{ ...ANN, address: "t9", state: "idle", turn: 0, created: ALLOWED }];
  h.turns = transcript(["one", "first", 5]);
  await h.observe();
  assert.equal(h.store.records().length, 2);
});

test("backfill: the same words twice, recorded once: exactly the missing turn is added", async (t) => {
  const h = setup(t);
  h.clock.now = NOW - 5 * MIN; h.event("done", "Done.", { prompt: "fix B" });
  h.turns = transcript(["fix A", "Done.", 8], ["fix B", "Done.", 5]);
  await h.observe();
  assert.deepEqual(h.texts(), [["prompt", "fix B"], ["done", "Done."], ["prompt", "fix A"], ["done", "Done."]]);
});

test("backfill: another live agent's same words do not stand for a missing turn", async (t) => {
  const h = setup(t);
  h.world.people.push({ ...ANN, address: "t2", state: "working", turn: 1 });
  h.clock.now = NOW - 5 * MIN; h.event("done", "Done.", { person: { ...ANN, address: "t2" } });
  h.history = async (a) => ({ session: a, turns: a === "t1" ? transcript(["mine", "Done.", 3]) : [] });
  h.clock.now = NOW;
  await h.observe();
  assert.deepEqual(h.store.records().map((r) => [r.address, r.text]), [["t2", "Done."], ["t1", "mine"], ["t1", "Done."]]);
});

test("backfill: a reply read from the screen stands for its turn within 2 minutes, not later", async (t) => {
  for (const [ago, n] of [[4, 1], [8, 2]]) {
    const h = setup(t);
    h.clock.now = NOW - 5 * MIN; h.event("done", "wrapped  text", { source: "screen" });
    h.turns = transcript(["", "**wrapped** text", ago]);
    h.clock.now = NOW;
    await h.observe();
    assert.equal(h.store.records().length, n);
  }
});

test("backfill: a prompt recorded before the office closed is not added again with its turn", async (t) => {
  const h = setup(t);
  h.clock.now = NOW - 9 * MIN; h.event("prompt", "go");
  h.turns = transcript(["go", "went", 5]);
  h.clock.now = NOW;
  await h.open().observe(h.world);
  assert.deepEqual(h.texts(), [["prompt", "go"], ["done", "went"]]);
});

test("backfill: the live event of a turn the backfill already added is not a second record", async (t) => {
  const h = setup(t);
  h.turns = transcript(["go", "went", 0]);
  await h.observe();
  h.event("done", "went", { prompt: "go", turn: 7 });
  assert.deepEqual(h.texts(), [["prompt", "go"], ["done", "went"]]);
});

test("backfill: a turn that ends while the transcript is read: read again, nothing twice or lost", async (t) => {
  const h = setup(t), first = transcript(["one", "Done.", 5]);
  h.history = async () => { h.world.people[0].turn = 8; return { session: "s", turns: first }; };
  await h.observe();
  assert.deepEqual(h.store.records(), []);
  h.event("done", "Done.", { prompt: "two", turn: 8 });
  h.history = async () => ({ session: "s", turns: transcript(["one", "Done.", 5], ["two", "Done.", 0]) });
  await h.observe();
  assert.deepEqual(h.texts(), [["prompt", "two"], ["done", "Done."], ["prompt", "one"], ["done", "Done."]]);
});

test("backfill: a transcript that could not be read is tried again, less and less often", async (t) => {
  const h = setup(t), read = h.history;
  h.history = async (a) => { h.reads.push(a); if (h.reads.length === 1) throw new Error("offline"); return null; };
  await h.observe(); await h.observe();
  assert.equal(h.reads.length, 2);
  await h.observe();
  assert.equal(h.reads.length, 2, "not at every change of the world");
  h.history = read; h.turns = transcript(["p", "r", 5]);
  h.clock.now += MIN; await h.observe();
  assert.equal(h.store.records().length, 2);
});

test("backfill: one read at a time per agent, and a failed write is made up for", async (t) => {
  const h = setup(t);
  h.turns = transcript(["p", "r", 5]);
  await Promise.all([h.observe(), h.observe()]);
  assert.deepEqual(h.reads, ["t1"]);
  assert.equal(h.store.records().length, 2);

  const g = setup(t), { append } = g.store;
  g.turns = transcript(["p", "r", 5]);
  g.store.append = (r) => { if (r.kind === "done") throw new Error("disk full"); return append.call(g.store, r); };
  await g.observe();
  assert.match(g.logs.join(), /disk full/);
  g.store.append = append;
  await g.observe();
  assert.deepEqual(g.texts(), [["prompt", "p"], ["done", "r"]]);
});

// ---- agents that were away, moved or resumed ----

const away = (h) => { const { people } = h.world; h.world.people = []; return () => { h.world.people = people; }; };

test("backfill: turns that ended while the agent was out of the world are recorded when it is back", async (t) => {
  for (const gone of [5, 15]) {
    const h = setup(t);
    h.clock.now = NOW - 30 * MIN; h.event("done", "before", { prompt: "p0" });
    h.turns = transcript(["p0", "before", 30]);
    await h.observe();
    h.clock.now = NOW - gone * MIN; const back = away(h); await h.observe();
    h.turns = transcript(["p0", "before", 30], ["p1", "one", 4], ["p2", "two", 1]);
    h.clock.now = NOW; back(); h.world.people[0].turn = 9; h.world.people[0].state = "done";
    await h.observe();
    h.event("done", "two", { prompt: "p2", turn: 9 });   // after a short absence Posts tells the last one too
    assert.deepEqual(h.texts(), [["prompt", "p0"], ["done", "before"], ["prompt", "p1"], ["done", "one"], ["prompt", "p2"], ["done", "two"]], `${gone} min`);
  }
});

test("backfill: an agent that left while its transcript was read is read again when it is back", async (t) => {
  const h = setup(t), read = h.history;
  h.turns = transcript(["p1", "one", 5]);
  let back;
  h.history = async (...a) => { back = away(h); return read(...a); };
  await h.observe();
  assert.equal(h.store.records().length, 2, "what was read is kept");
  h.history = read; back(); h.world.people[0].turn = 8;
  h.turns = transcript(["p1", "one", 5], ["p2", "two", 1]);
  await h.observe();
  assert.deepEqual(h.texts(), [["prompt", "p1"], ["done", "one"], ["prompt", "p2"], ["done", "two"]]);
});

test("backfill: a turn counter that went up by more than one between two looks means turns were missed", async (t) => {
  const h = setup(t);
  await h.observe();
  h.world.people[0].turn = 8; h.world.people[0].state = "done"; await h.observe();
  assert.equal(h.reads.length, 1, "one more turn is told live");
  h.world.people[0].turn = 10;
  h.turns = transcript(["p1", "one", 3], ["p2", "two", 0]);
  h.event("done", "two", { prompt: "p2", turn: 10 });
  await h.observe(); await h.observe();
  assert.deepEqual(h.texts(), [["prompt", "p2"], ["done", "two"], ["prompt", "p1"], ["done", "one"]]);
  assert.equal(h.reads.length, 2);
});

test("backfill: turns whose records are past their keeping time do not come back", async (t) => {
  const h = setup(t), old = 31 * 24 * 60;
  h.config.secretary.enabledAt = h.config.secretary.spaces.r1.allowedAt = h.world.people[0].created = NOW - 2 * old * MIN;
  h.turns = transcript(["p", "pruned", old]);
  await h.observe();
  assert.deepEqual(h.store.records(), []);
});

test("backfill: a space sealed, no space, then an allowed one: the sealed turns stay out", async (t) => {
  const h = setup(t), p = h.world.people[0];
  p.room = "box/r2"; await h.observe();
  p.room = null; await h.observe();
  p.room = "r1"; h.turns = transcript(["p", "secret of r2", 5]); await h.observe();
  assert.deepEqual(h.store.records(), []);
});

test("backfill: an agent that comes from no space brings nothing along; one hired into a space keeps its first turn", async (t) => {
  for (const restart of [false, true]) {
    const h = setup(t), p = h.world.people[0];
    p.room = null; await h.observe();
    if (restart) h.rec = h.open();
    p.room = "r1"; h.turns = transcript(["p", "outside", 5]); await h.observe();
    h.event("done", "outside", { turn: 8, endedAt: NOW - 5 * MIN });
    assert.deepEqual(h.texts(), [], String(restart));
    h.clock.now += 3 * MIN; h.event("done", "inside", { turn: 9, endedAt: h.clock.now - 500 });
    assert.deepEqual(h.texts(), [["done", "inside"]]);
  }
  const h = setup(t);
  h.world.people = []; await h.observe();
  h.world.people = [{ ...ANN, state: "idle", turn: 1, created: NOW - 6 * MIN }]; h.turns = transcript(["p", "first", 5]); await h.observe();
  assert.deepEqual(h.texts(), [["prompt", "p"], ["done", "first"]]);
});

test("backfill: a resumed session's turns from before its terminal was made may be another space's", async (t) => {
  const h = setup(t);
  h.world.people[0].created = NOW - 7 * MIN;
  h.turns = transcript(["p1", "elsewhere", 10], ["p2", "here", 5]);
  await h.observe();
  assert.deepEqual(h.texts(), [["prompt", "p2"], ["done", "here"]]);
});

test("backfill: with the terminal's age unknown, only turns since the agent was first seen", async (t) => {
  const h = setup(t), p = h.world.people[0];
  p.created = null;
  h.turns = transcript(["p1", "elsewhere", 1]);
  await h.observe();
  h.clock.now = NOW + 10 * MIN; p.turn = 9;
  h.turns = transcript(["p1", "elsewhere", 1], ["p2", "one", -3], ["p3", "two", -6]);
  await h.observe();
  assert.deepEqual(h.texts(), [["prompt", "p2"], ["done", "one"], ["prompt", "p3"], ["done", "two"]]);
});

test("recorder: Codex drawing an answer from before it came to this space writes nothing", async (t) => {
  for (const change of [(p) => { p.room = "r1"; }, (p) => { p.room = "r1"; p.created = NOW; }]) {
    const h = setup(t), p = h.world.people[0], person = { ...ANN, app: "codex" };
    p.app = "codex"; p.room = "box/r2"; await h.observe();
    change(p); await h.observe();
    h.event("done", "secret", { person, at: NOW - MIN });
    h.event("done", "new", { person, at: NOW + MIN, turn: 8 });
    assert.deepEqual(h.texts(), [["done", "new"]]);
  }
});

// ---- prompts from while recording was off ----

test("prompts: one from before the space was allowed is left out, its turn's reply is kept", async (t) => {
  const h = setup(t);
  h.config.secretary.spaces.r1.allowedAt = NOW - 6 * MIN;
  h.turns = transcript(["secret", "reply", 5, 3], ["open", "next", 2]);
  await h.observe();
  assert.deepEqual(h.texts(), [["done", "reply"], ["prompt", "open"], ["done", "next"]]);

  const g = setup(t);
  g.config.secretary.spaces.r1.allowedAt = NOW;
  g.event("done", "reply", { prompt: "secret", promptAt: NOW - 1 });
  g.event("done", "next", { prompt: "open", promptAt: NOW, turn: 8 });
  g.event("done", "last", { prompt: "no time", promptAt: null, turn: 9 });
  assert.deepEqual(g.texts(), [["done", "reply"], ["prompt", "open"], ["done", "next"], ["prompt", "no time"], ["done", "last"]]);
});

test("prompts: one the office sent while recording was off is left out once, whatever time its turn gives", (t) => {
  for (const promptAt of [null, NOW + 1]) {   // later: it was queued behind another turn
    const h = setup(t);
    h.config.secretary.enabled = false;
    h.event("prompt", "secret");
    assert.ok(!JSON.stringify([...h.rec.refused]).includes("secret"));
    h.config.secretary.enabled = true;
    h.event("done", "reply", { prompt: "secret", promptAt });
    h.event("done", "again", { prompt: "secret", promptAt, turn: 8 });
    assert.deepEqual(h.texts(), [["done", "reply"], ["prompt", "secret"], ["done", "again"]]);
  }
});

test("prompts: a refused one whose turn also ended while off does not hide the same words later", (t) => {
  const h = setup(t);
  h.config.secretary.enabled = false;
  h.event("prompt", "continue"); h.event("done", "x", { prompt: "continue" });
  h.config.secretary.enabled = true;
  h.event("done", "y", { prompt: "continue", turn: 8 });
  assert.deepEqual(h.texts(), [["prompt", "continue"], ["done", "y"]]);
});

test("prompts: one the office sent while off is left out by the backfill too", async (t) => {
  const h = setup(t);
  h.config.secretary.enabled = false; h.event("prompt", "secret"); h.config.secretary.enabled = true;
  h.turns = [{ prompt: "secret", promptAt: null, reply: "r", at: NOW - MIN, last: true }];
  await h.observe();
  assert.deepEqual(h.texts(), [["done", "r"]]);
});

test("prompts: one typed in a sealed space before the agent moved to an allowed one is left out", async (t) => {
  const h = setup(t), p = h.world.people[0];
  p.room = "box/r2"; p.state = "working"; await h.observe();
  h.clock.now += MIN; p.room = "r1"; await h.observe();
  h.clock.now += MIN; h.event("done", "reply", { prompt: "secret", promptAt: NOW });
  assert.deepEqual(h.texts(), [["done", "reply"]]);
});

test("recorder: the same turn number and words with another prompt is another turn", (t) => {
  const h = setup(t);
  h.event("done", "Done.", { prompt: "fix A" });
  h.clock.now += 20 * MIN; h.event("done", "Done.", { prompt: "fix B" });
  assert.deepEqual(h.texts(), [["prompt", "fix A"], ["done", "Done."], ["prompt", "fix B"], ["done", "Done."]]);
  h.clock.now += 20 * MIN; h.event("done", "Done.", { prompt: "fix B" });
  assert.equal(h.store.records().length, 4, "the same prompt: told again");
  h.clock.now += 20 * MIN; h.event("done", "Done.");
  assert.equal(h.store.records().length, 5, "prompt unknown and long after: another turn");
  h.clock.now += MIN; h.event("done", "Done.");
  assert.equal(h.store.records().length, 5);
});

// ---- turns that end without Posts noticing ----

test("backfill: a turn that ended with the next prompt already queued (working all along) is recorded, the next one not yet", async (t) => {
  for (const state of ["working", "blocked"]) {
    const h = setup(t), p = h.world.people[0];
    p.state = "working"; await h.observe();
    h.event("prompt", "A"); h.event("prompt", "B");
    p.turn = 8; p.state = state;
    h.turns = transcript(["A", "a", 1], ["B", "let me look", 0]);
    await h.observe(); await h.observe();
    assert.deepEqual(h.texts(), [["prompt", "A"], ["prompt", "B"], ["done", "a"]]);
    p.turn = 9; p.state = "done"; h.turns = transcript(["A", "a", 1], ["B", "b", 0]);
    h.event("done", "b", { prompt: "B", turn: 9 }); await h.observe();
    assert.deepEqual(h.texts(), [["prompt", "A"], ["prompt", "B"], ["done", "a"], ["done", "b"]], state);
  }
});

test("backfill: read before the queued prompt was in the transcript, the ended turn is recorded once the agent stops", async (t) => {
  const h = setup(t), p = h.world.people[0];
  p.state = "working"; await h.observe();
  p.turn = 8; h.turns = transcript(["A", "a", 1]);   // looks like the running turn's
  await h.observe();
  assert.deepEqual(h.store.records(), []);
  p.turn = 9; p.state = "done"; h.turns = transcript(["A", "a", 1], ["B", "b", 0]);
  await h.observe();
  h.event("done", "b", { prompt: "B", turn: 9 });
  assert.deepEqual(h.texts(), [["prompt", "A"], ["done", "a"], ["prompt", "B"], ["done", "b"]]);
});

test("backfill: an ordinary turn is one record, whether its event or a backfill comes first", async (t) => {
  for (const eventFirst of [true, false]) {
    const h = setup(t), p = h.world.people[0], tell = () => h.event("done", "a", { prompt: "A", turn: 8 });
    p.state = "working"; h.turns = transcript(["A", "let me look", 0]);
    await h.observe();   // unfinished: looked at again when the agent stops
    p.turn = 8; p.state = "done"; h.turns = transcript(["A", "a", 0]);
    if (eventFirst) tell();
    await h.observe();
    if (!eventFirst) tell();
    assert.equal(h.reads.length, 2);
    assert.deepEqual(h.texts(), [["prompt", "A"], ["done", "a"]]);
    p.turn = 9; await h.observe();
    assert.equal(h.reads.length, 2, "Posts tells this one");
  }
});

// ---- an event of the space the agent just left, a turn noticed late ----

test("recorder: a turn that ended just before the agent moved on is the old space's, whole", async (t) => {
  for (const app of ["codex", "claude-code"]) {
    const h = setup(t), p = h.world.people[0];
    h.config.secretary.spaces["box/r2"] = { allowedAt: ALLOWED };
    Object.assign(p, { app, state: "working" }); await h.observe();
    const person = { ...ANN, app };
    h.clock.now = NOW + MIN; p.room = "box/r2"; await h.observe();
    h.event("done", "reply", { person, prompt: "ask", promptAt: NOW - MIN, at: NOW, ...(app === "codex" ? {} : { endedAt: NOW }) });
    assert.deepEqual(h.store.records().map((r) => [r.room, r.kind, r.text]), [["r1", "prompt", "ask"], ["r1", "done", "reply"]], app);
  }
});

test("recorder: what was said in a sealed space stays out through the next moves", async (t) => {
  const h = setup(t), p = h.world.people[0], person = { ...ANN, app: "codex" };
  const go = async (room, now) => { h.clock.now = now; p.room = room; await h.observe(); };
  p.app = "codex"; await go("box/r2", NOW);
  h.world.rooms.push({ id: "r3", name: "docs", folder: "/w/docs", machine: null });
  h.config.secretary.spaces.r3 = { allowedAt: ALLOWED };
  await go("r1", NOW + 2 * MIN);
  await go("r3", NOW + 4 * MIN);
  h.event("done", "sealed", { person: { ...person, room: "box/r2" }, at: NOW + MIN });
  h.event("done", "sealed, drawn again in r1", { person, at: NOW + MIN, turn: 8 });
  h.event("done", "of r1", { person, at: NOW + 3 * MIN, turn: 9, prompt: "sealed ask", promptAt: NOW + MIN });
  assert.deepEqual(h.texts(), [["done", "of r1"]]);
});

test("backfill: a turn noticed hours late is not added again after a short absence", async (t) => {
  const h = setup(t), ended = NOW - 120 * MIN;
  h.event("done", "went", { prompt: "go", promptAt: ended - MIN, endedAt: ended });
  assert.equal(h.store.records().at(-1).at, ended);
  h.turns = transcript(["go", "went", 120]);
  await h.observe();
  const back = away(h); await h.observe(); back(); await h.observe();
  assert.equal(h.reads.length, 2);
  assert.deepEqual(h.texts(), [["prompt", "go"], ["done", "went"]]);
});

test("recorder: a Claude Code turn noticed late that ended before the space was allowed is not recorded", (t) => {
  const h = setup(t);
  h.config.secretary.spaces.r1.allowedAt = NOW - MIN;
  h.event("done", "secret", { endedAt: NOW - 2 * MIN });
  assert.deepEqual(h.store.records(), []);
});

test("recorder: a turn noticed only after the move belongs to the space it ended in, if that one is allowed", async (t) => {
  for (const allowed of [true, false]) {
    const h = setup(t), p = h.world.people[0];
    if (allowed) h.config.secretary.spaces["box/r2"] = { allowedAt: ALLOWED };
    p.room = "box/r2"; p.state = "working"; await h.observe();
    h.clock.now = NOW + MIN; p.room = "r1"; p.state = "done"; await h.observe();
    const told = { prompt: "ask", promptAt: NOW - MIN, endedAt: NOW };
    h.event("done", "reply", told); h.event("done", "reply", { ...told, turn: 8 });
    assert.deepEqual(h.store.records().map((r) => [r.room, r.kind, r.text]), allowed ? [["box/r2", "prompt", "ask"], ["box/r2", "done", "reply"]] : []);
  }
});

test("recorder: the clock is set back: new work of agents that were there counts at once, old answers do not", async (t) => {
  for (const app of ["codex", "claude-code"]) {
    const h = setup(t), p = h.world.people[0], person = { ...ANN, app };
    Object.assign(p, { app, created: NOW - 5 * MIN });
    h.config.secretary.spaces.r1.allowedAt = NOW - 4 * MIN; h.config.secretary.enabledAt = NOW - 4 * MIN;
    await h.observe();
    h.clock.now = NOW - 60 * MIN; await h.observe();
    const at = (ms) => (app === "codex" ? { at: ms } : { endedAt: ms });
    h.event("done", "old answer drawn again", { person, turn: 8, ...at(NOW - 4.5 * MIN) });
    h.event("done", "from before the change of the clock", { person, turn: 8, ...at(NOW - 61 * MIN) });
    h.clock.now += 10 * MIN; h.event("done", "new", { person, turn: 9, prompt: "typed", promptAt: h.clock.now - MIN, ...at(h.clock.now - 1000) });
    assert.deepEqual(h.texts(), [["prompt", "typed"], ["done", "new"]], app);
  }
});

test("recorder: the clock is set back: an agent that moved before stays in its new space", async (t) => {
  const h = setup(t), p = h.world.people[0];
  h.config.secretary.spaces["box/r2"] = { allowedAt: ALLOWED };
  await h.observe(); p.room = "box/r2"; h.clock.now += MIN; await h.observe();
  h.clock.now = NOW - 30 * MIN; await h.observe(); h.clock.now += MIN;
  h.event("done", "new", { person: { ...ANN, room: "box/r2" }, turn: 8, endedAt: h.clock.now - 500 });
  assert.deepEqual(h.store.records().map((r) => [r.room, r.text]), [["box/r2", "new"]]);
});

test("recorder: another machine's clock is ahead: what a resumed session said before its terminal was made stays out", async (t) => {
  const h = setup(t), p = h.world.people[0], person = { ...ANN, address: "box/t1", room: "box/r2" };
  Object.assign(p, person, { created: NOW + 5 * MIN }); h.config.secretary.spaces["box/r2"] = { allowedAt: ALLOWED };
  await h.observe();
  h.event("done", "said elsewhere", { person, turn: 8, endedAt: NOW + 4 * MIN });
  h.event("done", "said here", { person, turn: 9, endedAt: NOW + 6 * MIN });
  assert.deepEqual(h.texts(), [["done", "said here"]]);
});

test("recorder: backfill leaves out a turn whose time cannot be right: later than now, or than a turn after it", async (t) => {
  for (const [name, ends, caught, state = "idle"] of [
    ["later than now", [30, -60], ["one"]], ["later than the next turn", [30, 5, 20], ["one", "three"]],
    ["later than what the running turn has so far", [30, 5, 20], ["one"], "working"],
  ]) {
    const h = setup(t);
    h.turns = transcript(...ends.map((ago, i) => [`p-${["one", "two", "three"][i]}`, ["one", "two", "three"][i], ago]));
    h.world.people[0].state = state;
    await h.observe();
    assert.deepEqual(h.store.records().filter((r) => r.kind === "done").map((r) => r.text), caught, name);
    assert.ok(!h.texts().some(([, text]) => text === "p-two"), name);
  }
});

test("recorder: backfill: a running turn that began before the last one ended puts that one off until it is over", async (t) => {
  const h = setup(t), p = h.world.people[0];
  h.turns = [{ prompt: "p1", reply: "one", at: NOW - 5 * MIN, promptAt: NOW - 20 * MIN }];   // the running one has said nothing yet, so it is not there
  p.state = "working"; p.since = NOW - 10 * MIN; h.config.secretary.spaces.r1.allowedAt = NOW - 9 * MIN; await h.observe();
  assert.deepEqual(h.texts(), [], "allowed while it ran, so the time can be from before the clock was set back");
  h.turns.unshift({ prompt: "queued", reply: "two", at: NOW - MIN, promptAt: NOW - 10 * MIN, last: true });
  p.state = "idle"; p.since = NOW - MIN; await h.observe();
  assert.deepEqual(h.texts().filter(([k]) => k === "done").map(([, x]) => x), ["one", "two"]);
});

test("recorder: backfill: a turn that ended with the next prompt queued is recorded at once in a space allowed long ago", async (t) => {
  for (const then of ["moves", "closes", "goes on"]) {
    const h = setup(t), p = h.world.people[0], done = () => h.store.records().filter((r) => r.kind === "done").map((r) => [r.room, r.text]);
    h.config.secretary.spaces["box/r2"] = { allowedAt: ALLOWED };
    Object.assign(p, { state: "working", since: NOW - 10 * MIN }); await h.observe();
    p.turn++; h.turns = [{ prompt: "p1", reply: "one", at: NOW - 1000, promptAt: NOW - 10 * MIN }]; await h.observe();
    assert.deepEqual(done(), [["r1", "one"]], then);
    h.clock.now += MIN;
    if (then === "moves") p.room = "box/r2"; if (then === "closes") h.world.people = [];
    await h.observe(); h.clock.now += MIN;
    if (then !== "closes") { Object.assign(p, { state: "idle", since: h.clock.now, turn: p.turn + 1 }); await h.observe(); }
    h.rec = h.open(); await h.observe();
    assert.deepEqual(done(), [["r1", "one"]], then);
  }
});

test("recorder: backfill: another machine's running turn from before the space was allowed puts the last one off too", async (t) => {
  for (const [clock, now] of [[NOW + 4 * MIN, []], [NOW + 3 * MIN, ["one"]]]) {
    const h = setup(t);
    h.config.secretary.spaces["box/r2"] = { allowedAt: ALLOWED, clocks: { box: clock } };
    h.world.people = [{ ...FAR, state: "working", turn: 2, created: ALLOWED, since: NOW + 4 * MIN }];
    h.clock.now = NOW + 20 * MIN; h.turns = [{ prompt: "", reply: "one", at: NOW + 6 * MIN, promptAt: null }];
    await h.observe();
    assert.deepEqual(h.texts().map(([, x]) => x), now);
  }
});

test("recorder: backfill: a prompt later than its own answer is from an earlier clock and left out", async (t) => {
  const h = setup(t);
  h.turns = [{ prompt: "sealed", reply: "fine", at: NOW - 60 * MIN, promptAt: NOW - 5 * MIN, last: true }];
  await h.observe();
  assert.deepEqual(h.texts(), [["done", "fine"]]);
});

// another machine, 5 minutes ahead: its agent's last sealed turn ended there at NOW + 4 min
const FAR = { address: "box/t1", name: "Far", app: "claude-code", room: "box/r2" };
test("recorder: another machine's clock is ahead: turns up to the one it was at when allowed or turned on stay out", async (t) => {
  for (const where of ["space", "switch"]) {
    const h = setup(t), s = h.config.secretary, clocks = { box: NOW + 4 * MIN };
    s.spaces["box/r2"] = { allowedAt: NOW, ...(where === "space" ? { clocks } : {}) };
    if (where === "switch") s.enabledClocks = clocks;
    h.world.people = [{ ...FAR, state: "idle", turn: 2, created: ALLOWED, since: NOW + 4 * MIN }];
    h.clock.now = NOW + 20 * MIN;
    h.turns = [{ prompt: "p2", reply: "new", at: NOW + 7 * MIN, promptAt: NOW + 6 * MIN, last: true }, { prompt: "p1", reply: "sealed", at: NOW + 4 * MIN, promptAt: NOW + 3 * MIN }];
    await h.observe();
    assert.deepEqual(h.texts(), [["prompt", "p2"], ["done", "new"]], where);
    h.event("done", "sealed, drawn again", { person: FAR, turn: 3, endedAt: NOW + 4 * MIN });
    h.event("done", "newer", { person: FAR, turn: 4, endedAt: NOW + 9 * MIN, prompt: "sealed prompt", promptAt: NOW + 4 * MIN });
    assert.deepEqual(h.texts().slice(2), [["done", "newer"]], where);
  }
});

test("recorder: another machine's clock is ahead: what an agent said before it moved here is not from here", async (t) => {
  for (const live of [false, true]) {
    const h = setup(t), p = { ...FAR, room: "box/r1", state: "idle", turn: 1, created: ALLOWED, since: NOW + 4 * MIN };
    h.world.rooms.push({ id: "box/r1", name: "secret", folder: "/x", machine: "box" });
    h.config.secretary.spaces["box/r2"] = { allowedAt: ALLOWED }; h.world.people = [p];
    await h.observe(); h.clock.now += 1000; p.room = "box/r2";
    if (!live) { h.turns = [{ prompt: "p", reply: "elsewhere", at: NOW + 4 * MIN, promptAt: NOW + 3 * MIN, last: true }]; h.clock.now += 10 * MIN; }
    await h.observe();
    if (live) h.event("done", "elsewhere", { person: FAR, turn: 2, endedAt: NOW + 4 * MIN });
    assert.deepEqual(h.texts(), [], String(live));
    if (!live) continue;
    h.config.secretary.spaces["box/r1"] = { allowedAt: ALLOWED };
    h.event("done", "elsewhere", { person: FAR, turn: 2, endedAt: NOW + 4 * MIN });
    assert.deepEqual(h.store.records().map((r) => r.room), ["box/r1"], "allowed too: it goes where it was said");
  }
});

// ---- where the agents were, over an office restart ----

// one agent whose transcript has a turn from 5 minutes ago; the office restarts at NOW + 10 min
function restarted(t, change = () => {}) {
  const h = setup(t), p = h.world.people[0];
  h.world.rooms.push({ id: "secret", name: "secret", folder: "/x", machine: null });
  h.config.secretary.spaces["box/r2"] = { allowedAt: ALLOWED };
  h.file = path.join(h.store.dir, "places.json");
  h.again = async () => {
    h.clock.now = NOW + 10 * MIN; change(h);
    h.turns = [{ prompt: "p", reply: "elsewhere", at: NOW + 5 * MIN, promptAt: NOW + 4 * MIN, last: true }];
    h.rec = h.open(); await h.observe();
    return h.texts().filter(([k]) => k === "done").map(([, x]) => x);
  };
  return Object.assign(h, { p });
}

test("places: moved while the office ran, then a restart: what was said before the move stays out", async (t) => {
  const h = restarted(t);
  h.p.room = "secret"; await h.observe();
  h.clock.now = NOW + 6 * MIN; h.p.room = "r1"; await h.observe();
  assert.deepEqual(await h.again(), []);
  h.turns.unshift({ prompt: "q", reply: "here", at: NOW + 9 * MIN, promptAt: NOW + 8 * MIN, last: true });
  h.rec = h.open(); await h.observe();
  assert.deepEqual(h.texts(), [["prompt", "q"], ["done", "here"]], "the move is still known at the next start");
});

test("places: moved while the office was closed: nothing from before is read, nor told as the old space's", async (t) => {
  const h = restarted(t, (x) => { x.world.people[0].room = "r1"; });
  h.p.room = "box/r2"; await h.observe();
  assert.deepEqual(await h.again(), []);
  h.event("done", "elsewhere", { turn: 8, endedAt: NOW + 5 * MIN });
  assert.deepEqual(h.texts(), []);
  // the same when its space is not known at first
  h.store.writePlaces({ t1: { created: h.p.created, room: "box/r2", movedAt: 0, clock: 0 } }); h.p.room = null; h.rec = h.open(); await h.observe(); h.p.room = "r1"; await h.observe();
  h.event("done", "elsewhere", { turn: 8, endedAt: NOW + 5 * MIN });
  assert.deepEqual(h.texts(), []);
  h.clock.now += MIN; h.event("done", "new", { turn: 9, endedAt: h.clock.now - 500 });
  assert.deepEqual(h.store.records().map((r) => [r.room, r.text]), [["r1", "new"]]);
});

test("places: the same space after a restart, or an agent not seen before: what was missed is read", async (t) => {
  const same = restarted(t); await same.observe();
  assert.deepEqual(await same.again(), ["elsewhere"]);
  const other = restarted(t, (x) => Object.assign(x.world.people[0], { room: "r1", created: NOW + MIN }));   // the address again, for another terminal
  other.p.room = "secret"; await other.observe();
  assert.deepEqual(await other.again(), ["elsewhere"]);
});

test("places: a missing or damaged file: every agent counts as just moved, and only damage is told", async (t) => {
  for (const [body, told] of [[null, 0], ["{ half", 1], ['{"t1":{"room":5}}', 1], ["[]", 1]]) {
    const h = restarted(t, (x) => { if (body == null) fs.rmSync(x.file); else fs.writeFileSync(x.file, body); });
    await h.observe();
    assert.deepEqual([await h.again(), h.logs.length], [[], told], String(body));
    h.rec = h.open(); await h.observe();
    assert.deepEqual([h.texts(), h.logs.length], [[], told], "whole again, and still known as moved then");
  }
});

test("places: without a file, a local agent started after the office is not taken for a moved one", async (t) => {
  for (const [created, texts] of [[NOW + MIN, ["first"]], [NOW - MIN, []]]) {
    const h = restarted(t), p = h.p;
    fs.rmSync(h.file); h.world.people = []; h.rec = h.open(); await h.observe();
    h.clock.now = NOW + 24 * 60 * MIN; p.created = created; h.world.people = [p];
    h.turns = [{ prompt: "", reply: "first", at: NOW + 5 * MIN, promptAt: null, last: true }]; await h.observe();
    assert.deepEqual(h.texts().map(([, x]) => x), texts);
  }
});

test("places: an entry goes with its terminal, but not while its machine or the core does not answer", async (t) => {
  const h = setup(t), far = { ...FAR, state: "idle", turn: 1, created: 5, since: NOW };
  const local = { ...h.world.people[0] }, other = { ...local, address: "t2" }, known = () => Object.keys(h.store.readPlaces()).sort();
  h.world.machines = [{ name: "box", state: "connected" }];
  h.world.people = [local, other, far]; await h.observe();
  assert.deepEqual(known(), ["box/t1", "t1", "t2"]);
  const later = async (ms = 11 * MIN) => { await h.observe(); h.clock.now += ms; await h.observe(); };
  h.world.people = [local]; h.world.machines = [{ name: "box", state: "offline" }];
  h.terminals = new Map([["t1", { life: "live" }], ["box/t9", { life: "live" }]]); await later(MIN);
  assert.deepEqual(known(), ["box/t1", "t1", "t2"], "a list can lag");
  await later();
  assert.deepEqual(known(), ["box/t1", "t1"]);
  h.world.people = []; h.terminals = new Map(); h.rec = h.open(); await later();
  assert.deepEqual(known(), ["box/t1", "t1"], "no list yet");
  h.terminals = new Map([["t1", { life: "live" }], ["box/t9", { life: "live" }]]); h.world.machines[0].state = "connected"; await later();
  assert.deepEqual(known(), ["t1"], "t1 is a plain shell now, but the same terminal");
  h.terminals.set("t1", { life: "finished" }); h.terminals.set("t3", { life: "live" }); await later();
  assert.deepEqual(known(), []);
});

test("places: written privately, without text or names, only when it changes, and not while off or passive", async (t) => {
  const h = setup(t); await h.observe();
  const file = path.join(h.store.dir, "places.json");
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { t1: { created: ALLOWED - MIN, room: "r1", movedAt: 0, clock: 0 } });
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const put = t.mock.method(h.store, "writePlaces");
  h.clock.now += MIN; h.world.people[0].turn++; await h.observe();
  assert.equal(put.mock.callCount(), 0);
  h.config.secretary.enabled = false; h.world.people[0].room = "box/r2"; await h.observe();
  assert.equal(put.mock.callCount(), 0);
  h.config.secretary.enabled = true; h.clock.now += MIN; await h.observe();
  assert.deepEqual([put.mock.callCount(), h.store.readPlaces().t1.movedAt], [1, NOW + MIN], "moved while it was off");
  h.rec = h.open({ passive: true }); h.world.people[0].room = "r1"; await h.observe();
  assert.equal(put.mock.callCount(), 1);
});

test("places: nothing is saved before the world is there, or the next start would take it for all there was", async (t) => {
  const h = setup(t), file = path.join(h.store.dir, "places.json"), people = h.world.people;
  fs.rmSync(file);
  h.rec = h.open({ ready: () => false }); await h.observe();
  h.world.people = []; h.rec = h.open(); await h.observe();
  assert.equal(fs.existsSync(file), false);
  h.world.people = people; await h.observe();
  assert.equal(fs.existsSync(file), true);
});

test("recorder: turns that ended between two looks while subagents still run are read from the transcript, once each", async (t) => {
  const h = setup(t), ann = h.world.people[0];
  h.turns = transcript(["go", "one", 9]);
  Object.assign(ann, { state: "done", background: "2 agents still running", since: NOW - 9 * MIN });
  await h.observe();
  assert.deepEqual(h.texts(), [["prompt", "go"], ["done", "one"]]);
  // the core's turn number stands still: only the end of the turn tells
  h.turns = transcript(["go", "one", 9], ["", "two", 5], ["", "three", 0]);
  Object.assign(ann, { background: "1 agent still running", since: NOW });
  await h.observe();
  h.event("done", "three", { prompt: "" });
  assert.deepEqual(h.texts(), [["prompt", "go"], ["done", "one"], ["done", "two"], ["done", "three"]]);
  const reads = h.reads.length;
  await h.observe();
  assert.equal(h.reads.length, reads, "nothing new: not read again");
  // the last subagent ends, its turn too, and the core counts again
  h.turns = transcript(["go", "one", 9], ["", "two", 5], ["", "three", 3], ["", "four", 1], ["", "five", 0]);
  Object.assign(ann, { state: "done", background: null, since: NOW + 1, turn: 8 });
  await h.observe();
  h.event("done", "five", { prompt: "", turn: 8 });
  assert.deepEqual(h.texts().slice(4), [["done", "four"], ["done", "five"]]);
});

test("recorder: a turn that ended between working stretches while subagents ran is read once the last one is over", async (t) => {
  const h = setup(t), ann = h.world.people[0];
  h.turns = transcript(["go", "one", 9]);
  Object.assign(ann, { state: "done", background: "1 agent still running", since: NOW - 9 * MIN });
  await h.observe();
  // it works on: the core names no background meanwhile, and "two" ends between two looks, the turn number unchanged
  Object.assign(ann, { state: "working", background: null, since: NOW - 8 * MIN });
  await h.observe();
  h.turns = transcript(["go", "one", 9], ["", "two", 5]);
  ann.since = NOW - 5 * MIN;
  await h.observe();
  h.turns = transcript(["go", "one", 9], ["", "two", 5], ["", "three", 0]);
  Object.assign(ann, { state: "done", since: NOW, turn: 8 });
  await h.observe();
  h.event("done", "three", { prompt: "", turn: 8 });
  assert.deepEqual(h.texts(), [["prompt", "go"], ["done", "one"], ["done", "two"], ["done", "three"]]);
  const reads = h.reads.length;
  await h.observe(); await h.observe();
  assert.equal(h.reads.length, reads, "nothing new: not read again");
});

test("backfill: while the backup cannot be written the transcript is read no more often than one that cannot be read", async (t) => {
  const h = setup(t), { append } = h.store;
  h.turns = transcript(["p", "r", 5]);
  h.store.append = () => { throw new Error("disk full"); };
  const looks = async () => { for (let i = 0; i < 10; i++) await h.observe(); return h.reads.length; };
  assert.equal(await looks(), 2, "again at once, then not before 2 s");
  h.clock.now += 2000; assert.equal(await looks(), 3);
  h.clock.now += 2000; assert.equal(await looks(), 3, "then 4 s");
  h.clock.now += 2000; assert.equal(await looks(), 4);
  h.store.append = append;
  h.clock.now += MIN; assert.equal(await looks(), 5);
  assert.deepEqual(h.texts(), [["prompt", "p"], ["done", "r"]]);
});

test("recorder: a turn that ended unseen in a working stretch nobody saw end before is read from the transcript", async (t) => {
  const h = setup(t), ann = h.world.people[0];
  await h.observe();
  Object.assign(ann, { state: "working", since: NOW - 9 * MIN });
  await h.observe();
  // the first turn ended with a subagent at work, which woke the agent before the next look
  h.turns = transcript(["go", "one", 5], ["", "two", 0]);
  Object.assign(ann, { state: "done", since: NOW, turn: 8 });
  await h.observe();
  h.event("done", "two", { prompt: "", turn: 8 });
  assert.deepEqual(h.texts(), [["prompt", "go"], ["done", "one"], ["done", "two"]]);
  const reads = h.reads.length;
  await h.observe(); await h.observe();
  assert.equal(h.reads.length, reads, "nothing new: not read again");
});
