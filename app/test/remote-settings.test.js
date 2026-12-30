// Settings → Remote.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import "./zh.js";
import { RemoteSettings, WHY, remoteLine, voiceLine } from "../renderer/ui/remote-settings.js";

const VIEW = (more = {}) => ({ on: false, hub: "up", state: { on: false, broker: "up", why: "", online: true, mode: "sofa", asleep: false }, broker: { host: "h", port: 1883, user: "me", password: true, tls: false }, private: false, agreed: false,
  voice: { on: true }, voiceState: { state: "off", why: "", by: null }, fetching: null, fetchFailed: "", adds: { file: "/s.json", text: "OURS" }, ...more });
async function setup(t, view = VIEW(), answers = {}) {
  const dom = new JSDOM("<!doctype html><body></body>"); globalThis.document = dom.window.document; t.after(() => { delete globalThis.document; });
  const calls = [], x = { view }, s = new RemoteSettings({ connected: () => true, request: async (op, a) => { if (op === "remote_status") return structuredClone(x.view); calls.push([op, a]); return answers[op] ?? { ok: true }; } }); t.after(() => clearTimeout(s.timer));
  document.body.append(s.el); await s.refresh(); const b = (text) => [...s.el.querySelectorAll("button")].find((e) => e.textContent.startsWith(text) && !e.closest("[hidden]")), settle = () => new Promise((r) => setTimeout(r, 5));
  return { s, x, calls, b, text: () => s.el.textContent, click: async (text) => { b(text).click(); await settle(); }, type: (i, v) => { i.value = v; i.dispatchEvent(new dom.window.Event("input")); }, tick: (i, on = true) => { i.checked = on; i.dispatchEvent(new dom.window.Event("change")); } };
}
test("the saved password is never in the form, and stays unless another is typed", async (t) => {
  const { s, calls, click, type, b } = await setup(t); assert.deepEqual([s.host.value, s.user.value, s.pass.value], ["h", "me", ""]); assert.match(s.pass.placeholder, /已保存/); assert.equal(s.form.hidden, true); assert.equal(b("测试连接"), undefined); await click("修改"); assert.equal(s.form.hidden, false); assert.equal(b("保存 broker").disabled, true); await click("测试连接"); assert.equal(s.form.hidden, false, "a test does not close it"); assert.deepEqual(calls[0], ["remote_test", { broker: { host: "h", port: 1883, tls: false, user: "me" } }]);
  type(s.pass, "new"); await click("保存 broker"); assert.equal(calls[1][1].broker.password, "new"); assert.equal(s.pass.value, "", "it is not kept in the window"); assert.equal(s.form.hidden, true);
  await click("修改"); type(s.host, "other"); await click("取消"); assert.deepEqual([s.host.value, s.form.hidden], ["h", true]);
});
test("every result has a sentence", async (t) => {
  for (const why of ["ok", "address", "login", "certificate", "not-allowed", "no-answer", "broken", "closed", "no-broker", "no-hub", "bad-host", "bad-port", "bad-user", "bad-password", "bad-tls", "bad-ca", "bad-identity", "bad-key", "unpaired", "settings", "not-saved"]) { const e = await setup(t, VIEW(), { remote_test: { result: why } }); await e.click("修改"); await e.click("测试连接"); assert.ok(WHY()[why]?.length > 4, why); assert.equal(e.s.line.textContent, WHY()[why]); assert.equal(e.s.line.classList.contains("err"), why !== "ok"); }
});
test("taking over: only paired remotes, unless today's app is chosen", async (t) => {
  const { calls, click, b, text } = await setup(t); await click("接管…"); assert.equal(b("接管").disabled, false); assert.match(text(), /内容加密/); await click("接管"); assert.deepEqual([calls[0][1].paired, calls[0][1].unpaired], [true, undefined]);
  const p = await setup(t, VIEW({ paired: true, remotes: [] })); await p.click("接管…"); assert.equal(p.b("不配对的"), undefined, "no way back to the open one"); await p.click("接管"); assert.equal(p.calls[0][1].unpaired, undefined);
});
test("taking over: read first; the sentence about the broker only when others can write to it", async (t) => {
  const { calls, click, b, s, text, tick } = await setup(t); await click("接管…"); await click("不配对的"); assert.deepEqual(calls, []); for (const w of [/\/s\.json/, /OURS/]) assert.match(text(), w); assert.equal(b("接管").disabled, true); const yes = () => s.panel.querySelector("input[type=checkbox]"); tick(yes()); assert.equal(b("接管").disabled, false); await s.refresh(true); assert.equal(yes().checked, true); await click("接管"); assert.deepEqual([calls[0][0], calls[0][1].unpaired], ["remote_on", true]);
  const p = await setup(t, VIEW({ private: true })); await p.click("接管…"); await p.click("不配对的"); assert.equal(p.s.panel.querySelector("input"), null); await p.click("接管"); assert.equal(p.calls[0][1].unpaired, undefined); const no = await setup(t, VIEW({ private: true }), { remote_on: { ok: false, why: "address" } }); await no.click("接管…"); await no.click("接管"); assert.equal(no.s.line.textContent, WHY().address); assert.ok(no.b("接管"), "still asked");
});
test("off: asked first; one way only", async (t) => {
  const a = await setup(t, VIEW({ on: true })); assert.equal(a.b("接管…"), undefined); await a.click("停用…"); assert.deepEqual(a.calls, []); assert.deepEqual([...a.s.bar.querySelectorAll("button")].map((x) => x.textContent), ["停用", "取消"]); await a.click("停用"); assert.deepEqual(a.calls, [["remote_off", {}]]);
});
test("no hub: nothing can be pressed", async (t) => {
  const n = await setup(t, { hub: "off", adds: { file: "", text: "" } }); assert.equal(n.s.line.textContent, WHY()["no-hub"]); assert.equal(n.b("测试连接").disabled, true); assert.equal(n.b("接管…"), undefined);
});
test("TLS: the usual port, and the certificate", async (t) => {
  const { s, tick, click, calls } = await setup(t); assert.equal(s.certRow.hidden, true); tick(s.tls); assert.deepEqual([s.port.value, s.certRow.hidden], ["8883", false]); await click("测试连接"); assert.deepEqual(calls[0][1].broker.tls, {}); const k = await setup(t, VIEW({ broker: { host: "h", port: 1, user: "", password: false, tls: { psk: { identity: "vita" } } } })); await k.click("修改"); await k.click("测试连接"); assert.deepEqual(k.calls[0][1].broker.tls, { psk: { identity: "vita" } }); const c = await setup(t, VIEW({ broker: { host: "h", port: 1, user: "", password: false, tls: { ca: "PEM" } } })); await c.click("修改"); await c.click("用系统信任"); await c.click("测试连接"); assert.deepEqual(c.calls[0][1].broker.tls, {});
});
test("what is happening now, in a sentence", () => {
  const on = (state) => remoteLine({ on: true, state: { broker: "up", why: "", online: true, mode: "sofa", asleep: false, ...state } }); assert.match(on({}), /由它回答/); assert.match(on({ mode: "desk" }), /desk/); assert.match(on({ online: false }), /不在线/); assert.match(on({ asleep: true }), /没人答/); assert.match(on({ broker: "down", why: "login" }), /密码不对/); const v = (voiceState, voice = { on: true }) => voiceLine({ on: true, voice, voiceState: { why: "", by: null, ...voiceState } }); assert.match(v({ state: "active", by: "me" }), /这台电脑/); assert.match(v({ state: "standby", by: "big" }), /big/); assert.match(v({ state: "unavailable", why: "no-program" }), /whisper/); assert.match(v({ state: "off" }, { on: false }), /关闭/);
});
test("paired remotes: in the sentence, and in the page; a broker that nobody was told of", async (t) => {
  const st = { on: true, broker: "up", why: "", online: true, mode: "sofa", asleep: false, by: { pid: "1", name: "Sofa" } }, one = { pid: "1", name: "Sofa", device: "vita", since: 0, seen: 1, here: true };
  assert.match(remoteLine({ on: true, paired: true, remotes: [one], state: st }), /Sofa/); assert.match(remoteLine({ on: true, paired: true, remotes: [], state: { ...st, on: false, broker: "off" } }), /还没有配对/);
  const on = VIEW({ on: true, paired: true, remotes: [one], pairing: null, state: st }), a = await setup(t, on, { remote_save: { ok: true, along: true } }); assert.ok(a.b("添加遥控器")); assert.doesNotMatch(a.text(), /都能批准命令/);
  a.type(a.s.host, "h2"); await a.click("保存 broker"); assert.match(a.s.line.textContent, /Sofa.*一起/); const c = await setup(t, on, { remote_save: { ok: true, along: false } }); c.type(c.s.host, "h2"); await c.click("保存 broker"); assert.match(c.s.line.textContent, /重新配对/);
  const open = await setup(t, VIEW({ on: true, remotes: [], paired: false })); assert.match(open.text(), /配对一个遥控器/);
});
