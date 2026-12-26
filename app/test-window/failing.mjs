// Imported themes that fail in the real app: the office comes back in its own theme by itself, and the next start does not try again.
import test from "node:test";
import assert from "node:assert/strict";
import { configWith, open, until } from "./cdp.mjs";

const CASES = {
  "throws while it is made": ['throw new Error("not today");', /not today/], "never ends while it loads": ["for (;;);", /10 seconds/],
  "hangs later": ["setTimeout(() => { for (;;); }, 3000);", /answering/], "runs its process out of memory": ["setTimeout(() => { const a = []; for (;;) a.push(new Array(1e6).fill(a.length)); }, 2500);", /answering/],
  "throws later": ['setTimeout(() => { throw new Error("late"); }, 2500);', /late/],
};
for (const [name, [first, why]] of Object.entries(CASES)) test(`a theme that ${name}`, async (t) => {
  const c = await configWith({ files: { "evil.js": first }, first: 'import "./evil.js";' }), own = (a) => until(() => a.page.eval("!!window.__ui && !document.querySelector('#office iframe') && __office.people.heads().length > 0"), 24000, "the office's own theme");
  let a = await open(c.config); t.after(async () => { await a.stop(); c.remove(); }); // its frame, or the reason written down: one that throws at once is gone before anybody can look
  await until(async () => !!c.state().off?.corridor || await a.page.eval("!!document.querySelector('#office iframe')"), 15000, "the theme's frame");
  await own(a); assert.match(c.state().off.corridor, why); await a.stop(); a = await open(c.config); await own(a); assert.match(c.state().off.corridor, why);
});
test("a theme that holds the office up with few, heavy messages goes, and the next start is without it", async (t) => {
  const heavy = `const send = MessagePort.prototype.postMessage; let port = null; MessagePort.prototype.postMessage = function (m) { port ??= this; return send.call(this, m); };
    setTimeout(() => { const big = Array.from({ length: 60000 }, (_, i) => ({ i, s: "x" + i })); setInterval(() => port && send.call(port, { k: "nonsense", big }), 12); }, 2500);`;
  const c = await configWith({ files: { "evil.js": heavy }, first: 'import "./evil.js";' }), own = (a) => until(() => a.page.eval("!!window.__ui && !document.querySelector('#office iframe') && __office.people.heads().length > 0"), 24000, "the office's own theme");
  let a = await open(c.config); t.after(async () => { await a.stop(); c.remove(); }); await own(a); assert.match(c.state().off.corridor, /time|messages|answering/); await a.stop(); a = await open(c.config); await own(a);
});
test("without 3D the office still opens its lists and says what is wrong", async (t) => {
  const c = await configWith({}), a = await open(c.config, ["--theme", "azabu", "--disable-gpu", "--disable-software-rasterizer"]); t.after(async () => { await a.stop(); c.remove(); });
  await until(() => a.page.eval("!!window.__ui"), 12000, "the office's lists"); assert.equal(await a.page.eval("!!window.__office"), false, "there is no 3D here"); assert.equal(await a.page.eval("document.getElementById('debug').hidden"), false);
});
