// Several conversations at once: one ConversationPanel per person, side by side from the right edge (each new
// one opens to the left of those already open), each closed on its own. The one last used is "active" (Cmd+W
// closes it, Cmd+↓ folds it, Shift+Cmd+↓ folds them all; the scene selects its person). A drawer is 42% of the window,
// at most 600 px; when they don't all fit, the least recently used fold into narrow vertical strips (a click on one
// opens it again). While the welcome tour runs (minLeftFree = MIN_LEFT_FREE) they also fold sooner, so that the open
// drawers and strips leave 400 px free on the left for its hint card; the most recently used stays open even then. Drafts are kept per person: closing a drawer, switching, or restarting the app keeps what was typed.
// The secretary's panel (openSecretary) is pinned: alone at the left edge, outside the group that Cmd+←/→
// and Shift+Cmd+←/→ work on. It shares the window's width and the recency order with them and folds by the same rules,
// but never closes for lack of room.

import { ConversationPanel } from "./conversation.js";
import { TerminalDrawer } from "./terminal.js";
import { can } from "../source.js";
import { AgentViews } from "./views.js";
import { SecretaryPanel } from "./standup.js";
import { SECRETARY, isSecretaryAddress, secretaryNews, secretaryOn, secretaryPerson } from "../secretary.js";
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
 * pinned: the panel (one of panels) that stands at the left edge whatever its state: it is in lefts (px from the left), the
 * others in rights (px from the right); total: what the right group takes, minLeftFree px
 * stay between them and it. With one other drawer beside it the open one gets narrower in a very narrow window, so that
 * its strip is not what closes the only drawer.
 */
