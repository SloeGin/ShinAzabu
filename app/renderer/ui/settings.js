// F7 · Settings: notifications, sound, weather, language, the view agents open in (chat or terminal) and how many turns
// a chat keeps. Read with
// settings_get and saved with settings_set (the backend keeps them in ~/.config/shinazabu/config.json and applies them
// live: the notifier reads the same object). Notification keys match backend/src/platform/notify.js.

import { Dialog, mk, btn, field, segmented } from "./dialog.js";
import { t, lang, saveLang, said } from "../i18n.js";
import { themePicker } from "./theme-picker.js";
import { youPicker } from "./you-picker.js";
import { youId } from "../you.js";
import { THEMES, DEFAULT_THEME } from "../themes/index.js";
import { themeId, saveTheme } from "../theme-choice.js";
import { SecretarySettings } from "./secretary-settings.js";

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
export function settingsArgs({ agentView, chatHistory, notifications, sound, realWeather = true, weatherCity = "", language = "en", theme = DEFAULT_THEME, you = "" }) {
  const c = validateCity(weatherCity);
  if (!c.ok) return { error: c.error };
  return { args: { settings: { agentView: view(agentView), chatHistory: historyTurns(chatHistory), notifications: !!notifications, sound: !!sound, realWeather: !!realWeather, weatherCity: String(weatherCity ?? "").trim(), language: language === "zh" ? "zh" : "en", theme: String(theme), you: youId(you) } } };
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
  theme: themeId({ themes: THEMES, saved: cfg?.theme }),
  you: youId(cfg?.you),                            // absent = no figure
});

/** Shown under the language choice once another language is picked, written in that language. */
export const LANG_HINT = Object.freeze({ en: "The interface reloads in English after saving", zh: "保存后界面会切换成中文并重新加载" });

const isMac = () => /Mac/i.test(globalThis.navigator?.platform ?? "");

/** The Shortcuts tab: { keys: [{keys, what}], mouse: [...] } with this platform's modifier (⌘ on the Mac, Ctrl
 *  elsewhere; drawer switching is Alt off the Mac). Read only: these mirror app.js, nav.js and keys.js. */
export function shortcuts(mac = isMac()) {
  const cmd = (k) => (mac ? `⌘${k}` : `Ctrl+${k}`);
  const sw = mac ? "⌘← / ⌘→" : "Alt+← / Alt+→";
  const alt = (k) => (mac ? `⌘${k}` : `Alt+${k}`);   // Alt off the Mac: Ctrl+W / Ctrl+O stay the shell's
  return {
    keys: [
      { keys: t("按住空格"), what: t("显示所有人的名牌，松开收起") },
      { keys: alt("↓"), what: t("收起当前抽屉，焦点移到旁边的") },
      { keys: "Esc", what: t("关闭表单、快速环或列表") },
      { keys: mac ? "Shift+⌘↓" : "Shift+Alt+↓", what: t("收起所有展开的抽屉") },
      { keys: alt("W"), what: t("关掉最上面的表单、快速环或抽屉") },
      { keys: alt("O"), what: t("在这层新建空间") },
      { keys: sw, what: t("切到左边 / 右边的抽屉") },
      { keys: alt("↑"), what: t("把当前抽屉翻面：对话 ⇄ 终端") },
      { keys: "Enter", what: t("发送消息；Shift+Enter 换行") },
      { keys: "F11", what: t("切换全屏") },
      { keys: "F1", what: t("调试信息") },
    ],
    mouse: [
      { keys: t("拖动"), what: t("转动镜头") },
      { keys: t("右键拖动"), what: t("平移") },
      { keys: t("滚轮"), what: t("缩放") },
      { keys: t("点人或显示器"), what: t("打开他的会话窗") },
      { keys: t("点空间立牌"), what: t("快速环：找人、解雇、关闭、招人") },
      { keys: t("点竖条"), what: t("展开那个抽屉并把焦点放进去") },
      { keys: t("把文件拖到会话窗或终端"), what: t("把文件路径插进消息或终端") },
    ],
  };
}

// ---- Mods: a live tab. Every change is sent at once as its own op (mod_set / mod_rescan / mod_open_folder); none of it
// goes through the form's Save (settings_set never carries `mods`).

