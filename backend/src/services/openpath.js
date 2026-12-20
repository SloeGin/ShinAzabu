// open_path: a Cmd / Ctrl click on a path in a drawer opens it with the system's default app (open on the Mac,
// xdg-open elsewhere). A relative path is taken from the space's folder (base). The path comes from agent or terminal
// text, so it is checked first: on this machine, existing, and not something that runs when opened (an app bundle, an
// installer, a script, an executable file).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { t } from "../i18n.js";

// opened by the system, these run code instead of showing a document
const RUNS = /\.(app|command|tool|terminal|workflow|action|pkg|mpkg|scpt|scptd|applescript|jar|desktop|appimage|run|sh|bash|zsh|csh|fish|py|rb|pl)$/i;

/** The checked absolute path to open, or throws a message for the person. */
export async function openablePath(raw, { base = null, home = os.homedir(), stat = (p) => fs.promises.stat(p) } = {}) {
  let p = String(raw ?? "");
  if (p.startsWith("~/")) p = path.join(home, p.slice(2));
  else if (!path.isAbsolute(p) && typeof base === "string" && path.isAbsolute(base)) p = path.join(base, p);
  if (!p || !path.isAbsolute(p) || p.includes("\0") || p.length > 4096) throw new Error(t("相对路径要在空间的目录下才能打开"));
  p = path.normalize(p);
  const st = await stat(p).catch(() => null);
  if (!st) throw new Error(t("找不到 {path}", { path: p }));
  if (RUNS.test(p.replace(/\/+$/, ""))) throw new Error(t("不会打开可执行的文件：{path}", { path: p }));
  if (st.isFile() && (st.mode & 0o111)) throw new Error(t("不会打开可执行的文件：{path}", { path: p }));
  if (!st.isFile() && !st.isDirectory()) throw new Error(t("只能打开文件或目录"));
  return p;
}
