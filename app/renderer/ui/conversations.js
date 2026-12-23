// Several conversations at once: one ConversationPanel per person, side by side from the right edge (each new
// one opens to the left of those already open), each closed on its own. The one last used is "active" (Cmd+W
// closes it, Cmd+↓ folds it, Shift+Cmd+↓ folds them all; the scene selects its person). A drawer is 42% of the window,
// at most 600 px; when they don't all fit, the least recently used fold into narrow vertical strips (a click on one
// opens it again). While the welcome tour runs (minLeftFree = MIN_LEFT_FREE) they also fold sooner, so that the open
// drawers and strips leave 400 px free on the left for its hint card; the most recently used stays open even then. Drafts are kept per person: closing a drawer, switching, or restarting the app keeps what was typed.

import { ConversationPanel } from "./conversation.js";
import { TerminalDrawer } from "./terminal.js";
import { AgentViews } from "./views.js";
import { ModPanel, isModAddress, modOf, modOpenable, refuseNoPanel } from "./modpanel.js";

export const DRAFT_KEY = "shinazabu.drafts";
export const MAX_DRAFT = 20000;
const GAP = 12;
/** Chat ⇄ terminal turns the drawer over in place: each half (the old face away, the new one in) takes this long. */
export const FLIP_MS = 160;
/** Animate unless the person asked for less motion (no matchMedia, as in tests: the swap is instant). */
const motionOk = () => !!globalThis.matchMedia && !globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const STRIP_W = 46;
const hasReminder = (p) => !!(p.root?.dataset?.unread || p.hasReminder);
/** During the welcome tour: what the open drawers and strips leave free on the window's left, at least (more when a big window makes its hint card wider; the most
 *  recently used opens anyway). A real office passes 0: drawers fold only for lack of room. */
export const MIN_LEFT_FREE = 400;
/** One open drawer's width for a window this wide (the CSS --convo-w says the same). */
export const drawerW = (viewW) => Math.min(Math.max(340, viewW * 0.42), 600, viewW - 24);

/**
 * Which drawers are open and which fold, and where each stands. panels: left to right (the last stands rightmost);
 * order: panels that have not been explicitly folded, most recently used first. These panels stay to the left
 * even if space forces them into strips. Explicitly folded panels with reminders come next, then other strips.
 * Each group preserves its left-to-right order.
 * The most recently used stays open; others open while every drawer and strip still fits and leaves minLeftFree px
 * free on the left (0: only fits; the welcome tour: MIN_LEFT_FREE), the rest fold into strips. fits: even the strips
 * fit in the window.
 */
export function planLayout(panels, order, viewW, gap = GAP, minLeftFree = 0) {
  const D = drawerW(viewW), avail = viewW - gap - minLeftFree;
  // a panel with its own width (a terminal drawer) uses it while open, still clamped to the window
  const wOf = (p) => (p.prefW ? Math.min(p.prefW, viewW - 24) : D);
  const open = new Set();
  let used = panels.length * (STRIP_W + gap);
  for (const p of order) {
    const W = wOf(p);
    if (!open.size || used - (STRIP_W + gap) + (W + gap) <= avail) { open.add(p); used += W - STRIP_W; }
  }
  const expanded = new Set(order);
  const rank = (p) => expanded.has(p) ? 0 : hasReminder(p) ? 1 : 2;
  const sorted = [...panels].sort((a, b) => rank(a) - rank(b));
  const widths = new Map(), rights = new Map();
  let right = gap;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i], w = open.has(p) ? wOf(p) : STRIP_W;
    widths.set(p, w); rights.set(p, right); right += w + gap;
  }
  return { panels: sorted, widths, rights, fits: right <= viewW + 0.5, total: right };
}

/**
 * Run fn(address) once `address` is a person in the world (a just-hired agent shows up with a later world change):
 * right away if it already is, else checked again every `every` ms, at most `tries` times.
 */
