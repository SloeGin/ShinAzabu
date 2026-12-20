// F7 · New space and hire. New space: machine → folder (list_dirs completion as you type, plus recent folders and
// ~/workspace repos from the backend) → app + New or one of its recent sessions there (list_sessions) + optional
// name → new_room. Hire: app + New or a recent session (+ optional name) into an existing space → hire. The forms only ask; the backend writes the herdr-app doc and
// starts the terminal (backend/src/services/actions.js). Names, folders and errors are shown with textContent.

import { Dialog, mk, field, segmented, isTransport } from "./dialog.js";
import { machineList } from "../layout.js";
import { t } from "../i18n.js";

export const APPS = [
  { value: "claude", label: "Claude", title: "claude" },
  { value: "codex", label: "Codex", title: "codex --no-daemon" },
  { value: "antigravity", label: "Antigravity", title: "agy" },
  { value: "kiro", label: "Kiro", title: "kiro-cli chat" },
  { value: "shell", label: "Shell", get title() { return t("只开一个 shell"); } },
];
/** The welcome world's forms: Akemi Code and Shell only (the same shell entry as APPS). */
export const WELCOME_APPS = [{ value: "akemi", label: "Akemi Code", title: "akemi" }, APPS.find((a) => a.value === "shell")];
const APP_SET = new Set([...APPS, ...WELCOME_APPS].map((a) => a.value));
/** Apps whose earlier sessions can be continued (the backend lists them and knows each one's resume command). */
export const RESUMABLE = new Set(["claude", "codex", "antigravity", "kiro"]);
const MAX_NAME = 80;

// ---- pure ----

/** Machines a space can be made on: local first, then by name; temporary machines are left out. */
export function machineChoices(state, { localLabel = null } = {}) {
  const info = new Map((state?.machines ?? []).filter((m) => m && m.name != null).map((m) => [String(m.name), m]));
  return machineList(state ?? {}).map((name) => {
    if (name === null) return { machine: null, label: localLabel ?? t("本机"), online: true };
    const m = info.get(name);
    return { machine: name, label: name, online: m?.state === "connected", state: m?.state ?? "unknown" };
  });
}

