import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as A from "../src/screen/approve.js";

const fx = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

test("approvalPlan on a Claude Code permission screen", () => {
  const p = A.approvalPlan(fx("ask-bash.txt"));
  assert.equal(p.readable, true);
  assert.equal(p.yes, 1);
  assert.equal(p.no, 3);
  assert.equal(p.options.length, 3);
  assert.equal(p.options[0].selected, true);
});
test("a box-drawn dialog (side borders) is unreadable: no keys", () => {
  const p = A.approvalPlan(fx("ask-boxed-unreadable.txt"));
  assert.deepEqual([p.readable, p.yes, p.no], [false, null, null]);
});
test("approvalPlan on flat screen; stripApprovalDialog cuts the dialog", () => {
  const s = fx("ask-bash-flat.txt");
  assert.deepEqual([A.approvalPlan(s).yes, A.approvalPlan(s).no], [1, 3]);
  const r = A.stripApprovalDialog(s);
  assert.equal(r.cut, true);
  assert.ok(!/Do you want/.test(r.text));
  assert.match(r.text, /Running/);
});
test("unreadable screen -> readable:false, no keys", () => {
  const p = A.approvalPlan("● thinking…\n❯ ");
  assert.equal(p.readable, false);
  assert.equal(p.yes, null);
  assert.equal(A.pickKey(p.options, "yes"), null);
  assert.equal(A.planIsAsk(p), false);
});
test("classify", () => {
  assert.deepEqual(["Yes", "No, tell", "Maybe"].map(A.classify), ["yes", "no", "other"]);
});
test("answered plan vs re-ask with same screen (Review focus 5)", () => {
  const now = 1_000_000, key = "a|1";
  const ask = A.approvalPlan(fx("ask-bash.txt")), gone = A.approvalPlan("● working");
  const rs = A.readSeenNext(ask, key, now);
  assert.deepEqual(rs, { key, at: now });
  assert.equal(A.answeredPlan(gone, rs, key, now + 1000), true);
  assert.equal(A.answeredPlan(ask, rs, key, now + 1000), false); // a re-ask reads as an ask, not "answered"
  assert.equal(A.answeredPlan(gone, rs, key, now + A.READ_SEEN_MS + 1), false);
  // answered entry is re-read every ANSWERED_RECHECK_MS so a 2nd ask shows
  const e = { key, plan: gone, answered: true, at: now };
  assert.equal(A.needsApprovalRead(e, key, now + 1000), false);
  assert.equal(A.needsApprovalRead(e, key, now + A.ANSWERED_RECHECK_MS), true);
  assert.equal(A.needsApprovalRead(null, key, now), true);
  assert.equal(A.needsApprovalRead({ key, plan: ask, at: now }, key, now + 99999), false);
});
test("unreadableGap backs off after fast tries; approvalLoading; rereadDue", () => {
  assert.equal(A.unreadableGap(0), 500);
  assert.equal(A.unreadableGap(8), 500);
  assert.equal(A.unreadableGap(9), 1000);
  assert.equal(A.unreadableGap(12), 8000);
  assert.equal(A.unreadableGap(50), A.UNREADABLE_MAX_MS);
  assert.equal(A.approvalLoading(null), true);
  assert.equal(A.approvalLoading({ plan: { readable: false }, tries: 20 }), false);
  const ask = A.approvalPlan(fx("ask-bash.txt"));
  assert.equal(A.rereadDue({ key: "k", plan: ask, at: 0 }, "k", A.APPROVE_REREAD_MS), true);
  assert.equal(A.rereadDue({ key: "k", plan: ask, at: 0, busy: true }, "k", 99999), false);
});
test("liveState / seenNext / answeredNow", () => {
  const a = { id: "x", status: "blocked", since: 10 };
  assert.equal(A.liveState(a, { x: { status: "working", since: 11, at: 100 } }, 200).status, "working");
  assert.equal(A.liveState(a, { x: { status: "working", since: 10, at: 100 } }, 100 + A.SAME_SINCE_MS + 1).status, "blocked");
  assert.equal(A.seenNext({ id: "x", status: "idle" }, null), null);
  assert.equal(A.answeredNow(a, { x: { key: "x|10", at: 0 } }, 1000), true);
});
test("screenIsConversation, askInRecord, dropWhatTip", () => {
  assert.equal(A.screenIsConversation('❯ Try "foo"'), false);
  assert.equal(A.screenIsConversation("● hi"), true);
  assert.equal(A.askInRecord("approve Bash: npm  install", "$ npm install"), true);
  assert.equal(A.dropWhatTip("Bash command · Tip: auto mode"), "Bash command");
});
test("UI-only exports are gone", () => {
  for (const k of ["inboxList", "clampAsk", "composerStandIn", "INBOX_BASE", "screenBodyMode"]) assert.equal(A[k], undefined);
});
