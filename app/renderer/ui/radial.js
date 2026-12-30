// Quick radial: a click on a space's sign opens a ring of choices where the click was. First ring, clockwise from the
// top: Find, Dismiss, Close and Hire. Find and Dismiss open a second ring with one slice per agent / office terminal;
// its hub goes back. Find opens the selected drawer with the focus in it. Close is confirmed in place, and Hire opens
// the hire form. Slices carry only an icon; the dark hub names what the pointer is on. In the
// second ring each slice is a person's agent logo: hovering draws a thin line from it to that person and shows their
// name tag (the same tag as holding Space); someone out of view (wandering off, off-screen, under the ring) is found
// first: the camera turns where it stands until they are on screen. When dismissing, a click asks once more,
// a second click dismisses; an agent at work or a terminal running a program warns instead and is dismissed by holding
// its slice down for HOLD_MS (after the same GUARD_MS wait).
// At most RADIAL_MAX slices: with more people the bottom slice is "next page" (the last page wraps to the first).

import { mk, isTransport } from "./dialog.js";
import { manageItems, GUARD_MS, HOLD_MS, dismissRisk, riskText, needsHold, roomMembers } from "./dock.js";
import { agentBadge } from "./nametags.js";
import { receptionMods, unreadOf, unreadText, modIconUrl } from "../scene/modlist.js";
import { can, canClose, linked } from "../source.js";
import { t } from "../i18n.js";
import { RING_R as R_OUT, seekHead } from "../scene/seek.js";
export { searchTurn, seekPoint } from "../scene/seek.js";

export const RADIAL_MAX = 6;
const R_IN = 46, GAP = 0;
// a close / dismiss is asked once, then a second click does it, but not before GUARD_MS (dock.js; a double click is not
// a yes); the question goes away CONFIRM_MS after it became answerable
const CONFIRM_MS = 4000;
const SVGNS = "http://www.w3.org/2000/svg";
const svg = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };

/**
 * One page of the second ring: { slots, next, page, pages }. Up to max people fit on one page; with more, a page holds
 * max − 1 and the last slot is "next". page wraps (the last page's next goes back to the first).
 */
export function radialPage(items, page = 0, max = RADIAL_MAX) {
  const n = items?.length ?? 0;
  if (n <= max) return { slots: [...(items ?? [])], next: false, page: 0, pages: 1 };
  const per = max - 1, pages = Math.ceil(n / per), p = ((page % pages) + pages) % pages;
  return { slots: items.slice(p * per, p * per + per), next: true, page: p, pages };
}

/**
 * Centre angle (radians, screen coords: 0 = right, π/2 = down) of slice k of n. Without a "next" slice the first one is
 * at the top and the rest follow clockwise; with one, it (the last slice) is at the bottom.
 */
export function sliceAngle(k, n, withNext = false) {
  const step = (2 * Math.PI) / n;
  return withNext ? Math.PI / 2 + (k + 1) * step : -Math.PI / 2 + k * step;
}

/** SVG path of an annular slice centred on angle a, spanning `span` radians, between radii r0 and r1 (centre 0,0). */
export function slicePath(a, span, r0 = R_IN, r1 = R_OUT, gap = GAP) {
  const p = (r, th) => `${(r * Math.cos(th)).toFixed(2)} ${(r * Math.sin(th)).toFixed(2)}`;
  if (span >= 2 * Math.PI - 1e-6) {   // one slice: the whole ring
    return `M ${p(r1, 0)} A ${r1} ${r1} 0 1 1 ${p(r1, Math.PI)} A ${r1} ${r1} 0 1 1 ${p(r1, 0)} Z M ${p(r0, 0)} A ${r0} ${r0} 0 1 0 ${p(r0, Math.PI)} A ${r0} ${r0} 0 1 0 ${p(r0, 0)} Z`;
  }
  const a0 = a - span / 2 + gap / 2, a1 = a + span / 2 - gap / 2, g0 = (gap * r1) / r0 / 2;
  const b0 = a - span / 2 + g0, b1 = a + span / 2 - g0, large = span > Math.PI ? 1 : 0;
  return `M ${p(r1, a0)} A ${r1} ${r1} 0 ${large} 1 ${p(r1, a1)} L ${p(r0, b1)} A ${r0} ${r0} 0 ${large} 0 ${p(r0, b0)} Z`;
}

/** SVG path of an arc (stroke only) centred on angle a, spanning `span` radians, at radius r. */
export function arcPath(a, span, r) {
  const p = (th) => `${(r * Math.cos(th)).toFixed(2)} ${(r * Math.sin(th)).toFixed(2)}`;
  const s = Math.min(span, 2 * Math.PI - 1e-3), a0 = a - s / 2 + 0.02, a1 = a + s / 2 - 0.02;
  return `M ${p(a0)} A ${r} ${r} 0 ${s > Math.PI ? 1 : 0} 1 ${p(a1)}`;
}

