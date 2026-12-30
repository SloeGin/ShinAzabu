// Screen fallbacks for terminals without an associated transcript.
import { FRAME, remoteWords as wordsOf } from "../../../hub/src/claude-turn.js";

const RULE = /^[─━═—\s-]{12,}$/;
const COL0_RULE = /^[─━═—-]{12,}$/;
function isContent(row) {
  const text = row.trim();
  if (/^(?:⎿|└\s+Tip:|⏵⏵|⏸|\? for shortcuts|\[hc\] |\[.+?\]\s*│|Context\s+[█░]|[●⏺]\s+Compacted\b|[❯>]$)/.test(text)) return false;
  if (/esc to (?:interrupt|cancel)|^✻ \S+ for \d/.test(text)) return false;
  return !/^[✻✳✶✢✽✺·*\u2800-\u28ff]\s+\S+…/u.test(text);
}

// Antigravity CLI (agy) turn chrome: all sit at column 0 above the indented reply body.
const AGY_PROMPT = /^>\s+\S/;
const AGY_CHROME = /^(?:[●○✓✗✕]\s+|[▸▾]\s+Thought\b|…\s+\d+\s+more\s+action|[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏⣽⣻⢿⡿⣟⣯⣷⣾]\s+)/u;
const AGY_DETECT = /^(?:[○▸▾]\s+Thought\s+for\b|●\s+(?:Explored|Edited)\s+\d+\s+file|…\s+\d+\s+more\s+action)/u;

function dedent(lines) {
  let margin = Infinity;
  for (const row of lines) {
    if (row.trim()) margin = Math.min(margin, row.search(/[^ ]/));
  }
  return lines.map((row) => row.substring(margin));
}
function tidy(lines) {
  const rows = lines.map((row) => row.trimEnd());
  const first = rows.findIndex(Boolean);
  if (first === -1) return [];
  return rows.slice(first, rows.findLastIndex(Boolean) + 1).filter((row, i, all) => row || all[i - 1]);
}

function stripBottomInputBox(rawLines) {
  let end = rawLines.length;
  while (end > 0 && !rawLines[end - 1].trim()) end--;
  // Find the bottom-most full-width rule in the last few lines (below it sits at most the status footer or a single-rule prompt).
  let botRule = -1;
  for (let i = end - 1; i >= Math.max(0, end - 5); i--) {
    if (COL0_RULE.test(rawLines[i].trimEnd())) { botRule = i; break; }
  }
  if (botRule >= 0) {
    // If ">" sits right under botRule, botRule itself is the top of a single-rule input box.
    const nextNonBlank = rawLines.slice(botRule + 1, end).find((l) => l.trim()) ?? "";
    if (/^\s*>/.test(nextNonBlank)) return rawLines.slice(0, botRule);
    // Otherwise botRule is the bottom border of a boxed input; walk back to its top border enclosing ">".
    const searchFrom = Math.max(0, botRule - 12);
    for (let i = botRule - 1; i >= searchFrom; i--) {
      if (COL0_RULE.test(rawLines[i].trimEnd())) return rawLines.slice(0, i);
    }
    return rawLines.slice(0, botRule);
  }
  const from = Math.max(0, end - 14);
  const cut = rawLines.findIndex((l, i) => i >= from && i < end && RULE.test(l));
  return cut >= 0 ? rawLines.slice(0, cut) : rawLines.slice(0, end);
}

function extractAntigravityDone(rawLines) {
  let lines = stripBottomInputBox(rawLines);
  lines = lines.filter(isContent);
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (!lines.length) return "";

  // Find the last column-0 chrome line (turn divider, "> prompt", "○/▸ Thought", "● Tool", "… N more actions …").
  // Everything after it is the assistant's full reply (indented Markdown with "• " bullets preserved).
  let lastChrome = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (AGY_CHROME.test(l) || AGY_PROMPT.test(l) || COL0_RULE.test(l.trimEnd())) { lastChrome = i; break; }
  }
  if (lastChrome < 0 && lines.some((l) => /\bAntigravity CLI\b/.test(l))) return "";

  let start = lastChrome + 1;
  if (lastChrome >= 0 && start < lines.length && lines[start].trim()) {
    // If the chrome line wrapped (or "> prompt" has attachment lines like "  ▸ 📎 ...") before a blank line, skip to that blank line.
    const nextBlank = lines.findIndex((l, i) => i > start && !l.trim());
    const hasReplyAfterBlank = nextBlank >= 0 && lines.slice(nextBlank + 1).some((l) => l.trim());
    if (hasReplyAfterBlank && (AGY_PROMPT.test(lines[lastChrome]) || AGY_CHROME.test(lines[lastChrome]))) {
      start = nextBlank + 1;
    } else if (/^\s*▸\s+📎/.test(lines[start])) {
      while (start < lines.length && /^\s*▸\s+📎/.test(lines[start])) start++;
    }
  }

  let bodyLines = tidy(lines.slice(start));
  bodyLines = dedent(bodyLines).map((l) => {
    if (RULE.test(l)) return "---";
    return l.replace(/^(\s*)•\s+/u, "$1- ");
  });
  return tidy(bodyLines).join("\n");
}

