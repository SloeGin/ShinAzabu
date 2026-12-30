// F6 · Inbox: everything that needs the person. Asks (blocked agents) first, then finished replies (done), each oldest
// first, then the mods' own entries (by mod, newest first). A badge on the button counts them (orange while any ask waits). Clicking an entry focuses that person in the
// scene and opens their conversation. DOM text via textContent only (agent text is untrusted).
import { t } from "../i18n.js";
import { place } from "../source.js";
import { agentsOf } from "../secretary.js";

const machineOf = (address) => { const s = String(address ?? ""), i = s.indexOf("/"); return i < 0 ? null : s.slice(0, i); };

export const roomName = (r) => (r ? r.name || String(r.folder ?? "").split("/").filter(Boolean).pop() || r.id : "");

/** The person, their room and floor, from the world. -> { person, room, roomName, machine } (person null when gone). */
export function describe(state, address) {
  const person = agentsOf(state).find((p) => p.address === address) ?? null;
  const room = person ? (state?.rooms ?? []).find((r) => r.id === person.room) ?? null : null;
  const machine = room ? room.machine ?? null : machineOf(address);
  return { person, room, roomName: roomName(room), machine };
}

/** Inbox entries with names, asks first then dones, each by since (oldest first); unknown kinds dropped. */
export function inboxItems(state, { localLabel = null } = {}) {
  const by = (a, b) => (a.since ?? 0) - (b.since ?? 0) || String(a.address).localeCompare(String(b.address));
  const list = (state?.inbox ?? []).filter((e) => e && (e.kind === "ask" || e.kind === "done") && e.address);
  const asks = list.filter((e) => e.kind === "ask").sort(by), dones = list.filter((e) => e.kind === "done").sort(by);
  const people = [...asks, ...dones].map((e) => {
    const d = describe(state, e.address);
    const first = String(e.question ?? "").split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 2).join(" · ");
    const line = e.kind === "done" ? t("完成了，有新回复") : e.remote ? t("正在等 Remote 回答") : e.plan ? t("计划写好了，等你批准") : e.readable && first ? first : e.readable ? t("请求权限") : place(state).line;
    return { ...e, name: d.person?.name ?? e.address, roomName: d.roomName, machine: d.machine, floor: d.machine ?? localLabel ?? t("本机"), line };
  });
  // mods' own entries after them: enabled, valid mods in id order, each one's entries newest first
  const mods = (state?.mods ?? []).filter((m) => m && m.enabled && m.status !== "invalid").sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const modRows = mods.flatMap((m) => [...(m.entries ?? [])].sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
    .map((e) => ({ kind: "mod", mod: m.id, modName: m.name ?? m.id, icon: m.icon, entryId: e.id, title: e.title, line: e.line, at: e.at })));
  return [...people, ...modRows];
}

/** Badge: { count, asks } (asks colour it). */
export const badgeOf = (items) => ({ count: items.length, asks: items.filter((i) => i.kind === "ask").length });

const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export class InboxView {
  /** host: container element; onPick(address): focus + open; onPickMod(id, entryId): a mod's entry; localLabel: the local machine's name (else t("本机")). */
  constructor({ host, onPick, onPickMod, localLabel = null }) {
    this.onPick = onPick; this.onPickMod = onPickMod; this.localLabel = localLabel; this.open = false; this.items = []; this.sig = null;
    this.root = mk("div", "inbox");
    this.button = mk("button", "inbox-btn");
    this.button.type = "button"; this.button.title = t("收件箱");
    this.button.append(mk("span", "inbox-ico", "✉"), mk("span", "inbox-label", t("收件箱")));
    this.badge = mk("span", "inbox-badge", "0");
    this.button.append(this.badge);
    this.list = mk("div", "inbox-list");
    this.list.hidden = true;
    // like the dock and the floor tabs: a bar, and the button inside it highlights (hover, open, keyboard focus)
    const bar = mk("div", "inbox-bar");
    bar.append(this.button);
    this.root.append(bar, this.list);
    host.append(this.root);
    this.button.addEventListener("click", () => this.toggle());
  }
  toggle(on = !this.open) { this.open = on; this.list.hidden = !on; this.button.classList.toggle("on", on); if (on) this.sig = null, this._draw(); }
  setState(state) { this.items = inboxItems(state, { localLabel: this.localLabel }); this._draw(); }
  _draw() {
    const b = badgeOf(this.items);
    this.badge.textContent = String(b.count);
    this.badge.hidden = b.count === 0;
    this.badge.classList.toggle("ask", b.asks > 0);
    if (!this.open) return;
    // rebuild only when what it shows changes (a patch between mousedown and mouseup must not eat the click)
    const sig = JSON.stringify(this.items.map((i) => [i.address, i.kind, i.name, i.roomName, i.line, i.mod, i.entryId, i.title]));
    if (sig === this.sig) return;
    this.sig = sig;
    const frag = document.createDocumentFragment();
    frag.append(mk("div", "inbox-head", this.items.length ? t("需要你") : t("收件箱是空的")));
    for (const it of this.items) {
      const row = mk("button", `inbox-item ${it.kind}`);
      row.type = "button";
      if (it.kind === "mod") {
        const top = mk("div", "inbox-top");
        top.append(mk("span", "inbox-dot mod"), mk("span", "inbox-name", it.title ?? ""), mk("span", "inbox-where", it.modName));
        row.append(top, mk("div", "inbox-line", it.line ?? ""));
        row.addEventListener("click", () => { this.toggle(false); this.onPickMod?.(it.mod, it.entryId); });
        frag.append(row);
        continue;
      }
      row.dataset.address = it.address;   // for the welcome tour's coach marks
      const top = mk("div", "inbox-top");
      top.append(mk("span", `inbox-dot ${it.kind}`), mk("span", "inbox-name", it.name), mk("span", "inbox-where", [it.floor, it.roomName].filter(Boolean).join(" · ")));
      row.append(top, mk("div", "inbox-line", it.line));
      row.addEventListener("click", () => { this.toggle(false); this.onPick?.(it.address); });
      frag.append(row);
    }
    this.list.replaceChildren(frag);
  }
}
