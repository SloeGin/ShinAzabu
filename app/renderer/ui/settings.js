// F7 · Settings: notifications, sound, weather, language, the view agents open in (chat or terminal) and how many turns
// a chat keeps. Read with
// settings_get and saved with settings_set (the backend keeps them in ~/.config/shinazabu/config.json and applies them
// live: the notifier reads the same object). Notification keys match backend/src/platform/notify.js.

import { Dialog, mk, field, segmented } from "./dialog.js";
import { t, lang, saveLang } from "../i18n.js";

export const MAX_CITY = 80;

/** City for real weather. "" = locate by IP. -> { ok, error? } */
export function validateCity(raw) {
  const c = String(raw ?? "").trim();
  if (/[\u0000-\u001f]/.test(c)) return { ok: false, error: t("城市名只能是一行文字。") };
  if (c.length > MAX_CITY) return { ok: false, error: t("城市名太长了（最多 {max} 个字符）。", { max: MAX_CITY }) };
  return { ok: true };
}

const KIND = () => ({ rain: t("雨"), snow: t("雪"), fog: t("雾") });
// the backend reports fog density in Chinese (data, not UI text)
const FOG = () => ({ light: t("淡"), medium: t("中"), heavy: t("浓") });
/** Status line for state.weather (backend) given whether the switch is on. */
export function weatherLine(w, on = true) {
  if (!on) return t("已关闭：按本地时间换景，不查天气。");
  if (!w) return t("还没拿到天气（断网或找不到城市时按本地时间换景）。");
  const at = new Date(w.at);
  const hhmm = Number.isFinite(at.getTime()) ? t("{time} 更新", { time: `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}` }) : "";
  const fog = w.fog ? (FOG()[w.fog] ?? w.fog) : null;
  const what = w.kind ? KIND()[w.kind] + (fog && w.kind !== "fog" ? t("，有雾（{fog}）", { fog }) : w.kind === "fog" && fog ? t("（{fog}）", { fog }) : "") : t("无雨雪雾");
  const place = (w.place || t("当前位置")) + (w.source === "ip" ? t("（按 IP）") : "");
  return [place, what, hhmm].filter(Boolean).join(" · ");
}

/** The view an agent opens in when it has none of its own: "terminal", else "chat". */
const view = (v) => (v === "terminal" ? "terminal" : "chat");

/** Turns of a chat kept per agent (the backend's posts.js clampHistory reads it the same way). */
export const HISTORY_MIN = 1, HISTORY_MAX = 20, HISTORY_DEFAULT = 5;
export function historyTurns(v) {
  const n = Math.round(Number(v));
  return v != null && v !== "" && typeof v !== "boolean" && Number.isFinite(n) ? Math.min(HISTORY_MAX, Math.max(HISTORY_MIN, n)) : HISTORY_DEFAULT;
}

/** Form values → { error } | { args } (the exact settings_set args). */
export function settingsArgs({ agentView, chatHistory, notifications, sound, realWeather = true, weatherCity = "", language = "en" }) {
  const c = validateCity(weatherCity);
  if (!c.ok) return { error: c.error };
  return { args: { settings: { agentView: view(agentView), chatHistory: historyTurns(chatHistory), notifications: !!notifications, sound: !!sound, realWeather: !!realWeather, weatherCity: String(weatherCity ?? "").trim(), language: language === "zh" ? "zh" : "en" } } };
}

/** The backend's config → form values (absent = on, as the notifier reads them). */
export const formValues = (cfg) => ({
  agentView: view(cfg?.agentView),
  chatHistory: historyTurns(cfg?.chatHistory),
  notifications: cfg?.notifications !== false,
  sound: cfg?.sound !== false,
  realWeather: cfg?.realWeather !== false,
  weatherCity: typeof cfg?.weatherCity === "string" ? cfg.weatherCity : "",
  language: cfg?.language === "zh" ? "zh" : "en", // absent = English
});

