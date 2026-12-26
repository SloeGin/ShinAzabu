import { test } from "node:test";
import assert from "node:assert/strict";
import { feedEvent, feedRaw, newWorld, overHerdr } from "./over-herdr.js";
import { readFileSync } from "node:fs";
import { ScreenAgents } from "../src/services/screen-agents.js";
import { Inbox } from "../src/services/inbox.js";
import { ANSWERED_SHOW_MS } from "../src/screen/approve.js";

const fx = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");
const ASK = fx("ask-bash.txt"), FLAT = fx("ask-bash-flat.txt"), BOXED = fx("ask-boxed-unreadable.txt");
const T = (address, state, extra = {}) => ({ address, status: { app: "claude-code", state }, state: "live", turn: 5, labels: {}, status_ms: 1000, ...extra });
const mk = (list, screens) => {
  const world = newWorld(); feedRaw(world, list);
  const calls = []; const clock = { t: 100000 };
  const core = { calls, async call(method, params) { calls.push({ method, params }); if (method === "terminal.read") return { text: typeof screens.cur === "function" ? screens.cur() : screens.cur }; if (method === "terminal.keys") return {}; if (method === "terminal.label") return {}; throw new Error("no " + method); } };
  const conversations = { async markSeen(a) { await core.call("terminal.label", { terminal: a, labels: { "herdr.seen": "5" } }); feedEvent(world, { type: "labels", terminal: a, data: { labels: { "herdr.seen": "5" } } }); } };
  const inbox = new Inbox({ agents: new ScreenAgents({ terminals: overHerdr(core) }), world, conversations, now: () => clock.t });
  return { world, core, calls, clock, inbox, conversations, keys: () => calls.filter((c) => c.method === "terminal.keys") };
};

test("blocked person with a readable ask -> entry with options", async () => {
  const s = { cur: ASK }; const { world, inbox, calls } = mk([T("t1", "blocked")], s);
  await inbox.tick();
  const [e] = world.inbox;
  assert.equal(e.kind, "ask"); assert.equal(e.readable, true); assert.equal(e.address, "t1"); assert.equal(e.since, 1000);
  assert.deepEqual(e.options.map((o) => [o.key, o.kind]), [["1", "yes"], ["2", "yes"], ["3", "no"]]);
  assert.match(e.question, /git push/);
  assert.deepEqual(calls[0].params, { terminal: "t1", lines: 60 });
});

test("unreadable -> readable:false, answer() sends nothing", async () => {
  const { world, inbox, keys } = mk([T("t1", "blocked")], { cur: BOXED });
  await inbox.tick();
  assert.equal(world.inbox[0].readable, false); assert.deepEqual(world.inbox[0].options, []);
  const r = await inbox.answer("t1", "yes");
  assert.equal(r.ok, false); assert.equal(keys().length, 0);
});

test("answer presses the key of the yes/no line, or an explicit option key", async () => {
  const m = mk([T("t1", "blocked")], { cur: ASK });
  await m.inbox.tick();
  assert.deepEqual(await m.inbox.answer("t1", "no", m.world.inbox[0].askId), { ok: true, key: "3" });
  assert.deepEqual(m.keys()[0].params, { terminal: "t1", keys: ["3"] });
  const m2 = mk([T("t1", "blocked")], { cur: ASK });
  await m2.inbox.tick(); await m2.inbox.answer("t1", "2", m2.world.inbox[0].askId);
  assert.deepEqual(m2.keys()[0].params.keys, ["2"]);
  const m3 = mk([T("t1", "blocked")], { cur: ASK });
  await m3.inbox.tick(); const r = await m3.inbox.answer("t1", "9", m3.world.inbox[0].askId);
  assert.equal(r.ok, false); assert.equal(m3.keys().length, 0);
});

test("answer re-reads and refuses if the ask changed", async () => {
  const s = { cur: ASK }; const m = mk([T("t1", "blocked")], s);
  await m.inbox.tick();
  s.cur = ASK.replaceAll("git push origin v1", "rm -rf /").replace("1. Yes", "1. Yes").replace("3. No", "3. No");
  s.cur = ASK.replace("2. Yes, and don't ask again for: git push:*", "2. Yes, and don't ask again for: rm:*");
  const r = await m.inbox.answer("t1", "yes", m.world.inbox[0].askId);
  assert.equal(r.ok, false); assert.equal(r.reason, "changed"); assert.equal(m.keys().length, 0);
  s.cur = BOXED; // went unreadable at the moment of the press
  assert.equal((await m.inbox.answer("t1", "yes", m.world.inbox[0].askId)).ok, false); assert.equal(m.keys().length, 0);
});

