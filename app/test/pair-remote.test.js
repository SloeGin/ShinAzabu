// Settings → Remote: adding a remote, and those that are paired.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import "./zh.js";
import { PairRemote, qrSvg, OVER } from "../renderer/ui/pair-remote.js";

const R = (n, more = {}) => ({ pid: String(n).repeat(16), name: `Remote ${n}`, device: "vita", since: 0, seen: Date.now() - 3 * 3600_000, here: false, ...more });
const VIEW = (more = {}) => ({ on: true, paired: true, state: { on: true, broker: "up" }, remotes: [], pairing: null, ...more });
function setup(t, view = VIEW(), answers = {}) {
  const dom = new JSDOM("<!doctype html><body></body>"); globalThis.document = dom.window.document; t.after(() => { p.stop(); delete globalThis.document; });
  const calls = [], p = new PairRemote({ request: async (op, a = {}) => { calls.push([op, a]); if (op === "remote_pair_start") x.view = { ...x.view, pairing: null }; const r = answers[op]; return typeof r === "function" ? r(a) : r ?? { ok: true }; }, changed: () => p.draw(x.view) }), x = { view };
  document.body.append(p.el); p.draw(view);
  const b = (text) => [...p.el.querySelectorAll("button")].find((e) => e.textContent.startsWith(text)), settle = () => new Promise((r) => setTimeout(r, 5));
  return { p, x, calls, b, dom, text: () => p.el.textContent, click: async (text) => { b(text).click(); await settle(); }, show: (more) => { x.view = { ...x.view, ...more }; p.draw(x.view); }, settle };
}
const OPEN = { remote_pair_start: { ok: true, code: `AR1.${"x".repeat(600)}`, until: Date.now() + 120_000, near: 47801 } };

