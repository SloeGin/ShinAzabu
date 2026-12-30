// Settings → Remote: the broker, who handles the remote control (the hub, or the PSV remote's own programs), and voice.
// Live, not part of the form's Save. What is changed in Claude Code's settings is shown before it is written.
import { mk, btn, field, segmented, stateRow } from "./dialog.js";
import { PairRemote } from "./pair-remote.js";
import { t } from "../i18n.js";

/** Why the broker cannot be used, or a change was not made, and what to do. */
export const WHY = () => ({
  ok: t("连接成功。"), address: t("连不上：请检查地址和端口，以及 broker 是否在运行。在 Mac 上，还要在“系统设置 → 隐私与安全性 → 本地网络”里允许 Shin Azabu。"), login: t("用户名或密码不对。"),
  certificate: t("证书不被信任：自建的 broker 要在“证书”里选它的 CA 文件，地址也要和证书上的一致。"),
  "not-allowed": t("连上了，但这个账号不能读写 claude/# 和 remote/# 下的消息，请在 broker 里放行。"),
  "no-answer": t("没有回应：端口可能不对，或者这个端口要用（或不用）TLS。"), broken: t("连接中途断开了，请再试一次。"), closed: t("连接已关闭，请再试一次。"),
  "no-broker": t("先填好 broker 的地址。"), "no-hub": t("后台程序没有回应：请在“Agent”里启动它。"),
  "bad-host": t("地址只能是主机名或 IP，不带 mqtt:// 之类的前缀。"), "bad-port": t("端口要在 1 到 65535 之间。"), "bad-user": t("填了密码就要填用户名。"), "bad-password": t("密码不能用。"), "bad-tls": t("TLS 设置不对。"),
  "bad-ca": t("这个文件不是 PEM 格式的证书。"), "bad-identity": t("PSK 的名字不对。"), "bad-key": t("PSK 的密钥不对。"),
  unpaired: t("需要先确认：能连上这个 broker 的人都能批准命令。"),
  settings: t("看不懂 Claude Code 的设置文件，没有改动它。"), "not-saved": t("没有存下来：请检查磁盘空间和权限。"),
});
const VOICE = () => ({ "no-program": t("这台电脑上没有 whisper-cli（macOS：brew install whisper-cpp）。"), "no-model": t("还没有语音模型。"), "no-broker": t("等 broker 连上。"), measuring: t("正在测这台电脑的速度…"), failed: t("whisper-cli 运行失败。") });

/** @param {any} v the hub's view → one line on the remote now */
export function remoteLine({ on, state, paired, remotes }) {
  if (!on) return t("未接管");
  if (paired && !remotes?.length) return t("还没有配对的遥控器");
  if (state.broker !== "up") return `${t("还没连上 broker。")}${state.why ? WHY()[state.why] ?? "" : ""}`;
  if (state.online && state.by) return state.mode === "desk" ? t("{name} 在线（desk 模式），由办公室回答", { name: state.by.name }) : state.asleep ? t("{name} 在线，但没人答，先由办公室回答", { name: state.by.name }) : t("{name} 在线，由它回答", { name: state.by.name });
  if (!state.online) return t("不在线，由办公室回答");
  return state.mode === "desk" ? t("在线（desk 模式），由办公室回答") : state.asleep ? t("在线，但没人答，先由办公室回答") : t("在线，由它回答");
}
export function voiceLine({ voice, voiceState: s, on }) {
  if (!voice.on) return t("已关闭");
  if (!on || s.state === "off") return t("接管遥控器后可用");
  return s.state === "active" ? t("由这台电脑转成文字") : s.by ? t("由 {name} 转成文字", { name: s.by }) : VOICE()[s.why] ?? "";
}

