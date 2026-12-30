#!/usr/bin/env node
// A theme folder in the real office, on made-up spaces and people: a set of pictures and a page that shows them together.
//
//     node tools/theme-kit/preview.mjs <theme folder> [out folder]     (default: <theme folder>-preview, beside it)
//     → <out>/*.png, <out>/sheet.html; exit 0, or 1 with the theme's error
//
// Needs a display. Windows open for a few seconds each, three at a time. Nothing here reaches a real office: the app takes a theme
// folder only together with a fake world.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { FEATURES } from "../../app/renderer/theme-supports.js";
import { checkTheme } from "./check.mjs";

const app = fileURLToPath(new URL("../../app/", import.meta.url)), BLANK_BYTES = 30_000, AT_ONCE = 3;
const SIX = "sizes:4,2,3,1,2,2", AT = ["--time", "11:00"];

/** The pictures. hours: { preset: "HH:MM" }, the times of day the theme has beside 11:00; supports: its optional parts. */
export function previewRuns(hours = {}, supports = FEATURES) {
  const run = (name, world, ...args) => ({ name, args: ["--world", world, ...(args.includes("--time") ? [] : AT), ...args] });
  return [
    run("1-space", "sizes:2"), { ...run("6-spaces", SIX), later: "moving" }, run("desk", SIX, "--focus", "desk"), run("20-spaces", `sizes:${Array.from({ length: 20 }, (_, i) => 1 + (i * 5) % 4)}`), run("8-among-2", "sizes:2,8,2,2,2"),
    ...Object.entries(hours).map(([preset, time]) => run(`time-${preset}`, SIX, "--time", time)),
    run("rain", SIX, "--real-weather", "rain"), run("snow", SIX, "--real-weather", "snow"), run("fog", SIX, "--real-weather", "fog:medium"),
    ...(supports.includes("groups") ? [run("groups", "bots:3,8,12")] : []),
    // --world bots: the numbers change every 3 s, so the last two are taken just after some were done; the whole office, as they may rise
    ...(supports.includes("buddies") ? [run("buddies", "bots", "--focus", "b-lead"), run("buddies-failed", "bots", "--focus", "b-research"), { ...run("buddies-office", "bots"), later: "leaving" }] : []),
    run("idle", "sizes:6,6,6,6,4", "--idle", "spots"),
    run("mod-near", SIX, "--mod-dir", join(app, "../examples/mods/hello-fax"), "--mod-unread", "3", "--focus", "plot:near"),
    run("mod-meeting", SIX, "--mod-dir", join(app, "../examples/mods/hello-fax"), "--mod-slot", "meeting", "--focus", "plot:meeting"),
  ];
}
/** Hours at which the look differs from 11:00: { preset: "HH:MM" }, each in the middle of its time. */
export function hoursOf(look) {
  const at = {}, first = look.choose({ minutes: 11 * 60, real: null, forced: null }).name;
  for (let m = 0; m < 24 * 60; m += 30) { const { name } = look.choose({ minutes: (m + 12 * 60) % (24 * 60), real: null, forced: null }); if (name !== first) (at[name] ??= []).push((m + 12 * 60) % (24 * 60)); }
  return Object.fromEntries(Object.entries(at).map(([k, v]) => { const m = v[v.length >> 1]; return [k, `${String(m / 60 | 0).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`]; }));
}
/** What the page said about the theme: null = nothing yet, else { ok } or { error }. */
export const verdict = (log) => { const bad = /THEME FAILED (.*)/.exec(log); return bad ? { error: bad[1] } : /THEME READY/.test(log) ? { ok: true } : null; };

