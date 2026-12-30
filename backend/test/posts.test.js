import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { Posts, MAX_POSTS, SETTLE_MS, ASK_WAIT_MS, POSTS_GONE_MS } from "../src/services/posts.js";

function harness({ replies = [], ...options } = {}) {
  let now = 1000, id = 0;
  const q = new Map();
  const timers = { setTimeout: (fn, ms) => { const k = ++id; q.set(k, { fn, at: now + ms }); return k; }, clearTimeout: (k) => q.delete(k) };
  const state = { people: [], inbox: [] };
  const versions = {};
  const world = { get: () => state, setPostsVersion: (a, v) => { versions[a] = v; } };
  let n = 0;
  const fetchReply = async () => ({ markdown: replies[n++] ?? `reply ${n}`, source: "transcript" });
  const posts = new Posts({ world, fetchReply, now: () => now, timers, ...options });
  const set = (st, since) => { state.people = [{ address: "t1", state: st, since }]; posts.observe(state); };
  const advance = async (ms) => { now += ms; for (const [k, t] of [...q]) if (t.at <= now) { q.delete(k); t.fn(); } for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r)); };
  return { posts, state, versions, set, advance };
}

test("posts: done and ask transitions are recorded newest first; the first look records nothing", async () => {
  const h = harness({ replies: ["first answer", "second answer"] });
  h.set("working", 1);                              // first look
  await h.advance(SETTLE_MS);
  assert.equal(h.versions.t1, undefined);
  h.set("done", 2); await h.advance(SETTLE_MS);
  h.set("working", 3);
  h.state.inbox = [{ address: "t1", question: "Run rm -rf build?" }];
  h.set("blocked", 4); await h.advance(ASK_WAIT_MS);
  h.set("working", 5); h.set("idle", 6); await h.advance(SETTLE_MS);   // working → idle is a finished turn too
  const l = await h.posts.list("t1");
  assert.deepEqual(l.map((p) => p.kind), ["done", "blocked", "done"]);
  assert.equal(l[0].markdown, "second answer");
  assert.match(l[1].markdown, /Run rm -rf build\?/);
  assert.equal(l[2].markdown, "first answer");
  assert.equal(h.versions.t1, 3);
});

test("posts: at most MAX_POSTS per agent", async () => {
  const h = harness();
  h.set("idle", 0);
  for (let i = 0; i < MAX_POSTS + 3; i++) { h.set("working", 10 + 2 * i); h.set("done", 11 + 2 * i); await h.advance(SETTLE_MS); }
  assert.equal((await h.posts.list("t1")).length, MAX_POSTS);
});

test("posts: nothing recorded yet for a settled agent → its current reply becomes the first post (once)", async () => {
  const h = harness({ replies: ["the last reply"] });
  h.set("done", 7);
  const [a, b] = await Promise.all([h.posts.list("t1"), h.posts.list("t1")]);
  assert.equal(a.length, 1); assert.equal(b.length, 1);
  assert.equal(a[0].markdown, "the last reply");
  assert.equal((await h.posts.list("t1")).length, 1);
});

test("posts: the person's prompts are kept (office sends and the transcript's), once each, between the answers", async () => {
  const h = harness();
  let reply = { markdown: "first answer", source: "transcript", prompt: "看一下 README" };
  h.posts.fetchReply = async () => reply;
  h.set("idle", 1);
  h.posts.addPrompt("t1", "看一下 README");               // sent from the office
  h.set("working", 2); h.set("done", 3); await h.advance(SETTLE_MS);
  reply = { markdown: "second answer", source: "transcript", prompt: "再跑一遍测试" };   // typed in the terminal
  h.set("working", 4); h.set("done", 5); await h.advance(SETTLE_MS);
  const l = await h.posts.list("t1");
  assert.deepEqual(l.map((p) => [p.kind, p.markdown]), [["done", "second answer"], ["prompt", "再跑一遍测试"], ["done", "first answer"], ["prompt", "看一下 README"]]);
  assert.equal(l[3].source, "office"); assert.equal(l[1].source, "transcript");
  for (let i = 0; i < 8; i++) { reply = { markdown: `a${i}`, prompt: `q${i}` }; h.set("working", 10 + 2 * i); h.set("done", 11 + 2 * i); await h.advance(SETTLE_MS); }
  const after = await h.posts.list("t1");
  assert.equal(after.filter((p) => p.kind !== "prompt").length, MAX_POSTS, "still the newest 5 answers");
  assert.ok(after.length <= MAX_POSTS * 2);
});