/** Shown under the language choice once another language is picked, written in that language. */
export const LANG_HINT = Object.freeze({ en: "The interface reloads in English after saving", zh: "保存后界面会切换成中文并重新加载" });

const isMac = () => /Mac/i.test(globalThis.navigator?.platform ?? "");

/** The Shortcuts tab: { keys: [{keys, what}], mouse: [...] } with this platform's modifier (⌘ on the Mac, Ctrl
 *  elsewhere; drawer switching is Alt off the Mac). Read only: these mirror app.js, nav.js and keys.js. */
export function shortcuts(mac = isMac()) {
  const cmd = (k) => (mac ? `⌘${k}` : `Ctrl+${k}`);
  const sw = mac ? "⌘← / ⌘→" : "Alt+← / Alt+→";
  const fl = mac ? "⌘↑ / ⌘↓" : "Alt+↑ / Alt+↓";
  const alt = (k) => (mac ? `⌘${k}` : `Alt+${k}`);   // Alt off the Mac: Ctrl+W / Ctrl+O stay the shell's
  return {
    keys: [
      { keys: t("按住空格"), what: t("显示所有人的名牌，松开收起") },
      { keys: "Esc", what: t("收起当前抽屉，焦点移到旁边的；有表单或快速环时先关它") },
      { keys: "Shift+Esc", what: t("收起所有展开的抽屉") },
      { keys: alt("W"), what: t("关掉最上面的表单、快速环或抽屉") },
      { keys: alt("O"), what: t("在这层新建空间") },
      { keys: sw, what: t("切到左边 / 右边的抽屉") },
      { keys: fl, what: t("把当前抽屉翻面：对话 ⇄ 终端") },
      { keys: "Enter", what: t("发送消息；Shift+Enter 换行") },
      { keys: "F11", what: t("切换全屏") },
      { keys: "F1", what: t("调试信息") },
    ],
    mouse: [
      { keys: t("拖动"), what: t("转动镜头") },
      { keys: t("右键拖动"), what: t("平移") },
      { keys: t("滚轮"), what: t("缩放") },
      { keys: t("点人或显示器"), what: t("打开他的会话窗") },
      { keys: t("点空间立牌"), what: t("快速环：招人、解雇、关闭；中间找人") },
      { keys: t("点竖条"), what: t("展开那个抽屉并把焦点放进去") },
      { keys: t("把文件拖到会话窗或终端"), what: t("把文件路径插进消息或终端") },
    ],
  };
}

