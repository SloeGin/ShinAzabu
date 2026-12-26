// The welcome tour's coach marks over the office, in two modes (the bubble's `mode`):
// - intro: a mask over everything that swallows every click, wheel and key (only the card's Next / Skip work), dimmed
//   around a hole over the target, and the card beside the target (or centred when it has none);
// - hands-on: no mask and no Next; a glowing outline box around the target (and `also`) that lets the pointer through,
//   and the card fixed at the bottom-left with the text, an optional checklist and Skip (on `end` the end button instead).
// Nothing in it takes the keyboard focus. While shown it follows its target every frame (people walk, the camera moves);
// a target that cannot be found shows the step's "how to get back" line instead of a highlight, and in hands-on mode a
// person, sign or computer off screen gets an arrow at the window's edge pointing toward it.
import { t } from "../i18n.js";
import { actionIcon } from "./radial.js";

const PAD = 6;      // the hole's margin around the target
const GAP = 12;     // between the hole and the bubble, and the bubble and the window's edge
/** A new hands-on step's ring: from the whole window onto its target, eased out (then the pulse and ripple). */
export const SHRINK_MS = 650;
const easeOut = (k) => 1 - (1 - k) ** 3;
const motionOk = (win) => !win?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
/** The off-screen arrow keeps this far in from the window's edges (and from the card, the dock and the drawers). */
const EDGE = 24;
const isScene = (t) => !!t && (t.person != null || t.computer != null || t.sign != null);

/**
 * clearOf(p, avoid, bounds, m) → the arrow's point p moved along the bounds' edge it sits on until it is m px clear of
 * every rect in avoid (the hint card, the dock); as it was when already clear. Zero-size rects are ignored.
 */
export function clearOf(p, avoid, bounds, m = EDGE) {
  let { x, y } = p;
  const inside = (R) => x > R.left - m && x < R.right + m && y > R.top - m && y < R.bottom + m;
  const nearest = (v, a, b, lo, hi) => [a, b].filter((c) => c >= lo && c <= hi).sort((c1, c2) => Math.abs(c1 - v) - Math.abs(c2 - v))[0] ?? v;
  for (let pass = 0; pass < 2; pass++) for (const R of avoid) {
    if (!R || !(R.right > R.left && R.bottom > R.top) || !inside(R)) continue;
    const onSide = x <= bounds.left + 0.5 || x >= bounds.right - 0.5;
    if (onSide) y = nearest(y, R.top - m, R.bottom + m, bounds.top, bounds.bottom);
    else x = nearest(x, R.left - m, R.right + m, bounds.left, bounds.right);
  }
  return { x, y };
}

/**
 * locate(target) → DOMRect-like | null for the bubbles' targets: { dom: selector } (shown and with a size), and the scene's
 * { person }, { computer }, { sign }: the corners of the real thing (office.outline: the sticker as drawn, the monitor,
 * the sign) projected through office.camera onto the canvas, and the rectangle around them (null if any corner is
 * behind the camera, or the whole rectangle is off the canvas).
 * locate.offscreen(target, bounds?) → { x, y, angle } | null: for a scene target whose middle is off the canvas or
 * behind the camera (mirrored back), the point where the ray from the canvas's centre toward it leaves bounds (default:
 * the canvas EDGE px in), and the ray's angle (radians, screen axes: 0 right, π/2 down); null on screen or not a scene target.
 * office: window.__office or a function returning it (camera, core.canvas, outline).
 */
/** Card text with [[hire]] / [[find]] / … drawn as the radial menu's own icon (the same glyph the person is to click). */
const ICON_TOKEN = /\[\[(hire|fire|find|close|next)\]\]/g;
export function withIcons(el, text) {
  const doc = el.ownerDocument, parts = String(text ?? "").split(ICON_TOKEN);
  el.replaceChildren(...parts.map((p, i) => {
    if (i % 2 === 0) return doc.createTextNode(p);
    const span = doc.createElement("span");
    span.className = "coach-icon";
    span.append(actionIcon(p, doc));
    return span;
  }));
}

