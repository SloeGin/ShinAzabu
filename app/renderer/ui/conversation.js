// F6 · Conversation panel: one person's last few posts (Markdown; a post per ask / finished turn, as Hakoniwa's office
// conversation keeps them), a live "working" line on top while they work, their permission ask, and
// a box for the next message (ChatView, also the Chat tab of the secretary's panel). A drawer at the right edge: the rest of the scene stays free to orbit and click.
// Agent text is untrusted: Markdown goes through ui/markdown.js (marked + DOMPurify), everything else is textContent.
// Links never navigate the window: a click asks the backend to open the URL in the system browser (open_url).

import { describe } from "./inbox.js";
import { unreadOf } from "../secretary.js";
import { ApprovalBox } from "./approval-box.js";
import { askFor } from "./approval.js";
import { keyAction } from "./keys.js";
import { safeHref } from "./markdown.js";
import { linkPaths, linkOpens } from "./paths.js";
import { isTransport } from "./dialog.js";
import { can, place } from "../source.js";
import { t } from "../i18n.js";
import { agentBadge } from "./nametags.js";
import { groupIcon, outIcon, terminalIcon } from "./icons.js";

export const PATH_HINT = () => t(/Mac/i.test(globalThis.navigator?.platform ?? "") ? "⌘ 单击用系统软件打开" : "Ctrl 单击用系统软件打开");

/** Longest agent name (the backend's rename op checks the same). */
export const MAX_NAME = 60;

/** Posts shown at most: the backend keeps the newest Settings → chatHistory (1–20) answers / asks per agent plus the
 *  person's prompts among them, and trims to that itself. */
export const SHOWN_POSTS = 40;
const POST_TAG = () => ({ done: t("完成"), blocked: t("等你批准"), prompt: t("你") });
export const postTag = (x) => (x.question ? t("等你回答") : POST_TAG()[x.kind] ?? x.kind);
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

/** Clicks in agents' Markdown (el): never navigate the app window. address(): whose words they are; fail(text): it did not open. */
export function followLinks(el, { request, address, fail }) {
  // file paths (local agents): a Cmd / Ctrl click opens one with the system's app (relative: the space's folder)
  el.addEventListener("click", (e) => {
    const p = e.target?.closest?.(".md-path");
    if (!p || !el.contains(p) || !linkOpens(e)) return;
    e.preventDefault();
    request("open_path", { path: p.dataset.path, address: address() }).catch((err) => fail(t("打不开：{m}", { m: err.message })));
  });
  // links: open http(s) in the system browser through the backend
  const onLink = (e) => {
    const a = e.target?.closest?.("a");
    if (!a || !el.contains(a)) return;
    e.preventDefault();
    if (e.type !== "click") return;
    const url = safeHref(a.getAttribute("href"));
    if (url) request("open_url", { url }).catch((err) => fail(t("打不开链接：{m}", { m: err.message })));
  };
  el.addEventListener("click", onLink);
  el.addEventListener("auxclick", onLink);
  el.addEventListener("dragstart", (e) => { if (e.target?.closest?.("a")) e.preventDefault(); });
}

/**
 * The inside of a chat, in an element of its owner: the posts, the ask and the message box. An agent's drawer is one with
 * a header (ConversationPanel); the secretary's panel has one in its Chat tab.
 */