test("lastPrompt: the newest typed user line, skipping tool results and meta lines", async () => {
  const { lastPrompt } = await import("../src/screen/reply.js");
  const j = [
    { type: "user", message: { content: "old question" } },
    { type: "assistant", message: { content: [{ type: "text", text: "a" }] } },
    { type: "user", message: { content: [{ type: "text", text: "新的问题" }] } },
    { type: "assistant", message: { content: [{ type: "tool_use", id: "x" }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "x" }] } },
    { type: "user", isMeta: true, message: { content: "<system-reminder>…" } },
    { type: "user", message: { content: "<command-name>/clear</command-name>" } },
  ].map((o) => JSON.stringify(o)).join("\n");
  assert.equal(lastPrompt(j), "新的问题");
  assert.equal(lastPrompt(""), "");
});

test("posts: an agent that only reports done (Codex) gets a post per finished turn while nobody looks (turn goes up, state stays done)", async () => {
  const h = harness({ replies: ["turn 1", "turn 2", "turn 3"] });
  const set = (st, since, turn) => { h.state.people = [{ address: "t1", state: st, since, turn }]; h.posts.observe(h.state); };
  set("idle", 1, 0);                                 // first look
  set("done", 2, 1); await h.advance(SETTLE_MS);     // idle → done: a post
  set("done", 3, 2); await h.advance(SETTLE_MS);     // still done (not looked at), next turn finished
  set("done", 3, 3); await h.advance(SETTLE_MS);     // even with the same since: the turn counts
  set("done", 3, 3); await h.advance(SETTLE_MS);     // nothing new: no post
  const l = await h.posts.list("t1");
  assert.deepEqual(l.map((p) => p.markdown), ["turn 3", "turn 2", "turn 1"]);
});

test("posts: an agent that drops out for a moment keeps its posts, and the turn it finished meanwhile is still recorded", async () => {
  const h = harness({ replies: ["turn 1", "turn 2"] });
  const set = (people) => { h.state.people = people; h.posts.observe(h.state); };
  const ag = (st, since, turn) => [{ address: "t1", state: st, since, turn }];
  set(ag("idle", 1, 0));                                   // first look
  set(ag("working", 2, 0)); set(ag("done", 3, 1)); await h.advance(SETTLE_MS);
  set(ag("working", 4, 1));
  set([]);                                                 // status blinked: not an agent for a moment
  set(ag("done", 5, 2)); await h.advance(SETTLE_MS);       // back, already done: working → (gap) → done is a turn
  const l = await h.posts.list("t1");
  assert.deepEqual(l.map((p) => p.markdown), ["turn 2", "turn 1"]);
});

test("posts: a gone agent's posts are dropped only after it has been gone a while", async () => {
  const h = harness();
  const set = (people) => { h.state.people = people; h.posts.observe(h.state); };
  set([{ address: "t1", state: "idle", since: 1, turn: 0 }]);
  set([{ address: "t1", state: "done", since: 2, turn: 1 }]); await h.advance(SETTLE_MS);
  set([]); await h.advance(60_000); set([]);
  assert.equal(h.posts.byAddr.get("t1")?.length, 1, "kept through a short absence");
  await h.advance(POSTS_GONE_MS); set([]);
  assert.equal(h.posts.byAddr.has("t1"), false, "dropped after POSTS_GONE_MS");
  h.state.people = [{ address: "t1", state: "working", since: 99, turn: 5 }];
  assert.deepEqual(await h.posts.list("t1"), [], "back working with nothing recorded: no posts");
});

test("clampHistory: an integer 1–20, the default when absent", async () => {
  const { clampHistory } = await import("../src/services/posts.js");
  assert.equal(clampHistory(undefined), MAX_POSTS);
  assert.equal(clampHistory(null), MAX_POSTS);
  assert.equal(clampHistory("x"), MAX_POSTS);
  assert.equal(clampHistory(0), 1);
  assert.equal(clampHistory(99), 20);
  assert.equal(clampHistory("12"), 12);
  assert.equal(clampHistory(7.4), 7);
});