export function makeLocate({ office, doc = document, THREE = globalThis.THREE }) {
  let v = null;
  const frame = (o, pts) => {
    const box = canvasBox(o);
    v ??= new THREE.Vector3();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) {
      v.set(p.x, p.y, p.z).project(o.camera);
      if (!(v.z >= -1 && v.z <= 1)) return null;
      const x = box.left + ((v.x + 1) / 2) * box.width, y = box.top + ((1 - v.y) / 2) * box.height;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (!(x1 > x0 || y1 > y0)) return null;
    if (x1 < box.left || x0 > box.left + box.width || y1 < box.top || y0 > box.top + box.height) return null;
    return { left: x0, top: y0, width: x1 - x0, height: y1 - y0, right: x1, bottom: y1, x: x0, y: y0 };
  };
  const canvasBox = (o) => o.core?.canvas?.getBoundingClientRect?.() ?? { left: 0, top: 0, width: doc.defaultView.innerWidth, height: doc.defaultView.innerHeight };
  const scene = (target) => {
    if (!isScene(target)) return null;
    const o = typeof office === "function" ? office() : office;
    if (!o?.camera || !THREE?.Vector3) return null;
    const pts = o.outline?.(target);
    return pts?.length ? { o, pts } : null;
  };
  const offscreen = (target, bounds) => {
    const s = scene(target);
    if (!s) return null;
    const box = canvasBox(s.o);
    v ??= new THREE.Vector3();
    let mx = 0, my = 0, mz = 0;
    for (const p of s.pts) { mx += p.x; my += p.y; mz += p.z; }
    const n = s.pts.length;
    v.set(mx / n, my / n, mz / n).project(s.o.camera);
    let nx = v.x, ny = v.y;
    const behind = v.z > 1;
    if (behind) { nx = -nx; ny = -ny; }   // behind the camera the projection comes out mirrored
    else if (v.z >= -1 && Math.abs(nx) <= 1 && Math.abs(ny) <= 1) return null;
    const cx = box.left + box.width / 2, cy = box.top + box.height / 2;
    let dx = (nx * box.width) / 2, dy = (-ny * box.height) / 2;
    if (!dx && !dy) dy = 1;
    const B = bounds ?? { left: box.left + EDGE, top: box.top + EDGE, right: box.left + box.width - EDGE, bottom: box.top + box.height - EDGE };
    const ts = [dx > 0 ? (B.right - cx) / dx : dx < 0 ? (B.left - cx) / dx : Infinity, dy > 0 ? (B.bottom - cy) / dy : dy < 0 ? (B.top - cy) / dy : Infinity];
    const k = Math.max(0, Math.min(...ts));
    const clamp = (a, lo, hi) => Math.max(lo, Math.min(hi, a));
    return { x: clamp(cx + dx * k, B.left, B.right), y: clamp(cy + dy * k, B.top, B.bottom), angle: Math.atan2(dy, dx) + 0 };   // + 0: never -0
  };
  const locate = (target) => {
    if (!target) return null;
    if (target.dom) {
      const el = doc.querySelector(target.dom);
      if (!el || el.closest("[hidden]")) return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 || r.height > 0 ? r : null;
    }
    const s = scene(target);   // null for { center: true }
    return s ? frame(s.o, s.pts) : null;
  };
  locate.offscreen = offscreen;
  return locate;
}

export class CoachMarks {
  /**
   * host: element the layer goes in; locate(target) → rect | null; onNext(), onSkip(), onEnd(): the card's buttons;
   * now() → ms (the shrink's clock); motion() → false when the person asked for reduced motion.
   */
  constructor({ host, locate, onNext, onSkip, onEnd, raf = globalThis.requestAnimationFrame?.bind(globalThis), caf = globalThis.cancelAnimationFrame?.bind(globalThis),
    now = () => globalThis.performance?.now?.() ?? Date.now(), motion = null }) {
    const doc = host.ownerDocument;
    Object.assign(this, { locate, raf, caf, now, motion: motion ?? (() => motionOk(doc.defaultView)) });
    this.doc = doc;
    const mk = (tag, cls, text) => { const e = doc.createElement(tag); e.className = cls; if (text != null) e.textContent = text; return e; };
    const button = (cls, text, fn) => {
      const b = mk("button", `btn ${cls}`, text);
      b.type = "button"; b.tabIndex = -1;
      b.addEventListener("click", () => fn?.());
      return b;
    };
    this.root = mk("div", "coach"); this.root.hidden = true;
    // intro only, and only in the DOM while the intro shows: swallows every pointer event (the card sits above it)
    this.mask = mk("div", "coach-mask");
    this.mask.style.pointerEvents = "auto";
    const swallow = (e) => { e.preventDefault(); e.stopPropagation(); };
    for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu", "touchstart"])
      this.mask.addEventListener(type, swallow);
    this.mask.addEventListener("wheel", swallow, { passive: false });
    // while the intro shows no key reaches the page; keys on the card's own buttons do
    this.onKey = (e) => { if (!this.bubble.contains(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); } };
    this.keysBlocked = false;
    this.hole = mk("div", "coach-hole");
    this.ring = mk("div", "coach-ring");
    this.ring2 = mk("div", "coach-ring coach-also");
    // hands-on: a scene target off screen gets an arrow at the window's edge toward it (nudging that way)
    this.arrow = mk("div", "coach-arrow");
    this.arrow.innerHTML = '<div class="coach-arrow-i"><svg viewBox="0 0 28 28" width="64" height="64" aria-hidden="true"><path d="M5 5 L25 14 L5 23 L10 14 Z"/></svg></div>';
    this.arrow.hidden = true;
    for (const r of [this.hole, this.ring, this.ring2, this.arrow]) r.style.pointerEvents = "none";
    this.bubble = mk("div", "coach-bubble");
    this.bubble.setAttribute("role", "status");
    this.bubble.addEventListener("pointerdown", (e) => e.preventDefault());   // a click here never moves the focus
    this.bubble.addEventListener("mousedown", (e) => e.preventDefault());
    this.textEl = mk("div", "coach-text");
    this.checkEl = mk("ul", "coach-check");
    this.backEl = mk("div", "coach-back");
    const row = mk("div", "coach-actions");
    this.skipBtn = button("ghost coach-skip", t("跳过引导"), onSkip);
    this.nextBtn = button("primary coach-next", "", onNext);
    this.endBtn = button("primary coach-end", "", onEnd);
    row.append(this.skipBtn, this.nextBtn, this.endBtn);
    this.bubble.append(this.textEl, this.checkEl, this.backEl, row);
    this.root.append(this.hole, this.ring, this.ring2, this.arrow, this.bubble);
    host.append(this.root);
    this.current = null; this.frame = 0;
    this.shrinkWanted = false; this.shrinkFrom = null;   // shrink(): the next look's ring starts as the whole window
  }
  get isOpen() { return !this.root.hidden; }