export class RemoteSettings {
  constructor({ request, connected }) {
    this.request = request; this.connected = connected; this.busy = false; this.view = null; this.asking = null; this.said = ""; this.bad = false; this.edited = false; this.agrees = false; this.open = false; this.editing = false; this.ca = undefined;
    this.pair = new PairRemote({ request, changed: () => this.refresh(true) });
    this.el = mk("section", "hub-settings remote-settings");
    const input = (type, more = {}) => { const i = mk("input", "dlg-input"); Object.assign(i, { type, spellcheck: false, autocomplete: "off", ...more }); i.addEventListener("input", () => { this.edited = true; this.#draw(); }); return i; };
    this.host = input("text", { placeholder: "192.168.1.10", maxLength: 253 }); this.port = input("number", { min: "1", max: "65535", value: "1883" });
    this.user = input("text", { maxLength: 200, placeholder: t("没有就留空") }); this.pass = input("password", { maxLength: 500 });
    this.tls = mk("input"); this.tls.type = "checkbox";
    this.tls.addEventListener("change", () => { this.edited = true; if (this.tls.checked && this.port.value === "1883") this.port.value = "8883"; else if (!this.tls.checked && this.port.value === "8883") this.port.value = "1883"; this.#draw(); });
    const tls = mk("label", "dlg-switch"), words = mk("span", "dlg-switch-label", t("加密（TLS）")); tls.append(this.tls, words);
    this.file = mk("input"); Object.assign(this.file, { type: "file", accept: ".pem,.crt,.cer", hidden: true });
    this.file.addEventListener("change", async () => { const f = this.file.files?.[0]; if (!f) return; this.ca = f.size > 200_000 ? "" : await f.text(); this.caName = f.name; this.edited = true; this.#draw(); });
    this.cert = mk("div", "remote-cert"); this.certLine = mk("span", "dlg-help"); this.certBtn = btn("btn ghost", t("选择文件…")); this.certBtn.addEventListener("click", () => this.file.click()); this.noCert = btn("btn ghost", t("用系统信任的证书")); this.noCert.addEventListener("click", () => { this.ca = null; this.caName = ""; this.edited = true; this.#draw(); });
    this.cert.append(this.certLine, this.certBtn, this.noCert, this.file);
    this.certRow = field(t("证书"), this.cert).row;
    this.form = mk("div", "remote-form");
    this.form.append(field(t("地址"), this.host).row, field(t("端口号"), this.port).row, tls, field(t("用户名"), this.user).row, field(t("密码"), this.pass).row, this.certRow);
    this.line = mk("div", "dlg-check"); this.line.setAttribute("role", "status");
    this.now = mk("div", "set-rows"); this.notes = mk("div", "remote-notes"); this.panel = mk("div", "hub-preview"); this.bar = mk("div", "mods-bar"); this.above = mk("div");
    this.brokerRow = mk("div", "set-rows"); this.brokerBar = mk("div", "mods-bar"); this.below = mk("div"); this.voice = mk("div", "set-rows");
    this.above.append(this.line);
    this.el.append(mk("div", "dlg-section", t("遥控器")), this.now, this.notes, this.panel, this.bar, this.above, this.pair.el, mk("div", "dlg-section", "Broker (MQTT)"), this.brokerRow, this.form, this.brokerBar, this.below, mk("div", "dlg-section", t("语音")), this.voice);
  }

  /** @param {boolean} [quiet] while it is on the screen, on its own */
  async refresh(quiet = false) {
    if (this.connected() && !this.busy) try { const v = await this.request("remote_status", {}); if (!this.busy && JSON.stringify(v) !== JSON.stringify(this.view)) { this.view = v; if (!this.edited) this.#fill(); this.#draw(); } } catch { if (!quiet) { this.view = null; this.#draw(); } }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (this.el.isConnected && !this.el.closest("[hidden]")) this.refresh(true); else this.pair.stop(); }, this.pair.open ? 400 : 1500);
    this.timer?.unref?.();
  }
  #fill() {
    const b = this.view?.broker;
    this.host.value = b?.host ?? ""; this.port.value = String(b?.port ?? 1883); this.user.value = b?.user ?? ""; this.pass.value = ""; this.tls.checked = !!b?.tls; this.ca = undefined; this.caName = "";
  }
  /** As the hub takes it; the password only when it was typed: else the saved one stays. */
  broker() {
    const saved = this.view?.broker?.tls || null, ca = this.ca === undefined ? saved?.ca : this.ca ?? undefined;
    return { host: this.host.value.trim(), port: Number(this.port.value), tls: !this.tls.checked ? false : saved?.psk && this.ca === undefined ? saved : ca === undefined ? {} : { ca },
      ...(this.user.value.trim() && { user: this.user.value.trim() }), ...(this.pass.value && { password: this.pass.value }) };
  }

  /** @param {string} op @param {object} args @param {string} [done] */
  async #do(op, args, done = "") {
    if (this.busy) return null;
    this.busy = true; this.said = t("请稍等…"); this.bad = false; (op === "remote_test" || (op === "remote_save" && args.broker) ? this.below : this.above).append(this.line); this.#draw();
    let r;
    try { r = await this.request(op, args); } catch (e) { r = { ok: false, why: "", detail: String(e?.message ?? e) }; }
    this.busy = false;
    const why = r?.result ?? (r?.ok ? "" : r?.why ?? "no-hub");
    this.bad = why !== "" && why !== "ok" || !!r?.detail;
    this.said = why ? WHY()[why] ?? t("没有成功：{m}", { m: r?.detail ?? why }) : r?.detail ? t("没有成功：{m}", { m: r.detail }) : done;
    if (r?.ok && args.broker && op === "remote_save" && this.view?.remotes?.length) this.said = r.along ? t("已保存，{name} 也一起换过去了。其他遥控器要重新配对。", { name: this.view.state.by?.name ?? "" }) : t("已保存。配对过的遥控器还不知道新的 broker，要移除后重新配对。");
    if (r?.ok && args.broker && op !== "remote_test") { this.edited = this.editing = false; this.view = null; }
    this.#draw(); await this.refresh();
    return r;
  }
  #button(text, fn, cls = "ghost") { const b = btn(`btn ${cls}`, text); b.disabled = this.busy || !this.connected(); b.addEventListener("click", fn); return b; }
  #ask(what) { this.asking = what; this.agrees = false; this.open = false; if (what) this.pair.stop(); this.#draw(); }

  #draw() {
    const v = this.view, up = !!v?.state;
    for (const i of this.el.querySelectorAll(".remote-form input, .remote-form button")) i.disabled = !up || this.busy;
    this.pass.placeholder = v?.broker?.password && this.user.value.trim() === v.broker.user ? t("已保存，不再显示") : "";
    const saved = v?.broker?.tls || null;
    this.certRow.hidden = !this.tls.checked;
    this.certLine.textContent = this.caName || (this.ca === undefined && saved?.psk ? `PSK: ${saved.psk.identity}` : this.ca === undefined && saved?.ca ? t("已保存自己的证书") : t("系统信任的证书"));
    this.line.textContent = up ? this.said : v ? WHY()["no-hub"] : ""; this.line.className = `dlg-check${this.bad || (v && !up) ? " err" : ""}`;
    const has = !!this.host.value.trim();
    const test = this.#button(t("测试连接"), () => this.#do("remote_test", { broker: this.broker() })), save = this.#button(t("保存 broker"), () => this.#do("remote_save", { broker: this.broker() }, t("已保存。")));
    test.disabled ||= !up || !has; save.disabled ||= !up || !has || !this.edited;
    // the form only while it is needed
    const b0 = v?.broker, form = !b0?.host || this.editing || this.edited, reset = () => { this.editing = this.edited = false; this.said = ""; this.#fill(); this.#draw(); };
    this.form.hidden = !form;
    this.brokerRow.replaceChildren(...(form ? [] : [stateRow(`${b0.host}:${b0.port}`, [b0.tls ? t("加密（TLS）") : t("未加密"), up && v.on && v.state.broker === "up" ? t("已连接") : ""].filter(Boolean).join(" · "), "", [this.#button(t("修改…"), () => { this.editing = true; this.#draw(); })])]));
    this.brokerBar.replaceChildren(...(form ? [test, save, ...(b0?.host ? [this.#button(t("取消"), reset)] : [])] : []));
    this.pair.draw(up && v.on && !this.asking ? v : null);
    const notes = [], box = [], b = [], own = [];
    if (up) {
      if (v.on && !v.private && !v.paired) notes.push(t("能连上这个 broker 的人都能批准命令。配对一个遥控器就能避免。"));
      if (this.asking === "on") {
        box.push(mk("div", "dlg-help", t("会在 {file} 里加进下面这段。", { file: v.adds.file })), mk("pre", "ap-question", v.adds.text));
        if (!v.paired) {
          const which = segmented([{ value: "paired", label: t("配对的遥控器") }, { value: "open", label: t("不配对的") }], this.open ? "open" : "paired", (x) => { this.open = x === "open"; this.agrees = false; this.#draw(); });
          box.push(field(t("用哪种遥控器"), which.el, this.open ? t("不用配对，但内容不加密。") : t("只有配对过的能看和回答，内容加密。")).row);
        }
        const alone = v.paired || !this.open || (!this.edited && (v.private || v.agreed));
        let yes = null;
        if (!alone) { const row = mk("label", "dlg-switch remote-agree"); yes = mk("input"); yes.type = "checkbox"; row.append(yes, mk("span", "dlg-switch-label", t("我知道：能连上这个 broker 的人都能批准命令。"))); box.push(row); }
        const go = this.#button(t("接管"), async () => { const r = await this.#do("remote_on", { broker: this.broker(), ...(this.agrees && { unpaired: true }), ...(!v.paired && !this.open && { paired: true }) }, t("已接管。请重新启动正在运行的 Claude。")); if (r?.ok) this.#ask(null); }, "primary");
        if (yes) { yes.checked = this.agrees; go.disabled ||= !this.agrees; yes.addEventListener("change", () => { this.agrees = yes.checked; go.disabled = !yes.checked || this.busy; }); }
        b.push(go, this.#button(t("取消"), () => this.#ask(null)));
      } else if (this.asking === "off") {
        box.push(mk("div", "dlg-help", t("停用后，审批和提问仍然可以在办公室里回答。")));
        b.push(this.#button(t("停用"), async () => { const r = await this.#do("remote_off", {}, t("已停用。")); if (r?.ok) this.#ask(null); }));
        b.push(this.#button(t("取消"), () => this.#ask(null)));
      } else {
        if (!v.on) { const go = this.#button(t("接管…"), () => this.#ask("on")); go.disabled ||= !has; own.push(go); }
        if (v.on) own.push(this.#button(t("停用…"), () => this.#ask("off")));
      }
    }
    const answers = up && v.on, tone = !answers ? "" : v.state.broker !== "up" && !(v.paired && !v.remotes?.length) ? "warn" : v.state.online ? "ok" : "";
    this.now.replaceChildren(...(up ? [stateRow(t("由办公室接管"), remoteLine(v), tone, own)] : []));
    this.notes.replaceChildren(...notes.map((x) => mk("div", "dlg-check warn", x))); this.bar.replaceChildren(...b);
    this.panel.replaceChildren(...box);
    const w = [];
    if (up) {
      w.push(this.#button(v.voice.on ? t("停用") : t("开启"), () => this.#do("remote_save", { voice: { on: !v.voice.on } })));
      if (v.fetching !== null) w.push(this.#button(t("停止下载"), () => this.#do("remote_model", { on: false }))); else if (v.voiceState.why === "no-model") w.push(this.#button(t("下载语音模型（550 MB）"), () => this.#do("remote_model", { on: true })));
    }
    const more = !up ? "" : v.fetching !== null ? t("正在下载模型：{n}%", { n: Math.floor(v.fetching * 100) }) : v.fetchFailed ? t("模型没有下载成功：{m}", { m: v.fetchFailed }) : "";
    this.voice.replaceChildren(...(up ? [stateRow(t("录音转文字"), more || voiceLine(v), v.fetchFailed || (v.on && v.voice.on && v.voiceState.why === "failed") ? "warn" : v.voiceState.state === "active" ? "ok" : "", w)] : []));
  }
}
