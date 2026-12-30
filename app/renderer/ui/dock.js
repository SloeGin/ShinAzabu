// F7 · The entry points: a toolbar at the top left (Spaces list of the shown floor with ＋ New space, Ports on a remote floor, ⚙ Settings),
// the space list (per space: look at it, Hire, Manage = its agents and office terminals, Ports on a remote space, Close), and a
// card on an empty floor that offers a new space right there. Text from the world (space names, folders, agent names,
// terminal titles) is set with textContent.

import { setMark } from "./attention.js";
import { mk, btn, isTransport } from "./dialog.js";
import { groupIcon } from "./icons.js";
import { can, linked } from "../source.js";
import { t } from "../i18n.js";

/** Close / Dismiss ask first; the confirming click counts only this long after the asking one (a double click is not a yes). */
export const GUARD_MS = 1500;
/** Dismissing an agent at work or a terminal running a program: after GUARD_MS, the confirm must be held this long. */
export const HOLD_MS = 1500;

/** Would dismissing `address` cut something short? (dismiss_check) → { busy, what }; a failed check counts as busy. */
export async function dismissRisk(request, address) {
  try {
    const r = await request("dismiss_check", { address });
    return { busy: r?.busy === true, what: typeof r?.what === "string" && r.what ? r.what : null };
  } catch { return { busy: true, what: null }; }
}
/** The warning under a busy Dismiss / Close (null when not busy); short: a few words for the quick radial's hub. */
export function riskText(kind, risk, short = false) {
  if (!risk?.busy) return null;
  if (kind !== "terminal") return short ? t("正在干活") : t("正在干活，解雇会打断它手上的任务。");
  if (short) return risk.what ? t("在运行 {what}", { what: risk.what }) : t("可能在运行程序");
  return risk.what ? t("还在运行 {what}，关闭会结束它。", { what: risk.what }) : t("可能还在运行程序，关闭会结束它。");
}
/** Until the check answers, a hold is asked (the safe side). */
export const needsHold = (risk) => risk == null || risk === "pending" || risk.busy === true;


/** Spaces of one floor with their people counts, in the world's order. */
export function floorRooms(state, machine) {
  const people = state?.people ?? [];
  return (state?.rooms ?? []).filter((r) => (r.machine ?? null) === (machine ?? null))
    .map((r) => ({ room: r, people: people.filter((p) => p.room === r.id).length }));
}

const STATE_WORD = () => ({ working: t("工作中"), blocked: t("等你批准"), done: t("完成了"), idle: t("空闲") });

/** What Manage lists for a space: its agents (name + state), then its office terminals (embedded shells: title or address). */
export function manageItems(state, roomId) {
  const words = STATE_WORD();
  const agents = (state?.people ?? []).filter((p) => p.room === roomId)
    .map((p) => ({ kind: "agent", address: p.address, name: p.name || p.title || p.address, state: words[p.state] ?? "" }));
  const terms = (state?.shells ?? []).filter((s) => s.room === roomId && s.embedded)
    .map((s) => ({ kind: "terminal", address: s.address, name: s.title || s.address, state: "" }));
  return [...agents, ...terms];
}

/** The addresses of a space's agents and terminals. */
export const roomMembers = (st, roomId) => [...(st?.people ?? []), ...(st?.shells ?? [])].filter((x) => x.room === roomId).map((x) => x.address);

