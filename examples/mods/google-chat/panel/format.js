// Google Chat's formattedText to safe HTML, for the panel page (and tested in backend/test/google-chat-format.test.js).
// Everything is HTML-escaped; then only Chat's simple formatting comes back: *bold*, _italic_, ~strike~, `inline code`,
// ```block code```, links <https://url|text> and bare https://… links, and line breaks. A link becomes
// <a data-url="…"> with no href: the page posts openLink to the process, which opens https only in the browser. Any
// other scheme (javascript:, data:, http:) stays text. Mentions (<users/123>, <users/all>) become "@Name" from the
// message's mentions ([{ user, name }], from its USER_MENTION annotations), "@all", or "@" + `someone` when the name is
// not known; the name is escaped like everything else.

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => s.replace(/[&<>"']/g, (c) => ESC[c]);

// One pass over the raw text: block code, inline code, <https://url|text> or <https://url>, a bare https URL.
const TOKEN = /```\n?([\s\S]*?)\n?```|`([^`\n]+)`|<(https:\/\/[^\s|<>"']+)(?:\|([^<>\n]*))?>|(https:\/\/[^\s<>"'`|]+)/g;
const TRAIL = /[.,;:!?)\]}]+$/; // punctuation after a bare link is not part of it

// *bold*, _italic_, ~strike~: the marker hugs non-space text and is not inside a word (snake_case stays as it is).
const mark = (ch, tag) => {
  const m = ch === "*" ? "\\*" : ch; // only * needs escaping (the u flag refuses needless escapes)
  return [new RegExp(`(^|[^\\p{L}\\p{N}${m}])${m}(?=[^\\s${m}])([^${m}\\n]*?[^\\s${m}])${m}(?![\\p{L}\\p{N}${m}])`, "gu"), tag];
};
const EMPH = [mark("*", "b"), mark("_", "i"), mark("~", "s")];

const MENTION = /&lt;(users\/[A-Za-z0-9_-]+)&gt;/g;

function plain(s, names, someone) {
  let h = esc(s).replace(MENTION, (_, user) => {
    const name = user === "users/all" ? "all" : names.get(user) ?? someone;
    return esc(`@${name}`);
  });
  for (const [re, tag] of EMPH) h = h.replace(re, (_, pre, body) => `${pre}<${tag}>${body}</${tag}>`);
  // an empty line is a gap of about half a line (panel.css .gap), two at most
  return h.replace(/(?:\r?\n)+/g, (run) => `<br>${GAP.repeat(Math.min(run.split("\n").length - 2, 2))}`);
}
const GAP = '<span class="gap"></span>';

const link = (url, text) => `<a data-url="${esc(url)}">${esc(text)}</a>`;

/**
 * formattedText → HTML: escaped, with only Chat's simple formatting, links as <a data-url> (no href) and mentions as
 * "@Name". mentions: [{ user: "users/…", name }]; someone: the word for a mention whose name is not known.
 */
export function toHtml(formattedText, { mentions = [], someone = "someone" } = {}) {
  const names = new Map();
  for (const m of Array.isArray(mentions) ? mentions : []) {
    if (typeof m?.user === "string" && typeof m.name === "string" && m.name) names.set(m.user, m.name);
  }
  // A code block is a block of its own: the line break on either side is not drawn again, an empty line is one gap.
  const edge = (run) => (run.split("\n").length > 2 ? GAP : "");
  let afterBlock = false;
  const text = (s, beforeBlock = false) => {
    let head = "";
    let tail = "";
    if (afterBlock) s = s.replace(/^(?:\r?\n)+/, (run) => { head = edge(run); return ""; });
    if (beforeBlock) s = s.replace(/(?:\r?\n)+$/, (run) => { tail = edge(run); return ""; });
    if (s) afterBlock = false;
    return head + plain(s, names, String(someone)) + tail;
  };
  const src = String(formattedText ?? "");
  let out = "";
  let at = 0;
  for (const m of src.matchAll(TOKEN)) {
    let [whole, block, inline, url, label, bare] = m;
    let tail = "";
    if (bare !== undefined) {
      tail = TRAIL.exec(bare)?.[0] ?? "";
      bare = bare.slice(0, bare.length - tail.length);
      if (bare.length <= "https://".length) continue;
    }
    out += text(src.slice(at, m.index), block !== undefined);
    afterBlock = block !== undefined;
    at = m.index + whole.length;
    if (block !== undefined) out += `<pre><code>${esc(block)}</code></pre>`;
    else if (inline !== undefined) out += `<code>${esc(inline)}</code>`;
    else if (url !== undefined) out += link(url, label || url);
    else out += link(bare, bare) + text(tail);
  }
  return out + text(src.slice(at));
}
