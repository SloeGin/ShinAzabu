// Settings → Remote: the remotes that are paired, and adding one: by a code it scans, or by six digits it shows.
// The hub does the pairing; how it goes comes with the hub's view (view.pairing), which the page asks for again and again.
import { mk, btn, field } from "./dialog.js";
import { ago } from "./conversation.js";
import { keyAction } from "./keys.js";
import { t } from "../i18n.js";
import { qrcode } from "../vendor/qrcode/qrcode.js";

const TRIES = 3, SIZE = 340, QUIET = 4, SVG = "http://www.w3.org/2000/svg";

/** Why a pairing ended, or did not begin. */
export const OVER = () => ({
  time: t("时间到了，没有配对。请再试一次。"), digits: t("数字不对，已经试了三次。请重新开始。"), no: t("没有配对。"), left: t("遥控器中途断开了，没有配对。请再试一次。"),
  broker: t("和 broker 的连接断了，没有配对。请再试一次。"), closed: t("配对已取消。"), "not-saved": t("没有存下来：请检查磁盘空间和权限。"),
  off: t("先让办公室接管遥控器。"), address: t("连不上 broker，请先在下面测试连接。"), login: t("broker 的用户名或密码不对。"), certificate: t("broker 的证书不被信任。"),
  "not-allowed": t("broker 不允许这个账号读写 remote/# 下的消息，请在 broker 里放行。"), "no-hub": t("后台程序没有回应：请在“Agent”里启动它。"),
});