// line icons for the first ring (24 × 24, stroked in the text colour)
const ICONS = {
  hire: ["M15 19a6 6 0 0 0-12 0", "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8", "M19 8v6", "M16 11h6"],
  fire: ["M15 19a6 6 0 0 0-12 0", "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8", "M16 11h6"],
  // hire's / fire's person, a lens where their + / − is
  find: ["M15 19a6 6 0 0 0-12 0", "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8", "M18.5 13a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5", "M20.3 12.3l1.9 1.9"],
  chat: ["M20 12a7.5 6.5 0 0 1-11 5.8L4 19.5l1.4-4A6.3 6.3 0 0 1 4.5 12 7.8 6.6 0 0 1 20 12", "M8.8 12h.01", "M12.3 12h.01", "M15.8 12h.01"],
  close: ["M12 3v8", "M6.3 6.8a8 8 0 1 0 11.4 0"],
  next: ["M9 6l6 6-6 6"],
  manage: ["M4 7h10", "M18 7h2", "M4 17h2", "M10 17h10", "M16 5v4", "M8 15v4"],
};
export function actionIcon(name, doc = globalThis.document) {
  const mkS = (tag, attrs) => { const e = doc.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };
  const e = mkS("svg", { class: "radial-glyph", viewBox: "0 0 24 24", width: 22, height: 22, fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round" });
  for (const d of ICONS[name] ?? []) e.append(mkS("path", { d }));
  return e;
}

const LINK_SAMPLES = 40, LINK_GROW_MS = 260, LINK_PULSE_MS = 1100;
const SEEK_DWELL_MS = 160;   // a hover this long on someone out of view moves the camera to them



/** World points of a parabola from a to b ({x, y, z}), rising by a third of their distance (0.5 – 3 m) in the middle. */
export function arcPoints(a, b, n = LINK_SAMPLES) {
  const lift = Math.min(3, Math.max(0.5, Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 3));
  return Array.from({ length: n + 1 }, (_, i) => {
    const u = i / n;
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u + 4 * lift * u * (1 - u), z: a.z + (b.z - a.z) * u };
  });
}
/** The point at fraction u (0 – 1) of a polyline's length. */
export function pointAt(pts, u) {
  const segs = []; let total = 0;
  for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); segs.push(l); total += l; }
  let left = Math.max(0, Math.min(1, u)) * total;
  for (let i = 0; i < segs.length; i++) {
    if (left <= segs[i] || i === segs.length - 1) { const f = segs[i] ? Math.min(1, left / segs[i]) : 0; return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * f, y: pts[i].y + (pts[i + 1].y - pts[i].y) * f }; }
    left -= segs[i];
  }
  return { ...pts[0] };
}
/** The first fraction k (0 – 1, by length) of a polyline. */
export function cutAt(pts, k) {
  if (k >= 1) return pts;
  const end = pointAt(pts, k), out = [pts[0]];
  let total = 0; const lens = [0];
  for (let i = 1; i < pts.length; i++) { total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); lens.push(total); }
  for (let i = 1; i < pts.length && lens[i] < k * total; i++) out.push(pts[i]);
  out.push(end);
  return out;
}

