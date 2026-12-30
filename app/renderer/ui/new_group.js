// A new group of bots: its name and who is in it. Only with a source whose groups can be changed (source.js can "groups").
import { Dialog, mk, field, isTransport } from "./dialog.js";
import { agentBadge } from "./nametags.js";
import { t } from "../i18n.js";

const NAME_MAX = 80;

export class NewGroupForm extends Dialog {
  /** onCreated(id): the new group's id, or null. @param {{ host: any, getState: () => any, request: (op: string, args: any) => Promise<any>, connected?: () => boolean, onCreated?: (id: string | null) => void, toast?: (x: any) => void }} deps toast: a result nobody waits for in the form any more */
  constructor({ host, getState, request, connected, onCreated = () => {}, toast = () => {} }) {
    super({ host, request, connected, title: t("新建组群"), cls: "dlg-group", submitText: t("新建组群") });
    Object.assign(this, { getState, onCreated, toast }); this.turn = 0; this.sent = 0; this.chosen = new Set(); this.sig = "";
    this.name = mk("input", "dlg-input"); Object.assign(this.name, { type: "text", spellcheck: false, autocomplete: "off", maxLength: NAME_MAX });
    this.list = mk("div", "group-pick"); this.list.setAttribute("role", "group"); this.list.setAttribute("aria-label", t("成员"));
    this.body.append(field(t("名字"), this.name).row, field(t("成员"), this.list).row);
  }
  open() { this.turn++; this.name.value = ""; this.chosen.clear(); this.sig = ""; this.note(""); this.show(); this.name.focus({ preventScroll: true }); }
  update() {
    const people = this.getState()?.people ?? [], here = new Set(people.map((p) => p.address)), sig = JSON.stringify(people.map((p) => [p.address, p.name, p.app]));
    for (const a of this.chosen) if (!here.has(a)) this.chosen.delete(a);
    if (sig !== this.sig) {
      this.sig = sig; const on = this.list.contains(document.activeElement) ? /** @type {any} */ (document.activeElement).value : null;
      this.list.replaceChildren(...people.map((p) => {
        const row = mk("label", "group-pick-row"), box = mk("input"); Object.assign(box, { type: "checkbox", value: p.address, checked: this.chosen.has(p.address) });
        box.addEventListener("change", () => { if (box.checked) this.chosen.add(p.address); else this.chosen.delete(p.address); });
        row.append(box, agentBadge(p.app), mk("span", null, p.name || p.address)); return row;
      }));
      if (on) /** @type {any} */ ([...this.list.querySelectorAll("input")].find((b) => /** @type {any} */ (b).value === on))?.focus({ preventScroll: true });
    }
    super.update();
  }
  collect() {
    const name = this.name.value.trim(), members = [...this.chosen];
    if (!name) return { error: t("给组群起个名字") };
    if (members.length < 2) return { error: t("至少选两个 bot") };
    this.sent = this.turn;
    return { op: "group_new", args: { name, members }, progress: t("正在新建…") };
  }
  /** The form was closed, and maybe opened anew, since this was sent. */
  get #left() { return !this.isOpen || this.sent !== this.turn; }
  #no(text) { if (this.#left) this.toast({ level: "error", title: t("新建组群"), body: text }); else this.note(text, "err"); }
  done(r) { if (r?.ok === false) { this.#no(r.error ?? ""); return; } if (!this.#left) this.close(); this.onCreated(r?.group ?? null); }
  failed(e) { this.#no(isTransport(e) ? t("没有等到回应，不确定是否已新建，请看看空间列表") : String(e?.message ?? e)); }
}
