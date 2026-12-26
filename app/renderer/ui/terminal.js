// Terminal drawer: an office terminal (a shell desk), or an agent's own pane, shown in a drawer that looks like the conversation drawers and
// folds the same way, but is resized by dragging its left edge (the secretary's, docked at the left, its right one). Closing only detaches; the shell keeps running.
// xterm.js (global `Terminal` + `FitAddon.FitAddon`, vendored) is created through createXterm so tests can stub it.
// World text (space name, folder) goes into the DOM via textContent only.

import { drawerW } from "./conversations.js";
import { t } from "../i18n.js";
import { findPaths, linkOpens } from "./paths.js";
import { chatIcon } from "./icons.js";
import { droppedFiles, shellWord } from "./conversation.js";
import { agentsOf, stateText, unreadOf } from "../secretary.js";
export { linkOpens };

export const TERM_W_KEY = "shinazabu.termWidths";   // { address: px }, one width per terminal
const MAX_WIDTHS = 100;
export const MIN_TERM_W = 360;
export const WAIT_MS = 15000; // how long a new shell may take to show up in the world before the drawer gives up
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const memW = new Map(); // the widths when storage does not work
/** Drop the width kept for a terminal or agent that is gone for good (dismissed, or its space closed). */
export function forgetTermWidth(address, storage = globalThis.localStorage) {
  memW.delete(address);
  try {
    const all = JSON.parse(storage?.getItem(TERM_W_KEY) ?? "{}");
    if (!all || typeof all !== "object" || Array.isArray(all) || !(address in all)) return;
    delete all[address];
    storage.setItem(TERM_W_KEY, JSON.stringify(all));
  } catch { /* blocked / unreadable: nothing kept to drop */ }
}

