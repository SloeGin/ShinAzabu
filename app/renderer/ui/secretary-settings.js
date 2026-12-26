// Settings → Secretary: a live tab like Mods. Every change is sent at once as its own op (secretary_set / secretary_open /
// secretary_clear), never by the form's Save. What it shows is what the world says (state.secretary), but for an agent type
// just picked and not there yet; a refused op leaves every control as it was, and the refusal goes to the form's note.

import { mk, btn, segmented, isTransport } from "./dialog.js";
import { GUARD_MS } from "./dock.js";
import { APPS } from "./new_room.js";
import { t } from "../i18n.js";

const TYPES = APPS.filter((a) => a.value !== "shell");
const STATUS = () => ({ off: t("没有运行"), starting: t("正在启动…"), ready: t("已就绪"), failed: t("启动失败") });
const CLEARS = () => [
  { what: "soul", label: t("清空灵魂"), confirm: t("确认清空"), warn: t("再点一次：灵魂恢复成默认文字，TA 之后用一个新会话。") },
  { what: "memory", label: t("清空记忆"), confirm: t("确认清空"), warn: t("再点一次：记忆清空，TA 之后用一个新会话。") },
  { what: "records", label: t("删除全部记录"), confirm: t("确认删除"), warn: t("再点一次：删掉全部备份记录、standup 报告和没做完的条目，TA 之后用一个新会话。") },
];

export class SecretarySettings {
  /** request(op, args); getState() → the world; note(text, kind): the form's note line; connected(): bool. */
  constructor({ request, getState, note, connected = () => true, now = () => Date.now() }) {
    Object.assign(this, { request, getState, note, connected, now });
    this.choice = null; this.choosing = 0;   // the type picked here until the world shows it; its ops on their way
    this.asking = null;   // the clear that waits for its second click
    this.askedAt = 0; this.armed = false;
    const el = this.el = mk("div", "sec-settings");
    const help = (cls, text) => mk("div", `dlg-help ${cls}`, text);
    this.none = help("sec-none", t("这个后台还没有秘书功能。"));

    const row = mk("label", "dlg-switch");
    this.box = mk("input", "sec-enable");
    this.box.type = "checkbox";
    const txt = mk("span", "dlg-switch-text");
    txt.append(mk("span", "dlg-switch-label", t("打开秘书")), mk("span", "dlg-hint", t("只有在「空间」列表里打开了开关的空间会被备份，而且只从打开的那一刻起。")));
    row.append(this.box, txt);
    this.box.addEventListener("change", () => {
      const enabled = this.box.checked;
      this.box.checked = !enabled;   // the world's update moves it
      // the type goes along: it may be the preselected one, or one picked a moment ago
      this._send("secretary_set", enabled ? { app: this._type(), enabled } : { enabled });
    });

    this.seg = segmented(TYPES.map(({ value, label, title }) => ({ value, label, title })), null, (app) => this._choose(app));
    // not dialog.js's field(): that is a <label>, and a click on its text would press the first button in it
    const type = mk("div", "dlg-field");
    type.append(mk("span", "dlg-label", t("Agent 类型")), this.seg.el);
    this.status = help("sec-status");
    this.status.setAttribute("role", "status");
    this.error = help("sec-error");
    this.trust = help("sec-trust", t("用 Claude Code 时，第一次启动会问是否信任这个文件夹：要在终端视图里接受，接受之后，TA 才有权直接修改自己文件夹里的文件。"));

    const acts = (...buttons) => { const d = mk("div", "sec-acts"); d.append(...buttons); return d; };
    const button = (act, text) => { const b = btn("btn ghost", text); b.dataset.act = act; return b; };
    this.opens = [button("folder", t("打开文件夹")), button("soul-edit", t("编辑灵魂"))];
    this.opens[0].addEventListener("click", () => this._send("secretary_open", { what: "folder" }));
    this.opens[1].addEventListener("click", () => this._send("secretary_open", { what: "soul" }));
    this.clears = CLEARS().map((c) => {
      const b = button(`clear-${c.what}`, c.label);
      b.addEventListener("click", () => this._clear(c.what));
      b.addEventListener("keydown", (e) => { if (e.repeat) e.preventDefault(); });   // a held key would get past GUARD_MS
      return { ...c, b };
    });
    this.warn = mk("div", "dock-note err sec-warn");
    this.warn.id = "sec-warn";

    this.typeHint = help("sec-type-hint", t("打开着的时候换类型，会结束正在运行的 agent，换成新的；灵魂和记忆保留。"));

    el.append(this.none, type, this.typeHint, row,
      this.status, this.error, this.trust, acts(...this.opens), acts(...this.clears.map((c) => c.b)), this.warn,
      help("sec-logs", t("清空和删除不会删掉 agent 程序自己的会话记录。")),
      help("sec-sandbox", t("TA 以你的身份运行：办公室只把允许的材料交给 TA，但这不是沙箱。")));
  }