const electron = () => createRequire(join(app, "package.json"))("electron");
function shoot(dir, file, args, extra = []) {
  return new Promise((ok, no) => {
    const c = spawn(electron(), [app, "--theme-dir", dir, ...args, "--shot", file, "--after", "4500", ...extra], { stdio: ["ignore", "ignore", "pipe"] }); let log = "";
    c.stderr.on("data", (d) => { log += d; }); const t = setTimeout(() => c.kill("SIGKILL"), 60_000);
    c.on("error", no); c.on("close", (code) => { clearTimeout(t); const v = verdict(log); if (code === 0 && v?.ok) ok(); else no(new Error(v?.error ?? (log.trim().split("\n").at(-1) || `the app ended with ${code}`))); });
  });
}
/** → { files: [{ name, file }] }; throws with the theme's error. */
export async function preview(dir, out = `${resolve(dir)}-preview`, { log = () => {}, timeout } = {}) {
  const at = resolve(dir), checked = await checkTheme(at, { timeout });
  if (checked.lines.some((l) => /^✖ (index\.js makes|loading index\.js|theme\.json|[^\n]*:\d+: )/.test(l)) || checked.lines[0].startsWith("✖")) throw new Error(`check refused it:\n${checked.lines.filter((l) => l.startsWith("✖")).join("\n")}`);
  await rm(join(out, "sheet.html"), { force: true }); await mkdir(out, { recursive: true });
  const runs = previewRuns(...await themeFacts(at)), files = [];
  const one = async (r) => {
    const file = join(out, `${r.name}.png`), later = r.later ? file.replace(/\.png$/, "-later.png") : null;
    for (let i = 0; ; i++) {
      await shoot(at, file, r.args, later ? ["--then", "1000"] : []);
      if ((await stat(file)).size >= BLANK_BYTES) break;
      if (i === 2) throw new Error(`${r.name}: the picture stays blank`);
    }
    files.push({ name: r.name, file }); if (later) files.push({ name: `${r.name}, a second later`, file: later }); log(r.name);
  };
  const queue = [...runs]; let failed = null;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (queue.length && !failed) { const r = queue.shift(); await one(r).catch((e) => { failed ??= new Error(`${r.name}: ${e.message}`); }); } }));
  if (failed) throw failed;
  const order = runs.flatMap((r) => [r.name, `${r.name}, a second later`]); files.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  await writeFile(join(out, "sheet.html"), `<!doctype html><meta charset="utf-8"><title>Theme preview</title><style>body{margin:16px;background:#1b1b1f;color:#eee;font:14px system-ui;display:grid;grid-template-columns:repeat(auto-fill,minmax(560px,1fr));gap:16px}figure{margin:0}img{width:100%;display:block}</style>${files.map((f) => `<figure><img src="${encodeURIComponent(f.file.split(/[\\/]/).at(-1))}"><figcaption>${f.name}</figcaption></figure>`).join("")}`);
  return { files, sheet: join(out, "sheet.html"), check: checked };
}
/** The theme's times of day and its optional parts, asked in a process that may only read (as in check.mjs). */
async function themeFacts(dir) {
  const real = realpathSync(dir), repo = realpathSync(fileURLToPath(new URL("../../", import.meta.url)));
  const c = spawn(process.execPath, ["--permission", `--allow-fs-read=${repo}`, `--allow-fs-read=${real}`, "--no-warnings", fileURLToPath(new URL("./run-hours.mjs", import.meta.url)), real], { stdio: ["ignore", "pipe", "ignore"], timeout: 20_000 }); let s = "";
  c.stdout.on("data", (d) => { s += d; }); await new Promise((r) => c.on("close", r));
  try { const f = JSON.parse(/@theme (.*)/.exec(s)[1]); return [f.hours, f.supports]; } catch { return [{}, []]; }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [dir, out] = process.argv.slice(2);
  if (!dir) { console.error("usage: node tools/theme-kit/preview.mjs <theme folder> [out folder]"); process.exit(2); }
  try {
    const r = await preview(dir, out, { log: (n) => console.log(`✔ ${n}`) });
    if (!r.check.ok) console.log(`\ncheck.mjs still says:\n${r.check.lines.filter((l) => l.startsWith("✖")).join("\n")}`);
    console.log(`\n${pathToFileURL(r.sheet).href}\nLook at every picture.`);
  } catch (e) { console.error(e.message); process.exit(1); }
}
