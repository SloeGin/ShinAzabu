// A day with an imported theme, in the real app on fake worlds: what a person does in the office works the same through the frame.
import test from "node:test";
import assert from "node:assert/strict";
import { configWith, open, press, until, wait } from "./cdp.mjs";

const start = async (t, args = [], more = {}) => { const c = await configWith(more), a = await open(c.config, args); t.after(async () => { await a.stop(); c.remove(); }); await until(() => a.page.eval("!!window.__ui && __office.people.heads().length > 0 && !!__floors.plan"), 20000, "the office"); await wait(1200); return a; };
const mouse = (a, type, x, y, buttons = 1) => a.page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 });
/** Where a point of the floor is on screen. */
const onScreen = (a, x, y, z) => a.page.eval(`(() => { const v = new THREE.Vector3(${x}, ${y}, ${z}).project(__office.camera), b = __office.core.canvas.getBoundingClientRect(); return [b.left + (v.x + 1) / 2 * b.width, b.top + (1 - v.y) / 2 * b.height]; })()`);
const cam = (a) => a.page.eval("__office.camera.position.toArray()"), far = (p, q) => Math.hypot(...p.map((v, i) => v - q[i]));

test("a person's conversation, the ring's search, name tags, a drag over the bars, another size", async (t) => {
  const a = await start(t), [who, hx, hy, hz] = await a.page.eval("(() => { const p = __office.people.heads()[0]; return [p.address, p.x, p.y, p.z]; })()");
  await press(a.page, ...await onScreen(a, hx, hy - 0.3, hz)); await until(() => a.page.eval("!!document.querySelector('#ui textarea')"), 4000, "the conversation"); assert.equal(await a.page.eval("__office.people.selected"), who);
  // someone out of view is brought into it, clear of the ring
  const c0 = await cam(a); await a.page.eval(`__office.setView("person", { x: ${hx}, z: ${hz} }); 0`); await wait(1200);
  const lost = await a.page.eval("(() => { const w = innerWidth, h = innerHeight; for (const p of __office.people.heads()) { const v = new THREE.Vector3(p.x, p.y, p.z).project(__office.camera), x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h; if (v.z > 1 || x < 0 || x > w || y < 0 || y > h) return p.address; } })()"); assert.ok(lost, "someone is out of view");
  await a.page.eval(`__office.seek(${JSON.stringify(lost)}, { x: innerWidth / 2, y: innerHeight / 2 }, { width: innerWidth, height: innerHeight }); 0`); await wait(1800);
  const [x, y, w, h] = await a.page.eval(`(() => { const p = __office.people.heads().find((q) => q.address === ${JSON.stringify(lost)}), v = new THREE.Vector3(p.x, p.y, p.z).project(__office.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight, innerWidth, innerHeight]; })()`); assert.ok(x > 0 && x < w && y > 0 && y < h && Math.hypot(x - w / 2, y - h / 2) > 96, `found at ${x | 0},${y | 0}`); assert.ok(far(c0, await cam(a)) > 0.1);
  await a.page.eval("document.activeElement.blur(); __office.setView('default'); 0"); await wait(1200);
  await a.page.send("Input.dispatchKeyEvent", { type: "keyDown", key: " ", code: "Space", windowsVirtualKeyCode: 32 }); await wait(400); const [tx, seen] = await a.page.eval(`(() => { const tags = [...document.querySelectorAll('[class*=nametag]')].filter((e) => e.getBoundingClientRect().width > 0 && e.children.length < 6); return [tags.length, tags.length > 0]; })()`); assert.ok(seen, `${tx} name tags`); await a.page.send("Input.dispatchKeyEvent", { type: "keyUp", key: " ", code: "Space", windowsVirtualKeyCode: 32 });
  // a drag that leaves the scene over the bar at the top goes on, and ends there
  const p0 = await cam(a), cx = w / 2; await mouse(a, "mousePressed", cx - 200, 500); for (let y1 = 480; y1 >= 20; y1 -= 46) await mouse(a, "mouseMoved", cx + (500 - y1) / 2, y1); const over = await cam(a); await mouse(a, "mouseMoved", cx + 330, 20); await wait(150); const p1 = await cam(a); assert.ok(far(p0, p1) > 0.2 && far(over, p1) > 0.001, "still dragging over the bar"); await mouse(a, "mouseReleased", cx + 330, 20, 0); await wait(1800);
  const p2 = await cam(a); await mouse(a, "mouseMoved", cx - 100, 600, 0); await wait(200); const p3 = await cam(a); assert.ok(far(p2, p3) < 0.05, `and ended: ${far(p2, p3)}`);
  await a.page.send("Emulation.setDeviceMetricsOverride", { width: 900, height: 700, deviceScaleFactor: 1, mobile: false }); await wait(600); const [cw, aspect] = await a.page.eval("[__office.core.canvas.getBoundingClientRect().width, __office.camera.projectionMatrix.elements[5] / __office.camera.projectionMatrix.elements[0]]"); assert.equal(cw, 900); assert.ok(Math.abs(aspect - 900 / 700) < 0.01, "the scene follows");
});
test("a mod's entry, another machine's floor, someone new", async (t) => {
  const a = await start(t), at = await a.page.eval("(() => { const p = __floors.plan.modSlots.near.plot; return [(p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2]; })()"); await a.page.eval("window.__t = []; addEventListener('thing-click', (e) => __t.push(e.detail.thing)); 0");
  let hit = null; for (const y of [0.4, 0.7, 1]) { await press(a.page, ...await onScreen(a, at[0], y, at[1])); await wait(250); hit = await a.page.eval("__t[0] ?? null"); if (hit) break; } assert.match(hit ?? "nothing", /^mod:/);
  const here = await a.page.eval("__office.people.heads().length"); await a.page.eval("__floors.switchTo('10.0.0.20'); 0"); await until(() => a.page.eval("__floors.plan?.machine === '10.0.0.20' && __office.people.heads().length > 0"), 6000, "the other floor"); await wait(900); const there = await a.page.eval("__office.people.heads().map((h) => h.address)"); assert.ok(there.length && there.length !== here && there.every((s) => s.startsWith("10.0.0.20/")), there.join());
  await a.page.eval("__floors.switchTo(null); 0"); await until(() => a.page.eval(`__floors.plan?.machine === null && __office.people.heads().length === ${here}`), 6000, "back"); await wait(700);
  await a.page.eval("import('./fakeworld.js').then((m) => __setFakeWorld(m.withWalkIn(__fakeWorld)))"); await until(() => a.page.eval(`__office.people.heads().length === ${here + 1}`), 6000, "the newcomer"); assert.equal(await a.page.eval("Object.keys(__floors.plan.seats).length >= " + (here + 1)), true);
});
test("more spaces than one floor holds: pages turn", async (t) => {
  const a = await start(t, ["--world", "sizes:4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4"]), pages = await a.page.eval("[__floors.plan.page, __floors.plan.pages]"); assert.ok(pages[1] > 1, pages.join()); const first = await a.page.eval("Object.keys(__floors.plan.zones)");
  await a.page.eval("__floors.core.turnPage(); 0"); await until(() => a.page.eval("__floors.plan.page === 1"), 4000, "page two"); const second = await a.page.eval("Object.keys(__floors.plan.zones)"); assert.ok(second.length && second.every((z) => !first.includes(z)));
});
for (const theme of ["ship", "corridor"]) test(`${theme}: a click on somebody's working buddies says whose, only when there is a list of them`, async (t) => {
  const a = await start(t, ["--theme", theme], { files: { "seen.js": "const add = THREE.Scene.prototype.add; THREE.Scene.prototype.add = function (...l) { for (const o of l) if (o?.name === 'buddies') globalThis.__buddies = o; return add.apply(this, l); };" }, first: 'import "./seen.js";' }), who = await a.page.eval("__office.people.heads()[0].address"), give = (list) => a.page.eval(`__setFakeWorld({ ...__fakeWorld, people: __fakeWorld.people.map((p) => p.address === ${JSON.stringify(who)} ? { ...p, state: "working", buddies: { working: 1, failed: 0, list: ${JSON.stringify(list)} } } : p) }); 0`);
  await a.page.eval("window.__b = []; addEventListener('buddies-click', (e) => __b.push(e.detail)); 0"); await give([{ id: "w1", name: "hush", state: "working" }]); await wait(1800);
  // where it is: the cylinder's place, or the plate a theme without buddies of its own gets
  const in3d = "(() => { let at = null; (globalThis.__buddies ?? __office.scene.getObjectByName('buddies')).traverse((o) => { if (o.name === 'buddy') at = [12, 13, 14].map((k) => o.instanceMatrix.array[k]); else if (o.isSprite) at = o.position.toArray(); }); return at; })()";
  const at = await (theme === "ship" ? a.page : await a.frame()).eval(in3d), [x, y] = await onScreen(a, ...at); await mouse(a, "mouseMoved", x, y, 0); await wait(200); await press(a.page, x, y); await wait(200);
  const heard = await a.page.eval("__b"); assert.equal(heard.length, 1); assert.equal(heard[0].address, who); assert.ok(Math.abs(heard[0].x - x) < 2 && Math.abs(heard[0].y - y) < 2); assert.deepEqual(Object.keys(heard[0]).sort(), ["address", "x", "y"]);
  await give(undefined); await wait(300); await press(a.page, x, y); await wait(200); assert.equal((await a.page.eval("__b")).length, 1, "without a list: as if it were not there");
});
