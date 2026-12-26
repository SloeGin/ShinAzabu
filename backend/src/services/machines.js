// @ts-check
// New floors = new machines: the ssh-config hosts one could add, and adding one (as Herdr's Add machine does).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { t } from "../i18n.js";

export const MAX_TARGET = 200;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const TARGET_RE = /^[^\s'"`$;&|<>\\]+$/;

/** Host names from ssh config text: every `Host` line's names, without patterns (* ? !), in file order, once each. */
export function parseSshHosts(text) {
  const out = [];
  for (const line of String(text ?? "").split("\n")) {
    const m = /^\s*Host\s+(.+?)\s*$/i.exec(line);
    if (!m) continue;
    for (const h of m[1].split(/\s+/)) if (h && !/[*?!]/.test(h) && !out.includes(h)) out.push(h);
  }
  return out;
}

/** Check what the person typed. → { target, name } or throws a Chinese message. */
export function checkAdd(/** @type {any} */ { target, name } = {}) {
  const tgt = String(target ?? "").trim(), n = String(name ?? "").trim();
  if (!tgt) throw new Error(t("写一个 ssh 目标：~/.ssh/config 里的 Host，或 用户@地址"));
  if (tgt.length > MAX_TARGET || !TARGET_RE.test(tgt) || tgt.startsWith("-")) throw new Error(t("ssh 目标里不能有空格、引号或 shell 符号，也不能以 - 开头"));
  if (n && !NAME_RE.test(n)) throw new Error(t("名字只能用字母、数字、点、下划线和 -（最多 40 个字符）"));
  return { target: tgt, name: n || null };
}

export class Machines {
  /** home: where ~/.ssh lives.
   *  @param {{ terminals: import("../contracts/terminals.d.ts").Terminals, home?: string, readFile?: (f: string) => string }} deps */
  constructor({ terminals, home = os.homedir(), readFile = (f) => fs.readFileSync(f, "utf8") }) {
    this.terminals = terminals; this.home = home; this.readFile = readFile;
  }
  /** ssh-config hosts that are not a machine yet (known: the world's machines' names and targets). */
  sshHosts(known = []) {
    let text = "";
    try { text = this.readFile(path.join(this.home, ".ssh", "config")); } catch { /* no ssh config */ }
    const have = new Set(known.filter(Boolean));
    return { hosts: parseSshHosts(text).filter((h) => !have.has(h)) };
  }
  async add(input) {
    const { target, name } = checkAdd(input);
    return { ok: true, name: (await this.terminals.addMachine({ target, name })).name, target };
  }
}
