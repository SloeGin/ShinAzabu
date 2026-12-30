// An ask on its whole way: the script as Claude Code runs it, the hub, the app's own acting backend over a stand-in for herdr, and a click
// in the window. Then the same with each part broken: the script must end soon and say nothing, so that Claude asks in its own dialog.
// Everything has folders of its own (home, config, hub, the app's data); with SHINAZABU_PACKED it is the packed app and what is in it.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { open, press, until, wait } from "./cdp.mjs";

const FAKE = fileURLToPath(new URL("../../backend/test/fake-hc.js", import.meta.url));
const lines = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: "utf8" }).trim().split("\n").filter(Boolean); } catch { return []; } };
const answers = (path) => new Promise((r) => { const s = net.connect(path); s.on("connect", () => { s.destroy(); r(true); }); s.on("error", () => r(false)); });

test("Claude asks, the window answers; with a part broken Claude is let go", { timeout: 110_000 }, async (t) => {
  const home = mkdtempSync(join(realpathSync("/tmp"), "sa-")), hub = join(home, "hub"), config = join(home, "config"), hc = join(home, "hc"), core = join(home, "core.json");
  const hubs = () => lines("pgrep", ["-f", `${hub}/[0-9]`]).map(Number), signal = (pids, s) => { for (const p of pids) try { process.kill(p, s); } catch { /* gone */ } };
  mkdirSync(config); mkdirSync(join(home, ".claude"));
  writeFileSync(join(config, "config.json"), JSON.stringify({ onboarded: true, language: "en", notifications: false, sound: false, realWeather: false }));
  writeFileSync(core, JSON.stringify({ version: 1, machines: [], docs: {}, doc: { spaces: [{ id: "sp1", name: "hub-check", folder: "/w", tabs: [{ id: "tb1", name: "", root: { type: "row", id: "tb1", children: [{ type: "block", id: "p1", content: { terminal: "c1" } }] } }] }] },
    terminals: [{ address: "c1", state: "live", labels: { "herdr.space": "sp1", "herdr.tab": "tb1" }, status: { app: "claude-code", state: "working" }, status_ms: 1000, turn: 1, created_ms: 500, parent: null, title: "Task", cwd: "/w", pid: 10, foreground: { pid: process.pid, name: "claude", cwd: "/w" } }] }));
  writeFileSync(hc, `#!/bin/sh\nexec '${process.execPath}' '${FAKE}' 'office:${core}'\n`, { mode: 0o755 });
  const a = await open(config, ["--theme", "azabu", "--open", "c1"], { hc, live: { HOME: home, CLAUDE_CONFIG_DIR: "", AGENT_REMOTE_DIR: hub } });
  t.after(async () => { signal(hubs(), "SIGCONT"); await a.stop(); signal(hubs(), "SIGTERM"); await until(async () => !hubs().length, 5000, "the hub's end").catch(() => signal(hubs(), "SIGKILL")); rmSync(home, { recursive: true, force: true }); });

  const button = (text, inside = "document") => a.page.eval(`(() => { const b = [...${inside}.querySelectorAll("button")].find((x) => x.offsetParent && !x.disabled && x.textContent.includes(${JSON.stringify(text)})); b?.click(); return !!b; })()`);
  const says = (text) => a.page.eval(`!!document.querySelector(".hub-settings")?.textContent.includes(${JSON.stringify(text)})`);
  await until(() => a.page.eval("__office.people.heads().length > 0"), 20000, "the person");
  // Without a GPU one picture takes up to a second, as long as a window has to say that it shows an ask. How it draws is tested in packed.mjs.
  if (process.env.SHINAZABU_ARGS?.includes("swiftshader")) await a.page.eval("void (__office.core.render = () => {})");
  for (const b of ["Settings", "Agent", "Turn on"]) await until(() => button(b), 5000, b);
  assert.ok(await says("PermissionRequest"), "what will be written"); assert.equal(existsSync(join(home, ".claude/settings.json")), false);
  assert.ok(await button("Write it")); await until(() => says("Turn off"), 10000, "the hook"); await until(() => says("Running"), 10000, "the hub");
  const command = JSON.parse(readFileSync(join(home, ".claude/settings.json"), "utf8")).hooks.PermissionRequest[0].hooks[0].command;
  const ask = (text) => {
    const c = spawn("/bin/sh", ["-c", command], { env: { PATH: process.env.PATH, HOME: home, AGENT_REMOTE_DIR: hub, HC_TERMINAL_ID: "c1" }, stdio: ["pipe", "pipe", "ignore"] }), t0 = Date.now();
    let out = ""; c.stdout.on("data", (d) => { out += d; });
    c.stdin.end(JSON.stringify({ hook_event_name: "PermissionRequest", session_id: "s", cwd: "/w", tool_name: "Bash", tool_input: { command: text } }));
    return new Promise((r) => c.on("close", (code) => r({ out, code, ms: Date.now() - t0 })));
  };
  const shown = (text) => until(() => a.page.eval(`document.querySelector(".ap-told")?.textContent.includes(${JSON.stringify(text)})`), 5000, `“${text}” in the window`);
  const letGo = (r, what) => { assert.deepEqual([r.out, r.code], ["", 0], what); assert.ok(r.ms < 5000, `${what}: ${r.ms} ms`); };

  const first = ask("npm run one"); await shown("npm run one"); await wait(700);
  const [x, y] = await a.page.eval(`(() => { const r = [...document.querySelectorAll(".ap-act")].find((b) => b.textContent === "Allow").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  await press(a.page, x, y);
  assert.equal(JSON.parse((await first).out).hookSpecificOutput.decision.behavior, "allow");

  // the hub hangs
  const stuck = hubs(); assert.ok(stuck.length, "the hub is a program of its own"); signal(stuck, "SIGSTOP");
  letGo(await ask("npm run two"), "the hub hangs"); signal(stuck, "SIGCONT");
  await wait(500); await until(() => says("Running"), 15000, "the hub again");
  // the window hangs before it has the ask
  a.page.eval("(() => { const end = Date.now() + 3000; while (Date.now() < end); })()").catch(() => {}); await wait(150);
  letGo(await ask("npm run three"), "the window hangs"); await wait(1500);
  // the backend dies with an ask open
  const last = ask("npm run four"); await shown("npm run four");
  const backend = lines("pgrep", ["-P", String(a.pid)]).filter((p) => lines("ps", ["-o", "command=", "-p", p]).some((l) => l.includes("backend/src/main.js"))); assert.equal(backend.length, 1);
  signal(backend.map(Number), "SIGKILL"); letGo(await last, "the backend dies");

  await a.stop();
  assert.ok(await answers(join(hub, "hub.sock")), "the hub goes on without the office");
  letGo(await ask("npm run five"), "no office");
  // its folder taken away: it ends by itself
  renameSync(hub, `${hub}-gone`); await until(async () => !hubs().length, 10000, "the hub's end"); assert.equal(existsSync(hub), false);
});