export class QuickRadial {
  /**
   * host; getState(); request(op, args); connected(); zoneColor(roomId) → css colour | null; tags: NameTags (pin, anchor,
   * anchor3); getOffice() → window.__office (camera, core.canvas) for the 3D link; THREE: the three.js namespace;
   * actions: { hire(roomId), fire(address)? and group(id)?, linkFirst()? (Orca: a bot ends there; a group's panel; the link its groups need), open(address)? (its drawer, focused), forget(address)?, toast({level, title, body})? }.
   */
  constructor({ host, getState, request, connected = () => true, zoneColor = () => null, tags = null, getOffice = () => null, THREE = globalThis.THREE, now = () => (globalThis.performance ?? Date).now(), actions = {},
    timers = { set: (f, ms) => setTimeout(f, ms), clear: (id) => clearTimeout(id) } }) {
    Object.assign(this, { getState, request, connected, zoneColor, tags, getOffice, THREE, now, actions, timers });
    this.risk = {}; this.holding = null;   // dismiss_check answers (address → "pending" | { busy, what }); a held slice
    const win = host.ownerDocument?.defaultView ?? globalThis;
    win.addEventListener("pointerup", () => this._holdStop());
    win.addEventListener("pointercancel", () => this._holdStop());
    this.root = mk("div", "radial-layer");
    this.root.hidden = true;
    // the link to the hovered person: a glow, a bright core and flowing dashes on one curve, pulses running along it,
    // a dot where it leaves the ring and a ripple where it lands
    this.lines = svg("svg", { class: "radial-lines" });
    const defs = svg("defs"), glow = svg("filter", { id: "radial-link-blur", x: "-20%", y: "-20%", width: "140%", height: "140%" });
    glow.append(svg("feGaussianBlur", { stdDeviation: 3 }));
    defs.append(glow);
    this.linkGlow = svg("path", { class: "radial-link-glow", filter: "url(#radial-link-blur)" });
    this.line = svg("path", { class: "radial-link" });
    this.flow = svg("path", { class: "radial-link-flow" });
    this.pulses = [0, 1].map(() => svg("circle", { class: "radial-link-pulse", r: 2.6 }));
    this.startDot = svg("circle", { class: "radial-link-end", r: 2.6 });
    this.dot = svg("circle", { class: "radial-link-end", r: 3 });
    this.ripple = svg("circle", { class: "radial-link-ripple", r: 3 });
    this.lines.append(defs, this.linkGlow, this.line, this.flow, ...this.pulses, this.startDot, this.ripple, this.dot);
    this.linkAt = 0; this.linkKey = null;
    this.ring = mk("div", "radial");
    this.root.append(this.ring, this.lines);   // the line runs over the ring
    host.append(this.root);
    this.room = null; this.mods = false; this.level = 1; this.mode = "fire"; this.page = 0; this.confirm = null; this.hover = null; this.sig = null; this.raf = 0;
    this.slices = [];
  }
  get isOpen() { return !this.root.hidden; }

  /** Open at client point (x, y) for a space; a second open moves it. */
  open(roomId, x, y, mods = false) {
    this.group = null; this.room = roomId; this.mods = mods; this.modOrder = null; this.level = 1; this.mode = "fire"; this.page = 0; this._setConfirm(null); this.hover = null; this.sig = null;
    const pad = R_OUT + 14;
    this.x = Math.max(pad, Math.min(innerWidth - pad, x)); this.y = Math.max(pad, Math.min(innerHeight - pad, y));
    this.ring.style.left = `${this.x}px`; this.ring.style.top = `${this.y}px`;
    this.root.hidden = false;
    this.ring.classList.remove("in"); void this.ring.offsetWidth; this.ring.classList.add("in");
    this.update();
    this._start();
  }
  /** The reception computer's ring at client point (x, y): mods without an area (enabled, not invalid), those with unread first, + Manage. */
  openMods(x, y) {
    this.open(null, x, y, true);
  }
  /** A group's ring at client point (x, y): its chats, join, close, leave. */
  openGroup(id, x, y) { this.open(null, x, y); this.group = id; this.root.hidden = false; this.sig = null; this.update(); this._start(); }
  _start() {
    if (!this.raf && typeof requestAnimationFrame === "function") { const loop = () => { this.raf = requestAnimationFrame(loop); this._line(); this._guardArc(); }; loop(); }
  }
  close() {
    if (!this.isOpen) return;
    clearTimeout(this.seekTimer);
    this.root.hidden = true; this.room = null; this.group = null; this.mods = false; this.pointer = null; this._setConfirm(null); this._hover(null);
    if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
  }
  /** Esc: the second ring goes back to the first; the first closes. */
  handleKey(e) {
    if (!this.isOpen || e.key !== "Escape") return false;
    if (this.level === 2) this._level(1); else this.close();
    return true;
  }
  /** A pointer down outside the ring closes it. */
  outside(target) { if (this.isOpen && !this.ring.contains(target)) this.close(); }

