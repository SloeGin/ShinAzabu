// F7 · Shared pieces for the forms (new space, hire, settings, new floor): a centred paper card over a dim scrim, Esc / × / a click
// on the scrim close it (or, with drop, a panel hanging under a top bar like the space list: no scrim, the scene stays live;
// app.js closes it on a click elsewhere), one request at a time (double submit is ignored), progress and backend errors inline.
// Enter submits from a one-line field and Cmd/Ctrl+Enter from a textarea, never while an input method is composing.
// All text is set with textContent (names and folders come from the world or the backend).

import { escCloses } from "./keys.js";
import { t } from "../i18n.js";

export const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
export const btn = (cls, text, title) => { const b = mk("button", cls, text); b.type = "button"; if (title) b.title = title; return b; };

/** A rejected request (connection closed, timeout, also between the backend and herdr) may still have reached the backend: never claim it did nothing. */
export const isTransport = (err) => /^(closed|connection closed|core connection lost|not connected|timeout: |(?:terminal|machine|doc)\.\w+ timed out)/.test(String(err?.message ?? err ?? ""));

/** A labelled field row: { row, label }. */
export function field(labelText, control, hint) {
  const row = mk("label", "dlg-field");
  const label = mk("span", "dlg-label", labelText);
  row.append(label, control);
  if (hint) row.append(mk("span", "dlg-hint", hint));
  return { row, label };
}

/** A thing that is on or off by itself, in one line: its name, how it is now, and what can be done. tone: "" | "ok" | "warn" | "err". */
export function stateRow(name, state, tone, buttons) {
  const row = mk("div", "set-row"), words = mk("div", "set-words"), now = mk("span", `set-state ${tone}`.trim(), state), bar = mk("div", "set-buttons");
  now.setAttribute("role", "status");
  words.append(mk("span", "set-name", name), now); bar.append(...buttons); row.append(words, bar);
  return row;
}

/** An option in one line: its name (and a few words under it), and the control at the right. A checkbox is drawn as a switch, and the whole line presses it. */
export function optionRow(name, control, words = null) {
  const own = control.type === "checkbox", row = mk(own ? "label" : "div", "set-row"), text = mk("div", "set-words");
  if (own) control.classList.add("set-switch");
  text.append(mk("span", "set-name", name)); if (words) text.append(typeof words === "string" ? mk("span", "set-state", words) : words);
  row.append(text, control);
  return row;
}

/** A segmented choice (radio-like buttons). onChange(value). -> { el, value, set(v), buttons } */
export function segmented(choices, value, onChange) {
  const el = mk("div", "dlg-seg");
  el.setAttribute("role", "radiogroup");
  const s = { el, value, buttons: new Map() };
  s.set = (v) => {
    s.value = v;
    for (const [k, b] of s.buttons) { b.classList.toggle("on", k === v); b.setAttribute("aria-checked", String(k === v)); }
  };
  for (const c of choices) {
    const b = btn("dlg-seg-btn", c.label, c.title);
    b.setAttribute("role", "radio");
    b.dataset.value = c.value;
    b.addEventListener("click", () => { if (b.disabled) return; s.set(c.value); onChange?.(c.value); });
    s.buttons.set(c.value, b);
    el.append(b);
  }
  s.set(value);
  return s;
}