export class SettingsForm extends Dialog {
  /** replay(): Replay welcome tour (the button is there only when given). */
  constructor({ host, request, connected, onSaved, weather = () => null, replay = null, reload = () => globalThis.location?.reload?.() }) {
    super({ host, request, connected, title: t("设置"), cls: "dlg-settings", submitText: t("保存"), drop: "left" });
    this.onSaved = onSaved;
    this.reload = reload;
    this.weather = weather;
    this.loaded = false;

    // three tabs: General (notifications, weather, language), Agent (the view agents open in) and
    // Shortcuts (a read-only list of keys and mouse)
    this.tabBar = mk("div", "dlg-tabs");
    this.tabBar.setAttribute("role", "tablist");
    this.tabs = new Map();
    this.panes = new Map();
    for (const [key, label] of [["general", t("通用")], ["agent", "Agent"], ["keys", t("快捷键")]]) {
      const b = mk("button", "dlg-tab", label);
      Object.assign(b, { type: "button" });
      b.setAttribute("role", "tab");
      b.dataset.tab = key;
      b.addEventListener("click", () => this.showTab(key));
      const pane = mk("div", "dlg-pane");
      pane.setAttribute("role", "tabpanel");
      pane.dataset.tab = key;
      this.tabs.set(key, b);
      this.panes.set(key, pane);
      this.tabBar.append(b);
    }
    // the panes share one grid cell, so the dialog keeps the taller one's height when switching
    const stack = mk("div", "dlg-panes");
    stack.append(...this.panes.values());
    this.body.append(this.tabBar, stack);
    const general = this.panes.get("general"), agent = this.panes.get("agent");

    const sw = (text, hint) => {
      const row = mk("label", "dlg-switch");
      const box = mk("input");
      box.type = "checkbox";
      const txt = mk("span", "dlg-switch-text");
      txt.append(mk("span", "dlg-switch-label", text), mk("span", "dlg-hint", hint));
      row.append(box, txt);
      general.append(row);
      return box;
    };
    general.append(mk("div", "dlg-section", t("提醒")));
    this.notifications = sw(t("系统通知"), t("有人等你批准、或做完了的时候，弹一条系统通知"));
    this.sound = sw(t("声音"), t("同时响一声（等批准和做完是两种声音）"));

    general.append(mk("div", "dlg-section", t("天气")));
    this.realWeather = sw(t("跟随真实天气"), t("窗外的雨、雪、雾跟着所在地此刻的天气；天空和光照仍按本地时间"));
    this.city = mk("input", "dlg-input dlg-city");
    Object.assign(this.city, { type: "text", spellcheck: false, autocomplete: "off", maxLength: MAX_CITY, placeholder: t("留空 = 按 IP 自动定位") });
    this.cityField = field(t("城市"), this.city);
    general.append(this.cityField.row);
    this.weatherEl = mk("div", "dlg-help dlg-weather");
    general.append(this.weatherEl, mk("div", "dlg-help", t("天气来自 Open-Meteo（城市名或坐标会发给它）；不填城市时，你的 IP 会发给 ipapi.co 来定位，每天最多一次。")));
    this.realWeather.addEventListener("change", () => { this.update(); this.refreshWeather(); });

    agent.append(mk("div", "dlg-section", t("Agent 打开时显示")));
    this.viewSeg = segmented([{ value: "chat", label: t("对话") }, { value: "terminal", label: t("终端") }], "chat", () => {});
    agent.append(this.viewSeg.el, mk("div", "dlg-help dlg-view-help", t("只对还没打开过的 agent 生效；之后每个 agent 记住你上次用的视图。")));

    agent.append(mk("div", "dlg-section", t("对话保留轮数")));
    // a slider 1–20 with its value beside it
    this.history = mk("input", "dlg-range");
    Object.assign(this.history, { type: "range", min: String(HISTORY_MIN), max: String(HISTORY_MAX), step: "1", value: String(HISTORY_DEFAULT) });
    this.history.setAttribute("aria-label", t("对话保留轮数"));
    this.historyOut = mk("output", "dlg-range-value");
    const sliderRow = mk("div", "dlg-slider");
    sliderRow.append(this.history, this.historyOut);
    this.history.addEventListener("input", () => this._historyText());
    this._historyText();
    agent.append(sliderRow, mk("div", "dlg-help", t("对话视图里每个 agent 显示最近几轮（一问一答算一轮）。重启或恢复 agent 后，Claude Code、Codex 和 Antigravity 的更早几轮从它们的会话记录里读回；改了之后，已打开的对话马上按新的轮数刷新。")));

    // one grid for both lists, so keys and mouse share the column width
    const list = shortcuts(), dl = mk("dl", "dlg-keys");
    for (const [title, rows] of [[t("键盘"), list.keys], [t("鼠标"), list.mouse]]) {
      dl.append(mk("div", "dlg-section", title));
      for (const r of rows) {
        const dt = mk("dt");
        dt.append(mk("kbd", null, r.keys));
        dl.append(dt, mk("dd", null, r.what));
      }
    }
    this.panes.get("keys").append(dl);

    general.append(mk("div", "dlg-section", t("语言")));
    this.langSeg = segmented([{ value: "en", label: "English" }, { value: "zh", label: "中文" }], lang(), () => this._langHint());
    // the hint appears only once another language is picked, and in that language
    this.langHelp = mk("div", "dlg-help dlg-lang-help");
    general.append(this.langSeg.el, this.langHelp);
    this._langHint();
    if (replay) {
      general.append(mk("div", "dlg-section", t("新手引导")));
      const b = mk("button", "btn ghost dlg-replay", t("重新播放新手引导"));
      b.type = "button";
      b.addEventListener("click", () => replay());
      general.append(b, mk("div", "dlg-help", t("窗口会换成欢迎层，走一遍引导；结束后回到这里。")));
    }
    this.showTab("general");
    for (const b of [this.notifications, this.sound]) b.addEventListener("change", () => this.update());
  }

