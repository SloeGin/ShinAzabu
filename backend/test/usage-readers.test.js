import test from "node:test";
import assert from "node:assert/strict";
import { READERS, rank } from "../src/services/usage-readers.js";

const reader = (app) => READERS.find((r) => r.app === app), J = JSON.stringify;
const read = (app, answer) => reader(app).parse(typeof answer === "string" ? answer : J(answer));
const T = Date.parse("2026-12-26T00:50:00Z"), W = Date.parse("2026-12-30T15:00:00Z");
const claude = (rate_limits) => ({ type: "control_response", response: { subtype: "success", request_id: "u", response: { subscription_type: "x", rate_limits } } });
const codex = (limits, id = "codex") => ({ id: 2, result: { rateLimitsByLimitId: { [id]: { limitId: id, ...limits } } } });
const agy = (...buckets) => ({ status: "SUCCESS", command: { name: "usage", data: { groups: [{ buckets: buckets.slice(0, 2) }, { buckets: buckets.slice(2) }] } } });
const kiro = (b, more = {}) => ({ jsonrpc: "2.0", id: 3, result: { success: true, data: { billingCycleReset: "2027-01-01", usageBreakdowns: [{ resourceType: "CREDIT", used: 0.93, limit: 50, hasLimit: true, ...b }], ...more } } });

test("the four apps, their codes and their pace", () => {
  assert.deepEqual(READERS.map((r) => [r.app, r.name, r.code, r.icon]), [["claude", "Claude", "CLDE", "claude"], ["codex", "Codex", "CODX", "codex"], ["antigravity", "Antigravity", "AGY", "antigravity"], ["kiro", "Kiro", "KIRO", "kiro"]]);
  assert.deepEqual(READERS.map((r) => [r.everyMs / 60000, r.staleMs / 60000]), [[5, 30], [5, 30], [5, 30], [30, 120]]);
});

test("Claude: 5 hours and the week", () => {
  const five_hour = { utilization: 28, resets_at: "2026-12-26T00:50:00+00:00" }, seven_day = { utilization: 62, resets_at: "2026-12-30T15:00:00+00:00" };
  assert.deepEqual(read("claude", claude({ five_hour, seven_day })), [{ span: "5H", left: 72, resetsAt: T }, { span: "WK", left: 38, resetsAt: W }]);
  assert.deepEqual(read("claude", claude({ five_hour, seven_day: null })), [{ span: "5H", left: 72, resetsAt: T }]);
  assert.deepEqual(read("claude", claude({ five_hour: { utilization: 130, resets_at: null }, seven_day: { utilization: "62" } })), [{ span: "5H", left: 0, resetsAt: null }]);
  assert.deepEqual(read("claude", claude(null)), [], "an API key has no limits");
  assert.equal(read("claude", { type: "control_response", response: { subtype: "error", error: "no" } }), null);
});

test("Codex: windows are told apart by their length, not their place", () => {
  const week = { usedPercent: 39, windowDurationMins: 10080, resetsAt: W / 1000 }, five = { usedPercent: 7, windowDurationMins: 300, resetsAt: T / 1000 };
  const want = [{ span: "5H", left: 93, resetsAt: T }, { span: "WK", left: 61, resetsAt: W }];
  assert.deepEqual(read("codex", codex({ primary: week, secondary: five })), want);
  assert.deepEqual(read("codex", { id: 2, result: { rateLimits: { limitId: "codex", primary: five, secondary: week } } }), want, "an older answer");
  assert.deepEqual(read("codex", codex({ primary: five, secondary: null }, "other")), []);
  assert.equal(read("codex", { id: 2, error: { message: "no" } }), null);
});

test("Antigravity: its own models only", () => {
  const answer = agy({ id: "gemini-weekly", remaining_fraction: 1, reset_time: "2026-12-30T15:00:00Z" }, { id: "gemini-5h", remaining_fraction: 0.5, reset_time: "2026-12-26T00:50:00Z" }, { id: "3p-5h", remaining_fraction: 0 });
  assert.deepEqual(read("antigravity", answer), [{ span: "5H", left: 50, resetsAt: T }, { span: "WK", left: 100, resetsAt: W }]);
  assert.equal(read("antigravity", { ...answer, status: "ERROR" }), null);
});

test("Kiro: the month's credits", () => {
  assert.deepEqual(read("kiro", kiro({})), [{ span: "MO", left: 98, resetsAt: Date.parse("2027-01-01") }]);
  assert.deepEqual(read("kiro", kiro({ hasLimit: false })), []);
  assert.deepEqual(read("kiro", kiro({ limit: 0 })), []);
  assert.equal(read("kiro", { jsonrpc: "2.0", id: 3, error: { code: -1 } }), null);
});