const trimSlash = (p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
export const baseName = (p) => { const t = trimSlash(String(p ?? "").trim()); return t === "~" ? "~" : t.split("/").filter(Boolean).pop() ?? ""; };

/** The list_dirs prefix for what is typed: "" → "~/" (home); a relative path is taken from home. */
export function dirPrefix(value) {
  const v = String(value ?? "").trim();
  if (!v) return "~/";
  if (v.startsWith("/") || v === "~" || v.startsWith("~/")) return v;
  return `~/${v}`;
}

/**
 * Suggestions from a list_dirs answer: nothing typed yet → only recent folders (≤ 8); while typing, matching recent
 * folders first (≤ 6), then directories (≤ 12, no files).
 */
export function suggestions(value, resp) {
  const v = String(value ?? "").trim().toLowerCase();
  const out = [], seen = new Set();
  const add = (kind, path) => { const k = trimSlash(path); if (!k || seen.has(k)) return; seen.add(k); out.push({ kind, path }); };
  const recent = (resp?.recentFolders ?? []).filter((p) => typeof p === "string" && p);
  if (!v) { for (const p of recent.slice(0, 8)) add("recent", p); return out; }
  const tail = v.replace(/^~\/?/, "");
  for (const p of recent.filter((p) => !tail || p.toLowerCase().includes(tail)).slice(0, 6)) add("recent", p);
  for (const d of (resp?.dirs ?? []).filter((d) => typeof d === "string" && d.endsWith("/")).slice(0, 12)) add("dir", d);
  return out;
}

/**
 * Tab completion as in a shell, keeping the typed form (~/…, /…, or relative): the last segment becomes the matching
 * directories' common start; one match completes to it with its slash, so typing goes on into it. → new value or null.
 */
export function tabComplete(value, items) {
  const v = String(value ?? "");
  const cut = v.lastIndexOf("/"), dir = v.slice(0, cut + 1), part = v.slice(cut + 1);
  const names = (items ?? []).filter((it) => it?.kind === "dir").map((it) => it.path.replace(/\/+$/, "").split("/").pop()).filter((n) => n && n.startsWith(part));
  if (!names.length) return null;
  if (names.length === 1) return `${dir}${names[0]}/`;
  let lcp = names[0];
  for (const n of names) while (!n.startsWith(lcp)) lcp = lcp.slice(0, -1);
  return lcp.length > part.length ? dir + lcp : null;
}

/**
 * Turn what was typed into an absolute folder that exists, with one list_dirs: an absolute path must come back as
 * "<path>/"; a "~" path matches the directory that ends with the part after "~" (the backend expands $HOME).
 * -> { folder } | { error }
 */
export async function resolveFolder(request, machine, value) {
  let v = String(value ?? "").trim();
  if (!v) return { error: t("请选一个目录。") };
  if (!(v.startsWith("/") || v === "~" || v.startsWith("~/"))) v = `~/${v}`;
  if (/[\n\r\0]/.test(v)) return { error: t("目录里不能有换行。") };
  v = trimSlash(v);
  if (v === "/") return { folder: "/" };
  let r;
  try { r = await request("list_dirs", { machine: machine ?? null, prefix: v }); } catch (e) {
    return { error: t("没法检查这个目录：{m}", { m: e?.message ?? e }) };
  }
  const dirs = (r?.dirs ?? []).filter((d) => typeof d === "string" && d.endsWith("/")).map((d) => trimSlash(d));
  let hit;
  if (v.startsWith("/")) hit = dirs.find((d) => d === v);
  else {
    const suffix = v.slice(1); // "" for "~" itself: the home folder is the shortest match
    hit = dirs.filter((d) => d.startsWith("/") && (suffix ? d.endsWith(suffix) && d.length > suffix.length : true)).sort((a, b) => a.length - b.length)[0];
  }
  return hit ? { folder: hit } : { error: t("找不到这个目录：{v}", { v }) };
}

/** New space form values → { error } | { args } (the exact new_room args; name "" means Herdr names it). */
export function newRoomArgs({ machine = null, folder, app, name = "", resume = "" }) {
  if (!APP_SET.has(app)) return { error: t("请选 Claude、Codex、Antigravity、Kiro 或 Shell。") };
  if (typeof folder !== "string" || !folder.startsWith("/")) return { error: t("请选一个目录。") };
  const n = String(name ?? "").trim();
  if (n.length > MAX_NAME) return { error: t("名字太长了（最多 {max} 个字）。", { max: MAX_NAME }) };
  if (/[\n\r]/.test(n)) return { error: t("名字里不能有换行。") };
  const args = { machine: machine ?? null, folder, app, name: n };
  if (resume && RESUMABLE.has(app)) args.resume = resume;
  return { args };
}

/** Hire form values → { error } | { args } (the exact hire args: the backend looks the room up by id). */
export function hireArgs(room, { app, name = "", resume = "" }) {
  if (!room?.id) return { error: t("这个空间已经不在了。") };
  if (room.online === false) return { error: t("这个空间的机器离线了。") };
  if (!APP_SET.has(app)) return { error: t("请选 Claude、Codex、Antigravity、Kiro 或 Shell。") };
  const n = String(name ?? "").trim();
  if (n.length > MAX_NAME) return { error: t("名字太长了（最多 {max} 个字）。", { max: MAX_NAME }) };
  if (/[\n\r]/.test(n)) return { error: t("名字里不能有换行。") };
  const args = { roomId: room.id, app };
  if (n) args.name = n;
  if (resume && RESUMABLE.has(app)) args.resume = resume;
  return { args };
}

/** "刚刚" / "{n} 分钟前" / "{n} 小时前" / "{n} 天前"; "" for no time. */
export function relTime(ms, now = Date.now()) {
  if (!ms) return "";
  const m = Math.max(0, Math.floor((now - ms) / 60000));
  if (m < 1) return t("刚刚");
  if (m < 60) return t("{n} 分钟前", { n: m });
  const h = Math.floor(m / 60);
  return h < 24 ? t("{n} 小时前", { n: h }) : t("{n} 天前", { n: Math.floor(h / 24) });
}

// ---- New or a recent session: a radio list fed by list_sessions; an older answer never replaces a newer one ----
export class SessionPicker {
  /** request(op, args); onChange(value) when a row is picked. value "" = New. */
  constructor({ request, onChange = null }) {
    Object.assign(this, { request, onChange });
    this.el = mk("div", "dlg-sessions");
    this.el.setAttribute("role", "radiogroup");
    this.seq = 0; this.items = []; this.value = "";
    this.render();
  }
  /** Back to only New, and drop any answer still in flight (the folder / app / machine is changing). */
  clear() { this.seq++; this.items = []; this.value = ""; this.render(); }
  /** List the sessions for this machine, folder and app. → true when this answer was drawn, false when stale. */
  async load({ machine = null, folder, app }) {
    this.clear();
    const seq = this.seq;
    if (!RESUMABLE.has(app) || typeof folder !== "string" || !folder.startsWith("/")) return true;
    let r = null;
    try { r = await this.request("list_sessions", { machine: machine ?? null, folder, app }); } catch { r = null; }
    if (seq !== this.seq) return false;
    this.items = (r?.sessions ?? []).filter((x) => x && typeof x.id === "string" && x.id).slice(0, 3);
    this.render();
    return true;
  }
  pick(id) { this.value = id; this.render(); this.onChange?.(id); }
  render() {
    const rows = [{ id: "", label: t("新建") }, ...this.items.map((x) => ({ id: x.id, label: [x.title || t("（无标题）"), relTime(x.time)].filter(Boolean).join(" · ") }))];
    const frag = document.createDocumentFragment();
    for (const r of rows) {
      const b = mk("button", "dlg-session" + (r.id === this.value ? " on" : "") + (r.id ? "" : " new"));
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(r.id === this.value));
      b.dataset.id = r.id;
      b.textContent = r.label;
      if (r.id) b.title = r.label;
      b.addEventListener("click", () => this.pick(r.id));
      frag.append(b);
    }
    this.el.replaceChildren(frag);
  }
}

