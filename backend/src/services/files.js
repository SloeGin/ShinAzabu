// @ts-check
// Files dropped on a conversation (as Herdr does for a terminal): an agent on this computer gets the paths as they are;
// one on another machine gets each local file copied beside its terminal first, then the remote paths.
// Folders can't go to another machine. Every path must be an absolute local path; at most MAX_FILES per drop.
import fs from "node:fs";
import path from "node:path";
import { t } from "../i18n.js";

export const MAX_FILES = 20;

export class Files {
  /** world: for the address check; stat injectable (tests).
   *  @param {{ terminals: import("../contracts/terminals.d.ts").Terminals, world: import("../model/world.js").World, stat?: (p: string) => { isDirectory(): boolean } }} deps */
  constructor({ terminals, world, stat = (p) => fs.statSync(p) }) { this.terminals = terminals; this.world = world; this.stat = stat; }
  async put(/** @type {any} */ { address, paths } = {}) {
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
      try { out.push(await this.terminals.putFile(address, p)); } catch (/** @type {any} */ e) { throw new Error(t("没传过去 {name}：{why}", { name: path.basename(p), why: e.message })); }
    }
    return { paths: out, copied: true };
  }
}
