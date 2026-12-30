// What in Settings needs the person: the menu's mark, the marks on the tabs and the list at the top of Settings are all
// drawn from this one list. What to do about each is told on its own tab.
import { t } from "../i18n.js";

// these often pass by themselves: a restart, a network that comes back
const PASSING = new Set(["down", "broker"]), LASTS_MS = 10_000, EVERY_MS = 10_000, SOON_MS = 2000;

const HOOK = () => ({
  partly: ["hook", t("Claude 的 hook 需要更新")], unreadable: ["unreadable", t("看不懂 Claude Code 的设置文件")],
  "hooks-disabled": ["disabled", t("Claude Code 关掉了所有 hook")],
});

/**
 * @param {any} own hub_status @param {any} remote remote_status; either may be null
 * @returns {{ tab: string, id: string, text: string }[]} the tab that puts it right
 */
export function problems(own, remote) {
  const list = [], add = (tab, id, text) => list.push({ tab, id, text });
  if (own) {
    const { hook, hub, remote: used } = own, bad = HOOK()[hook];
    if (bad) add("agent", ...bad); else if (hook === "off" && used) add("agent", "hook-gone", t("Claude 的 hook 不见了，遥控器收不到请求"));
    if (hub === "down" && (used || hook === "on" || hook === "partly")) add("agent", "down", t("后台程序没有回应"));
    if (hub === "old") add("agent", "old", t("后台程序比这个办公室新"));
  }
  if (remote?.on && remote.state) {
    const { state, voice, voiceState } = remote;
    if (state.on && state.broker !== "up") add("remote", "broker", t("连不上遥控器的 broker"));
    if (state.on && voice.on && voiceState.why === "failed") add("remote", "voice", t("语音转文字运行失败"));
  }
  return list;
}

/** The orange mark. */
export function mark() { const e = document.createElement("span"); e.className = "attn"; e.textContent = "!"; e.setAttribute("aria-hidden", "true"); return e; }
/** Puts the mark on a button, or takes it away. @param {HTMLElement} b @param {boolean} on */
export function setMark(b, on) { const now = b.querySelector(".attn"); if (on && !now) b.append(mark()); else if (!on) now?.remove(); }

/** Asks the backend now and then, and says when the list has changed. */
export class Attention {
  /** @param {{ request: (op: string, args: object) => Promise<any>, connected: () => boolean, onChange: (list: ReturnType<typeof problems>) => void, soon?: () => boolean, now?: () => number }} deps soon: Settings is open */
  constructor({ request, connected, onChange, soon = () => false, now = Date.now }) {
    Object.assign(this, { request, connected, onChange, soon, now });
    this.list = []; this.since = new Map(); this.last = "[]";
  }
  start() { const round = async () => { await this.look(); this.timer = setTimeout(round, this.soon() ? SOON_MS : EVERY_MS); }; round(); }
  async look() {
    if (!this.connected()) return;
    const ask = (op) => this.request(op, {}).catch(() => null), all = problems(...await Promise.all([ask("hub_status"), ask("remote_status")]));
    const now = this.now();
    for (const id of [...this.since.keys()]) if (!all.some((p) => p.id === id)) this.since.delete(id);
    for (const { id } of all) if (!this.since.has(id)) this.since.set(id, now);
    this.list = all.filter(({ id }) => !PASSING.has(id) || now - this.since.get(id) >= LASTS_MS);
    const s = JSON.stringify(this.list);
    if (s !== this.last) { this.last = s; this.onChange(this.list); }
  }
}