// ---- folder completion: debounced list_dirs, an older answer never replaces a newer one ----
export class FolderCompleter {
  /** request(op, args); onResult(items, value) after each fresh answer; timers: { set(fn, ms), clear(id) } (tests). */
  constructor({ request, onResult, delay = 180, timers = { set: (f, ms) => setTimeout(f, ms), clear: (id) => clearTimeout(id) } }) {
    Object.assign(this, { request, onResult, delay, timers });
    this.seq = 0; this.timer = null; this.items = []; this.machine = null; this.value = "";
  }
  /** What is typed changed (or the machine): ask again after the debounce. */
  input(value, machine = this.machine) {
    this.value = value; this.machine = machine;
    const seq = ++this.seq; // anything still in flight is now stale
    if (this.timer != null) this.timers.clear(this.timer);
    this.timer = this.timers.set(() => { this.timer = null; this.query(seq); }, this.delay);
  }
  /** Ask now (machine changed, form opened). */
  now(value = this.value, machine = this.machine) {
    if (this.timer != null) { this.timers.clear(this.timer); this.timer = null; }
    this.value = value; this.machine = machine;
    return this.query(++this.seq);
  }
  query(seq) {
    const value = this.value, machine = this.machine;
    return Promise.resolve().then(() => this.request("list_dirs", { machine, prefix: dirPrefix(value) })).then((r) => {
      if (seq !== this.seq) return false; // stale: a newer keystroke or machine already asked
      this.items = suggestions(value, r);
      this.onResult?.(this.items, value);
      return true;
    }, () => {
      if (seq !== this.seq) return false;
      this.items = [];
      this.onResult?.(this.items, value);
      return true;
    });
  }
  cancel() { if (this.timer != null) this.timers.clear(this.timer); this.timer = null; this.seq++; }
}