function historyHarness({ state = "done", turns, max }) {
  const st = { people: [{ address: "t1", state, since: 9 }], inbox: [] };
  const world = { get: () => st, setPostsVersion: () => {} };
  const asked = [];
  let now = 10_000;
  const fetchHistory = async (a, n) => { asked.push(n); return turns.slice(0, n); };
  const posts = new Posts({ world, fetchReply: async () => ({ markdown: turns[0].reply, source: "transcript", prompt: turns[0].prompt }), fetchHistory, now: () => now, max });
  return { posts, st, asked };
}
const T = (i, last = false) => ({ prompt: `p${i}`, promptAt: i * 100, reply: `r${i}`, at: i * 100 + 50, last });

test("posts: after a restart the first list fills in the transcript's older turns, the seeded last one once", async () => {
  const turns = [T(5, true), T(4), T(3), T(2), T(1)];
  const h = historyHarness({ turns, max: 3 });
  const l = await h.posts.list("t1");
  assert.deepEqual(l.map((p) => p.markdown), ["r5", "p5", "r4", "p4", "r3", "p3"]);
  assert.deepEqual(h.asked, [3]);
  await h.posts.list("t1");
  assert.deepEqual(h.asked, [3], "filled once for this setting");
});

test("posts: a changed setting trims at the next list, and a larger one fills in more from the transcript", async () => {
  const turns = Array.from({ length: 10 }, (_, i) => T(10 - i, i === 0));
  let max = 2;
  const h = historyHarness({ turns, max: () => max });
  assert.equal((await h.posts.list("t1")).filter((p) => p.kind === "done").length, 2);
  max = 6;
  const l = await h.posts.list("t1");
  assert.deepEqual(l.filter((p) => p.kind === "done").map((p) => p.markdown), ["r10", "r9", "r8", "r7", "r6", "r5"]);
  assert.deepEqual(h.asked, [2, 6]);
  max = 1;
  assert.deepEqual((await h.posts.list("t1")).map((p) => p.markdown), ["r10", "p10"]);
  assert.deepEqual(h.asked, [2, 6], "a smaller setting reads nothing");
});

test("posts: a working agent's last transcript turn is not a finished reply", async () => {
  const h = historyHarness({ state: "working", turns: [T(3, true), T(2)], max: 5 });
  assert.deepEqual((await h.posts.list("t1")).map((p) => p.markdown), ["p3", "r2", "p2"]);
});

test("posts: the same prompt sent twice stays twice; a recorded one stands for the newest only", async () => {
  const turns = [{ prompt: "commit", promptAt: 300, reply: "r2", at: 350, last: true }, { prompt: "commit", promptAt: 100, reply: "r1", at: 150 }];
  const h = historyHarness({ turns, max: 5 });
  assert.deepEqual((await h.posts.list("t1")).map((p) => p.markdown), ["r2", "commit", "r1", "commit"]);
});

test("posts: check after the terminal view — another session drops the posts and reads its history again; the same session keeps them", async () => {
  const st = { people: [{ address: "t1", state: "done", since: 9 }], inbox: [] };
  let session = "A", turns = [T(2, true), T(1)], calls = 0;
  const posts = new Posts({
    world: { get: () => st, setPostsVersion: () => {} }, now: () => 10_000, max: 5,
    fetchReply: async () => ({ markdown: turns[0].reply, source: "transcript", prompt: turns[0].prompt }),
    fetchHistory: async (a, n) => { calls++; return { session, turns: turns.slice(0, n) }; },
  });
  assert.deepEqual((await posts.list("t1")).map((p) => p.markdown), ["r2", "p2", "r1", "p1"]);
  assert.equal(calls, 1);
  // same session: one read to compare, the posts stay
  assert.deepEqual((await posts.list("t1", { check: true })).map((p) => p.markdown), ["r2", "p2", "r1", "p1"]);
  assert.equal(calls, 2);
  // resumed another session in the terminal
  session = "B"; turns = [{ prompt: "q9", promptAt: 900, reply: "a9", at: 950, last: true }, { prompt: "q8", promptAt: 800, reply: "a8", at: 850 }];
  assert.deepEqual((await posts.list("t1")).map((p) => p.markdown), ["r2", "p2", "r1", "p1"], "a plain list does not look");
  assert.deepEqual((await posts.list("t1", { check: true })).map((p) => p.markdown), ["a9", "q9", "a8", "q8"]);
  assert.equal(calls, 3, "the read that compared is the one the history is built from");
});