const CODEX_PLACEHOLDER = /^\s*›\s*Ask Codex to do anything\s*$/u;

function extractCodexDone(lines) {
  // Codex draws the composer without a rule. The status below it may wrap.
  // Only column zero starts a message. Indented bullets belong to its Markdown.
  const start = lines.findLastIndex((l) => /^•\s/u.test(l));
  if (start < 0) return "";
  const input = lines.findLastIndex((l) => /^›(?:\s|$)/u.test(l) || CODEX_PLACEHOLDER.test(l));
  const body = lines.slice(start, input > start ? input : undefined);
  // A partial redraw may leave the model/status row without the composer.
  const status = body.findLastIndex((l) => /^\s*GPT-[\w.-]+\s+.*·/i.test(l));
  if (status > 0 && /\?\s*for shortcuts\s*$/.test(body.slice(status).join(" "))) body.length = status;
  body[0] = body[0].replace(/^• /u, "  ");
  return tidy(body.map((l) => l.replace(/^  /, "").replace(/^(\s*)•\s+/u, "$1- "))).join("\n");
}

function extractGeneric(rows, done) {
  const visible = rows.filter(isContent);
  const windowStart = visible.length - (done ? 14 : 45);
  const border = visible.findIndex((row, i) => i >= windowStart && RULE.test(row));
  if (!done) {
    const question = visible.slice(border < 0 ? -40 : border + 1);
    const controls = /Enter to (?:select|confirm)|Esc to cancel|to navigate|^←.*→$|^Submit$|^❯?\s*\d+\.\s*(?:\[ \]\s*)?(?:Type something\.?|Chat about this)$/;
    return question.filter((row) => !RULE.test(row) && !controls.test(row.trim()));
  }

  // Collect message blocks in display order. A tool block closes the preceding reply.
  let current = [], answer = current;
  for (const row of visible.slice(0, border < 0 ? undefined : border)) {
    if (RULE.test(row)) continue;
    const marker = /^\s*[●⏺•✦⛬]\s+/u.exec(row);
    if (!marker) { current.push(row); continue; }
    const content = row.slice(marker[0].length);
    current = [" ".repeat(marker[0].length) + content];
    if (!/^(?:Running|Read|Ran|Listed|Searched|Updated?|Write|Wrote|Bash|Edit(?:ed)?|Explored)\b/.test(content)) answer = current;
  }
  return answer;
}

export function extract(text, kind, { app } = {}) {
  const rows = String(text ?? "").split(/\r?\n/);
  const done = kind === "done";
  let body;
  if (done && (app === "codex" || (!app && rows.some((row) => CODEX_PLACEHOLDER.test(row))))) {
    body = extractCodexDone(rows);
  } else if (done && (app === "antigravity" || rows.some((row) => AGY_DETECT.test(row)))) {
    body = extractAntigravityDone(rows);
  } else {
    body = dedent(tidy(extractGeneric(rows, done))).join("\n");
  }
  return body.length <= 20000 ? body : body.substring(0, 20000).trimEnd() + "\n…";
}

// the summary a compaction writes (a "user" line, after the reply it summed up) is a notice too: no prompt, no turn
const isNotice = (o) => o.isMeta === true || o.isCompactSummary === true || (typeof o.origin?.kind === "string" && o.origin.kind !== "human");

/**
 * Did the transcript close the agent's turn? True when, walking back from the end, Claude Code's end-of-turn line
 * (system / turn_duration) comes before any prompt, tool result or assistant line. Notices are skipped (see lastReply).
 */
