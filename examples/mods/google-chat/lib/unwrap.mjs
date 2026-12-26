// Google can break a long line of a message's formattedText in two (at about 80 characters) where the message itself
// has no line break. The message's plain text tells the two apart: a break it does not have is taken out again.

const AROUND = 24; // letters compared on each side of a break
const LETTER = /[\p{L}\p{N}]/u;
const ITEM = /^\s*(?:[*\-•]|\d+[.)])\s/;

/** s's letters and digits only, and where each stands in s. */
function letters(s) {
  let out = "";
  const at = [];
  let i = 0;
  for (const c of s) {
    if (LETTER.test(c)) for (let k = 0; k < c.length; k++) { out += c[k]; at.push(i + k); }
    i += c.length;
  }
  return { out, at };
}

/** formatted without the single line breaks that text does not have. In doubt a break stays. */
export function unwrap(formatted, text, mentions = []) {
  if (!formatted.includes("\n") || formatted === text) return formatted;
  const names = new Map(mentions.map((m) => [m.user, m.name]));
  const plain = (s) => letters(s
    .replace(/<(users\/[^<>|\s]+)>/g, (_, user) => (user === "users/all" ? "all" : names.get(user) ?? "\n"))
    .replace(/<[^<>|\s]+\|/g, "")).out;
  const all = letters(text);
  const lines = formatted.split("\n");
  let out = lines[0];
  for (let i = 1; i < lines.length; i++) {
    const glue = ITEM.test(lines[i]) ? null : between(plain(lines[i - 1]).slice(-AROUND), plain(lines[i]).slice(0, AROUND), all, text);
    out = glue === null ? `${out}\n${lines[i]}` : glue ? `${out.trimEnd()} ${lines[i].trimStart()}` : out + lines[i];
  }
  return out;
}

/** What stands between a and b in the text: " ", "" (nothing), or null when it has a line break there or is unclear. */
function between(a, b, { out, at }, text) {
  if (!a || !b) return null;
  let glue = null;
  for (let p = out.indexOf(a + b); p >= 0; p = out.indexOf(a + b, p + 1)) {
    const gap = text.slice(at[p + a.length - 1] + 1, at[p + a.length]);
    if (/[\r\n]/.test(gap)) return null;
    glue = /\s/.test(gap) ? " " : glue ?? "";
  }
  return glue;
}