test("same screen asked again after an answer shows a new entry once the answered window passes", async () => {
  const m = mk([T("t1", "blocked")], { cur: ASK });
  await m.inbox.tick(); await m.inbox.answer("t1", "yes", m.world.inbox[0].askId);
  assert.equal(m.world.inbox.length, 0, "answered: hidden while the state catches up");
  m.clock.t += 5000; await m.inbox.tick();
  assert.equal(m.world.inbox.length, 0);
  m.clock.t += ANSWERED_SHOW_MS; await m.inbox.tick();
  assert.equal(m.world.inbox.length, 1); assert.equal(m.world.inbox[0].readable, true);
});

test("a re-ask with a new since shows at once", async () => {
  const m = mk([T("t1", "blocked")], { cur: ASK });
  await m.inbox.tick(); await m.inbox.answer("t1", "yes", m.world.inbox[0].askId);
  feedEvent(m.world, { type: "status", terminal: "t1", data: { status_ms: 2000 } });
  await m.inbox.tick();
  assert.equal(m.world.inbox.length, 1); assert.equal(m.world.inbox[0].since, 2000);
});

test("dialog gone after being read (answered in the terminal) hides the entry", async () => {
  const s = { cur: FLAT }; const m = mk([T("t1", "blocked")], s);
  await m.inbox.tick(); assert.equal(m.world.inbox.length, 1);
  s.cur = "● done\n"; m.clock.t += 600; await m.inbox.tick();
  assert.equal(m.world.inbox.length, 0);
});

test("done person -> done entry; markSeen removes it; ordering asks first by oldest", async () => {
  const m = mk([T("d1", "done", { status_ms: 10 }), T("a2", "blocked", { status_ms: 900 }), T("a1", "blocked", { status_ms: 500 })], { cur: ASK });
  await m.inbox.tick();
  assert.deepEqual(m.world.inbox.map((e) => [e.address, e.kind]), [["a1", "ask"], ["a2", "ask"], ["d1", "done"]]);
  await m.conversations.markSeen("d1");
  await m.inbox.tick();
  assert.deepEqual(m.world.inbox.map((e) => e.address), ["a1", "a2"]);
});

test("identical options but a different question -> no keys", async () => {
  const s = { cur: ASK }; const m = mk([T("t1", "blocked")], s);
  await m.inbox.tick();
  const id = m.world.inbox[0].askId;
  s.cur = ASK.replaceAll("git push origin v1", "rm -rf /");
  const r = await m.inbox.answer("t1", "yes", id);
  assert.equal(r.ok, false); assert.equal(r.reason, "changed"); assert.equal(m.keys().length, 0);
  assert.match(m.world.inbox[0].question, /rm -rf/);
  assert.equal((await m.inbox.answer("t1", "yes")).ok, false); // missing askId refuses
  assert.equal(m.keys().length, 0);
});

test("a refresh interleaved with answer() does not leave the entry busy", async () => {
  const s = { cur: ASK }; const m = mk([T("t1", "blocked")], s);
  await m.inbox.tick();
  const id = m.world.inbox[0].askId;
  let release; const gate = new Promise((r) => (release = r));
  const orig = m.core.call.bind(m.core); let n = 0;
  m.core.call = async (method, params) => { if (method === "terminal.read" && ++n === 1) await gate; return orig(method, params); };
  m.clock.t += 1000;
  const tick = m.inbox.tick();           // refresh starts, blocked in its read
  const ans = m.inbox.answer("t1", "yes", id); // answer sets busy meanwhile
  await new Promise((r) => setImmediate(r)); release();
  await Promise.all([tick, ans]);
  assert.equal(m.keys().length, 1);
  assert.equal(m.inbox.entries.get("t1").busy, false);
  assert.equal(m.world.inbox.length, 0, "answered card hidden");
});