export const turnEnded = (jsonl) => turnEndAt(jsonl) != null;

/** When that closed turn ended (ms, 0 when its line has no time), or null while the turn is open. */
export function turnEndAt(jsonl) {
  const lines = String(jsonl ?? "").split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    let o; try { o = JSON.parse(lines[i]); } catch { continue; }
    if (o.type === "system" && o.subtype === "turn_duration") return Date.parse(o.timestamp ?? "") || 0;
    if (o.type === "assistant") return null;
    if (o.type === "user" && !isNotice(o)) return null;
  }
  return null;
}

// Claude Code's plan panel (/plan, or Claude on its own): Claude writes the plan to this file, the panel draws it, and
// the reply only says that it is open.
const PLAN_DRAFT = /[\\/]plans[\\/][0-9a-f-]{36}-drafts[\\/][^\\/]+\.md$/i;

/** The whole plan as a tool result left it, when the tool wrote or edited a plan draft; null for any other line. */
function planDraft(o) {
  const r = o?.toolUseResult;
  if (!r || !PLAN_DRAFT.test(String(r.filePath ?? ""))) return null;
  if (typeof r.content === "string") return r.content.trim() || null;
  if (typeof r.originalFile !== "string" || typeof r.newString !== "string" || !r.oldString) return null;
  // the replacement as a function: a "$&" in the plan is text
  return r.originalFile[r.replaceAll ? "replaceAll" : "replace"](r.oldString, () => r.newString).trim() || null;
}

/** The agent's last reply; a plan it drafted for the plan panel in the same turn follows it, under a rule. */
export function lastReply(jsonl) {
  // A trailing notice or tool call may follow the last readable answer. A new
  // human turn or a tool result invalidates it until the assistant speaks again.
  let paragraphs = [], boundary = false;
  // the plan and the reply each remember their turn: a later turn's reply does not carry the plan
  let turn = 0, replyTurn = 0, plan = null, planTurn = -1;
  for (const record of String(jsonl ?? "").split("\n")) {
    let event;
    try { event = JSON.parse(record); } catch { continue; }
    if (isTurnEnd(event)) { turn++; continue; }
    if (event?.type === "user") {
      if (typedPrompt(event)) turn++;
      const draft = planDraft(event);
      if (draft) { plan = draft; planTurn = turn; }
      if (!isNotice(event)) paragraphs = [];
      boundary = true;
      continue;
    }
    const blocks = event?.message?.content;
    if (event?.type !== "assistant" || !Array.isArray(blocks)) continue;
    if (blocks.some((block) => block?.type === "tool_use")) { boundary = true; continue; }
    for (const block of blocks) {
      if (block?.type !== "text" || !block.text) continue;
      if (boundary) paragraphs = [];
      boundary = false;
      paragraphs.push(block.text);
      replyTurn = turn;
    }
  }
  const reply = paragraphs.join("\n\n").trim();
  return reply && plan && planTurn === replyTurn ? `${reply}\n\n---\n\n${plan}` : reply;
}

/**
 * The person's last prompt in a Claude Code transcript (jsonl tail): the newest "user" line whose content is typed
 * text (not a tool result, not a meta / command / reminder line). "" when none.
 */
export function lastPrompt(jsonl) {
  const lines = String(jsonl ?? "").split("\n");
  const answers = [];   // newest first while walking back
  let inTurn = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    let o; try { o = JSON.parse(lines[i]); } catch { continue; }
    // the last turn only: the end line of the turn before it is where its prompt would have been
    if (isTurnEnd(o)) { if (inTurn) break; continue; }
    if (o.type === "user" || o.type === "assistant") inTurn = true;
    const text = typedPrompt(o);
    if (text) return [text, ...answers.reverse()].join("\n\n");
    const a = answeredPrompt(o);
    if (a) answers.push(a);
  }
  return answers.reverse().join("\n\n");
}

/** Claude Code's end-of-turn line (what its terminal shows as "done"). */
const isTurnEnd = (o) => o?.type === "system" && o.subtype === "turn_duration";

/**
 * What the person answered to the agent's own questions (AskUserQuestion: a tool result whose toolUseResult carries
 * { answers: { question: answer } }), as "question → answer" lines; "" for any other line. The terminal shows these as
 * "Answered Claude's questions", so the chat shows them as the person's.
 */
