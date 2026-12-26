// @ts-check
// Recent sessions an agent had in a folder, so New space / Hire can resume one. The files live on the agent's machine:
// one sh script per app runs there (machine.exec, local or ssh) and prints raw lines; parseSessions turns them into
// { id, title, time }. Sessions another live agent has open are left out (Claude: exact; Codex / Antigravity / Kiro:
// best effort). The folder always travels as an argument ($1), never inside the script text.

import { codexPrompt, typedPrompt } from "../screen/reply.js";

// Keep unattended Office launches out of the interactive updater, without changing user config.
export const CODEX_ARGV = ["codex", "--no-daemon", "-c", "check_for_update_on_startup=false"];
export const RESUME_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/; // never a leading "-": it would read as a flag
const MAX = 3, TITLE = 80;

/** argv that continues session `id` of `app`, or null when the app cannot resume. */
export function resumeArgv(app, id) {
  if (app === "claude") return ["claude", "--resume", id];
  if (app === "codex") return [...CODEX_ARGV, "resume", id];
  if (app === "antigravity") return ["agy", "--conversation", id];
  if (app === "kiro") return ["kiro-cli", "chat", "--resume-id", id];
  return null;
}

/** Claude Code's ~/.claude/projects/<name> for a folder: every char that is not a letter or digit becomes "-". */
export const claudeDir = (folder) => String(folder).replace(/[^A-Za-z0-9]/g, "-");

const CLAUDE = String.raw`echo "@now $(date +%s)"
for s in "$HOME"/.claude/sessions/*.json; do
  [ -f "$s" ] || continue
  p=$(basename "$s" .json); kill -0 "$p" 2>/dev/null || continue
  id=$(grep -o '"sessionId": *"[^"]*"' "$s" | head -1 | sed 's/.*: *"\([^"]*\)"/\1/'); [ -n "$id" ] && echo "@busy $id"
done
cd "$HOME/.claude/projects/$1" 2>/dev/null || exit 0
ls -t -- *.jsonl 2>/dev/null | head -10 | while IFS= read -r f; do
  echo "@@$f"
  grep '"type":"ai-title"' "$f" | tail -n 1 | cut -c1-4000
  grep -m8 '"type":"user"' "$f" | cut -c1-4000
  t=$(tail -n 40 "$f" | grep -o '"timestamp":"[^"]*"' | tail -n 1 | cut -d'"' -f4)
  [ -n "$t" ] && echo "@last $t"
done`;

const CODEX = String.raw`dir=$1
echo "@now $(date +%s)"
ps -A -o pid=,etime=,args= 2>/dev/null | while read -r pid et args; do
  case "$args" in "sh -c"*|*app-server*|*exec-server*|*"Codex ("*) continue;; esac
  set -f; set -- $args; set +f
  exe=${"${"}1##*/}; js=${"${"}2##*/}
  [ "$exe" = codex ] || { [ "$exe" = node ] && { [ "$js" = codex ] || [ "$js" = codex.js ]; }; } || continue
  case " $args " in *" resume "*) id=${"${"}args##* resume }; echo "@busy ${"${"}id%% *}"; continue;; esac
  cwd=$(readlink "/proc/$pid/cwd" 2>/dev/null || lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')
  [ "$cwd" = "$dir" ] && echo "@proc $et"
done
idx="$HOME/.codex/session_index.jsonl"
ls -t "$HOME"/.codex/sessions/*/*/*/rollout-*.jsonl 2>/dev/null | head -200 | {
  n=0
  while IFS= read -r f; do
    l=$(head -n 1 "$f" | cut -c1-4000)
    case "$l" in *"\"cwd\":\"$dir\""*) ;; *) continue;; esac
    echo "@@$f"; printf '%s\n' "$l"
    grep -m8 '"role":"user"' "$f" | cut -c1-4000
    tail -n 1 "$f" | cut -c1-4000
    id=$(printf '%s' "$l" | grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4)
    [ -n "$id" ] && [ -f "$idx" ] && grep -F "\"id\":\"$id\"" "$idx" | tail -n 1 | cut -c1-4000
    n=$((n + 1)); [ "$n" -ge 10 ] && break
  done
}`;