  _modItems() {
    const mods = receptionMods(this.getState()?.mods ?? []);
    this.modOrder ??= mods.map((m) => m.id);   // as it was when opened: a new message moves nothing under the pointer
    const at = (m) => { const i = this.modOrder.indexOf(m.id); return i < 0 ? Infinity : i; };
    mods.sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
    return [...mods.map((m) => ({ id: m.id, name: m.name ?? m.id, iconUrl: modIconUrl(m), unread: unreadOf(m) })), { id: "", manage: true }];
  }
  _room() { return (this.getState()?.rooms ?? []).find((r) => r.id === this.room) ?? null; }
  _group() { return this.group == null ? null : (this.getState()?.groups ?? []).find((g) => g.id === this.group) ?? null; }
  _items() {
    if (this.group == null) return manageItems(this.getState(), this.room);
    const g = this._group(), join = this.mode === "join";
    return (this.getState()?.people ?? []).filter((p) => (g?.members.includes(p.address) ?? false) !== join).map((p) => ({ kind: "agent", address: p.address, name: p.name || p.address, state: "" }));
  }
  _offline() { if (this.group != null) return !this.connected(); const r = this._room(); return !r || r.online === false || !this.connected(); }
  /** To ring n; the second one dismisses (mode "fire") or opens (mode "find"). */
  _level(n, mode = this.mode) { this.level = n; this.mode = mode; this.page = 0; this._setConfirm(null); this._hover(null); this.sig = null; this.update(); }
  _setConfirm(key) {
    this._holdStop();
    this.confirm = key; this.confirmAt = this.now(); this.armed = false; this.risk = {};
    clearTimeout(this.confirmTimer); clearTimeout(this.armTimer);
    if (key == null) return;
    this.armTimer = setTimeout(() => { if (this.confirm === key) { this.armed = true; this.sig = null; this.update(); } }, GUARD_MS);
    this._expire(key, GUARD_MS + CONFIRM_MS);
    if (this.level === 2 && key !== "next" && this.group == null) {
      this.risk = { [key]: "pending" };
      dismissRisk(this.request, key).then((r) => { if (this.confirm === key) { this.risk = { [key]: r }; this.sig = null; this.update(); } });
    }
  }
  _expire(key, ms) {
    clearTimeout(this.confirmTimer);
    this.confirmTimer = setTimeout(() => { if (this.confirm === key && this.holding?.key !== key) { this.confirm = null; this.risk = {}; this.sig = null; this.update(); } }, ms);
  }
  /** The asked, busy person's slice pressed after GUARD_MS: dismissed once held for HOLD_MS. */
  _holdDown(s) {
    if (this.group != null || s.kind !== "person" || s.disabled || this.holding || this.confirm !== s.key || !needsHold(this.risk[s.key]) || !this._ready(s.key)) return;
    this.holding = { key: s.key, at: this.now() };
    this.holdTimer = this.timers.set(() => {
      if (this.holding?.key !== s.key) return;
      this.holding = null; this.close(); this._dismiss(s.item);
    }, HOLD_MS);
  }
  _holdStop() {
    if (!this.holding) return;
    this.timers.clear(this.holdTimer);
    const key = this.holding.key; this.holding = null;
    if (this.confirm === key) this._expire(key, CONFIRM_MS);
  }
  /** A second click on what is being asked: only once the guard time is over. */
  _ready(key) { return this.confirm === key && this.now() - this.confirmAt >= GUARD_MS; }