export function answeredPrompt(o) {
  const a = o?.type === "user" ? o.toolUseResult?.answers : null;
  if (!a || typeof a !== "object") return "";
  return Object.entries(a).filter(([q, v]) => q && v != null && String(v).trim()).map(([q, v]) => `${q.trim()} → ${String(v).trim()}`).join("\n");
}

/** What comes from the remote reaches Claude through a hook that wakes it: the person's words, still marked (see posts.js). */
function remoteWords(o) {
  const c = o.message?.content, text = typeof c === "string" ? c : "", at = text.search(/hook blocking error from command "(?:SessionStart|UserPromptSubmit)[^"\n]*": Message from the user, sent from their /);
  const words = at < 0 ? null : wordsOf(text.slice(at));
  return words ? FRAME + words : "";
}

/** The typed text of one parsed Claude Code transcript line, or "" when it is not a prompt the person typed. */
export function typedPrompt(o) {
  const said = o?.type === "user" && !o.isSidechain ? remoteWords(o) : "";
  if (said) return said;
  if (o?.type !== "user" || o.isCompactSummary || isNotice(o)) return "";
  const c = o.message?.content;
  const t = typeof c === "string" ? c : Array.isArray(c) && !c.some((b) => b.type === "tool_result") ? c.filter((b) => b.type === "text" && b.text).map((b) => b.text).join("\n\n") : "";
  const text = t.trim();
  if (!text || /^<(command-|local-command|system-reminder|bash-|user-memory)/.test(text) || text.startsWith("Caveat:")) return "";
  return text;
}

/** The session a transcript script read ("@session <id>", its first line; the jsonl readers skip it), or null. */
export function sessionOf(text) {
  const m = /^@session (.+)$/m.exec(String(text ?? "").slice(0, 4096));
  return m ? m[1].trim() : null;
}

/**
 * The last `n` turns of a Claude Code transcript (jsonl tail), newest first: { prompt, promptAt, reply, at, last }.
 * A turn starts at a prompt the person typed (typedPrompt), or after the end of the one before (turn_duration), and
 * runs to the next; its prompt also carries the person's answers to the agent's questions (answeredPrompt); its
 * reply is what lastReply reads from it (the text after its last tool use). Turns without reply text are skipped; `last` marks the transcript's final
 * turn (it may still be running). Times are the lines' timestamps (ms, null when missing). A turn cut off at the top of
 * the tail (no prompt seen) still counts, without its prompt.
 */
export function history(jsonl, n) {
  const turns = [];
  const fresh = (prompt = "", promptAt = null) => ({ prompt, promptAt, lines: [], ended: false });
  let cur = fresh();
  const ms = (o) => { const v = Date.parse(o?.timestamp ?? ""); return Number.isFinite(v) ? v : null; };
  for (const line of String(jsonl ?? "").split("\n")) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    const text = typedPrompt(o);
    if (text) { turns.push(cur); cur = fresh(text, ms(o)); continue; }
    // the end of a turn ("done" in the terminal): what follows is the next turn even with no typed prompt (a stop
    // hook's feedback, a finished background task, a question the agent asks and the person answers)
    if (isTurnEnd(o)) { cur.ended = true; continue; }
    if (cur.ended && (o.type === "user" || o.type === "assistant")) { turns.push(cur); cur = fresh(); }
    // the person's answer to the agent's question is their side of the turn, after anything they typed
    const answer = answeredPrompt(o);
    if (answer) { cur.prompt = cur.prompt ? `${cur.prompt}\n\n${answer}` : answer; cur.promptAt ??= ms(o); }
    // a user line that is neither a prompt nor a tool result (a /command, a reminder, a meta line) is no boundary
    const c = o.message?.content;
    if (o.type === "user" && !(Array.isArray(c) && c.some((b) => b.type === "tool_result"))) continue;
    cur.lines.push({ line, o });
  }
  turns.push(cur);
  const out = [];
  for (let i = turns.length - 1; i >= 0 && out.length < n; i--) {
    const tn = turns[i], reply = lastReply(tn.lines.map((x) => x.line).join("\n"));
    if (!reply) continue;
    let at = null;
    for (let j = tn.lines.length - 1; j >= 0 && at == null; j--) if (tn.lines[j].o.type === "assistant") at = ms(tn.lines[j].o);
    out.push({ prompt: tn.prompt, promptAt: tn.promptAt, reply, at: at ?? tn.promptAt, last: i === turns.length - 1 });
  }
  return out;
}

