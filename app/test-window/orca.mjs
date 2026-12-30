// The source changed in Settings, in a real window with an acting backend: herdr's people give way to Orca's bots and come back, without a new
// window. Both are stand-ins (backend/test/fake-hc.js, fake-orca.js), and everything has folders of its own.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeOrca } from "../../backend/test/fake-orca.js";
import { open, until, wait } from "./cdp.mjs";

const FAKE = fileURLToPath(new URL("../../backend/test/fake-hc.js", import.meta.url)), GROUP = "bot-group-member-1";

test("Settings: from herdr to Orca and back", { timeout: 100_000 }, async (t) => {
  const home = mkdtempSync(join(realpathSync("/tmp"), "so-")), config = join(home, "config"), hc = join(home, "hc"), core = join(home, "core.json"), shots = process.env.SHOTS;
  mkdirSync(config); writeFileSync(join(config, "config.json"), JSON.stringify({ onboarded: true, language: "en", notifications: false, sound: false, realWeather: false, city: "x" }));
  writeFileSync(core, JSON.stringify({ version: 1, machines: [], docs: {}, doc: { spaces: [{ id: "sp1", name: "herdr-space", folder: "/w", tabs: [{ id: "tb1", name: "", root: { type: "row", id: "tb1", children: [], sizes: [] } }] }] },
    terminals: [{ address: "c1", state: "live", labels: { "herdr.space": "sp1", "herdr.tab": "tb1" }, status: { app: "claude-code", state: "working" }, status_ms: 1000, turn: 1, created_ms: 500, parent: null }] }));
  writeFileSync(hc, `#!/bin/sh\nexec '${process.execPath}' '${FAKE}' 'office:${core}'\n`, { mode: 0o755 });
  const chat = (id, title, at, more = {}) => ({ id, title, lastActivityAt: at, ...more }), said = (role, text) => ({ kind: "message", role, text });
  const orca = makeOrca(home, { running: true, bots: [{ id: "ada", name: "Ada", agent: "claude" }, { id: "bo", name: "Bo", agent: "codex" }], projects: [{ id: "p", displayName: "Shop", sourceRepoIds: ["r1"] }], repos: [{ id: "r1" }],
    inner: { "bots.list": { bots: [{ id: "ada", projectId: "p" }] }, "bots.groups.list": { groups: [{ id: "g1", name: "Launch", revision: 1, members: [{ botId: "ada", sessionId: GROUP }] }] } },
    agents: [{ orcaSessionId: GROUP, state: "working", updatedAt: 9 }], chats: { ada: [chat("ha", "Home", 5, { home: true }), chat(GROUP, "Launch", 9)], bo: [chat("hb", "Home", 5, { home: true })] },
    reads: { ha: [said("user", "hello"), said("assistant", "from the main chat")], [GROUP]: [said("user", "go"), said("assistant", "from the group"), said("user", "and on")] } });
  const a = await open(config, ["--theme", "azabu"], { hc, live: { HOME: home, CLAUDE_CONFIG_DIR: "", AGENT_REMOTE_DIR: join(home, "hub"), SHINAZABU_ORCA: orca.bin } });
  t.after(async () => { await a.stop(); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
  const js = (x) => a.page.eval(x), people = () => js("(__store.state?.people ?? []).map((p) => p.address).sort().join()");
  const press = (text, inside) => js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(`${inside} button`)})].find((x) => x.offsetParent && !x.disabled && x.textContent.trim().startsWith(${JSON.stringify(text)})); b?.click(); return !!b; })()`);
  const picture = async (name) => { if (shots) writeFileSync(join(shots, `${name}.png`), Buffer.from((await a.page.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };

  await until(async () => (await people()) === "c1", 20000, "herdr's person"); await js("window.__same = 1");
  assert.equal(orca.calls().length, 0, "with herdr nothing asks Orca");
  const choose = async (label) => {
    await until(() => js("__ui.settings.isOpen || (__ui.dock.setBtn.click(), false)"), 5000, "Settings");
    await until(() => press(label, ".source-settings"), 8000, label);
    assert.ok(await js(`document.querySelector(".source-settings").textContent.includes("Not switched yet")`), "said first"); await picture(`orca-wait-${label}`);
    await until(() => press("Switch to", ".source-wait"), 3000, "Switch");
  };
  await js(`window.__walk = 0; window.__dark = 0; setInterval(() => { for (const r of __office.people.records.values()) if (r.leaving) window.__walk++; if (document.getElementById("floorfade").classList.contains("on")) window.__dark++; }, 30); 1`);
  await choose("Orca");
  await until(async () => (await people()) === "ada,bo", 20000, "the bots");
  assert.equal(await js("window.__same"), 1, "the same window"); assert.equal(JSON.parse(readFileSync(join(config, "config.json"), "utf8")).source, "orca");
  await until(() => js("['ada', 'bo'].every((x) => __office.people.heads().some((h) => h.address === x))"), 10000, "two paper people"); await picture("orca-settings");
  await js("__ui.settings.close()");

  await js('void __ui.focusPerson("ada")');
  const shown = (text) => until(() => js(`document.querySelector('.convo[data-address="ada"] .convo-posts')?.textContent.includes(${JSON.stringify(text)})`), 6000, text);
  await shown("from the group"); await picture("orca-drawer");
  await until(() => press("Main chat", '.convo[data-address="ada"]'), 3000, "the main chat"); await shown("from the main chat");
  await js(`(() => { const i = document.querySelector('.convo[data-address="ada"] .convo-text'); i.value = "--now as text"; i.dispatchEvent(new Event("input")); })()`); await press("Send", '.convo[data-address="ada"]');
  const sent = await until(async () => orca.calls().find((c) => c[0] === "agent" && c[1] === "send"), 6000, "the message");
  assert.ok(sent.some((x) => x.includes("--now as text")) && sent.some((x) => x.includes("ha")), JSON.stringify(sent));

  // groups and projects are changed from the office: first the link, then from the ring on a group's sign
  const slice = (key) => until(() => js(`(() => { const s = __ui.radial.slices.find((x) => x.key === ${JSON.stringify(key)} && !x.disabled); if (!s) return false; s.path.dispatchEvent(new MouseEvent("click", { bubbles: true })); return true; })()`), 6000, key);
  const sign = () => js('window.dispatchEvent(new CustomEvent("group-click", { detail: { group: "g1", x: 600, y: 400 } }))'), members = () => js("(__store.state.groups ?? []).map((g) => g.name + ':' + g.members.join('+')).join()");
  await until(async () => (await members()) === "Launch:ada", 8000, "the group"); await sign(); await slice("join");
  await until(() => js("document.activeElement === document.querySelector('.link-form input')"), 4000, "asked for the link"); await picture("orca-link");
  await js(`(() => { const i = document.querySelector('.link-form input'); i.value = "orca://pair?code=s3cret@127.0.0.1:6768"; })()`); assert.ok(await press("Connect", ".link-form"));
  await until(() => js("__store.state.source.link === 'ok'"), 8000, "connected"); await js("__ui.settings.close()");
  await sign(); await slice("join"); await slice("bo"); await until(async () => (await members()) === "Launch:ada+bo", 10000, "Bo joined");
  // the group chat: one message to everybody from the panel; the camera stays
  const eye = () => js("JSON.stringify(__office.camera.position.toArray().map((x) => x.toFixed(2)))"), before = await eye();
  await sign(); await slice("chat"); await until(() => js("document.activeElement === document.querySelector('.group-panel .room-text')"), 5000, "the message box");
  // who has nothing to do comes to the table while the chat is open, and goes back to the desk to work
  const place = () => js("(() => { const r = __office.people.records.get('bo'), at = (p) => Math.hypot(r.target.pos[0] - p[0], r.target.pos[1] - p[1]) < 0.05; const f = __floors.plan; return at(f.seats.bo.pos) ? 'desk' : 'table'; })()");
  await until(async () => (await place()) === "table", 4000, "Bo is called to the table"); await picture("orca-called");
  const works = (state) => orca.edit((s) => { s.agents = [...s.agents.filter((x) => x.orcaSessionId !== "hb"), { orcaSessionId: "hb", state, updatedAt: Date.now() }]; });
  // a name in the group chat: that bot's chat opens beside it, the camera stays, and Escape there leaves the group chat open
  await js("document.querySelector('.room-member[data-address=\\'bo\\']').click()"); await until(() => js(`!!document.querySelector('.convo[data-address="bo"]')?.contains(document.activeElement)`), 4000, "Bo's chat"); await wait(900); await picture("orca-beside");
  assert.equal(await eye(), before, "the camera did not move"); assert.equal(await place(), "table", "the group chat is open: Bo stays");
  await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))"); assert.equal(await js("__ui.group.isOpen"), true);
  await js(`document.querySelector('.convo[data-address="bo"] .convo-x')?.click()`); await js("document.querySelector('.group-panel .room-text').focus()");
  works("working"); await until(async () => (await place()) === "desk", 8000, "to work: at the desk");
  works("done"); await until(async () => (await place()) === "table", 8000, "done: back at the table");
  await js(`(() => { const i = document.querySelector('.group-panel .room-text'); i.value = "Hello @everyone"; i.dispatchEvent(new Event("input")); i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); })()`);
  await until(() => js("document.querySelector('.room-list').textContent.includes('Hello @everyone') && document.querySelectorAll('.room-list .room-waits').length === 2"), 12000, "said to both"); await picture("orca-room");
  assert.equal(orca.calls().filter((c) => c[1] === "bots.groups.send").length, 1); assert.equal(await eye(), before, "the camera did not move"); await js("__ui.closeForms?.()"); await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.querySelector('.group-panel .dlg-x').click()"); await wait(1500); assert.equal(await place(), "table", "closed: no hurry"); await js("document.querySelector('.convo:not([hidden]) .convo-x')?.click(); __office.setView('default')"); await wait(1500); await picture("orca-left");
  await js(`window.dispatchEvent(new CustomEvent("person-click", { detail: { address: "bo" } }))`); await until(async () => (await place()) === "desk", 4000, "a click sends Bo to the desk"); await js(`document.querySelector('.convo[data-address="bo"] .convo-x').click()`);
  await sign(); await slice("close"); await wait(1700); await slice("close"); await until(async () => (await members()) === "", 10000, "the group is closed");
  const rooms = () => js("__store.state.rooms.map((r) => r.name).join()"); assert.match(await rooms(), /Shop/);
  await js("__ui.radial.open('orca:p', 600, 400)"); await slice("close"); await wait(1700); await slice("close"); await until(async () => !/Shop/.test(await rooms()), 10000, "the project is closed"); assert.equal(await people(), "ada,bo");
  await js("__ui.dock.toggleList(true)"); await until(() => press("Reopen", ".dock-closed"), 4000, "Reopen"); await picture("orca-spaces"); await until(async () => /Shop/.test(await rooms()), 10000, "open again"); await js("__ui.dock.toggleList(false)");
  assert.equal(JSON.stringify(orca.calls()).includes("s3cret"), false);

  orca.edit((s) => { s.running = false; });
  await until(() => js("!document.querySelector('.source-line').hidden"), 15000, "the line that it is away"); assert.equal(await people(), "ada,bo", "they stay"); await picture("orca-away");
  await choose("herdr");
  await until(async () => (await people()) === "c1", 20000, "herdr's person again");
  assert.equal(await js("window.__walk"), 0, "nobody walked out"); assert.ok(await js("window.__dark") > 4, "it changed as a floor does");
  await until(() => js("document.querySelector('.source-line').hidden && !document.querySelector('.convo[data-address=\"ada\"]:not([hidden])')"), 5000, "nothing of Orca's");
  const calls = orca.calls().length; await wait(2500); assert.equal(orca.calls().length, calls, "Orca is left alone"); assert.ok(existsSync(config));
});

test("Orca does not run: only the button starts it, and it ends with the office", { timeout: 60_000 }, async (t) => {
  const home = mkdtempSync(join(realpathSync("/tmp"), "so-")), config = join(home, "config"), shots = process.env.SHOTS; mkdirSync(config);
  writeFileSync(join(config, "config.json"), JSON.stringify({ onboarded: true, language: "zh", notifications: false, sound: false, realWeather: false, city: "x", source: "orca" }));
  const orca = makeOrca(home, { running: false, serve: { after: 500 }, bots: [{ id: "ada", name: "Ada", agent: "claude" }], chats: { ada: [{ id: "ha", title: "Home", lastActivityAt: 5, home: true }] }, agents: [], projects: [] });
  const a = await open(config, ["--theme", "azabu"], { hc: join(home, "no-hc"), live: { HOME: home, CLAUDE_CONFIG_DIR: "", AGENT_REMOTE_DIR: join(home, "hub"), SHINAZABU_ORCA: orca.bin } }); let stopped = false;
  t.after(async () => { if (!stopped) await a.stop(); const pid = orca.servePid(); try { if (pid) process.kill(pid, "SIGKILL"); } catch { /* gone */ } rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
  const js = (x) => a.page.eval(x);
  await until(() => js("!!document.querySelector('.source-card button')?.getClientRects().length"), 20000, "the card");
  if (shots) writeFileSync(join(shots, "orca-stopped.png"), Buffer.from((await a.page.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  assert.equal(orca.calls().some((c) => c[0] === "serve"), false);
  await js("document.querySelector('.source-card button').click()");
  await until(() => js("(__store.state?.people ?? []).length === 1"), 15000, "the bot"); assert.equal(await js("!!document.querySelector('.source-card')?.getClientRects().length"), false);
  const pid = orca.servePid(); process.kill(pid, 0); stopped = true; await a.stop();
  await until(async () => { try { process.kill(pid, 0); return false; } catch { return true; } }, 5000, "its end");
});