export class Dock {
  /**
   * host; getState(); getFloor() → shown machine; request(op, args); connected(); zoneColor(roomId) → css colour|null;
   * actions: { group(id)? (a group's panel), newFloor(), newRoom(machine), hire(roomId), ports(roomId|undefined), settings(), look(roomId), forget(address)? (after a dismiss),
   *            roomClosed(addresses)? (after a space closed: its agents' and terminals' addresses), fullscreen()? (no button without it),
   *            openPerson(address), openTerminal(address) (a name in Manage),
   *            portsOpen() → bool, closePorts(), settingsOpen()? → bool, closeSettings()? }: the space list, the ports panel and
   *            the settings panel (a drop-down under ⚙) never show together; a second click on ⚙ puts settings away.
   * localLabel: the local machine's name (the welcome world: "Welcome"), else t("本机").
   */
  constructor({ host, getState, getFloor, request, connected = () => true, zoneColor = () => null, actions, now = () => Date.now(),
    timers = { set: (f, ms) => setTimeout(f, ms), clear: (id) => clearTimeout(id) }, localLabel = null }) {
    Object.assign(this, { getState, getFloor, request, connected, zoneColor, actions, now, timers, localLabel });
    this.askedAt = 0; this.armed = false;   // the second click counts only GUARD_MS after the first (no double-click closes)
    this.listOpen = false; this.notes = {}; this.sig = null; this.loaded = false;
    this.confirmClose = null; this.closing = new Set();   // Close: a first click asks, a second one (1.5 – 5.5 s later) closes
    this.manageOpen = null;                               // Manage: the one space whose agents / terminals are listed
    this.confirmEnd = null; this.ending = new Set(); this.endNotes = {};   // Dismiss / Close in Manage: the same two clicks
    this.confirmSeal = null;                              // the secretary's switch: turning a space off, the same two clicks
    this.switching = new Set(); this.sealedAt = {};       // spaces whose switch is on its way; when each was last turned off
    this.risk = {};       // address → "pending" | { busy, what }: a busy one is confirmed by holding the button (HOLD_MS)
    this.holding = null;  // { address, at } while the confirm button is held
    this.root = mk("div", "dock");
    this.roomsBtn = btn("dock-btn dock-spaces", t("空间"), t("这层的空间"));
    this.portsBtn = btn("dock-btn", t("端口"), t("远端端口转发"));
    this.setBtn = btn("dock-btn", t("⚙ 设置"), t("设置"));
    this.fullBtn = btn("dock-btn icon", "⛶", t("全屏"));
    this.fullBtn.setAttribute("aria-label", t("全屏"));
    this.fullBtn.hidden = !this.actions.fullscreen;
    const bar = mk("div", "dock-bar");
    bar.append(this.fullBtn, this.setBtn, this.roomsBtn, this.portsBtn);   // ⛶, ⚙ Settings, Spaces, Ports (remote floors only)
    this.list = mk("div", "dock-list");
    this.list.hidden = true;
    this.root.append(bar, this.list);
    this.empty = mk("div", "empty-floor");
    this.empty.hidden = true;
    this.emptyTitle = mk("div", "empty-title");
    this.emptyText = mk("div", "empty-text", t("开一个空间：选目录，再选 Claude、Codex、Antigravity、Kiro 或只开 Shell。"));
    this.emptyBtn = btn("btn primary empty-btn", t("＋ 在这层新建空间"));
    this.empty.append(this.emptyTitle, this.emptyText, this.emptyBtn);
    host.append(this.root, this.empty);

    this.emptyBtn.addEventListener("click", () => this.actions.newRoom(this.getFloor()));
    this.roomsBtn.addEventListener("click", () => this.toggleList());
    this.portsBtn.addEventListener("click", () => {
      if (this.actions.portsOpen?.()) { this.actions.closePorts?.(); this.update(); return; }   // a second click puts it away
      this.toggleList(false); this.actions.ports(); this.update();
    });
    this.setBtn.addEventListener("click", () => {
      if (this.actions.settingsOpen?.()) { this.actions.closeSettings?.(); this.update(); return; }
      this.toggleList(false); this.actions.closePorts?.(); this.actions.settings(); this.update();
    });
    this.fullBtn.addEventListener("click", () => this.actions.fullscreen?.());
    this.list.addEventListener("click", (e) => this._click(e));
    // hold to confirm (a busy agent / terminal): pointer or Space / Enter down on the asked button; letting go stops it
    const win = this.list.ownerDocument?.defaultView ?? globalThis;
    this.list.addEventListener("pointerdown", (e) => this._holdDown(e.target));
    this.list.addEventListener("pointerout", (e) => { if (this.holding && !e.target?.closest?.("button")?.contains?.(e.relatedTarget)) this._holdStop(); });
    win.addEventListener("pointerup", () => this._holdStop());
    win.addEventListener("pointercancel", () => this._holdStop());
    this.list.addEventListener("keydown", (e) => {
      // a held key repeats the click, which would get past GUARD_MS on its own
      if (e.repeat && e.target?.closest?.('button[data-act="sec"]')) e.preventDefault();
      else if ((e.key === " " || e.key === "Enter") && !e.repeat) this._holdDown(e.target);
    });
    this.list.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") this._holdStop(); });
  }
  /** What in Settings needs the person (attention.js). */
  setAttention(list) {
    setMark(this.setBtn, list.length > 0);
    this.setBtn.title = list.length ? t("设置：{n} 项需要处理", { n: list.length }) : t("设置");
    this.setBtn.setAttribute("aria-label", this.setBtn.title);
  }
  toggleList(on = !this.listOpen) {
    if (on) this.actions.closePorts?.();
    this.listOpen = on; this.list.hidden = !on; this.roomsBtn.classList.toggle("on", on);
    if (on) { this.sig = null; this.update(); }
    else { this.confirmSeal = null; clearTimeout(this.sealTimer); }   // or one click would seal after it is opened again
  }
  /** the window went in or out of fullscreen (this button, the green button, the menu) */
  setFullscreen(on) {
    this.fullBtn.classList.toggle("on", !!on);
    this.fullBtn.title = on ? t("退出全屏") : t("全屏");
    this.fullBtn.setAttribute("aria-label", this.fullBtn.title);
  }
  handleKey(e) { if (this.listOpen && e.key === "Escape") { this.toggleList(false); return true; } return false; }