/** The code as a picture, dark on white in both looks: cameras read it best so. @param {string} text */
export function qrSvg(text) {
  const q = qrcode(0, "L"); q.addData(text, "Byte"); q.make();
  const n = q.getModuleCount(), all = n + 2 * QUIET, el = (name, attrs) => { const e = document.createElementNS(SVG, name); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + QUIET} ${y + QUIET}h1v1h-1z`;
  const svg = el("svg", { width: SIZE, height: SIZE, viewBox: `0 0 ${all} ${all}`, role: "img", "aria-label": t("配对用的二维码"), "shape-rendering": "crispEdges" });
  svg.append(el("rect", { width: all, height: all, fill: "#fff" }), el("path", { d, fill: "#000" }));
  return svg;
}

export class PairRemote {
  /** @param {{ request: (op: string, args?: object) => Promise<any>, changed: () => void }} deps changed: the hub's view is to be asked for */
  constructor({ request, changed }) {
    this.request = request; this.changed = changed; this.view = null; this.run = 0; this.shown = "";
    /** The pairing of this window. @type {{ step: "start" | "open" | "asked" | "wait", code: string, until: number, near: number, tries: number, name: string, check: string } | null} */
    this.open = null;
    this.said = ""; this.bad = false; this.naming = ""; this.removing = "";
    this.el = mk("div", "pair");
  }
  /** Nobody looks any more. */
  stop() { clearInterval(this.clock); if (!this.open) return; this.open = null; this.run++; this.#ask("remote_pair_stop"); }

  /** @param {string} op @param {object} [args] */
  async #ask(op, args = {}) { try { return await this.request(op, args); } catch { return null; } }
  #say(text, bad = false) { this.said = text; this.bad = bad; }
  #end(text, bad) { clearInterval(this.clock); this.open = null; this.run++; this.#say(text, bad); }

  /** @param {any} view the hub's */
  draw(view) {
    this.view = view;
    const p = view?.pairing, o = this.open;
    if (o && o.step !== "start" && p) {
      if (p.step === "asked" && o.step === "open") Object.assign(o, { step: "asked", name: p.name, check: p.check });
      else if (p.step === "done") this.#end(t("已和 {name} 配对。", { name: p.name }), false);
      else if (p.step === "over") this.#end(OVER()[p.why] ?? OVER().no, true);
    }
    this.#draw();
  }
  #draw() {
    const v = this.view, on = !!v?.on && !!v?.state, o = this.open;
    this.el.hidden = !on;
    // what somebody types in stays: drawn again only when something else is to be seen
    const key = JSON.stringify([on, v?.paired, v?.remotes, o && [o.step, o.tries], this.said, this.bad, this.naming, this.removing]);
    if (key === this.shown) return;
    this.shown = key;
    clearInterval(this.clock);
    if (!on) { this.el.replaceChildren(); return; }
    const said = mk("div", `dlg-check${this.bad ? " err" : ""}`, this.said); said.setAttribute("role", "status");
    this.el.replaceChildren(...(o ? [this.#pairing(o)] : [this.#list(v)]), said, ...(o ? [] : [this.#add()]));
  }

  #add() {
    const bar = mk("div", "mods-bar"), b = btn("btn ghost", t("添加遥控器…"));
    b.addEventListener("click", () => this.#start());
    bar.append(b);
    return bar;
  }
  async #start() {
    const run = ++this.run;
    this.naming = this.removing = ""; this.#say("");
    this.open = { step: "start", code: "", until: 0, near: 0, tries: TRIES, name: "", check: "" };
    this.#draw();
    const r = await this.#ask("remote_pair_start");
    if (run !== this.run) return;
    if (r?.ok) Object.assign(this.open, { step: "open", code: r.code, until: r.until, near: r.near });
    else this.#end(OVER()[r?.why] ?? OVER()["no-hub"], true);
    this.#draw(); this.changed();
  }
  #cancel() { this.stop(); this.#say(""); this.#draw(); }

  /** @param {NonNullable<PairRemote["open"]>} o */
  #pairing(o) {
    const box = mk("div", "hub-preview pair-open"), bar = mk("div", "mods-bar"), no = btn("btn ghost", t("取消"));
    no.addEventListener("click", () => this.#cancel());
    if (o.step === "start") { bar.append(no); box.append(mk("div", "dlg-help", t("请稍等…")), bar); return box; }
    if (o.step === "asked") {
      const yes = btn("btn primary", t("配对")), not = btn("btn ghost", t("不配对"));
      yes.addEventListener("click", () => { this.#ask("remote_pair_accept", { yes: true }); o.step = "wait"; this.#draw(); this.changed(); });
      not.addEventListener("click", () => { this.#ask("remote_pair_accept", { yes: false }); this.#end(OVER().no, false); this.#draw(); });
      box.append(mk("div", "pair-who", t("和“{name}”配对吗？", { name: o.name })));
      if (o.check) box.append(mk("div", "pair-check", o.check), mk("div", "dlg-help", t("和遥控器上的数字不同，就不要配对。")));
      box.append(mk("div", "dlg-help", t("它将能看到会话、回答问题和批准命令。")));
      bar.append(yes, not); box.append(bar);
      return box;
    }
    if (o.step === "wait") { bar.append(no); box.append(mk("div", "dlg-help", t("等遥控器存好…")), bar); return box; }
    const left = mk("span", "pair-left"), tick = () => { const s = Math.max(0, Math.ceil((o.until - Date.now()) / 1000)); left.textContent = t("还剩 {t}", { t: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` }); };
    tick(); this.clock = setInterval(tick, 500); /** @type {any} */ (this.clock)?.unref?.();
    const code = mk("div", "pair-code"); code.append(qrSvg(o.code));
    box.append(mk("div", "dlg-help", t("在遥控器上选配对（Vita：START → Pair a computer），对准这个码。码里有 broker 的登录信息，别让别人拍到。")), ...(this.view?.paired ? [] : [mk("div", "dlg-help", t("配对后，没配对的遥控器就不能用了。"))]), code);
    const input = mk("input", "dlg-input pair-digits"), go = btn("btn primary", t("配对"));
    Object.assign(input, { type: "text", maxLength: 12, autocomplete: "off", spellcheck: false, placeholder: "123 456" }); input.setAttribute("inputmode", "numeric");
    const digits = () => input.value.replace(/\D/g, ""), send = async () => {
      if (go.disabled) return;
      go.disabled = true;
      const run = this.run, r = await this.#ask("remote_pair_digits", { text: digits() });
      if (run !== this.run) return;
      if (r?.result === "wrong") { o.tries--; this.#say(t("数字不对，还能试 {n} 次。", { n: o.tries }), true); } else if (r?.result === "ok") this.#say(""); else if (r?.result !== "over") this.#say(OVER()["no-hub"], true);
      this.#draw(); this.changed();
    };
    go.disabled = true;
    input.addEventListener("input", () => { go.disabled = digits().length !== 6; });
    input.addEventListener("keydown", (e) => { if (keyAction(e) === "send") { e.preventDefault(); send(); } });
    go.addEventListener("click", send);
    if (o.near) box.append(field(t("没有摄像头？输入遥控器上显示的六位数字"), input, t("配对时要和这台电脑在同一个网络。")).row);
    bar.append(...(o.near ? [go] : []), no, left); box.append(bar);
    return box;
  }

  /** @param {any} v */
  #list(v) {
    const list = mk("div", "pair-list set-rows");
    for (const r of v.remotes ?? []) list.append(this.#remote(r));
    return list;
  }
  /** @param {{ pid: string, name: string, seen: number, here: boolean }} r */
  #remote({ pid, name, seen, here }) {
    const row = mk("div", "pair-row"), bar = mk("div", "mods-bar"), button = (text, fn, cls = "ghost") => { const b = btn(`btn ${cls}`, text); b.addEventListener("click", fn); bar.append(b); return b; };
    const then = async (op, args) => { this.naming = this.removing = ""; this.#say(""); await this.#ask(op, { pid, ...args }); this.#draw(); this.changed(); };
    if (this.naming === pid) {
      const input = mk("input", "dlg-input"), save = () => { const to = input.value.trim(); if (to) then("remote_rename", { name: to }); };
      Object.assign(input, { type: "text", value: name, maxLength: 40, spellcheck: false });
      input.addEventListener("keydown", (e) => { if (keyAction(e) === "send") { e.preventDefault(); save(); } });
      button(t("好"), save); button(t("取消"), () => { this.naming = ""; this.#draw(); });
      row.append(input, bar);
      setTimeout(() => { if (input.isConnected) input.select(); }, 0);
      return row;
    }
    const words = mk("div", "pair-words");
    words.append(mk("span", "pair-name", name), mk("span", "dlg-help", here ? t("正在使用") : seen ? t("上次在线：{when}", { when: ago(seen) }) : t("还没有连上过")));
    row.append(words);
    if (this.removing === pid) {
      row.append(mk("div", "dlg-check warn", t("它将不能再看和回答。如果遥控器丢了，也要换掉 broker 的密码。")));
      button(t("确定移除"), () => then("remote_remove"), "danger"); button(t("取消"), () => { this.removing = ""; this.#draw(); });
    } else {
      if (!here) button(t("改用这个"), async () => { const r = await this.#ask("remote_give", { pid }); this.#say(r?.ok ? "" : t("它现在不在线。"), !r?.ok); this.#draw(); this.changed(); });
      button(t("改名"), () => { this.naming = pid; this.removing = ""; this.#draw(); }); button(t("移除"), () => { this.removing = pid; this.naming = ""; this.#draw(); });
    }
    row.append(bar);
    return row;
  }
}