const IS_MAC = /Mac/i.test(globalThis.navigator?.platform ?? "");
const URL_RE = /https?:\/\/[^\s<>"'`]+/g;
const count = (s, c) => s.split(c).length - 1;
/** http(s) URLs in one line of terminal text: [{ start, end (exclusive), url }]; trailing punctuation and an unmatched ) ] } are left out. */
export function findUrls(text) {
  const out = [];
  for (const m of String(text ?? "").matchAll(URL_RE)) {
    let url = m[0];
    for (;;) {
      const last = url.at(-1);
      if (".,;:!?'\"".includes(last)) url = url.slice(0, -1);
      else if (last === ")" && count(url, ")") > count(url, "(")) url = url.slice(0, -1);
      else if (last === "]" && count(url, "]") > count(url, "[")) url = url.slice(0, -1);
      else if (last === "}" && count(url, "}") > count(url, "{")) url = url.slice(0, -1);
      else break;
    }
    if (!/^https?:\/\/[^/?#]+/.test(url)) continue;
    out.push({ start: m.index, end: m.index + url.length, url });
  }
  return out;
}
/** Ctrl+Shift+C copies the selection off the Mac (Ctrl+C stays an interrupt); the Mac copies with Cmd+C. */
export const isCopyKey = (e, mac = IS_MAC) => !mac && !!e?.ctrlKey && !!e?.shiftKey && !e?.altKey && !e?.metaKey
  && (e?.code === "KeyC" || String(e?.key ?? "").toLowerCase() === "c");

/** One buffer line as text, with the cell column each character sits in (wide characters take two cells). full: it
 *  has text up to its last column. */
function lineCells(line, cols) {
  let text = "", full = false; const at = [];
  for (let x = 0; x < Math.min(line.length, cols); x++) {
    const cell = line.getCell(x);
    if (!cell || cell.getWidth() === 0) continue;
    const ch = cell.getChars() || " ";
    for (let i = 0; i < ch.length; i++) at.push(x);
    text += ch;
    full = ch !== " " && x + cell.getWidth() >= cols;
  }
  return { text, at, full };
}

/** URL and (when openPath is given) absolute-path links in one line of text (wrapped rows joined): [{ start, end, url } | { start, end, path }];
 *  a path inside a URL is the URL's. */
export function findLinks(text, { paths = true } = {}) {
  const urls = findUrls(text);
  const inUrl = (p) => urls.some((u) => p.start < u.end && p.end > u.start);
  return [...urls, ...(paths ? findPaths(text).filter((p) => !inUrl(p)) : [])].sort((a, b) => a.start - b.start);
}

const MAX_LINK_ROWS = 50;   // how far up and down from a row a wrapped link is looked for
const BULLET_RE = /^(?:[-*+•]|\d+[.)])(?:\s|$)/;
/** Does a link cut off at the end of `text` go on in `next` (the row below, without its indent)? */
function goesOn(text, next) {
  const tail = /[^\s"'`<>]*$/.exec(text)[0], head = /^[^\s"'`<>]*/.exec(next)[0];
  if (!tail || !head || BULLET_RE.test(next) || /^https?:\/\//.test(head)) return false;
  if (!tail.includes("/") && !/^[([{]*https?:\/\//.test(tail + head)) return false;   // prose, then maybe a path of its own
  return findLinks(text + next).some((l) => l.start < text.length && l.end > text.length);
}
/**
 * The links on buffer row y (1-based), each whole, however many rows it runs over: [{ url | path, range }], range in
 * xterm's 1-based cells. A row goes on in the next when xterm wrapped it (isWrapped). But the core's repaint (on every
 * attach) and an agent's TUI end each row with a line break themselves, the TUI also indenting the next: there a row
 * goes on when it is full to its last column and cuts a link off. A link that happens to end just there cannot be told
 * from one that goes on.
 */
export function rowLinks(buffer, cols, y, { paths = true } = {}) {
  const cache = new Map();
  const row = (i) => {
    if (!cache.has(i)) { const line = buffer.getLine(i); cache.set(i, line ? { ...lineCells(line, cols), wrapped: line.isWrapped } : null); }
    return cache.get(i);
  };
  const y0 = y - 1;
  if (!row(y0)) return [];
  let first = y0;
  while (y0 - first < MAX_LINK_ROWS && row(first - 1) && (row(first).wrapped || row(first - 1).full)) first--;
  let text = "", at = [];   // the rows joined so far, and the cell [x, row] of each character
  for (let i = first; i <= y0 + MAX_LINK_ROWS && row(i); i++) {
    const r = row(i);
    let from = 0;
    if (i > first) {
      const indent = r.text.length - r.text.trimStart().length;
      if (r.wrapped) {   // a wide character that did not fit leaves the last cell of the row above empty
        if (text.endsWith(" ") && !row(i - 1).full && r.at[1] === 2) { text = text.slice(0, -1); at.pop(); }
      } else if (row(i - 1).full && goesOn(text, r.text.slice(indent))) from = indent;
      else if (i > y0) break;
      else { text = ""; at = []; }   // row y is further down: start again here
    }
    text += r.text.slice(from);
    for (const x of r.at.slice(from)) at.push([x, i]);
  }
  return findLinks(text, { paths }).map(({ start, end, url, path }) => {
    const [sx, sy] = at[start], [ex, ey] = at[end - 1];
    return { url, path, range: { start: { x: sx + 1, y: sy + 1 }, end: { x: ex + 1, y: ey + 1 } } };
  }).filter(({ range }) => range.start.y <= y && range.end.y >= y);
}

/**
 * Draw with WebGL: each glyph in its own cells. The DOM renderer spaces a row's text from single-glyph widths, and
 * a row with bold CJK or ambiguous-width characters (“ ”) comes out a few pixels wider than its columns: the screen's
 * edge then cuts off its last characters, as if the terminal were narrower than its size. No WebGL (or a lost
 * context, e.g. too many terminals open): the DOM renderer, as before.
 */
export function useWebgl(term, Addon = globalThis.WebglAddon?.WebglAddon) {
  if (!Addon) return false;
  try {
    const gl = new Addon();
    gl.onContextLoss(() => gl.dispose());
    term.loadAddon(gl);
    return true;
  } catch { return false; }
}

/** Real xterm in `el`: → { write, onData, onFocus, onBlur, focus, fit() → {cols, rows}, dispose }. openPath(path): a
 *  Cmd / Ctrl click on an absolute path (null: paths are not links, e.g. a terminal on another machine). shiftEnter:
 *  what Shift+Enter sends (xterm alone sends Enter's \r; an agent's TUI takes ESC CR as a newline), null = xterm's own. */
export function defaultCreateXterm(el, { mac = IS_MAC, openUrl = (u) => globalThis.open?.(u), openPath = null, shiftEnter = null } = {}) {
  const term = new globalThis.Terminal({
    fontFamily: 'ui-monospace, "SF Mono", Menlo, "DejaVu Sans Mono", monospace', fontSize: 13, scrollback: 5000, cursorBlink: true,
    theme: { background: "#11151c", foreground: "#d8dee9" },
  });
  const fit = new globalThis.FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(el);
  useWebgl(term);
  // URLs and absolute paths are links: underlined on hover, opened by a Cmd / Ctrl click (a URL in the browser via the
  // main process, a path with the system's default app via the backend)
  term.registerLinkProvider({
    provideLinks(y, done) {
      const links = rowLinks(term.buffer.active, term.cols, y, { paths: !!openPath }).map(({ url, path, range }) => ({
        text: url ?? path, range,
        activate: (e) => { if (linkOpens(e, mac)) { if (url) openUrl(url); else openPath(path); } },
      }));
      done(links.length ? links : undefined);
    },
  });
  const dataFns = [];
  term.attachCustomKeyEventHandler((e) => {
    if (shiftEnter && e.key === "Enter" && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (e.type === "keydown") for (const f of dataFns) f(shiftEnter);
      return false;   // xterm sends nothing of its own for it (keydown, keypress, keyup)
    }
    if (!isCopyKey(e, mac)) return true;
    if (e.type === "keydown" && term.hasSelection()) globalThis.navigator?.clipboard?.writeText(term.getSelection()).catch(() => {});
    return false;   // never typed into the shell
  });
  return {
    write: (b) => term.write(b),
    paste: (s) => term.paste(s),   // bracketed when the program asked for it, as a native terminal pastes a dropped file
    onData: (fn) => { dataFns.push(fn); term.onData(fn); },
    onFocus: (fn) => term.textarea?.addEventListener("focus", fn),
    onBlur: (fn) => term.textarea?.addEventListener("blur", fn),
    focus: () => term.focus(),
    scrollToBottom: () => term.scrollToBottom?.(),
    fit: () => { try { fit.fit(); } catch { /* not laid out */ } return { cols: term.cols, rows: term.rows }; },
    dispose: () => term.dispose(),
  };
}

export class TerminalDrawer {
  /** For the secretary's, the back of their panel, also secretary: true (their state in the header), onGone(): asked instead of
   *  closing when they are gone or their program ended, and widthKey: what its width is kept under (their address changes). */
  constructor({ host, getState, term, onClose, onFocus = null, onActive = () => {}, onResize = () => {}, onSwitch = null, request = null, connected = () => true, createXterm = defaultCreateXterm, storage = globalThis.localStorage, waitMs = WAIT_MS, secretary = false, onGone = null, widthKey = null }) {
    Object.assign(this, { getState, term, onClose, onFocus, onActive, onResize, onSwitch, request, connected, createXterm, storage, waitMs, secretary, onGone, widthKey });
    this.address = null; this.composing = false; this.session = null; this.ended = false; this.size = null; this.xterm = null;
    this.early = []; this.dead = false; this.attaching = false; this.waiting = false; this.waitTimer = null; this.endReason = null;
    this._build(host);
    this.unsubs = [
      term.onData((s, bytes) => { if (this.dead) return; if (this.session == null) { if (this.attaching) this.early.push([s, bytes]); } else if (s === this.session) this._data(bytes); }),
      term.onEnd((s, reason) => { if (!this.dead && s === this.session) this._ended(reason); }),
    ];
  }
  get isOpen() { return this.address != null; }
  /**
   * An agent (not an office terminal): its drawer can switch to its chat. Sticky: herdr-core clears an agent's status for
   * a moment when a turn ends (it leaves people[]), so it stays an agent until it is seen as an office terminal.
   */
  get isAgent() {
    if (this.address == null) return false;
    const st = this.getState();
    if (agentsOf(st).some((p) => p.address === this.address)) this.agent = true;
    else if ((st?.shells ?? []).some((s) => s.address === this.address && s.embedded)) this.agent = false;
    return !!this.agent;
  }

  get _key() { return this.widthKey ?? this.address; }
  /** This terminal's width: the person's last drag of it (kept in storage), else a normal drawer's. */
  get prefW() {
    const all = this._widths();
    const v = Number(all ? all[this._key] : memW.get(this._key));
    return v > 0 ? Math.max(MIN_TERM_W, Math.min(v, innerWidth - 120)) : drawerW(innerWidth);
  }
  set prefW(w) {
    if (this.address == null) return;
    const v = Math.max(MIN_TERM_W, Math.min(Math.round(w), innerWidth - 120));
    memW.delete(this._key); memW.set(this._key, v);
    const all = this._widths();
    if (!all) return;
    delete all[this._key]; all[this._key] = v;   // the most recent last; the oldest go past MAX_WIDTHS
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_WIDTHS))) delete all[k];
    try { this.storage?.setItem(TERM_W_KEY, JSON.stringify(all)); } catch { /* full / blocked */ }
  }
  /** The stored widths ({} when none or unreadable), or null when storage does not work (memW then). */
  _widths() {
    let raw;
    try { raw = this.storage?.getItem(TERM_W_KEY); } catch { return null; }
    try { const v = JSON.parse(raw ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
  }

  _build(host) {
    const root = this.root = mk("aside", "convo term-drawer");
    root.hidden = true;
    root.setAttribute("role", "dialog");
    this.handle = mk("div", "term-handle");
    const head = mk("header", "convo-head");
    const who = mk("div", "convo-who");
    this.nameEl = mk("div", "convo-name"); this.subEl = mk("div", "convo-sub");
    who.append(this.nameEl, this.subEl);
    this.closeBtn = mk("button", "convo-x", "×"); this.closeBtn.type = "button";
    this.closeBtn.title = t("收起（终端继续运行）");
    this.closeBtn.setAttribute("aria-label", t("关闭"));
    // an agent's drawer: back to its chat (a speech bubble)
    this.switchBtn = mk("button", "btn ghost convo-switch"); this.switchBtn.type = "button"; this.switchBtn.hidden = true;
    this.switchBtn.title = this.secretary ? t("翻回 Standup 和对话") : t("切换到对话"); this.switchBtn.setAttribute("aria-label", this.switchBtn.title);
    this.switchBtn.append(chatIcon());
    this.unreadEl = mk("span", "convo-unread");   // an agent's unread reply / waiting ask, shown on the strip only
    head.append(who, this.unreadEl, this.switchBtn, this.closeBtn);
    if (this.secretary) { root.classList.add("secretary"); this.stateEl = mk("span", "convo-state"); this.switchBtn.before(this.stateEl); }
    this.noteEl = mk("div", "term-note"); this.noteEl.hidden = true;
    this.reconnectBtn = mk("button", "btn ghost term-reconnect", t("重新连接")); this.reconnectBtn.type = "button"; this.reconnectBtn.hidden = true;
    this.bodyEl = mk("div", "term-body");
    root.append(this.handle, head, this.noteEl, this.reconnectBtn, this.bodyEl);
    host.append(root);

    this.closeBtn.addEventListener("click", () => this.close());
    this.switchBtn.addEventListener("click", (e) => { e.stopPropagation(); if (this.address != null) this.onSwitch?.(this.address, "chat"); });
    this.reconnectBtn.addEventListener("click", () => this._attach());
    root.addEventListener("keydown", (e) => e.stopPropagation());
    root.addEventListener("pointerdown", () => this.onFocus?.(this));
    root.addEventListener("focusin", () => { root.classList.remove("finished"); this.onFocus?.(this); this._maybeSeen(); });
    this.handle.addEventListener("pointerdown", (e) => this._drag(e));
    // drag files in: their paths are pasted at the prompt (copied beside a remote terminal first), nothing is run
    let depth = 0;
    const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes("Files");
    const live = () => this.address != null && this.session != null && !this.ended;
    root.addEventListener("dragenter", (e) => { if (!hasFiles(e) || !live()) return; e.preventDefault(); depth++; root.classList.add("dropping"); });
    root.addEventListener("dragover", (e) => { if (!hasFiles(e) || !live()) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; });
    root.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; root.classList.remove("dropping"); } });
    root.addEventListener("drop", (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); depth = 0; root.classList.remove("dropping");
      this.dropFiles(droppedFiles(e.dataTransfer, globalThis.window?.shinazabu?.pathForFile));
    });
    if (globalThis.ResizeObserver) { this.ro = new ResizeObserver(() => this._refit()); this.ro.observe(this.bodyEl); }
  }

  _drag(e) {
    e.preventDefault();
    const x0 = e.clientX, out = this.root.classList.contains("secretary") ? -1 : 1, w0 = this.root.getBoundingClientRect().width || this.prefW;
    this.root.classList.add("resizing");
    const move = (m) => { this.prefW = w0 + out * (x0 - m.clientX); this.onResize?.(); };
    const up = () => {
      this.root.classList.remove("resizing");
      globalThis.removeEventListener("pointermove", move); globalThis.removeEventListener("pointerup", up);
      this._refit();
    };
    globalThis.addEventListener("pointermove", move); globalThis.addEventListener("pointerup", up);
  }

  /** Focus the terminal (Cmd+← / → between drawers). */
  focusMain() { this.xterm?.focus?.(); }
  open(address) {
    if (!address) return;
    const same = address === this.address;
    this.address = address;
    this.root.dataset.address = address;   // for the welcome tour's coach marks
    this.root.hidden = false;
    if (!same) {
      this.agent = false; this.agentName = null; this.wasHere = false;
      this.turn = null; this.root.classList.remove("finished");   // a drawer opened on a finished agent does not glow
      this._teardown();
      this.dead = false; this.ended = false; this.early = [];
      // paths in a terminal on this machine open with the system's apps; another machine's paths are not links
      const local = !String(address).includes("/");
      // an agent's TUI (Claude Code, Codex…) takes ESC CR as a newline: Shift+Enter sends it; a shell keeps xterm's own
      // a URL click goes to the term's own openUrl when it has one (the welcome world's: nothing), else the browser
      const openUrl = this.term.openUrl ? (u) => this.term.openUrl(u) : undefined;
      this.xterm = this.createXterm(this.bodyEl, { openPath: local && this.term.openPath ? (p) => this._openPath(p) : null, openUrl, shiftEnter: this.isAgent ? "\x1b\r" : null });
      this.xterm.onData((d) => { if (this.session != null && !this.ended) this.term.input(this.session, d); });
      this.xterm.onFocus(() => { if (this.session != null) this.term.focus(this.session, true); });
      this.xterm.onBlur(() => { if (this.session != null) this.term.focus(this.session, false); });
      this._attach();
    }
    this.update();
  }

  /** The backend only attaches office terminals and agents it knows: wait (up to waitMs) for it to be in the world. */
  _known() { return (this.getState()?.shells ?? []).some((s) => s.address === this.address && s.embedded) || this.isAgent; }
  _attach() {
    const address = this.address;
    this.ended = false; this.endReason = null; this.reconnectBtn.hidden = true;
    this._note(t("连接中…"));
    this._stopWait();
    if (this._known()) return this._doAttach();
    this.waiting = true;
    this.waitTimer = setTimeout(() => {
      this.waitTimer = null;
      if (!this.waiting || this.dead || this.address !== address) return;
      this.waiting = false;
      this._note(t("连不上：{m}", { m: t("终端还没出现在办公室里") }), true);
      this.reconnectBtn.hidden = false;
    }, this.waitMs);
  }
  _stopWait() { this.waiting = false; clearTimeout(this.waitTimer); this.waitTimer = null; }

  async _doAttach() {
    const address = this.address;
    const { cols, rows } = this.xterm.fit();
    this.size = `${cols}x${rows}`;
    this.session = null; this.early = []; this.attaching = true;
    try {
      const r = await this.term.attach(address, cols, rows);
      this.attaching = false;
      if (this.address !== address || this.dead) { this.early = []; this.term.detach(r.session); return; }
      this.session = r.session;
      this._note("");
      this._refit();   // the drawer may have been resized while the attach was in flight
      for (const [s, b] of this.early.splice(0)) if (s === this.session) this._data(b);
      this.xterm.focus();
    } catch (err) {
      this.attaching = false; this.early = [];
      if (this.address !== address) return;
      this._note(t("连不上：{m}", { m: err?.message ?? String(err) }), true);
      this.reconnectBtn.hidden = false;
    }
  }

  _openPath(p) {
    Promise.resolve(this.term.openPath(p, this.address)).catch((err) => {
      this._note(t("打不开：{m}", { m: err?.message ?? String(err) }));
      clearTimeout(this.noteTimer);
      this.noteTimer = setTimeout(() => { if (this.noteEl.textContent.startsWith(t("打不开：{m}", { m: "" }))) this._note(""); }, 5000);
    });
  }
  /** A note that goes away by itself after a few seconds (unless another replaced it). */
  _flash(text, keep = false) {
    this._note(text, keep);
    clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => { if (this.noteEl.textContent === text) this._note(""); }, 5000);
  }
  /** Paste dropped files' paths into the terminal: a terminal on another machine gets them copied there first. */
  async dropFiles(list) {
    const address = this.address, session = this.session;
    if (address == null || session == null || this.ended) return false;
    if (!list?.length) { if (list) this._flash(t("只能拖本机的文件进来。"), true); return false; }
    if (!this.request || !this.connected()) { this._flash(t("后台未连接，文件没有加进来。"), true); return false; }
    const remote = String(address).includes("/");
    if (remote && list.some((x) => x.dir)) { this._flash(t("文件夹不能拖给另一台机器上的 agent。"), true); return false; }
    if (remote) this._note(t("正在把 {n} 个文件传到 {machine}…", { n: list.length, machine: address.slice(0, address.indexOf("/")) }));
    try {
      const r = await this.request("put_files", { address, paths: list.map((x) => x.path) });
      if (this.address !== address || this.session !== session || this.ended) return false;
      const words = (r?.paths ?? []).map(shellWord).join(" ");
      if (!words) { this._note(""); return false; }
      if (this.xterm?.paste) this.xterm.paste(words + " "); else this.term.input(session, words + " ");
      this.xterm?.focus?.();
      if (r?.copied) this._flash(t("已传到 {machine}，路径已粘贴", { machine: address.slice(0, address.indexOf("/")) }));
      else this._note("");
      return true;
    } catch (e) {
      if (this.address === address) this._flash(t("文件没加进来：{m}", { m: e?.message ?? String(e) }), true);
      return false;
    }
  }
  /** An office terminal's output makes its person type; an agent's state comes from its Herdr status instead. */
  _data(bytes) { this.xterm?.write(bytes); if (!this.isAgent) this.onActive(this.address); }
  _note(text, keep) {
    this.noteEl.textContent = text; this.noteEl.hidden = !text;
    this.noteEl.classList.toggle("err", !!keep);
  }
  _gone() { if (this.onGone) this.onGone(); else this.close(); }
  _ended(reason) {
    if (reason === "exited" || reason === "killed") { this._gone(); return; }
    this.ended = true; this.endReason = reason; this.session = null; this.early = [];
    this._note(t("终端连接已结束（{reason}）", { reason }), true);
    this.reconnectBtn.hidden = false;
  }

  /** Fit to the drawer and tell the shell when the size changed (skipped while folded / hidden). */
  _refit() {
    if (!this.xterm || !this.isOpen || this.root.classList.contains("folded")) return;
    const { cols, rows } = this.xterm.fit();
    if (this.session == null || this.ended) return;   // this.size is what the shell was last told; nothing to tell yet
    const key = `${cols}x${rows}`;
    if (key === this.size) return;
    this.size = key;
    this.term.resize(this.session, cols, rows);
  }
  /** Conversations placed / folded / unfolded the drawer: an unfolded strip shows the terminal's live end. */
  layoutChanged() {
    const folded = this.root.classList.contains("folded"), unfolded = this.wasFolded && !folded;
    this.wasFolded = folded;
    this._refit(); this._maybeSeen();
    if (unfolded) this.xterm?.scrollToBottom?.();
  }
  /**
   * An agent's turn that ends (done, or working → idle for one that never reports done) while the drawer lacks the
   * focus lights it with the same green inner glow as its chat, until it gets the focus.
   */
  _finishGlow(p) {
    const now = { state: p.state, since: p.since ?? null }, was = this.turn;
    this.turn = now;
    if (!was) return;
    const ended = (now.state === "done" && (was.state !== "done" || was.since !== now.since)) || (was.state === "working" && now.state === "idle");
    if (ended && !this.focused) this.root.classList.add("finished");
  }
  /** Whether the keyboard focus is in this drawer. */
  get focused() { const a = globalThis.document?.activeElement; return !!a && this.root.contains(a); }
  /**
   * An agent's finished turn, read in its terminal: tell the core it was seen (once per turn), as its chat does. Only
   * while the drawer has the focus (never as a strip): until then the inbox counts it and the agent keeps cheering.
   */
  _maybeSeen() {
    if (!this.request || !this.isOpen || !this.isAgent) return;
    const p = agentsOf(this.getState()).find((x) => x.address === this.address);
    if (!p || p.state !== "done" || this.root.classList.contains("folded") || !this.focused) return;
    const key = `${p.address}|${p.since ?? ""}`;
    if (this.seenKey === key || !this.connected()) return;
    this.seenKey = key;
    Promise.resolve(this.request("mark_seen", { address: p.address })).catch(() => { if (this.seenKey === key) this.seenKey = null; });
  }

  update() {
    if (!this.isOpen) return;
    const st = this.getState();
    const agent = this.isAgent;
    const person = agentsOf(st).find((p) => p.address === this.address);
    const shell = (st.shells ?? []).find((s) => s.address === this.address);
    if (person || shell) this.wasHere = true;
    else if (this.wasHere && (Array.isArray(st.people) || Array.isArray(st.shells))) { this._gone(); return; }
    const room = (st.rooms ?? []).find((r) => r.id === (person ?? shell)?.room);
    if (person) this.agentName = person.name || this.address;
    this.switchBtn.hidden = !agent || !this.onSwitch;
    if (this.stateEl) { this.stateEl.className = `convo-state ${person?.state ?? "gone"}`; this.stateEl.textContent = stateText(person?.state); }
    if (person) this._finishGlow(person);
    // the strip marks an agent's unread reply or waiting ask, as its chat's does (styles.css shows it only when folded)
    const unread = agent ? unreadOf(st, this.address) : null;
    this.root.dataset.unread = unread?.kind ?? "";
    this.unreadEl.title = unread?.title ?? "";
    this.nameEl.textContent = agent ? this.agentName ?? this.address : room?.name ?? shell?.title ?? this.address;
    this.nameEl.title = this.nameEl.textContent;
    this.subEl.textContent = room?.folder ?? "";
    this.root.setAttribute("aria-label", t("终端 {address}", { address: this.address }));
    if (this.waiting && this._known()) { this._stopWait(); this._doAttach(); }
    this._maybeSeen();
  }
  /** The backend is back: retry a failed attach, and re-attach a stream lost with the backend link or the core. */
  reconnected() {
    if (!this.isOpen || this.session != null || this.attaching || this.waiting) return;
    const lost = this.ended && (this.endReason === "connection" || this.endReason === "down");
    if (lost || (!this.ended && !this.reconnectBtn.hidden)) this._attach();
  }

  _teardown() {
    this._stopWait();
    if (this.session != null) { try { this.term.detach(this.session); } catch { /* gone */ } }
    this.session = null;
    try { this.xterm?.dispose(); } catch { /* already gone */ }
    this.xterm = null; this.bodyEl.replaceChildren();
  }
  _unsubscribe() { for (const u of this.unsubs.splice(0)) { try { u?.(); } catch { /* gone */ } } }
  destroy() { this.close(); this._unsubscribe(); this.root.remove(); }
  /** Closing for good (Conversations builds a new drawer for the next open): detach and stop listening to the term client. */
  close() {
    if (!this.isOpen) return;
    const a = this.address;
    this.address = null; this.wasHere = false; this.root.hidden = true; this.dead = true;
    this._teardown(); this.ro?.disconnect(); this._unsubscribe();
    this.onClose?.(a);
  }
}

/** base64 → bytes (atob in the renderer; Buffer under node tests). */
function fromBase64(b64) {
  if (typeof atob === "function") {
    const bin = atob(b64 ?? ""), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64 ?? "", "base64"));
}

/**
 * The drawers' term client over the backend socket: attach → term_attach; input / resize / focus / detach are
 * fire-and-forget term_* ops; "term" pushes (base64) become bytes, "term_end" pushes end a session, and the socket
 * leaving "connected" ends every attached session with reason "connection". onData / onEnd return an unsubscribe.
 */
export function termClient(backend) {
  const dataFns = new Set(), endFns = new Set(), live = new Set();
  const fire = (op, args) => { try { Promise.resolve(backend.request(op, args)).catch(() => {}); } catch { /* not connected */ } };
  const ended = (session, reason) => { live.delete(session); for (const f of [...endFns]) f(session, reason); };
  backend.on("term", (m) => {
    if (m?.session == null) return;
    const bytes = fromBase64(m.data);
    for (const f of [...dataFns]) f(m.session, bytes);
  });
  backend.on("term_end", (m) => { if (m?.session != null) ended(m.session, m.reason ?? "ended"); });
  backend.on("status", (s) => { if (s !== "connected") for (const session of [...live]) ended(session, "connection"); });
  return {
    async attach(address, cols, rows) {
      const r = await backend.request("term_attach", { address, cols, rows });
      if (r?.session != null) live.add(r.session);
      return r;
    },
    input: (session, data) => fire("term_input", { session, data }),
    resize: (session, cols, rows) => fire("term_resize", { session, cols, rows }),
    focus: (session, on) => fire("term_focus", { session, on: !!on }),
    detach: (session) => { live.delete(session); fire("term_detach", { session }); },
    openPath: (path, address) => backend.request("open_path", { path, address }),   // relative: the space's folder
    onData: (fn) => { dataFns.add(fn); return () => dataFns.delete(fn); },
    onEnd: (fn) => { endFns.add(fn); return () => endFns.delete(fn); },
  };
}