  /**
   * The slices to draw now: [{ key, kind, icon, hint, sub?, item?, disabled?, danger? }] and the centre's resting text.
   * Slices show only an icon (an agent's own logo in the second ring); the centre names what the pointer is on.
   */
  _model() {
    if (this.mods) {
      const pg = radialPage(this._modItems(), this.page);
      this.page = pg.page;
      const slices = pg.slots.map((it) => it.manage ? { key: "manage", kind: "manage", icon: "manage", hint: t("管理") }
        : { key: `mod:${it.id}`, kind: "mod", modId: it.id,   // never "manage" / "next", whatever the id
            iconUrl: it.iconUrl, hint: it.name, unread: it.unread, sub: it.unread ? t("{n} 条未读", { n: unreadText(it.unread) }) : "" });
      if (pg.next) slices.push({ key: "next", kind: "next", icon: "next", hint: t("下一页"), sub: `${pg.page + 1} / ${pg.pages}` });
      return { withNext: pg.next, center: { title: t("模组"), sub: pg.pages > 1 ? `${pg.page + 1} / ${pg.pages}` : "" }, slices };
    }
    const r = this._room(), off = this._offline(), g = this._group();
    if (this.level === 1 && this.group != null) {
      const asking = this.confirm === "close", n = g?.members.length ?? 0, all = (this.getState()?.people ?? []).length;
      return { withNext: false, center: { title: g?.name ?? "", sub: t("{n} 人", { n }) }, slices: [
        { key: "chat", kind: "chat", icon: "chat", hint: t("群聊") },
        { key: "join", kind: "join", icon: "hire", hint: t("加入"), sub: all > n ? "" : t("都在里面了"), disabled: off || all <= n },
        { key: "close", kind: "close", icon: "close", hint: asking ? t("确认关闭") : t("关闭组群"), sub: asking ? (this.armed ? t("再点一次") : t("稍等")) : "", warn: asking ? t("不能恢复") : null, danger: asking, disabled: off },
        { key: "leave", kind: "leave", icon: "fire", hint: t("退出"), sub: n > 1 ? "" : t("最后一个不能退出"), disabled: off || n < 2 },
      ] };
    }
    if (this.level === 1) {
      const n = this._items().length, asking = this.confirm === "close";
      return {
        withNext: false,
        center: { sub: r?.online === false ? t("离线") : "" },
        slices: [
          { key: "find", kind: "find", icon: "find", hint: t("找人"), sub: n ? "" : t("没有人"), disabled: off || !n },
          { key: "fire", kind: "fire", icon: "fire", hint: can(this.getState(), "hire") ? t("解雇") : t("解散 bot"), sub: !n ? t("没有人") : can(this.getState(), "hire") ? "" : t("在 Orca 里完成"), disabled: off || !n },
          { key: "close", kind: "close", icon: "close", hint: asking ? t("确认关闭") : t("关闭"), sub: asking ? (this.armed ? t("再点一次") : t("稍等")) : "", warn: asking && !can(this.getState(), "rooms") ? t("可以再打开") : null, danger: asking, disabled: off },
          { key: "hire", kind: "hire", icon: "hire", hint: can(this.getState(), "hire") ? t("招人") : t("新建 bot"), sub: can(this.getState(), "hire") ? "" : t("在 Orca 里完成"), disabled: off },
        ].filter((s) => s.key === "find" || (s.key === "close" ? canClose(this.getState(), this.room) : can(this.getState(), "hire") || can(this.getState(), "projects"))),
      };
    }
    const pg = radialPage(this._items(), this.page);
    this.page = pg.page;
    const people = new Map((this.getState()?.people ?? []).map((p) => [p.address, p]));
    const find = this.mode === "find";
    const slices = pg.slots.map((it) => {
      const app = it.kind === "terminal" ? "shell" : people.get(it.address)?.app ?? null;
      if (this.group != null) { const ask = this.confirm === it.address; return { key: it.address, kind: "person", item: it, app, hint: it.name, sub: this.mode === "join" ? t("加入") : ask ? (this.armed ? t("再点一次") : t("稍等")) : t("退出"), danger: ask, disabled: off }; }
      if (find) return { key: it.address, kind: "person", item: it, app, hint: it.name, sub: it.state || "", disabled: off };
      const asking = this.confirm === it.address, term = it.kind === "terminal";
      const risk = asking ? this.risk[it.address] : null, hold = risk?.busy === true;
      return { key: it.address, kind: "person", item: it, app,
        hint: asking ? (term ? t("确认关闭") : t("确认解雇")) : term ? t("关闭") : t("解雇"),
        sub: asking ? (hold ? (this.armed ? t("按住 1.5 秒") : t("稍等，然后按住 1.5 秒")) : this.armed ? t("再点一次") : t("稍等")) : "",
        warn: asking ? riskText(it.kind, risk, true) : null, danger: asking, disabled: off };
    });
    if (pg.next) slices.push({ key: "next", kind: "next", icon: "next", hint: t("下一页"), sub: `${pg.page + 1} / ${pg.pages}` });
    return { withNext: pg.next, center: { title: t("返回"), sub: pg.pages > 1 ? `${pg.page + 1} / ${pg.pages}` : "" }, slices };
  }

