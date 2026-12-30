// A group: its room (group-room.js), once the office is connected to Orca's groups. Without that: who is in it, what each is doing there and
// what they last said there. A click on somebody opens their chat of the group.
import { Dialog, mk, btn } from "./dialog.js";
import { GroupRoom } from "./group-room.js";
import { groupsOf, linked } from "../source.js";
import { t } from "../i18n.js";

const states = () => ({ blocked: t("在等你"), working: t("工作中"), done: t("已完成") });
/** One line of plain text of a markdown text. */
const plain = (md) => String(md ?? "").replace(/^[\s>#*-]+/gm, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*`_]{1,3}/g, "").replace(/\s+/g, " ").trim().slice(0, 160);

export class GroupPanel extends Dialog {
  /** onPerson(address, chat) @param {{ host: any, getState: () => any, request: (op: string, args: any) => Promise<any>, connected?: () => boolean, onPerson: (address: string, chat: string | null) => void, markdown?: any, onLink?: () => void, onCall?: (group: string | null) => void }} deps  onCall: the group whose panel is open now */
  constructor({ host, getState, request, connected, onPerson, markdown = null, onLink = null, onCall = () => {} }) {
    super({ host, request, connected, title: "", cls: "group-panel", drop: "left" });
    Object.assign(this, { getState, onPerson, onCall }); this.id = null; this.said = new Map();   // address → { key, text }
    this.submitBtn.parentElement.hidden = true;
    this.room = new GroupRoom({ request, getState, connected: () => this.connected(), markdown, onPerson: (a) => { const p = (getState()?.people ?? []).find((x) => x.address === a), id = this.id; onPerson(a, p?.chats?.find((c) => c.group === id)?.id ?? null); } });
    this.link = mk("div", "group-link"); const b = btn("btn ghost", t("连接…")); b.addEventListener("click", () => { this.close(); onLink?.(); });
    this.link.append(mk("span", null, t("连接后可以在这里看群聊、给所有人发消息")), b);
  }
  open(id) { this.id = id; this.said.clear(); this.shows = null; this.room.close(); this.onCall(id); this.show(); if (this.shows !== "room") this.closeBtn.focus({ preventScroll: true }); }
  closed() { this.room.close(); this.shows = null; this.onCall(null); }
  escape() { return this.shows === "room" && this.room.escape(); }
  async submit() { if (this.shows === "room") await this.room.send(); }
  update() {
    const st = this.getState() ?? {}, g = (st.groups ?? []).find((x) => x.id === this.id);
    if (!g) { this.close(); return; }
    const members = g.members.map((a) => (st.people ?? []).find((p) => p.address === a)).filter(Boolean);
    this.titleEl.textContent = g.name || t("组群"); this.subEl.textContent = t("组群 · {n} 人", { n: members.length });
    const shows = linked(st) ? "room" : "list"; this.card.classList.toggle("has-room", shows === "room");
    if (shows === "room") {
      if (this.shows !== shows) { this.shows = shows; this.body.replaceChildren(this.room.el); this.room.open(this.id); } else this.room.update();
      return;
    }
    if (this.shows === "room") this.room.close();
    this.shows = shows;
    const had = this.body.contains(document.activeElement) ? document.activeElement.dataset.address : null;
    this.body.replaceChildren(this.link, ...members.map((p) => {
      const chat = p.chats?.find((c) => c.group === g.id) ?? null, state = chat?.state ?? "idle", b = btn("group-row", null, t("打开 TA 在这个组群里的对话"));
      b.dataset.address = p.address; if (p.at === g.id) b.dataset.here = "1";
      const line = mk("span", "group-line"); line.append(mk("span", `convo-chat-dot ${state}`), mk("span", "group-name", p.name || p.address));
      const others = groupsOf(st, p.address).length > 1 && p.at != null && p.at !== g.id;
      line.append(mk("span", `group-state ${state}`, states()[state] ?? (others ? t("在别的组群里") : "")));
      b.append(line, mk("span", "group-said", this.said.get(p.address)?.text ?? ""));
      b.addEventListener("click", () => this.onPerson(p.address, chat?.id ?? null));
      if (chat) this.#ask(p.address, chat);
      return b;
    }));
    if (had) [...this.body.children].find((x) => x.dataset.address === had)?.focus({ preventScroll: true });
  }
  /** What they last said there, asked for once each time something happened there. */
  async #ask(address, chat) {
    const key = `${chat.id} ${chat.at} ${chat.state}`, was = this.said.get(address), id = this.id;
    if (was?.key === key) return;
    this.said.set(address, { key, text: was?.text ?? "" });
    let posts; try { posts = await this.request("posts", { address, chat: chat.id }); } catch { return; }
    if (this.id !== id || this.said.get(address)?.key !== key) return;
    const text = plain((Array.isArray(posts) ? posts : []).find((x) => x.kind !== "prompt" && x.markdown)?.markdown);
    this.said.set(address, { key, text });
    const row = [...this.body.children].find((x) => x.dataset.address === address); if (row) row.lastChild.textContent = text;
  }
}
