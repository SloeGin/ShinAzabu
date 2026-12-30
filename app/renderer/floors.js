// F4 · One office floor per machine: the plans are floor-plans.js's; this shows the selected
// machine's floor in the office scene, and draws the floor tabs (local first, then machines by name). Switching
// floors plays a short elevator-style fade (0.22 s out → rebuild → 0.32 s in); so does another source of the people (herdr / Orca). DOM text via textContent only.

import { machineList, floorWorld, machineDown } from "./layout.js";
import { FloorPlans } from "./floor-plans.js";
export { MISSING_GRACE_MS, CLOSED_HOLD_MS, OPEN_SPACE } from "./floor-plans.js";
import { THEMES, DEFAULT_THEME } from "./themes/index.js";
import { SOURCES } from "./source.js";
import { t } from "./i18n.js";

const FADE_OUT = 220, FADE_IN = 320;
export const LEFT_KEY = "shinazabu.leftFloors";   // [machine name]: floors left while their machine was not connected
export class Floors {
  /**
   * office: createOffice() API; host: element for the tab bar; opts: { minFloor?: {w, d}, machine?: name,
   * selection?: () => address | null (re-selected after every plan apply: a rebuild drops the highlight),
   * grace?: ms a missing machine is kept, now?: clock,
   * notice?: element for the shown floor's "offline, leave" bar, storage?: where the floors left are remembered,
   * plans?: something with FloorPlans' methods (an imported theme's, in its frame) }
   */
  constructor({ office, host, fade, minFloor = null, machine, selection = null, grace, now, onAdd = null, canAdd = () => true, localLabel = null, theme = THEMES[DEFAULT_THEME], plans = null, notice = null, storage = null } = {}) {
    this.core = plans ?? new FloorPlans({ theme, office, minFloor, selection, grace, now });
    this.localLabel = localLabel; this.host = host; this.fadeEl = fade; this.onAdd = onAdd; this.canAdd = canAdd;
    this.notice = notice; this.storage = storage;
    this.left = new Set();   // no tab until that machine is connected again
    try { for (const m of JSON.parse(storage?.getItem(LEFT_KEY) ?? "[]")) this.left.add(String(m)); } catch { /* unreadable: none */ }
    this.world = {}; this.tabSig = null; this.switching = false; this.want = machine;
    this.source = null;   // whose people these are
    this.next = null;     // the newest world of another source, until it is dark
    this.core.onChange(() => this._changed());
  }
  setWorld(world) {
    const id = world?.source?.id ?? null;
    if (this.next || (id && this.source && id !== this.source)) { const first = !this.next; this.next = world ?? {}; if (first && !this.switching) this._otherSource(); return; }
    if (id) this.source = id;
    this.world = world ?? {}; this.core.setWorld(this.world);
  }
  /** Other people altogether: nobody walks out or in, the office changes in the dark as if it were another floor. */
  _otherSource() {
    const id = this.next.source?.id;
    this._fade(SOURCES.find((s) => s.value === id)?.label ?? String(id ?? ""), () => {
      this.world = this.next; this.next = null; this.source = this.world.source?.id ?? this.source;
      this.core.anew(); this.core.setWorld(this.world); return null;
    });
  }
  /** An agent / office terminal dismissed from Manage: its desk is not kept. */
  forget(address) { this.core.forget(address); }
  get plan() { return this.core.plan; }
  get current() { return this.core.current; }
  get plans() { return this.core.plans; }
  get replans() { return this.core.replans; }
  get graceTimer() { return this.core.graceTimer; }
  get ghostTimer() { return this.core.ghostTimer; }
  _apply(opts) { this.core._apply(opts); }
  _changed() {
    for (const ms of this.world.machines ?? []) if (this.left.has(ms?.name) && !machineDown(this.world, ms.name)) this._comeBack(ms.name);
    this.renderTabs();
    if (this.want !== undefined && machineList(this.world).includes(this.want) && this.want !== this.current) { const w = this.want; this.want = undefined; this.switchTo(w); }
  }
  /** Leave the shown floor, its machine not being connected: back to local, and no tab for it until it is. */
  leave() {
    const m = this.current;
    if (this.switching || !machineDown(this.world, m)) return false;
    this.left.add(m); this._saveLeft();
    this.renderTabs();
    return this.switchTo(null);
  }
  _comeBack(machine) { if (this.left.delete(machine)) this._saveLeft(); }
  _saveLeft() { try { this.storage?.setItem(LEFT_KEY, JSON.stringify([...this.left])); } catch { /* full / blocked: this run only */ } }
  /** Show another machine's floor with the transition. */
  switchTo(machine) {
    const m = machine ?? null;
    if (m === this.current || this.switching) return false;
    this._comeBack(m);   // going there on purpose (the inbox, a notification): its tab is back
    this._fade(m ?? this.localLabel ?? t("本机"), () => m);
    return true;
  }
  /** Dark, then the floor that `dark` returns, then light. @param {string} name @param {() => string | null} dark */
  _fade(name, dark) {
    this.switching = true; this.core.hold(true);
    const label = this.fadeEl?.querySelector(".floor-label");
    if (label) label.textContent = `▲ ${name}`;
    this.fadeEl?.classList.add("on");
    setTimeout(() => {
      try { this.core.show(dark(), { force: true, reframe: true, reset: true }); } catch (e) { console.error("floor switch failed:", e); }
      this.fadeEl?.classList.remove("on");
      setTimeout(() => { this.switching = false; this.core.hold(false); this.core.show(this.core.current); if (this.next) this._otherSource(); }, FADE_IN);
    }, FADE_OUT);
  }
  renderTabs() {
    const host = this.host;
    if (!host) return;
    const names = machineList(this.world);
    // rebuild the bar only when what it shows changes: a patch landing between mousedown and mouseup must not
    // replace the button under the pointer (the click would be lost)
    const p0 = this.plan;
    const sig = JSON.stringify([this.current, p0?.page ?? 0, p0?.pages ?? 1, names.map((m) => {
      const { rooms, people } = floorWorld(this.world, m);
      const cls = people.some((p) => p.state === "blocked") ? "b" : people.some((p) => p.state === "done") ? "d" : people.length ? "w" : "q";
      return [m, rooms.length, people.length, cls];
    }), this.canAdd(), [...this.left], machineDown(this.world, this.current)]);
    if (sig === this.tabSig) return false;
    this.tabSig = sig;
    const frag = document.createDocumentFragment();
    for (const m of names) {
      const { rooms, people } = floorWorld(this.world, m);
      if (this.left.has(m) || (m !== null && !rooms.length && !people.length)) continue;
      const b = document.createElement("button");
      b.className = "floor-tab" + (m === this.current ? " on" : "");
      const blocked = people.some((p) => p.state === "blocked"), done = people.some((p) => p.state === "done");
      const dot = document.createElement("span");
      dot.className = "dot " + (blocked ? "blocked" : done ? "done" : people.length ? "busy" : "quiet");
      const name = document.createElement("span"); name.className = "name"; name.textContent = m ?? this.localLabel ?? t("本机");
      const n = document.createElement("span"); n.className = "count"; n.textContent = `${rooms.length} · ${people.length}`;
      b.append(dot, name, n);
      b.title = `${m ?? this.localLabel ?? t("本机")}: ${rooms.length} spaces, ${people.length} agents`;
      b.addEventListener("click", () => this.switchTo(m));
      frag.append(b);
    }
    // past the cap the floor paginates (layout.js): a pager cycles the pages of the shown floor
    const p = this.plan;
    if (p && p.pages > 1) {
      const b = document.createElement("button");
      b.className = "floor-tab pager"; b.textContent = `${p.page + 1} / ${p.pages} ▸`;
      b.addEventListener("click", () => this.core.turnPage());
      frag.append(b);
    }
    // ＋ at the end of the tabs: add a machine (a new floor)
    if (this.onAdd && this.canAdd()) {
      const b = document.createElement("button");
      b.className = "floor-tab add"; b.textContent = "＋";
      b.title = t("添加一台远程机器：每台机器是一层楼"); b.setAttribute("aria-label", t("新楼层"));
      b.addEventListener("click", () => this.onAdd());
      frag.append(b);
    }
    host.replaceChildren(frag);
    this._renderNotice();
    return true;
  }
  _renderNotice() {
    const el = this.notice, m = this.current;
    if (!el) return;
    el.hidden = !machineDown(this.world, m) || this.left.has(m);
    if (el.hidden) { el.replaceChildren(); return; }
    const text = document.createElement("span"); text.textContent = t("{name} 离线", { name: m });
    const b = document.createElement("button");
    b.type = "button"; b.textContent = t("离开楼层"); b.title = t("回到本机，连上之前不再显示这一层");
    b.addEventListener("click", () => this.leave());
    el.replaceChildren(text, b);
  }
}