export const MOD_AREAS = Object.freeze(["near", "meeting"]);
export const MOD_LOG_LINES = 5;
const STATUS = () => ({ running: t("运行中"), stopped: t("已停止"), failed: t("失败"), invalid: t("无效") });
const modIconSrc = (m) => (typeof m.icon === "string" && m.icon && !m.icon.split(/[\\/]/).includes("..") ? `shinazabu-mod://${m.id}/${m.icon}` : null);

/**
 * One mod's row model from the world entry and the renderer's area results (id → { fits } | { error }; never pruned,
 * so only a mod in the world with an area model reads it). theme: names the areas. areas: null (no area model) | { options, value, measured, error }.
 */
export function modRow(m, results, theme) {
  const res = m.manifestArea ? results?.get?.(m.id) ?? null : null;
  let areas = null;
  if (m.manifestArea && m.status !== "invalid") {
    const measured = !!res;
    // the office loads a model only once the mod has an area: before that, both areas are offered and the scene checks
    const fits = res?.error ? [] : Array.isArray(res?.fits) ? MOD_AREAS.filter((a) => res.fits.includes(a)) : MOD_AREAS;
    const value = MOD_AREAS.includes(m.area) ? m.area : "";
    const options = [{ value: "", label: t("不放") }];
    for (const a of MOD_AREAS) {
      if (fits.includes(a)) options.push({ value: a, label: said(theme.slotNames[a]) });
      else if (a === value) options.push({ value: a, label: t("{area}（放不下）", { area: said(theme.slotNames[a]) }) });
    }
    areas = { options, value, measured };
  }
  return {
    id: m.id, name: String(m.name ?? m.id), version: String(m.version ?? ""), icon: modIconSrc(m),
    status: STATUS()[m.status] ?? String(m.status ?? ""), invalid: m.status === "invalid",
    reason: m.reason ? String(m.reason) : "", log: (Array.isArray(m.log) ? m.log : []).slice(-MOD_LOG_LINES).map(String),
    error: res?.error ? String(res.error) : "", enabled: m.enabled === true, consented: m.consented === true, areas,
  };
}