  _historyText() { this.historyOut.textContent = t("{n} 轮", { n: this.history.value }); }
  showTab(key) {
    this.tab = key;
    for (const [k, b] of this.tabs) { b.classList.toggle("on", k === key); b.setAttribute("aria-selected", String(k === key)); }
    for (const [k, p] of this.panes) p.hidden = k !== key;
  }
  _langHint() {
    const v = this.langSeg.value;
    this.langHelp.textContent = v !== lang() ? LANG_HINT[v] ?? "" : "";
    this.langHelp.hidden = !this.langHelp.textContent;
  }

  /** Open and read the current settings (the form is disabled until they arrive). */
  async open() {
    this.show();
    this.subEl.textContent = t("存在 ~/.config/shinazabu/config.json");
    return this.load();
  }
  async load() {
    this.loaded = false;
    this.note(t("正在读取设置…"));
    this.update();
    const token = this.loadToken = {};
    try {
      const cfg = await this.request("settings_get", {});
      if (token !== this.loadToken) return false;
      this.fill(formValues(cfg));
      this.loaded = true;
      this.note("");
      this.update();
      return true;
    } catch (err) {
      if (token !== this.loadToken) return false;
      this.note(t("读不到设置：{m}", { m: err.message }), "err");
      this.update();
      return false;
    }
  }
  fill(v) {
    this.viewSeg.set(v.agentView ?? "chat");
    this.history.value = String(historyTurns(v.chatHistory));
    this._historyText();
    this.notifications.checked = v.notifications;
    this.sound.checked = v.sound;
    this.realWeather.checked = v.realWeather;
    this.city.value = v.weatherCity;
    this.langSeg.set(v.language ?? "en");
    this._langHint();
    this.refreshWeather();
  }
  /** The status line under Weather (also called by app.js when state.weather changes). */
  refreshWeather() { if (this.weatherEl) this.weatherEl.textContent = weatherLine(this.weather(), this.realWeather.checked); }
  values() { return { agentView: this.viewSeg.value, chatHistory: Number(this.history.value), notifications: this.notifications.checked, sound: this.sound.checked, realWeather: this.realWeather.checked, weatherCity: this.city.value, language: this.langSeg.value }; }
  blocked() { return !this.loaded; }
  update() {
    super.update();
    if (!this.realWeather) return;
    for (const el of [this.notifications, this.sound, this.realWeather, this.history, ...this.viewSeg.buttons.values(), ...this.langSeg.buttons.values()]) el.disabled = !this.loaded || this.busy;
    this.city.disabled = !this.loaded || this.busy || !this.realWeather.checked;
  }
  /** A restarted backend may have other settings on disk: read them again unless the person is editing. */
  reconnected() { if (this.isOpen && !this.loaded) this.load(); else super.reconnected(); }
  collect() {
    const v = settingsArgs(this.values());
    return v.error ? v : { op: "settings_set", args: v.args, progress: t("正在保存…") };
  }
  done(value, plan) {
    this.close();
    this.onSaved?.(formValues(value));
    // a changed language: remember it for the next start and rebuild every panel in it
    const next = plan?.args?.settings?.language;
    if (next && next !== lang()) { saveLang(next); this.reload(); }
  }
  failed(err) { this.note(t("没有保存：{m}", { m: err.message }), "err"); }
}