  _info() { return this.getState()?.secretary ?? null; }
  /** The type on screen: the one just picked, else the saved one, else the first of the list (not saved by being shown). */
  _type() { return this.choice ?? this._info()?.app ?? TYPES[0].value; }

  async _choose(app) {
    this.choice = app; this.choosing++;
    const ok = await this._send("secretary_set", { app });
    this.choosing--;
    if (!ok && this.choice === app) this.choice = null;
    this.render();
  }

  render() {
    const s = this._info(), on = s?.enabled === true, off = !s || !this.connected();
    // the reply can come before the world does: the pick stands until the world has shown it
    if (!this.choosing && s?.app === this.choice) this.choice = null;
    const app = s ? this._type() : null;
    const text = (node, value) => { if (node.textContent !== value) node.textContent = value; node.hidden = !value; };
    this.none.hidden = !!s;
    this.box.checked = on;
    this.box.disabled = off;
    this.typeHint.hidden = !on;
    this.seg.set(app);
    for (const b of this.seg.buttons.values()) b.disabled = off;
    text(this.status, s ? t("状态：{s}", { s: STATUS()[s.status] ?? String(s.status ?? "") }) : "");
    text(this.error, s?.error ? String(s.error) : "");
    this.trust.hidden = app !== "claude";
    for (const b of this.opens) b.disabled = off;
    let warn = "";
    for (const c of this.clears) {
      const asking = this.asking === c.what;
      c.b.disabled = off;
      text(c.b, asking ? c.confirm : c.label);
      c.b.classList.toggle("danger", asking);
      c.b.classList.toggle("arming", asking && !this.armed);
      if (asking) { warn = c.warn; c.b.setAttribute("aria-describedby", this.warn.id); }
      else c.b.removeAttribute("aria-describedby");
    }
    text(this.warn, warn);
  }

  /** The first click asks, the second one (GUARD_MS to GUARD_MS + 4 s later, as Close in the spaces list) clears. */
  _clear(what) {
    if (this.asking === what) {
      if (this.now() - this.askedAt < GUARD_MS) return;
      this.forget();
      this._send("secretary_clear", { what });
      return;
    }
    this.forget();
    this.asking = what; this.askedAt = this.now();
    this.armTimer = setTimeout(() => { this.armed = true; this.render(); }, GUARD_MS);
    this.expireTimer = setTimeout(() => { this.forget(); this.render(); }, GUARD_MS + 4000);
    this.render();
  }
  /** Also when Settings is opened anew: a question does not outlive the panel it was asked in. */
  forget() {
    this.asking = null; this.armed = false;
    clearTimeout(this.armTimer); clearTimeout(this.expireTimer);
  }

  /** No lock: the backend runs these one after the other, and a slow start must not keep the switch from going off. */
  async _send(op, args) {
    this.note("", "");
    this.render();
    try {
      await this.request(op, args);
      return true;
    } catch (err) {
      const m = String(err?.message ?? err);
      this.note(isTransport(err) ? t("连接中断，不确定是否改成（{m}）", { m }) : t("没有改成：{m}", { m }), "err");
      return false;
    } finally { this.render(); }
  }
}