test("posts: the reply seeded when a panel opens takes its transcript turn's time, not the moment it was read", async () => {
  const turns = [{ prompt: "q2", promptAt: 2000, reply: "r2", at: 2500, last: true }, { prompt: "q1", promptAt: 1000, reply: "r1", at: 1500 }];
  const h = historyHarness({ turns, max: 5 });
  const l = await h.posts.list("t1");
  assert.deepEqual(l.map((p) => [p.markdown, p.at]), [["r2", 2500], ["q2", 2000], ["r1", 1500], ["q1", 1000]]);
  assert.ok(l.every((p) => !("seeded" in p)), "the mark stays inside");
});

test("posts: a history read that failed (another machine still connecting) is tried again at the next list", async () => {
  const turns = [T(3, true), T(2), T(1)];
  const h = historyHarness({ turns, max: 3 });
  let fail = true;
  const read = h.posts.fetchHistory;
  h.posts.fetchHistory = async (a, n) => (fail ? null : read(a, n));
  assert.deepEqual((await h.posts.list("t1")).map((p) => p.markdown), ["r3", "p3"], "the current reply only");
  fail = false;
  assert.deepEqual((await h.posts.list("t1")).map((p) => p.markdown), ["r3", "p3", "r2", "p2", "r1", "p1"]);
  assert.deepEqual(h.asked, [3]);
  await h.posts.list("t1");
  assert.deepEqual(h.asked, [3], "filled once it was read");
});

test("Codex redraws keep one post per completion, including when seeded from history", async () => {
  const h = harness();
  const set = (state, since, turn) => {
    h.state.people = [{ address: "t1", app: "codex", state, since, turn }];
    h.posts.observe(h.state);
  };
  let at = 550;
  h.posts.fetchHistory = async () => ({ session: "abc", turns: [T(5, true)] });
  h.posts.fetchReply = async () => ({ source: "transcript", markdown: "r5", prompt: "p5", at });
  set("idle", 1, 1);
  await h.posts.list("t1");
  set("done", 2, 2); await h.advance(SETTLE_MS);
  set("done", 3, 3); await h.advance(SETTLE_MS);
  assert.deepEqual((await h.posts.list("t1")).map((p) => p.markdown), ["r5", "p5"]);
  at = 650;
  set("done", 4, 4); await h.advance(SETTLE_MS);
  assert.equal((await h.posts.list("t1")).filter((p) => p.kind === "done").length, 2);
});

test("Codex welcome screen is empty and screen redraws do not duplicate the same answer", async () => {
  const h = harness();
  const p = { address: "t1", app: "codex", state: "idle", turn: 1 };
  h.state.people = [p];
  h.posts.observe(h.state);
  let markdown = "";
  let reads = 0;
  h.posts.fetchHistory = async () => { reads++; return null; };
  h.posts.fetchReply = async (_, { rollout }) => {
    if (!markdown) assert.equal(rollout, null);
    return { source: "screen", markdown };
  };
  assert.deepEqual(await h.posts.list("t1"), []);
  assert.equal(reads, 1);
  markdown = "支持！";
  for (const state of ["working", "idle", "done"]) {
    Object.assign(p, { state, since: state, turn: p.turn + 1 });
    h.posts.observe(h.state); await h.advance(SETTLE_MS);
  }
  assert.equal((await h.posts.list("t1")).length, 1);
});

