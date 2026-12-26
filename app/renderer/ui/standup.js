// The front of the secretary's panel (Conversations.openSecretary; their terminal is its back): one header and two tabs that
// change as the Settings tabs do. Chat is an agent's chat (ChatView). Standup is here: prepare, pick from the list, read
// the report. The panel is at the fixed address SECRETARY, so it is there while they have no terminal.
// Standup shows what the world says (state.secretary.standup) and sends secretary_standup and secretary_watch; only the ticks are its own. Items were
// written by an agent: textContent; the report is Markdown through ui/markdown.js.

import { SECRETARY, newsTitle, secretaryPerson, secretaryWaits, stateText, unreadOf } from "../secretary.js";
import { mk, btn, isTransport } from "./dialog.js";
import { GUARD_MS } from "./dock.js";
import { agentBadge } from "./nametags.js";
import { linkPaths } from "./paths.js";
import { ChatView, followLinks, PATH_HINT } from "./conversation.js";
import { ApprovalBox } from "./approval-box.js";
import { terminalIcon } from "./icons.js";
import { t, lang } from "../i18n.js";

const REPLACE_MS = 30 * 60_000;   // backend/src/secretary/standup.js: preparing again this soon after a report replaces it

/** "Mon, 12/21, 14:05" */
const when = (ms) => new Date(ms).toLocaleString(lang() === "zh" ? "zh-CN" : "en-US", { weekday: "short", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

const STEP = () => ({ collecting: t("正在收集材料…"), listing: t("TA 正在整理列表…"), reporting: t("TA 正在写报告…") });

const dropKey = (id) => `drop:${id}`;

export class SecretaryPanel {
  /**
   * As ConversationPanel. tab: the one to begin with; onTab(tab): the person picked one; onSwitch(SECRETARY, "terminal");
   * onSpaces(): show the Spaces list; memo: what is kept when the panel is closed: { id: the standup, off: the ids of its items that are not ticked, touched: a tick
   * was changed or an item dropped, leftOpen; busy: the key of the button whose op is on its way; note: { text, kind, place };
   * panel: the SecretaryPanel now open; watching: what the backend
   * was last told, see _watch };
   * copy(text): to the clipboard; windowFocused(): whether the person is in this window.
   */
  constructor({ host, getState, request, connected = () => true, markdown, onClose, onFocus = null, onSwitch = null, onSpaces = null, tab = "standup", onTab = null, drafts = null, memo = {},
    win = globalThis.window, now = () => Date.now(), copy = (text) => globalThis.navigator.clipboard.writeText(text), windowFocused = () => globalThis.document.hasFocus() }) {
    Object.assign(this, { getState, request, connected, markdown, onClose, onFocus, onSwitch, onSpaces, tab, onTab, drafts, memo, win, now, copy, windowFocused });
    this.address = null;
    this.sent = null;         // the last one that went through: { key, at }
    this.asking = null;       // the key of the button that waits for its second click: "drop:<id>" | "prepare"
    this.askedAt = 0; this.armed = false;
    this.quietUntil = 0;      // after a confirm: the click after it does nothing
    this.next = null;         // where the focus goes once a dropped row is gone: { gone, at: [ids] }
    this._build(host);
  }
  get isOpen() { return this.address != null; }
  get composing() { return this.tab === "chat" && this.chat.composing; }
  get focused() { const a = globalThis.document?.activeElement; return !!a && this.root.contains(a); }

  _build(host) {
    const root = this.root = mk("aside", "convo secretary");
    root.hidden = true;
    root.setAttribute("role", "dialog");
    const head = mk("header", "convo-head"), who = mk("div", "convo-who");
    this.agentEl = mk("span", "convo-agent"); this.dot = mk("span", "convo-dot");
    this.nameEl = mk("div", "convo-name"); this.subEl = mk("div", "convo-sub");
    who.append(this.nameEl, this.subEl);
    this.unreadEl = mk("span", "convo-unread");
    this.stateEl = mk("span", "convo-state");
    this.closeBtn = btn("convo-x", "×", t("关闭"));
    this.closeBtn.setAttribute("aria-label", t("关闭"));
    // their terminal on the back of the panel, as on an agent's
    this.switchBtn = btn("btn ghost convo-switch", null, t("切换到终端"));
    this.switchBtn.setAttribute("aria-label", t("切换到终端"));
    this.switchBtn.append(terminalIcon());
    this.tabBar = mk("div", "dlg-tabs");   // the Settings tabs
    this.tabBar.setAttribute("role", "tablist"); this.tabBar.setAttribute("aria-label", t("视图"));
    this.tabs = new Map(); this.panes = new Map();
    for (const [key, label] of [["standup", t("Standup")], ["chat", t("对话")]]) {
      const b = btn("dlg-tab", label), pane = mk("div", `sec-pane ${key === "standup" ? "standup" : "sec-chat"}`);
      b.setAttribute("role", "tab"); b.dataset.tab = key;
      b.addEventListener("click", () => { this.showTab(key); this.focusMain(); this.onTab?.(key); });
      pane.setAttribute("role", "tabpanel"); pane.dataset.tab = key;
      this.tabs.set(key, b); this.panes.set(key, pane);
      this.tabBar.append(b);
    }
    head.append(this.agentEl, who, this.unreadEl, this.stateEl, this.switchBtn, this.closeBtn, this.tabBar);
    // one element for the running step that is never replaced: a screen reader reads its changes out
    this.liveEl = mk("div", "standup-live");
    this.liveEl.setAttribute("role", "status");
    this.body = mk("div", "convo-body standup-body");
    this.body.tabIndex = 0;   // where the keyboard starts, and scrolls
    this.approval = new ApprovalBox({ getState: this.getState, request: this.request, connected: this.connected, onTerminal: () => this._toTerminal(), redraw: () => this.update() });
    this.foot = mk("footer", "standup-foot");
    this.hintEl = mk("div", "standup-hint");
    this.acts = mk("div", "standup-acts");
    this.noteEl = mk("div", "standup-note");
    this.noteEl.setAttribute("role", "status");
    this.foot.append(this.hintEl, this.acts, this.noteEl);
    this.panes.get("standup").append(this.liveEl, this.body, this.approval.el, this.foot);
    // the ask is one box for both tabs, so that an answer on its way is known on either: it goes to the one shown
    this.chat = new ChatView({ getState: this.getState, request: this.request, connected: this.connected, markdown: this.markdown, drafts: this.drafts, draftKey: SECRETARY, approval: this.approval, onSwitch: () => this._toTerminal() });
    this.chat._buildChat(this.panes.get("chat"));
    this.chat.body.tabIndex = -1;   // holds the focus while there is nobody to write to
    root.append(head, ...this.panes.values());
    host.append(root);
    this._markTab();

    this.closeBtn.addEventListener("click", () => this.close());
    this.switchBtn.addEventListener("click", (e) => { e.stopPropagation(); this._toTerminal(); });
    root.addEventListener("pointerdown", () => this.onFocus?.(this));
    root.addEventListener("focusin", () => { root.classList.remove("finished"); this.onFocus?.(this); this._maybeSeen(); if (this.tab === "chat") this.chat._maybeSeen(); });
    root.addEventListener("focusout", () => { setTimeout(() => this._watch(), 0); });   // it may only move within the panel
    // the click after a confirm lands on whatever moved up there: nothing happens, not even a tick
    root.addEventListener("click", (e) => {
      if (this.now() >= this.quietUntil || !(this.body.contains(e.target) || this.acts.contains(e.target))) return;
      if (e.target.closest("button, label, input, summary")) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    // a held Enter clicks a button again and again, which would get past GUARD_MS on its own
    root.addEventListener("keydown", (e) => {
      if (e.repeat && (e.key === "Enter" || e.key === " ") && e.target?.closest?.("button, summary")) e.preventDefault();
      else if (e.key === "Escape" && this.asking != null) { e.preventDefault(); e.stopPropagation(); this._forget(); this.update(); }
    });
    // a click on anything that takes no focus itself keeps it in the panel (not at the end of a text selection)
    root.addEventListener("click", (e) => {
      if (!this.isOpen || this.focused || root.classList.contains("folded") || e.target?.closest?.("a, button, input, label, summary")) return;
      const sel = root.ownerDocument.defaultView?.getSelection?.();
      if (!sel || sel.isCollapsed) this.focusMain();
    });
    this.body.addEventListener("scroll", () => { if (!root.hidden && !root.classList.contains("folded") && this.tab === "standup") this.scrolled = this.body.scrollTop; });
    this._onWindow = () => this._maybeSeen();
    this._onAway = () => this._watch(false);
    this.win?.addEventListener?.("focus", this._onWindow);
    this.win?.addEventListener?.("blur", this._onAway);
  }

  // ---- what Conversations asks of a panel ----
  /** check: from the terminal side, where another session may have been resumed: the chat checks its history when next shown. */
  open(address = SECRETARY, { check = false } = {}) {
    this.address = address;
    this.root.dataset.address = address;
    this.root.hidden = false;
    this.memo.panel = this;
    if (check) this.checkPosts = true;
    this.update();
    this._restore();
  }
  /** The terminal side is up: nothing is seen, asked or followed here, but everything stays for when it turns back. */
  leave() {
    if (!this.isOpen) return;
    this.address = null;
    this._forget(); clearTimeout(this.replaceTimer);
    this._watch(false);
    if (this.memo.panel === this) this.memo.panel = null;
  }
  close() {
    if (!this.isOpen) return;
    const a = this.address;
    this.destroy();
    this.onClose?.(a);
  }
  /** Gone for good, whichever side was up. */
  destroy() {
    this.leave();
    this.root.hidden = true;
    this.approval.open(null); this.chat.address = null;
    clearTimeout(this.noteTimer); clearTimeout(this.chat.noteTimer);
    if (this.memo.note?.kind === "ok") this.memo.note = null;   // its timer was what took it away
    this.win?.removeEventListener?.("focus", this._onWindow);
    this.win?.removeEventListener?.("blur", this._onAway);
  }
  /** "standup" | "chat": its content takes the other's place, at once; all else on the panel stays. */
  showTab(tab) {
    if (tab === this.tab || !this.panes.has(tab)) return;
    this._forget();   // a question does not outlive the tab it was asked on
    this.tab = tab;
    this._markTab();
    this.root.classList.remove("finished");
    this.update();
    this._restore();
  }
  _markTab() {
    for (const [k, b] of this.tabs) { b.classList.toggle("on", k === this.tab); b.setAttribute("aria-selected", String(k === this.tab)); }
    for (const [k, p] of this.panes) p.hidden = k !== this.tab;
    const chat = this.tab === "chat";
    this.panes.get(this.tab).insertBefore(this.approval.el, chat ? this.chat.input.closest("footer") : this.foot);
  }
  /** A hidden element loses its scroll. */
  _restore() { if (this.tab === "chat") this.chat.restorePlace(); else this.body.scrollTop = this.scrolled ?? 0; }
  focusMain() { (this.tab !== "chat" ? this.body : this.chat.input.disabled ? this.chat.body : this.chat.input).focus({ preventScroll: true }); }
  refreshPosts() { this.chat.refreshPosts(); }
  reconnected() { this.approval.reconnected(); this.seenKey = null; this.memo.watching = false; this.chat.refreshPosts(); this.update(); }
  /** Folded or unfolded: a question does not outlive that, and a strip has lost its body's scroll. */
  layoutChanged() {
    const folded = this.root.classList.contains("folded"), was = this.wasFolded;
    this.wasFolded = folded;
    if (folded && this.asking != null) { this._forget(); this.update(); }
    if (was && !folded && this.tab === "standup") this._restore();
    this.chat.layoutChanged();
    this._maybeSeen();
  }

  /** Call on every world change; only what changed is redrawn. */
  update() {
    if (!this.isOpen) return;
    const st = this.getState(), s = st?.secretary ?? {}, u = s.standup ?? null, p = secretaryPerson(st), had = this.focused;
    this.nameEl.textContent = this.nameEl.title = p?.name ?? t("秘书");
    const app = p?.app ?? s.app ?? null;
    if (this.app !== app || !this.agentEl.firstChild) { this.app = app; this.agentEl.replaceChildren(agentBadge(app), this.dot); }
    this.subEl.textContent = [t("本机"), app, [p?.model, p?.effort].filter(Boolean).join(" · ")].filter(Boolean).join(" · ");
    const state = p?.state ?? "gone";
    this.dot.className = `convo-dot ${state}`;
    this.stateEl.className = `convo-state ${state}`;
    this.stateEl.textContent = p ? stateText(state) : s.status === "failed" ? t("启动失败") : s.status === "starting" ? t("启动中") : t("不在");
    const unread = unreadOf(st, SECRETARY);
    this.root.dataset.unread = unread.kind; this.unreadEl.title = unread.title;
    this.root.setAttribute("aria-label", t("秘书"));
    this.switchBtn.disabled = !p;
    this._dots(st);
    const live = u && p?.state === "blocked" && STEP()[u.phase] ? t("TA 停下来问你，回答之后才会继续。") : STEP()[u?.phase] ?? (s.status === "starting" ? t("正在启动…") : "");
    if (this.liveEl.textContent !== live) this.liveEl.textContent = live;
    this.liveEl.hidden = !live;

    if (u && (u.phase !== "idle" || u.id) && this.memo.id !== u.id) { Object.assign(this.memo, { id: u.id, off: new Set(), touched: false, leftOpen: false }); this._forget(); }
    if (this.asking != null && !(u?.phase === "picking" && (this.asking === "prepare" || u.items.some((x) => dropKey(x.id) === this.asking)))) this._forget();
    if (this.memo.note && this.memo.note.place !== this._place()) this.memo.note = null;   // it was about what stood here before
    this._draw(s, u, !!p);
    const { text = "", kind = "" } = this.memo.note ?? {};
    if (this.noteEl.textContent !== text) this.noteEl.textContent = text;
    this.noteEl.className = `standup-note ${kind}`;
    if (this.approval.address !== (p?.address ?? null)) this.approval.open(p?.address ?? null);
    this.approval.update();
    if (this.tab === "chat") this._updateChat(s, p);
    if (had && !this.focused) this.focusMain();   // the button that had the focus is gone or disabled: it stays in the panel
    this._focusNext();
    this._maybeSeen();
  }
  /** What waits on the other tab: a dot, nothing moves the person there. */
  _dots(st) {
    const waits = secretaryWaits(st), of = { standup: waits.standup, chat: waits.ask ? "ask" : null };
    for (const [k, b] of this.tabs) {
      const news = k !== this.tab ? of[k] : null;
      b.classList.toggle("news", !!news);
      b.title = news ? newsTitle(news) : "";
    }
  }
  /** The chat follows their terminal's address, new with each session; without one it says why, and keeps the draft. */
  _updateChat(s, p) {
    const { chat } = this;
    if (p) {
      const check = !!this.checkPosts;
      this.checkPosts = false;
      if (chat.address !== p.address) chat._enter(p.address, check); else if (check) chat._fetchReply(true, true);
      const back = chat.input.disabled && globalThis.document.activeElement === chat.body;
      chat.update();
      if (back) this.focusMain();
      return;
    }
    if (globalThis.document.activeElement === chat.input) chat.body.focus({ preventScroll: true });   // before the box is disabled: it would drop the focus later
    chat.absent(s.status === "failed" ? (s.error ? t("秘书没有启动：{why}", { why: s.error }) : t("秘书没有启动。")) : s.status === "starting" ? t("正在启动…") : t("TA 现在不在。"), s.status === "failed");
  }

  // ---- drawing ----
  _draw(s, u, there) {
    const online = !!this.connected(), replaces = this._replaces(u);
    const { unseen, ...shown } = u ?? {};
    const sig = JSON.stringify([u && shown, s.status, s.error, there, online, replaces, this.memo.busy, this.asking, this.armed]);
    if (sig === this.sig) return;
    this.sig = sig;
    const place = this._place(), top = place === this.place ? this.body.scrollTop : 0;
    if (place !== this.place) this.scrolled = 0;
    this.place = place;
    const key = this.focused ? globalThis.document.activeElement.dataset?.key : null;
    const button = (cls, k, text, run, off = false) => {
      const b = btn(`btn ${cls}`, text);
      b.dataset.key = k; b.disabled = off || !online || this.memo.busy != null;
      b.addEventListener("click", run);
      return b;
    };
    const op = (cls, k, text, args, off) => button(cls, k, text, () => this._act(k, args), off);
    const local = (cls, k, text, run, off = false) => { const b = button(cls, k, text, run); b.disabled = off; return b; };   // asks nothing of the backend
    const terminal = () => local("ghost", "terminal", t("打开终端"), () => this._toTerminal(), !there);
    const prepare = (text, cls = "primary") => {
      const asking = this.asking === "prepare", b = button(cls, "prepare", asking ? t("确认重新准备") : text, () => this._prepare(), s.status === "failed" || s.status === "off");
      if (!asking) return [b];
      return [b, this._question(b, t("再点一次：这份列表和你的勾选会作废，TA 重新整理一份；去掉的条目不会回来。"))];
    };
    const line = (text, cls = "standup-text") => mk("p", cls, text);
    const row = (...x) => { const d = mk("div", "standup-row"); d.append(...x); return d; };

    const body = [], acts = [];
    // a new one can be prepared in every phase but the running ones
    const hint = u && replaces && !STEP()[u.phase] ? t("上一份报告还不到 30 分钟，现在准备会替换它。") : "";
    if (s.status === "failed") body.push(line(s.error ? t("秘书没有启动：{why}", { why: s.error }) : t("秘书没有启动。"), "standup-text err"), line(t("可以在「设置 → 秘书」里关掉再打开。")));
    else if (s.error) body.push(line(String(s.error), "standup-text err"));
    const since = u?.from ? mk("div", "standup-since", t("{time} 以来", { time: when(u.from) })) : null;
    switch (u?.phase) {
      case undefined:
        if (s.status === "ready") body.push(line(t("现在没有 standup 可以看。")));
        break;
      case "idle":
        if (u.empty === "no-spaces") {
          body.push(line(t("还没有允许秘书读取任何空间。在空间列表里打开「秘书可读」，从那一刻起的工作才会进 standup。")),
            row(local("primary", "spaces", t("打开空间列表"), () => this.onSpaces?.())));
        } else if (u.empty) body.push(...[since, line(t("这段时间没有可以汇报的工作。"))].filter(Boolean));
        else body.push(...[since, line(u.from ? t("TA 会整理这段时间里做完的和没做完的工作，由你挑选写进报告的条目。") : t("第一次会整理过去 24 小时里做完的和没做完的工作，由你挑选写进报告的条目。"))].filter(Boolean));
        acts.push(...u.empty ? prepare(t("重新准备"), u.empty === "no-spaces" ? "ghost" : "primary") : prepare(t("准备 standup")));
        break;
      case "collecting": case "listing": case "reporting":
        if (since) body.push(since);
        body.push(line(t("可能要几分钟。在终端里能看到 TA 正在做什么。")), row(terminal()));
        break;
      case "picking":
        if (since) body.push(since);
        if (!u.items.length) body.push(line(t("列表里没有条目。")));
        body.push(...this._groups(u.items, op, button), ...this._leftOut(u));
        if (u.items.length) acts.push(op("primary", "report", t("生成报告"), () => ({ do: "report", ids: this._ticked() }), !this._ticked().length));
        acts.push(...prepare(t("重新准备"), "ghost"));
        break;
      case "ready": {
        if (since) body.push(since);
        if (u.empty) body.push(line(t("没有新的工作可以汇报。下面是上一份报告。")));
        const md = mk("article", "md standup-report");
        this.markdown.render(String(u.report ?? ""), md);
        linkPaths(md, PATH_HINT());
        followLinks(md, { request: this.request, address: () => secretaryPerson(this.getState())?.address ?? null, fail: (text) => this._note(text, "err") });
        body.push(md, ...this._leftOut(u));
        acts.push(local("primary", "copy", t("复制"), () => this._copy()), ...prepare(t("重新准备"), "ghost"));
        break;
      }
      case "failed":
        if (since) body.push(since);
        body.push(line(u.error || t("没有做完。"), "standup-text err"), row(terminal()));
        acts.push(op("primary", "retry", t("重试"), { do: "retry" }), ...prepare(t("重新准备"), "ghost"));
        break;
    }
    this.hint = hint;
    this.body.replaceChildren(...body);
    this.acts.replaceChildren(...acts);
    this._tickChanged();
    this.body.scrollTop = top;
    if (key) [...this.root.querySelectorAll("[data-key]")].find((x) => x.dataset.key === key && !x.disabled)?.focus({ preventScroll: true });
  }

  _groups(items, op, button) {
    return [["done", t("已完成")], ["open", t("没做完")]].flatMap(([status, title]) => {
      const mine = items.filter((x) => x.status === status);
      if (!mine.length) return [];
      const box = mk("section", "standup-group");
      box.setAttribute("role", "group"); box.setAttribute("aria-label", title);
      box.append(mk("div", "standup-group-title", title));
      for (const x of mine) box.append(this._item(x, op, button));
      if (status === "open") box.append(mk("p", "standup-text small", t("不管勾没勾，没做完的下次还会列出来，直到做完或去掉。")));
      return [box];
    });
  }
  _item(x, op, button) {
    const row = mk("div", "standup-item"), label = mk("label", "standup-pick"), box = mk("input"), text = mk("span", "standup-item-text");
    row.dataset.item = x.id;
    box.type = "checkbox"; box.checked = !this.memo.off.has(x.id); box.dataset.key = `tick:${x.id}`;
    box.addEventListener("change", () => { if (box.checked) this.memo.off.delete(x.id); else this.memo.off.add(x.id); this.memo.touched = true; this._tickChanged(); });
    text.append(mk("span", "standup-space", x.space ?? ""), " ", mk("span", "standup-title", x.title));
    if (x.detail) text.append(" ", mk("span", "standup-detail", x.detail));
    label.append(box, text);
    row.append(label);
    if (x.status !== "open") return row;
    const key = dropKey(x.id), asking = this.asking === key;
    const b = button("dock-act standup-drop", key, this.memo.busy === key ? t("去掉中…") : asking ? t("确认去掉") : t("去掉"), () => this._drop(x.id));
    b.setAttribute("aria-label", `${b.textContent}: ${x.title}`);
    row.append(b);
    if (asking) row.append(this._question(b, t("再点一次：以后也不再列出这一条。")));
    return row;
  }
  /** b asks for its second click: its looks, and → the line that says what that click does. */
  _question(b, text) {
    b.classList.add("standup-ask", ...(this.armed ? [] : ["arming"]));
    const warn = mk("div", "standup-warn", text);
    warn.id = "standup-warn";   // only one question at a time
    b.setAttribute("aria-describedby", warn.id);
    return warn;
  }
  /** Finished turns that no item rests on: what the secretary left out must not go unnoticed. Text only. */
  _leftOut({ leftOut }) {
    if (!leftOut?.length) return [];
    const box = mk("details", "standup-left"), list = mk("ul"), sum = mk("summary", null, leftOut.length === 1 ? t("有 1 轮做完的对话没有列进来") : t("有 {n} 轮做完的对话没有列进来", { n: leftOut.length }));
    sum.dataset.key = "left";
    box.open = !!this.memo.leftOpen;
    box.addEventListener("toggle", () => { if (box.isConnected) this.memo.leftOpen = box.open; });
    for (const x of leftOut) {
      const li = mk("li");
      li.append(mk("span", "standup-left-who", [x.space, x.name, when(x.at)].filter(Boolean).join(" · ")), " ", mk("span", x.line ? null : "standup-left-none", x.line || t("回复没有读到")));
      list.append(li);
    }
    box.append(sum, list);
    return [box];
  }

  _items() { const u = this.getState()?.secretary?.standup; return u?.phase === "picking" ? u.items : []; }
  _ticked() { return this._items().filter((x) => !this.memo.off?.has(x.id)).map((x) => x.id); }
  /** A tick redraws nothing: only the report button and the hint follow. */
  _tickChanged() {
    const none = this._items().length > 0 && !this._ticked().length, b = [...this.acts.children].find((x) => x.dataset.key === "report");
    if (b) b.disabled = none || !this.connected() || this.memo.busy != null;
    const hint = [none && t("至少选一个条目"), this.hint].filter(Boolean).join("\n");
    this.hintEl.textContent = hint; this.hintEl.hidden = !hint;
  }

  /** Whether preparing now replaces the last report; looks again when that ends. */
  _replaces(u) {
    clearTimeout(this.replaceTimer);
    if (!u?.madeAt) return false;
    const left = u.madeAt + REPLACE_MS - this.now();
    if (left < 0 || left > REPLACE_MS) return false;
    this.replaceTimer = setTimeout(() => this.update(), left + 50);
    return true;
  }

  // ---- actions ----
  /** One at a time. args: or a function that makes them. The same one again within GUARD_MS of an answer is a double click
   *  that the world has not caught up with. What becomes of it is in memo, so it is not lost while the other tab or the terminal is up.
   *  → whether it went through; null: not known. */
  async _act(key, args) {
    const at = this.now(), { memo } = this;
    if (memo.busy != null || !this.connected() || (this.sent?.key === key && at - this.sent.at < GUARD_MS)) return false;
    const what = typeof args === "function" ? args() : args;
    this._forget(); this._note("");
    memo.busy = key; this.update();
    try {
      await this.request("secretary_standup", what);
      this.sent = { key, at };
      return true;
    } catch (err) {
      const m = String(err?.message ?? err);
      this._note(isTransport(err) ? t("连接中断，不确定秘书有没有收到（{m}）", { m }) : t("没有成功：{m}", { m }), "err");
      return isTransport(err) ? null : false;
    } finally { memo.busy = null; memo.panel?.update(); }
  }
  /** The first click asks, the second one (GUARD_MS to GUARD_MS + 4 s later, as in the spaces list) runs it. */
  _ask(key, run) {
    if (this.asking === key) {
      if (this.now() - this.askedAt < GUARD_MS) return;
      this.quietUntil = this.now() + GUARD_MS;
      run();
      return;
    }
    this._forget();
    this.asking = key; this.askedAt = this.now();
    this.armTimer = setTimeout(() => { this.armed = true; this.update(); }, GUARD_MS);
    this.expireTimer = setTimeout(() => { this._forget(); this.update(); }, GUARD_MS + 4000);
    this.update();
  }
  _drop(id) {
    const key = dropKey(id);
    this._ask(key, async () => {
      const { memo } = this, list = memo.id;
      this._keepPlace(id);
      const done = await this._act(key, { do: "drop", itemId: id });
      if (done === false) this.next = null;
      else if (memo.id === list) memo.touched = true;
    });
  }
  /** A new list throws this one away: only when the person has put nothing into it does that take a single click. */
  _prepare() {
    const run = () => this._act("prepare", { do: "prepare" });
    if (this.memo.touched && this.getState()?.secretary?.standup?.phase === "picking") this._ask("prepare", run); else run();
  }

  /** The row of `id` is about to go with the focus in it: the next row is where the keyboard goes on, or the one before. */
  _keepPlace(id) {
    const rows = [...this.body.querySelectorAll(".standup-item")], i = rows.findIndex((x) => x.dataset.item === id);
    if (i < 0 || !rows[i].contains(globalThis.document.activeElement)) { this.next = null; return; }
    const at = [...rows.slice(i + 1), ...rows.slice(0, i).reverse()].map((x) => x.dataset.item);
    this.next = { gone: id, at };
  }
  /** Until then the focus waits on the body; a person who moved on is left alone. */
  _focusNext() {
    if (!this.next || this.memo.busy != null || this._items().some((x) => x.id === this.next.gone)) return;
    const { at } = this.next;
    this.next = null;
    if (globalThis.document.activeElement !== this.body) return;
    const rows = [...this.body.querySelectorAll(".standup-item")], row = at.map((id) => rows.find((x) => x.dataset.item === id)).find(Boolean);
    (row ? row.querySelector("button") ?? row.querySelector("input") : this.acts.querySelector("button:not(:disabled)"))?.focus();
  }
  _forget() { this.asking = null; this.armed = false; clearTimeout(this.armTimer); clearTimeout(this.expireTimer); }

  async _copy() {
    try { await this.copy(String(this.getState()?.secretary?.standup?.report ?? "")); this._note(t("已复制"), "ok"); }
    catch (err) { this._note(t("没有复制成：{m}", { m: String(err?.message ?? err) }), "err"); }
  }
  _toTerminal() { this.onSwitch?.(SECRETARY, "terminal"); }

  /** The list or the report is on screen and the person is here: said once (the figure stops waving, the strip its glow). */
  _maybeSeen() {
    this._watch();
    const u = this.isOpen ? this.getState()?.secretary?.standup : null;
    if (!u?.unseen) { this.seenKey = null; return; }
    if (!this._looking() || !this.connected()) return;
    const key = `${u.id}|${u.phase}`;
    if (this.seenKey === key) return;
    this.seenKey = key;
    Promise.resolve(this.request("secretary_standup", { do: "seen" })).catch((err) => { if (isTransport(err) && this.seenKey === key) this.seenKey = null; });   // a refusal would only be refused again
  }
  /**
   * Tells the backend when the person begins or stops looking at the Standup tab, by the same rule as `seen`: it sends no
   * notification for what is on screen already. It forgets that with the connection, so a new one is told again.
   */
  _watch(on = this._looking()) {
    const { memo } = this;
    if (memo.panel !== this) return;
    if (!this.connected()) { memo.watching = false; return; }
    if (on === !!memo.watching) return;
    memo.watching = on;
    Promise.resolve(this.request("secretary_watch", { on })).catch((err) => { if (isTransport(err) && memo.watching === on) memo.watching = !on; });   // sent again with the next update
  }
  _looking() { return this.isOpen && !this.root.classList.contains("folded") && this.focused && !!this.windowFocused() && this.tab === "standup"; }

  /** What stands here: a note is about that, and goes with it. */
  _place() { const u = this.getState()?.secretary?.standup; return `${u?.id}|${u?.phase}`; }
  /** In memo: an error that comes while the other tab or the terminal is up is there when this tab is back. */
  _note(text, kind = "") {
    const { memo } = this, note = text ? { text, kind, place: this._place() } : null;
    clearTimeout(this.noteTimer);
    memo.note = note;
    if (note && kind === "ok") this.noteTimer = setTimeout(() => { if (memo.note === note) { memo.note = null; memo.panel?.update(); } }, 2500);
    memo.panel?.update();
  }
}