// Codex also records instructions and environment updates as user messages.
export function codexPrompt(o) {
  const p = o?.payload;
  if (o?.type !== "response_item" || p?.type !== "message" || p.role !== "user" || !Array.isArray(p.content)) return "";
  return p.content.filter((b) => b?.type === "input_text" && typeof b.text === "string")
    .map((b) => b.text.trim())
    .filter((text) => text && !/^(?:# AGENTS\.md\b|<(?:environment_context|permissions instructions|turn_aborted|subagent_notification|skill|collaboration_mode|app-context)\b)/i.test(text))
    .join("\n");
}

/** Newest completed Codex turns. Older rollouts can record the same prompt in both formats. */
export function codexHistory(jsonl, n) {
  const turns = [];
  let prompts = [], asked = [], promptAt = null, pending = false;
  const ms = (o) => { const v = Date.parse(o?.timestamp ?? ""); return Number.isFinite(v) ? v : null; };
  for (const line of String(jsonl ?? "").split("\n")) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    const p = o?.type === "event_msg" ? o.payload : null;
    // a question it does not wait for is no reply of its own to Codex
    if (p?.type === "item_completed" && p.item?.delivery === "async" && Array.isArray(p.item.content)) { asked.push(p.item.content.map((b) => String(b?.text ?? "")).join("\n").trim()); continue; }
    if (p?.type === "task_started" || p?.type === "turn_aborted" || p?.type === "task_complete") {
      const words = typeof p.last_agent_message === "string" ? p.last_agent_message.trim() : "";
      const reply = p.type === "task_complete" ? [words, ...asked.filter((q) => q !== words)].filter(Boolean).join("\n\n") : "";
      if (reply) turns.push({ prompt: prompts.join("\n\n"), promptAt, reply, at: ms(o) ?? promptAt });
      prompts = []; asked = []; promptAt = null; pending = !reply;
      continue;
    }
    const text = p?.type === "user_message" ? String(p.message ?? "").trim() : codexPrompt(o);
    if (!text || text === prompts.at(-1)) continue;
    prompts.push(text);
    promptAt ??= ms(o);
    pending = true;
  }
  const out = [];
  for (let i = turns.length - 1; i >= 0 && out.length < n; i--) {
    const tn = turns[i];
    out.push({ ...tn, last: !pending && i === turns.length - 1 });
  }
  return out;
}

// Trust only a unique open rollout or an explicit resume ID. Several agents may share
// a working directory. An ambiguous lookup returns no history and reply() reads the pane.
export const codexTranscriptScript = [
  'p=$1; kids=$(pgrep -P "$p" 2>/dev/null)',
  // Follow only this pane's guardian and its App Server, including a Node launcher.
  // Never descend into tools started by the server or use their resume arguments.
  'servers=',
  'for child in $kids; do',
  '  case "$(ps -ww -o args= -p "$child" 2>/dev/null)" in',
  '    *"shinazabu-codex-pane"*) ;;',
  '    *) continue;;',
  '  esac',
  '  for launcher in $(pgrep -P "$child" 2>/dev/null); do',
  '    for q in $launcher $(pgrep -P "$launcher" 2>/dev/null); do',
  '      case "$(ps -ww -o args= -p "$q" 2>/dev/null)" in',
  '        *" app-server "*" --listen unix://"*"/control.sock"*) servers="$servers $q";;',
  '      esac',
  '    done',
  '  done',
  'done',
  'f=$(for q in $p $kids $servers; do lsof -p "$q" -Fn 2>/dev/null; done | sed -n \'s/^n\\(.*\\/rollout-[^/]*\\.jsonl\\)$/\\1/p\' | sort -u)',
  'if [ -z "$f" ]; then',
  '  id=$(for q in $p $kids; do ps -o args= -p "$q"; done | awk \'{for (i=1;i<NF;i++) if ($i=="resume") print $(i+1)}\' | sort -u)',
  '  case "$id" in *[!A-Za-z0-9._-]*|""|-*) exit 3;; esac',
  '  for file in "${CODEX_HOME:-$HOME/.codex}"/sessions/*/*/*/rollout-????-??-??T??-??-??-"$id".jsonl; do',
  '    [ -f "$file" ] || continue',
  '    [ -z "$f" ] || exit 3',
  '    f=$file',
  '  done',
  'fi',
  'case "$f" in *"\n"*) exit 3;; esac',
  // Only user messages and turn boundaries travel, excluding tool output.
  '[ -n "$f" ] && [ -f "$f" ] && echo "@session $f" && grep -E \'"type":"(user_message|task_started|turn_aborted|task_complete)"|"role":"user"|"delivery":"async"\' "$f" | tail -n "${2:-400}"',
].join("\n");

/**
 * The last `n` turns of an Antigravity transcript (~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/
 * transcript_full.jsonl), newest first, shaped as history's. A turn is a USER_INPUT step (the person's text inside
 * <USER_REQUEST>) up to the next; its reply is the last PLANNER_RESPONSE with content (those come without tool calls:
 * the model's text to the person). A resumed conversation keeps writing the same transcript.
 */
export function agyHistory(jsonl, n) {
  const turns = [];
  let cur = null;
  const ms = (o) => { const v = Date.parse(o?.created_at ?? ""); return Number.isFinite(v) ? v : null; };
  for (const line of String(jsonl ?? "").split("\n")) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (o?.type === "USER_INPUT" && (o.source == null || o.source === "USER_EXPLICIT")) {
      const c = String(o.content ?? ""), m = /<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/.exec(c);
      const text = (m ? m[1] : c).trim();
      if (text) { cur = { prompt: text, promptAt: ms(o), reply: "", at: null }; turns.push(cur); }
    } else if (o?.type === "PLANNER_RESPONSE" && typeof o.content === "string" && o.content.trim() && !o.tool_calls?.length) {
      if (!cur) { cur = { prompt: "", promptAt: null, reply: "", at: null }; turns.push(cur); }   // its prompt was cut off
      cur.reply = o.content.trim(); cur.at = ms(o);
    }
  }
  const out = [];
  for (let i = turns.length - 1; i >= 0 && out.length < n; i--) {
    const tn = turns[i];
    if (tn.reply) out.push({ ...tn, at: tn.at ?? tn.promptAt, last: i === turns.length - 1 });
  }
  return out;
}