  update() {
    this.portsBtn.classList.toggle("on", !!this.actions.portsOpen?.());
    this.setBtn.classList.toggle("on", !!this.actions.settingsOpen?.());
    const st = this.getState() ?? {};
    const floor = this.getFloor();
    const rooms = floorRooms(st, floor);
    this.loaded = Array.isArray(st.rooms);
    this.roomsBtn.textContent = t("空间 · {n}", { n: rooms.length });
    this.portsBtn.hidden = floor == null;
    // an empty floor (once the world is known) offers a new space right there
    this.empty.hidden = !this.loaded || rooms.length > 0 || !can(st, "rooms");
    this.emptyTitle.textContent = t("{floor} 这一层还没有空间", { floor: floor ?? this.localLabel ?? t("本机") });
    if (!this.listOpen) return;
    const online = this.connected();
    const allowed = st.secretary?.enabled === true ? st.secretary.spaces ?? {} : null;   // the switches show only while the secretary is on
    const reads = allowed && rooms.map(({ room: r }) => Object.hasOwn(allowed, r.id));
    const managed = this.manageOpen != null && rooms.some(({ room: r }) => r.id === this.manageOpen) ? manageItems(st, this.manageOpen) : null;
    const groups = floor == null ? st.groups ?? [] : [];
    const closed = floor == null ? st.closed ?? [] : [];
    const sig = JSON.stringify([groups, closed, this.reopening, floor, online, this.armed, this.confirmClose, [...this.closing], this.notes, this.manageOpen, managed, this.confirmEnd, [...this.ending], this.endNotes,
      this.risk, this.holding?.address ?? null, reads, this.confirmSeal, [...this.switching],
      rooms.map(({ room: r, people }) => [r.id, r.name, r.folder, r.online, people, this.zoneColor(r.id)])]);
    if (sig === this.sig) return;
    this.sig = sig;
    const frag = document.createDocumentFragment();
    frag.append(mk("div", "dock-head", t("{floor} · {n} 个空间", { floor: floor ?? this.localLabel ?? t("本机"), n: rooms.length })));
    if (!rooms.length) frag.append(mk("div", "dock-none", t("这一层还没有空间。")));
    for (const { room: r, people } of rooms) {
      const row = mk("div", "dock-room" + (r.online === false ? " off" : ""));
      row.dataset.room = r.id;
      const look = btn("dock-look", null, t("看看这个空间"));
      look.dataset.act = "look"; look.dataset.room = r.id;
      const dot = mk("span", "dock-dot");
      const c = this.zoneColor(r.id);
      if (c) dot.style.background = c;
      const names = mk("span", "dock-names");
      names.append(mk("span", "dock-name", r.name || r.id), can(st, "rooms") ? mk("span", "dock-folder", r.folder || "~") : "");
      look.append(dot, names, mk("span", "dock-count", r.online === false ? t("离线") : people ? t("{n} 人", { n: people }) : t("空")));
      const acts = mk("div", "dock-acts");
      const act = (text, a, title, dis) => { const b = btn("btn dock-act", text, title); b.dataset.act = a; b.dataset.room = r.id; b.disabled = !!dis; acts.append(b); };
      const off = r.online === false || !online;
      if (can(st, "hire")) act(t("招人"), "hire", t("在这个空间里加一个 agent"), off);
      act(t("管理"), "manage", t("这个空间里的 agent 和终端"), false);
      if (this.manageOpen === r.id) acts.lastChild.classList.add("on");
      if (r.machine) act(t("端口"), "ports", t("这个空间的端口"), false);
      const asking = this.confirmClose === r.id, closing = this.closing.has(r.id);
      if (can(st, "rooms")) act(closing ? t("关闭中…") : asking ? t("确认关闭") : t("关闭"), "close", asking ? t("再点一次：结束这个空间里的所有终端并关掉它") : t("关闭这个空间（会结束它里面的终端）"), off || closing);
      if (asking && can(st, "rooms")) acts.lastChild.classList.add("danger", ...(this.armed ? [] : ["arming"]));
      row.append(look, acts);
      if (allowed) {
        const on = Object.hasOwn(allowed, r.id), sealing = on && this.confirmSeal === r.id, name = r.name || r.id;
        row.append(this._readSwitch(r.id, name, on, sealing, !online));
        if (sealing) {
          const warn = mk("div", "dock-note err", t("再点一次停止读取：这个空间没做完的条目会去掉，进行中的 standup 作废；已经写好的报告和秘书的记忆保留。"));
          warn.id = "dock-sec-warn";   // only one question at a time
          row.lastChild.setAttribute("aria-describedby", warn.id);
          row.append(warn);
        }
      }
      if (asking) row.append(mk("div", "dock-note err", t("会结束这个空间里的全部终端（{n} 个 agent 和它们的 shell），像在 Herdr 里关掉空间一样。", { n: people })));
      if (this.notes[r.id]) row.append(mk("div", `dock-note ${this.notes[r.id].kind}`, this.notes[r.id].text));
      if (this.manageOpen === r.id) row.append(this._manageList(managed ?? [], off));
      frag.append(row);
    }
    if (groups.length) frag.append(mk("div", "dock-head", t("{n} 个组群", { n: groups.length })));
    for (const g of groups) {
      const row = mk("div", "dock-room"), look = btn("dock-look", null, t("看看这个组群"));
      look.dataset.act = "group"; look.dataset.group = g.id;
      const names = mk("span", "dock-names"); names.append(mk("span", "dock-name", g.name || t("组群")));
      look.append(groupIcon(), names, mk("span", "dock-count", t("{n} 人", { n: g.members.length }))); row.append(look); frag.append(row);
    }
    if (closed.length) frag.append(mk("div", "dock-head", t("已关闭的项目")));
    for (const c of closed) {
      const row = mk("div", "dock-room dock-closed"), b = btn("btn dock-act", t("重新打开"), t("重新打开这个项目")); b.dataset.act = "reopen"; b.dataset.room = c.id; b.disabled = !online || this.reopening === c.id;
      row.append(mk("span", "dock-name", c.name), b); frag.append(row);
    }
    if (can(st, "projects")) { const add = btn("dock-add", t("＋ 新建 bot"), t("在 Orca 里完成")); add.dataset.act = "newbot"; frag.append(add); }
    if (can(st, "groups")) { const add = btn("dock-add", t("＋ 新建组群")); add.dataset.act = "newgroup"; add.disabled = !online; frag.append(add); }
    if (can(st, "rooms")) { const add = btn("dock-add", t("＋ 在这层新建空间")); add.dataset.act = "new"; frag.append(add); }
    // the redraw makes new buttons: the keyboard stays on the switch it was on, for its second press
    const focused = this.list.ownerDocument.activeElement;
    const keep = focused && this.list.contains(focused) && focused.dataset.act === "sec" ? focused.dataset.room : null;
    this.list.replaceChildren(frag);
    if (keep != null) [...this.list.querySelectorAll('button[data-act="sec"]')].find((b) => b.dataset.room === keep)?.focus();
  }

