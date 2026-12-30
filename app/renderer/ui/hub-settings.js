// Settings → Agent → "Answer in the office": Claude Code's hook and the background program it talks to. Live, not part of
// the form's Save. What is written into Claude Code's settings is shown before it is written.
import { mk, btn, stateRow } from "./dialog.js";
import { t } from "../i18n.js";

const HOOK = () => ({
  on: [t("已开启"), "ok"], off: [t("未开启，要到终端里回答"), ""], partly: [t("需要更新"), "warn"], unreadable: [t("读不懂 Claude Code 的设置文件"), "err"], "hooks-disabled": [t("Claude Code 关掉了所有 hook"), "warn"],
});
const HUB = () => ({ up: [t("运行中"), "ok"], stopped: [t("已停止"), ""], down: [t("没有回应，正在重新连接"), "warn"], old: [t("比这个办公室新，请更新办公室"), "warn"], off: [t("没有启动"), ""] });

/** One line on what is not right with one of our hooks. */
const wrongLine = ({ event, what, from, to }) => what === "time" ? t("{event}：等待时限 {from} 秒 → {to} 秒", { event, from: from ?? "—", to }) : what === "missing" ? t("{event}：缺少", { event }) : t("{event}：多出旧的一行", { event });

export class HubSettings {
  constructor({ request, connected }) {
    this.request = request; this.connected = connected; this.busy = false; this.reading = false; this.state = null;
    this.el = mk("section", "hub-settings");
    this.rows = mk("div", "set-rows"); this.preview = mk("div", "hub-preview");
    this.bar = mk("div", "mods-bar"); this.line = mk("div", "dlg-check"); this.line.setAttribute("role", "status");
    this.el.append(mk("div", "dlg-section", t("审批和提问")), this.rows, this.preview, this.bar, this.line);
    this.el.hidden = true;
  }
  async refresh() { return this.#ask("hub_status", {}); }

  /** While it is on the screen: the hub comes and goes by itself. */
  #later() {
    clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      if (!this.el.isConnected || this.el.closest("[hidden]")) return;
      if (!this.busy && this.connected()) try {
        const next = await this.request("hub_status", {});
        if (!this.busy && next && JSON.stringify(next) !== JSON.stringify(this.state)) { this.state = next; this.#draw(); }
      } catch { /* asked again */ }
      this.#later();
    }, 1500);
    this.timer?.unref?.();
  }
  async #ask(op, args) {
    if (this.busy) return;
    this.busy = true; if (this.state) this.#draw();
    let error = null;
    try { this.state = await this.request(op, args) ?? this.state; } catch (e) { error = e; }
    this.busy = false;
    this.el.hidden = !this.state;   // a backend without one (fake worlds, tools)
    if (this.state) this.#later();
    if (this.state) this.#draw(error && t("没有成功：{m}", { m: String(error?.message ?? error) }));
  }
  #button(text, fn, cls = "ghost") { const b = btn(`btn ${cls}`, text); b.disabled = this.busy || !this.connected(); b.addEventListener("click", fn); return b; }
  #draw(error = null) {
    const { hook, hub, file, text, remote, wrong = [] } = this.state, open = this.reading;
    const set = (reading) => { this.reading = reading; this.#draw(); }, help = (/** @type {string} */ x) => mk("div", "dlg-help", x);
    this.line.textContent = error ?? ""; this.line.className = `dlg-check${error ? " err" : ""}`;
    const [says, tone] = HOOK()[hook] ?? [hook, ""], [runs, hubTone] = HUB()[hub] ?? [hub, ""], own = [], its = [];
    if (!open && (hook === "off" || hook === "partly")) own.push(this.#button(hook === "partly" ? t("更新 hook…") : t("开启…"), () => set(true), hook === "partly" ? "primary" : "ghost"));
    if (!open && !remote && (hook === "on" || hook === "partly" || hook === "hooks-disabled")) own.push(this.#button(t("停用"), () => this.#ask("hub_hook", { on: false })));
    if (hub === "up" || hub === "old") its.push(this.#button(t("停止"), () => this.#ask("hub_stop", {})));
    else if (hub === "stopped" || hook === "on") its.push(this.#button(t("启动"), () => this.#ask("hub_start", {})));
    this.rows.replaceChildren(stateRow(t("在办公室里回答"), remote && hook === "on" ? t("已开启，遥控器也在用") : says, tone, own), stateRow(t("后台程序"), runs, hubTone, its));
    this.preview.replaceChildren(...(open ? [help(t("会加进 {file}，别的内容不动，并留一份备份。", { file })), mk("pre", "ap-question", text), help(t("这能防误点，防不了恶意程序：你账户下的程序理论上能冒充办公室回答。"))]
      : hook === "partly" ? [...wrong.map((w) => mk("div", "attn-line", wrongLine(w))), help(t("在 {file} 里。更新后请重新启动正在运行的 Claude。", { file }))]
      : hook === "unreadable" ? [help(t("请检查 {file}，它可能不是有效的 JSON。", { file }))]
      : hook === "hooks-disabled" ? [help(t("请在 {file} 里删掉 disableAllHooks，或把它改成 false。", { file }))]
      : hook === "off" && remote ? [help(t("遥控器要用这些 hook，但 {file} 里已经没有了。请重新开启。", { file }))] : []));
    const b = open ? [this.#button(t("写入"), () => { this.reading = false; this.#ask("hub_hook", { on: true }); }, "primary"), this.#button(t("取消"), () => set(false))] : [];
    this.bar.replaceChildren(...b);
  }
}