// ---- New space form ----
export class NewRoomForm extends Dialog {
  /**
   * getState(): the world; onCreated(result, args) after new_room succeeds ({ address, room }); timers: { set, clear }
   * (tests) for the folder completion and the session list.
   */
  constructor({ host, request, connected, getState, onCreated, apps = APPS, localLabel = null, timers = { set: (f, ms) => setTimeout(f, ms), clear: (id) => clearTimeout(id) } }) {
    super({ host, request, connected, title: t("新建空间"), cls: "dlg-new", submitText: t("新建空间") });
    Object.assign(this, { getState, onCreated, timers, localLabel });
    this.sessionSeq = 0; this.sessionTimer = null;
    this.machine = null;
    this.highlight = -1;

    this.machineSeg = mk("div", "dlg-seg dlg-machines");
    this.machineSeg.setAttribute("role", "radiogroup");
    this.body.append(field(t("机器"), this.machineSeg).row);

    this.folder = mk("input", "dlg-input dlg-folder");
    Object.assign(this.folder, { type: "text", spellcheck: false, autocomplete: "off", placeholder: t("~/workspace/项目 或 /绝对路径") });
    this.folder.setAttribute("autocapitalize", "off");
    this.folder.setAttribute("role", "combobox");
    this.folder.setAttribute("aria-autocomplete", "list");
    this.list = mk("div", "dlg-suggest");
    this.list.setAttribute("role", "listbox");
    this.list.hidden = true;
    const wrap = mk("div", "dlg-combo");
    wrap.append(this.folder, this.list);
    this.body.append(field(t("目录"), wrap, t("空着时列出最近用过的；输入时 Tab 补全，↑↓ 选择，Enter 填入")).row);

    this.app = segmented(apps, apps[0].value, () => this._appChanged());
    this.body.append(field(t("谁来干活"), this.app.el).row);

    this.sessions = new SessionPicker({ request: (op, a) => this.request(op, a) });
    this.sessionsField = field(t("会话"), this.sessions.el, t("新开一个，或接着它在这个目录里最近的会话"));
    this.body.append(this.sessionsField.row);

    this.name = mk("input", "dlg-input dlg-name");
    Object.assign(this.name, { type: "text", spellcheck: false, autocomplete: "off", maxLength: MAX_NAME });
    this.body.append(field(t("名字"), this.name, t("可选；留空就用目录名，跟 Herdr 一样")).row);

    this.completer = new FolderCompleter({ request: (op, a) => this.request(op, a), onResult: (items) => this._drawList(items), timers });
    this.folder.addEventListener("input", () => { this.highlight = -1; this._placeholder(); this.completer.input(this.folder.value, this.machine); this._sessionsSoon(); });
    this.folder.addEventListener("focus", () => { if (this.completer.items.length) this._drawList(this.completer.items); });
    this.folder.addEventListener("blur", () => { this.blurTimer = setTimeout(() => { this.list.hidden = true; }, 150); });
    this.folder.addEventListener("keydown", (e) => {
      if (this.composing || e.isComposing || e.keyCode === 229) return;
      const n = this.list.hidden ? 0 : this.completer.items.length;
      if (e.key === "ArrowDown" && n) { e.preventDefault(); this._move(1); }
      else if (e.key === "ArrowUp" && n) { e.preventDefault(); this._move(-1); }
      // Tab completes while something is typed (an empty field lets Tab move on as usual)
      else if (e.key === "Tab" && !e.shiftKey && this.folder.value.trim()) { e.preventDefault(); this._tab(); }
      else if (e.key === "Tab" && !e.shiftKey && n && this.highlight >= 0) { e.preventDefault(); this._accept(this.highlight); }
    });
  }

  /** Open for a machine (null = local; default: keep the last one). Fields are kept between openings until a success. */
  open({ machine } = {}) {
    if (machine !== undefined) this.machine = machine;
    const ok = machineChoices(this.getState(), { localLabel: this.localLabel }).some((c) => c.machine === this.machine);
    if (!ok) this.machine = null;
    this.show();
    this._drawMachines();
    this._appChanged();
    this._placeholder();
    this.subEl.textContent = t("开一个新空间，并让第一个人开始工作");
    this.completer.now(this.folder.value, this.machine);
    this._sessionsSoon();
  }
  closed() { this.completer.cancel(); this.list.hidden = true; if (this.sessionTimer != null) this.timers.clear(this.sessionTimer); this.sessionTimer = null; this.sessions.clear(); }
  escape() { if (!this.list.hidden) { this.list.hidden = true; return true; } return false; }
  enter(e) {
    if (e.target === this.folder && !this.list.hidden && this.highlight >= 0) { this._accept(this.highlight); return true; }
    return false;
  }
  update() {
    super.update();
    if (this.isOpen) this._drawMachines();
  }
  blocked() { return !machineChoices(this.getState(), { localLabel: this.localLabel }).find((c) => c.machine === this.machine)?.online; }
  warning() { return this.blocked() ? t("这台机器现在离线，换一台或等它连上。") : null; }