  update() {
    if (!this.isOpen) return;
    if (!this.mods && !(this.group != null ? this._group() : this._room())) { if (this.group != null || this.room != null) this.close(); return; }
    if (this.level === 2 && !this._items().length) { this.level = 1; this.page = 0; this._setConfirm(null); }   // everyone left
    const m = this._model();
    const sig = JSON.stringify([this.level, this.mode, this.page, m.center, m.slices.map((s) => [s.key, s.hint, s.sub, s.warn, s.danger, s.disabled, s.app, s.iconUrl, s.unread])]);
    if (sig === this.sig) return;
    this.sig = sig;
    this.center = m.center;
    const size = 2 * (R_OUT + 10);
    const face = svg("svg", { class: "radial-face", width: size, height: size, viewBox: `${-size / 2} ${-size / 2} ${size} ${size}` });
    face.append(svg("circle", { r: R_OUT + 1.5, class: "radial-rim" }));
    const labels = mk("div", "radial-labels");
    const n = m.slices.length, span = (2 * Math.PI) / n, rm = (R_IN + R_OUT) / 2;
    this.slices = m.slices.map((s, k) => {
      const a = sliceAngle(k, n, m.withNext);
      const path = svg("path", { d: slicePath(a, span, R_IN, R_OUT, 0), class: `radial-slice${s.disabled ? " disabled" : ""}`, "data-slice": s.key });
      face.append(path);
      const lab = mk("div", `radial-icon${s.danger ? " danger" : ""}${s.disabled ? " disabled" : ""}`);
      lab.style.left = `${(rm * Math.cos(a)).toFixed(1)}px`; lab.style.top = `${(rm * Math.sin(a)).toFixed(1)}px`;
      if (s.kind === "mod") { const img = mk("img", "radial-modicon"); img.alt = ""; if (s.iconUrl) img.setAttribute("src", s.iconUrl); lab.append(img); if (s.unread) lab.append(mk("span", "radial-count", unreadText(s.unread))); }
      else lab.append(s.kind === "person" ? agentBadge(s.app) : actionIcon(s.icon));
      labels.append(lab);
      path.addEventListener("pointerenter", (e) => { this._mouse(e); this._hover(s.key); });
      path.addEventListener("pointermove", (e) => this._mouse(e));
      path.addEventListener("pointerleave", () => { if (this.hover === s.key) this._hover(null); if (this.holding?.key === s.key) this._holdStop(); });
      path.addEventListener("pointerdown", () => this._holdDown(s));
      path.addEventListener("click", (e) => { e.stopPropagation(); this._pick(s); });
      return { ...s, a, span, path, lab };
    });
    // thin dividers from the hub to the rim (none for a single slice)
    if (n > 1) for (let k = 0; k < n; k++) {
      const b = sliceAngle(k, n, m.withNext) + span / 2;
      face.append(svg("line", { class: "radial-divider", x1: (R_IN * Math.cos(b)).toFixed(2), y1: (R_IN * Math.sin(b)).toFixed(2), x2: (R_OUT * Math.cos(b)).toFixed(2), y2: (R_OUT * Math.sin(b)).toFixed(2) }));
    }
    this.arc = svg("path", { class: "radial-arc" });
    this.guard = svg("path", { class: "radial-guard" });   // fills the asked slice's rim over GUARD_MS
    face.append(this.arc, this.guard);
    const canGoBack = !this.mods && this.level === 2;
    const hub = svg("circle", { r: R_IN - 2, class: `radial-hub${canGoBack ? "" : " still"}` });
    hub.addEventListener("click", (e) => { e.stopPropagation(); if (canGoBack) this._level(1); });
    hub.addEventListener("pointerenter", () => this._hover("hub"));
    hub.addEventListener("pointerleave", () => { if (this.hover === "hub") this._hover(null); });
    face.append(hub);
    this.centerEl = mk("div", "radial-center");
    const glass = mk("div", "radial-glass");   // frosts the office behind the ring (the ring itself is translucent)
    glass.style.width = glass.style.height = `${2 * R_OUT + 3}px`;
    this.ring.replaceChildren(glass, face, labels, this.centerEl);
    if (this.hover != null && this.hover !== "hub" && !this.slices.some((s) => s.key === this.hover)) this.hover = null;
    this._hover(this.hover);
  }