// The sh script run on the agent's machine (pid as $1, lines as $2): prints an Antigravity agent's transcript's
// prompt and reply lines. The conversation is the one the process (or a child) currently has open
// (presence/<id>.lock or conversations/<id>.db), else one explicitly named by --conversation / --resume / -r
// in its arguments. A fresh agent with no conversation yet exits non-zero rather than reading another agent's.
export const agyTranscriptScript = [
  'p=$1; kids=$(pgrep -P "$p" 2>/dev/null); g="$HOME/.gemini/antigravity-cli"; id=',
  'for q in $p $kids; do',
  '  fds=$(if [ -d "/proc/$q/fd" ]; then for fd in /proc/"$q"/fd/*; do readlink "$fd" 2>/dev/null; done; else lsof -p "$q" -Fn 2>/dev/null | sed -n \'s/^n//p\'; fi)',
  '  id=$(printf \'%s\\n\' "$fds" | sed -n \'s/.*\\/presence\\/\\([^/]*\\)\\.lock$/\\1/p\' | head -1)',
  '  [ -n "$id" ] || id=$(printf \'%s\\n\' "$fds" | sed -n \'s/.*\\/conversations\\/\\([^/]*\\)\\.db$/\\1/p\' | head -1)',
  '  [ -n "$id" ] && break',
  'done',
  'if [ -z "$id" ]; then',
  '  a=$(for q in $p $kids; do ps -o args= -p "$q"; done | tr "\\n" " ")',
  '  for k in --conversation --resume -r; do case " $a " in *" $k "*) id=${a##*" $k "}; id=${id%% *};; *" $k="*) id=${a##*" $k="}; id=${id%% *};; esac; [ -n "$id" ] && break; done',
  'fi',
  'case "$id" in ""|-*|*[!A-Za-z0-9._-]*) exit 3;; esac',
  // only the prompt lines and the replies (a reply line has a "content" key; tool-call lines have none)
  'f="$g/brain/$id/.system_generated/logs/transcript_full.jsonl"; [ -f "$f" ] && echo "@session $id" && grep -E \'"type":"USER_INPUT"|"type":"PLANNER_RESPONSE".*"content":\' "$f" | tail -n "${2:-400}"',
].join("\n");

