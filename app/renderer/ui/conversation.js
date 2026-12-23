// F6 · Conversation panel: one person's last few posts (Markdown; a post per ask / finished turn, as Hakoniwa's office
// conversation keeps them), a live "working" line on top while they work, their permission ask, and
// a box for the next message. A drawer on the right edge: the rest of the scene stays free to orbit and click.
// Agent text is untrusted: Markdown goes through ui/markdown.js (marked + DOMPurify), everything else is textContent.
// Links never navigate the window: a click asks the backend to open the URL in the system browser (open_url).

import { describe } from "./inbox.js";
import { askFor, approvalView, approveRequest, reasonText, transportText } from "./approval.js";
import { keyAction } from "./keys.js";
import { safeHref } from "./markdown.js";
import { linkPaths, linkOpens } from "./paths.js";
import { isTransport } from "./dialog.js";
import { t } from "../i18n.js";
import { agentBadge } from "./nametags.js";
import { terminalIcon } from "./icons.js";

const PATH_HINT = () => t(/Mac/i.test(globalThis.navigator?.platform ?? "") ? "⌘ 单击用系统软件打开" : "Ctrl 单击用系统软件打开");

/** Longest agent name (the backend's rename op checks the same). */
export const MAX_NAME = 60;

/** Posts shown at most: the backend keeps the newest Settings → chatHistory (1–20) answers / asks per agent plus the
 *  person's prompts among them, and trims to that itself. */
export const SHOWN_POSTS = 40;
const POST_TAG = () => ({ done: t("完成"), blocked: t("等你批准"), prompt: t("你") });
/** "just now" / "3 min ago" / "2 h ago" / "12-04 21:40". */
export function ago(at, now = Date.now()) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return t("刚刚");
  if (s < 3600) return t("{n} 分钟前", { n: Math.floor(s / 60) });
  if (s < 86400) return t("{n} 小时前", { n: Math.floor(s / 3600) });
  const d = new Date(at), z = (n) => String(n).padStart(2, "0");
  return `${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;
}
/** A path as a shell word: left bare when it is plain, else single-quoted (what Herdr pastes for a dropped file). */
export const shellWord = (p) => (/^[A-Za-z0-9._\/~@%+=:,-]+$/.test(p) ? p : `'${String(p).replace(/'/g, `'\\''`)}'`);
/** Dropped files → [{ path, dir }]: local paths only (pathFor: window.shinazabu.pathForFile); dir from the drop's entries. */
export function droppedFiles(dataTransfer, pathFor) {
  const items = [...(dataTransfer?.items ?? [])].filter((it) => it.kind === "file");
  const files = items.length ? items.map((it) => ({ file: it.getAsFile?.(), dir: !!it.webkitGetAsEntry?.()?.isDirectory })) : [...(dataTransfer?.files ?? [])].map((file) => ({ file, dir: false }));
  return files.map(({ file, dir }) => ({ path: file ? pathFor?.(file) ?? "" : "", dir })).filter((x) => x.path);
}
const STATE_TEXT = () => ({ working: t("工作中"), blocked: t("等你批准"), done: t("完成了"), idle: t("空闲"), gone: t("已离开") });
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const btn = (cls, text, title) => { const b = mk("button", cls, text); b.type = "button"; if (title) b.title = title; return b; };

export class ConversationPanel {
  /**
   * host: element the drawer is added to; getState(): the world; request(op, args): Promise (backend or fake);
   * connected(): bool; markdown: createMarkdown(window); onClose(address): after the panel closes;
   * onSwitch(address, "terminal"): show this agent's terminal in this drawer's place.
   */
  /** drafts: optional { get(address), set(address, text) } (kept per person across close / reopen); onFocus(panel): it was used;
   *  localLabel: the local machine's name in the header (else t("本机")). */
  constructor({ host, getState, request, connected = () => true, markdown, onClose, drafts = null, onFocus = null, onSwitch = null, localLabel = null }) {
    Object.assign(this, { getState, request, connected, markdown, onClose, drafts, onFocus, onSwitch, localLabel });
    this.address = null;
    this._build(host);
  }
  get isOpen() { return this.address != null; }

