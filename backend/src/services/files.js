// Files dropped on a conversation (as Herdr does for a terminal): an agent on this computer gets the paths as they are;
// one on another machine gets each local file copied beside its terminal first (`hc put`), then the remote paths.
// Folders can't go to another machine. Every path must be an absolute local path; at most MAX_FILES per drop.
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { t } from "../i18n.js";

export const MAX_FILES = 20;
export const PUT_TIMEOUT_MS = 120000;

const defaultRun = (cmd, args, { timeout }) => new Promise((resolve) => {
  const child = execFile(cmd, args, { timeout, maxBuffer: 1 << 20 }, (err, stdout, stderr) =>
    resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") }));
  child.stdin?.end();
});
/** Where `hc put` says the file landed: JSON {path|dest|file} or the last non-empty output line. */
export function landedPath(stdout) {
  const t = String(stdout ?? "").trim();
  try { const o = JSON.parse(t); const p = o?.path ?? o?.dest ?? o?.file ?? o?.landed; if (typeof p === "string" && p) return p; } catch { /* plain text */ }
  return t.split("\n").map((l) => l.trim()).filter(Boolean).pop() ?? "";
}

export class Files {
  /** hc: the hc binary; world: for the address check; run / stat injectable (tests). */
  constructor({ hc, world, run = defaultRun, stat = (p) => fs.statSync(p) }) { Object.assign(this, { hc, world, run, stat }); }
  async put({ address, paths } = {}) {
    if (typeof address !== "string" || !this.world.terminals.has(address)) throw new Error(t("未知终端 {address}", { address }));
    const list = Array.isArray(paths) ? paths : [];
    if (!list.length) throw new Error(t("没有文件"));
    if (list.length > MAX_FILES) throw new Error(t("一次最多 {max} 个文件", { max: MAX_FILES }));
    for (const p of list) if (typeof p !== "string" || !path.isAbsolute(p) || /[\0\n\r]/.test(p)) throw new Error(t("不是本机的文件路径：{p}", { p }));
    const remote = address.includes("/");
    if (!remote) return { paths: list, copied: false };
    const out = [];
    for (const p of list) {
      let st; try { st = this.stat(p); } catch { throw new Error(t("找不到 {p}", { p })); }
      if (st.isDirectory()) throw new Error(t("文件夹不能拖到另一台机器上：{name}", { name: path.basename(p) }));
      const r = await this.run(this.hc, ["put", "--json", address, p], { timeout: PUT_TIMEOUT_MS });
      const landed = r.code === 0 ? landedPath(r.stdout) : "";
      if (!landed) throw new Error(t("没传过去 {name}：{why}", { name: path.basename(p), why: (r.stderr || r.stdout).trim().split("\n").pop() ?? "" }));
      out.push(landed);
    }
    return { paths: out, copied: true };
  }
}
