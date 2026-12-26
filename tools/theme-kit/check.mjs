#!/usr/bin/env node
// Everything the office asks of a theme, on a theme folder:
//
//     node tools/theme-kit/check.mjs <theme folder>
//     → one line per rule; exit 0 when all are kept, 1 when not, 2 for wrong use
//
// The theme's code runs in a process of its own that may only read (Node's permission model) and is stopped after a minute.
import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readPackage, adviceOn } from "../../app/theme-package.js";

const repo = fileURLToPath(new URL("../../", import.meta.url)), runner = fileURLToPath(new URL("./run-rules.mjs", import.meta.url));
export const NOTE = "These checks are about quality. They do not show that a theme is safe to run.";

/** → { ok, lines } */
export async function checkTheme(dir, { timeout = 60_000 } = {}) {
  const p = await readPackage(dir);
  if (!p.ok) return { ok: false, lines: p.reasons.map((r) => `✖ ${r}`) };
  const real = realpathSync(resolve(dir)), lines = ["✔ the folder"]; let ok = true, now = "loading index.js", done = false, err = "";
  const allow = [repo, realpathSync(repo), real].map((x) => `--allow-fs-read=${x}`);
  const c = spawn(process.execPath, ["--permission", ...allow, "--no-warnings", runner, real], { stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH } });
  let buf = "";
  c.stdout.on("data", (d) => {
    buf += d;
    for (let nl; (nl = buf.indexOf("\n")) >= 0; buf = buf.slice(nl + 1)) {
      if (!buf.startsWith("@rule ")) continue;
      let m; try { m = JSON.parse(buf.slice(6, nl)); } catch { continue; }
      if (m.now) now = m.now;
      if (m.rule) { lines.push(m.error ? `✖ ${m.rule}\n    ${m.error}` : `✔ ${m.rule}`); if (m.error) ok = false; }
      if (m.done) done = true;
    }
  });
  c.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
  let late = false; const t = setTimeout(() => { late = true; c.kill("SIGKILL"); }, timeout);
  await new Promise((r) => { c.on("close", r); c.on("error", (e) => { err = e.message; r(); }); }); clearTimeout(t);
  if (late) lines.push(`✖ ${now}\n    still running after ${Math.round(timeout / 1000)} s: something does not end`);
  else if (!done) lines.push(`✖ ${now}\n    ${err.trim().split("\n").slice(0, 6).join("\n    ") || "the process ended"}`);
  for (const a of adviceOn(p.files)) lines.push(`• ${a.file}:${a.line}: ${a.what} (not refused; people will ask why a theme needs it)`);
  return { ok: ok && done && !late, lines };
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  if (process.argv.length !== 3) { console.error("usage: node tools/theme-kit/check.mjs <theme folder>"); process.exit(2); }
  const { ok, lines } = await checkTheme(process.argv[2]);
  console.log(`${lines.join("\n")}\n\n${ok ? "All rules are kept. Now look at it: preview.mjs." : "Not yet."}\n${NOTE}`);
  process.exit(ok ? 0 : 1);
}