export class ChatView {
  /** approval: the owner's ApprovalBox, when it shows it in other places too; draftKey: what the draft is kept under when the
   *  address changes but the person stays the same (the secretary's: new with each session); the rest as ConversationPanel's. */
  constructor({ getState, request, connected = () => true, markdown, drafts = null, draftKey = null, onFocus = null, onSwitch = null, approval = null }) {
    Object.assign(this, { getState, request, connected, markdown, drafts, draftKey, onFocus, onSwitch, approval });
    this.chat = null;           // of a person with several chats (state.people[].chats): the one shown
    this.sending = new Set();   // chats a message is on its way to (#here)
    this.holdMs = 5000;         // herdr itself waits for ~3 s of quiet
    this.address = null;
    this.place = null;   // where the posts are scrolled to: { top, end: at the newest }
  }
  get isOpen() { return this.address != null; }
  /** The chat shown, as drafts and messages on their way are kept by. */
  get here() { return this.chat ? `${this.address}#${this.chat}` : this.address; }
  /** As a request names it. */
  get at() { return this.chat ? { address: this.address, chat: this.chat } : { address: this.address }; }
  /** The drawer this chat is in (its own root, for an agent's). */
  get frame() { return this.root.closest(".convo") ?? this.root; }
  /** Not behind another tab and not in a strip. */
  get shown() { return !this.root.hidden && !this.frame.hidden && !this.frame.classList.contains("folded"); }
  get renaming() { return false; }
  /** Folded or unfolded: an unfolded one reads its reply now. */
  layoutChanged() {
    const folded = this.frame.classList.contains("folded"), unfolded = this.wasFolded && !folded;
    this.wasFolded = folded;
    if (!this.isOpen) return;
    this._maybeSeen();
    if (unfolded && this.shown) this._toBottom();
  }

  /** The chat's elements at the end of root, and what is clicked, typed and dropped there. */
  _buildChat(root) {
    this.root = root;
    this.activityEl = mk("div", "convo-activity");
    this.body = mk("div", "convo-body");
    this.metaEl = mk("div", "convo-meta");
    this.mdEl = mk("div", "convo-posts");
    this.body.append(this.metaEl, this.mdEl);

    this.approval ??= new ApprovalBox({ getState: this.getState, request: this.request, connected: this.connected, onTerminal: () => this._toTerminal(), redraw: () => this.update() });
    this.approvalEl = this.approval.el;

    const foot = mk("footer", "convo-input");
    this.input = mk("textarea", "convo-text");
    this.input.rows = 2;
    this.sendBtn = btn("btn primary convo-send", t("发送"));
    const row = mk("div", "convo-row");
    row.append(this.input, this.sendBtn);
    this.noteEl = mk("div", "convo-note");
    this.keysHint = t("Enter 发送 · Shift+Enter 换行 · {key} 收起", { key: /Mac/i.test(globalThis.navigator?.platform ?? "") ? "Cmd+↓" : "Alt+↓" });
    this.hintEl = mk("div", "convo-hint", this.keysHint);
    foot.append(row, this.noteEl, this.hintEl);

    root.append(this.activityEl, this.body, this.approvalEl, foot);

    this.body.addEventListener("scroll", () => { const b = this.body; if (this.shown) this.place = { top: b.scrollTop, end: b.scrollHeight - b.scrollTop - b.clientHeight < 48 }; });
    this.sendBtn.addEventListener("click", () => this._send());
    this.composing = false;
    this.input.addEventListener("compositionstart", () => { this.composing = true; });
    this.input.addEventListener("compositionend", () => { this.composing = false; });
    this.input.addEventListener("keydown", (e) => {
      if (keyAction(e, this.composing) === "send") { e.preventDefault(); this._send(); }
    });
    this.input.addEventListener("input", () => { if (this.address) this.drafts?.set(this.draftKey ?? this.here, this.input.value); });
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
    followLinks(this.mdEl, { request: this.request, address: () => this.address, fail: (text) => this._note(text, "err") });
  }

  /** Another agent's chat from now on (see ConversationPanel.open). */
  _enter(address, check = false) {
    this.moved = false;
    this.address = address;
    this.feed = { status: "loading", list: [] };
    this.fetchedKey = undefined; this.seenKey = null; this.feedSig = null; this.place = null;
    this.turn = null;
    if (this.approval.address !== address) this.approval.open(address);
    this._loadDraft();
    if (!this.unsent || !this.input.value) this._note("");   // that the text in the box was not sent holds for the next session too
    this.mdEl.replaceChildren(); this.stickBottom = true;
    this._fetchReply(true, check);
  }