  show(bubble) {
    if (!bubble) return this.hide();
    this.current = bubble;
    const intro = bubble.mode === "intro";
    this._intro(intro);
    withIcons(this.textEl, bubble.text);
    withIcons(this.backEl, bubble.back);
    const list = bubble.checklist ?? [];
    this.checkEl.hidden = !list.length;
    this.checkEl.replaceChildren(...list.map((c) => {
      const li = this.doc.createElement("li");
      li.className = c.done ? "done" : "";
      li.textContent = c.label;
      return li;
    }));
    this.nextBtn.textContent = bubble.next ?? ""; this.nextBtn.hidden = !(intro && bubble.next);
    this.endBtn.textContent = bubble.end ?? ""; this.endBtn.hidden = !bubble.end;
    this.skipBtn.hidden = !!bubble.end;   // the end card's end button is its only action (on the web Skip would leave the page)
    this.bubble.classList.toggle("docked", !intro);
    this.root.hidden = false;
    this.update();
    if (!this.frame && this.raf) { const loop = () => { this.frame = this.raf(loop) || 0; this.update(); }; this.frame = this.raf(loop) || 0; }
  }
  /**
   * What the docked (hands-on) card needs on the window's left: its left margin, its widest and the same margin again
   * (its size follows the window's: the CSS); null while no docked card shows or it cannot be read.
   */
  cardRoom() {
    if (this.root.hidden || !this.bubble.classList.contains("docked")) return null;
    const cs = this.doc.defaultView.getComputedStyle?.(this.bubble);
    const left = parseFloat(cs?.left), max = parseFloat(cs?.maxWidth);
    return Number.isFinite(left) && Number.isFinite(max) ? Math.ceil(2 * left + max) : null;
  }
  /**
   * A new step begins: its ring, if the step's first look finds its target, starts as the whole window and shrinks onto
   * it over SHRINK_MS (not with reduced motion). A step whose target is not there at first just shows its ring later.
   */
  shrink() { this.shrinkWanted = true; this.shrinkFrom = null; this.ring.classList.remove("shrinking"); }
  hide() {
    this._intro(false);
    this.shrinkWanted = false; this.shrinkFrom = null; this.ring.classList.remove("shrinking");
    this.root.hidden = true; this.current = null;
    if (this.frame) { this.caf?.(this.frame); this.frame = 0; }
  }

  /** The intro's mask and key block: in the DOM and listening only while an intro page shows. */
  _intro(on) {
    if (on && !this.mask.parentNode) this.root.prepend(this.mask);
    if (!on && this.mask.parentNode) this.mask.remove();
    const win = this.doc.defaultView;
    if (on !== this.keysBlocked) {
      for (const type of ["keydown", "keypress"]) win?.[on ? "addEventListener" : "removeEventListener"](type, this.onKey, true);
      this.keysBlocked = on;
    }
  }