export class Dialog {
  /**
   * host: element the scrim is added to; request(op, args): Promise; connected(): bool.
   * Subclasses fill this.body, implement collect() -> { error } | { op, args, progress }, and may override
   * done(value), failed(err), escape() (true = handled, e.g. a suggestion list closed first).
   * drop: "left" (under the dock, top left) | "center" (under the floor tabs) shows it as a drop-down panel instead.
   */
  constructor({ host, request, connected = () => true, title, cls = "", submitText = t("确定"), drop = null }) {
    Object.assign(this, { request, connected, drop });
    this.busy = false;
    this.composing = false;
    const root = this.root = mk("div", drop ? `dlg-scrim dlg-drop dlg-drop-${drop}` : "dlg-scrim");
    root.hidden = true;
    const card = this.card = mk("section", `dlg ${cls}`.trim());
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", drop ? "false" : "true");
    const head = mk("header", "dlg-head");
    this.titleEl = mk("div", "dlg-title", title);
    this.subEl = mk("div", "dlg-sub");
    const titles = mk("div", "dlg-titles");
    titles.append(this.titleEl, this.subEl);
    this.closeBtn = btn("convo-x dlg-x", "×", t("关闭 (Esc)"));
    this.closeBtn.setAttribute("aria-label", t("关闭"));
    head.append(titles, this.closeBtn);
    this.body = mk("div", "dlg-body");
    this.noteEl = mk("div", "dlg-note");
    this.noteEl.setAttribute("role", "status");
    const foot = mk("footer", "dlg-foot");
    this.cancelBtn = btn("btn ghost", t("取消"));
    this.submitBtn = btn("btn primary dlg-submit", submitText);
    this.submitText = submitText;
    foot.append(this.noteEl, this.cancelBtn, this.submitBtn);
    card.append(head, this.body, foot);
    root.append(card);
    host.append(root);

    this.closeBtn.addEventListener("click", () => this.close());
    this.cancelBtn.addEventListener("click", () => this.close());
    this.submitBtn.addEventListener("click", () => this.submit());
    root.addEventListener("pointerdown", (e) => { if (!drop && e.target === root) this.close(); });
    card.addEventListener("compositionstart", () => { this.composing = true; });
    card.addEventListener("compositionend", () => { this.composing = false; });
    card.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || this.composing || e.isComposing || e.keyCode === 229) return;
      const t = e.target;
      if (t?.tagName === "TEXTAREA" ? (e.metaKey || e.ctrlKey) : (t?.tagName === "INPUT" && t.type !== "checkbox" && !e.shiftKey)) {
        if (this.enter?.(e)) { e.preventDefault(); return; } // e.g. accept a highlighted folder suggestion
        e.preventDefault();
        this.submit();
      }
    });
  }
  get isOpen() { return !this.root.hidden; }

  show() {
    this.root.hidden = false;
    this.update();
  }
  close() {
    if (!this.isOpen) return;
    this.root.hidden = true;
    this.composing = false;
    this.closed?.();
  }
  /** Global Esc (app.js): true when this dialog used the key. Never while an input method is composing. */
  handleKey(e) {
    if (!this.isOpen || e.key !== "Escape") return false;
    if (!escCloses(e, this.composing)) return true; // Esc cancels the IME candidate first; keep the form
    if (this.escape?.()) return true;
    this.close();
    return true;
  }

  note(text, kind = "") { this.noteEl.textContent = text ?? ""; this.noteEl.className = `dlg-note ${kind}`.trim(); }

  /** Redraw the parts that depend on the world / connection (called on world changes and status changes). */
  update() {
    const online = this.connected();
    this.submitBtn.disabled = this.busy || !online || !!this.blocked?.();
    this.submitBtn.textContent = this.busy ? this.busyText ?? t("请稍候…") : this.submitText;
    this.card.classList.toggle("busy", this.busy);
    // a standing warning (offline backend, the space is gone, …) replaces an older warning; errors stay until the next try
    const w = !online ? t("后台没有连上，等它重新连上再提交。") : this.warning?.() ?? null;
    const isWarn = this.noteEl.classList.contains("warn");
    if (!this.busy && w && (isWarn || !this.noteEl.textContent)) this.note(w, "warn");
    else if (!w && isWarn) this.note("");
  }

  /** The backend came back (restart): the form stays open with what was typed; a lost request already left its note. */
  reconnected() { if (this.isOpen) this.update(); }

  /** Run the form's request once. A second submit while one is in flight is ignored. */
  async submit() {
    if (this.busy || !this.isOpen) return false;
    if (!this.connected()) { this.update(); return false; }
    this.busy = true;
    this.busyText = null;
    this.note("");
    this.update();
    try {
      const plan = await this.collect();
      if (plan.error) { this.note(plan.error, "err"); return false; }
      this.busyText = plan.progress ?? null;
      this.note(plan.progress ?? "", "");
      this.update();
      const value = await this.request(plan.op, plan.args);
      this.busy = false;
      this.note("");
      this.done?.(value, plan);
      return true;
    } catch (err) {
      this.busy = false;
      this.failed ? this.failed(err) : this.note(String(err?.message ?? err), "err");
      return false;
    } finally {
      this.busy = false;
      this.busyText = null;
      this.update();
    }
  }
}