const ANTIGRAVITY = String.raw`echo "@now $(date +%s)"
echo "@@meta"
cat "$HOME/.gemini/antigravity-cli/cache/conversation_metadata.json" 2>/dev/null
echo; echo "@@status"
a=$(command -v agy 2>/dev/null || echo "$HOME/.local/bin/agy")
"$a" conversations list --limit 0 2>/dev/null`;

// Kiro lists a folder's sessions itself (title, last change, status); it is run from inside the folder
const KIRO = String.raw`cd "$1" 2>/dev/null || exit 0
echo "@now $(date +%s)"
echo "@@list"
k=$(command -v kiro-cli 2>/dev/null || echo "$HOME/.local/bin/kiro-cli")
"$k" chat --list-sessions -f json </dev/null 2>/dev/null`;

const SCRIPTS = { claude: CLAUDE, codex: CODEX, antigravity: ANTIGRAVITY, kiro: KIRO };

/** The sh script that prints the raw session lines for `app` (folder or Claude project dir as $1), or null. */
export const sessionScript = (app) => SCRIPTS[app] ?? null;

const json = (line) => { try { return JSON.parse(line); } catch { return null; } };
const tidy = (s) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, TITLE);
const stamp = (line) => { const m = /"timestamp":"([^"]+)"/.exec(line ?? ""); const t = m ? Date.parse(m[1]) : NaN; return Number.isFinite(t) ? t : 0; };
const etimeSec = (s) => {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(String(s).trim());
  return m ? ((+(m[1] ?? 0) * 24 + +(m[2] ?? 0)) * 60 + +m[3]) * 60 + +m[4] : null;
};

/** Split the script output into header lines (@now / @busy / @proc) and @@ blocks. */
function blocks(stdout) {
  const head = { now: 0, busy: new Set(), procs: /** @type {number[]} */ ([]) }, out = [];
  /** @type {{ name: string, lines: string[] } | null} */
  let cur = null;
  for (const line of String(stdout ?? "").split("\n")) {
    if (line.startsWith("@@")) { cur = { name: line.slice(2), lines: [] }; out.push(cur); continue; }
    if (cur) { cur.lines.push(line); continue; }
    const [k, v = ""] = [line.slice(0, line.indexOf(" ")), line.slice(line.indexOf(" ") + 1).trim()];
    if (k === "@now") head.now = Number(v) || 0;
    else if (k === "@busy" && v) head.busy.add(v);
    else if (k === "@proc") { const e = etimeSec(v); if (e != null) head.procs.push(head.now - e); }
  }
  return { head, blocks: out };
}

function claude(bs) {
  return bs.map(({ name, lines }) => {
    let title = "", prompt = "", time = 0;
    for (const l of lines) {
      const o = json(l);
      if (l.startsWith("@last ")) { time = Date.parse(l.slice(6)) || time; continue; }
      if (o?.type === "ai-title" && o.aiTitle) title = o.aiTitle;
      else if (!prompt && o) prompt = typedPrompt(o);
      time = stamp(l) || time;
    }
    return { id: name.replace(/\.jsonl$/, ""), title: tidy(title || prompt), time };
  });
}

