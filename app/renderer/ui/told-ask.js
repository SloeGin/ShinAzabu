// An ask the agent itself has told (hub/src/ask.d.ts): all of it as text, and its answers. It is built once and kept
// while the ask is open, so that what is typed or picked stays; its buttons are dead for a moment after it appears or
// moves, because a click meant for something else would answer it.
import { mk, btn } from "./dialog.js";
import { keyAction } from "./keys.js";
import { place as herdr } from "../source.js";
import { t } from "../i18n.js";

const SETTLE_MS = 500, POLL_MS = 100, LIMIT_MS = 600_000, MAX_NOTE = 10_000;   // LIMIT: an ask that ends later has no real limit
const RULE = () => ({ rule: t("以后不再问："), folder: t("可以改动这个文件夹："), mode: t("权限模式改为：") });
const LABEL = () => ({ command: t("命令"), file: t("文件"), change: t("改动") });
let count = 0;
/** Enter in a field presses the button that sends it, by the message box's rule (keys.js). button(): it, once there. */
function enterPresses(field, button) {
  let composing = false;
  field.addEventListener("compositionstart", () => { composing = true; });
  field.addEventListener("compositionend", () => { composing = false; });
  field.addEventListener("keydown", (e) => { if (keyAction(e, composing) === "send") { e.preventDefault(); button()?.click(); } });
}