  /** With a draftKey the box keeps its text once it is there. */
  _loadDraft() {
    if (this.draftKey && this.draftLoaded) return;
    this.draftLoaded = true;
    this.input.value = this.drafts?.get(this.draftKey ?? this.here) ?? "";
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
    if (ended && !this.focused && !this.root.hidden && !this.frame.hidden) this.frame.classList.add("finished");
  }
  /**
   * The newest posts in view: a strip hides the body, which loses its scroll (back at the top, the oldest), so an
   * unfolded one goes to the bottom, now and again once it has its width (its text wraps into fewer lines).
   */
  _toBottom() {
    const b = this.body;
    this.stickBottom = true;
    b.scrollTop = b.scrollHeight;
    const frame = this.frame, again = (e) => { if (e.target !== frame || e.propertyName !== "width") return; frame.removeEventListener("transitionend", again); b.scrollTop = b.scrollHeight; };
    frame.addEventListener("transitionend", again);
  }
  /** Nobody to talk to (the secretary's terminal is not there): text says why; what was typed stays. */
  absent(text, error = false) {
    this.address = null; this.replyToken = null; this.turn = null;
    if (this.draftKey) this._loadDraft();   // opened while they are away
    this.feed = { status: "loading", list: [] }; this.feedSig = null; this.place = null;
    this.metaEl.textContent = text; this.metaEl.hidden = false; this.metaEl.className = `convo-meta ${error ? "error" : ""}`;
    this.mdEl.replaceChildren(); this.activityEl.hidden = true;
    this.input.placeholder = t("TA 在的时候才能发消息"); this.input.disabled = true; this.sendBtn.disabled = true;
  }
  /** Back from behind another tab or the panel's other side: a hidden element loses its scroll. */
  restorePlace() {
    if (this.place && !this.place.end) this.body.scrollTop = this.place.top;
    else this.body.scrollTop = this.body.scrollHeight;
  }
  /** Focus the composer (Cmd+← / → between drawers). */
  focusMain() { this.input.focus({ preventScroll: true }); }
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
    this.request("posts", check ? { ...this.at, check: true } : this.at).then((list) => {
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
  get focused() { const a = globalThis.document?.activeElement; return !!a && this.frame.contains(a); }
  /**
   * A done reply was shown: tell the core it was seen (once per waiting episode). Only once the drawer has the focus
   * (and so never while it is folded into a strip): until then the reply is unread, the inbox keeps counting it and the
   * agent keeps its done pose.
   */
  _maybeSeen() {
    const p = this._who().person;
    if (!p || p.state !== "done" || (this.chat && this.chat !== p.focus) || this.feed.status !== "ok" || !this.feed.list.length) return;
    if (!this.shown || !this.focused) return;
    const key = `${p.address}|${p.since ?? ""}`;
    if (this.seenKey === key || !this.connected()) return;
    this.seenKey = key;
    this.request("mark_seen", { address: p.address }).catch(() => { this.seenKey = null; });
  }

  // ---- drawing ----
  update() { if (this.isOpen) { const p = this._who().person; this._finishGlow(p); this._updateChat(p); } }
  _updateChat(p) {
    // while working the body shows what it is doing now: the previous reply is pushed out, not kept underneath
    this.activityEl.hidden = true;
    this._fetchReply(false);
    this._drawFeed(p);
    // approval
    this.approval.update();
    // input
    // while it waits for an answer a message would not reach it: read-only, so that the focus and the draft stay
    const mute = !!p?.chats && !this._chatOf(p);   // a bot without any chat
    const first = p && { here: t("先回答上面的问题，再发消息"), remote: t("等 Remote 回答后再发消息"), terminal: place(this.getState()).first }[this._waitsFor(p)];
    this.input.placeholder = first || (p ? mute ? t("TA 在 Orca 里还没有对话") : t("给 {name} 发消息…", { name: p.name }) : t("这个人已经离开了"));
    this.hintEl.textContent = !first ? this.keysHint : this.input.value ? first : "";   // a draft hides the placeholder
    this.input.disabled = !p || mute; this.input.readOnly = !!first;
    this.sendBtn.disabled = !p || mute || !!first || this.sending.has(this.here) || !this.connected();
    this._maybeSeen();
  }
  /** Oldest at the top, newest at the bottom, and while working a live line (what it is doing now) last. Only redrawn
   *  when they change; stays scrolled to the bottom unless the person scrolled up to read. */
  _drawFeed(p) {
    const f = this.feed, working = (this._chatOf(p)?.state ?? p?.state) === "working";
    const meta = f.status === "loading" ? t("正在读取最近的回复…")
      : f.status === "offline" ? t("后台未连接，连上后会读取回复")
      : f.status === "error" ? t("读不到回复：{m}", { m: f.error ?? "" })
      : !f.list.length && !working ? t("（还没有回复）") : "";
    this.metaEl.textContent = meta;
    this.metaEl.hidden = !meta;
    this.metaEl.className = `convo-meta ${f.status}`;
    const live = working ? (p.activity || (this.chat ? t("正在工作…") : null) || (p.app !== "codex" && p.title) || t("正在工作…")) : null;
    const now = Date.now();
    const sig = JSON.stringify([live, f.list.map((x) => [x.id, x.noTime ? "" : ago(x.at, now)])]);
    if (sig === this.feedSig) return;
    this.feedSig = sig;
    const b = this.body, atBottom = this.stickBottom || b.scrollHeight - b.scrollTop - b.clientHeight < 48;
    const frag = document.createDocumentFragment();
    for (const x of [...f.list].reverse()) {
      const newest = f.list.find((y) => y.kind !== "prompt");
      const el = mk("div", `convo-post ${x.kind}${x === newest || x.kind === "prompt" ? "" : " old"}`);
      const head = mk("div", "post-head");
      head.append(mk("span", `post-tag ${x.kind}`, postTag(x)), mk("span", "post-time", x.noTime ? "" : ago(x.at, now)));
      if (x.remote) head.append(mk("span", "post-time", "Remote"));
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
  // ---- actions ----
  /** Put dropped files' paths into the message at the caret: an agent on another machine gets them copied there first. */
  async dropFiles(list) {
    const address = this.address, p = this._who().person;
    if (!address || !list?.length) { if (list && !list.length) this._note(t("只能拖本机的文件进来。"), "err"); return false; }
    if (!can(this.getState(), "files")) { this._note(t("这里不能放文件，请在 Orca 里发。"), "err"); return false; }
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
      this.drafts?.set(this.draftKey ?? address, el.value);
      el.focus({ preventScroll: true });
      this._note(r?.copied ? t("已传到 {name} 那台机器，路径已放进消息里", { name: p?.name ?? address }) : t("路径已放进消息里"), "ok");
      return true;
    } catch (e) {
      if (this.address === address) this._note(t("文件没加进来：{m}", { m: e.message }), "err");
      return false;
    }
  }
  async _send() {
    const typed = this.input.value, text = typed.replace(/\s+$/, "");
    const address = this.address, at = this.at, here = this.here, key = this.draftKey, draft = key ? this.drafts?.get(key) : null, terminal = can(this.getState(), "terminal");
    if (!text.trim() || this.sending.has(here) || !address || this._waitsFor(this._who().person)) return;
    if (this._who().person?.chats && !this.chat) return;
    if (this.moved) { this.moved = false; this._note(t("刚才的对话已经关了。要发到现在这个对话，请再发一次。"), "err"); return; }
    if (!this.connected()) { this._note(t("后台未连接，消息没有发出。"), "err"); return; }
    this.sending.add(here); this.update();
    const held = setTimeout(() => {
      if (terminal && this.address === address) this._note(t("还没送出：那个终端里可能有没发完的草稿。草稿发出或清空后就会送出，最多等一分钟左右。"), "", { label: t("切到终端"), run: () => this._toTerminal() });
    }, this.holdMs);
    try {
      const r = await this.request("send", { ...at, text });
      const refused = r && r.ok === false;
      if (this.here !== here && !key) { if (!refused && this.drafts?.get(here) === typed) this.drafts.set(here, ""); return; }
      if (refused && r.reason === "unsure") this._notSent(t("不确定有没有送到，请先看看对话再决定要不要重发"));
      else if (refused) this._notSent(t("没有发出：{m}", { m: r.error ?? r.reason ?? t("后台拒绝") }));
      else if (key) {
        // what was typed since stays; the draft can be another panel's by now (this one closed)
        if (this.input.value === typed) this.input.value = "";
        if (this.drafts?.get(key) === draft) this.drafts?.set(key, "");
        this._note(t("已发送"), "ok");
      } else {
        if (this.input.value === typed) { this.input.value = ""; this.drafts?.set(here, ""); }   // what was typed since stays
        this._note(t("已发送"), "ok");
      }
    } catch (e) {
      if (this.here !== here && !key) return;
      // closed / timeout: the request may have reached the backend and the text may already be pasted.
      // "not connected" never left this window: that one really was not sent.
      if (isTransport(e) && !/^not connected/.test(String(e?.message ?? ""))) {
        if (!terminal) this._notSent(t("不确定有没有送到，请先看看对话再决定要不要重发"));
        else if (this.address !== address) this._notSent(t("连接中断，不确定之前的会话有没有收到"));   // its terminal is not there to look at
        else this._notSent(/ timed out$/.test(e.message) ? t("没有等到回应，不确定是否已发出，请在终端里确认") : t("连接中断，不确定是否已发出，请在终端里确认"), { label: t("切到终端"), run: () => this._toTerminal() });
      } else this._notSent(t("没有发出：{m}", { m: e.message }));
    } finally { clearTimeout(held); this.sending.delete(here); this.update(); }
  }
  /** About the text still in the box. */
  _notSent(text, action = null) { this._note(text, "err", action); this.unsent = !!this.draftKey; }
  /** Show this agent's terminal in this drawer's place. */
  _toTerminal() { if (this.address) if (can(this.getState(), "terminal")) this.onSwitch?.(this.address, "terminal"); else this.reveal(); }
  /** Where the agent runs without a terminal of ours: that program shows this chat. */
  async reveal() {
    const here = this.here, say = (/** @type {string} */ m) => { if (this.here === here) this._note(t("没有打开：{m}", { m }), "err"); };
    if (!this.address) return;
    try { const r = await this.request("reveal", this.at); if (r?.ok === false) say(r.error ?? ""); } catch (e) { say(e.message); }
  }
  /** The chat shown, as the world has it. */
  /** The chat shown was closed: the one that decides now. What is in the box stays, and is not sent there by an Enter meant for the other. */
  _chatGone(p) {
    const was = this.chat, here = this.here, typed = this.input.value;
    this.chat = p.focus; this._enter(this.address);
    if (!was) return;
    if (typed.trim()) {
      const own = this.input.value; this.input.value = own.trim() && own !== typed ? `${own}\n\n${typed}` : typed;
      this.drafts?.set(this.here, this.input.value); this.drafts?.set(here, ""); this.moved = true;
    }
    this._note(t("刚才的对话已经关了，这是 TA 的另一个对话。"), "err");
  }
  _chatOf(p) { return this.chat ? p?.chats?.find((c) => c.id === this.chat) ?? null : null; }
  /** Who has to answer before a message can be taken here. Another chat of the same person goes on meanwhile. */
  _waitsFor(p) {
    const who = this.approval.waitsFor;
    if (!who || !this.chat) return who;
    return (askFor(this.getState()?.inbox, this.address)?.ask?.origin?.chat ?? p?.focus) === this.chat ? who : null;
  }
  /** action: optional { label, run } drawn as a button after the text (e.g. "Switch to terminal"). */
  _note(text, kind = "", action = null) {
    clearTimeout(this.noteTimer);
    this.unsent = false;
    this.noteEl.textContent = text; this.noteEl.className = `convo-note ${kind}`;
    if (action) {
      const b = btn("btn primary convo-note-act", action.label);
      b.addEventListener("click", () => action.run());
      this.noteEl.append(" ", b);
    }
    if (text && kind === "ok") this.noteTimer = setTimeout(() => { this.noteEl.textContent = ""; }, 2500);
  }
}

export class ConversationPanel extends ChatView {
  /**
   * host: element the drawer is added to; getState(): the world; request(op, args): Promise (backend or fake);
   * connected(): bool; markdown: createMarkdown(window); onClose(address): after the panel closes;
   * onSwitch(address, "terminal"): show this agent's terminal in this drawer's place.
   */
  /** drafts: optional { get(address), set(address, text) } (kept per person across close / reopen); onFocus(panel): it was used;
   *  localLabel: the local machine's name in the header (else t("本机")). */
  constructor({ host, getState, request, connected = () => true, markdown, onClose, drafts = null, onFocus = null, onSwitch = null, localLabel = null, onGroup = null, onLeft = null }) {
    super({ getState, request, connected, markdown, drafts, onFocus, onSwitch });
    Object.assign(this, { onClose, localLabel, onGroup, onLeft });
    this._build(host);
  }
  _build(host) {
    const root = mk("aside", "convo");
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
    this.revealBtn = btn("btn ghost convo-switch", null, t("在 Orca 里打开"));
    this.revealBtn.setAttribute("aria-label", t("在 Orca 里打开"));
    this.revealBtn.append(outIcon());
    this.closeBtn = btn("convo-x", "×", t("关闭"));
    this.closeBtn.setAttribute("aria-label", t("关闭"));
    this.unreadEl = mk("span", "convo-unread");   // shown on a folded drawer's strip only
    head.append(this.agentEl, who, this.unreadEl, this.stateEl, this.switchBtn, this.revealBtn, this.closeBtn);
    this.chatsEl = mk("div", "convo-chats"); this.chatsEl.hidden = true;
    root.append(head, this.chatsEl);
    this._buildChat(root);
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
    this.revealBtn.addEventListener("click", () => this.reveal());
  }

  // ---- open / close ----
  /** check: coming from the agent's terminal, where another session may have been resumed (see the posts op). */
  open(address, { check = false } = {}) {
    if (!address) return;
    const same = address === this.address;
    this.address = address;
    this.root.dataset.address = address;   // for the welcome tour's coach marks
    this.root.hidden = false;
    // where they wait or have finished comes first; else the chat that was shown stays
    const p = this._who().person, chat = p?.chats ? (same && !["blocked", "done"].includes(p.state) && this._chatOf(p)?.id) || p.focus : null;
    if (same && chat !== this.chat) this.showChat(chat);
    if (!same) {
      this.chat = chat;
      this.wasHere = false;
      this.root.classList.remove("finished");   // a drawer opened on a finished agent does not glow
      this.pendingName = null; this.renameToken = null; this.nameInput.hidden = true; this.nameEl.hidden = false;
      this._enter(address, check);
    }
    this.update();
    this.input.focus({ preventScroll: true });
  }
  /** Another chat of the same person. */
  showChat(id) { if (id === this.chat) return; this.chat = id; this._enter(this.address); this.update(); }
  /** One tab for each chat; under them, for a group's chat, the way to the group. */
  _drawChats(p) {
    const chats = p?.chats ?? [], st = this.getState(), now = this._chatOf(p), group = now?.group ? (st.groups ?? []).find((g) => g.id === now.group) : null;
    const sig = JSON.stringify([this.chat, chats.map((c) => [c.id, c.title, c.kind, c.state]), group, !!this.onGroup]);
    if (sig === this.chatsSig) return;
    this.chatsSig = sig;
    this.chatsEl.hidden = chats.length < 2 && !group;
    const bar = mk("div", "dlg-tabs"); bar.setAttribute("role", "tablist");
    const kept = this.chatsEl.querySelector(".dlg-tabs")?.scrollLeft ?? 0, had = this.chatsEl.contains(document.activeElement) ? document.activeElement.dataset.chat : null;
    for (const c of chats) {
      const name = c.kind === "home" ? t("主对话") : c.title || t("对话"), b = btn(`dlg-tab convo-chat ${c.kind}${c.id === this.chat ? " on" : ""}`, null, name);
      if (c.kind === "group") b.append(groupIcon());
      b.append(mk("span", "convo-chat-name", name), mk("span", `convo-chat-dot ${c.state}`));
      b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(c.id === this.chat));
      b.dataset.chat = c.id; b.dataset.state = c.state;
      b.addEventListener("click", () => this.showChat(c.id));
      bar.append(b);
    }
    this.chatsEl.replaceChildren(bar);
    if (group && this.onGroup) { const b = btn("ap-link convo-group", t("组群“{name}” · {n} 人", { name: group.name, n: group.members.length }), t("看看这个组群")); b.addEventListener("click", () => this.onGroup(group.id)); this.chatsEl.append(b); }
    bar.scrollLeft = kept;
    if (had) [...bar.children].find((b) => b.dataset.chat === had)?.focus({ preventScroll: true });
    if (sig && this.chat !== this.shownTab) { this.shownTab = this.chat; bar.querySelector(".on")?.scrollIntoView?.({ block: "nearest", inline: "nearest" }); }
  }
  /** Conversations folded or unfolded the drawer: an unfolded one reads its reply now. */
  layoutChanged() {
    this._nameTitle(this._who().person);
    super.layoutChanged();
  }
  /** The name's tooltip: "click to rename", except on a strip (a click there opens the drawer). */
  _nameTitle(p) {
    const folded = this.root.classList.contains("folded");
    this.nameEl.title = p && !folded && can(this.getState(), "rename") ? t("{name} · 点击改名", { name: this.nameEl.textContent }) : this.nameEl.textContent;
  }
  // ---- rename ----
  get renaming() { return !this.nameInput.hidden; }
  startRename() {
    const p = this._who().person;
    if (!p || this.renaming || this.root.classList.contains("folded") || !can(this.getState(), "rename")) return false;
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
    this.address = null; this.wasHere = false; this.root.hidden = true; this.replyToken = null; this.approval.open(null);
    this.input.blur();
    this.onClose?.(a);
  }
  /** The backend came back (restart / reconnect): fetch the reply again; asks come from the new world (stale ones drop). */
  reconnected() {
    if (!this.isOpen) return;
    this.approval.reconnected();
    this._fetchReply(true);
    this.update();
  }

  // ---- drawing ----
  /** Call on every world change (and after local state changes). Only changed parts are redrawn. */
  update() {
    if (!this.isOpen) return;
    const st = this.getState();
    const { person: p, roomName, machine } = describe(st, this.address);
    if (p) this.wasHere = true;
    else if (this.wasHere && Array.isArray(st?.people)) { const name = this.lastName; this.close(); if (this.lastChats && st.source?.id === "orca") this.onLeft?.(name); return; }
    const state = p ? p.state : "gone";
    this.root.dataset.state = state;
    this._finishGlow(p);
    this.nameEl.textContent = (p && this.pendingName) || (p?.name ?? this.lastName ?? this.address);
    if (p) { this.lastName = p.name; this.lastChats = !!p.chats; }
    this._nameTitle(p);
    this.nameEl.classList.toggle("editable", !!p && can(st, "rename"));
    if (p?.chats && !this._chatOf(p) && this.chat !== p.focus) this._chatGone(p);
    this._drawChats(p);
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
    const unread = unreadOf(st, this.address);
    this.root.dataset.unread = unread.kind;
    this.unreadEl.title = unread.title;
    this.stateEl.className = `convo-state ${state}`;
    // a turn that ended while a background shell or subagent it started still runs (the backend's call): say what still runs
    const bg = (state === "done" || state === "idle") && p?.background ? ` · ${p.background}` : "";
    this.stateEl.textContent = (state === "blocked" && askFor(this.getState()?.inbox, this.address)?.ask?.kind === "question" ? t("等你回答") : STATE_TEXT()[state] ?? state) + bg;
    this.root.setAttribute("aria-label", t("{name} 的会话", { name: this.nameEl.textContent }));
    this.switchBtn.disabled = !p; this.switchBtn.hidden = !can(st, "terminal"); this.revealBtn.hidden = !p || !can(st, "reveal");
    this._updateChat(p);
  }
}