  /** Someone the ring points at is out of view: bring them into it (scene/seek.js). An imported theme's scene does it on its own side. */
  _seek(address) {
    const office = this.getOffice?.(), canvas = office?.core?.canvas;
    if (!canvas) return false;
    const rect = canvas.getBoundingClientRect(), ring = { x: this.x - rect.left, y: this.y - rect.top }, size = { width: rect.width, height: rect.height };
    return office.seek ? office.seek(address, ring, size) : seekHead(office, address, ring, size, this.THREE);
  }
  _mouse(e) { if (Number.isFinite(e?.clientX) && Number.isFinite(e?.clientY)) this.pointer = { x: e.clientX, y: e.clientY }; }
  _hover(key) {
    if (key !== this.hover) {
      clearTimeout(this.seekTimer);
      const s = this.level === 2 ? this.slices.find((x) => x.key === key && x.kind === "person") : null;
      if (s) this.seekTimer = setTimeout(() => { if (this.hover === key && this.isOpen) this._seek(key); }, SEEK_DWELL_MS);
    }
    this.hover = key;
    const sl = this.slices.find((s) => s.key === key) ?? null;
    for (const s of this.slices) { s.path.classList.toggle("hover", s === sl && !s.disabled); s.lab.classList.toggle("hover", s === sl && !s.disabled); }
    if (this.arc) {
      this.arc.classList.toggle("on", !!sl && !sl.disabled);
      this.arc.classList.toggle("danger", !!sl?.danger);
      if (sl) this.arc.setAttribute("d", arcPath(sl.a, sl.span, R_OUT + 5));
    }
    if (this.centerEl) {
      const c = sl ? { title: sl.hint, sub: sl.sub, warn: sl.warn, danger: sl.danger } : this.center;
      this.centerEl.classList.toggle("danger", !!c?.danger);
      this.centerEl.classList.toggle("dim", !!c?.dim);
      this.centerEl.replaceChildren(c?.icon ? actionIcon(c.icon) : mk("span", "radial-center-title", c?.title ?? ""));
      if (c?.warn) this.centerEl.append(mk("span", "radial-center-warn", c.warn));
      if (c?.sub) this.centerEl.append(mk("span", "radial-center-sub", c.sub));
    }
    this.tags?.pin(this.level === 2 && sl?.kind === "person" ? key : null);
    this._line();
  }
  /**
   * The asked slice's rim fills (red) over GUARD_MS: until it is full a second click does nothing. While a busy one is
   * held, the rim fills again over HOLD_MS (brighter): the hold is done when it is full.
   */
  _guardArc() {
    const sl = this.confirm != null ? this.slices.find((s) => s.key === this.confirm) : null;
    if (!this.guard) return;
    this.guard.classList.toggle("on", !!sl);
    const held = !!sl && this.holding?.key === sl.key;
    this.guard.classList.toggle("holding", held);
    if (!sl) return;
    const k = held ? Math.min(1, (this.now() - this.holding.at) / HOLD_MS) : Math.min(1, (this.now() - this.confirmAt) / GUARD_MS);
    const a0 = sl.a - sl.span / 2;
    this.guard.setAttribute("d", arcPath(a0 + (sl.span * k) / 2, Math.max(1e-3, sl.span * k), R_OUT + 5));
    this.guard.classList.toggle("ready", k >= 1);
  }
  /**
   * The link from the pointer on the hovered person's slice to their name tag, redrawn every frame while open (people
   * walk, the camera moves): a parabola in the world from the point under the pointer to just above the person's head, projected to
   * the screen; it grows out over LINK_GROW_MS, then pulses run along it toward the person and a ripple marks the end.
   */
  _line(now = this.now()) {
    const sl = this.level === 2 ? this.slices.find((s) => s.key === this.hover && s.kind === "person") : null;
    const to = sl ? this.tags?.anchor(sl.key) : null;
    if (!to) { this.lines.classList.remove("on", "landed"); this.linkKey = null; return; }
    if (this.linkKey !== sl.key) { this.linkKey = sl.key; this.linkAt = now; this.lines.classList.remove("landed"); }
    const asking = this.confirm === sl.key;                                  // waiting for the confirming click: red
    this.lines.style.setProperty("--link", asking ? "#e8483c" : this.zoneColor(this.room) ?? "#9fd8ff");
    this.lines.classList.toggle("danger", asking);
    // from the pointer (where the hand is); without one (shots, keyboard) from the middle of the slice
    const rm = (R_IN + R_OUT) / 2;
    const from = this.pointer ?? { x: this.x + rm * Math.cos(sl.a), y: this.y + rm * Math.sin(sl.a) };
    const pts = this._curve(from, to, this.tags?.anchor3?.(sl.key) ?? null);
    const grow = Math.min(1, (now - this.linkAt) / LINK_GROW_MS), k = 1 - (1 - grow) ** 3;   // ease-out
    const shown = cutAt(pts, k);
    const d = "M " + shown.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" L ");
    for (const el of [this.linkGlow, this.line, this.flow]) el.setAttribute("d", d);
    const head = shown[shown.length - 1];
    this.startDot.setAttribute("cx", from.x.toFixed(1)); this.startDot.setAttribute("cy", from.y.toFixed(1));
    this.dot.setAttribute("cx", head.x.toFixed(1)); this.dot.setAttribute("cy", head.y.toFixed(1));
    this.ripple.setAttribute("cx", to.x.toFixed(1)); this.ripple.setAttribute("cy", to.y.toFixed(1));
    this.lines.classList.add("on");
    this.lines.classList.toggle("landed", grow >= 1);
    this.pulses.forEach((c, i) => {
      if (grow < 1) { c.setAttribute("opacity", "0"); return; }
      const u = (((now - this.linkAt - LINK_GROW_MS) / LINK_PULSE_MS + i / this.pulses.length) % 1 + 1) % 1;
      const p = pointAt(pts, u);
      c.setAttribute("cx", p.x.toFixed(1)); c.setAttribute("cy", p.y.toFixed(1));
      c.setAttribute("opacity", Math.sin(Math.PI * u).toFixed(2));
    });
  }
  /** Screen points of the link: the projected 3D parabola when the camera is known, else a 2D arc bowing upward. */
  _curve(from, to, end3) {
    const office = this.getOffice?.(), camera = office?.camera, canvas = office?.core?.canvas, T = this.THREE;
    if (end3 && camera && canvas && T) {
      const rect = canvas.getBoundingClientRect();
      const ndc = (x, y) => [((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1];
      const [nx, ny] = ndc(from.x, from.y);
      const o = new T.Vector3(nx, ny, -1).unproject(camera), far = new T.Vector3(nx, ny, 1).unproject(camera);
      const dir = far.sub(o);
      const t = Math.abs(dir.y) > 1e-6 ? (end3.y - o.y) / dir.y : -1;          // where the ray meets the head's height
      if (t > 0 && t < 1) {
        const start = { x: o.x + dir.x * t, y: end3.y, z: o.z + dir.z * t };
        const out = [], v = new T.Vector3();
        for (const w of arcPoints(start, end3, LINK_SAMPLES)) {
          v.set(w.x, w.y, w.z).project(camera);
          out.push({ x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height });
        }
        out[0] = { ...from }; out[out.length - 1] = { ...to };                 // exact ends (rounding)
        return out;
      }
    }
    const dist = Math.hypot(to.x - from.x, to.y - from.y), c = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 - 0.35 * dist };
    return Array.from({ length: LINK_SAMPLES + 1 }, (_, i) => {
      const u = i / LINK_SAMPLES, a = (1 - u) ** 2, b = 2 * u * (1 - u), e = u * u;
      return { x: a * from.x + b * c.x + e * to.x, y: a * from.y + b * c.y + e * to.y };
    });
  }

  _pick(s) {
    if (s.disabled) return;
    if (s.kind === "mod") { const id = s.modId; this.close(); this.actions.openMod?.(id); return; }
    if (s.kind === "manage") { this.close(); this.actions.manageMods?.(); return; }
    if (s.kind === "chat") { const id = this.group; this.close(); this.actions.group?.(id); return; }
    if (this.group != null && this.level === 1 && !linked(this.getState())) { this.close(); this.actions.linkFirst?.(); return; }
    if (s.kind === "join" || s.kind === "leave") { this._level(2, s.kind); return; }
    if (s.kind === "person" && this.mode === "fire" && !can(this.getState(), "hire")) { const a = s.key; this.close(); this.actions.fire?.(a); return; }
    if (s.kind === "person" && this.mode === "join") { const group = this.group; this.close(); this._change("group_join", { group, address: s.key }, s.item.name); return; }
    if (s.kind === "hire") { const id = this.room; this.close(); this.actions.hire?.(id); return; }
    if (s.kind === "find" || s.kind === "fire") { this._level(2, s.kind); return; }
    if (s.kind === "next") { this.page += 1; this._setConfirm(null); this._hover(null); this.sig = null; this.update(); return; }
    if (s.kind === "close") {
      if (this.confirm !== "close") { this._setConfirm("close"); this.sig = null; this.update(); return; }
      if (!this._ready("close")) return;                                   // a double click: not yet
      const id = this.room, group = this.group; this.close();
      if (group != null) this._change("group_close", { group }, t("关闭组群")); else if (can(this.getState(), "rooms")) this._closeRoom(id); else this._change("project_close", { room: id }, t("关闭"));
      return;
    }
    if (s.kind === "person" && this.mode === "find") { const a = s.key; this.close(); this.actions.open?.(a); return; }
    if (s.kind === "person") {
      if (this.confirm !== s.key) { this._setConfirm(s.key); this.sig = null; this.update(); return; }
      if (!this._ready(s.key) || (this.group == null && needsHold(this.risk[s.key]))) return;   // too soon, or busy: held, not clicked
      if (this.group != null) { const group = this.group; this.close(); this._change("group_leave", { group, address: s.key }, s.item.name); return; }
      this.close(); this._dismiss(s.item);
    }
  }
  /** Asked of the source, which answers { ok, error? }. */
  async _change(op, args, title) {
    let error = null;
    try { const r = await this.request(op, args); if (r?.ok === false) error = r.error ?? ""; } catch (e) { error = isTransport(e) ? t("没有等到回应，不确定是否改好了，请在 Orca 里确认") : e.message; }
    if (error !== null) this.actions.toast?.({ level: "error", title, body: error });
  }
  async _closeRoom(roomId) {
    const members = roomMembers(this.getState(), roomId);   // taken first: the world may drop them before the reply
    try { await this.request("close_room", { roomId }); this.actions.roomClosed?.(members); } catch (err) {
      this.actions.toast?.({ level: "error", title: t("关闭"), body: isTransport(err) ? t("连接中断，不确定空间是否已关闭（{m}）", { m: err.message }) : t("没关掉：{m}", { m: err.message }) });
    }
  }
  async _dismiss(it) {
    try {
      await this.request("dismiss", { address: it.address });
      this.actions.forget?.(it.address);   // dismissed on purpose: its desk is not kept for it
    } catch (err) {
      this.actions.toast?.({ level: "error", title: it.name, body: isTransport(err) ? t("连接中断，不确定是否已结束（{m}）", { m: err.message }) : t("没结束：{m}", { m: err.message }) });
    }
  }
}