  /** Follow the target (every frame while shown). */
  update() {
    const b = this.current;
    if (!b || this.root.hidden) return;
    const intro = b.mode === "intro";
    const r = b.target?.center ? null : this.locate(b.target);
    const also = b.also ? this.locate(b.also) : null;
    const lost = !r && !b.target?.center;
    this.backEl.hidden = !(lost && b.back);
    this.mask.classList.toggle("dim", intro && !r);   // no hole: the mask dims everything itself
    this.hole.hidden = !(intro && r);
    this.ring.hidden = !(!intro && r);
    if (this.shrinkWanted) {
      this.shrinkWanted = false;
      if (!intro && r && this.motion()) this.shrinkFrom = this.now();
    }
    if (this.shrinkFrom != null && (intro || !r)) this.shrinkFrom = null;
    const k = this.shrinkFrom == null ? 1 : Math.min(1, (this.now() - this.shrinkFrom) / SHRINK_MS);
    if (k >= 1) this.shrinkFrom = null;
    this.ring.classList.toggle("shrinking", this.shrinkFrom != null);
    if (r && this.shrinkFrom != null) this._tween(this.ring, r, easeOut(k));
    else if (r) this._box(intro ? this.hole : this.ring, r);
    this.ring2.hidden = !also;
    if (also) this._box(this.ring2, also);
    this._arrow(!intro && !r && isScene(b.target) ? b.target : null);
    this.bubble.classList.toggle("centered", intro && !r);
    if (!intro || !r) { this.bubble.style.left = ""; this.bubble.style.top = ""; return; }
    this._place(r);
  }

  _box(el, r) {
    Object.assign(el.style, { left: `${Math.round(r.left - PAD)}px`, top: `${Math.round(r.top - PAD)}px`,
      width: `${Math.round(r.width + 2 * PAD)}px`, height: `${Math.round(r.height + 2 * PAD)}px` });
  }
  /** The off-screen arrow toward target (null: none): inside the window, between the secretary's panel (left) and the drawers (right), clear of the card and the dock. */
  _arrow(target) {
    const win = this.doc.defaultView, vw = win.innerWidth, vh = win.innerHeight;
    const bounds = { left: EDGE, top: EDGE, right: vw - EDGE, bottom: vh - EDGE };
    let off = null;
    if (target && this.locate.offscreen) {
      const drawers = [...this.doc.querySelectorAll(".convo:not([hidden]):not(.secretary)")].map((e) => e.getBoundingClientRect()).filter((d) => d.width > 0);
      const left = this.doc.querySelector(".convo.secretary:not([hidden])")?.getBoundingClientRect();
      if (left?.width > 0) bounds.left = Math.min(bounds.right - 100, left.right + EDGE);
      if (drawers.length) bounds.right = Math.max(bounds.left + 100, Math.min(bounds.right, ...drawers.map((d) => d.left - EDGE)));
      off = this.locate.offscreen(target, bounds);
    }
    this.arrow.hidden = !off;
    if (!off) return;
    const avoid = [this.bubble.getBoundingClientRect(), this.doc.querySelector(".dock")?.getBoundingClientRect()];
    const p = clearOf(off, avoid, bounds);
    Object.assign(this.arrow.style, { left: `${Math.round(p.x)}px`, top: `${Math.round(p.y)}px`, transform: `rotate(${+off.angle.toFixed(3)}rad)` });
  }
  /** Between the whole window (e = 0) and the ring around r (e = 1). */
  _tween(el, r, e) {
    const win = this.doc.defaultView, mix = (a, b) => `${Math.round(a + (b - a) * e)}px`;
    Object.assign(el.style, { left: mix(0, r.left - PAD), top: mix(0, r.top - PAD),
      width: mix(win.innerWidth, r.width + 2 * PAD), height: mix(win.innerHeight, r.height + 2 * PAD) });
  }
  /** Beside the target: right, else left, else below, else above; kept inside the window. */
  _place(r) {
    const win = this.root.ownerDocument.defaultView, vw = win.innerWidth, vh = win.innerHeight;
    const bw = this.bubble.offsetWidth || 300, bh = this.bubble.offsetHeight || 120;
    const x0 = r.left - PAD, x1 = r.left + r.width + PAD, y0 = r.top - PAD, y1 = r.top + r.height + PAD;
    let x, y;
    if (x1 + GAP + bw <= vw - GAP) { x = x1 + GAP; y = (y0 + y1) / 2 - bh / 2; }
    else if (x0 - GAP - bw >= GAP) { x = x0 - GAP - bw; y = (y0 + y1) / 2 - bh / 2; }
    else if (y1 + GAP + bh <= vh - GAP) { x = (x0 + x1) / 2 - bw / 2; y = y1 + GAP; }
    else { x = (x0 + x1) / 2 - bw / 2; y = y0 - GAP - bh; }
    x = Math.max(GAP, Math.min(vw - GAP - bw, x)); y = Math.max(GAP, Math.min(vh - GAP - bh, y));
    this.bubble.style.left = `${Math.round(x)}px`; this.bubble.style.top = `${Math.round(y)}px`;
  }
}