  /** "The secretary can read this space": a button that is a switch, so Enter works it. */
  _readSwitch(roomId, name, on, sealing, disabled) {
    const sw = btn("dock-sec", null, on ? t("秘书在备份这个空间") : t("打开后，秘书从这一刻起备份这个空间"));
    sw.dataset.act = "sec"; sw.dataset.room = roomId; sw.disabled = disabled;
    sw.setAttribute("role", "switch");
    sw.setAttribute("aria-checked", String(on));
    sw.setAttribute("aria-label", sealing ? t("确认停止让秘书读取 {name}", { name }) : t("秘书可读取 {name}", { name }));
    if (on) sw.classList.add("on");
    // on its way, up to the request's timeout: told, but not disabled, which would take the keyboard focus from it
    if (this.switching.has(roomId)) { sw.classList.add("busy"); sw.setAttribute("aria-busy", "true"); }
    if (sealing) sw.classList.add("danger", ...(this.armed ? [] : ["arming"]));
    const knob = mk("span", "dock-sec-knob");
    knob.setAttribute("aria-hidden", "true");
    sw.append(knob, mk("span", null, sealing ? t("确认停止读取") : t("秘书可读")));
    return sw;
  }

  async _reopen(id) {
    this.reopening = id; this.update(); let error = null;
    try { const r = await this.request("project_open", { room: id }); if (r?.ok === false) error = r.error ?? ""; } catch (e) { error = isTransport(e) ? t("没有等到回应，不确定是否改好了，请在 Orca 里确认") : e.message; }
    this.reopening = null; this.update();
    if (error !== null) this.actions.toast?.({ level: "error", title: t("重新打开"), body: error });
  }

