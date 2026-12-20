// sketch-garden ★106 (office-approve106): answering a permission prompt from the screen. Pure functions (no App API), so the tests can feed screens and a fake `hc`.
// The choice is never hard-coded: the numbered lines of the terminal screen ("1. Yes" / "2. Yes, and don't ask again" / "3. No, ...") are read, and the
// number of the "yes" / "no" line is the key that is pressed. A screen that cannot be read gives no buttons ("端末で答えてください").

const LINE = /^\s*(?:[❯>›»▶▸→*]\s*)?(\d{1,2})[.)]\s+(\S.*?)\s*$/;
const YES = /^(yes|yep|はい|承認|許可|allow|approve|proceed|accept|continue|ok\b)/i;
const NO = /^(no\b|いいえ|拒否|却下|deny|reject|cancel|decline|stop)/i;

export const classify = (label) => { const t = String(label ?? "").trim(); return YES.test(t) ? "yes" : NO.test(t) ? "no" : "other"; };

// The last run of numbered lines that starts at 1 and counts up by one (two or more lines). null when there is none.
export function parseOptions(screen) {
  const lines = String(screen ?? "").split(/\r?\n/);
  let best = null, run = [];
  const flush = () => { if (run.length >= 2) best = run; run = []; };
  for (const ln of lines) {
    const m = LINE.exec(ln);
    if (!m) {
      if (ln.trim() === "" ) continue; // a blank line inside the list is fine
      // 37th (office-fix42a, 35-C1): an option that wraps ("2. Yes, and don't ask again for: …" -> next line "      { New-Item …") continues the previous option.
      // Only a line indented deeper than that option's number, and not a rule line, is a continuation; "Esc to cancel" (shallower) and rules end the list.
      const last = run[run.length - 1];
      if (last && ln.search(/\S/) > last.col && !RULE.test(ln)) { last.cont = last.cont ? `${last.cont} ${ln.trim()}` : ln.trim(); continue; }
      flush(); continue;
    }
    const n = Number(m[1]);
    if (n === 1) { flush(); run = []; }
    if (run.length ? n === run[run.length - 1].n + 1 : n === 1) run.push({ n, label: m[2], kind: classify(m[2]), selected: /^\s*[❯>›»▶▸→]/.test(ln), col: ln.search(/\d/) });
    else flush();
  }
  flush();
  return best;
}

// Which number answers "yes" / "no": the first line of that kind (the plain "Yes" comes before "Yes, and don't ask again"). null when the screen has no such line.
export function pickKey(options, want) {
  if (!Array.isArray(options)) return null;
  const o = options.find((x) => x.kind === (want === "no" ? "no" : "yes"));
  return o ? o.n : null;
}

// What the two buttons may do for this screen: { yes: n|null, no: n|null, readable }.
export function approvalPlan(screen) {
  const options = parseOptions(screen);
  if (!options) return { readable: false, options: null, yes: null, no: null };
  return { readable: true, options, yes: pickKey(options, "yes"), no: pickKey(options, "no") };
}

// 18th F2 (office-fix18b): the screen copy of a waiting person ends with the permission dialog (rules, the ask, "1. Yes ..."), which the approval card below says again.
// stripApprovalDialog cuts it: from the rule line over the numbered options (the dialog's top; at most 30 lines up, else the line over the options) to the end of the screen.
// Only when the options can be read (the card then has buttons); an unreadable screen is returned as it is, so the person can still read the question. { text, cut }.
const RULE = /^\s*[─━╌┄┈╭┌╔]/;
export function stripApprovalDialog(screen) {
  const text = String(screen ?? ""), lines = text.split(/\r?\n/);
  const plan = approvalPlan(text);
  if (!plan.readable) return { text, cut: false };
  let first = -1; // the line of the "1." that starts the last run (the run parseOptions returned)
  for (let i = lines.length - 1; i >= 0; i--) { const m = LINE.exec(lines[i]); if (m && Number(m[1]) === 1) { first = i; break; } }
  if (first < 0) return { text, cut: false };
  let start = -1;
  for (let i = first - 1; i >= 0 && i >= first - 30; i--) { if (/^\s*[●⏺❯]/.test(lines[i])) break; if (RULE.test(lines[i])) start = i; } // the top-most rule within reach, never past a conversation line (●/⏺/❯)
  if (start < 0) { start = first; while (start > 0 && lines[start - 1].trim() !== "" && first - start < 3) start--; } // no rule: the ask line(s) right over the options
  while (start > 0 && lines[start - 1].trim() === "") start--; // the blank lines before it
  return { text: lines.slice(0, start).join("\n"), cut: true };
}

const statusOf = (r) => { try { const j = JSON.parse(String(r?.stdout ?? "").trim() || "{}"); return { status: j.status ?? j.terminal?.status ?? null, msg: j.status_msg ?? j.msg ?? j.terminal?.msg ?? null }; } catch { return { status: null, msg: null }; } };