export class SettingsForm extends Dialog {
  /** replay(): Replay welcome tour (the button is there only when given). theme: the one on screen; themes: the office's own; imports: the themes folder (theme-picker.js). */
  constructor({ host, request, connected, onSaved, weather = () => null, replay = null, mods = () => [], areaResults = () => null, getState = () => null, theme = THEMES[DEFAULT_THEME], themes = THEMES, imports = null, reload = () => globalThis.location?.reload?.() }) {
    super({ host, request, connected, title: t("设置"), cls: "dlg-settings", submitText: t("保存"), drop: "left" });
    this.onSaved = onSaved;
    this.theme = theme;
    this.reload = reload;
    this.weather = weather;
    this.mods = mods;
    this.areaResults = areaResults;
    this.loaded = false;
    this.consentFor = null;   // the mod whose consent text is showing
    this.modsBusy = false;    // a mod op in flight

    // the tabs: General (notifications, weather, language), Theme (when there is something to choose), Agent (the view agents open in), Secretary (live:
    // secretary-settings.js), Mods (live: enable, consent, area, status) and Shortcuts (a read-only list of keys and mouse)
    this.tabBar = mk("div", "dlg-tabs");
    this.tabBar.setAttribute("role", "tablist");
    this.tabs = new Map();
    this.panes = new Map();
    const themed = !!imports || Object.keys(themes).length > 1;
    for (const [key, label] of [["general", t("通用")], ...(themed ? [["theme", t("主题")]] : []), ["you", t("你")], ["agent", "Agent"], ["secretary", t("秘书")], ["mods", t("模组")], ["keys", t("快捷键")]]) {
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
    // the hint appears only once another theme is picked
    this.themes = themes;
    this.imports = imports;
    this.themeSeg = themed ? themePicker({ themes, value: theme.id, imports, onChange: () => this._themeHint() }) : null;
    this.themeHelp = mk("div", "dlg-help dlg-theme-help", t("保存后窗口会用新主题重新加载；正在运行的 agent 不受影响"));
    if (this.themeSeg) { this.panes.get("theme").append(this.themeHelp, this.themeSeg.el); this._themeHint(); }
    this.youPick = youPicker({ onChange: () => this.update() });
    this.panes.get("you").append(mk("div", "dlg-help", t("你在办公室里的样子。打开一个 agent 的会话窗，你会走到他身边。")), this.youPick.el);
    general.append(mk("div", "dlg-section", t("提醒")));
    this.notifications = sw(t("系统通知"), t("有人等你批准、或做完了的时候，弹一条系统通知"));
    this.sound = sw(t("声音"), t("同时响一声（等批准和做完是两种声音）"));

    general.append(mk("div", "dlg-section", t("天气")));
    this.realWeather = sw(t("跟随真实天气"), said(theme.weatherHint));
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
    agent.append(sliderRow);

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

    const modsPane = this.panes.get("mods");
    const bar = mk("div", "mods-bar");
    this.openFolderBtn = btn("btn ghost", t("打开模组文件夹"));
    this.rescanBtn = btn("btn ghost", t("重新扫描"));
    this.openFolderBtn.addEventListener("click", () => this._modOp("mod_open_folder", {}, false));
    this.rescanBtn.addEventListener("click", () => this._modOp("mod_rescan", {}));
    bar.append(this.openFolderBtn, this.rescanBtn);
    this.modsNote = mk("div", "dlg-check mods-note");
    this.modsNote.setAttribute("role", "status");
    this.modsList = mk("div", "mods-list");
    modsPane.append(bar, this.modsNote, this.modsList);

    this.secretary = new SecretarySettings({ request, getState, connected: () => this.connected(), note: (text, kind) => this.note(text, kind) });
    this.panes.get("secretary").append(this.secretary.el);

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
    if (key === "mods") this.renderMods();
    if (key === "secretary") this.secretary.render();
  }
  _themeHint() { this.themeHelp.hidden = !this.themeSeg || this.themeSeg.value === this.theme.id; }
  _langHint() {
    const v = this.langSeg.value;
    this.langHelp.textContent = v !== lang() ? LANG_HINT[v] ?? "" : "";
    this.langHelp.hidden = !this.langHelp.textContent;
  }

  /** Open and read the current settings (the form is disabled until they arrive). */
  async open() {
    this.show();
    this.subEl.textContent = t("存在 ~/.config/shinazabu/config.json");
    this.consentFor = null;
    this.modsNote.textContent = "";
    this.renderMods();
    this.secretary.forget();
    this.secretary.render();
    if (this.imports) this.themeSeg.rescan();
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
      this.fill({ ...formValues(cfg), theme: cfg?.theme === this.theme.id ? this.theme.id : themeId({ themes: this.themes, saved: cfg?.theme }) });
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
    this.themeSeg?.set(v.theme ?? this.theme.id);
    this.youPick.set(v.you ?? "");
    this._themeHint();
    this._langHint();
    this.refreshWeather();
  }
  /** The status line under Weather (also called by app.js when state.weather changes). */
  refreshWeather() { if (this.weatherEl) this.weatherEl.textContent = weatherLine(this.weather(), this.realWeather.checked); }
  values() { return { agentView: this.viewSeg.value, chatHistory: Number(this.history.value), notifications: this.notifications.checked, sound: this.sound.checked, realWeather: this.realWeather.checked, weatherCity: this.city.value, language: this.langSeg.value, theme: this.themeSeg?.value ?? this.theme.id, you: this.youPick.value }; }
  blocked() { return !this.loaded; }
  update() {
    super.update();
    if (!this.realWeather) return;
    this.secretary?.render();
    for (const el of [this.notifications, this.sound, this.realWeather, this.history, ...this.viewSeg.buttons.values(), ...this.youPick.buttons.values(), ...this.langSeg.buttons.values()]) el.disabled = !this.loaded || this.busy;
    this.city.disabled = !this.loaded || this.busy || !this.realWeather.checked;
    this.renderMods();
  }

  // ---- Mods tab
  /** Send one mod op now (not part of Save); a refusal shows in the tab. The control that sent it has already gone
   *  back to what the world says (the world's update moves it), and nothing is rebuilt here, so it keeps the focus.
   *  lock: one at a time (opening the folder changes nothing, so it does not lock). */
  async _modOp(op, args, lock = true) {
    if ((lock && this.modsBusy) || !this.connected()) return false;
    if (lock) { this.modsBusy = true; this.modsList.setAttribute("aria-busy", "true"); }
    this.modsNote.textContent = ""; this.modsNote.className = "dlg-check mods-note";
    try {
      await this.request(op, args);
      return true;
    } catch (err) {
      this.modsNote.textContent = t("没有改成：{m}", { m: String(err?.message ?? err) });
      this.modsNote.className = "dlg-check mods-note err";
      return false;
    } finally {
      if (lock) { this.modsBusy = false; this.modsList.removeAttribute("aria-busy"); }
      this.renderMods();
    }
  }
  _enable(row, on) {
    if (!on) { this.consentFor = null; return this._modOp("mod_set", { id: row.id, enabled: false }); }
    if (row.consented) return this._modOp("mod_set", { id: row.id, enabled: true });
    this.consentFor = row.id;   // first enable: say what the mod can do, then Enable / Cancel
    this.renderMods();
    return false;
  }
  /** Bring the list in line with the world, in place: rows are keyed by mod id; text (icon, name, version, status,
   *  reason, error, log) is updated where it is; a row's controls are rebuilt only when its own control fields change;
   *  rows are added / removed only when the set of mods changes. So a log line from one mod never closes another's
   *  select or takes its focus. Offline only disables the controls (not rebuilt). */
  renderMods() {
    if (!this.modsList) return;
    const list = this.mods?.(), mods = Array.isArray(list) ? list : [];
    if (this.consentFor && !mods.some((m) => m.id === this.consentFor && m.consented !== true && m.status !== "invalid")) this.consentFor = null;
    const results = this.areaResults?.();
    const rows = mods.map((m) => modRow(m, results, this.theme));
    const off = !this.connected();
    this.openFolderBtn.disabled = this.rescanBtn.disabled = off;
    this._rows ??= new Map();
    const ids = new Set(rows.map((r) => r.id));
    for (const [id, v] of this._rows) if (!ids.has(id)) { v.el.remove(); this._rows.delete(id); }
    if (!rows.length) {
      if (!this.emptyEl) this.emptyEl = mk("div", "dlg-help mods-empty", t("还没有模组。把模组放进 {dir}（每个模组一个文件夹），再点“重新扫描”；怎么写模组见 docs/mods.md。", { dir: "~/.config/shinazabu/mods" }));
      if (this.emptyEl.parentNode !== this.modsList) this.modsList.append(this.emptyEl);
      return;
    }
    this.emptyEl?.remove();
    let prev = null;
    for (const r of rows) {
      let v = this._rows.get(r.id);
      if (!v) { v = this._modRowEl(r.id); this._rows.set(r.id, v); }
      this._fillRow(v, r, off);
      // keep the world's order, moving only a row that is out of place
      const want = prev ? prev.nextSibling : this.modsList.firstChild;
      if (want !== v.el) this.modsList.insertBefore(v.el, want);
      prev = v.el;
    }
  }
  /** A row's fixed skeleton: { el, icon, name, version, status, sw, reason, error, ctl, log, ctlSig, logSig }. */
  _modRowEl(id) {
    const el = mk("div", "mod-row");
    el.dataset.id = id;
    const head = mk("div", "mod-head");
    const icon = mk("span", "mod-icon-slot");
    const titles = mk("div", "mod-titles");
    const line = mk("div", "mod-line");
    const name = mk("span", "mod-name"), version = mk("span", "mod-version"), status = mk("span", "mod-status");
    line.append(name, version);
    titles.append(line, status);
    const sw = mk("label", "mod-switch");
    head.append(icon, titles, sw);
    const reason = mk("div", "mod-reason"), error = mk("div", "mod-error"), ctl = mk("div", "mod-ctl"), log = mk("ul", "mod-log");
    el.append(head, reason, error, ctl, log);
    return { el, icon, name, version, status, sw, reason, error, ctl, log, ctlSig: null, logSig: null, iconSig: undefined };
  }
  _fillRow(v, r, off) {
    v.el.className = `mod-row mod-${r.invalid ? "invalid" : "ok"}`;
    if (v.iconSig !== r.icon) {
      v.iconSig = r.icon;
      if (r.icon) { const img = mk("img", "mod-icon"); img.alt = ""; img.src = r.icon; v.icon.replaceChildren(img); }
      else v.icon.replaceChildren(mk("span", "mod-icon mod-icon-none"));
    }
    const text = (node, s) => { if (node.textContent !== s) node.textContent = s; node.hidden = !s; };
    text(v.name, r.name); v.name.hidden = false;
    text(v.version, r.version);
    text(v.status, r.status); v.status.hidden = false;
    v.status.classList.toggle("invalid", r.invalid);
    text(v.reason, r.reason);
    text(v.error, r.error ? t("区域模型没加载：{m}", { m: r.error }) : "");
    const logSig = JSON.stringify(r.log);
    if (v.logSig !== logSig) { v.logSig = logSig; v.log.replaceChildren(...r.log.map((l) => mk("li", null, l))); }
    v.log.hidden = !r.log.length;
    const consent = this.consentFor === r.id;
    const ctlSig = JSON.stringify([r.enabled, r.consented, r.invalid, r.areas, consent, consent ? r.name : null]);
    if (v.ctlSig !== ctlSig) { v.ctlSig = ctlSig; this._buildControls(v, r, consent); }
    for (const c of v.el.querySelectorAll(".mod-enable, .mod-area, .mod-consent-ok")) c.disabled = off || (c.classList.contains("mod-enable") && r.invalid);
  }
  /** The row's switch, consent box and area select, for this row's current control fields. */
  _buildControls(v, r, consent) {
    const box = mk("input", "mod-enable");
    box.type = "checkbox";
    box.checked = r.enabled;
    box.setAttribute("aria-label", t("启用 {name}", { name: r.name }));
    box.addEventListener("change", () => { const on = box.checked; box.checked = r.enabled; this._enable(r, on); });
    v.sw.replaceChildren(box, mk("span", null, t("启用")));
    const parts = [];
    if (consent) {
      const c = mk("div", "mod-consent");
      c.append(mk("div", "mod-consent-text", t("启用后，{name} 以你的身份在本机运行，可以用：它自己的文件夹、网络（TCP，你能连上的地址它都能连）、收件箱条目、系统通知。本机套接字和其他进程由模组进程里的一道检查挡住，不是系统沙箱：只启用你信任的模组。", { name: r.name })));
      const ok = btn("btn primary mod-consent-ok", t("启用")), no = btn("btn ghost mod-consent-cancel", t("取消"));
      ok.addEventListener("click", () => { this.consentFor = null; this.renderMods(); this._modOp("mod_set", { id: r.id, enabled: true, consent: true }); });
      no.addEventListener("click", () => { this.consentFor = null; this.renderMods(); });
      const acts = mk("div", "mod-consent-acts");
      acts.append(no, ok);
      c.append(acts);
      parts.push(c);
    }
    if (r.areas) {
      const sel = mk("select", "dlg-input mod-area");
      for (const o of r.areas.options) { const opt = mk("option", null, o.label); opt.value = o.value; sel.append(opt); }
      sel.value = r.areas.value;
      sel.addEventListener("change", () => { const val = sel.value; sel.value = r.areas.value; this._modOp("mod_set", { id: r.id, area: val || null }); });
      const f = field(t("区域"), sel);
      f.row.classList.add("mod-area-row");
      parts.push(f.row);
      if (!r.areas.measured) parts.push(mk("div", "dlg-hint mod-area-hint", t("模型放进区域后才量尺寸；放不下就不会出现。")));
    }
    v.ctl.replaceChildren(...parts);
  }
  /** A restarted backend may have other settings on disk: read them again unless the person is editing. */
  reconnected() { if (this.isOpen && !this.loaded) this.load(); else super.reconnected(); }
  async collect() {
    const v = settingsArgs(this.values()), id = this.themeSeg?.value;
    // a theme the person added: main asks the person, in a window of the system's own
    if (!v.error && id !== this.theme.id && this.themeSeg?.imported(id)) {
      const a = await this.imports.pick(id);
      if (a !== "use") { this.themeSeg.set(this.theme.id); this._themeHint(); return { error: a?.check ? t("雇了一个 agent 来检查。看完它的报告，再回来选这个主题") : a?.refused ? t("用不了这个主题：{why}", { why: a.refused }) : t("没有换主题，设置还没保存") }; }
    }
    return v.error ? v : { op: "settings_set", args: v.args, progress: t("正在保存…") };
  }
  done(value, plan) {
    this.close();
    this.onSaved?.(formValues(value));
    // a changed language: remember it for the next start and rebuild every panel in it
    const next = plan?.args?.settings?.language;
    const look = plan?.args?.settings?.theme, other = !!this.themeSeg && !!look && look !== this.theme.id;
    if (other) saveTheme(look);
    if (next && next !== lang()) { saveLang(next); this.reload(); } else if (other) this.reload();
  }
  failed(err) { this.note(t("没有保存：{m}", { m: err.message }), "err"); }
}