export function planLayout(panels, order, viewW, gap = GAP, minLeftFree = 0, pinned = null) {
  const D = drawerW(viewW), avail = viewW - gap - minLeftFree;
  // a panel with its own width (a terminal drawer) uses it while open, still clamped to the window
  const beside = pinned && panels.length === 2 ? viewW - 3 * gap - STRIP_W : Infinity;
  const wOf = (p) => Math.min(p.prefW ? Math.min(p.prefW, viewW - 24) : D, beside);
  const open = new Set();
  let used = panels.length * (STRIP_W + gap);
  for (const p of order) {
    const W = wOf(p);
    if (!open.size || used - (STRIP_W + gap) + (W + gap) <= avail) { open.add(p); used += W - STRIP_W; }
  }
  const expanded = new Set(order);
  const rank = (p) => pinned && p === pinned ? -1 : expanded.has(p) ? 0 : hasReminder(p) ? 1 : 2;
  const sorted = [...panels].sort((a, b) => rank(a) - rank(b));
  const widths = new Map(), rights = new Map(), lefts = new Map();
  let right = gap;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i], w = open.has(p) ? wOf(p) : STRIP_W;
    widths.set(p, w);
    if (pinned && p === pinned) lefts.set(p, gap); else { rights.set(p, right); right += w + gap; }
  }
  const all = lefts.size ? right + widths.get(pinned) + gap : right;
  return { panels: sorted, widths, rights, lefts, fits: all <= viewW + 0.5, total: right };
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
   * onSpaces(): show the Spaces list (the Standup tab offers it when the secretary may read no space).
   */
  constructor({ host, getState, request, connected, markdown, onActivate, onClose, onOpen = null, onModFocus = null, win = globalThis.window, drafts = new Drafts(), term = null, onTermActive = null, views = new AgentViews(), defaultView = () => "chat", motion = motionOk, localLabel = null, storage = globalThis.localStorage, minLeftFree = 0, onSpaces = null, onGroup = null }) {
    this._minLeftFree = minLeftFree;
    Object.assign(this, { host, getState, request, connected, markdown, onActivate, onCloseCb: onClose, onOpen, onModFocus, win, drafts, term, onTermActive, views, defaultView, motion, localLabel, storage, onSpaces, onGroup });
    this.panels = [];            // left to right: a new one is put first (left of the open ones), the last stands at the right edge; the pinned one is before them all
    this.order = [];             // the same, most recently used first
    this.active = null;
    this.shut = new Set();       // folded by Cmd+↓ / Shift+Cmd+↓: stays a strip until it becomes active again
    this.pinned = null;          // the secretary's panel, one of panels: the first one, at the left edge; the side that is up
    this.front = null;           // its front (SecretaryPanel), also while the terminal is up
    this.secretaryWas = new Set();   // the addresses they have had: an old notification still leads to them
    this.standup = {};           // the Standup tab's ticks, kept also when the panel is closed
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
  has(address) { return !!this._find(address); }
  _find(address) { return this.panels.find((p) => p.address === address) ?? (this.pinned && this.isSecretary(address) ? this.pinned : null); }
  /** What is open of an agent, not folded into a strip: "chat" | "terminal" | null. */
  viewOf(address) {
    const p = this._find(address);
    return !p || p.root.classList.contains("folded") ? null : p instanceof TerminalDrawer ? "terminal" : p === this.front && p.tab !== "chat" ? null : "chat";
  }
  /** Whether this address is the secretary's: the fixed one, their terminal's now, or one they had since the office started. */
  isSecretary(address) {
    const st = this.getState();
    return isSecretaryAddress(st, address)
      || (this.secretaryWas.has(address) && ![...(st?.people ?? []), ...(st?.shells ?? [])].some((x) => x.address === address));   // someone else's by now
  }
  /** Width the drawers would take on the right after opening `address` (for keeping the person left of them). */
  occupiedWidth(address) { return this._planFor(address).total; }
  /**
   * How far right of the middle to look (a part of the window's width, setView's shiftX) so that `address`'s person, with
   * their drawer open, stands in the middle of what the secretary's panel and the drawers leave free; negative: left of it.
   */
  viewShift(address) {
    const { total, widths, lefts } = this._planFor(address), left = lefts.size ? GAP + widths.get(this.pinned) + GAP : -GAP;
    return Math.max(-0.4, Math.min(0.4, (total - left) / innerWidth / 2));   // (alone, the right group counts a gap more)
  }
  /** The layout after opening `address`. */
  _planFor(address) {
    const ghost = this.panels.find((p) => p.address === address) ?? { ghost: true };
    const panels = this.panels.includes(ghost) ? this.panels : [ghost, ...this.panels];
    return planLayout(panels, [ghost, ...this.order.filter((p) => p !== ghost && !this.shut.has(p))], innerWidth, undefined, this._minLeftFree, this.pinned);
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
    if (this.isSecretary(address)) return this.openSecretary({ conversation: "chat", terminal: "terminal" }[kind]);
    const terminals = can(this.getState(), "terminal");
    if (!terminals) kind = "conversation";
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
  /** One chat of somebody whose drawer is open. */
  showChat(address, chat) { this.panels.find((x) => x.address === address)?.showChat?.(chat); }
  /**
   * An agent's drawer switches to "chat" or "terminal" in its place: the new drawer stands where the old one stood,
   * active (so first in the recency order), unfolded and focused. The view is remembered for next time.
   */
  switchView(address, view) {
    if (this.isSecretary(address)) return this.pinned ? this.openSecretary(view) : null;
    if ((view !== "chat" && view !== "terminal") || isModAddress(address) || (view === "terminal" && !can(this.getState(), "terminal"))) return null;
    this.views.set(address, view);
    const old = this.panels.find((x) => x.address === address);
    if (!old || (old instanceof TerminalDrawer) === (view === "terminal")) return old ?? null;
    const p = this._make(view === "terminal");
    // Carry the selection on the temporary terminal drawer so closing it also forgets the range.
    if (view === "terminal") {
      const { selectionStart, selectionEnd, selectionDirection } = old.input;
      p.chatSelection = [selectionStart, selectionEnd, selectionDirection];
    }
    this._replace(old, p, this.motion());
    // back from the terminal: the person may have resumed another session there, so the chat checks its history
    p.open(address, view === "chat" ? { check: true } : undefined);
    if (view === "chat" && old.chatSelection) p.input.setSelectionRange(...old.chatSelection);
    this._activate(p);
    this._layout();
    p.focusMain?.();
    return p;
  }
  /** p takes old's place, not yet opened or active; turning: the drawer turns over, else old goes at once. */
  _replace(old, p, turning) {
    this.panels[this.panels.indexOf(old)] = p;
    this.order = this.order.map((x) => (x === old ? p : x));
    this.shut.delete(old);
    if (this.active === old) this.active = null;
    const keep = old === this.front, turn = old.turning = {};   // the front only goes out of sight, unless it is back by then
    p.turning = null; p.root.classList.remove("flip-out", "flip-in", "active", "finished");
    if (keep) old.leave(); else old.onClose = () => {};   // leaving, not closing: the scene keeps its selection
    delete old.root.dataset.address;   // the turning-out face is no longer this address's drawer (the tour's coach marks)
    const leave = () => { if (!keep) { old.close(); old.root.remove(); } else if (old.turning === turn) old.root.hidden = true; };
    if (turning) {
      // turned over in place, a paper card: the old face (still showing its content) turns edge-on where it stands,
      // then the new one turns in from its other edge; the old drawer closes once it is out of sight
      let gone = false;
      const out = () => { if (!gone) { gone = true; old.root.removeEventListener("animationend", ended); leave(); } };
      const ended = (e) => { if (e.target === old.root) out(); };
      old.root.classList.replace("flip-in", "flip-out") || old.root.classList.add("flip-out");   // turned in before
      old.root.addEventListener("animationend", ended);
      setTimeout(out, FLIP_MS * 2 + 120);   // no animationend (hidden window, styles not loaded): gone all the same
      // kept after the turn: without it the drawer's own entrance (convo-in, a slide and fade) would start over
      p.root.classList.add("flip-in");
    } else leave();
  }
  /**
   * The secretary's panel, opened or brought forward with the focus in it. Its front has two tabs, "standup" and "chat"; its
   * back is their "terminal". view: one of the three; none: an open one stays as it is, else the side and tab used last
   * (Standup the first time). Without a terminal the front is shown. → the panel, or null while there is no secretary.
   */
  openSecretary(view) {
    const st = this.getState(), person = secretaryPerson(st), old = this.pinned, asked = ["standup", "chat", "terminal"].includes(view);
    if (!secretaryOn(st)) return null;
    if (person) this.secretaryWas.add(person.address);
    const want = asked ? view : !old ? this.views.viewFor(SECRETARY) : old instanceof TerminalDrawer ? "terminal" : old.tab;
    if (asked || !old) this.views.set(SECRETARY, want);
    const back = want === "terminal" && !!person;
    let p = old;
    if (!old || (old instanceof TerminalDrawer) !== back) {
      p = this.pinned = back ? this._makeBack() : this._front();
      if (old) this._replace(old, p, this.motion()); else this.panels.unshift(p);
    }
    if (!back) p.showTab(want === "terminal" ? this.views.tab() : want);
    if (p !== old) p.open(back ? person.address : SECRETARY, { check: old instanceof TerminalDrawer });
    this._activate(p);
    this._layout();
    p.focusMain();
    return p;
  }
  /** The front stays while the terminal is up, so that all on it is there again when the panel turns back. */
  _front() {
    return this.front ??= this._make("secretary", {
      tab: this.views.tab(), onTab: (tab) => this.views.set(SECRETARY, tab),
    });
  }
  _makeBack() {
    const p = this._make("terminal", { secretary: true, onGone: () => this._secretaryGone(p), widthKey: SECRETARY, onSwitch: () => this.openSecretary(this.views.tab()) });
    return p;
  }
  /** Their terminal is gone (restarted, exited) while it is up: the front takes its place as it stands, a strip or not, and
   *  says what is going on. The side the person chose is not forgotten. */
  _secretaryGone(old) {
    if (old !== this.pinned) return;
    if (!secretaryOn(this.getState())) { old.close(); return; }
    const active = this.active === old, shut = this.shut.has(old), had = old.root.contains(globalThis.document.activeElement);
    const p = this.pinned = this._front();
    this._replace(old, p, false);
    if (shut) this.shut.add(p);
    if (active) { this.active = p; p.root.classList.add("active"); }
    p.open(SECRETARY);
    this._layout();
    if (had) p.focusMain();
  }
  /**
   * Cmd+↑: the active drawer turns over (chat ⇄ terminal) as a click on its switch button does: only when that
   * button is there and usable (an agent; a chat whose person is known). An active mod panel turns to its next (dir 1) /
   * previous (-1) face instead. → true when it turned.
   */
  flip(dir = 1) {
    const p = this.active;
    if (p && p === this.pinned) {   // the terminal, and back to the tab that was open
      if (!secretaryPerson(this.getState())) return false;
      return !!this.openSecretary(p instanceof TerminalDrawer ? this.views.tab() : "terminal");
    }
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
  /** kind: true / "terminal" → a terminal drawer, "mod" → a mod panel, "secretary" → the front of their panel, else a conversation.
   *  more: further options of that drawer. */
  _make(term, more = {}) {
    const common = { host: this.host, getState: this.getState, onFocus: (panel) => this._activate(panel), onClose: (a) => this._closed(p, a), onSwitch: (a, v) => this.switchView(a, v) };
    const p = term === "mod"
      ? new ModPanel({ ...common, request: this.request, win: this.win, motion: () => this.motion(), onPage: () => this.pageFocus() })
      : term === "secretary"
      ? new SecretaryPanel({ ...common, request: this.request, connected: this.connected, markdown: this.markdown, win: this.win, drafts: this.drafts, memo: this.standup, onSpaces: () => this.onSpaces?.(), ...more })
      : term
      ? new TerminalDrawer({ ...common, term: this.term, request: this.request, connected: this.connected, onActive: (a) => this.onTermActive?.(a), onResize: () => this._layout(), storage: this.storage, ...more })
      : new ConversationPanel({ ...common, request: this.request, connected: this.connected, markdown: this.markdown, drafts: this.drafts, localLabel: this.localLabel, onGroup: this.onGroup, onLeft: (name) => this.onLeft?.(name), ...more });
    // a click anywhere on a strip (its name, its icon) opens it with the focus in it; the secretary's glowing for a list or
    // a report opens on that tab
    p.root.addEventListener("click", () => {
      if (!this.panels.includes(p) || !p.root.classList.contains("folded")) return;
      if (p === this.pinned) { const news = secretaryNews(this.getState()); this.openSecretary(news && news !== "ask" ? "standup" : undefined); return; }
      this._activate(p); this._layout(); p.focusMain?.();
    });
    return p;
  }
  /**
   * Cmd+← / Cmd+→: make the drawer to the left / right of the active one active (wrapping round), unfold it if it
   * is a strip, and focus it (its composer, or its terminal). Skip explicitly folded strips without reminders.
   * With no drawer focused, → enters the leftmost eligible drawer and ←
   * the rightmost. The secretary's panel is no stop on the way; from it both go to the drawer next to it.
   * → true when there was a drawer to go to.
   */
  cycle(dir) {
    const eligible = this.panels.filter((p) => p !== this.pinned && (!this.shut.has(p) || hasReminder(p)));
    if (!eligible.length) return false;
    const i = this.hasFocus ? eligible.indexOf(this.active) : -1;
    if (i >= 0 && eligible.length === 1) return false;
    const p = i < 0 ? (dir < 0 && !(this.pinned && this.hasFocus && this.active === this.pinned) ? eligible.at(-1) : eligible[0])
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
    if (this.pinned && (p === this.pinned || this.panels[j] === this.pinned)) return false;   // not of the group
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
   * right when it was the leftmost open one). Folding the last open one takes the focus out of the drawers. The secretary's
   * takes over only when no other is open. Folded itself it stays where it is; an agent's drawer takes over if one is open, or opens in the room it leaves.
   * → true when there was an open drawer to fold.
   */
  fold() {
    const p = this.active, isOpen = (x) => !this.shut.has(x);
    if (!p || !isOpen(p)) return false;
    this.shut.add(p);
    const i = this.panels.indexOf(p);
    const left = this.panels.slice(0, i).filter((x) => x !== this.pinned).reverse(), right = this.panels.slice(i + 1);
    const next = p === this.pinned ? right.find((x) => isOpen(x) && !x.root.classList.contains("folded")) ?? this.order.find(isOpen)
      : left.find(isOpen) ?? right.find(isOpen) ?? (this.pinned && isOpen(this.pinned) ? this.pinned : undefined);
    this.panels.splice(i, 1);
    this.panels.push(p);
    if (next) this._activate(next);
    else if (this.hasFocus) this._blur();
    this._layout();
    next?.focusMain?.();
    return true;
  }
  /** Close one person's drawer, or the active one. */
  close(address = this.address) { this._find(address)?.close(); }
  closeAll() { for (const p of [...this.panels]) p.close(); }
  /** Each drawer follows the world; one may close as it does (a mod gone), so a copy is walked and the closed skipped. */
  update() {
    const st = this.getState(), person = secretaryPerson(st), sec = this.pinned;
    if (person) this.secretaryWas.add(person.address);
    if (sec && Array.isArray(st?.people)) {   // a world is there
      if (!secretaryOn(st)) sec.close();
      else if (sec instanceof TerminalDrawer && sec.address !== person?.address) this._secretaryGone(sec);
    }
    for (const p of [...this.panels]) if (this.panels.includes(p)) p.update();
    const group = this.panels.filter((p) => p !== this.pinned), firstPlainStrip = group.findIndex((p) => this.shut.has(p) && !hasReminder(p));
    if (firstPlainStrip >= 0 && group.slice(firstPlainStrip + 1).some((p) => this.shut.has(p) && hasReminder(p))) this._layout();
  }
  /** The chat history setting changed: the open chats read their posts again (closed agents read them when opened). */
  refreshPosts() { for (const p of this.panels) p.refreshPosts?.(); }
  reconnected() { for (const p of this.panels) p.reconnected(); if (this.front && this.front !== this.pinned) this.front.reconnected(); }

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
    if (this.pinned === p) {   // both sides go
      this.front?.destroy(); this.front?.root.remove();
      this.pinned = this.front = null;
    }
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
  /** Open / fold and place every drawer; when even the strips don't fit, the least recently used close (not the secretary's). */
  _layout() {
    let plan = planLayout(this.panels, this.order.filter((p) => !this.shut.has(p)), innerWidth, undefined, this._minLeftFree, this.pinned);
    const group = this.order.filter((p) => p !== this.pinned);
    while (!plan.fits && group.length > 1) {
      const old = group[group.length - 1];
      old.close();                                   // → _closed → _layout again
      return;
    }
    this.panels = plan.panels;
    for (const p of this.panels) {
      const w = plan.widths.get(p);
      p.root.classList.toggle("folded", w === STRIP_W);
      p.root.style.width = `${w}px`;
      if (p === this.pinned) p.root.style.left = `${plan.lefts.get(p)}px`; else p.root.style.right = `${plan.rights.get(p)}px`;
      p.layoutChanged?.();
    }
    // for what else stands at the window's left (toasts, the tour's card): the room the secretary's panel takes
    const style = this.host.ownerDocument.documentElement.style;
    if (this.pinned) style.setProperty("--left-panel", `${GAP + plan.widths.get(this.pinned)}px`); else style.removeProperty("--left-panel");
    for (const p of this.panels) if (p instanceof ModPanel) p.refreshVisible();   // after the folding decisions
    this.onOpen?.(this.panels.filter((p) => plan.widths.get(p) !== STRIP_W).map((p) => p.address));
  }
}