export class ToldAsk {
  /** remote: somebody else is asked; terminal: the question stands in the terminal now. on: { answer(answer), release(), here(), terminal() }. */
  constructor({ ask, place = herdr(null), remote = false, terminal = false, now = Date.now, on }) {
    const away = remote || terminal;   // only shown here
    Object.assign(this, { ask, place, away, now, on });
    this.off = false; this.since = now(); this.at = null; this.runs = [];
    this.el = mk("div", "ap-told");
    this.title = mk("div", "ap-title", remote ? t("正在等 Remote 回答") : terminal ? place.stands : ask.kind === "question" ? t("有问题要问你") : t("请求权限"));
    this.left = mk("span", "ap-left");
    this.behind = mk("div", "ap-hint ap-behind");
    this.title.append(this.left);
    this.el.append(this.title);
    if (terminal) this.el.append(mk("div", "ap-hint", place.there));
    if (ask.kind === "question") this.#questions(); else this.#approval();
    const foot = mk("div", "ap-foot");
    if (remote) foot.append(this.#link(t("改在这里回答"), () => on.here()));
    if (terminal) { const go = btn("btn primary ap-to-term", place.go); go.addEventListener("click", () => on.terminal()); foot.append(go); }
    else if (remote) foot.append(this.#link(place.go, () => on.terminal()));
    else foot.append(this.#link(ask.later ? t("不选，直接发消息") : ask.kind === "question" ? place.give : place.answer, () => on.release()));
    this.el.append(this.behind, foot);
    this.timer = setInterval(() => this.tick(), POLL_MS); this.timer?.unref?.();
    this.tick();
  }
  close() { clearInterval(this.timer); }

  /** off: an answer is on its way, or there is no backend; waiting: how many of this person's asks are open. */
  set({ off, waiting }) {
    this.off = off;
    this.behind.textContent = waiting > 1 ? t("后面还有 {n} 个请求", { n: waiting - 1 }) : "";
    this.behind.hidden = waiting <= 1;
    this.tick();
  }
  tick() {
    const { top, left } = this.el.getBoundingClientRect(), at = `${Math.round(top)},${Math.round(left)}`;
    if (this.at !== null && this.at !== at) this.since = this.now();
    this.at = at;
    const s = Math.max(0, Math.ceil((this.ask.until - this.now()) / 1000));
    this.left.textContent = this.away || s * 1000 > LIMIT_MS ? "" : t("还剩 {time}", { time: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` });
    for (const r of this.runs) {
      const below = r.box.scrollHeight - r.box.clientHeight;
      if (below > 4 && r.box.scrollTop >= below - 4) r.read = true;
      r.more.hidden = r.read || below <= 4; r.more.textContent = r.more.hidden ? "" : this.away || this.ask.cut ? t("下面还有内容") : t("下面还有内容，滚到底看完才能允许");
    }
    this.el.classList.toggle("settling", this.settling);
    for (const b of this.el.querySelectorAll("button.ap-act")) b.disabled = this.off || !!b.missing?.();
  }
  get unread() { return this.runs.some((r) => !r.more.hidden); }
  get settling() { return this.now() - this.since < SETTLE_MS; }

  /** A button that answers. missing(): something is not filled in yet. */
  #act(cls, text, fn, missing) {
    const b = btn(`btn ap-btn ap-act ${cls}`, text);
    b.missing = missing;
    b.addEventListener("click", () => { this.tick(); if (!this.settling && !b.disabled) fn(); });
    return b;
  }
  #link(text, fn) { const b = btn("ap-link", text); b.addEventListener("click", () => { if (!this.off) fn(); }); return b; }

  #approval() {
    const { ask } = this;
    for (const r of ask.runs) { const part = mk("div", "ap-run"), box = mk("pre", "ap-question", r.text), more = mk("div", "ap-hint ap-below"); box.tabIndex = 0; box.addEventListener("scroll", () => this.tick());
      part.append(mk("div", "ap-label", LABEL()[r.label] ?? r.label), box, more); this.el.append(part); this.runs.push({ box, more, read: false }); }
    if (ask.says) { const p = mk("div", "ap-says"); p.append(mk("span", "ap-label", t("它说：")), mk("span", null, ask.says)); this.el.append(p); }
    for (const m of ask.more) { const p = mk("div", "ap-more"); p.append(mk("span", "ap-label", `${m.name}: `), mk("span", null, m.value)); this.el.append(p); }
    if (ask.cut) this.el.append(mk("div", "ap-hint ap-cut", this.place.cutApproval));
    if (this.away) return;
    const row = mk("div", "ap-buttons"), extra = mk("div", "ap-extra");
    const has = (c) => ask.choices.includes(c) && !(ask.cut && c.startsWith("allow"));
    const show = (...parts) => { extra.replaceChildren(...parts); this.since = this.now(); this.tick(); };
    if (has("allow")) row.append(this.#act("yes", t("允许"), () => this.on.answer({ choice: "allow" }), () => this.unread));
    if (has("allow_session")) row.append(this.#act("", t("本次会话都允许…"), () => {
      const list = mk("ul", "ap-rules");
      for (const r of ask.rules) { const li = mk("li"); li.append(mk("span", "ap-label", RULE()[r.kind] ?? ""), mk("code", null, r.text)); list.append(li); }
      show(mk("div", "ap-hint", t("在这次会话结束前：")), list, this.#act("yes", t("就这样允许"), () => this.on.answer({ choice: "allow_session" }), () => this.unread));
    }, () => this.unread));
    if (has("deny")) row.append(this.#act("no", t("拒绝"), () => this.on.answer({ choice: "deny" })));
    if (has("deny_stop")) row.append(this.#act("no", t("拒绝并停下"), () => this.on.answer({ choice: "deny_stop" })));
    if (has("deny_note")) row.append(this.#act("no", t("拒绝并附上理由…"), () => {
      const text = mk("textarea", "ap-text"); text.rows = 1; text.maxLength = MAX_NOTE; text.placeholder = t("告诉它该怎么做");
      text.addEventListener("input", () => this.tick());
      const send = this.#act("no", t("发出"), () => this.on.answer({ choice: "deny_note", note: text.value.trim() }), () => !text.value.trim());
      enterPresses(text, () => send);
      show(text, send);
      text.focus();
    }));
    this.el.append(row, extra);
  }

  #questions() {
    const given = this.ask.questions.map((q) => {
      const part = mk("fieldset", "ap-q"), name = `ap-q${++count}`, picks = [];
      part.disabled = this.away;
      part.append(mk("legend", "ap-label", q.header), mk("div", "ap-asks", q.question));
      /** @type {HTMLInputElement | null} */ let own = null;
      for (const o of q.options) {
        const row = mk("label", "ap-option"), input = mk("input"), text = mk("span");
        Object.assign(input, { type: q.multi ? "checkbox" : "radio", name });
        input.addEventListener("change", () => { if (!q.multi && own) own.value = ""; this.tick(); });
        text.append(mk("span", null, o.label)); if (o.description) text.append(mk("span", "ap-describes", o.description));
        row.append(input, text); part.append(row); picks.push([input, o.label]);
      }
      if (q.freeText && !this.away) {
        own = mk("input", "ap-text"); Object.assign(own, { type: "text", maxLength: MAX_NOTE, autocomplete: "off", placeholder: t("自己写") });
        const box = own;
        own.addEventListener("input", () => { if (!q.multi && box.value.trim()) for (const [i] of picks) i.checked = false; this.tick(); });
        enterPresses(own, () => this.el.querySelector(".ap-submit button"));
        part.append(own);
      }
      this.el.append(part);
      return () => [...new Set([...picks.filter(([i]) => i.checked).map(([, label]) => label), ...(own?.value.trim() ? [own.value.trim()] : [])])];
    });
    if (this.ask.cut) this.el.append(mk("div", "ap-hint ap-cut", this.place.cutQuestion));
    if (this.away) return;
    const row = mk("div", "ap-buttons ap-submit");
    row.append(this.#act("yes", t("回答"), () => this.on.answer({ answers: given.map((g) => g()) }), () => given.some((g) => !g().length)));
    this.el.append(row);
  }
}

/**
 * Tells the backend which asks this window has: one that no window has goes back to its agent within a second. A held
 * approval stands in the agent's own dialog as well. A held question may not, so it is held only while it can be seen, and
 * goes to the terminal at once when that is what the person has open: they would wait there for nothing. Not so one
 * they have read in the chat: they only take a look at the terminal.
 * viewOf(address): "chat" | "terminal" | null, what is open of an agent.
 */
export class ShownAsks {
  constructor(request, visible = () => true, viewOf = () => null) { Object.assign(this, { request, visible, viewOf, told: new Set(), read: new Set(), left: new Set() }); }
  forget() { this.told.clear(); this.left.clear(); }   // a new backend
  sync(state) {
    const all = (state?.inbox ?? []).flatMap((e) => (e.open ?? []).map((o) => ({ ...o, address: e.address })));
    const seen = this.visible(), there = new Set(all.map((o) => o.id));
    for (const set of [this.read, this.left]) for (const id of [...set]) if (!there.has(id)) set.delete(id);
    if (seen) for (const o of all) if (this.viewOf(o.address) === "chat") this.read.add(o.id);
    const leaves = (o) => o.question && !this.read.has(o.id) && this.viewOf(o.address) === "terminal", open = all.filter((o) => !leaves(o) && (seen || !o.question));
    const ids = open.map((o) => o.id).filter((id) => !this.told.has(id)), back = all.filter((o) => !open.includes(o) && !this.left.has(o.id) && (this.told.has(o.id) || leaves(o)));
    for (const o of back) if (leaves(o)) this.left.add(o.id);
    this.told = new Set(open.map((o) => o.id));
    const send = (op, args) => { Promise.resolve(this.request(op, args)).catch(() => {}); };
    if (ids.length) send("ask_shown", { ids });
    for (const { address, id } of back) send("ask_release", { address, id });
  }
}
