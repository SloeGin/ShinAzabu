// F7 · Ports panel. The backend scans the machine of the space named by set_shown (plus every machine with a live
// forward) every 5 s and publishes world.forwards[roomId] = { ok, mine, other, forwards: [{address, port, local}] }.
// This panel lists the shown floor's ports: one section per space that has ports of its own (or forwards still
// running), then the machine's other ports (no space's) folded under "show other ports", with forward / stop / open.
// It reflects the backend's lifetime rules (a forward whose remote port disappeared simply goes away). Text: textContent.

import { mk, btn, isTransport } from "./dialog.js";
import { t } from "../i18n.js";

const PENDING_MS = 12000; // the world only republishes forwards on the 5 s tick: keep a pending mark at most this long

// ---- pure ----

/**
 * The room the backend should scan for (set_shown): only the open ports panel's room, and only a remote one on the
 * shown floor. Otherwise null, so no remote machine is scanned over ssh while nobody looks at its ports.
 * panelRoomId: the panel's room while it is open, else null.
 */
export function shownRoom(state, floorMachine, panelRoomId = null) {
  if (floorMachine == null || !panelRoomId) return null; // local spaces need no forwarding
  const r = (state?.rooms ?? []).find((x) => x.id === panelRoomId);
  return r && (r.machine ?? null) === floorMachine ? panelRoomId : null;
}
const firstRoom = (state, floor) => {
  const rooms = (state?.rooms ?? []).filter((r) => (r.machine ?? null) === (floor ?? null));
  return (rooms.find((r) => r.online !== false) ?? rooms[0])?.id ?? null;
};

/** set_shown, sent only when the room changes, and again after a reconnect (a restarted backend forgot it). */
export class ShownSync {
  constructor(request) { this.request = request; this.last = undefined; }
  sync(room) {
    if (room === this.last) return false;
    this.last = room;
    Promise.resolve().then(() => this.request("set_shown", { room })).catch(() => { if (this.last === room) this.last = undefined; });
    return true;
  }
  reset() { this.last = undefined; }
}

const tildify = (p, home) => (p && home && (p === home || p.startsWith(home + "/")) ? "~" + p.slice(home.length) : p ?? "");

/**
 * The shown floor's ports: { floor, rooms, scanned, ok, offline, spaces: [{ room, rows, orphans }], other, home }.
 * A space is listed when it has ports of its own or forwards whose remote port went away; other: the machine's ports
 * that are no space's. A forward shows on its port's row whichever space started it. pending / errors are per port.
 */
export function floorPorts(state, floor, { pending = {}, errors = {}, now = Date.now() } = {}) {
  const rooms = (state?.rooms ?? []).filter((r) => (r.machine ?? null) === (floor ?? null));
  const fs = rooms.map((r) => [r, state?.forwards?.[r.id]]).filter(([, f]) => f);
  const live = new Map();
  for (const [, f] of fs) for (const x of f.forwards ?? []) if (!live.has(Number(x.port))) live.set(Number(x.port), x);
  const row = (p) => {
    const port = Number(p.port);
    const fw = live.get(port) ?? null;
    let pend = pending[port] && now - pending[port].at < PENDING_MS ? pending[port] : null;
    if (pend?.kind === "start" && fw) pend = null;
    if (pend?.kind === "stop" && !fw) pend = null;
    const forward = fw ? { address: fw.address, local: Number(fw.local) } : pend?.kind === "start" && pend.local ? { address: pend.address ?? null, local: pend.local } : null;
    return { port, proc: p.proc ?? "", cwd: p.cwd ?? "", forward, pending: pend?.kind ?? null, error: errors[port] ?? null };
  };
  const all = new Map(), owned = new Set();
  for (const [, f] of fs) {
    for (const p of [...(f.mine ?? []), ...(f.other ?? [])]) if (!all.has(Number(p.port))) all.set(Number(p.port), p);
    for (const p of f.mine ?? []) owned.add(Number(p.port));
  }
  const shown = new Set(), spaces = [];
  for (const [room, f] of fs) {
    const rows = (f.mine ?? []).filter((p) => !shown.has(Number(p.port))).map(row);   // a port two spaces share: the first's
    rows.forEach((r) => shown.add(r.port));
    // its forwards whose port is not in the latest scan (it just went away; the backend stops them after two scans)
    const orphans = (f.forwards ?? []).filter((x) => !all.has(Number(x.port))).map((x) => ({ ...row({ port: x.port }), gone: true }));
    if (rows.length || orphans.length) spaces.push({ room, rows, orphans });
  }
  const other = [...all.values()].filter((p) => !owned.has(Number(p.port))).sort((a, b) => a.port - b.port).map(row);
  return {
    floor: floor ?? null, rooms, scanned: fs.some(([, f]) => f.scanned !== false),   // published before the machine's first scan: not yet
    ok: fs.some(([, f]) => f.ok), offline: rooms.length > 0 && rooms.every((r) => r.online === false),
    spaces, other, home: fs.find(([, f]) => f.home)?.[1].home ?? "",
  };
}