  _build(host) {
    const root = this.root = mk("aside", "convo");
    root.hidden = true;
    // the focus arriving: the finish glow goes and a waiting reply is read
    root.addEventListener("focusin", () => { root.classList.remove("finished"); this._maybeSeen(); });
    root.setAttribute("role", "dialog");
    const head = mk("header", "convo-head");
    // the agent's type (Herdr's icon on its tile), with its state as a dot on the corner
    this.agentEl = mk("span", "convo-agent");
    this.dot = mk("span", "convo-dot");
    this.agentEl.append(this.dot);
    const who = mk("div", "convo-who");
    this.nameEl = mk("div", "convo-name"); this.subEl = mk("span", "convo-context");
    // click the name to rename the agent (an input in its place; Enter or leaving it saves, Esc cancels)
    this.nameEl.setAttribute("role", "button"); this.nameEl.tabIndex = 0;
    this.nameInput = mk("input", "convo-name-input");
    Object.assign(this.nameInput, { type: "text", spellcheck: false, autocomplete: "off", maxLength: MAX_NAME, hidden: true });
    this.nameInput.setAttribute("aria-label", t("名字"));
    const identity = mk("div", "convo-sub convo-identity");
    this.modelEl = mk("span", "convo-model");
    this.modelText = mk("span", "convo-model-text");
    this.modelEl.append(this.modelText);
    this.modelEl.hidden = true;
    identity.append(this.subEl, this.modelEl);
    who.append(this.nameEl, this.nameInput, identity);
    this.stateEl = mk("span", "convo-state");
    // this agent's terminal in this drawer's place (a window with a prompt)
    this.switchBtn = btn("btn ghost convo-switch", null, t("切换到终端"));
    this.switchBtn.setAttribute("aria-label", t("切换到终端"));
    this.switchBtn.append(terminalIcon());
    this.closeBtn = btn("convo-x", "×", t("关闭"));
    this.closeBtn.setAttribute("aria-label", t("关闭"));
    this.unreadEl = mk("span", "convo-unread");   // shown on a folded drawer's strip only
    head.append(this.agentEl, who, this.unreadEl, this.stateEl, this.switchBtn, this.closeBtn);

    this.activityEl = mk("div", "convo-activity");
    this.body = mk("div", "convo-body");
    this.metaEl = mk("div", "convo-meta");
    this.mdEl = mk("div", "convo-posts");
    this.body.append(this.metaEl, this.mdEl);

    this.approvalEl = mk("section", "convo-approval");
    this.approvalEl.hidden = true;

    const foot = mk("footer", "convo-input");
    this.input = mk("textarea", "convo-text");
    this.input.rows = 2;
    this.sendBtn = btn("btn primary convo-send", t("发送"));
    const row = mk("div", "convo-row");
    row.append(this.input, this.sendBtn);
    this.noteEl = mk("div", "convo-note");
    foot.append(row, this.noteEl, mk("div", "convo-hint", t("Enter 发送 · Shift+Enter 换行 · {key} 收起", { key: /Mac/i.test(globalThis.navigator?.platform ?? "") ? "Cmd+↓" : "Alt+↓" })));

    root.append(head, this.activityEl, this.body, this.approvalEl, foot);
    host.append(root);

    this.closeBtn.addEventListener("click", () => this.close());
    this.nameEl.addEventListener("click", () => this.startRename());
    this.nameEl.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); this.startRename(); } });
    let nameComposing = false;
    this.nameInput.addEventListener("compositionstart", () => { nameComposing = true; });
    this.nameInput.addEventListener("compositionend", () => { nameComposing = false; });
    this.nameInput.addEventListener("keydown", (e) => {
      if (nameComposing || e.isComposing || e.keyCode === 229) return;
      if (e.key === "Enter") { e.preventDefault(); this.commitRename(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this.cancelRename(); }   // Esc here never closes the drawer
    });
    this.nameInput.addEventListener("blur", () => { if (this.renaming) this.commitRename(); });
    this.switchBtn.addEventListener("click", () => this._toTerminal());
    this.sendBtn.addEventListener("click", () => this._send());
    this.composing = false;
    this.input.addEventListener("compositionstart", () => { this.composing = true; });
    this.input.addEventListener("compositionend", () => { this.composing = false; });
    this.input.addEventListener("keydown", (e) => {
      if (keyAction(e, this.composing) === "send") { e.preventDefault(); this._send(); }
    });
    this.input.addEventListener("input", () => { if (this.address) this.drafts?.set(this.address, this.input.value); });
    root.addEventListener("pointerdown", () => this.onFocus?.(this));
    // a click anywhere else in the drawer is a click in the message box: not on a control (button, link, the name, a
    // path, a field) and not the end of a text selection (copying from a reply)
    root.addEventListener("click", (e) => {
      if (!this.address || this.input.disabled || this.renaming) return;
      if (e.target?.closest?.("a, button, input, textarea, select, label, [role=button], [contenteditable], .md-path")) return;
      const sel = root.ownerDocument.defaultView?.getSelection?.();
      if (sel && !sel.isCollapsed && root.contains(sel.anchorNode)) return;
      this.input.focus({ preventScroll: true });
    });
    // drag files in: their paths go into the message (copied beside a remote agent first), nothing is sent
    let depth = 0;
    const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes("Files");
    root.addEventListener("dragenter", (e) => { if (!hasFiles(e) || !this.address) return; e.preventDefault(); depth++; root.classList.add("dropping"); });
    root.addEventListener("dragover", (e) => { if (!hasFiles(e) || !this.address) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; });
    root.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; root.classList.remove("dropping"); } });
    root.addEventListener("drop", (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); depth = 0; root.classList.remove("dropping");
      this.dropFiles(droppedFiles(e.dataTransfer, globalThis.window?.shinazabu?.pathForFile));
    });
    root.addEventListener("focusin", () => this.onFocus?.(this));
    // file paths in the reply (local agents): a Cmd / Ctrl click opens one with the system's app (relative: the space's folder)
    this.mdEl.addEventListener("click", (e) => {
      const el = e.target?.closest?.(".md-path");
      if (!el || !this.mdEl.contains(el) || !linkOpens(e)) return;
      e.preventDefault();
      this.request("open_path", { path: el.dataset.path, address: this.address }).catch((err) => this._note(t("打不开：{m}", { m: err.message }), "err"));
    });
    // links in the reply: never navigate the app window; open http(s) in the system browser through the backend
    const onLink = (e) => {
      const a = e.target?.closest?.("a");
      if (!a || !this.mdEl.contains(a)) return;
      e.preventDefault();
      if (e.type !== "click") return;
      const url = safeHref(a.getAttribute("href"));
      if (url) this.request("open_url", { url }).catch((err) => this._note(t("打不开链接：{m}", { m: err.message }), "err"));
    };
    this.mdEl.addEventListener("click", onLink);
    this.mdEl.addEventListener("auxclick", onLink);
    this.mdEl.addEventListener("dragstart", (e) => { if (e.target?.closest?.("a")) e.preventDefault(); });
  }

  // ---- open / close ----
  /** check: coming from the agent's terminal, where another session may have been resumed (see the posts op). */
  open(address, { check = false } = {}) {
    if (!address) return;
    const same = address === this.address;
    this.address = address;
    this.root.dataset.address = address;   // for the welcome tour's coach marks
    this.root.hidden = false;
    if (!same) {
      this.wasHere = false;
      this.feed = { status: "loading", list: [] };
      this.fetchedKey = undefined; this.seenKey = null; this.feedSig = null;
      this.turn = null; this.root.classList.remove("finished");   // a drawer opened on a finished agent does not glow
      this.approval = { busy: false, answeredAskId: null, note: null, entryKey: null };
      this.approvalSig = null; this.input.value = this.drafts?.get(address) ?? ""; this._note("");
      this.pendingName = null; this.renameToken = null; this.nameInput.hidden = true; this.nameEl.hidden = false;
      this.mdEl.replaceChildren(); this.stickBottom = true;
      this._fetchReply(true, check);
    }
    this.update();
    this.input.focus({ preventScroll: true });
  }
  /**
   * A turn that ends (done, or working → idle for an agent that never reports done) while the drawer does not have the
   * focus lights it with a green inner glow until it gets the focus (focusin). The first look after opening only notes
   * where the agent is.
   */
  _finishGlow(p) {
    const now = p ? { state: p.state, since: p.since ?? null } : null, was = this.turn;
    this.turn = now;
    if (!now || !was) return;
    const ended = (now.state === "done" && (was.state !== "done" || was.since !== now.since)) || (was.state === "working" && now.state === "idle");
    if (ended && !this.focused) this.root.classList.add("finished");
  }
  /** Conversations folded or unfolded the drawer: an unfolded one reads its reply now. */
  layoutChanged() {
    const folded = this.root.classList.contains("folded"), unfolded = this.wasFolded && !folded;
    this.wasFolded = folded;
    this._nameTitle(this._who().person); this._maybeSeen();
    if (unfolded) this._toBottom();
  }
  /**
   * The newest posts in view: a strip hides the body, which loses its scroll (back at the top, the oldest), so an
   * unfolded one goes to the bottom, now and again once it has its width (its text wraps into fewer lines).
   */
  _toBottom() {
    const b = this.body;
    this.stickBottom = true;
    b.scrollTop = b.scrollHeight;
    const again = (e) => { if (e.target !== this.root || e.propertyName !== "width") return; this.root.removeEventListener("transitionend", again); b.scrollTop = b.scrollHeight; };
    this.root.addEventListener("transitionend", again);
  }
  /** The name's tooltip: "click to rename", except on a strip (a click there opens the drawer). */
  _nameTitle(p) {
    const folded = this.root.classList.contains("folded");
    this.nameEl.title = p && !folded ? t("{name} · 点击改名", { name: this.nameEl.textContent }) : this.nameEl.textContent;
  }
  /** Focus the composer (Cmd+← / → between drawers). */
  focusMain() { this.input.focus({ preventScroll: true }); }
  // ---- rename ----
  get renaming() { return !this.nameInput.hidden; }
  startRename() {
    const p = this._who().person;
    if (!p || this.renaming || this.root.classList.contains("folded")) return false;
    this.nameInput.value = this.pendingName ?? p.name ?? "";
    this.nameEl.hidden = true; this.nameInput.hidden = false;
    this.nameInput.focus(); this.nameInput.select();
    return true;
  }
  cancelRename() {
    if (!this.renaming) return;
    this.nameInput.hidden = true; this.nameEl.hidden = false;
    this.nameEl.focus?.({ preventScroll: true });
  }
  /** Save the typed name (rename op). Shown at once; the world brings the real one. Empty = the name it reports itself. */
  async commitRename() {
    if (!this.renaming) return false;
    const address = this.address, p = this._who().person;
    const name = this.nameInput.value.replace(/\s+/g, " ").trim();
    this.nameInput.hidden = true; this.nameEl.hidden = false;
    if (!p || name === (this.pendingName ?? p.name)) return false;
    if (!this.connected()) { this._note(t("后台未连接，名字没有改。"), "err"); return false; }
    const token = this.renameToken = {};
    if (name) this.pendingName = name;
    this.update();
    try {
      await this.request("rename", { address, name });
      return true;
    } catch (err) {
      if (this.address === address) this._note(t("没改成名字：{m}", { m: err.message }), "err");
      return false;
    } finally {
      // the world carries the new name by now (or it failed): stop overriding it
      if (this.renameToken === token) { this.pendingName = null; if (this.address === address) this.update(); }
    }
  }

  /** Remove the drawer from the page (a closed panel of the multi-panel set is not reused). */
  destroy() { this.close(); this.root.remove(); }
  close() {
    if (!this.isOpen) return;
    const a = this.address;
    this.address = null; this.wasHere = false; this.root.hidden = true; this.replyToken = null;
    this.input.blur();
    this.onClose?.(a);
  }
  /** The backend came back (restart / reconnect): fetch the reply again; asks come from the new world (stale ones drop). */
  reconnected() {
    if (!this.isOpen) return;
    this.approval.busy = false; this.approval.answeredAskId = null; // a "connection lost" note stays: the person still has to check
    this.approvalSig = null;
    this._fetchReply(true);
    this.update();
  }

  /** Read the posts again now (the chat history setting changed). */
  refreshPosts() { if (this.isOpen) { this._fetchReply(true); this.update(); } }

  // ---- data ----
  _who() { return describe(this.getState(), this.address); }
  /** Refetch when the backend recorded a new post (p.posts) or the state settles (a first post may be seeded). */
  _fetchKey(p) { return p ? `${p.posts ?? 0}|${p.state === "working" ? "w" : `${p.state}|${p.since ?? ""}`}` : null; }
  _fetchReply(force = false, check = false) {
    const p = this._who().person;
    const key = this._fetchKey(p);
    if (!force && (key == null || key === this.fetchedKey)) return;
    this.fetchedKey = key;
    if (!this.connected()) { if (this.feed.status === "loading") this.feed = { status: "offline", list: [] }; return; }
    const address = this.address, token = this.replyToken = {};
    if (this.feed.status !== "ok") this.feed = { status: "loading", list: [] };
    this.request("posts", check ? { address, check: true } : { address }).then((list) => {
      if (this.replyToken !== token || this.address !== address) return;
      this.feed = { status: "ok", list: Array.isArray(list) ? list.slice(0, SHOWN_POSTS) : [] };
      this.update();
      this._maybeSeen();
    }, (e) => {
      if (this.replyToken !== token || this.address !== address) return;
      this.feed = { ...this.feed, status: this.feed.list.length ? "ok" : "error", error: e.message };
      if (this.feed.list.length) this._note(t("回复没有刷新：{m}", { m: e.message }), "err");
      this.update();
    });
  }
  /** Whether the keyboard focus is in this drawer. */
  get focused() { const a = globalThis.document?.activeElement; return !!a && this.root.contains(a); }
  /**
   * A done reply was shown: tell the core it was seen (once per waiting episode). Only once the drawer has the focus
   * (and so never while it is folded into a strip): until then the reply is unread, the inbox keeps counting it and the
   * agent keeps its done pose.
   */
  _maybeSeen() {
    const p = this._who().person;
    if (!p || p.state !== "done" || this.feed.status !== "ok" || !this.feed.list.length) return;
    if (this.root.classList.contains("folded") || !this.focused) return;
    const key = `${p.address}|${p.since ?? ""}`;
    if (this.seenKey === key || !this.connected()) return;
    this.seenKey = key;
    this.request("mark_seen", { address: p.address }).catch(() => { this.seenKey = null; });
  }

  // ---- drawing ----
  /** Call on every world change (and after local state changes). Only changed parts are redrawn. */
  update() {
    if (!this.isOpen) return;
    const st = this.getState();
    const { person: p, roomName, machine } = describe(st, this.address);
    if (p) this.wasHere = true;
    else if (this.wasHere && Array.isArray(st?.people)) { this.close(); return; }
    const state = p ? p.state : "gone";
    this.root.dataset.state = state;
    this._finishGlow(p);
    this.nameEl.textContent = (p && this.pendingName) || (p?.name ?? this.lastName ?? this.address);
    if (p) this.lastName = p.name;
    this._nameTitle(p);
    this.nameEl.classList.toggle("editable", !!p);
    this.subEl.textContent = [machine ?? this.localLabel ?? t("本机"), roomName || null, p?.app || null].filter(Boolean).join(" · ");
    this.modelText.textContent = p?.model ? [p.model, p.effort].filter(Boolean).join(" · ") : "";
    this.modelEl.title = this.modelText.textContent;
    this.modelEl.hidden = !p?.model;
    this.dot.className = `convo-dot ${state}`;
    const app = p?.app ?? this.lastApp ?? null;
    if (p) this.lastApp = p.app ?? null;
    if (this.agentApp !== app || !this.agentEl.firstChild || this.agentEl.firstChild === this.dot) {
      this.agentApp = app;
      const badge = agentBadge(app);
      if (this.agentEl.firstChild !== this.dot) this.agentEl.firstChild.replaceWith(badge); else this.agentEl.prepend(badge);
    }
    // the strip of a folded drawer marks an unread reply or a waiting ask (styles.css shows it only when folded)
    const entry = (st.inbox ?? []).find((e) => e?.address === this.address && (e.kind === "ask" || e.kind === "done"));
    this.root.dataset.unread = entry?.kind ?? "";
    this.unreadEl.title = entry?.kind === "ask" ? t("请求权限") : entry ? t("完成了，有新回复") : "";
    this.stateEl.className = `convo-state ${state}`;
    // a turn that ended while a background shell or subagent it started still runs (the backend's call): say what still runs
    const bg = (state === "done" || state === "idle") && p?.background ? ` · ${p.background}` : "";
    this.stateEl.textContent = (STATE_TEXT()[state] ?? state) + bg;
    this.root.setAttribute("aria-label", t("{name} 的会话", { name: this.nameEl.textContent }));
    this.switchBtn.disabled = !p;
    // while working the body shows what it is doing now: the previous reply is pushed out, not kept underneath
    this.activityEl.hidden = true;
    this._fetchReply(false);
    this._drawFeed(p);
    // approval
    this._drawApproval(askFor(st.inbox, this.address));
    // input
    this.input.placeholder = p ? t("给 {name} 发消息…", { name: p.name }) : t("这个人已经离开了");
    this.input.disabled = !p;
    this.sendBtn.disabled = !p || this.sending || !this.connected();
    this._maybeSeen();
  }
  /** Oldest at the top, newest at the bottom, and while working a live line (what it is doing now) last. Only redrawn
   *  when they change; stays scrolled to the bottom unless the person scrolled up to read. */
  _drawFeed(p) {
    const f = this.feed, working = p?.state === "working";
    const meta = f.status === "loading" ? t("正在读取最近的回复…")
      : f.status === "offline" ? t("后台未连接，连上后会读取回复")
      : f.status === "error" ? t("读不到回复：{m}", { m: f.error ?? "" })
      : !f.list.length && !working ? t("（还没有回复）") : "";
    this.metaEl.textContent = meta;
    this.metaEl.hidden = !meta;
    this.metaEl.className = `convo-meta ${f.status}`;
    const live = working ? (p.activity || (p.app !== "codex" && p.title) || t("正在工作…")) : null;
    const now = Date.now();
    const sig = JSON.stringify([live, f.list.map((x) => [x.id, ago(x.at, now)])]);
    if (sig === this.feedSig) return;
    this.feedSig = sig;
    const b = this.body, atBottom = this.stickBottom || b.scrollHeight - b.scrollTop - b.clientHeight < 48;
    const frag = document.createDocumentFragment();
    for (const x of [...f.list].reverse()) {
      const newest = f.list.find((y) => y.kind !== "prompt");
      const el = mk("div", `convo-post ${x.kind}${x === newest || x.kind === "prompt" ? "" : " old"}`);
      const head = mk("div", "post-head");
      head.append(mk("span", `post-tag ${x.kind}`, POST_TAG()[x.kind] ?? x.kind), mk("span", "post-time", ago(x.at, now)));
      if (x.source === "screen") head.append(mk("span", "post-time", t("读自屏幕")));
      const md = mk("article", "md");
      this.markdown.render(String(x.markdown ?? ""), md);
      if (!String(this.address).includes("/")) linkPaths(md, PATH_HINT());   // paths on this machine only
      if (x.kind === "prompt") {
        // the person's own message: You · time above, only the text in the bubble
        const bubble = mk("div", "prompt-bubble");
        bubble.append(md);
        el.append(head, bubble);
      } else el.append(head, md);
      frag.append(el);
    }
    if (live != null) {
      const el = mk("div", "convo-post live");
      el.append(mk("div", "post-head", null), mk("p", "convo-live", live));
      el.firstChild.append(mk("span", "post-tag working", t("工作中")));
      frag.append(el);
    }
    this.mdEl.replaceChildren(frag);
    if (atBottom) { b.scrollTop = b.scrollHeight; this.stickBottom = f.status !== "ok"; }
  }
  _drawApproval(entry) {
    const a = this.approval;
    const ek = entry ? `${entry.since}|${entry.askId ?? "?"}` : null;
    if (ek !== a.entryKey) { this.approvalEl.scrollTop = 0; a.entryKey = ek; if (a.note && !a.keepNote && !a.unsure) a.note = null; a.keepNote = false; } // an "unsure" note stays until the next answer or reopen
    const v = approvalView(entry, a);
    // connected() is part of the signature: buttons drawn disabled while offline come back after a reconnect
    const sig = JSON.stringify([v.mode, v.askId, v.question, v.buttons, v.busy, v.note, !!a.unsure, !!this.connected()]);
    if (sig === this.approvalSig) return;
    this.approvalSig = sig;
    const el = this.approvalEl;
    el.hidden = v.mode === "none" && !v.note;
    el.className = `convo-approval ${v.mode}`;
    const frag = document.createDocumentFragment();
    if (v.mode === "ask" || v.mode === "answered") {
      frag.append(mk("div", "ap-title", t("请求权限")));
      if (v.question) frag.append(mk("pre", "ap-question", v.question));
      if (v.mode === "answered") frag.append(mk("div", "ap-wait", t("已回答，等它继续…")));
      else {
        const row = mk("div", "ap-buttons");
        for (const b of v.buttons) {
          const el2 = btn(`btn ap-btn ${b.kind}`, `${b.want}. ${b.label}`);
          el2.disabled = v.busy || !this.connected();
          const shown = v.askId; // the exact id this button was drawn with
          el2.addEventListener("click", () => this._answer(b.want, shown));
          row.append(el2);
        }
        frag.append(row);
      }
    } else if (v.mode === "unreadable") {
      frag.append(mk("div", "ap-title", t("无法读取")));
      frag.append(mk("div", "ap-hint", t("读不准这个请求的选项，为了不按错，这里不提供按钮。请在终端里处理。")));
      if (v.question) frag.append(mk("pre", "ap-question", v.question));
      const open = btn("btn primary ap-to-term", t("切到终端"));
      open.addEventListener("click", () => this._toTerminal());
      frag.append(open);
    }
    if (v.note) frag.append(mk("div", "ap-note", v.note));
    if (v.note && a.unsure && v.mode !== "unreadable") { // the key may have been pressed: offer the terminal to check
      const open = btn("btn primary ap-check", t("切到终端"));
      open.addEventListener("click", () => this._toTerminal());
      frag.append(open);
    }
    el.replaceChildren(frag);
  }

  // ---- actions ----
  async _answer(want, shownAskId) {
    const a = this.approval, address = this.address;
    if (a.busy) return;
    const current = askFor(this.getState().inbox, address);
    const req = approveRequest(address, want, shownAskId, current);
    if (req.refuse) { a.note = reasonText(req.refuse); a.unsure = false; a.keepNote = true; this.approvalSig = null; this.update(); return; }
    a.busy = true; a.note = null; a.unsure = false; this.approvalSig = null; this.update();
    try {
      const r = await this.request("approve", req.args);
      if (this.address !== address) return;
      if (r && r.ok) a.answeredAskId = shownAskId;
      else { a.note = reasonText(r?.reason); a.keepNote = true; }
    } catch (e) {
      if (this.address !== address) return;
      // transport failure (closed / timeout): the request may have reached the backend and pressed the key
      a.note = transportText(e); a.unsure = true; a.keepNote = true;
    } finally {
      if (this.address === address) { a.busy = false; this.approvalSig = null; this.update(); }
    }
  }
  /** Put dropped files' paths into the message at the caret: an agent on another machine gets them copied there first. */
  async dropFiles(list) {
    const address = this.address, p = this._who().person;
    if (!address || !list?.length) { if (list && !list.length) this._note(t("只能拖本机的文件进来。"), "err"); return false; }
    if (!this.connected()) { this._note(t("后台未连接，文件没有加进来。"), "err"); return false; }
    const remote = address.includes("/");
    if (remote && list.some((x) => x.dir)) { this._note(t("文件夹不能拖给另一台机器上的 agent。"), "err"); return false; }
    if (remote) this._note(t("正在把 {n} 个文件传到 {machine}…", { n: list.length, machine: address.slice(0, address.indexOf("/")) }));
    try {
      const r = await this.request("put_files", { address, paths: list.map((x) => x.path) });
      if (this.address !== address) return false;
      const words = (r?.paths ?? []).map(shellWord).join(" ");
      if (!words) return false;
      const el = this.input, at = el.selectionStart ?? el.value.length, end = el.selectionEnd ?? at;
      const before = el.value.slice(0, at), sep = before && !/\s$/.test(before) ? " " : "";
      el.value = before + sep + words + " " + el.value.slice(end);
      const caret = (before + sep + words + " ").length;
      el.setSelectionRange?.(caret, caret);
      this.drafts?.set(address, el.value);
      el.focus({ preventScroll: true });
      this._note(r?.copied ? t("已传到 {name} 那台机器，路径已放进消息里", { name: p?.name ?? address }) : t("路径已放进消息里"), "ok");
      return true;
    } catch (e) {
      if (this.address === address) this._note(t("文件没加进来：{m}", { m: e.message }), "err");
      return false;
    }
  }
  async _send() {
    const text = this.input.value.replace(/\s+$/, "");
    const address = this.address;
    if (!text.trim() || this.sending || !address) return;
    if (!this.connected()) { this._note(t("后台未连接，消息没有发出。"), "err"); return; }
    this.sending = true; this.update();
    try {
      const r = await this.request("send", { address, text });
      if (this.address !== address) return;
      if (r && r.ok === false) this._note(t("没有发出：{m}", { m: r.error ?? r.reason ?? t("后台拒绝") }), "err");
      else { this.input.value = ""; this.drafts?.set(address, ""); this._note(t("已发送"), "ok"); }
    } catch (e) {
      if (this.address !== address) return;
      // closed / timeout: the request may have reached the backend and the text may already be pasted.
      // "not connected" never left this window: that one really was not sent.
      if (isTransport(e) && !/^not connected/.test(String(e?.message ?? ""))) {
        this._note(t("连接中断，不确定是否已发出，请在终端里确认"), "err", { label: t("切到终端"), run: () => this._toTerminal() });
      } else this._note(t("没有发出：{m}", { m: e.message }), "err");
    } finally { this.sending = false; this.update(); }
  }
  /** Show this agent's terminal in this drawer's place. */
  _toTerminal() { if (this.address) this.onSwitch?.(this.address, "terminal"); }
  /** action: optional { label, run } drawn as a button after the text (e.g. "Switch to terminal"). */
  _note(text, kind = "", action = null) {
    clearTimeout(this.noteTimer);
    this.noteEl.textContent = text; this.noteEl.className = `convo-note ${kind}`;
    if (action) {
      const b = btn("btn primary convo-note-act", action.label);
      b.addEventListener("click", () => action.run());
      this.noteEl.append(" ", b);
    }
    if (text && kind === "ok") this.noteTimer = setTimeout(() => { this.noteEl.textContent = ""; }, 2500);
  }
}