// Press the answer. Reads the screen again at the moment of the press (it may have changed), presses the number, waits, and checks that the state moved.
// io: { hc(args) -> {code, stdout, stderr}, sleep(ms) }. Returns { ok, reason, key }. reason: "unreadable" | "no-option" | "send-failed" | "unchanged" | "ok".
export async function answerApproval(io, address, want, waitMs = 1800) {
  const scr = await io.hc(["read", address]);
  const plan = approvalPlan(scr?.stdout ?? "");
  if (!plan.readable) return { ok: false, reason: "unreadable", key: null };
  const key = want === "no" ? plan.no : plan.yes;
  if (key == null) return { ok: false, reason: "no-option", key: null };
  const before = statusOf(await io.hc(["get", address, "--json"]));
  const r = await io.hc(["keys", address, String(key)]);
  if (r?.code) return { ok: false, reason: "send-failed", key, detail: String(r.stderr ?? "").slice(0, 120) };
  await io.sleep(waitMs);
  const after = statusOf(await io.hc(["get", address, "--json"]));
  if (after.status === "blocked" && (before.status !== "blocked" || after.msg === before.msg)) return { ok: false, reason: "unchanged", key };
  return { ok: true, reason: "ok", key };
}

// 38th 36-D2 (office-fix43b): the window's pieces (head / conversation / card block) are separate copies and read the list on their own, so right after an approval the card block can still
// hold "blocked" while the head already says working. Each copy writes the newest state it saw per person (`seen`: id -> { status, since }); a "blocked" row is stale when `seen` has a later
// (or the same-since, not blocked) state for it. Pure. Returns the state to draw with: the row itself, or the row with the newer status.
export const SAME_SINCE_MS = 5000; // same since = the answer we wrote ourselves: it only holds for a few seconds (a 2nd ask that keeps the since must show its card)
export function liveState(a, seen, now = Date.now()) {
  if (!a || a.status !== "blocked") return a;
  const e = seen?.[a.id]; if (!e || e.status === "blocked" || !Number.isFinite(e.since) || !Number.isFinite(a.since) || e.since < a.since) return a;
  if (e.since === a.since && Number.isFinite(e.at) && now - e.at > SAME_SINCE_MS) return a;
  return { ...a, status: e.status, stale: true };
}
// The entry to write to `seen` when this copy saw `a` (null = nothing to write: an older state than the one already kept, or no usable `since`).
export function seenNext(a, prev, now = Date.now()) {
  if (!a?.id || !Number.isFinite(a.since)) return null;
  if (prev && (prev.since > a.since || (prev.since === a.since && !(a.status !== "blocked" && prev.status === "blocked")))) return null;
  return { status: a.status, since: a.since, at: now };
}

// 42nd 40-H1 (office-fix47a): after the person answers in the terminal the screen loses the dialog while hc still says "blocked" for 2-3 s, and a copy that reads it then (a window just rebuilt) gets an
// unreadable plan = the orange card without buttons ("端末で答えてください"). That wording is only for a dialog that was never readable. `readSeen` (shared "sketch-garden.apread": id -> { key, at }) says
// a copy once read this person's options in the same waiting episode (key = id|since); an unreadable screen read after that = answered, waiting for the state to catch up. Pure.
export const READ_SEEN_MS = 120000, ANSWERED_RECHECK_MS = 4000, UNREADABLE_RECHECK_MS = 1000;
export const planIsAsk = (plan) => !!plan?.readable && (plan.yes != null || plan.no != null);
export function readSeenNext(plan, key, now = Date.now()) { return planIsAsk(plan) && key ? { key, at: now } : null; } // the entry to write to `readSeen` (null = nothing to write)
export function answeredPlan(plan, readSeen, key, now = Date.now()) { return !planIsAsk(plan) && !!key && readSeen?.key === key && Number.isFinite(readSeen.at) && now - readSeen.at < READ_SEEN_MS; }
// Whether loadApproval must read the screen again for this entry: no entry / another episode / nothing readable yet (1 s) / answered (4 s: a 2nd ask that keeps the since must show its buttons).
export function needsApprovalRead(e, key, now = Date.now()) {
  if (!e || e.key !== key) return true;
  if (e.busy) return false;
  if (planIsAsk(e.plan)) return false;
  return now - (e.at ?? 0) >= (e.answered ? ANSWERED_RECHECK_MS : unreadableGap(e.tries));
}
// 42nd (parent's note): a dialog that stays unreadable (never answered) is not read every second for the whole wait: the gap doubles with each unreadable read (1, 2, 4, 8 s, at most 10 s). `tries` = unreadable reads so far.
// 44th 42-J2 (office-fix49a): the first reads of a new waiting episode are mostly "unreadable" only because the dialog is not drawn yet (it appears ~1-3 s after hc says blocked), so the doubling must not
// start at once (it made the reads land at +0.5, +1.5, +3.5 s: the buttons came ~3.4 s late). The first UNREADABLE_FAST_TRIES reads are one tick apart (~0.5-1 s, about 5 s in all); only an entry
// that is still unreadable after them backs off (1, 2, 4, 8 s, at most 10 s).
export const UNREADABLE_MAX_MS = 10000, UNREADABLE_FAST_MS = 500, UNREADABLE_FAST_TRIES = 8;
export const unreadableGap = (tries) => { const n = Math.max(0, Number(tries) || 0); return n <= UNREADABLE_FAST_TRIES ? UNREADABLE_FAST_MS : Math.min(UNREADABLE_MAX_MS, UNREADABLE_RECHECK_MS * 2 ** (n - UNREADABLE_FAST_TRIES - 1)); };
// 44th 42-J1: an entry whose last read was unreadable, in the fast phase and not answered, is still "loading" for the card (the line 「承認の内容を読み込み中…」 stays between the reads instead of
// flipping to 「端末で答えてください」 and back); `plan` null is loading too. Pure.
export const approvalLoading = (e) => !e?.plan || (!planIsAsk(e.plan) && !e.answered && !e.busy && (e.tries ?? 0) <= UNREADABLE_FAST_TRIES);
// 44th 42-J3: the card copy marked this waiting episode answered (shared "sketch-garden.apanswered": id -> { key, at }) a moment ago: the head says 「処理中…」 until hc's state changes. Pure.
export const ANSWERED_SHOW_MS = 20000;
export const answeredNow = (a, apanswered, now = Date.now()) => !!a?.id && a.status === "blocked" && apanswered?.[a.id]?.key === `${a.id}|${a.since}` && Number.isFinite(apanswered[a.id].at) && now - apanswered[a.id].at < ANSWERED_SHOW_MS;

