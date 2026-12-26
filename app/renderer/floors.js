// F4 · One office floor per machine: the plans are floor-plans.js's; this shows the selected
// machine's floor in the office scene, and draws the floor tabs (local first, then machines by name). Switching
// floors plays a short elevator-style fade (0.22 s out → rebuild → 0.32 s in). DOM text via textContent only.

import { machineList, floorWorld } from "./layout.js";
import { FloorPlans } from "./floor-plans.js";
export { MISSING_GRACE_MS, CLOSED_HOLD_MS, OPEN_SPACE } from "./floor-plans.js";
import { THEMES, DEFAULT_THEME } from "./themes/index.js";
import { t } from "./i18n.js";

const FADE_OUT = 220, FADE_IN = 320;
export class Floors {
  /**
   * office: createOffice() API; host: element for the tab bar; opts: { minFloor?: {w, d}, machine?: name,
   * selection?: () => address | null (re-selected after every plan apply: a rebuild drops the highlight),
   * grace?: ms a missing machine is kept, now?: clock,
   * plans?: something with FloorPlans' methods (an imported theme's, in its frame) }
   */
  constructor({ office, host, fade, minFloor = null, machine, selection = null, grace, now, onAdd = null, localLabel = null, theme = THEMES[DEFAULT_THEME], plans = null } = {}) {
    this.core = plans ?? new FloorPlans({ theme, office, minFloor, selection, grace, now });
    this.localLabel = localLabel; this.host = host; this.fadeEl = fade; this.onAdd = onAdd;
    this.world = {}; this.tabSig = null; this.switching = false; this.want = machine;
    this.core.onChange(() => this._changed());
  }
  setWorld(world) { this.world = world ?? {}; this.core.setWorld(this.world); }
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
    this.renderTabs();
    if (this.want !== undefined && machineList(this.world).includes(this.want) && this.want !== this.current) { const w = this.want; this.want = undefined; this.switchTo(w); }
  }
  /** Show another machine's floor with the transition. */
  switchTo(machine) {
    const m = machine ?? null;
    if (m === this.current || this.switching) return false;
    this.switching = true; this.core.hold(true);
    const label = this.fadeEl?.querySelector(".floor-label");
    if (label) label.textContent = `▲ ${m ?? this.localLabel ?? t("本机")}`;
    this.fadeEl?.classList.add("on");
    setTimeout(() => {
      try { this.core.show(m, { force: true, reframe: true, reset: true }); } catch (e) { console.error("floor switch failed:", e); }
      this.fadeEl?.classList.remove("on");
      setTimeout(() => { this.switching = false; this.core.hold(false); this.core.show(this.core.current); }, FADE_IN);
    }, FADE_OUT);
    return true;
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
    })]);
    if (sig === this.tabSig) return false;
    this.tabSig = sig;
    const frag = document.createDocumentFragment();
    for (const m of names) {
      const { rooms, people } = floorWorld(this.world, m);
      if (m !== null && !rooms.length && !people.length) continue;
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
    if (this.onAdd) {
      const b = document.createElement("button");
      b.className = "floor-tab add"; b.textContent = "＋";
      b.title = t("添加一台远程机器：每台机器是一层楼"); b.setAttribute("aria-label", t("新楼层"));
      b.addEventListener("click", () => this.onAdd());
      frag.append(b);
    }
    host.replaceChildren(frag);
    return true;
  }
}