function codex(bs, folder, head) {
  const all = [];
  for (const { lines } of bs) {
    const first = lines[0] ?? "";
    const id = /"id":"([^"]*)"/.exec(first)?.[1];
    const cwdRaw = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(first)?.[1];
    const cwd = cwdRaw == null ? null : json(`"${cwdRaw}"`);
    if (!id || cwd !== folder) continue;
    const start = stamp(first);
    let title = "", prompt = "", time = start;
    for (const l of lines.slice(1)) {
      const o = json(l);
      if (o?.thread_name && o.id === id) title = o.thread_name;
      else if (!prompt) prompt = codexPrompt(o);
      if (!o?.thread_name) time = stamp(l) || time;
    }
    all.push({ id, title: tidy(title || prompt), time, start });
  }
  // a fresh codex process in this folder is on the first session that began at (or just before) its start
  for (const s of head.procs) {
    const live = all.filter((x) => x.start >= (s - 5) * 1000).sort((a, b) => a.start - b.start)[0];
    if (live) head.busy.add(live.id);
  }
  return all.map(({ id, title, time }) => ({ id, title, time }));
}

function antigravity(bs, folder, head) {
  const meta = json((bs.find((b) => b.name === "meta")?.lines ?? []).join("\n"));
  const status = bs.find((b) => b.name === "status")?.lines ?? [];
  const h = status.findIndex((l) => /^ID\s.*\sSTATUS\s+TITLE/.test(l));
  if (h >= 0) {
    const a = status[h].indexOf("STATUS"), b = status[h].indexOf("TITLE");
    for (const l of status.slice(h + 1)) {
      const id = l.split(/\s+/)[0], st = l.slice(a, b).trim();
      if (id && st && st !== "idle") head.busy.add(id);
    }
  }
  const strip = (p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
  const uriPath = (u) => { if (!String(u).startsWith("file://")) return null; try { return strip(decodeURIComponent(String(u).slice(7))); } catch { return null; } };
  return Object.values(meta?.conversations ?? {}).map((c) => c?.summary).filter((s) => s?.ID && (s.WorkspaceURIs ?? []).some((u) => uriPath(u) === strip(folder)))
    .map((s) => ({ id: s.ID, title: tidy(s.Title || s.Preview), time: Date.parse(s.UpdatedAt) || 0 }));
}

// [{ cwd, sessions: [{ sessionId, title, updatedAt, executionTarget, status }] }]: local sessions only (cloud ones are
// account-wide, not this folder's); one that is not idle is open in a live kiro-cli
function kiro(bs, folder, head) {
  const text = (bs.find((b) => b.name === "list")?.lines ?? []).join("\n");
  const list = json(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
  const out = [];
  for (const env of Array.isArray(list) ? list : []) {
    for (const s of Array.isArray(env?.sessions) ? env.sessions : []) {
      if (!s?.sessionId || (s.executionTarget && s.executionTarget !== "local")) continue;
      if (s.status && s.status !== "idle") head.busy.add(s.sessionId);
      out.push({ id: s.sessionId, title: tidy(s.title === "New Session" ? "" : s.title), time: Date.parse(s.updatedAt) || 0 });
    }
  }
  return out;
}

/** Script output → ≤ 3 sessions of `folder`, newest first, without the ones in use. */
export function parseSessions(app, folder, stdout) {
  const { head, blocks: bs } = blocks(stdout);
  const all = app === "claude" ? claude(bs) : app === "codex" ? codex(bs, folder, head) : app === "antigravity" ? antigravity(bs, folder, head)
    : app === "kiro" ? kiro(bs, folder, head) : [];
  return all.filter((s) => RESUME_ID.test(s.id) && !head.busy.has(s.id)).sort((a, b) => b.time - a.time).slice(0, MAX);
}

/** exec(machine, argv) → Promise<stdout>. Never rejects: anything wrong is just no sessions. */
export async function listSessions(/** @type {any} */ { machine = null, folder, app } = {}, exec) {
  const script = sessionScript(app);
  if (!script || typeof folder !== "string" || !folder.startsWith("/")) return { sessions: [] };
  try {
    const out = await exec(machine ?? null, ["sh", "-c", script, "x", app === "claude" ? claudeDir(folder) : folder]);
    return { sessions: parseSessions(app, folder, out) };
  } catch { return { sessions: [] }; }
}