// 43rd 41-I1 (office-fix48a): the card block (chat-approve) reads the screen again about every second while it shows buttons, so a dialog answered in the terminal is noticed at once (the state is
// still "blocked" for 2-3 s). `e` = the apprs entry. Due when the entry is of this episode, has readable options, is neither busy nor answered, and its last read is REREAD_MS old. Pure.
export const APPROVE_REREAD_MS = 500; // 45th 43-K3 (office-fix50a): was 1000 (a key answer was noticed 1.7 s late: 1.0-1.5 s of the wait for the next 0.5 s tick + the read); the watch ticks every 0.5 s
export const rereadDue = (e, key, now = Date.now()) => !!e && e.key === key && !e.busy && !e.answered && planIsAsk(e.plan) && now - (e.at ?? 0) >= APPROVE_REREAD_MS;

// 43rd 41-I4: does a screen copy already look like a conversation (an assistant / tool line "●" "⏺" "⎿", or a prompt line with text, or numbered options)? The start-up banner ("Welcome to Claude Code",
// the box, 「❯ Try "..."」) is not. Anything unsure counts as a conversation (the screen is drawn as it is).
export const screenIsConversation = (screen) => /^\s*[●⏺⎿]/m.test(String(screen ?? "")) || /^\s*[>❯›]\s+(?!Try\s)\S/m.test(String(screen ?? ""));

// 38th 36-D3 (office-fix43b): hc's own ask line ("approve PowerShell: <command>") says the command the orange record already shows. True when that command is in the record text
// (whitespace ignored; a record that cut the command with a trailing "…" counts when what it shows is the start of the command). Only the paragraph is left out, never the buttons.
export function askInRecord(msg, recordText) {
  const m = /^\s*approve\s+[A-Za-z][\w-]*:\s*([\s\S]+?)\s*$/.exec(String(msg ?? "")); if (!m) return false;
  // 39th 37-E1 (office-fix44a): all whitespace is ignored (not only collapsed): the screen wraps a long word (a 110-char file name) at the terminal's width, and the record's lines then
  // joined with a space where the command has none, so the cut record never matched at the start. The "$ " split is done before the whitespace goes.
  const squash = (s) => String(s ?? "").replace(/\s+/g, ""), cmd = squash(m[1]), rec = squash(recordText);
  if (cmd.length < 2 || !rec) return false;
  if (rec.includes(cmd)) return true;
  return String(recordText ?? "").split(/(?:^|\s)\$\s+/).slice(1).some((p) => { const s = squash(p.replace(/\s*(?:…|\.\.\.)\s*$/, "")); return s.length >= 8 && cmd.startsWith(s); });
}

// 39th 37-E4 (office-fix44a): the first line of the card ("Bash command（コマンドの実行）· Tip: auto mode handles these prompts for you — …") ends with Claude Code's advertisement; from " · Tip:" on it is dropped.
export const dropWhatTip = (s) => String(s ?? "").replace(/\s*[·・]\s*Tip:[\s\S]*$/i, "").replace(/\s+$/, "");
