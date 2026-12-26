import test from "node:test";
import assert from "node:assert/strict";
import { UsageService } from "../src/services/usage.js";

const MIN = 60_000;
const claude = (used, resets = null) => JSON.stringify({ type: "control_response", response: { subtype: "success", response: { rate_limits: { five_hour: { utilization: used, resets_at: resets } } } } });
const codex = JSON.stringify({ id: 2, result: { rateLimits: { primary: { usedPercent: 39, windowDurationMins: 10080, resetsAt: null } } } });
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

/** answers: app → { code, stdout } | Error | a promise; a made-up clock. */
function office(answers, opts = {}) {
  let now = 1_000_000_000, seq = 0; const waiting = new Map(), asked = [], states = [], logs = [];
  const timers = { setTimeout: (fn, ms) => { waiting.set(++seq, { fn, at: now + ms }); return seq; }, clearTimeout: (id) => waiting.delete(id) };
  const s = new UsageService({
    exec: async (machine, argv, o) => { asked.push({ machine, app: argv[4], at: now, argv, o }); const a = answers[argv[4]] ?? { code: 127, stdout: "" }; if (a instanceof Error) throw a; return a; },
    onChange: (l) => states.push(l), now: () => now, timers, log: (...a) => logs.push(a.join(" ")), ...opts,
  });
  const run = async (ms) => { const to = now + ms; for (;;) { const [id, t] = [...waiting].sort((a, b) => a[1].at - b[1].at)[0] ?? []; if (!t || t.at > to) break; now = Math.max(now, t.at); waiting.delete(id); t.fn(); await settle(); } now = to; };
  return { s, run, asked, states, logs, answers, get now() { return now; }, times: (app) => asked.filter((a) => a.app === app).map((a) => a.at), waiting };
}

test("asks here, one app after the other, five seconds after the start", async () => {
  const o = office({ claude: { code: 0, stdout: claude(28) }, codex: { code: 0, stdout: codex } }), t0 = o.now;
  o.s.start(); await o.run(4999); assert.equal(o.asked.length, 0);
  await o.run(1);
  assert.deepEqual(o.asked.map((a) => [a.app, a.machine, a.at - t0]), [["claude", null, 5000], ["codex", null, 5000], ["antigravity", null, 5000], ["kiro", null, 5000]]);
  const { argv, o: opts } = o.asked[0];
  assert.deepEqual([argv.slice(0, 2), argv[3]], [["sh", "-c"], "shinazabu-usage"]); assert.match(argv[2], /shinazabu-usage <app>/);
  assert.ok(Number(argv[5]) < opts.timeoutS && opts.timeoutS * 1000 < opts.waitMs, "each outer limit is the longer one");
  assert.deepEqual(o.states.at(-1).map((e) => [e.code, e.windows[0].left]), [["CODX", 61], ["CLDE", 72]]);
});

test("a second app waits for the first", async () => {
  let done; const o = office({ claude: new Promise((r) => { done = r; }) });
  o.s.start(); await o.run(5000); assert.deepEqual(o.asked.map((a) => a.app), ["claude"]);
  await o.run(10 * MIN); assert.deepEqual(o.asked.map((a) => a.app), ["claude"], "no second round beside the first");
  done({ code: 0, stdout: claude(1) }); await settle(); assert.equal(o.asked.length, 4);
});

test("every 5 minutes, Kiro 30, what is not installed 60", async () => {
  const o = office({ claude: { code: 0, stdout: claude(28) }, kiro: { code: 1, stdout: "" } });
  o.s.start(); await o.run(65 * MIN);
  const gaps = (app) => o.times(app).slice(1).map((t, i) => Math.round((t - o.times(app)[i]) / MIN));
  assert.ok(gaps("claude").length >= 11 && gaps("claude").every((g) => g === 5), gaps("claude").join());
  assert.deepEqual([gaps("kiro"), gaps("codex")], [[30, 30], [60]]);
  assert.equal(o.states.length, 1 + 0, "the same answer is no change");
});

test("a failure keeps the last value, which grows stale; a throw does not stop the round", async () => {
  const o = office({ claude: { code: 0, stdout: claude(28) }, codex: { code: 0, stdout: codex } });
  o.s.start(); await o.run(6000);
  o.answers.claude = new Error("secret someone@example.com"); o.answers.codex = { code: 0, stdout: "account acc-1 garbage" };
  await o.run(20 * MIN); assert.deepEqual(o.states.at(-1).map((e) => [e.code, e.stale]), [["CODX", false], ["CLDE", false]]);
  assert.ok(o.times("codex").length > 3);
  await o.run(15 * MIN); assert.deepEqual(o.states.at(-1).map((e) => [e.code, e.stale]), [["CODX", true], ["CLDE", true]]);
  for (const l of o.logs) assert.doesNotMatch(l, /example|acc-1/); assert.ok(o.logs.some((l) => l.includes("claude")));
});

test("a passed reset shows without a new answer; at the same number nothing is sent", async () => {
  const o = office({}); o.answers.claude = { code: 0, stdout: claude(90, new Date(o.now + 3 * MIN).toISOString()) };
  o.s.start(); await o.run(6000); assert.equal(o.states.at(-1)[0].windows[0].left, 10);
  await o.run(3 * MIN); assert.equal(o.times("claude").length, 1); assert.equal(o.states.at(-1)[0].windows[0].left, 100);
});

test("signed out for good: an account that loses its limits leaves", async () => {
  const o = office({ claude: { code: 0, stdout: claude(28) } }); o.s.start(); await o.run(6000);
  o.answers.claude = { code: 0, stdout: JSON.stringify({ type: "control_response", response: { subtype: "success", response: { rate_limits: null } } }) };
  await o.run(5 * MIN); assert.deepEqual(o.states.at(-1), []);
});

test("a program that was removed takes its entry with it", async () => {
  const o = office({ claude: { code: 0, stdout: claude(28) } }); o.s.start(); await o.run(6000);
  o.answers.claude = { code: 127, stdout: "" }; await o.run(5 * MIN); assert.deepEqual(o.states.at(-1), []);
});

test("stopped, or passive: silent", async () => {
  let done; const o = office({ claude: new Promise((r) => { done = r; }) });
  o.s.start(); await o.run(5000); o.s.stop(); done({ code: 0, stdout: claude(1) }); await settle(); await o.run(60 * MIN);
  assert.deepEqual([o.states.length, o.asked.length, o.waiting.size], [0, 1, 0]);
  const p = office({}, { passive: true }); p.s.start(); await p.run(60 * MIN); assert.equal(p.asked.length, 0);
});

test("the time left goes on between two answers, one state for each percent", async () => {
  const o = office({}); o.answers.claude = { code: 0, stdout: claude(20, new Date(o.now + 300 * MIN).toISOString()) };
  o.s.start(); await o.run(6000); assert.equal(o.states.at(-1)[0].windows[0].timeLeft, 100);
  const before = o.states.length; await o.run(60 * MIN); assert.equal(o.states.at(-1)[0].windows[0].timeLeft, 80); assert.equal(o.states.length - before, 20);
});