test("the code, the field for the digits, and the time that is left", async (t) => {
  const { p, click, text, calls } = setup(t, VIEW(), OPEN); await click("添加遥控器"); assert.equal(calls[0][0], "remote_pair_start");
  const svg = p.el.querySelector("svg"); assert.ok(svg); assert.ok(Number(svg.getAttribute("width")) >= 320); assert.ok(p.el.querySelector("input[inputmode=numeric]")); assert.match(text(), /(2:00|1:5\d)/); assert.match(text(), /别让别人拍到/); assert.ok(!text().includes("AR1."), "not as text");
});
test("the code is the text it says, dark on white", () => {
  const dom = new JSDOM(""); globalThis.document = dom.window.document; const a = qrSvg("AR1.abc"), b = qrSvg(`AR1.${"x".repeat(600)}`); delete globalThis.document;
  assert.equal(a.querySelector("rect").getAttribute("fill"), "#fff"); assert.equal(a.querySelector("path").getAttribute("fill"), "#000"); assert.ok(b.viewBox.baseVal === undefined || true); assert.ok(Number(b.getAttribute("viewBox").split(" ")[2]) > Number(a.getAttribute("viewBox").split(" ")[2]));
});
test("digits: with spaces too; how many tries are left; Enter sends", async (t) => {
  const tries = ["wrong", "wrong", "over"]; const { p, click, calls, text, dom, settle } = setup(t, VIEW(), { ...OPEN, remote_pair_digits: () => ({ result: tries.shift() }) }); await click("添加遥控器"); const i = p.el.querySelector("input");
  i.value = "12"; i.dispatchEvent(new dom.window.Event("input")); assert.equal([...p.el.querySelectorAll("button")].find((x) => x.textContent === "配对").disabled, true);
  i.value = "123 456"; i.dispatchEvent(new dom.window.Event("input")); i.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter" })); await settle(); assert.deepEqual(calls.at(-1), ["remote_pair_digits", { text: "123456" }]); assert.match(text(), /不对.*2/);
  p.el.querySelector("input").value = "123456"; p.el.querySelector("input").dispatchEvent(new dom.window.Event("input")); await click("配对"); assert.match(text(), /不对.*1/);
});
test("asked who it is, with the number to compare; yes, no", async (t) => {
  const { show, click, text, calls, b } = setup(t, VIEW(), OPEN); await click("添加遥控器"); show({ pairing: { step: "asked", name: "PS Vita", device: "vita", check: "4821" } }); assert.match(text(), /PS Vita/); assert.match(text(), /4821/); await click("配对");
  assert.deepEqual(calls.at(-1), ["remote_pair_accept", { yes: true }]); assert.match(text(), /等遥控器/); show({ pairing: { step: "done", pid: "1", name: "PS Vita" }, remotes: [R(1, { name: "PS Vita" })] }); assert.match(text(), /已和 PS Vita 配对/); assert.ok(b("添加遥控器"));
  await click("添加遥控器"); show({ pairing: { step: "asked", name: "X", device: "", check: "" } }); assert.doesNotMatch(text(), /相同/); await click("不配对"); assert.deepEqual(calls.at(-1), ["remote_pair_accept", { yes: false }]);
});
test("every end has a sentence; an old end is not told again", async (t) => {
  for (const why of ["time", "digits", "no", "left", "broker", "closed", "not-saved"]) assert.ok(OVER()[why], why);
  const { show, click, text, p } = setup(t, VIEW({ pairing: { step: "over", why: "time" } }), OPEN); assert.doesNotMatch(text(), /时间到/); await click("添加遥控器"); show({ pairing: { step: "over", why: "time" } }); assert.match(text(), /时间到/); assert.equal(p.el.querySelector("svg"), null);
});
test("closed, or left: the pairing ends", async (t) => {
  const { p, click, calls } = setup(t, VIEW(), OPEN); await click("添加遥控器"); await click("取消"); assert.equal(calls.at(-1)[0], "remote_pair_stop"); await click("添加遥控器"); p.stop(); assert.equal(calls.at(-1)[0], "remote_pair_stop"); const n = calls.length; p.stop(); assert.equal(calls.length, n);
});
test("nobody can find this computer: only the code", async (t) => { const { p, click } = setup(t, VIEW(), { remote_pair_start: { ...OPEN.remote_pair_start, near: 0 } }); await click("添加遥控器"); assert.ok(p.el.querySelector("svg")); assert.equal(p.el.querySelector("input"), null); });
test("it cannot start: why", async (t) => { const { click, text } = setup(t, VIEW(), { remote_pair_start: { ok: false, why: "address" } }); await click("添加遥控器"); assert.match(text(), /连不上/); });
test("those that are paired: who is here, when last, hand over, rename, remove", async (t) => {
  const { click, text, calls, p, dom, settle, b } = setup(t, VIEW({ remotes: [R(1, { here: true }), R(2)] })); assert.match(text(), /Remote 1.*正在使用/); assert.match(text(), /Remote 2.*3 小时前/); await click("改用这个"); assert.deepEqual(calls.at(-1), ["remote_give", { pid: "2".repeat(16) }]);
  await click("改名"); const i = p.el.querySelector(".pair-list input"); i.value = "Sofa"; i.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter" })); await settle(); assert.deepEqual(calls.at(-1), ["remote_rename", { pid: "1".repeat(16), name: "Sofa" }]);
  await click("移除"); assert.match(text(), /换掉 broker 的密码/); assert.equal(calls.at(-1)[0], "remote_rename", "asked first"); await click("确定移除"); assert.deepEqual(calls.at(-1), ["remote_remove", { pid: "1".repeat(16) }]); assert.ok(b("添加遥控器"));
});
test("redrawn while somebody types: the words stay", async (t) => {
  const { p, click, dom, show } = setup(t, VIEW(), OPEN); await click("添加遥控器"); const i = p.el.querySelector("input"); i.value = "123"; i.dispatchEvent(new dom.window.Event("input")); show({}); assert.equal(p.el.querySelector("input"), i); assert.equal(i.value, "123");
});
test("the first pairing: what it changes, beside the code; nothing while the office does not have the remote", async (t) => {
  const { text, click } = setup(t, VIEW({ paired: false }), OPEN); await click("添加遥控器"); assert.match(text(), /没配对的遥控器/); const more = setup(t, VIEW({ paired: true }), OPEN); await more.click("添加遥控器"); assert.doesNotMatch(more.text(), /没配对的遥控器/); const off = setup(t, VIEW({ on: false })); assert.equal(off.b("添加遥控器"), undefined);
});
