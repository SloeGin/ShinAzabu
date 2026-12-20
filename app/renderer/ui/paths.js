// File paths in agent and terminal text: a Cmd (Mac) / Ctrl (elsewhere) click opens one with the system's default app,
// through the backend (open_path; local machine only: a remote agent's paths are on another computer). A relative path
// is the space's folder's (the backend adds it). Pure: the drawers find the paths, the backend checks and opens them.

const IS_MAC = /Mac/i.test(globalThis.navigator?.platform ?? "");
/** A click on a terminal link / path opens it only with Cmd (Mac) / Ctrl (elsewhere) held, like other terminals. */
export const linkOpens = (e, mac = IS_MAC) => !!(mac ? e?.metaKey : e?.ctrlKey);

// a path starts the text or follows a space, a quote, a bracket, "=" (--out=/x) or CJK punctuation
const LEAD = "(^|[\\s\"'\u0060([{<=，。：；、（「『【])";
// absolute: "/" (not "//": that is a URL's) or "~/", up to the next space, quote or shell symbol
const ABS_RE = new RegExp(LEAD + "((?:\\/(?!\\/)|~\\/)[^\\s\"'\u0060<>|;*?，。；、）」』】]+)", "g");
// relative: plain name characters split by "/" (app/x.js, ./run, ../a/, src/); kept only when it reads as a path
const REL_RE = new RegExp(LEAD + String.raw`((?:\.\.?\/)?[\w@+-][\w@.+-]*(?:\/[\w@.+-]+)*\/?(?::\d+(?::\d+)?)?)`, "g");
const count = (s, c) => s.split(c).length - 1;
const trim = (p) => {
  for (;;) {
    const last = p.at(-1);
    if (".,:!'\"".includes(last)) p = p.slice(0, -1);
    else if (last === ")" && count(p, ")") > count(p, "(")) p = p.slice(0, -1);
    else if (last === "]" && count(p, "]") > count(p, "[")) p = p.slice(0, -1);
    else if (last === "}" && count(p, "}") > count(p, "{")) p = p.slice(0, -1);
    else return p;
  }
};

/** File paths in one line of text: [{ start, end (exclusive), path }], path absolute, ~/… or relative (to the space's
 *  folder). Trailing punctuation, an unmatched ) ] } and a :line[:col] suffix are left out. An absolute path needs two
 *  parts ("/tmp/x", not "/" or "/s"); a relative one starts with ./ or ../, ends in a file extension or ends with "/"
 *  (app/x.js, src/, ./run), so words like "and/or" or "km/h" are not paths. */
export function findPaths(text) {
  const s = String(text ?? ""), out = [];
  for (const [re, rel] of [[ABS_RE, false], [REL_RE, true]]) {
    for (const m of s.matchAll(re)) {
      const start = m.index + m[1].length, shown = trim(m[2]);
      const p = shown.replace(/:\d+(?::\d+)?$/, "");   // file.js:12:3 → file.js
      if (rel ? !(/^\.\.?\/./.test(p) || /\/[^/]*\.[A-Za-z]\w{0,9}$/.test(p) || /^[^/]{2,}(\/[^/]+)*\/$/.test(p))
        : p.replace(/^~?\//, "").split("/").filter(Boolean).length < (p.startsWith("~") ? 1 : 2)) continue;
      if (out.some((o) => start < o.end && start + shown.length > o.start)) continue;
      out.push({ start, end: start + shown.length, path: p });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Wrap the paths in el's text (not inside links or code blocks' own links) in <span class="md-path" data-path>, for a
 *  Cmd / Ctrl click. title: the hover hint. Text only: the spans are made here, after sanitising, with textContent. */
export function linkPaths(el, title = "") {
  const doc = el.ownerDocument, walker = doc.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
  const nodes = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!n.parentElement?.closest("a, .md-path")) nodes.push(n);
  for (const node of nodes) {
    const text = node.nodeValue, found = findPaths(text);
    if (!found.length) continue;
    const frag = doc.createDocumentFragment();
    let at = 0;
    for (const { start, end, path } of found) {
      if (start > at) frag.append(text.slice(at, start));
      const span = doc.createElement("span");
      span.className = "md-path"; span.dataset.path = path; span.textContent = text.slice(start, end);
      if (title) span.title = title;
      frag.append(span); at = end;
    }
    if (at < text.length) frag.append(text.slice(at));
    node.replaceWith(frag);
  }
}