test("fresh Antigravity agent on welcome screen has empty chat history until it completes a turn", async () => {
  const h = harness();
  const p = { address: "t47", app: "antigravity", state: "idle", turn: 0 };
  h.state.people = [p];
  h.posts.observe(h.state);
  let history = null, reads = 0;
  h.posts.fetchHistory = async () => { reads++; return history; };
  h.posts.fetchReply = async (_, { rollout }) => {
    const latest = (rollout === undefined ? history : rollout)?.turns?.[0];
    if (latest?.last) return { source: "transcript", markdown: latest.reply, prompt: latest.prompt, at: latest.at };
    return { source: "screen", markdown: "" };
  };
  assert.deepEqual(await h.posts.list("t47"), []);
  assert.equal(reads, 1);
  // Once the agent completes its first turn, its transcript fills without duplicating the reply.
  history = { session: "new-1", turns: [{ prompt: "hello", promptAt: 2000, reply: "hi!", at: 2050, last: true }] };
  Object.assign(p, { state: "working", since: 1, turn: 0 }); h.posts.observe(h.state);
  Object.assign(p, { state: "done", since: 2, turn: 1 }); h.posts.observe(h.state);
  await h.advance(SETTLE_MS);
  const l = await h.posts.list("t47");
  assert.deepEqual(l.map((x) => [x.kind, x.markdown]), [["done", "hi!"], ["prompt", "hello"]]);
});

test("posts: a Claude turn that ended and was followed by the next between two looks is recorded too (a subagent woke the agent)", async () => {
  const h = harness();
  const T0 = 100_000, turns = [{ prompt: "go", promptAt: T0, reply: "one", at: T0 + 10, last: true }];
  const look = (state, since, background = null) => { h.state.people = [{ address: "t1", app: "claude-code", state, since, turn: 7, background }]; h.posts.observe(h.state); };
  h.posts.fetchReply = async () => ({ markdown: turns[0].reply, source: "transcript", prompt: turns[0].prompt || null });
  h.posts.fetchHistory = async () => ({ session: "s1", turns: turns.map((t, i) => ({ ...t, last: i === 0 })) });
  const kinds = async () => (await h.posts.list("t1")).map((p) => p.kind === "prompt" ? `> ${p.text}` : p.markdown);
  await h.advance(T0);
  look("working", 1);
  look("done", T0 + 12, "2 agents still running"); await h.advance(SETTLE_MS);
  assert.deepEqual(await kinds(), ["one", "> go"]);
  // two more turns ended before the next look: done all along, only the turn's end differs
  turns.unshift({ prompt: "", promptAt: null, reply: "two", at: T0 + 2000 });
  turns.unshift({ prompt: "", promptAt: null, reply: "three", at: T0 + 3000 });
  await h.advance(3000);
  look("done", T0 + 3002, "1 agent still running"); await h.advance(SETTLE_MS);
  assert.deepEqual(await kinds(), ["three", "two", "one", "> go"]);
  // nothing new: nothing recorded
  look("done", T0 + 3002, "1 agent still running"); await h.advance(SETTLE_MS);
  assert.equal((await kinds()).length, 4);
});

// ---- onRecord: what the secretary's recorder is told ----
function recording(options = {}) {
  const events = [];
  const h = harness({ onRecord: (e) => events.push(e), ...options });
  const look = (state, turn, more = {}) => {
    h.state.people = state ? [{ address: "t1", name: "Ann", app: "claude-code", room: "r1", state, since: turn * 10, turn, ...more }] : [];
    h.posts.observe(h.state);
  };
  return { ...h, events, look };
}
const ANN = { address: "t1", name: "Ann", app: "claude-code", room: "r1" };

test("onRecord: a finished turn is one event with its reply and prompt, at the time it ended", async () => {
  const h = recording();
  h.posts.fetchReply = async () => ({ markdown: "all green", source: "transcript", prompt: "run the tests", promptAt: 400, endedAt: 900 });
  h.look("working", 1); h.look("done", 2); await h.advance(SETTLE_MS);
  assert.deepEqual(h.events, [{ kind: "done", person: ANN, text: "all green", source: "transcript", at: 1000, turn: 2, prompt: "run the tests", promptAt: 400, endedAt: 900 }]);
  assert.equal((await h.posts.list("t1"))[0].at, 1000 + SETTLE_MS, "the post keeps its own time");
});

test("onRecord: a settled agent's reply or ask read because its panel opened is not an event", async () => {
  for (const state of ["done", "blocked"]) {
    const h = recording();
    h.state.inbox = [{ address: "t1", question: "Run it?" }];
    h.look(state, 2);
    assert.equal((await h.posts.list("t1")).length, 1);
    await h.advance(SETTLE_MS + ASK_WAIT_MS);
    assert.deepEqual(h.events, []);
  }
});