  _drawMachines() {
    const choices = machineChoices(this.getState(), { localLabel: this.localLabel });
    const sig = JSON.stringify([this.machine, this.busy, choices]);
    if (sig === this.machineSig) return;
    this.machineSig = sig;
    const frag = document.createDocumentFragment();
    for (const c of choices) {
      const b = mk("button", "dlg-seg-btn" + (c.machine === this.machine ? " on" : ""));
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(c.machine === this.machine));
      b.dataset.machine = c.machine ?? "";
      b.append(mk("span", "dlg-mdot" + (c.online ? " on" : "")), mk("span", null, c.label));
      if (!c.online) { b.disabled = true; b.title = t("{name} 离线", { name: c.label }); }
      b.addEventListener("click", () => this.pickMachine(c.machine));
      frag.append(b);
    }
    this.machineSeg.replaceChildren(frag);
  }
  pickMachine(machine) {
    if (this.busy || machine === this.machine) return;
    this.machine = machine;
    this.machineSig = null;
    this._drawMachines();
    this.update();
    this.completer.now(this.folder.value, this.machine);
    this._sessionsSoon();
  }
  _appChanged() {
    this.sessionsField.row.classList.toggle("off", !RESUMABLE.has(this.app.value));
    this._sessionsSoon();
  }
  /** The folder, app or machine changed: back to New at once, list the sessions once typing settles. */
  _sessionsSoon() {
    this.sessionSeq++; // a folder check still in flight is stale now
    this.sessions.clear();
    if (this.sessionTimer != null) this.timers.clear(this.sessionTimer);
    this.sessionTimer = this.timers.set(() => { this.sessionTimer = null; this._loadSessions(); }, 250);
  }
  async _loadSessions() {
    const seq = ++this.sessionSeq;
    const machine = this.machine, app = this.app.value, typed = this.folder.value;
    if (!RESUMABLE.has(app) || !typed.trim()) return;
    const r = await resolveFolder(this.request, machine, typed);
    if (seq !== this.sessionSeq || !this.isOpen || r.error) return;
    await this.sessions.load({ machine, folder: r.folder, app });
  }
  _placeholder() { this.name.placeholder = baseName(this.folder.value) || t("留空 = 目录名"); }

  _drawList(items) {
    if (!this.isOpen) return;
    const frag = document.createDocumentFragment();
    items.forEach((it, i) => {
      const row = mk("div", `dlg-opt ${it.kind}` + (i === this.highlight ? " on" : ""));
      row.setAttribute("role", "option");
      row.append(mk("span", "dlg-opt-kind", it.kind === "recent" ? t("最近") : t("目录")), mk("span", "dlg-opt-path", it.path));
      row.addEventListener("pointerdown", (e) => { e.preventDefault(); this._accept(i); });
      frag.append(row);
    });
    this.list.replaceChildren(frag);
    this.list.hidden = !items.length || document.activeElement !== this.folder;
  }
  _move(d) {
    const n = this.completer.items.length;
    this.highlight = this.highlight < 0 ? (d > 0 ? 0 : n - 1) : (this.highlight + d + n) % n;
    this._drawList(this.completer.items);
    this.list.children[this.highlight]?.scrollIntoView?.({ block: "nearest" });
  }
  /** Tab: a highlighted suggestion is taken; else complete the last segment (asking first if the list is behind). */
  async _tab() {
    const value = this.folder.value;
    if (this.highlight >= 0 && !this.list.hidden) { this._accept(this.highlight); return; }
    if (this.completer.value !== value || this.completer.timer != null) await this.completer.now(value, this.machine);
    if (this.folder.value !== value) return;            // typed on meanwhile
    const next = tabComplete(value, this.completer.items);
    if (next && next !== value) {
      this.folder.value = next; this.highlight = -1; this._placeholder();
      this.completer.input(next, this.machine);
      this._sessionsSoon();
    } else this._drawList(this.completer.items);
  }
  _accept(i) {
    const it = this.completer.items[i];
    if (!it) return;
    // a directory keeps its slash so typing goes on into it; a recent folder is a whole answer
    this.folder.value = it.kind === "dir" ? it.path : it.path.replace(/\/+$/, "");
    this.highlight = -1;
    this._placeholder();
    clearTimeout(this.blurTimer);
    this.folder.focus({ preventScroll: true });
    this.completer.input(this.folder.value, this.machine);
    this._sessionsSoon();
  }

  async collect() {
    const typed = this.folder.value;
    this.busyText = t("正在检查目录…");
    this.note(t("正在检查目录…"));
    this.update();
    const r = await resolveFolder(this.request, this.machine, typed);
    if (r.error) return { error: r.error };
    const v = newRoomArgs({ machine: this.machine, folder: r.folder, app: this.app.value, name: this.name.value, resume: this.sessions.value });
    if (v.error) return v;
    return { op: "new_room", args: v.args, progress: t("正在新建空间…") };
  }
  done(value, plan) {
    this.folder.value = ""; this.name.value = "";
    this.completer.items = [];
    this.close();
    this.onCreated?.(value ?? {}, plan.args);
  }
  failed(err) {
    const m = String(err?.message ?? err);
    if (isTransport(err)) this.note(t("连接中断，不确定空间是否已经建好（{m}）。先看看办公室里有没有出现它，再决定要不要重试。", { m }), "err");
    else this.note(t("没有建成：{m}", { m }), "err");
  }
}

