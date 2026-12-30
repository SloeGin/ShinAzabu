// The script a hired Codex starts through, with a stand-in codex: its private server says whose terminal it is.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/services/codex-pane.sh");
const until = async (what, fn) => { for (const end = Date.now() + 8000; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) { const v = fn(); if (v) return v; } throw new Error(`no ${what}`); };

test("a pane's folder names its terminal, and goes with it", async (t) => {
  const home = fs.mkdtempSync(path.join(fs.realpathSync(process.platform === "darwin" ? "/tmp" : os.tmpdir()), "pane-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const bin = path.join(home, "bin"), root = path.join(home, ".cache/agent-remote/codex"); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "codex"), `#!/bin/sh
[ "$1" = app-server ] && exec "${process.execPath}" -e 'require("net").createServer().listen(process.argv[1].slice(7))' "$5"
exec sleep 30
`, { mode: 0o755 });
  const c = spawn("sh", ["-c", fs.readFileSync(SCRIPT, "utf8"), "shinazabu-codex-pane"], { env: { PATH: `${bin}:${process.env.PATH}`, HOME: home, HC_TERMINAL_ID: "t-42" }, stdio: "ignore" });
  t.after(() => c.kill("SIGKILL"));
  const panes = () => { try { return fs.readdirSync(root); } catch { return []; } };
  const socket = await until("socket", () => panes().map((p) => path.join(root, p, "control.sock")).find((f) => fs.existsSync(f)));
  const file = path.join(path.dirname(socket), "terminal");
  assert.equal(fs.readFileSync(file, "utf8"), "t-42\n");
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  c.kill("SIGTERM");
  await until("clean folder", () => !panes().length);
});
