// The real app under Chromium's debugging port: read and act in the office's page and in an imported theme's frame. Always a fake world and a config
// folder of its own, so nothing here meets a real office.
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ThemeLibrary } from "../theme-library.js";

const APP = fileURLToPath(new URL("..", import.meta.url)), EXAMPLE = fileURLToPath(new URL("../../examples/themes/corridor", import.meta.url));
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(f, ms = 15000, what = "it") { const end = Date.now() + ms; for (;;) { const v = await f().catch(() => null); if (v) return v; if (Date.now() > end) throw new Error(`waited ${ms} ms for ${what}`); await wait(100); } }

/** A config folder with one imported theme, agreed to: the example, with these files put over it. first: put before index.js. */
export async function configWith({ files = {}, first = "" } = {}) {
  const config = mkdtempSync(join(tmpdir(), "shinazabu-window-")), dir = join(config, "themes", "corridor"); mkdirSync(join(config, "themes")); cpSync(EXAMPLE, dir, { recursive: true });
  for (const [f, body] of Object.entries(files)) writeFileSync(join(dir, f), body);
  if (first) writeFileSync(join(dir, "index.js"), `${first}\n${readFileSync(join(dir, "index.js"), "utf8")}`);
  const lib = new ThemeLibrary({ dir: join(config, "themes"), stateFile: join(config, "imported-themes.json"), ask: async () => "use" }), r = await lib.pick("corridor"); if (r !== "use") throw new Error(JSON.stringify(r));
  return { config, state: () => JSON.parse(readFileSync(join(config, "imported-themes.json"), "utf8")), remove: () => rmSync(config, { recursive: true, force: true }) };
}
async function session(url) {
  const ws = new WebSocket(url), waiting = new Map(); let n = 0; await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data), w = waiting.get(m.id); if (w) { waiting.delete(m.id); if (m.error) w[1](new Error(m.error.message)); else w[0](m.result); } };
  const send = (method, params = {}) => new Promise((ok, no) => { const id = ++n; waiting.set(id, [ok, no]); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (waiting.delete(id)) no(new Error(`${method}: no answer`)); }, 3000); });
  return { send, close: () => ws.close(), async eval(expression) { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; } };
}
/**
 * → { page, frame(), log(), stop() }. SHINAZABU_PACKED: the program of a packed app, opened instead of the working copy. hc: a stand-in for herdr's
 * program (SHINAZABU_ARGS: more switches, such as software 3D on a machine without a GPU); then the app runs its own backend over it instead of a fake world (args must have --shot, or live the variables of an acting office with a home of its own: only that keeps it apart from a real office).
 */
export async function open(config, args = [], { hc = null, live = null } = {}) {
  if (hc && !live && !args.includes("--shot")) throw new Error("hc: only with --shot"); const packed = process.env.SHINAZABU_PACKED;
  const electron = packed || createRequire(join(APP, "package.json"))("electron"), theme = args.includes("--theme") ? [] : ["--theme", "corridor"], world = hc || args.includes("--world") ? [] : ["--world", "demo"];
  const c = spawn(electron, ["--remote-debugging-port=0", "--disable-backgrounding-occluded-windows", ...(packed ? [] : [APP]), ...(process.env.SHINAZABU_ARGS?.split(" ") ?? []), ...world, "--time", "11:00", ...theme, ...args], { env: { ...process.env, SHINAZABU_CONFIG_DIR: config, ...(hc ? { SHINAZABU_HC: hc, SHINAZABU_NO_NET: "1" } : {}), ...(live ? { ...live, SHINAZABU_APART: "1" } : {}) }, stdio: ["ignore", "pipe", "pipe"] }); let log = "", port = null;
  for (const s of [c.stdout, c.stderr]) s.on("data", (d) => { log += d; port ??= /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(log)?.[1] ?? null; });
  const gone = new Promise((r) => c.on("close", r)), stop = async () => { c.kill("SIGTERM"); const t = setTimeout(() => c.kill("SIGKILL"), 4000); await gone; clearTimeout(t); };
  try {
    await until(async () => port, 15000, "the app"); const targets = async () => (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const find = (test) => until(async () => (await targets()).find(test), 15000, "a page"); const page = await session((await find((t) => t.type === "page" && t.url.endsWith("index.html"))).webSocketDebuggerUrl);
    await until(() => page.send("Emulation.setFocusEmulationEnabled", { enabled: true }), 12000, "the page");   // the window counts as the one in front: keys and focus() behave as for a person at it
    return { page, frame: async () => session((await find((t) => t.url.startsWith("shinazabu-scene:"))).webSocketDebuggerUrl), targets, log: () => log, stop, gone, pid: c.pid };
  } catch (e) { await stop(); throw new Error(`${e.message}\n${log.slice(-1500)}`); }
}
/** Real mouse and key events, as the system would send them. */
export const press = async (page, x, y) => { for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 }); };
export const type = async (page, text, gap = 25) => { for (const ch of text) { await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: ch, text: ch, code: `Key${ch.toUpperCase()}` }); await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: ch, code: `Key${ch.toUpperCase()}` }); await wait(gap); } };
