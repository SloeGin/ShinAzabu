// Hold Space in the office: a translucent tag above every agent's head with its agent type (Herdr's icon) and its name, tinted with its space's colour. DOM over the canvas, placed every frame while shown.

import { agentFor } from "../agents.js";
import { secretaryPerson } from "../secretary.js";

const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/** A key event that should keep its Space: typing in a field, an editable element, or a terminal (xterm's textarea). */
export function typingTarget(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !["button", "checkbox", "radio", "submit", "reset", "range", "color", "file", "image"].includes((el.type || "text").toLowerCase());
  return false;
}

/** Whether Space is the focused element's own: a text field, or a tick box of the standup list (picking is what that list
 *  is for, also without a mouse). A focused button elsewhere gives Space up to the name tags. */
export const takesSpace = (el) => typingTarget(el) || !!el?.matches?.('.secretary input[type="checkbox"]');

/** "#rrggbb" | 0xrrggbb → { bg: rgba with alpha, ink: dark or light text for it } (null → neutral paper). */
export function tagColors(color, alpha = 0.72) {
  const n = typeof color === "number" ? color : typeof color === "string" && /^#?[0-9a-f]{6}$/i.test(color) ? parseInt(color.replace("#", ""), 16) : null;
  if (n == null) return { bg: `rgba(40, 36, 52, ${alpha})`, ink: "#fff" };
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return { bg: `rgba(${r}, ${g}, ${b}, ${alpha})`, ink: lum > 0.62 ? "#1d1b26" : "#fff" };
}

/** The agent-type badge: Herdr's icon, no tile. One-colour icons are drawn in the text colour around them (a mask). */
export function agentBadge(app) {
  const a = agentFor(app);
  const tile = mk("span", "tag-agent");
  tile.title = a.name;
  if (a.tint) {
    const glyph = mk("span", "tag-glyph");
    glyph.style.webkitMaskImage = glyph.style.maskImage = `url("${a.icon}")`;
    tile.append(glyph);
  } else {
    const img = mk("img", "tag-img");
    img.src = a.icon; img.alt = ""; img.draggable = false;
    tile.append(img);
  }
  return tile;
}