test("onRecord: a panel opened between a turn's end and the read does not swallow the event", async () => {
  const h = recording({ replies: ["the answer", "the answer"] });
  h.look("working", 1); h.look("done", 2);
  await h.posts.list("t1");
  assert.deepEqual(h.events, []);
  await h.advance(SETTLE_MS);
  assert.deepEqual(h.events.map((e) => [e.kind, e.text]), [["done", "the answer"]]);
  assert.equal((await h.posts.list("t1")).length, 1);
});

test("onRecord: an agent gone before its reply was read keeps the name and space it had when the turn ended", async () => {
  const h = recording();
  h.posts.fetchReply = async () => { throw new Error("no such terminal"); };
  h.look("working", 1); h.look("done", 2); h.look(null);
  await h.advance(SETTLE_MS);
  assert.deepEqual(h.events, [{ kind: "done", person: ANN, text: "", source: null, at: 1000, turn: 2, prompt: null, promptAt: null, endedAt: null }]);
});

test("onRecord: an agent moved or renamed before the read is reported as it was", async () => {
  const h = recording();
  h.look("working", 1); h.look("done", 2); h.look("done", 2, { room: "r2", name: "Bob" });
  await h.advance(SETTLE_MS);
  assert.deepEqual(h.events.map((e) => e.person), [ANN]);
});

test("onRecord: the same prompt sent twice from the office is two events, though one post", async () => {
  const h = recording();
  h.look("idle", 1);
  h.posts.addPrompt("t1", "continue"); h.posts.addPrompt("t1", " continue ");
  assert.deepEqual(h.events.map((e) => [e.kind, e.text, e.source, e.person]), [["prompt", "continue", "office", ANN], ["prompt", "continue", "office", ANN]]);
  assert.equal(h.posts.byAddr.get("t1").length, 1);
});

test("onRecord: an ask is an event with its question, at the time it began", async () => {
  const h = recording();
  h.look("working", 1); h.look("blocked", 1);
  h.state.inbox = [{ address: "t1", question: "Run ```rm```?" }];
  await h.advance(ASK_WAIT_MS);
  assert.deepEqual(h.events, [{ kind: "blocked", person: ANN, text: "Run ```rm```?", source: "ask", at: 1000, turn: 1 }]);
});

test("onRecord: Codex's welcome screen is no turn; another app's unreadable reply is", async () => {
  for (const [app, n] of [["codex", 0], ["antigravity", 0], ["kiro", 1]]) {
    const h = recording();
    h.posts.fetchReply = async () => ({ markdown: " \n", source: "screen" });
    h.look("idle", 0, { app }); h.look("done", 1, { app }); await h.advance(SETTLE_MS);
    assert.deepEqual(h.events.map((e) => e.text), Array(n).fill(""), app);
  }
});

test("onRecord: one that throws leaves the posts as they are", async () => {
  const h = recording({ onRecord: () => { throw new Error("disk full"); } });
  h.posts.fetchReply = async () => ({ markdown: "answer", source: "transcript" });
  h.look("working", 1);
  h.posts.addPrompt("t1", "go");
  h.look("done", 2); await h.advance(SETTLE_MS);
  h.look("blocked", 2); await h.advance(ASK_WAIT_MS);
  assert.deepEqual((await h.posts.list("t1")).map((p) => p.kind), ["blocked", "done", "prompt"]);
});

test("posts: the secretary's turns, prompts and panel work as an agent's", async () => {
  const told = [];
  const h = harness({ replies: ["the list is ready"], onRecord: (e) => told.push(e) });
  const set = (state, since) => { h.state.secretary = { person: { address: "s1", kind: "secretary", app: "claude-code", state, since, turn: 1 } }; h.posts.observe(h.state); };
  set("working", 1);
  h.posts.addPrompt("s1", "standup please");
  set("done", 2); await h.advance(SETTLE_MS);
  assert.deepEqual((await h.posts.list("s1")).map((p) => p.markdown), ["the list is ready", "standup please"]);
  assert.equal(h.versions.s1, 2);
  // the recorder is told who it is, and leaves it out
  assert.deepEqual(told.map((e) => [e.kind, e.person.kind]), [["prompt", "secretary"], ["done", "secretary"]]);
});