  _click(e) {
    const b = e.target?.closest?.("button");
    if (!b || !this.list.contains(b) || b.disabled) return;
    const id = b.dataset.room, a = b.dataset.act;
    if (a === "new") { this.toggleList(false); this.actions.newRoom(this.getFloor()); }
    else if (a === "newbot") { this.toggleList(false); this.actions.newBot?.(); }
    else if (a === "newgroup") { this.toggleList(false); if (linked(this.getState())) this.actions.newGroup?.(); else this.actions.linkFirst?.(); }
    else if (a === "reopen") this._reopen(id);
    else if (a === "group") { this.toggleList(false); this.actions.group?.(b.dataset.group); }
    else if (a === "look") this.actions.look(id);
    else if (a === "hire") { this.toggleList(false); this.actions.hire(id); }
    else if (a === "ports") { this.toggleList(false); this.actions.ports(id); }
    else if (a === "sec") {
      // by what the world says, not by the button: that is the state being changed. A second click of a double click on
      // the confirm must not turn the space back on: not while the op is on its way, nor just after it
      if (this.switching.has(id)) return;
      if (!Object.hasOwn(this.getState()?.secretary?.spaces ?? {}, id)) { if (this.now() - (this.sealedAt[id] ?? -Infinity) >= GUARD_MS) this.setSpace(id, true); }
      else if (this.confirmSeal !== id) {
        this.confirmSeal = id; this._ask(); clearTimeout(this.sealTimer);
        this.sealTimer = setTimeout(() => { if (this.confirmSeal === id) { this.confirmSeal = null; this.update(); } }, GUARD_MS + 4000);
        this.update();
      } else if (this._ready()) { this.sealedAt[id] = this.now(); this.setSpace(id, false); }
    }
    else if (a === "manage") { this.manageOpen = this.manageOpen === id ? null : id; this.confirmEnd = null; this.update(); }
    else if (a === "open") {
      const addr = b.dataset.address;
      this.toggleList(false);
      if (b.dataset.kind === "terminal") this.actions.openTerminal?.(addr); else this.actions.openPerson?.(addr);
    } else if (a === "end") {
      const addr = b.dataset.address;
      if (this.confirmEnd !== addr) {
        this.confirmEnd = addr; this._ask(); this._expireEnd(GUARD_MS + 4000);
        this.risk = { [addr]: "pending" };
        dismissRisk(this.request, addr).then((r) => { if (this.confirmEnd === addr) { this.risk = { [addr]: r }; this.update(); } });
        this.update();
      } else if (!needsHold(this.risk[addr]) && this._ready()) this.dismiss(addr);   // a busy one is held, not clicked
    }
    else if (a === "close") {
      if (this.confirmClose !== id) {
        this.confirmClose = id; this._ask(); clearTimeout(this.confirmTimer);
        this.confirmTimer = setTimeout(() => { if (this.confirmClose === id) { this.confirmClose = null; this.update(); } }, GUARD_MS + 4000);
        this.update();
      } else if (this._ready()) this.closeRoom(id);
    }
  }

