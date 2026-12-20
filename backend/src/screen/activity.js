// The current Claude turn begins at a submitted prompt. Ignore any draft below the input border.
export function currentActivity(text, app) {
  const rows = String(text ?? "").split(/\r?\n/);
  if (app === "codex") return codexActivity(rows);
  let activity = null;
  for (const [index, row] of rows.entries()) {
    const line = row.trim();
    if (index >= rows.length - 20 && /^─{8}/.test(line)) break;
    const entry = /^([●⏺❯>])\s+(.+)$/.exec(line);
    if (!entry) continue;
    const [, marker, description] = entry;
    if ("●⏺".includes(marker) && /^(?:Interrupted|Compacted)\b/.test(description)) continue;
    activity = description;
  }
  return activity;
}

// Codex prints its live indicator below the progress text and above the composer.
// A submitted prompt starts a turn, while the editable draft below the indicator is private.
function codexActivity(rows) {
  const spinner = rows.findLastIndex((row) => /^\s*\S+\s+.*\(.*\besc to interrupt\b/i.test(row));
  const visible = spinner < 0 ? rows : rows.slice(0, spinner);
  const prompt = visible.findLastIndex((row) => /^\s*›(?:\s|$)/.test(row) && !/^\s*›\s*Ask Codex to do anything\s*$/i.test(row));
  let message = "", running = "", wrapping = false;
  for (const row of visible.slice(prompt + 1)) {
    const line = row.trim();
    if (/^(?:›|GPT-\d|← for agents|\? for shortcuts|⚠.*\/status)/i.test(line)) break;
    const tool = /^(?:[▸▾]\s+(?:\d+ tool calls?\s*·\s*)?|•\s+(?=Running\b|Ran\b))(.+)$/u.exec(line);
    if (tool) {
      running = /^Running\b/.test(tool[1]) ? tool[1] : "";
      wrapping = false;
    } else if (/^•\s+/.test(row)) {
      message = line.slice(1).trim();
      running = "";
      wrapping = true;
    } else if (wrapping && /^\s+\S/.test(row)) {
      // Join soft-wrapped CJK without inserting a space between characters.
      const space = /[\p{Script=Han}、，。！？]$/u.test(message) || /^\p{Script=Han}/u.test(line) ? "" : " ";
      message += space + line;
    } else {
      wrapping = false;
    }
  }
  return [message, running].filter(Boolean).join("\n") || null;
}