export function whenPerson(getState, address, fn, { every = 200, tries = 75, onTimeout, timers = { set: (f, ms) => setTimeout(f, ms) } } = {}) {
  const here = () => (getState()?.people ?? []).some((p) => p.address === address);
  const check = (left) => {
    if (here()) { fn(address); return; }
    if (left > 0) timers.set(() => check(left - 1), every);
    else onTimeout?.(address);
  };
  check(tries);
}

/** Per-person drafts in memory, mirrored to localStorage when it works (a private window or blocked storage: memory only). */
export class Drafts {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage; this.map = {};
    try { const v = JSON.parse(storage?.getItem(DRAFT_KEY) ?? "{}"); if (v && typeof v === "object") for (const [k, t] of Object.entries(v)) if (typeof t === "string") this.map[k] = t; } catch { /* no storage */ }
  }
  get(address) { return this.map[address] ?? ""; }
  set(address, text) {
    const t = String(text ?? "").slice(0, MAX_DRAFT);
    if (t.trim()) this.map[address] = t; else delete this.map[address];
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { try { this.storage?.setItem(DRAFT_KEY, JSON.stringify(this.map)); } catch { /* full / blocked */ } }, 300);
  }
}

/** How many drawers fit side by side in this window (at least one). */
export function fitCount(viewW, drawerW, gap = GAP) { return Math.max(1, Math.floor((viewW - gap) / (drawerW + gap))); }

export class Conversations {
  /**
   * Same inputs as ConversationPanel, plus onActivate(address) (a drawer became the active one) and
   * onClose(address, nextActive) (a drawer closed; nextActive = the address now active, or null) and onOpen(addresses)
   * (after every layout: whose drawers are open, i.e. not folded into a strip, focused or not).
   * An agent's drawer shows its chat or its terminal: views remembers each agent's last one, defaultView() is the one
   * an agent never opened before starts in ("chat" | "terminal", from Settings). storage: where terminal drawers keep their widths.
   * minLeftFree: px the drawers leave free on the window's left (planLayout; MIN_LEFT_FREE while the welcome tour runs).
   * onModFocus(bool): a mod panel's page took the keyboard focus (true; its drawer became the active one), or the focus
   * left it (false: back in the office page, taken out of the drawers, or the panel closed). Main then catches Cmd+←/→
   * and Esc for the office to ask the page (pageFocus, ModPanel#askKey, modKey). win: the window (its focus event).
   */
  constructor({ host, getState, request, connected, markdown, onActivate, onClose, onOpen = null, onModFocus = null, win = globalThis.window, drafts = new Drafts(), term = null, onTermActive = null, views = new AgentViews(), defaultView = () => "chat", motion = motionOk, localLabel = null, storage = globalThis.localStorage, minLeftFree = 0 }) {
    this._minLeftFree = minLeftFree;
    Object.assign(this, { host, getState, request, connected, markdown, onActivate, onCloseCb: onClose, onOpen, onModFocus, win, drafts, term, onTermActive, views, defaultView, motion, localLabel, storage });
    this.panels = [];            // left to right: a new one is put first (left of the open ones), the last stands at the right edge
    this.order = [];             // the same, most recently used first
    this.active = null;
    this.shut = new Set();       // folded by Cmd+↓ / Shift+Cmd+↓: stays a strip until it becomes active again
    this.page = null;            // the mod panel whose page has the focus, as last told through onModFocus
    globalThis.addEventListener?.("resize", () => this._layout());
    // the focus back in the office page (a field, a button): no page has it any more; into a page's iframe: that page
    globalThis.document?.addEventListener?.("focusin", (e) => { if (this.focusedPage()) this.pageFocus(); else this._leavePage(); });
    // the focus back from a page to the office page's body (a click on a drawer's text, its header): no focusin there,
    // but the window gets its focus back
    win?.addEventListener?.("focus", () => { if (!this.focusedPage()) this._leavePage(); });
  }
  /** px the drawers leave free on the left (planLayout's minLeftFree): MIN_LEFT_FREE while the welcome tour runs, else 0. */
  get minLeftFree() { return this._minLeftFree; }
  set minLeftFree(px) { if (px === this._minLeftFree) return; this._minLeftFree = px; this._layout(); }
  get isOpen() { return this.panels.length > 0; }
  /** The active drawer's person (what the scene selects). */
  get address() { return this.active?.address ?? null; }
  get composing() { return !!this.active?.composing; }
  get addresses() { return this.panels.map((p) => p.address); }
  has(address) { return this.panels.some((p) => p.address === address); }
  /** Width the drawers would take on the right after opening `address` (for keeping the person left of them). */
  occupiedWidth(address) {
    const ghost = this.panels.find((p) => p.address === address) ?? { ghost: true };
    const panels = this.panels.includes(ghost) ? this.panels : [ghost, ...this.panels];
    return planLayout(panels, [ghost, ...this.order.filter((p) => p !== ghost && !this.shut.has(p))], innerWidth, undefined, this._minLeftFree).total;
  }

