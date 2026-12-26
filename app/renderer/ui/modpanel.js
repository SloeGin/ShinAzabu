// A mod's panel: a drawer like the conversation and terminal drawers (it folds, cycles and closes the same way) that
// hosts the mod's own page in <iframe sandbox="allow-scripts">, served from shinazabu-mod://<id>/panel/… with the mod's CSP.
// Each opening gets its own new iframe element: the main process refuses moving a frame to another mod.
// Messages: the page → office `parent.postMessage({ type: "shinazabu", msg }, "*")`, taken only from this iframe's window,
// capped in size and rate, then sent on as mod_panel_send; the backend's mod_panel broadcasts come back through
// deliver(msg) as `{ type: "shinazabu", msg }` (target "*": a sandboxed page has an opaque origin). On every load and every
// reopening with an entry the page gets `{ type: "shinazabu-open", entryId, lang, theme, face, faces }`.
// Faces (mod.json `faces`, world mods[].faces): the office turns the drawer over between them, a paper card like the
// agent drawers' chat ⇄ terminal turn: edge-on, then `{ type: "shinazabu-face", face, index }` to the page and
// mod_panel_face to the backend, then back in. The page may ask with `{ type: "shinazabu-face", face }` (counted in the
// panel's rate). Each opening shows the first face; a request until the opening has ended (the iframe's load, and at
// least OPENING_MS after the open) switches without a turn. A request during a turn waits for its end (the last wins).
// Visible (`visible`, refreshVisible()): the panel is open, not folded, and the window is shown and focused. Each change
// (not an equal value again) goes to the page as `{ type: "shinazabu-visible", visible }` and to the backend as
// mod_panel_visible; closing sends false first when it was true. The window's signal comes from visibilitychange and the
// window's focus / blur (recomputed on a 0 ms timeout: focus moving into the panel's own iframe still counts).
// Keys (askKey): while the page has the keyboard focus main catches Cmd+← / Cmd+→ (Alt off the Mac), the same with
// Shift, and Esc, and the office asks the page first: `{ type: "shinazabu-key", key, shift, seq }`; the page answers `{ type: "shinazabu-key", seq,
// handled }` (counted in the panel's rate). Only the same seq and `handled: true` count; no answer within KEY_WAIT_MS
// (a page still loading, crashed, or ignoring it) is false, so the person is never trapped. The page taking the focus
// (window blur, then the iframe is the active element and the document still has the focus; not the window losing the
// OS focus) makes its drawer the active one and calls onPage(this, true).
// World text (the mod's name) goes into the DOM via textContent only.

import { t, lang as currentLang } from "../i18n.js";
import { turnIcon } from "./icons.js";

