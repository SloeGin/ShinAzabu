// The room of a group: what everybody said in it, and one message to all of them. Orca keeps the room; the backend reads it
// (group_room) and writes to it (group_send) through the link the person made. The panel (group-panel.js) owns one of these.
import { mk, btn, isTransport } from "./dialog.js";
import { ago, followLinks } from "./conversation.js";
import { keyAction } from "./keys.js";
import { t } from "../i18n.js";

/** Read again: soon while somebody still answers, else now and then (somebody may write in Orca itself). */
export const SOON_MS = 3000, IDLE_MS = 15000;
/** Right after a message the bots have not begun yet; later one without an answer that does nothing has it in their own chat. */
const BEGIN_MS = 20000;
const EVERYONE = "everyone";

/** The "@…" being typed right before the caret → { from, word } | null. */
export function mentionAt(text, caret) {
  const m = /(^|[\s(（，。,])@([^\s@]*)$/.exec(text.slice(0, caret));
  return m ? { from: caret - m[2].length - 1, word: m[2] } : null;
}
/** The rooms' parts by when they were said, those still to answer last; a later reading of a part takes the place of the one before. */
export function mergeItems(old, now) {
  const all = new Map(old.map((x) => [x.id, x])); for (const x of now) all.set(x.id, x);
  return [...all.values()].sort((a, b) => Number(a.kind === "waits") - Number(b.kind === "waits") || a.at - b.at);
}

export class GroupRoom {
  /** onPerson(address): their chat of this group. @param {{ request: (op: string, args: any) => Promise<any>, getState: () => any, connected: () => boolean, markdown: any, onPerson: (address: string) => void }} deps */
  constructor({ request, getState, connected, markdown, onPerson }) {
    Object.assign(this, { request, getState, connected, markdown, onPerson });
    this.id = null; this.drafts = new Map();   // group → { text, id: of a message that may have arrived }
    this.who = mk("div", "room-who");
    this.feed = mk("div", "room-feed"); this.feed.tabIndex = 0; this.feed.setAttribute("role", "log"); this.feed.setAttribute("aria-label", t("群聊"));
    this.more = btn("btn ghost room-more", t("更早的消息")); this.more.addEventListener("click", () => this.#read(this.earlier));
    this.list = mk("div", "room-list"); this.meta = mk("div", "convo-meta"); this.feed.append(this.more, this.meta, this.list);
    followLinks(this.list, { request, address: () => null, fail: (m) => this.#note(m, "err") });
    this.menu = mk("div", "room-menu"); this.menu.setAttribute("role", "listbox"); this.menu.hidden = true;
    this.input = mk("textarea", "convo-text room-text"); this.input.rows = 1; this.input.placeholder = t("发给整个组群，用 @ 点名"); this.input.setAttribute("aria-label", this.input.placeholder);
    this.sendBtn = btn("btn primary convo-send", t("发送")); this.sendBtn.addEventListener("click", () => this.send());
    const row = mk("div", "convo-row"); row.append(this.input, this.sendBtn);
    this.replies = mk("select", "dlg-input room-replies"); this.replies.addEventListener("change", () => this.#setReplies(this.replies.value));
    const line = mk("label", "room-line"); line.append(mk("span", null, t("没有 @ 时，谁来回答")), this.replies);
    this.noteEl = mk("div", "convo-note"); this.noteEl.setAttribute("role", "status");
    const box = mk("div", "convo-input room-input"); box.append(this.menu, row, this.noteEl, line);
    this.el = mk("div", "room"); this.el.append(this.who, this.feed, box);
    this.input.addEventListener("input", () => { this.#keep(); this.#mention(); this.update(); });
    this.input.addEventListener("click", () => this.#mention());
    this.input.addEventListener("blur", () => { this.menu.hidden = true; });
    this.input.addEventListener("compositionstart", () => { this.composing = true; }); this.input.addEventListener("compositionend", () => { this.composing = false; this.#mention(); });
    this.input.addEventListener("keydown", (e) => this.#key(e));
  }
  /** Show a group's room. */
  open(id) {
    this.id = id; this.items = []; this.earlier = null; this.read = false; this.key = this.sig = ""; this.error = ""; this.busy = false; this.mode = null; this.seen = ""; this.bottom = true;
    this.input.value = this.drafts.get(id)?.text ?? ""; this.menu.hidden = true; this.#note("");
    this.update(); this.input.focus({ preventScroll: true });
  }
  close() { this.id = null; clearTimeout(this.timer); this.timer = null; this.menu.hidden = true; }
  get group() { return (this.getState()?.groups ?? []).find((g) => g.id === this.id) ?? null; }
  #members() { const people = this.getState()?.people ?? []; return (this.group?.members ?? []).map((a) => people.find((p) => p.address === a)).filter(Boolean); }
  #chat(p) { return p?.chats?.find((c) => c.group === this.id) ?? null; }
  #note(text, kind = "") { this.noteEl.textContent = text; this.noteEl.className = `convo-note ${kind}`.trim(); }

  /** The world changed: who does what, and the room again when something happened in it. */
  update() {
    if (this.id == null || !this.group) return;
    const all = this.#members(), key = JSON.stringify(all.map((p) => { const c = this.#chat(p); return [c?.at, c?.state]; }));
    this.sendBtn.disabled = this.busy || !this.connected() || !this.input.value.trim(); this.sendBtn.textContent = this.busy ? t("正在发送…") : t("发送"); this.input.readOnly = this.busy;
    this.#drawWho(all); this.#drawReplies(all); this.#draw();
    if (key !== this.key && this.connected()) { this.key = key; this.#read(); }
    // read here is read: whoever finished in this group may go back to their desk
    const done = this.read && document.hasFocus() ? all.filter((p) => p.state === "done" && p.at === this.id) : [], seen = JSON.stringify(done.map((p) => [p.address, p.turn]));
    if (seen !== this.seen) { this.seen = seen; for (const p of done) if (this.items.some((x) => x.kind === "said" && x.bot === p.address)) this.request("mark_seen", { address: p.address }).catch(() => { this.seen = ""; }); }
  }
  async #read(before = null) {
    const id = this.id, round = before == null ? (this.round = (this.round ?? 0) + 1) : null;
    clearTimeout(this.timer);
    let r; try { r = await this.request("group_room", { group: id, ...(before != null && { before }) }); } catch (e) { r = { ok: false, error: isTransport(e) ? t("Orca 没有回应") : e.message }; }
    if (this.id !== id) return;
    if (r?.ok && (round == null || round === this.round)) {
      const first = !this.read; this.read = true; this.error = "";
      const keep = before != null ? { h: this.feed.scrollHeight, y: this.feed.scrollTop } : null;
      this.items = mergeItems(this.items, r.room.items); if (before != null || first) this.earlier = r.room.earlier;
      if (before == null) this.mode = r.room.replies;
      this.#draw(); if (keep) this.feed.scrollTop = keep.y + this.feed.scrollHeight - keep.h;
      this.update();
    } else if (!r?.ok) { this.error = r?.error ?? ""; this.#draw(); }
    clearTimeout(this.timer); this.timer = setTimeout(() => { if (this.id != null && this.connected()) this.#read(); }, this.items.some((x) => x.kind === "waits") ? SOON_MS : IDLE_MS);
  }

  #drawWho(all) {
    const sig = JSON.stringify(all.map((p) => [p.address, p.name, this.#chat(p)?.state])); if (sig === this.whoSig) return; this.whoSig = sig;
    this.who.replaceChildren(...all.map((p) => { const b = btn("room-member", null, t("打开 TA 在这个组群里的对话")); b.dataset.address = p.address; b.append(mk("span", `convo-chat-dot ${this.#chat(p)?.state ?? "idle"}`), mk("span", null, p.name || p.address)); b.addEventListener("click", () => this.onPerson(p.address)); return b; }));
  }
  #drawReplies(all) {
    const sig = JSON.stringify([this.mode, all.map((p) => [p.address, p.name])]); this.replies.disabled = this.mode == null || this.setting || !this.connected();
    if (sig === this.modeSig) return; this.modeSig = sig;
    this.replies.replaceChildren(...[["all", t("所有 bot")], ["mentions", t("谁都不回答")], ...all.map((p) => [p.address, t("只有 {name}", { name: p.name || p.address })])].map(([v, text]) => { const o = mk("option", null, text); o.value = v; return o; }));
    this.replies.value = this.mode ?? "all";
  }
  #draw() {
    this.meta.textContent = this.error ? t("读不到群聊：{m}", { m: this.error }) : !this.read ? t("正在读取群聊…") : this.items.length ? "" : t("还没有人说话。发一条消息，所有人都看得到。");
    this.meta.hidden = !this.meta.textContent; this.meta.className = `convo-meta ${this.error ? "error" : ""}`.trim(); this.more.hidden = this.earlier == null;
    const now = Date.now(), all = this.#members(), stands = (x) => (x.kind !== "waits" ? "" : this.#chat(all.find((p) => p.address === x.bot))?.state ?? "");
    const sig = JSON.stringify(this.items.map((x) => [x.id, x.kind, x.text.length, ago(x.at, now), stands(x), x.kind === "waits" && now - x.at > BEGIN_MS])); if (sig === this.sig) return; this.sig = sig;
    const f = this.feed, end = this.bottom || f.scrollHeight - f.scrollTop - f.clientHeight < 48; this.bottom = !this.read;
    this.list.replaceChildren(...this.items.map((x) => this.#item(x, now, stands(x))));
    if (end) f.scrollTop = f.scrollHeight;
  }
  #item(x, now, state) {
    if (x.kind === "asked") return mk("div", "room-asked", t("{a} 请 {b} 接着说", { a: x.name, b: x.text }));
    const me = x.kind === "me", el = mk("div", `convo-post ${me ? "prompt" : `room-${x.kind}`}`), head = mk("div", "post-head"), here = !me && this.group.members.includes(x.bot);
    if (me) head.append(mk("span", "post-tag prompt", x.auto ? t("自动任务") : t("你")));
    else if (here) { const b = btn("room-name", x.name, t("打开 TA 在这个组群里的对话")); b.addEventListener("click", () => this.onPerson(x.bot)); head.append(b); } else head.append(mk("span", "room-name", x.name));
    if (x.kind !== "waits") head.append(mk("span", "post-time", ago(x.at, now)));
    el.append(head);
    if (x.kind === "waits") {
      const open = state === "blocked" || (here && state !== "working" && now - x.at > BEGIN_MS);
      if (!open) el.append(mk("p", "convo-live", t("正在回答…")));
      else { const b = btn("btn ghost room-open", state === "blocked" ? t("在等你回答，打开对话") : t("打开对话看看")); b.addEventListener("click", () => this.onPerson(x.bot)); el.append(b); }
      return el;
    }
    if (x.kind === "failed") { el.append(mk("p", "room-why", x.text ? t("没有回答：{m}", { m: x.text }) : t("没有回答"))); return el; }
    const md = mk("article", "md"), text = x.text || (me ? "" : t("（没有说话）")); this.markdown.render(text, md);
    if (me) { const bubble = mk("div", "prompt-bubble"); bubble.append(md); if (x.images) bubble.append(mk("div", "post-time", t("{n} 张图片", { n: x.images }))); el.append(bubble); if (x.unasked) el.append(mk("p", "room-why", t("没有 bot 被叫到：用 @ 点名，或者在下面改“谁来回答”"))); } else el.append(md);
    return el;
  }

  // ---- writing
  #keep() { const d = this.drafts.get(this.id), text = this.input.value; if (d?.text !== text) { if (text) this.drafts.set(this.id, { text }); else this.drafts.delete(this.id); } }
  async send() {
    const id = this.id, text = this.input.value; if (id == null || this.busy || !text.trim() || !this.connected()) return;
    // the same text tried again is the same message: Orca takes it once
    const d = this.drafts.get(id) ?? { text }; d.id ??= crypto.randomUUID(); this.drafts.set(id, d);
    this.busy = true; this.menu.hidden = true; this.#note(""); this.update();
    let error = null;
    try { const r = await this.request("group_send", { group: id, text, id: d.id }); if (r?.ok === false) error = r.error ?? ""; } catch (e) { error = isTransport(e) ? t("没有等到回应，不确定是否已发出。可以再发一次，不会重复") : e.message; }
    if (error === null) this.drafts.delete(id);
    if (this.id !== id) return;
    this.busy = false;
    if (error === null) { this.input.value = ""; this.bottom = true; this.sig = ""; this.#read(); } else this.#note(error, "err");
    this.update(); this.input.focus({ preventScroll: true });
  }
  async #setReplies(to) {
    const id = this.id; this.setting = true; this.update(); let error = null;
    try { const r = await this.request("group_replies", { group: id, to }); if (r?.ok === false) error = r.error ?? ""; } catch (e) { error = isTransport(e) ? t("没有等到回应，不确定是否改好了，请在 Orca 里确认") : e.message; }
    this.setting = false; if (this.id !== id) return;
    if (error === null) { this.mode = to; this.#note(""); } else this.#note(error, "err");
    this.modeSig = ""; this.update(); if (error === null) this.#read();
  }

  // ---- "@": the members and everyone
  #mention() {
    const m = this.composing ? null : mentionAt(this.input.value, this.input.selectionStart ?? 0), w = m?.word.toLowerCase() ?? "";
    const names = m ? [{ name: EVERYONE, text: t("所有人") }, ...this.#members().filter((p) => p.name).map((p) => ({ name: p.name, text: "" }))].filter((x) => x.name.toLowerCase().includes(w) || x.text.includes(w)) : [];
    this.menu.hidden = !names.length || (names.length === 1 && names[0].name.toLowerCase() === w); if (this.menu.hidden) return;   // typed in full: Enter sends
    this.at = m; const was = this.menu.querySelector(".on")?.dataset.name;
    this.menu.replaceChildren(...names.map((x) => { const o = mk("div", "room-pick"); o.dataset.name = x.name; o.setAttribute("role", "option"); o.append(mk("b", null, `@${x.name}`), mk("span", null, x.text)); o.addEventListener("pointerdown", (e) => { e.preventDefault(); this.#pick(x.name); }); return o; }));
    this.#mark([...this.menu.children].find((o) => o.dataset.name === was) ?? this.menu.firstChild);
  }
  #mark(o) { for (const x of this.menu.children) { x.classList.toggle("on", x === o); x.setAttribute("aria-selected", String(x === o)); } o?.scrollIntoView?.({ block: "nearest" }); }
  #pick(name) {
    const v = this.input.value, end = this.input.selectionStart ?? v.length, head = `${v.slice(0, this.at.from)}@${name} `;
    this.input.value = head + v.slice(end).replace(/^ /, ""); this.input.setSelectionRange(head.length, head.length); this.menu.hidden = true; this.#keep(); this.update();
  }
  /** Escape closes the list of names first → whether it did. */
  escape() { if (this.menu.hidden) return false; this.menu.hidden = true; return true; }
  #key(e) {
    if (this.composing || e.isComposing) return;
    if (!this.menu.hidden) {
      const l = [...this.menu.children], i = l.findIndex((o) => o.classList.contains("on"));
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); this.#mark(l[(i + (e.key === "ArrowDown" ? 1 : -1) + l.length) % l.length]); return; }
      if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); this.#pick(l[i].dataset.name); return; }
    }
    if (keyAction(e, this.composing) === "send") { e.preventDefault(); e.stopPropagation(); this.send(); }
  }
}
