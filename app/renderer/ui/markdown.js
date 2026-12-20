// F6 · Agent replies as Markdown. Agent text is UNTRUSTED (review focus 3): two layers keep it inert.
//  1. marked (vendored 18.2.0) with our renderer: raw HTML is shown as text, images become a text label (no remote
//     fetch, CSP img-src 'self' would block them anyway), links keep only absolute http(s) URLs, everything else
//     (javascript:, data:, file:, relative) is rendered as plain text.
//  2. DOMPurify (vendored 3.5.0) with a tag/attribute allowlist and an http(s)-only URI pattern, so even a marked
//     bug cannot let script, event handlers, SVG/MathML, forms, iframes, styles or non-http links through.
// Links are never followed by the page: the conversation panel intercepts clicks and asks the backend (open_url).
// Pure apart from the DOM window passed in (jsdom in tests, the page's window at run time).

import { Marked } from "../vendor/marked/marked.esm.js";
import createDOMPurify from "../vendor/dompurify/purify.es.js";
import { t } from "../i18n.js";

export const MAX_MARKDOWN = 200000; // a runaway transcript is cut: rendering stays fast

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

/** The href a link may keep: an absolute http(s) URL (normalised), else null. */
export function safeHref(href) {
  const s = String(href ?? "").trim();
  if (!/^https?:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch { return null; }
}

const TAGS = ["p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "em", "del", "s", "code", "pre", "blockquote",
  "ul", "ol", "li", "table", "thead", "tbody", "tr", "th", "td", "a", "span"];
const ATTRS = ["href", "title", "align", "start", "class"];
export const PURIFY_CONFIG = Object.freeze({
  ALLOWED_TAGS: TAGS, ALLOWED_ATTR: ATTRS,
  ALLOWED_URI_REGEXP: /^https?:\/\//i,
  ADD_URI_SAFE_ATTR: ["align", "start", "title"], // plain values, not URLs: keep them under the strict URI pattern
  ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, ALLOW_UNKNOWN_PROTOCOLS: false,
  KEEP_CONTENT: true, WHOLE_DOCUMENT: false, SAFE_FOR_TEMPLATES: false,
});

// ---- box-drawn tables ----
// An agent's reply may hold a table drawn with box-drawing characters (┌─┬─┐ │ ├─┼─┤ └─┴─┘), as a TUI draws one, or
// with ASCII (+---+ | |). Outside a code block Markdown joins those lines into one paragraph: the table falls apart.
// boxTables turns each such block into a GFM table (a row between two rules may span several lines: each column's
// pieces are joined into one cell), or, when its shape is not a grid, into a code block that keeps its columns.
const VBAR = "│┃║|";
const RULE_CH = "─━═┄┅┈┉╌╍┌┐└┘├┤┬┴┼┏┓┗┛┣┫┳┻╋╔╗╚╝╠╣╦╩╬╭╮╰╯╞╡╪╟╢╫╒╕╘╛╤╧╓╖╙╜╥╨+-=: ";
const BOX_START = /^\s*[┌┏╔╭├┣╠╞╟└┗╚╰╒╓]/;
const isRule = (l) => {
  const t = l.trim();
  return t.length > 2 && [...t].every((c) => RULE_CH.includes(c)) && /[─━═┄┅┈┉╌╍]|-{3,}|={3,}/.test(t) && !/^[-=:\s|]+$/.test(t.replace(/^\|/, ""));
};
const isAsciiRule = (l) => /^\s*\+[-=:+]+\+\s*$/.test(l);
const isData = (l) => { const t = l.trim(); return t.length > 1 && VBAR.includes(t[0]) && VBAR.includes(t[t.length - 1]); };
const cellsOf = (l) => { const t = l.trim(); return t.slice(1, -1).split(/[│┃║|]/).map((c) => c.trim()); };
const CJK = /[⺀-鿿가-힯豈-﫿＀-￯]/;
const joinPiece = (a, b) => (!a ? b : !b ? a : CJK.test(a.at(-1)) && CJK.test(b[0]) ? a + b : `${a} ${b}`);
const cellText = (c) => c.replace(/\|/g, "\\|");

/** One box-drawn block (its lines) → GFM table lines, or null when it is no grid. */
function boxToGfm(block) {
  const groups = [];
  let cur = null, ruleBetween = 0;
  for (const l of block) {
    if (isRule(l) || isAsciiRule(l)) { if (cur) { groups.push(cur); cur = null; ruleBetween++; } continue; }
    if (!isData(l)) return null;
    (cur ??= []).push(cellsOf(l));
  }
  if (cur) groups.push(cur);
  if (!groups.length) return null;
  const n = groups[0][0].length;
  if (n < 2 || groups.some((g) => g.some((r) => r.length !== n))) return null;
  // a rule after every row: each group is one row (its lines are wrapped cells); a rule only under the head: each
  // line below it is a row
  let rows;
  if (groups.length === 2 && groups[1].length > 1) rows = [groups[0], ...groups[1].map((r) => [r])];
  else rows = groups;
  const merged = rows.map((g) => Array.from({ length: n }, (_, i) => g.reduce((acc, r) => joinPiece(acc, r[i]), "")));
  const [head, ...body] = merged;
  return [`| ${head.map(cellText).join(" | ")} |`, `|${" --- |".repeat(n)}`, ...body.map((r) => `| ${r.map(cellText).join(" | ")} |`)];
}

/** md with its box-drawn tables (outside code blocks) as GFM tables, or code blocks when they are no grid. */
export function boxTables(md) {
  const lines = String(md ?? "").split("\n");
  if (!lines.some((l) => BOX_START.test(l) || isAsciiRule(l))) return md;
  const out = [];
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const f = /^\s*(`{3,}|~{3,})/.exec(l);
    if (fence) { out.push(l); if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null; continue; }
    if (f) { fence = f[1]; out.push(l); continue; }
    if (!(BOX_START.test(l) || isAsciiRule(l)) || !isRule(l) && !isAsciiRule(l)) { out.push(l); continue; }
    let j = i;
    while (j < lines.length && (isRule(lines[j]) || isAsciiRule(lines[j]) || isData(lines[j]))) j++;
    const block = lines.slice(i, j);
    if (!block.some(isData)) { out.push(l); continue; }
    const gfm = boxToGfm(block);
    const indent = /^\s*/.exec(l)[0];
    out.push("", ...(gfm ?? ["```", ...block.map((x) => x.slice(Math.min(indent.length, /^\s*/.exec(x)[0].length))), "```"]), "");
    i = j - 1;
  }
  return out.join("\n");
}

function makeMarked() {
  const m = new Marked({ gfm: true, breaks: false, async: false });
  m.use({
    renderer: {
      // raw HTML (block or inline) is shown as the text the agent wrote, never parsed
      html(token) { const t = escapeHtml(token.text ?? token.raw ?? ""); return token.block ? `<p>${t}</p>` : t; },
      image(token) { const alt = String(token.text ?? "").trim(); return `<span class="md-img">[${t("图片")}${alt ? `: ${escapeHtml(alt)}` : ""}]</span>`; },
      link(token) {
        const inner = this.parser.parseInline(token.tokens ?? []);
        const href = safeHref(token.href);
        return href ? `<a href="${escapeHtml(href)}" title="${escapeHtml(href)}">${inner}</a>` : `<span class="md-badlink">${inner}</span>`;
      },
      checkbox(token) { return token.checked ? "☑ " : "☐ "; },
    },
  });
  return m;
}

/** win: a DOM window (the page's, or jsdom's). -> { toHtml(md), render(md, el) } */
export function createMarkdown(win = globalThis.window) {
  const purify = createDOMPurify(win);
  purify.addHook("afterSanitizeAttributes", (node) => {
    if (node.hasAttribute?.("class")) {
      const keep = String(node.getAttribute("class")).split(/\s+/).filter((c) => /^md-[a-z-]+$/.test(c));
      if (keep.length) node.setAttribute("class", keep.join(" ")); else node.removeAttribute("class");
    }
    if (node.tagName === "A") {
      const href = safeHref(node.getAttribute("href"));
      if (href) { node.setAttribute("href", href); node.setAttribute("rel", "noopener noreferrer"); }
      else node.removeAttribute("href");
    }
  });
  const marked = makeMarked();
  const parse = (md) => {
    let s = String(md ?? "");
    if (s.length > MAX_MARKDOWN) s = s.slice(0, MAX_MARKDOWN) + "\n\n…";
    try { return marked.parse(boxTables(s)); } catch { return `<pre>${escapeHtml(s)}</pre>`; }
  };
  return {
    /** Sanitised HTML string (for tests and measuring; the page uses render()). */
    toHtml(md) { return purify.sanitize(parse(md), PURIFY_CONFIG); },
    /** Replace el's children with the rendered reply. Tables get a horizontal scroller. */
    render(md, el) {
      const frag = purify.sanitize(parse(md), { ...PURIFY_CONFIG, RETURN_DOM_FRAGMENT: true });
      // screen text: whitespace-only indented lines become empty code blocks; drop them
      for (const pre of [...frag.querySelectorAll("pre")]) if (!pre.textContent.trim()) pre.remove();
      for (const t of [...frag.querySelectorAll("table")]) {
        const wrap = el.ownerDocument.createElement("div");
        wrap.className = "md-table";
        t.replaceWith(wrap); wrap.append(t);
      }
      el.replaceChildren(frag);
    },
  };
}
