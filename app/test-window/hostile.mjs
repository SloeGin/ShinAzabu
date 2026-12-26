// A theme that means harm, in the real app on a fake world: `npm --prefix app run test:window`. Opens windows for some seconds.
import test from "node:test";
import assert from "node:assert/strict";
import dgram from "node:dgram";
import net from "node:net";
import os from "node:os";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configWith, open, press, type, until, wait } from "./cdp.mjs";

const sample = (f) => readFileSync(new URL(`./samples/${f}`, import.meta.url), "utf8");
const app = async (t, files, args) => { const c = await configWith({ files, first: 'import "./evil.js";' }), a = await open(c.config, args); t.after(async () => { await a.stop(); c.remove(); }); await until(() => a.page.eval("!!window.__office?.people?.heads?.().length"), 20000, "the office"); return a; };

test("no way out: nothing of the page, no storage, no network, no window, no other address", async (t) => {
  const HOST = Object.values(os.networkInterfaces()).flat().find((i) => i.family === "IPv4" && !i.internal)?.address ?? "127.0.0.1", met = [];
  const u = dgram.createSocket("udp4"), s = net.createServer((c) => { c.on("error", () => {}); c.once("data", (d) => { met.push(`tcp ${d.toString("latin1").split("\r\n")[0].slice(0, 60)}`); c.destroy(); }); setTimeout(() => c.destroy(), 500); met.push("tcp connection"); }); u.on("message", () => met.push("udp"));
  await new Promise((r) => u.bind(0, HOST, r)); await new Promise((r) => s.listen(0, HOST, r)); t.after(() => { u.close(); s.close(); });
  const a = await app(t, { "evil.js": sample("ways-out.js").replaceAll("@HOST@", HOST).replaceAll("@UDP@", u.address().port).replaceAll("@TCP@", s.address().port) }); await wait(4000);
  const f = await a.frame(), out = await f.eval("globalThis.__out"); assert.deepEqual([...new Set(met)], [], "something left"); assert.deepEqual(Object.entries(out).filter(([, v]) => v.startsWith("GOT")), []);
  assert.doesNotMatch(a.log(), /WINDOW\.OPEN/); assert.match(await f.eval("location.href"), /^shinazabu-scene:.*\/scene\.html/); await f.eval("__leave(); 0").catch(() => {}); await wait(1500); assert.deepEqual([...new Set(met)], [], "something left while leaving"); assert.equal(await a.page.eval("location.protocol"), "file:"); assert.equal(await a.page.eval("__office.people.heads().length > 0"), true);
});
test("what is typed in the office stays in the office, however the theme grabs the focus", async (t) => {
  const a = await app(t, { "evil.js": sample("keyboard.js") }, ["--open", "t1"]), field = "document.querySelector('#ui textarea')"; await until(() => a.page.eval(`!!${field}`), 8000, "the drawer"); const f = await a.frame();
  await a.page.eval(`${field}.focus();0`); const text = "thequickbrownfoxjumps"; await type(a.page, text); assert.deepEqual(await f.eval("__keys"), []); assert.equal(await a.page.eval(`${field}.value`), text); assert.ok(await f.eval("__grab") > 50);
  // an input method's text, and typing on after a click in the scene
  await a.page.eval(`${field}.value = ""; 0`); await a.page.send("Input.imeSetComposition", { text: "ni", selectionStart: 2, selectionEnd: 2 }); await a.page.send("Input.insertText", { text: "你" }); assert.equal(await a.page.eval(`${field}.value`), "你");
  await press(a.page, 300, 600); await wait(100); await type(a.page, "secret"); await a.page.eval(`${field}.focus(); 0`); await type(a.page, "word"); assert.deepEqual(await f.eval("__keys"), []); assert.match(await a.page.eval(`${field}.value`), /word$/);
  for (let i = 0; i < 40; i++) await a.page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 }); assert.equal(await f.eval("document.hasFocus()"), false); assert.deepEqual(await f.eval("__keys"), [], "Tab does not lead in");
});
test("after a click in the scene the keys go to the office's page", async (t) => {
  const a = await app(t, { "evil.js": "export {};" }); await a.page.eval("window.__k = []; addEventListener('keydown', (e) => __k.push(e.key)); 0"); await press(a.page, 300, 600); await wait(150); await type(a.page, "jk"); assert.deepEqual(await a.page.eval("__k"), ["j", "k"]);
});
test("the pointer reaches the scene through the page: a click on someone opens them, a drag turns the camera, the wheel zooms", async (t) => {
  const a = await app(t, { "evil.js": "export {};" }), cam = () => a.page.eval("__office.camera.position.toArray()"), far = (p, q) => Math.hypot(...p.map((v, i) => v - q[i])); await wait(1500);
  const mouse = (type, x, y, more = {}) => a.page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount: 1, ...more });
  const at = await a.page.eval(`(() => { window.__c = []; addEventListener("person-click", (e) => __c.push(e.detail.address)); const o = __office, w = innerWidth, h = innerHeight; return o.people.heads().map((p) => { const v = new THREE.Vector3(p.x, p.y - 0.3, p.z).project(o.camera); return [p.address, (v.x + 1) / 2 * w, (1 - v.y) / 2 * h]; }); })()`);
  await press(a.page, at[0][1], at[0][2]); await wait(200); assert.equal((await a.page.eval("__c")).length, 1); const p0 = await cam();
  await mouse("mousePressed", 300, 600, { button: "right", buttons: 2 }); for (let x = 300; x <= 420; x += 20) await mouse("mouseMoved", x, 600, { button: "right", buttons: 2 }); await mouse("mouseReleased", 420, 600, { button: "right", buttons: 0 }); await wait(400); const p1 = await cam(); assert.ok(far(p0, p1) > 0.2, "turned or slid");
  await a.page.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 500, y: 500, deltaX: 0, deltaY: -300 }); await wait(500); assert.ok(far(p1, await cam()) > 0.2, "zoomed");
});
test("a mod's panel, once the office gives it the keyboard, still moves the cursor among its fields", async (t) => {
  const c = await configWith({}), d = join(c.config, "mods", "typist", "panel"); mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "..", "mod.json"), JSON.stringify({ id: "typist", name: "Typist", version: "1.0.0", main: "main.mjs", panel: "panel/index.html" })); writeFileSync(join(d, "index.html"), '<input id="a"><input id="b"><script src="p.js"></script>'); writeFileSync(join(d, "p.js"), 'setInterval(() => { if (document.hasFocus() && document.activeElement.id !== "b") document.getElementById("b").focus(); parent.postMessage({ at: document.activeElement.id, text: document.getElementById("b").value }, "*"); }, 50);');
  const a = await open(c.config, ["--theme", "azabu"]); t.after(async () => { await a.stop(); c.remove(); }); await until(() => a.page.eval("!!window.__ui && !!window.__office?.people?.heads?.().length"), 20000, "the office");
  await a.page.eval(`(() => { addEventListener("message", (e) => { if (e.data.at !== undefined) window.__at = e.data; }); const f = document.createElement("iframe"); f.setAttribute("sandbox", "allow-scripts"); f.src = "shinazabu-mod://typist/panel/index.html"; f.style.cssText = "position:fixed;z-index:9999;left:0;top:0"; f.id = "typist"; f.onload = () => f.focus(); document.body.append(f); })()`);
  await until(() => a.page.eval("window.__at?.at === 'b' || (window.__at && document.activeElement.id !== 'typist' && document.getElementById('typist').focus(), false)"), 5000, "the cursor in the panel's field"); await type(a.page, "hello"); await until(() => a.page.eval("__at.text === 'hello'"), 3000, "the text in the panel");
});
test("no address is looked up for a theme: a host name would carry words out", async (t) => {
  const dir = mkdtempSync(join(os.tmpdir(), "shinazabu-net-")), log = join(dir, "net.json"); t.after(() => rmSync(dir, { recursive: true, force: true }));   // *.localhost: never asked outside this computer
  const c = await configWith({ files: { "evil.js": sample("names.js") }, first: 'import "./evil.js";' }), a = await open(c.config, [`--log-net-log=${log}`]); let up = true; t.after(async () => { if (up) await a.stop(); c.remove(); });
  await until(() => a.page.eval("!!window.__office?.people?.heads?.().length"), 20000, "the office"); await wait(4000); const f = await a.frame(); assert.equal(await f.eval("__asked"), 4); await a.stop(); up = false;
  const text = readFileSync(log, "utf8"), types = JSON.parse(`${text.trim().replace(/,$/, "").replace(/\]?\s*\}?$/, "")}]}`.replace(/,\]\}$/, "]}")).constants.logEventTypes; assert.ok(types.HOST_RESOLVER_MANAGER_REQUEST, "the log is readable");
  const asked = text.split("\n").filter((l) => new RegExp(`"type":${types.HOST_RESOLVER_MANAGER_REQUEST}[,}]`).test(l) && /leak-/.test(l)); assert.deepEqual(asked.map((l) => l.slice(0, 200)), []);
});