export const MAX_PANEL_MSG = 256 * 1024;   // bytes of JSON per message from the page; bigger ones are dropped
export const MAX_PANEL_RATE = 50;          // messages a second from one page; the rest of that second are dropped
export const KEY_WAIT_MS = 150;            // askKey: no answer from the page by then counts as "not handled"
export const OPENING_MS = 300;             // after an open, face requests switch without a turn (and until the page loaded)
const TURN_MS = 160;                       // each half of a turn: FLIP_MS in conversations.js (that module imports this one)
const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** Animate unless the person asked for less motion (no matchMedia, as in tests: the face changes at once). */
const motionOk = () => !!globalThis.matchMedia && !globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
const facesOf = (mod) => (Array.isArray(mod?.faces) && mod.faces.length >= 2 ? mod.faces.filter((f) => typeof f === "string") : []);
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export const isModAddress = (a) => typeof a === "string" && a.startsWith("mod:");
/** "mod:<id>" → the id, or null when it is not a mod address with a valid id. */
export const modIdOf = (a) => (isModAddress(a) && ID_RE.test(a.slice(4)) ? a.slice(4) : null);
/** The world's entry for a mod address (or null). */
export const modOf = (state, address) => { const id = modIdOf(address); return id ? (state?.mods ?? []).find((m) => m.id === id) ?? null : null; };
const cleanPath = (p) => typeof p === "string" && /^panel\/[^?#\\]+$/.test(p) && !p.split("/").some((s) => !s || s === "." || s === "..");
/** The panel page's URL from the manifest's `panel` path (world mods[].panel), or null: no panel, or one outside panel/ (not served). */
export const panelSrc = (mod) => (cleanPath(mod?.panel) ? `shinazabu-mod://${mod.id}/${mod.panel}` : null);
/** A mod that can show its panel: in the world, enabled, and with a panel page. */
export const modOpenable = (state, address) => { const m = modOf(state, address); return !!m?.enabled && panelSrc(m) != null; };
const warned = new Set();
/** A panel asked of a mod that has none (an inbox entry, its entry object, the radial): nothing opens, said once per mod. */
export function refuseNoPanel(address) {
  if (warned.has(address)) return;
  warned.add(address);
  console.warn(`${address}: this mod has no panel; nothing to open`);
}
const iconSrc = (mod) => (typeof mod.icon === "string" && mod.icon && !mod.icon.split("/").includes("..") ? `shinazabu-mod://${mod.id}/${mod.icon}` : "");
const systemTheme = () => (globalThis.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light");
const byteLen = (s) => (s.length * 3 <= MAX_PANEL_MSG ? s.length : new TextEncoder().encode(s).length);

export class ModPanel {
  constructor({ host, getState, request, onClose, onFocus = null, onPage = null, win = globalThis.window, theme = systemTheme, lang = currentLang, now = () => Date.now(), motion = motionOk, timers = { set: (f, ms) => setTimeout(f, ms), clear: (t) => clearTimeout(t) } }) {
    Object.assign(this, { getState, request, onClose, onFocus, onPage, win, theme, lang, now, motion, timers });
    this.address = null; this.id = null; this.iframe = null; this.entryId = undefined; this.loaded = false;
    this.faces = []; this.face = null;   // the mod's faces ([] without), the one showing
    this.openedAt = 0;
    this.turning = null;                 // { to, phase: "out" | "in", timer } while the drawer turns over
    this.pending = null;                 // a face asked for during a turn: turned to when it ends
    this.composing = false;
    this.rate = { start: 0, n: 0 };
    this.keySeq = 0; this.keyWaits = new Map();   // askKey: the questions waiting for their answers, seq → { done, timer }
    this._onMessage = (e) => this._message(e);
    // the focus moving into the page: the document keeps it (through the iframe); the window losing the OS focus with the
    // iframe still the active element is no page focus (main forgets it then; the window's focus re-sync tells it again)
    this._onBlur = () => setTimeout(() => {
      if (this.hasPageFocus && document.hasFocus?.()) { this.onFocus?.(this); this.onPage?.(this, true); }
    }, 0);
    this.seen = false;                   // the last visible value told to the page and the process
    this._onWin = () => setTimeout(() => this.refreshVisible(), 0);
    this._onVis = () => this.refreshVisible();
    this._build(host);
  }
  get isOpen() { return this.address != null; }
  /** The page (its iframe) has the keyboard focus. */
  get hasPageFocus() { return !!this.iframe && document.activeElement === this.iframe; }
  /** Open, not folded, and the window shown and focused (it need not be the active drawer). */
  get visible() {
    return this.isOpen && !this.root.hidden && !this.root.classList.contains("folded")
      && document.visibilityState === "visible" && !!document.hasFocus?.();
  }
  /** Tell the page and the process when `visible` changed since they were last told. */
  refreshVisible() { this._setSeen(this.visible); }
  _setSeen(v) {
    if (v === this.seen) return;
    this.seen = v;
    this._post({ type: "shinazabu-visible", visible: v });
    if (this.id) this._send("mod_panel_visible", { id: this.id, visible: v });
  }

  _build(host) {
    const root = this.root = mk("aside", "convo mod-drawer");
    root.hidden = true;
    root.setAttribute("role", "dialog");
    const head = mk("header", "convo-head");
    this.iconEl = mk("img", "mod-icon"); this.iconEl.alt = ""; this.iconEl.draggable = false;
    const who = mk("div", "convo-who");
    this.nameEl = mk("div", "convo-name");
    who.append(this.nameEl);
    this.closeBtn = mk("button", "convo-x", "×"); this.closeBtn.type = "button";
    this.closeBtn.title = t("关闭"); this.closeBtn.setAttribute("aria-label", t("关闭"));
    // the next face (a mod with faces only)
    const turnTitle = t("下一面");
    this.turnBtn = mk("button", "btn ghost convo-switch mod-turn"); this.turnBtn.type = "button"; this.turnBtn.hidden = true;
    this.turnBtn.title = turnTitle; this.turnBtn.setAttribute("aria-label", turnTitle);
    this.turnBtn.append(turnIcon());
    head.append(this.iconEl, who, this.turnBtn, this.closeBtn);
    this.bodyEl = mk("div", "mod-body");
    root.append(head, this.bodyEl);
    host.append(root);
    this.closeBtn.addEventListener("click", (e) => { e.stopPropagation(); this.close(); });
    this.turnBtn.addEventListener("click", (e) => { e.stopPropagation(); this.turn(1); });
    root.addEventListener("animationend", (e) => { if (e.target === root) this._turnStep(); });
    root.addEventListener("pointerdown", () => this.onFocus?.(this));
    root.addEventListener("focusin", () => this.onFocus?.(this));
    // a click on the drawer's own parts (the title, the header's blank space) gives the page the focus, as a click in
    // a chat drawer gives its message box the focus; a button keeps its own click
    root.addEventListener("click", (e) => {
      if (e.target?.closest?.("a, button, input, textarea, select, label, [role=button]")) return;
      this.focusMain();
    });
  }

  /** Open mod:<id> (a new iframe), or, already open, tell the mod and its page about the entry picked (entryId). */
  open(address, { entryId } = {}) {
    const id = modIdOf(address);
    if (!id) return;
    if (address !== this.address) {
      const mod = modOf(this.getState(), address);
      const src = mod ? panelSrc(mod) : null;
      if (!src) { if (mod) refuseNoPanel(address); return; }
      if (this.address != null) this._teardown(true);
      this.address = address; this.id = id; this.entryId = entryId; this.loaded = false;
      this.rate = { start: 0, n: 0 };
      this.faces = facesOf(mod); this.face = this.faces[0] ?? null; this.openedAt = this.now();
      this.root.hidden = false;
      const f = this.iframe = mk("iframe", "mod-frame");
      f.setAttribute("sandbox", "allow-scripts");
      f.setAttribute("allow", "focus-without-user-activation *");   // it may move the cursor among its fields; an imported theme's frame may not (main.js)
      f.setAttribute("src", src);
      f.title = mod.name ?? id;
      f.addEventListener("load", () => { if (this.iframe !== f) return; this.loaded = true; this._postOpen(); if (this.seen) this._post({ type: "shinazabu-visible", visible: true }); });
      this.bodyEl.append(f);
      this.win?.addEventListener?.("message", this._onMessage);
      this.win?.addEventListener?.("blur", this._onBlur);
      this.win?.addEventListener?.("blur", this._onWin);
      this.win?.addEventListener?.("focus", this._onWin);
      document.addEventListener("visibilitychange", this._onVis);
      this._send("mod_panel_open", this._openArgs(entryId));
    } else if (entryId !== undefined) {
      this.entryId = entryId;
      this._send("mod_panel_open", this._openArgs(entryId));
      if (this.loaded) this._postOpen();
    }
    this.update();
    this.refreshVisible();
  }
  /** The header button / Cmd+↑: the next / previous face, wrapping. → false: not open, or fewer than 2 faces. */
  turn(dir) {
    const n = this.faces.length;
    if (!this.isOpen || n < 2) return false;
    const i = this.faces.indexOf(this._target());
    return this.setFace(this.faces[(((i + (dir < 0 ? -1 : 1)) % n) + n) % n]);
  }
  /**
   * Show `face`: turned over (animate, motion allowed and past the opening), else at once. During a turn it waits for
   * the turn's end, replacing any face that waited before. → false: not open, not one of the faces, or already the
   * face showing (or being turned to).
   */
  setFace(face, { animate = true } = {}) {
    if (!this.isOpen || !this.faces.includes(face)) return false;
    if (this.turning) {
      if (face === this.turning.to) { const waited = this.pending != null; this.pending = null; return waited; }
      this.pending = face;
      return true;
    }
    if (face === this.face) return false;
    const opening = !this.loaded || this.now() < this.openedAt + OPENING_MS;
    if (!animate || opening || !this.motion()) { this._show(face); return true; }
    this._turnTo(face);
    return true;
  }
  /** A mod_panel broadcast for this mod: on to its page. */
  deliver(msg) { this._post({ type: "shinazabu", msg }); }
  /**
   * Main caught key ("ArrowLeft" | "ArrowRight" | "Escape"; shift: an arrow with Shift) while the page had the focus:
   * does the page use it? → a Promise of true only when the page answered `handled: true` to this question within
   * KEY_WAIT_MS; false at once when the page has not loaded. Each press is its own question (its own seq), answered on its own.
   */
  askKey(key, shift = false) {
    if (!this.iframe || !this.loaded) return Promise.resolve(false);
    const seq = ++this.keySeq;
    return new Promise((resolve) => {
      this.keyWaits.set(seq, { done: resolve, timer: this.timers.set(() => this._endKey(seq, false), KEY_WAIT_MS) });
      this._post({ type: "shinazabu-key", key, shift: !!shift, seq });
    });
  }
  _endKey(seq, handled) {
    const w = this.keyWaits.get(seq);
    if (!w) return;
    this.keyWaits.delete(seq);
    this.timers.clear(w.timer);
    w.done(handled);
  }
  /** Focus the page (Cmd+← / → between drawers). */
  focusMain() { this.iframe?.focus?.(); }
  close() {
    const address = this.address;
    if (address == null) return;
    this._teardown(true);
    this.address = null; this.id = null;
    this.root.hidden = true;
    this.onClose?.(address);
  }
  /** The world changed: a mod gone or disabled closes its panel; its name and icon follow the world. */
  update() {
    if (this.address == null) return;
    const mod = modOf(this.getState(), this.address);
    if (!mod?.enabled || !panelSrc(mod)) { this.close(); return; }
    this.hasReminder = mod.unread > 0 || (mod.entries?.length ?? 0) > 0;
    const name = mod.name || mod.id;
    if (this.nameEl.textContent !== name) { this.nameEl.textContent = name; this.root.setAttribute("aria-label", name); }
    const src = iconSrc(mod);
    if (this.iconEl.getAttribute("src") !== src) { if (src) this.iconEl.setAttribute("src", src); else this.iconEl.removeAttribute("src"); }
    this.iconEl.hidden = !src;
    const faces = facesOf(mod);
    if (faces.join("\n") !== this.faces.join("\n")) {
      this.faces = faces;
      if (!faces.includes(this.face)) { this._stopTurn(); this.face = faces[0] ?? null; }
    }
    this.turnBtn.hidden = this.faces.length < 2;
  }
  /** The backend connection came back: tell the mod (perhaps restarted with it) that its panel is open. */
  reconnected() {
    if (!this.id) return;
    this._send("mod_panel_open", this._openArgs(undefined));
    this.seen = this.visible;   // told again whatever was sent before: a send lost while disconnected is made good
    this._send("mod_panel_visible", { id: this.id, visible: this.seen });
  }

  _openArgs(entryId) {
    return { id: this.id, ...(entryId === undefined ? {} : { entryId }), ...(this.face == null ? {} : { face: this.face }) };
  }
  _target() { return this.pending ?? this.turning?.to ?? this.face; }
  /** The face changes: the page and the mod's process hear it. */
  _show(face) {
    const index = this.faces.indexOf(face);
    this.face = face;
    this._post({ type: "shinazabu-face", face, index });
    this._send("mod_panel_face", { id: this.id, face, index });
  }
  _turnTo(face) {
    const cl = this.root.classList;
    cl.remove("turn-in"); cl.add("turn-out");
    this.turning = { to: face, phase: "out", timer: null };
    this._turnTimer();
  }
  // no animationend (a hidden window, styles not loaded): the turn goes on all the same
  _turnTimer() {
    clearTimeout(this.turning.timer);
    const tr = this.turning;
    tr.timer = setTimeout(() => { if (this.turning === tr) this._turnStep(); }, TURN_MS + 120);
  }
  /** One half of the turn has ended: edge-on → the new face, turning in; turned in → done (or the face that waited). */
  _turnStep() {
    const tr = this.turning;
    if (!tr) return;
    if (tr.phase === "out") {
      tr.phase = "in";
      this._show(tr.to);
      this.root.classList.replace("turn-out", "turn-in");   // kept after the turn: the drawer's entrance must not start over
      this._turnTimer();
      return;
    }
    clearTimeout(tr.timer);
    this.turning = null;
    const next = this.pending;
    this.pending = null;
    if (next != null && next !== this.face && this.isOpen) this._turnTo(next);
  }
  _stopTurn() {
    if (this.turning) clearTimeout(this.turning.timer);
    this.turning = null; this.pending = null;
    this.root.classList.remove("turn-out", "turn-in");
  }

  _teardown(tell) {
    this._setSeen(false);
    if (tell && this.id) this._send("mod_panel_close", { id: this.id });
    this.win?.removeEventListener?.("message", this._onMessage);
    this.win?.removeEventListener?.("blur", this._onBlur);
    this.win?.removeEventListener?.("blur", this._onWin);
    this.win?.removeEventListener?.("focus", this._onWin);
    document.removeEventListener("visibilitychange", this._onVis);
    this._stopTurn();
    for (const seq of [...this.keyWaits.keys()]) this._endKey(seq, false);
    this.iframe?.remove();
    this.iframe = null; this.loaded = false;
  }
  _postOpen() {
    this._post({ type: "shinazabu-open", entryId: this.entryId ?? null, lang: this.lang(), theme: this.theme() === "dark" ? "dark" : "light", face: this.face, faces: [...this.faces] });
  }
  _post(data) { try { this.iframe?.contentWindow?.postMessage(data, "*"); } catch { /* the frame is going away */ } }
  _send(op, args) { try { Promise.resolve(this.request?.(op, args)).catch(() => {}); } catch { /* not connected */ } }
  _message(e) {
    const f = this.iframe;
    if (!f || !this.id || e.source == null || e.source !== f.contentWindow) return;
    const d = e.data;
    if (!d || typeof d !== "object") return;
    if (d.type === "shinazabu-key") {
      if (this._rateOk()) this._endKey(d.seq, d.handled === true);
      return;
    }
    if (d.type === "shinazabu-face") {
      if (typeof d.face === "string" && this._rateOk()) this.setFace(d.face);
      return;
    }
    if (d.type !== "shinazabu" || !("msg" in d)) return;
    let s;
    try { s = JSON.stringify(d.msg); } catch { return; }
    if (s === undefined || byteLen(s) > MAX_PANEL_MSG) return;
    if (!this._rateOk()) return;
    this._send("mod_panel_send", { id: this.id, msg: d.msg });
  }
  /** One more message from the page this second: → false over MAX_PANEL_RATE (dropped). */
  _rateOk() {
    const now = this.now();
    if (now - this.rate.start >= 1000) this.rate = { start: now, n: 0 };
    return ++this.rate.n <= MAX_PANEL_RATE;
  }
}
