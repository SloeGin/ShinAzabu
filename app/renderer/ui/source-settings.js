// Settings → Source: where the office's people come from. Live, not part of Save: the backend starts anew with the other one.
import { mk, btn, isTransport, optionRow, segmented } from "./dialog.js";
import { SOURCES, can } from "../source.js";
import { lackLong } from "./theme-picker.js";
import { t } from "../i18n.js";

export class SourceSettings {
  /** @param {{ request: (op: string, args: any) => Promise<any>, getState: () => any, connected?: () => boolean, theme?: any }} deps  theme: the one on screen */
  constructor({ request, getState, connected = () => true, theme = null }) {
    Object.assign(this, { request, getState, connected, theme }); this.going = false; this.error = "";
    this.state = mk("span", "set-state");
    this.seg = segmented(SOURCES, "herdr", () => { this.error = ""; this.render(); });
    this.help = mk("div", "dlg-help");
    // chosen, not changed yet: said so that nobody takes the choice for the change
    this.go = btn("btn ghost", ""); this.go.addEventListener("click", () => this.#set());
    this.waitText = mk("span", "attn-text"); this.waitText.setAttribute("role", "status");
    const row = mk("div", "attn-row"); row.append(mk("span", "attn", "!"), this.waitText, this.go);
    this.wait = mk("div", "attn-list source-wait"); this.wait.append(row);
    // the theme on screen has no place for something the chosen source shows: said, never refused
    this.lacksText = mk("span", "attn-text"); const lackRow = mk("div", "attn-row"); lackRow.append(mk("span", "attn", "!"), this.lacksText);
    this.lacks = mk("div", "attn-list source-lacks"); this.lacks.setAttribute("role", "status"); this.lacks.append(lackRow);
    const rows = mk("div", "set-rows"); rows.append(optionRow(t("人从哪里来"), this.seg.el, this.state));
    // Orca lets only its owner change a group: a link the person makes there, for this computer alone
    this.linkState = mk("span", "set-state"); this.linkBtn = btn("btn ghost", ""); this.linkInput = mk("input", "dlg-input"); Object.assign(this.linkInput, { type: "password", autocomplete: "off", spellcheck: false, placeholder: "orca://…" });
    this.linkInput.setAttribute("aria-label", t("访问链接"));
    this.linkGo = btn("btn ghost", t("连接")); this.linkSaid = mk("div", "dlg-help"); this.linkSaid.setAttribute("role", "status");
    const steps = mk("ol", "link-steps"); for (const s of [t("打开 Orca 的设置，找到 Share this Orca server"), t("用途选 This computer，点 Create link，确认显示的是 Local-only link"), t("复制 Access link，粘贴到这里")]) steps.append(mk("li", null, s));
    const line = mk("div", "link-line"); line.append(this.linkInput, this.linkGo);
    this.linkForm = mk("div", "link-form"); this.linkForm.append(steps, line, mk("div", "dlg-help", t("链接和密码一样：不要发给别人。它只存在这台电脑上，可以随时在 Orca 里撤销。")));
    this.linkEl = mk("div", "link-settings"); const linkRows = mk("div", "set-rows"); linkRows.append(optionRow(t("在办公室管理组群"), this.linkBtn, this.linkState)); this.linkEl.append(linkRows, this.linkSaid, this.linkForm);
    this.linkBtn.addEventListener("click", () => { if (this.#now?.link === "ok") this.#link("orca_unlink", {}); else { this.linking = !this.linking; this.linkError = ""; this.render(); if (this.linking) this.linkInput.focus(); } });
    this.linkGo.addEventListener("click", () => this.#link("orca_link", { link: this.linkInput.value }));
    this.linkInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); this.#link("orca_link", { link: this.linkInput.value }); } });
    const lab = mk("div", "experimental"); lab.setAttribute("role", "note");
    lab.append(mk("strong", null, t("实验性功能")), mk("span", null, t("用 Orca 作为数据源还在试验中：可能不稳定，用法以后也可能会改。随时可以换回 herdr。")));
    this.el = mk("div", "source-settings"); this.el.append(mk("div", "dlg-section", t("数据源")), lab, rows, this.wait, this.lacks, this.help, this.linkEl);
    this.forget();
  }
  get #now() { return this.getState()?.source ?? null; }
  /** Another source is chosen, and its button not pressed. */
  get waits() { const s = this.#now; return !!s && !s.fixed && !this.going && this.seg.value !== s.id; }
  /** A choice that was not confirmed. */
  forget() { this.linking = false; this.linkError = ""; this.linkInput.value = ""; this.error = ""; this.going = false; this.seg.set(this.#now?.id ?? "herdr"); this.render(); }
  render() {
    const s = this.#now, waits = this.waits, name = SOURCES.find((x) => x.value === this.seg.value)?.label ?? "";
    this.el.hidden = !s; this.wait.hidden = !waits && !this.going;
    this.state.textContent = waits ? t("现在用的是 {name}", { name: SOURCES.find((x) => x.value === s.id)?.label ?? s.id }) : s?.status?.text ?? (s ? t("已连接") : ""); this.state.className = `set-state ${waits ? "" : s?.status ? "warn" : "ok"}`.trim();
    for (const b of [...this.seg.buttons.values(), this.go]) b.disabled = this.going || !!s?.fixed || !this.connected();
    this.go.textContent = t("切换到 {name}", { name });
    this.waitText.textContent = this.going ? t("正在切换…") : this.error || (this.seg.value === "orca" ? t("还没有切换。点右边的按钮才会换到 Orca，之后可以在这里连接组群。") : t("还没有切换。点右边的按钮才会换到 {name}。", { name }));
    this.lacksText.textContent = s && this.theme ? lackLong(this.seg.value, this.theme) : ""; this.lacks.hidden = !this.lacksText.textContent;
    this.help.textContent = s?.fixed ? t("数据源由 SHINAZABU_SOURCE 决定") : "";
    const link = s?.link ?? "none", live = !this.linkBusy && this.connected();
    this.linkEl.hidden = !can(s ? { source: s } : null, "groups") || waits || !!this.going; this.linkForm.hidden = !this.linking || link === "ok";
    this.linkState.textContent = link === "ok" ? t("已连接") : link === "broken" ? t("链接失效了，请重新连接") : t("没有连接：组群只能看，不能改"); this.linkState.className = `set-state ${link === "ok" ? "ok" : link === "broken" ? "warn" : ""}`.trim();
    this.linkBtn.textContent = link === "ok" ? t("断开") : this.linking ? t("取消") : t("连接…"); this.linkBtn.disabled = this.linkGo.disabled = !live;
    this.linkSaid.textContent = this.linkBusy ? t("正在连接…") : this.linkError; this.linkSaid.classList.toggle("err", !!this.linkError && !this.linkBusy); this.linkSaid.hidden = !this.linkSaid.textContent;
    this.help.hidden = !this.help.textContent;
  }
  async #link(/** @type {string} */ op, /** @type {any} */ args) {
    if (this.linkBusy) return;
    this.linkBusy = true; this.linkError = ""; this.render();
    try { const r = await this.request(op, args); if (r?.ok === false) this.linkError = r.error ?? ""; else { this.linking = false; this.linkInput.value = ""; } } catch (e) { this.linkError = isTransport(e) ? t("没有等到回应，不确定是否改好了，请看上面的状态") : String(/** @type {any} */ (e)?.message ?? e); }
    this.linkBusy = false; this.render();
  }
  /** Somebody wanted to change a group: the form for the link, open. */
  askLink() { if (this.#now?.link === "ok") return; this.linking = true; this.render(); this.linkEl.scrollIntoView?.({ block: "center" }); this.linkInput.focus({ preventScroll: true }); }
  async #set() {
    const id = this.seg.value;
    if (this.going) return;
    this.going = true; this.error = ""; this.render();
    // changed: it stays "changing" until the other side's world is there (sync)
    try { if ((await this.request("source_set", { id }))?.restart) return; } catch (e) { this.error = isTransport(e) ? t("没有等到回应，不确定数据源是否改好了") : t("没有改成：{m}", { m: String(/** @type {any} */ (e)?.message ?? e) }); }
    this.going = false; this.render();
  }
  /** The world changed: the choice made is there. */
  sync() { if (this.#now?.id !== this.was) { this.was = this.#now?.id; this.forget(); } else this.render(); }
}
