// What is the matter with a source that is not simply there (Orca not installed, not running, no bots yet): a card on the
// empty floor. While people sit there it is one line: what they last said is still true enough to be looked at.
import { mk, btn } from "./dialog.js";
import { t } from "../i18n.js";

export class SourceCard {
  /** start(): starts it in the background → { ok, error? }; none: no button. @param {{ host: HTMLElement, getState: () => any, start?: (() => Promise<any>) | null }} deps */
  constructor({ host, getState, start = null }) {
    Object.assign(this, { getState, start, busy: false, error: "" });
    this.card = mk("div", "empty-floor source-card"); this.title = mk("div", "empty-title"); this.text = mk("div", "empty-text");
    this.startBtn = btn("btn primary empty-btn", t("在后台启动")); this.startBtn.addEventListener("click", () => this.begin());
    this.said = mk("div", "empty-text source-error"); this.said.setAttribute("role", "status"); this.said.hidden = true;
    this.card.append(this.title, this.text, this.said, this.startBtn);
    this.line = mk("div", "source-line"); this.line.setAttribute("role", "status");
    this.card.hidden = this.line.hidden = true;
    host.append(this.card, this.line);
  }
  async begin() {
    if (this.busy || !this.start) return;
    this.busy = true; this.error = ""; this.update();
    try { const r = await this.start(); if (r?.ok === false) this.error = r.error ?? ""; } catch (e) { this.error = String(/** @type {any} */ (e)?.message ?? e); }
    this.busy = false; this.update();
  }
  update() {
    const st = this.getState(), own = st?.source?.id === "orca" && Array.isArray(st.people), status = own ? st.source.status : null, empty = own && !st.people.length;
    this.card.hidden = !empty; this.line.hidden = !status || empty;
    this.line.textContent = this.line.hidden ? "" : status.text;
    if (!empty) return;
    this.title.textContent = status?.text ?? t("Orca 里还没有 bot");
    this.text.textContent = { missing: t("装好 Orca 后会自动连上。也可以在“设置 → 数据源”里换回 herdr。"), stopped: t("打开 Orca，或者让它在后台运行。机器人的定时任务也可能会开始运行。"), starting: "", away: t("它恢复后会自动连上。") }[status?.state] ?? t("在 Orca 里建一个 bot，TA 就会来上班。");
    this.startBtn.hidden = !this.start || status?.state !== "stopped"; this.startBtn.disabled = this.busy;
    this.said.textContent = this.error; this.said.hidden = this.startBtn.hidden || !this.error;
  }
}