export const localUrl = (local) => `http://localhost:${Number(local)}/`;

// ---- panel ----
export class PortsPanel {
  /** host; getState(); request(op, args); connected(); getFloor() → shown floor machine; onRoom(roomId) when it changes. */
  constructor({ host, getState, request, connected = () => true, getFloor = () => null, onRoom }) {
    Object.assign(this, { getState, request, connected, getFloor, onRoom });
    this.roomId = null; this.floor = undefined; this.pending = {}; this.errors = {}; this.sig = null; this.showOther = false;
    // a menu under the toolbar like the space list (app.js mounts it in the dock): a click outside or Esc puts it away
    const root = this.root = mk("div", "ports");
    root.hidden = true;
    root.setAttribute("role", "dialog");
    const head = mk("header", "ports-head");
    const titles = mk("div", "ports-titles");
    this.titleEl = mk("div", "ports-title", t("端口"));
    this.subEl = mk("div", "ports-sub");
    titles.append(this.titleEl, this.subEl);
    head.append(titles);
    this.body = mk("div", "ports-body");
    this.foot = mk("div", "ports-foot", t("每 5 秒扫一次远端端口；远端端口消失、空间关掉或退出程序时，转发会自动停。"));
    root.append(head, this.body, this.foot);
    host.append(root);
    this.body.addEventListener("click", (e) => this._click(e));
  }
  get isOpen() { return !this.root.hidden; }

  /** Open for the shown floor; roomId (a space's sign) picks the space the backend scans for and scrolls to it. roomId:
   *  the room named in set_shown (any space of the floor: the backend scans its machine). */
  open(roomId) {
    const floor = this.getFloor();
    const onFloor = roomId && this._rooms().some((r) => r.id === roomId);
    this.roomId = onFloor ? roomId : firstRoom(this.getState(), floor);
    if (floor !== this.floor) { this.floor = floor; this.pending = {}; this.errors = {}; this.showOther = false; }
    this.root.hidden = false;
    this.sig = null;
    this.onRoom?.(this.roomId);
    this.update();
    if (onFloor) [...this.body.querySelectorAll(".ports-sec")].find((x) => x.dataset.room === roomId)?.scrollIntoView?.({ block: "nearest" });
  }
  close() { if (!this.isOpen) return; this.root.hidden = true; this.onRoom?.(null); }
  handleKey(e) { if (this.isOpen && e.key === "Escape") { this.close(); return true; } return false; }
  reconnected() { this.sig = null; this.update(); }

  _rooms() {
    const floor = this.getFloor();
    return (this.getState()?.rooms ?? []).filter((r) => (r.machine ?? null) === (floor ?? null));
  }
  _view() { return floorPorts(this.getState(), this.getFloor(), { pending: this.pending, errors: this.errors }); }

  update() {
    if (!this.isOpen) return;
    const st = this.getState();
    // the floor changed under the panel (or the scanned space closed): follow it
    const rooms = this._rooms();
    if (!rooms.some((r) => r.id === this.roomId)) { const id = firstRoom(st, this.getFloor()); if (id !== this.roomId) { this.roomId = id; this.onRoom?.(id); } }
    const v = this._view();
    const online = this.connected();
    const sig = JSON.stringify([this.roomId, online, this.showOther, rooms.map((r) => [r.id, r.name, r.folder, r.online]), v]);
    if (sig === this.sig) return; // rebuild only on change: a patch between mousedown and mouseup must not eat the click
    this.sig = sig;

    const floor = this.getFloor();
    this.titleEl.textContent = floor ? t("{floor} · 端口", { floor }) : t("端口");
    this.subEl.textContent = "";
    const frag = document.createDocumentFragment();
    const say = (text, cls = "") => frag.append(mk("div", `ports-empty ${cls}`.trim(), text));
    if (!floor) say(t("本机的空间不需要端口转发，直接用 localhost 打开就行。切到远端楼层再看。"));
    else if (!rooms.length) say(t("这一层还没有空间。"));
    else if (v.offline) say(t("这台机器离线了，扫不到端口。"));
    else if (!v.scanned) say(t("正在扫描端口…（每 5 秒一次）"), "wait");
    else if (!v.ok) say(t("扫不到这台机器的端口（ssh 不通，或远端没有 ss）。"), "err");
    else {
      if (!online) say(t("后台没有连上，暂时不能转发。"), "err");
      if (!v.spaces.length) say(t("这一层的空间里没有进程在监听端口。"));
      for (const s of v.spaces) {
        frag.append(this._section(s.room, s.rows, online, v.home));
        if (s.orphans.length) frag.append(this._section(null, s.orphans, online, v.home, t("远端端口已不见（马上会自动停）"), s.room.id));
      }
      if (v.other.length) {
        const more = btn("ports-more", `${this.showOther ? "▾" : "▸"} ${t("显示其他端口（{n}）", { n: v.other.length })}`);
        more.dataset.act = "more";
        frag.append(more);
        if (this.showOther) frag.append(this._section(null, v.other, online, v.home, null, this.roomId));
      }
    }
    this.body.replaceChildren(frag);
  }