test("re-ask with the same since but a different screen inside the answered window shows at once", async () => {
  const s = { cur: ASK }; const m = mk([T("t1", "blocked")], s);
  await m.inbox.tick(); await m.inbox.answer("t1", "yes", m.world.inbox[0].askId);
  assert.equal(m.world.inbox.length, 0);
  s.cur = ASK.replaceAll("git push origin v1", "git push --force");
  m.clock.t += 1500; await m.inbox.tick();
  assert.equal(m.world.inbox.length, 1); assert.match(m.world.inbox[0].question, /--force/);
});

const codexBlocked = () => T("t1", "blocked", { status: { app: "codex", state: "blocked" } });
const commandOptions = "\n\n› 1. Yes, proceed (y)\n  2. No, and tell Codex what to do differently (esc)";
test("Codex approvals show and recheck the whole command, including changes above the last six lines", async () => {
  const dialog = [
    "Would you like to run the following command?", "", "Environment: local", "",
    "Reason: 新远端为空。", "仅推送 main 吗？", "", "$ set -e", "  test -z \"$(git status --porcelain)\"",
    ...Array.from({ length: 65 }, (_, i) => "  echo " + i),
    "git update-ref refs/heads/main new old", "git push public main", "git status --short --branch",
  ].join("\n");
  const s = { cur: "earlier output\n" + dialog + commandOptions };
  const m = mk([codexBlocked()], s);
  await m.inbox.tick();
  const [e] = m.world.inbox;
  assert.ok(m.calls[0].params.lines > 75);
  assert.equal(e.question, dialog);
  assert.equal(e.options.length, 2);
  s.cur = s.cur.replace("set -e", "set +e");
  assert.deepEqual(await m.inbox.answer("t1", "yes", e.askId), { ok: false, reason: "changed" });
  assert.equal(m.keys().length, 0);
  assert.match(m.world.inbox[0].question, /set \+e/);
});

test("Codex with only a command tail cannot be approved using a previous dialog's header", async () => {
  const s = { cur: "Would you like to run the following command?\n$ previous" + commandOptions + "\npartial command" + commandOptions };
  const m = mk([codexBlocked()], s);
  await m.inbox.tick();
  assert.equal(m.world.inbox[0].readable, false);
  assert.deepEqual(m.world.inbox[0].options, []);
});

test("Codex wrapped command heading and options keep the reason and exclude earlier output", async () => {
  const dialog = "Would you like to run the\n  following command?\n\nReason: 检查状态\n\n$ git status";
  const s = { cur: "old output\n" + dialog + commandOptions.replace("do differently", "\n     do differently") };
  const m = mk([codexBlocked()], s);
  await m.inbox.tick();
  assert.equal(m.world.inbox[0].question, dialog);
});

const SEC = (state) => T("s1", state, { labels: { "shinazabu.secretary": "k1" } });

test("secretary: its ask is an inbox entry that answer() accepts", async () => {
  const m = mk([SEC("blocked")], { cur: ASK });
  m.world.setSecretaryKey("k1");
  await m.inbox.tick();
  const [e] = m.world.inbox;
  assert.deepEqual([e.address, e.kind, e.readable], ["s1", "ask", true]);
  assert.deepEqual(await m.inbox.answer("s1", "yes", e.askId), { ok: true, key: "1" });
  assert.deepEqual(m.keys()[0].params, { terminal: "s1", keys: ["1"] });
  assert.equal(m.world.inbox.length, 0);
});

test("secretary: a finished turn of its makes no entry", async () => {
  const m = mk([SEC("done"), T("d1", "done")], { cur: ASK });
  m.world.setSecretaryKey("k1");
  await m.inbox.tick();
  assert.deepEqual(m.world.inbox.map((e) => e.address), ["d1"]);
});

test("a waiting plan is an ask without buttons, and its screen is never read for options", async () => {
  const { world, inbox, calls, keys } = mk([T("t1", "done")], { cur: ASK });
  world.setPlanWaiting("t1", true);
  await inbox.tick();
  assert.deepEqual(world.inbox, [{ address: "t1", kind: "ask", plan: true, since: 1000, question: "", askId: null, options: [], readable: false }]);
  assert.equal(calls.length, 0);
  assert.equal((await inbox.answer("t1", "yes", "x")).ok, false);
  assert.equal(keys().length, 0);
});