  /**
   * Open (or bring forward) a drawer. kind "terminal" | "conversation" as asked; none: an agent already open stays as
   * it is, else it opens in its remembered view or the default; anything else as a conversation.
   * "mod:<id>" opens that mod's panel (only for a mod in the world and enabled; null otherwise); already open, it is
   * brought forward and told the entry picked (entryId).
   */
  open(address, { kind, entryId } = {}) {
    if (!address) return null;
    if (isModAddress(address)) return this._openMod(address, entryId);
    if (!kind) {
      const isAgent = (this.getState()?.people ?? []).some((x) => x.address === address);
      const shown = this.panels.find((x) => x.address === address);
      kind = shown ? (shown instanceof TerminalDrawer ? "terminal" : "conversation")
        : isAgent && this.views.viewFor(address, this.defaultView?.()) === "terminal" ? "terminal" : "conversation";
      // once opened, an agent keeps the view it opened in: a later Settings default is for agents never opened
      if (isAgent && !shown) this.views.set(address, kind === "terminal" ? "terminal" : "chat");
    }
    const wantTerm = kind === "terminal";
    // the same address is never open as both kinds
    this.panels.find((x) => x.address === address && (x instanceof TerminalDrawer) !== wantTerm)?.close();
    let p = this.panels.find((x) => x.address === address);
    if (!p) { p = this._make(wantTerm); this.panels.unshift(p); p.open(address); } else p.open(address);
    this._activate(p);
    this._layout();
    return p;
  }
  /**
   * An agent's drawer switches to "chat" or "terminal" in its place: the new drawer stands where the old one stood,
   * active (so first in the recency order), unfolded and focused. The view is remembered for next time.
   */
  switchView(address, view) {
    if ((view !== "chat" && view !== "terminal") || isModAddress(address)) return null;
    this.views.set(address, view);
    const old = this.panels.find((x) => x.address === address);
    if (!old || (old instanceof TerminalDrawer) === (view === "terminal")) return old ?? null;
    const p = this._make(view === "terminal");
    // Carry the selection on the temporary terminal drawer so closing it also forgets the range.
    if (view === "terminal") {
      const { selectionStart, selectionEnd, selectionDirection } = old.input;
      p.chatSelection = [selectionStart, selectionEnd, selectionDirection];
    }
    this.panels[this.panels.indexOf(old)] = p;
    this.order = this.order.map((x) => (x === old ? p : x));
    this.shut.delete(old);
    if (this.active === old) this.active = null;
    old.onClose = () => {};   // leaving, not closing: the scene keeps its selection
    delete old.root.dataset.address;   // the turning-out face is no longer this address's drawer (the tour's coach marks)
    const leave = () => { old.close(); old.root.remove(); };
    if (this.motion()) {
      // turned over in place, a paper card: the old face (still showing its content) turns edge-on where it stands,
      // then the new one turns in from its other edge; the old drawer closes once it is out of sight
      let gone = false;
      const out = () => { if (!gone) { gone = true; leave(); } };
      old.root.classList.replace("flip-in", "flip-out") || old.root.classList.add("flip-out");   // turned in before
      old.root.addEventListener("animationend", (e) => { if (e.target === old.root) out(); });
      setTimeout(out, FLIP_MS * 2 + 120);   // no animationend (hidden window, styles not loaded): gone all the same
      // kept after the turn: without it the drawer's own entrance (convo-in, a slide and fade) would start over
      p.root.classList.add("flip-in");
    } else leave();
    // back from the terminal: the person may have resumed another session there, so the chat checks its history
    p.open(address, view === "chat" ? { check: true } : undefined);
    if (view === "chat" && old.chatSelection) p.input.setSelectionRange(...old.chatSelection);
    this._activate(p);
    this._layout();
    p.focusMain?.();
    return p;
  }
  /**
   * Cmd+↑: the active drawer turns over (chat ⇄ terminal) as a click on its switch button does: only when that
   * button is there and usable (an agent; a chat whose person is known). An active mod panel turns to its next (dir 1) /
   * previous (-1) face instead. → true when it turned.
   */
  flip(dir = 1) {
    const p = this.active;
    if (p instanceof ModPanel) return this.panels.includes(p) && p.turn(dir);
    if (!p || !this.panels.includes(p) || p.address == null) return false;
    if (!p.switchBtn || p.switchBtn.hidden || p.switchBtn.disabled) return false;
    return !!this.switchView(p.address, p instanceof TerminalDrawer ? "chat" : "terminal");
  }
  _openMod(address, entryId) {
    let p = this.panels.find((x) => x.address === address);
    if (!p) {
      if (!modOpenable(this.getState(), address)) {
        if (modOf(this.getState(), address)?.enabled) refuseNoPanel(address);   // in the world but without a panel: said once
        return null;
      }
      p = this._make("mod"); this.panels.unshift(p);
    }
    p.open(address, { entryId });
    if (!this.panels.includes(p)) return null;   // gone from the world as it opened
    this._activate(p);
    this._layout();
    return p;
  }
  /** A mod_panel broadcast: to that mod's open panel (none open: dropped). */
  deliverMod(id, msg) { this.panels.find((p) => p instanceof ModPanel && p.id === id)?.deliver(msg); }
  /** kind: true / "terminal" → a terminal drawer, "mod" → a mod panel, else a conversation. */
  _make(term) {
    const common = { host: this.host, getState: this.getState, onFocus: (panel) => this._activate(panel), onClose: (a) => this._closed(p, a), onSwitch: (a, v) => this.switchView(a, v) };
    const p = term === "mod"
      ? new ModPanel({ ...common, request: this.request, win: this.win, motion: () => this.motion(), onPage: () => this.pageFocus() })
      : term
      ? new TerminalDrawer({ ...common, term: this.term, request: this.request, connected: this.connected, onActive: (a) => this.onTermActive?.(a), onResize: () => this._layout(), storage: this.storage })
      : new ConversationPanel({ ...common, request: this.request, connected: this.connected, markdown: this.markdown, drafts: this.drafts, localLabel: this.localLabel });
    // a click anywhere on a strip (its name, its icon) opens it with the focus in it
    p.root.addEventListener("click", () => { if (this.panels.includes(p) && p.root.classList.contains("folded")) { this._activate(p); this._layout(); p.focusMain?.(); } });
    return p;
  }
  /**
   * Cmd+← / Cmd+→: make the drawer to the left / right of the active one active (wrapping round), unfold it if it
   * is a strip, and focus it (its composer, or its terminal). Skip explicitly folded strips without reminders.
   * With no drawer focused, → enters the leftmost eligible drawer and ←
   * the rightmost. → true when there was a drawer to go to.
   */
  cycle(dir) {
    const eligible = this.panels.filter((p) => !this.shut.has(p) || hasReminder(p));
    if (!eligible.length) return false;
    const i = this.hasFocus ? eligible.indexOf(this.active) : -1;
    if (i >= 0 && eligible.length === 1) return false;
    const p = i < 0 ? (dir < 0 ? eligible.at(-1) : eligible[0])
      : eligible[(i + (dir < 0 ? -1 : 1) + eligible.length) % eligible.length];
    this._activate(p);
    this._layout();
    p.focusMain?.();
    return true;
  }
  /**
   * Shift+Cmd+← / Shift+Cmd+→: the active drawer changes places with its neighbour on the left / right (no wrapping),
   * stays active and gets the focus, including beside drawers folded for lack of room. At the boundary of the expanded
   * group, an explicitly folded reminder strip can be opened and
   * focused; ordinary strips stay on the right.
   * → true when it moved.
   */
  move(dir) {
    const p = this.active, i = this.panels.indexOf(p), j = i + (dir < 0 ? -1 : 1);
    if (i < 0 || j < 0 || j >= this.panels.length) return false;
    const neighbor = this.panels[j];
    if (this.shut.has(neighbor)) {
      if (!hasReminder(neighbor)) return false;
      this._activate(neighbor);
      this._layout();
      neighbor.focusMain?.();
      return true;
    }
    if (this.shut.has(p)) return false;
    [this.panels[i], this.panels[j]] = [neighbor, p];
    this._activate(p);
    this._layout();
    p.focusMain?.();
    return true;
  }
  /** Whether the keyboard focus is in one of the drawers (its composer, its terminal, a button in it). */
  get hasFocus() {
    const a = globalThis.document?.activeElement;
    return !!a && this.panels.some((p) => p.root.contains(a));
  }
  /** The mod panel whose page (its iframe) has the keyboard focus, or null. */
  focusedPage() { return this.panels.find((p) => p instanceof ModPanel && p.hasPageFocus) ?? null; }
  /**
   * A page took the focus (or main asks again): its drawer becomes the active one and onModFocus(true) is told (again:
   * main forgets it when the window loses the focus). No page has the focus: onModFocus(false) if true was told.
   * → that mod panel, or null.
   */
  pageFocus() {
    const p = this.focusedPage();
    if (!p) { this._leavePage(); return null; }
    this._activate(p);
    this.page = p;
    p.root.classList.add("page-focus");   // the green frame (:focus-within may not match with the focus in an out-of-process iframe)
    this.onModFocus?.(true);
    return p;
  }
  /**
   * A key main caught for a mod page (key "ArrowLeft" | "ArrowRight" | "Escape"; shift: an arrow with Shift): the page
   * with the focus is asked; not used there → the drawer to the left / right (cycle), with shift the drawer moves there
   * (move), or Esc goes to the office, but only while that page is still open and the active drawer (it may close while it is
   * asked) and blocked() is not true (a form is open). No page has the focus after all: office(), the office's own
   * handling of that key. → "page" | "drawers" | "office" | "stale".
   */
  async modKey(key, { shift = false, office = null, blocked = null } = {}) {
    const page = this.pageFocus();
    if (!page) { office?.(); return "office"; }
    if (await page.askKey(key, shift)) return "page";
    if (!page.isOpen || !this.panels.includes(page) || this.active !== page || blocked?.()) return "stale";
    const dir = key === "ArrowLeft" ? -1 : 1;
    if (key === "Escape") { office?.(); return "office"; }
    if (shift) this.move(dir); else this.cycle(dir);
    return "drawers";
  }
  _leavePage() {
    if (!this.page) return;
    this.page.root.classList.remove("page-focus");
    this.page = null;
    this.onModFocus?.(false);
  }
  /** Take the focus out of the drawers (a page's iframe losing it fires no focusin in the office page). */
  _blur() {
    globalThis.document.activeElement.blur?.();
    if (!this.focusedPage()) this._leavePage();
  }
  /** A press anywhere (window, capture): outside every drawer it takes the focus away from the drawer that has it. */
  pointerDown(target) {
    if (!this.hasFocus || this.panels.some((p) => p.root.contains(target))) return;
    this._blur();
  }
  /**
   * Shift+Cmd+↓: fold every drawer into a strip (none closes) and take the focus out of them. Each unfolds on its own when it
   * becomes active again (a click on its strip, Cmd+←/→, opening its person). → true when one was open.
   */
  foldAll() {
    const was = this.panels.some((p) => !p.root.classList.contains("folded"));
    for (const p of this.panels) this.shut.add(p);
    if (this.hasFocus) this._blur();
    this._layout();
    return was;
  }
  /**
   * Cmd+↓: fold the active drawer into a strip; the open drawer on its left becomes active and gets the focus (on its
   * right when it was the leftmost open one). Folding the last open one takes the focus out of the drawers.
   * → true when there was an open drawer to fold.
   */
  fold() {
    const p = this.active, isOpen = (x) => !this.shut.has(x);
    if (!p || !isOpen(p)) return false;
    this.shut.add(p);
    const i = this.panels.indexOf(p);
    const next = this.panels.slice(0, i).reverse().find(isOpen) ?? this.panels.slice(i + 1).find(isOpen);
    this.panels.splice(i, 1);
    this.panels.push(p);
    if (next) this._activate(next);
    else if (this.hasFocus) this._blur();
    this._layout();
    next?.focusMain?.();
    return true;
  }
  /** Close one person's drawer, or the active one. */
  close(address = this.address) { this.panels.find((p) => p.address === address)?.close(); }
  closeAll() { for (const p of [...this.panels]) p.close(); }
  /** Each drawer follows the world; one may close as it does (a mod gone), so a copy is walked and the closed skipped. */
  update() {
    for (const p of [...this.panels]) if (this.panels.includes(p)) p.update();
    const firstPlainStrip = this.panels.findIndex((p) => this.shut.has(p) && !hasReminder(p));
    if (firstPlainStrip >= 0 && this.panels.slice(firstPlainStrip + 1).some((p) => this.shut.has(p) && hasReminder(p))) this._layout();
  }
  /** The chat history setting changed: the open chats read their posts again (closed agents read them when opened). */
  refreshPosts() { for (const p of this.panels) p.refreshPosts?.(); }
  reconnected() { for (const p of this.panels) p.reconnected(); }

