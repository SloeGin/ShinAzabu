// New floor: add a remote machine (each machine is one floor of the office). The ssh-config hosts not added yet are offered
// as one-click choices, or the person types an ssh target; the backend runs `hc machine add`. A machine that needs a
// password, a new host key or herdr-core installed can't be added from here: the error carries the command to run in
// the person's own terminal, with a button that copies it. Text: textContent only.

import { Dialog, mk, btn, field } from "./dialog.js";
import { t } from "../i18n.js";

export const MAX_TARGET = 200;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const TARGET_RE = /^[^\s'"`$;&|<>\\]+$/;

/** Form values → { error } | { args } (the exact add_machine args). Same rules as the backend's checkAdd. */
export function floorArgs({ target, name }) {
  const tgt = String(target ?? "").trim(), n = String(name ?? "").trim();
  if (!tgt) return { error: t("写一个 ssh 目标：~/.ssh/config 里的 Host，或 用户@地址。") };
  if (tgt.length > MAX_TARGET || !TARGET_RE.test(tgt) || tgt.startsWith("-")) return { error: t("ssh 目标里不能有空格、引号或 shell 符号，也不能以 - 开头。") };
  if (n && !NAME_RE.test(n)) return { error: t("名字只能用字母、数字、点、下划线和 -（最多 40 个字符）。") };
  return { args: { target: tgt, ...(n ? { name: n } : {}) } };
}
/** The command the backend's error suggests ("…run: hc machine add …"), or null. */
export const suggestedCommand = (msg) => /(hc machine add [^\s。]+(?: [^\s。]+)*)/.exec(String(msg ?? ""))?.[1] ?? null;

export class NewFloorForm extends Dialog {
  /** onAdded({ name, target }) after the machine was added. */
  constructor({ host, request, connected, onAdded }) {
    super({ host, request, connected, title: t("新楼层"), cls: "dlg-floor", submitText: t("加上这台机器"), drop: "center" });
    this.onAdded = onAdded;
    this.hostsRow = mk("div", "dlg-seg dlg-hosts");
    this.hostsField = field(t("ssh 配置里的机器"), this.hostsRow, t("点一下填进下面；已经加过的不再列出"));
    this.body.append(this.hostsField.row);
    this.target = mk("input", "dlg-input dlg-target");
    Object.assign(this.target, { type: "text", spellcheck: false, autocomplete: "off", maxLength: MAX_TARGET, placeholder: t("例：buildbox 或 me@10.0.0.21:2222") });
    this.target.setAttribute("autocapitalize", "off");
    this.body.append(field(t("ssh 目标"), this.target, t("~/.ssh/config 里的 Host，或 用户@地址[:端口]")).row);
    this.name = mk("input", "dlg-input dlg-name");
    Object.assign(this.name, { type: "text", spellcheck: false, autocomplete: "off", maxLength: 40, placeholder: t("可选：留空就用地址里的主机名") });
    this.body.append(field(t("名字"), this.name, t("这一层楼的名字（楼层标签上显示的就是它）")).row);
    this.body.append(mk("div", "dlg-help", t("每台机器是办公室的一层楼。需要密码、确认主机指纹或安装 herdr-core 的机器，这里会告诉你在自己终端里要运行的命令。")));
  }
  async open() {
    this.target.value = ""; this.name.value = ""; this.note("");
    this.show();
    this.subEl.textContent = t("添加一台远程机器（ssh）");
    this.target.focus({ preventScroll: true });
    this.hostsRow.replaceChildren(mk("span", "dlg-hint", t("正在读取 ~/.ssh/config…")));
    try {
      const r = await this.request("ssh_hosts", {});
      this._hosts(Array.isArray(r?.hosts) ? r.hosts : []);
    } catch (err) { this.hostsRow.replaceChildren(mk("span", "dlg-hint", t("读不到 ssh 配置：{m}", { m: err.message }))); }
  }
  _hosts(list) {
    if (!list.length) { this.hostsRow.replaceChildren(mk("span", "dlg-hint", t("没有可加的了（ssh 配置里的都加过，或没有 ssh 配置）"))); return; }
    const frag = document.createDocumentFragment();
    for (const h of list) {
      const b = btn("dlg-seg-btn", h, t("用 {h}", { h }));
      b.addEventListener("click", () => { this.target.value = h; for (const x of this.hostsRow.children) x.classList.toggle("on", x === b); this.target.focus({ preventScroll: true }); });
      frag.append(b);
    }
    this.hostsRow.replaceChildren(frag);
  }
  collect() {
    const v = floorArgs({ target: this.target.value, name: this.name.value });
    return v.error ? v : { op: "add_machine", args: v.args, progress: t("正在连接并添加…（最多 90 秒）") };
  }
  done(value) { this.close(); this.onAdded?.(value); }
  failed(err) {
    this.note(err.message, "err");
    const cmd = suggestedCommand(err.message);
    if (!cmd) return;
    const copy = btn("btn dlg-copy", t("复制命令"), cmd);
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(cmd); copy.textContent = t("已复制"); } catch { copy.textContent = t("复制不了，请手动选中"); }
    });
    this.noteEl.append(" ", copy);
  }
}