test("posts: a plan that starts or stops waiting is no new post; the reply that brought it is", async () => {
  const told = [], h = harness({ replies: ["the plan", "answer"], onRecord: (e) => told.push(e.kind) });
  const set = (state, plan, turn = 1, since = 2) => { h.state.people = [{ address: "t1", state, since, turn, ...(plan ? { plan } : {}) }]; h.posts.observe(h.state); };
  set("working", false, 0, 1);
  set("done", false); await h.advance(SETTLE_MS);
  set("blocked", true); await h.advance(ASK_WAIT_MS);
  set("done", false); await h.advance(SETTLE_MS);
  assert.deepEqual((await h.posts.list("t1")).map((p) => [p.kind, p.markdown]), [["done", "the plan"]]);
  assert.deepEqual(told, ["done"]);
});
test("posts: the first list of an agent whose plan waits shows its reply, not an ask", async () => {
  const h = harness({ replies: ["the plan"] });
  h.state.people = [{ address: "t1", state: "blocked", plan: true, since: 2, turn: 1 }]; h.posts.observe(h.state);
  assert.deepEqual((await h.posts.list("t1")).map((p) => [p.kind, p.markdown]), [["done", "the plan"]]);
});

test("posts: an answer to the agent's question is a post of its own, not the prompt again", async () => {
  const h = harness(), P = "Ask me", A = "Which drink? → Coffee", B = "Milk? → No";
  let reply = { markdown: "Coffee", source: "transcript", prompt: `${P}\n\n${A}` };
  h.posts.fetchReply = async () => reply;
  h.set("working", 1); h.posts.addPrompt("t1", P);
  h.state.inbox = [{ address: "t1", question: "Which drink?", ask: { kind: "question" } }];
  h.set("blocked", 2); await h.advance(ASK_WAIT_MS); h.set("working", 3); h.set("done", 4); await h.advance(SETTLE_MS);
  const of = async () => (await h.posts.list("t1")).map((p) => [p.kind, p.markdown]).reverse();
  const first = [["prompt", P], ["blocked", "Which drink?"], ["prompt", A], ["done", "Coffee"]];
  assert.deepEqual(await of(), first);
  assert.deepEqual((await h.posts.list("t1")).map((p) => [p.question, "full" in p]), [[undefined, false], [undefined, false], [true, false], [undefined, false]]);
  // the same turn read again adds nothing; one more answer in it adds only that
  h.posts.addPrompt("t1", reply.prompt, { source: "transcript" }); assert.deepEqual(await of(), first);
  h.posts.addPrompt("t1", `${reply.prompt}\n\n${B}`, { source: "transcript" }); assert.deepEqual((await of()).at(-1), ["prompt", B]);
  // the same words sent again are a new prompt
  h.posts.addPrompt("t1", P); assert.deepEqual((await of()).at(-1), ["prompt", P]);
  h.posts.addPrompt("t1", reply.prompt, { source: "transcript" }); assert.deepEqual((await of()).at(-1), ["prompt", A]);
});
test("posts: the transcript's turns are not added again beside a prompt kept in parts", async () => {
  const h = harness(), full = "Ask me\n\nWhich? → A";
  h.posts.fetchReply = async () => ({ markdown: "A", source: "transcript", prompt: full });
  h.posts.fetchHistory = async () => ({ session: "s", turns: [{ prompt: full, promptAt: 5, reply: "A", at: 6, last: true }] });
  h.set("working", 1); h.posts.addPrompt("t1", "Ask me"); h.set("done", 2); await h.advance(SETTLE_MS);
  assert.deepEqual((await h.posts.list("t1")).map((p) => p.markdown), ["A", "Which? → A", "Ask me"]);
});

test("posts: a question the agent does not wait for is its reply, recorded once", async () => {
  const events = [], h = harness({ replies: ["Which?\n- A", "Which?\n- A"], onRecord: (e) => events.push(e.kind) });
  h.set("working", 1);
  h.state.inbox = [{ address: "t1", question: "Which?", ask: { kind: "question", later: true } }];
  h.set("blocked", 2); await h.advance(ASK_WAIT_MS + SETTLE_MS);
  assert.deepEqual((await h.posts.list("t1")).map((p) => [p.kind, p.markdown]), [["done", "Which?\n- A"]]); assert.deepEqual(events, ["done"]);
});