  /** One space's rows (room: its name and folder as the title), or rows under a plain title; roomId: the space a
   *  forward of these rows is started for (a space's own ports: that space; the other ports: the scanned space). */
  _section(room, rows, online, home, title = null, roomId = room?.id) {
    const sec = mk("section", "ports-sec");
    sec.dataset.room = roomId ?? "";
    if (room) {
      const h = mk("div", "ports-sec-title");
      h.append(mk("span", "ports-sec-name", room.name || room.id));
      if (room.folder) h.append(mk("span", "ports-sec-dir", tildify(room.folder, home)));
      sec.append(h);
    } else if (title) sec.append(mk("div", "ports-sec-title", title));
    for (const r of rows) {
      const li = mk("div", "ports-row" + (r.forward ? " fwd" : "") + (r.gone ? " gone" : ""));
      li.dataset.port = String(r.port);
      const info = mk("div", "ports-info");
      const top = mk("div", "ports-top");
      top.append(mk("span", "ports-port", `:${r.port}`));
      if (r.proc) top.append(mk("span", "ports-proc", r.proc));
      info.append(top);
      if (r.cwd) info.append(mk("div", "ports-cwd", tildify(r.cwd, home)));
      if (r.forward) info.append(mk("div", "ports-local", `→ localhost:${r.forward.local}` + (r.pending === "start" ? t("（确认中）") : "")));
      if (r.error) info.append(mk("div", "ports-err", r.error));
      const acts = mk("div", "ports-acts");
      const act = (cls, text, a, dis) => { const b = btn(`btn ${cls}`, text); b.dataset.act = a; b.dataset.port = String(r.port); b.disabled = !!dis; acts.append(b); };
      if (r.pending === "stop") acts.append(mk("span", "ports-wait", t("正在停止…")));
      else if (r.forward) {
        act("primary", t("打开"), "open", !online);
        if (r.forward.address) act("ghost", t("停止"), "stop", !online);
      } else if (r.pending === "start") acts.append(mk("span", "ports-wait", t("正在转发…")));
      else act("", t("转发"), "start", !online || r.gone);
      li.append(info, acts);
      sec.append(li);
    }
    return sec;
  }

  _click(e) {
    const b = e.target?.closest?.("button");
    if (!b || !this.body.contains(b) || b.disabled) return;
    const a = b.dataset.act;
    if (a === "more") { this.showOther = !this.showOther; this.update(); return; }
    const port = Number(b.dataset.port);
    const v = this._view();
    const r = [...v.spaces.flatMap((s) => [...s.rows, ...s.orphans]), ...v.other].find((x) => x.port === port);
    if (!r) return;
    if (a === "start") this.start(port, b.closest(".ports-sec")?.dataset.room || this.roomId);
    else if (a === "stop" && r.forward?.address) this.stop(port, r.forward.address);
    else if (a === "open" && r.forward) this.request("open_url", { url: localUrl(r.forward.local) }).catch((err) => this._err(port, t("打不开：{m}", { m: err.message })));
  }
  _err(port, text) { if (text) this.errors[port] = text; else delete this.errors[port]; this.update(); }

  /** forward_start once per port (for roomId: the space whose ports these are): a second click while pending is ignored. */
  async start(port, roomId = this.roomId) {
    const floor = this.getFloor();
    if (this.pending[port] && Date.now() - this.pending[port].at < PENDING_MS) return false;
    this.pending[port] = { kind: "start", at: Date.now() };
    this._err(port, null);
    try {
      const r = await this.request("forward_start", { roomId, port });
      if (this.getFloor() === floor) this.pending[port] = { kind: "start", at: Date.now(), local: Number(r?.local) || null, address: r?.address ?? null };
      this.update();
      return true;
    } catch (err) {
      delete this.pending[port];
      this._err(port, isTransport(err) ? t("连接中断，不确定转发是否已开始（{m}）", { m: err.message }) : t("转发失败：{m}", { m: err.message }));
      return false;
    }
  }
  async stop(port, address) {
    if (this.pending[port]?.kind === "stop" && Date.now() - this.pending[port].at < PENDING_MS) return false;
    this.pending[port] = { kind: "stop", at: Date.now() };
    this._err(port, null);
    try { await this.request("forward_stop", { address }); this.update(); return true; } catch (err) {
      delete this.pending[port];
      this._err(port, t("停止失败：{m}", { m: err.message }));
      return false;
    }
  }
}