  /** The asked Dismiss goes away after ms (not while its button is held). */
  _expireEnd(ms) {
    const addr = this.confirmEnd;
    clearTimeout(this.endTimer);
    this.endTimer = setTimeout(() => { if (this.confirmEnd === addr && this.holding?.address !== addr) { this.confirmEnd = null; this.risk = {}; this.update(); } }, ms);
  }
  /** The asked, busy Dismiss button pressed after GUARD_MS: dismissed once it has been held for HOLD_MS. */
  _holdDown(target) {
    const b = target?.closest?.('button[data-act="end"]');
    const addr = b?.dataset?.address;
    if (!b || b.disabled || this.holding || addr !== this.confirmEnd || !needsHold(this.risk[addr]) || !this._ready()) return;
    this.holding = { address: addr, at: this.now() };
    this.holdTimer = this.timers.set(() => {
      if (this.holding?.address !== addr) return;
      this.holding = null; this.dismiss(addr);
    }, HOLD_MS);
    this.update();
  }
  _holdStop() {
    if (!this.holding) return;
    this.timers.clear(this.holdTimer); this.holding = null;
    if (this.confirmEnd) this._expireEnd(4000);
    this.update();
  }

  /** A question was just asked (Close / Dismiss): its second click is ignored for GUARD_MS (the button shows it). */
  _ask() {
    this.askedAt = this.now(); this.armed = false; clearTimeout(this.armTimer);
    this.armTimer = setTimeout(() => { this.armed = true; this.update(); }, GUARD_MS);
  }
  _ready() { return this.now() - this.askedAt >= GUARD_MS; }

  /** secretary_space. The switch moves only when the world does; a refusal is a note on the space. */
  async setSpace(roomId, allowed) {
    this.confirmSeal = null; delete this.notes[roomId]; this.switching.add(roomId);
    this.update();
    try {
      await this.request("secretary_space", { roomId, allowed });
    } catch (err) {
      this.notes[roomId] = { kind: "err", text: isTransport(err) ? t("连接中断，不确定是否改成（{m}）", { m: err.message }) : t("没有改成：{m}", { m: err.message }) };
    } finally { this.switching.delete(roomId); this.update(); }
  }

  /** close_room (after the confirming second click): ends the space's terminals and removes it from Herdr. */
  async closeRoom(roomId) {
    this.confirmClose = null; this.closing.add(roomId); delete this.notes[roomId];
    this.update();
    const members = roomMembers(this.getState(), roomId);   // taken first: the world may drop them before the reply
    try {
      await this.request("close_room", { roomId });
      this.actions.roomClosed?.(members);
    } catch (err) {
      this.notes[roomId] = { kind: "err", text: isTransport(err) ? t("连接中断，不确定空间是否已关闭（{m}）", { m: err.message }) : t("没关掉：{m}", { m: err.message }) };
    } finally {
      this.closing.delete(roomId);
      this.update();
    }
  }