test("broken answers are no answers, and noise before the answer is skipped", () => {
  for (const { app, parse } of READERS) for (const bad of ["", "{", "null", "[]", "hello\n", '{"a":1}', undefined]) assert.equal(parse(bad), null, `${app} ${bad}`);
  assert.equal(read("claude", `warning: x\n{"type":"other"}\n${J(claude({ five_hour: { utilization: 1 } }))}\n`)[0].left, 99);
  assert.equal(read("kiro", `{"method":"x"}\n${J(kiro({}))}`)[0].left, 98);
});

test("the three tightest, tightest first", () => {
  const w = (span, left, resetsAt = T) => ({ span, left, resetsAt }), at = T - 60000, now = T - 1000;
  const all = new Map([["claude", { windows: [w("5H", 72), w("WK", 38, W)], at }], ["codex", { windows: [w("5H", 93), w("WK", 61, W)], at }], ["antigravity", { windows: [w("5H", 100), w("WK", 100, W)], at }], ["kiro", { windows: [w("MO", 38, W)], at }]]);
  assert.deepEqual(rank(all, now).map((e) => e.code), ["CLDE", "KIRO", "CODX"]);
  assert.deepEqual(rank(all, now)[0], { app: "claude", name: "Claude", code: "CLDE", icon: "claude", windows: [{ ...w("5H", 72), timeLeft: 0 }, { ...w("WK", 38, W), timeLeft: 66 }], at, stale: false });
  assert.deepEqual(rank(new Map([["claude", { windows: [], at }]]), now), []);
  assert.deepEqual(rank(new Map(), now), []);
});

test("a window past its reset is full again, and old values say so", () => {
  const all = new Map([["claude", { windows: [{ span: "5H", left: 3, resetsAt: T }, { span: "WK", left: 38, resetsAt: W }], at: T - 60000 }], ["kiro", { windows: [{ span: "MO", left: 50, resetsAt: null }], at: T - 60000 }]]);
  const by = (now) => Object.fromEntries(rank(all, now).map((e) => [e.app, [e.windows.map((x) => x.left), e.stale]]));
  assert.deepEqual(by(T - 1), { claude: [[3, 38], false], kiro: [[50], false] });
  assert.deepEqual(by(T), { claude: [[100, 38], false], kiro: [[50], false] });
  assert.deepEqual(by(T + 31 * 60000), { claude: [[100, 38], true], kiro: [[50], false] });
  assert.equal(by(T + 120 * 60000).kiro[1], true);
});

test("an account that no longer answers leaves once all its windows have passed", () => {
  const H = 3600e3, r = new Map([["codex", { at: 0, windows: [{ span: "5H", left: 40, resetsAt: H }, { span: "WK", left: 60, resetsAt: 100 * H }] }]]);
  assert.deepEqual(rank(r, 2 * H).map((e) => [e.stale, e.windows[0].left]), [[true, 100]]);
  assert.deepEqual(rank(r, 100 * H), []);
  r.get("codex").at = 100 * H - 1; assert.equal(rank(r, 100 * H).length, 1); // fresh: full again
  r.get("codex").at = 0; r.get("codex").windows[1].resetsAt = null; assert.equal(rank(r, 200 * H).length, 1);
});

test("how much of each window's time is left, to hold the use against", () => {
  const H = 3600e3, D = 24 * H, one = (span, resetsAt, now) => rank(new Map([["claude", { at: now, windows: [{ span, left: 50, resetsAt }] }]]), now)[0].windows[0].timeLeft;
  assert.deepEqual([one("5H", T, T - 5 * H), one("5H", T, T - 2 * H), one("5H", T, T - 1000)], [100, 40, 0]);
  assert.equal(one("WK", W, W - 3.5 * D), 50);
  const jan = Date.parse("2027-01-01T00:00:00Z"), mar = Date.parse("2027-03-31T00:00:00Z");
  assert.equal(one("MO", jan, jan - 15.5 * D), 50, "December has 31 days");
  assert.equal(one("MO", mar, mar - 31 * D), 100, "from the last day of February");
  assert.equal(one("5H", T, T - 6 * H), 100, "never more than all of it");
  assert.equal(one("5H", null, T), null); assert.equal(one("5H", T, T + 1), null, "a new window has not been read yet");
});
