// The permission ask as a box with its answers, in an agent's chat and on the front of the secretary's panel.
// The logic (which buttons there may be, what a click may send) is in approval.js.

import { askFor, approvalView, approveRequest, reasonText, transportText, toldText, toldLostText } from "./approval.js";
import { ToldAsk } from "./told-ask.js";
import { mk, btn } from "./dialog.js";
import { place } from "../source.js";
import { t } from "../i18n.js";

const fresh = () => ({ busy: false, answeredAskId: null, note: null, entryKey: null });

export class ApprovalBox {
  /** onTerminal(): show this agent's terminal; redraw(): the panel's update(), which calls this one's. */
  constructor({ getState, request, connected, onTerminal, redraw, now = Date.now }) {
    Object.assign(this, { getState, request, connected, onTerminal, redraw, now });
    this.told = null;
    this.address = null; this.local = fresh(); this.sig = null;
    this.el = mk("section", "convo-approval");
    this.el.hidden = true;
  }
  /** Whose asks it shows from now on (null: nobody's). */
  open(address) { this.address = address; this.local = fresh(); this.sig = null; this._drop(); }
  _drop() { this.told?.close(); this.told = null; }
  /** Who has to answer before the agent can take a message, and where: "here", "remote", "terminal" or null. A plan is answered by a message. */
  get waitsFor() {
    const { mode } = approvalView(askFor(this.getState()?.inbox, this.address), this.local);
    return mode === "remote" || mode === "terminal" ? mode : ["told", "ask", "answered"].includes(mode) ? "here" : null;
  }
  /** The backend is back. A "connection lost" note stays: the person still has to check. */
  reconnected() { this.local.busy = false; this.local.answeredAskId = null; this.sig = null; }

  /** Call on every world change; redrawn only when something on it changed. */
  update() {
    const a = this.local, entry = askFor(this.getState()?.inbox, this.address);
    const ek = entry ? `${entry.since}|${entry.askId ?? "?"}` : null;
    if (ek !== a.entryKey) { this.el.scrollTop = 0; a.entryKey = ek; if (a.note && !a.keepNote && !a.unsure) a.note = null; a.keepNote = false; } // an "unsure" note stays until the next answer or reopen
    const v = approvalView(entry, a);
    this.place = place(this.getState());
    if (v.mode === "told" || v.mode === "remote" || v.mode === "terminal") return this._told(entry, v);
    this._drop();
    // connected() is part of the signature: buttons drawn disabled while offline come back after a reconnect
    const sig = JSON.stringify([v.mode, v.askId, v.question, v.buttons, v.busy, v.note, !!a.unsure, !!this.connected()]);
    if (sig === this.sig) return;
    this.sig = sig;
    const el = this.el;
    el.hidden = v.mode === "none" && !v.note;
    el.className = `convo-approval ${v.mode}`;
    const frag = document.createDocumentFragment();
    if (v.mode === "ask" || v.mode === "answered") {
      frag.append(mk("div", "ap-title", entry.ask?.kind === "question" ? t("有问题要问你") : t("请求权限")));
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
    } else if (v.mode === "plan") {
      frag.append(mk("div", "ap-title", t("计划等你批准")));
      frag.append(mk("div", "ap-hint", t("在下面回复「开始」就照计划做，或者写下要改的地方。也可以在终端里按 Start。")));
      const open = btn("btn ap-to-term", this.place.go);
      open.addEventListener("click", () => this.onTerminal());
      frag.append(open);
    } else if (v.mode === "unreadable") {
      frag.append(mk("div", "ap-title", this.place.waits));
      frag.append(mk("div", "ap-hint", this.place.unread));
      if (v.question) frag.append(mk("pre", "ap-question", v.question));
      const open = btn("btn primary ap-to-term", this.place.go);
      open.addEventListener("click", () => this.onTerminal());
      frag.append(open);
    }
    if (v.note) frag.append(mk("div", "ap-note", v.note));
    if (v.note && a.unsure && v.mode !== "unreadable" && v.mode !== "plan") { // the key may have been pressed: offer the terminal to check
      const open = btn("btn primary ap-check", this.place.go);
      open.addEventListener("click", () => this.onTerminal());
      frag.append(open);
    }
    el.replaceChildren(frag);
  }

  /** The same element as long as the ask is the same: what was typed stays, and the pointer's target does not jump. */
  _told(entry, v) {
    const { ask } = entry, a = this.local, key = `${ask.id}|${v.mode}`;
    if (this.told?.key !== key) {
      this._drop();
      const send = (op, args, after) => this._send(op, { address: this.address, ...args }, after);
      this.told = new ToldAsk({ ask, place: this.place, remote: v.mode === "remote", terminal: v.mode === "terminal", now: this.now, on: {
        answer: (answer) => send("ask_answer", { id: ask.id, answer }, (r) => { if (r?.ok) a.answeredAskId = ask.id; else { a.note = toldText(r?.reason, this.place); a.keepNote = true; } }),
        release: () => { send("ask_release", { id: ask.id }); this.onTerminal(); },
        here: () => send("ask_here", {}), terminal: () => this.onTerminal(),
      } });
      this.told.key = key;
      this.told.note = mk("div", "ap-note");
      this.el.hidden = false;
      this.el.className = `convo-approval ${v.mode}`;
      this.el.replaceChildren(this.told.el, this.told.note);
      this.sig = null;
    }
    this.told.note.textContent = v.note ?? ""; this.told.note.hidden = !v.note;
    this.told.set({ off: v.busy || !this.connected(), waiting: entry.waiting ?? 1 });
  }
  async _send(op, args, after = () => {}) {
    const a = this.local;
    if (a.busy) return;
    a.busy = true; a.note = null; a.unsure = false; this.redraw();
    try { const r = await this.request(op, args); after(r); } catch (e) { a.note = toldLostText(e, this.place); a.unsure = true; a.keepNote = true; } finally {
      a.busy = false;
      if (this.local === a) { this.sig = null; this.redraw(); }
    }
  }

  async _answer(want, shownAskId) {
    const a = this.local, address = this.address;
    if (a.busy) return;
    const current = askFor(this.getState().inbox, address);
    const req = approveRequest(address, want, shownAskId, current);
    if (req.refuse) { a.note = reasonText(req.refuse); a.unsure = false; a.keepNote = true; this.sig = null; this.redraw(); return; }
    a.busy = true; a.note = null; a.unsure = false; this.sig = null; this.redraw();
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
      if (this.address === address) { a.busy = false; this.sig = null; this.redraw(); }
    }
  }
}