// ---- Hire form ----
export class HireForm extends Dialog {
  /** getState(): the world; onHired(result, args) after hire succeeds ({ address }); localLabel: the local machine's name. */
  constructor({ host, request, connected, getState, onHired, apps = APPS, localLabel = null }) {
    super({ host, request, connected, title: t("招人"), cls: "dlg-hire", submitText: t("招进来") });
    Object.assign(this, { getState, onHired, localLabel });
    this.roomId = null;
    this.app = segmented(apps, apps[0].value, () => this._appChanged());
    this.body.append(field(t("谁来干活"), this.app.el).row);
    this.sessions = new SessionPicker({ request: (op, a) => this.request(op, a) });
    this.sessionsField = field(t("会话"), this.sessions.el, t("新开一个，或接着它在这个空间目录里最近的会话"));
    this.body.append(this.sessionsField.row);
    this.name = mk("input", "dlg-input dlg-name");
    Object.assign(this.name, { type: "text", spellcheck: false, autocomplete: "off", maxLength: MAX_NAME, placeholder: t("可选") });
    this.body.append(field(t("名字"), this.name, t("可选；留空就用它自己报的名字")).row);
  }
  room() { return (this.getState()?.rooms ?? []).find((r) => r.id === this.roomId) ?? null; }
  open(roomId) {
    if (roomId !== this.roomId) { this.name.value = ""; this.note(""); }
    this.roomId = roomId;
    this.show();
    this._appChanged();
  }
  closed() { this.sessions.clear(); }
  blocked() { const r = this.room(); return !r || r.online === false; }
  update() {
    super.update();
    if (!this.isOpen) return;
    const r = this.room();
    this.titleEl.textContent = r ? t("招人 · {name}", { name: r.name || r.id }) : t("招人");
    this.subEl.textContent = r ? `${r.machine ?? this.localLabel ?? t("本机")} · ${r.folder || "~"}` : t("这个空间已经不在了");
  }
  warning() {
    const r = this.room();
    return !r ? t("这个空间已经不在了（可能在别处被关掉了）。") : r.online === false ? t("这个空间的机器离线了。") : null;
  }
  _appChanged() {
    const app = this.app.value, r = this.room();
    this.sessionsField.row.classList.toggle("off", !RESUMABLE.has(app));
    if (r) this.sessions.load({ machine: r.machine ?? null, folder: r.folder, app });
    else this.sessions.clear();
  }
  collect() {
    const v = hireArgs(this.room(), { app: this.app.value, name: this.name.value, resume: this.sessions.value });
    return v.error ? v : { op: "hire", args: v.args, progress: t("正在招人…") };
  }
  done(value, plan) {
    this.name.value = "";
    this.close();
    this.onHired?.(value ?? {}, plan.args);
  }
  failed(err) {
    const m = String(err?.message ?? err);
    if (isTransport(err)) this.note(t("连接中断，不确定是否已经招到人（{m}）。先看看空间里有没有多出一个人，再决定要不要重试。", { m }), "err");
    else this.note(t("没有招到：{m}", { m }), "err");
  }
}