export class NameTags {
  /**
   * host: element the layer goes in; getState(): the world; getOffice(): window.__office (camera, core.canvas,
   * people.heads()); zoneColor(roomId): the space's colour (number | "#rrggbb" | null); THREE: the three.js namespace.
   */
  constructor({ host, getState, getOffice, zoneColor, THREE = globalThis.THREE }) {
    Object.assign(this, { getState, getOffice, zoneColor, THREE });
    this.root = mk("div", "nametags");
    this.root.hidden = true;
    this.root.setAttribute("aria-hidden", "true");
    host.append(this.root);
    this.tags = new Map();   // address -> { el, sig, x, y }
    this.raf = 0;
    this.v = null;
    this.held = false;       // Space is down: everyone's tag
    this.pinned = null;      // one person's (or office terminal's) tag, e.g. while the quick radial points at them
  }
  get shown() { return !this.root.hidden; }
  /** Space down: tags over every agent. */
  show() { this.held = true; if (this.shown) this.frame(); else this._run(); }
  /** Space up: only a pinned tag (if any) stays. */
  hide() { this.held = false; if (this.pinned == null) this._stop(); else this.frame(); }
  /** Show just this address's tag (an agent or an office terminal) until pin(null); Space still shows everyone. */
  pin(address) {
    this.pinned = address ?? null;
    this.root.classList.toggle("over", this.pinned != null);   // a pinned tag shows above the quick radial
    if (this.pinned != null) { this._run(); this.frame(); } else if (!this.held) this._stop(); else this.frame();
  }
  /** Where an address's tag points (its tail tip, in client px) as last placed; null when not shown. */
  anchor(address) { const t = this.tags.get(address); return t && t.x != null ? { x: t.x, y: t.y } : null; }
  /** The same point in the world (just above the head, under the tag's tail), for lines drawn in 3D. */
  anchor3(address) { const t = this.tags.get(address); return t?.w ?? null; }
  _run() {
    if (this.shown) return;
    this.root.hidden = false;
    const loop = () => { this.raf = requestAnimationFrame(loop); this.frame(); };
    loop();
  }
  _stop() {
    if (!this.shown) return;
    this.root.hidden = true;
    cancelAnimationFrame(this.raf); this.raf = 0;
    for (const t of this.tags.values()) t.el.remove();
    this.tags.clear();
  }
  /** Place every tag for the current camera (called each frame while shown). */
  frame() {
    const office = this.getOffice?.(), secretary = office?.people?.secretaryHead?.();
    let heads = office?.people?.heads?.() ?? [];
    const canvas = office?.core?.canvas, camera = office?.camera;
    const st = this.getState() ?? {};
    const people = new Map((st.people ?? []).map((p) => [p.address, p]));
    // the secretary at reception is in neither list: their head comes on its own, under their fixed address
    if (secretary && secretaryPerson(st)) { people.set(secretary.address, { ...secretaryPerson(st), address: secretary.address }); heads = [...heads, secretary]; }
    // an office terminal has a tag only when pinned (its robot gets the shell icon and its title)
    const pinnedShell = this.pinned != null && !people.has(this.pinned) && (st.shells ?? []).find((x) => x.address === this.pinned);
    if (pinnedShell) people.set(pinnedShell.address, { address: pinnedShell.address, room: pinnedShell.room, name: pinnedShell.title || pinnedShell.address, app: "shell", state: null });
    const only = this.held ? null : this.pinned;
    const seen = new Set();
    if (canvas && camera && this.THREE) {
      const rect = canvas.getBoundingClientRect();
      this.v ??= new this.THREE.Vector3();
      for (const h of heads) {
        const p = people.get(h.address);
        if (!p) continue;                                     // office terminals have no agent tag (unless pinned)
        if (only != null && h.address !== only) continue;
        // above the "!" / done bubble when there is one (the secretary has none when done)
        const lift = p.state === "blocked" || (p.state === "done" && h !== secretary) ? 0.5 : 0.06;
        this.v.set(h.x, h.y + lift, h.z).project(camera);
        if (this.v.z > 1 || this.v.z < -1) continue;
        const x = rect.left + ((this.v.x + 1) / 2) * rect.width, y = rect.top + ((1 - this.v.y) / 2) * rect.height;
        if (x < rect.left - 80 || x > rect.right + 80 || y < rect.top - 40 || y > rect.bottom + 40) continue;
        seen.add(h.address);
        const tag = this._tag(p);
        tag.x = x; tag.y = y; tag.w = { x: h.x, y: h.y + lift, z: h.z };
        tag.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
        tag.el.style.zIndex = String(Math.round((1 - this.v.z) * 1e5));   // nearer people's tags on top
      }
    }
    for (const [a, tag] of this.tags) if (!seen.has(a)) { tag.el.remove(); this.tags.delete(a); }
  }
  _tag(p) {
    const color = this.zoneColor?.(p.room) ?? null;
    const sig = `${p.name}|${p.app}|${color}|${p.address === this.pinned}`;
    let tag = this.tags.get(p.address);
    if (tag && tag.sig === sig) return tag;
    const el = tag?.el ?? mk("div", "nametag");
    const { bg, ink } = tagColors(color);
    el.style.setProperty("--tag-bg", bg);
    el.style.color = ink;
    el.classList.toggle("pinned", p.address === this.pinned);
    el.replaceChildren(agentBadge(p.app), mk("span", "tag-name", p.name));
    if (!tag) { this.root.append(el); tag = { el, sig }; this.tags.set(p.address, tag); }
    tag.sig = sig;
    return tag;
  }
  dispose() { this.hide(); this.root.remove(); this.tags.clear(); }
}