  _activate(p) {
    this.shut.delete(p);
    this.order = [p, ...this.order.filter((x) => x !== p)];
    if (this.active === p) return;
    this.active = p;
    for (const x of this.panels) {
      x.root.classList.toggle("active", x === p);
      if (x !== p) x.root.classList.remove("page-focus");
    }
    this.onActivate?.(p.address);
  }
  _closed(p, address) {
    const i = this.panels.indexOf(p);
    if (i < 0) return;
    this.panels.splice(i, 1);
    this.order = this.order.filter((x) => x !== p);
    this.shut.delete(p);
    if (this.page === p) this._leavePage();   // its iframe went away with the focus in it
    p.root.remove();
    // a strip folded only for lack of room opens again when the room is there; one folded by Cmd+↓ / Shift+Cmd+↓ (shut)
    // stays a strip
    if (this.active === p) {
      this.active = null;
      const next = this.order.find((x) => !this.shut.has(x));   // the open one used most recently before it
      if (next) this._activate(next);
      else for (const x of this.panels) x.root.classList.remove("active");   // only strips left: none is active
    }
    this._layout();
    this.onCloseCb?.(address, this.address);
  }
  /** Open / fold and place every drawer; when even the strips don't fit, the least recently used close. */
  _layout() {
    let plan = planLayout(this.panels, this.order.filter((p) => !this.shut.has(p)), innerWidth, undefined, this._minLeftFree);
    while (!plan.fits && this.panels.length > 1) {
      const old = this.order[this.order.length - 1];
      old.close();                                   // → _closed → _layout again
      return;
    }
    this.panels = plan.panels;
    for (const p of this.panels) {
      const w = plan.widths.get(p);
      p.root.classList.toggle("folded", w === STRIP_W);
      p.root.style.width = `${w}px`;
      p.root.style.right = `${plan.rights.get(p)}px`;
      p.layoutChanged?.();
    }
    for (const p of this.panels) if (p instanceof ModPanel) p.refreshVisible();   // after the folding decisions
    this.onOpen?.(this.panels.filter((p) => plan.widths.get(p) !== STRIP_W).map((p) => p.address));
  }
}