  /** Manage: the space's agents (name + state word) and office terminals, each with its name (opens its drawer) and Dismiss / Close. */
  _manageList(items, off) {
    const box = mk("div", "dock-manage");
    if (!items.length) box.append(mk("div", "dock-none", t("这个空间里还没有人。")));
    for (const it of items) {
      const line = mk("div", "dock-mrow");
      const name = btn("dock-mname", null, it.kind === "terminal" ? t("打开这个终端") : t("打开会话"));
      name.dataset.act = "open"; name.dataset.address = it.address; name.dataset.kind = it.kind;
      name.textContent = it.name;
      line.append(name);
      if (it.state) line.append(mk("span", "dock-mstate", it.state));
      else if (it.kind === "terminal") line.append(mk("span", "dock-mstate", t("终端")));
      const asking = this.confirmEnd === it.address, ending = this.ending.has(it.address);
      // "Hold to confirm" once the check says busy; while it is still out the button reads Confirm but only a hold works
      const risk = asking ? this.risk[it.address] : null, hold = asking && risk?.busy === true;
      const word = it.kind === "terminal" ? t("关闭") : t("解雇");
      const end = btn("btn dock-act dock-end", ending ? t("关闭中…") : hold ? t("按住确认") : asking ? t("确认") : word,
        hold ? t("按住 1.5 秒确认") : asking ? t("再点一次确认") : it.kind === "terminal" ? t("结束这个终端") : t("结束这个 agent 的终端"));
      end.dataset.act = "end"; end.dataset.address = it.address;
      end.disabled = off || ending;
      if (asking) end.classList.add("danger", ...(this.armed ? [] : ["arming"]));
      if (hold) end.classList.add("hold");
      if (this.holding?.address === it.address) {
        end.classList.add("holding");
        end.style.animationDelay = `${-(this.now() - this.holding.at)}ms`;   // a redraw mid-hold keeps the fill where it was
      }
      if (can(this.getState(), "hire")) line.append(end);
      box.append(line);
      const warn = asking ? riskText(it.kind, risk) : null;
      if (warn) box.append(mk("div", "dock-note warn", warn));
      if (this.endNotes[it.address]) box.append(mk("div", "dock-note err", this.endNotes[it.address]));
    }
    return box;
  }

  /** dismiss (after the confirming second click): ends a known agent or office terminal; failures are a note on its line. */
  async dismiss(address) {
    this.confirmEnd = null; this.risk = {}; this.ending.add(address); delete this.endNotes[address];
    this.update();
    try {
      await this.request("dismiss", { address });
      this.actions.forget?.(address);   // dismissed on purpose: its desk is not kept for it (the pod can shrink)
    } catch (err) {
      this.endNotes[address] = isTransport(err) ? t("连接中断，不确定是否已结束（{m}）", { m: err.message }) : t("没结束：{m}", { m: err.message });
    } finally {
      this.ending.delete(address);
      this.update();
    }
  }
}

/** Backend toasts ({level, title, body}): a small stack at the top left under the dock, right of the secretary's panel
 *  while that is open or a strip (--left-panel, ui/conversations.js), newest on top, each gone after a few seconds; never in the pointer's way. */
export class Toasts {
  constructor({ host, ms = 6000 }) { this.ms = ms; this.root = mk("div", "toasts"); host.append(this.root); }
  show({ level = "info", title = "", body = "" } = {}) {
    const t = mk("div", `toast ${["warning", "error"].includes(level) ? level : "info"}`);
    t.setAttribute("role", "status");
    t.append(mk("div", "toast-title", String(title)));
    if (body) t.append(mk("div", "toast-body", String(body)));
    this.root.prepend(t);
    while (this.root.children.length > 4) this.root.lastChild.remove();
    setTimeout(() => t.remove(), this.ms);
    return t;
  }
}