// Finds the current session of the Claude Code with pid $1: its id in $id and its transcript jsonl in $f.
const findTranscript = [
  's="$HOME/.claude/sessions/$1.json"; [ -f "$s" ] || exit 3',
  // the first "sessionId" / "cwd" of the one-line json: the current ones (formerNames, later on the line, carries the
  // sessions this process was on before, each with its own "sessionId")
  'id=$(grep -o \'"sessionId": *"[^"]*"\' "$s" | head -1 | sed \'s/.*: *"\\([^"]*\\)"/\\1/\')',
  'cwd=$(grep -o \'"cwd": *"[^"]*"\' "$s" | head -1 | sed \'s/.*: *"\\([^"]*\\)"/\\1/\')',
  'd=$(printf %s "$cwd" | sed \'s/[^A-Za-z0-9]/-/g\')',
  'f="$HOME/.claude/projects/$d/$id.jsonl"',
];

// The sh script run on the agent's machine (pid as $1, tail bytes as $2, default 600000): prints the tail of the
// session's transcript jsonl.
export const transcriptScript = [
  ...findTranscript,
  // the session first (a /resume in the agent's terminal changes it): a line no jsonl reader parses
  '[ -f "$f" ] && echo "@session $id" && tail -c "${2:-600000}" "$f"',
].join("\n");

/**
 * The model and effort of the newest answer in a Claude Code transcript: { model, effort }, null when there is none.
 * Claude Code writes both on every "assistant" line; a subagent's lines and the client's own ("<synthetic>") don't count.
 */
export function claudeModel(jsonl) {
  for (const line of String(jsonl ?? "").split("\n").reverse()) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    const id = o?.message?.model;
    if (o?.type !== "assistant" || o.isSidechain === true || typeof id !== "string" || !id || id === "<synthetic>") continue;
    // claude-opus-5-6 → Opus 5.6, claude-haiku-4-5-20251001 → Haiku 4.5; any other id as it is
    const m = /claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/.exec(id);
    const model = m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${[m[2], m[3]].filter(Boolean).join(".")}` : id;
    const effort = typeof o.effort === "string" && o.effort ? o.effort[0].toUpperCase() + o.effort.slice(1) : null;
    return { model, effort };
  }
  return null;
}

// Like transcriptScript, but for history: only the prompt, answer and end-of-turn lines, without the pictures' data
// (base64: one screenshot can be a megabyte), so that the tail ($2 bytes) holds turns. Reads the last 100 MB at most.
export const historyScript = [
  ...findTranscript,
  '[ -f "$f" ] || exit 3',
  'export LC_ALL=C; echo "@session $id"',
  'tail -c 100000000 "$f" | grep -E \'"type":"(user|assistant)"|"subtype":"turn_duration"\' | sed -E \'s#"(data|base64)":"[A-Za-z0-9+/=]*"#"\\1":""#g\' | tail -c "${2:-2000000}"',
].join("\n");

// Like transcriptScript, but prints only the last few answers' lines, for claudeModel: it is run often, over ssh too.
export const modelScript = [
  ...findTranscript,
  '[ -f "$f" ] || exit 3',
  'tail -c 600000 "$f" | grep \'"type":"assistant"\' | grep -v \'"model":"<synthetic>"\' | grep -v \'"isSidechain":true\' | tail -n 3',
].join("\n");

/**
 * Does a plan wait for the person's go-ahead? Claude Code's plan panel keeps that in the session log, as rows of its
 * own; the newest counts. The log alone is not enough: whether closing the panel clears it is not known.
 */
export function planWaiting(jsonl) {
  for (const line of String(jsonl ?? "").split("\n").reverse()) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    const r = o?.pluginRow;
    if (r?.plugin === "cc-plugin-plan" && r.data?.key === "isWaiting") return r.data.value === true;
  }
  return false;
}

// Like transcriptScript, but prints only the newest line that says whether a plan waits, for planWaiting.
export const planScript = [
  ...findTranscript,
  '[ -f "$f" ] || exit 3',
  'tail -c 20000000 "$f" | grep -F \'"pluginRow":{"plugin":"cc-plugin-plan"\' | grep -F \'"key":"isWaiting"\' | tail -n 1',
].join("\n");
