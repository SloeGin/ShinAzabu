// New floors = new machines: the ssh-config hosts one could add, and `hc machine add` (as Herdr's Add machine does).
// The add runs with no terminal: a machine that needs a password, a new host key or herdr-core installed fails at once
// instead of waiting for an answer, and the error says what to run in the person's own terminal.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { t } from "../i18n.js";

export const ADD_TIMEOUT_MS = 90000;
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
export function checkAdd({ target, name } = {}) {
  const tgt = String(target ?? "").trim(), n = String(name ?? "").trim();
  if (!tgt) throw new Error(t("写一个 ssh 目标：~/.ssh/config 里的 Host，或 用户@地址"));
  if (tgt.length > MAX_TARGET || !TARGET_RE.test(tgt) || tgt.startsWith("-")) throw new Error(t("ssh 目标里不能有空格、引号或 shell 符号，也不能以 - 开头"));
  if (n && !NAME_RE.test(n)) throw new Error(t("名字只能用字母、数字、点、下划线和 -（最多 40 个字符）"));
  return { target: tgt, name: n || null };
}

const defaultRun = (cmd, args, { timeout }) => new Promise((resolve) => {
  const child = execFile(cmd, args, { timeout, maxBuffer: 1 << 20, env: process.env }, (err, stdout, stderr) =>
    resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? ""), timedOut: !!err?.killed }));
  child.stdin?.end();                                   // no answers: a question fails the add instead of hanging
});

export class Machines {
  /** hc: the hc binary; home: where ~/.ssh lives; run(cmd, args, { timeout }) → { code, stdout, stderr, timedOut }. */
  constructor({ hc, home = os.homedir(), run = defaultRun, readFile = (f) => fs.readFileSync(f, "utf8") } = {}) {
    Object.assign(this, { hc, home, run, readFile });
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
    const args = ["machine", "add", "--json", ...(name ? ["--name", name] : []), target];
    const r = await this.run(this.hc, args, { timeout: ADD_TIMEOUT_MS });
    if (r.code === 0) {
      let out = null; try { out = JSON.parse(r.stdout); } catch { /* plain output */ }
      return { ok: true, name: out?.name ?? out?.machine?.name ?? name ?? target, target };
    }
    const why = (r.stderr || r.stdout).trim().split("\n").filter(Boolean).slice(-3).join(" ").slice(0, 400);
    const cmd = `hc machine add ${name ? `--name ${name} ` : ""}${target}`;
    const err = new Error(t("{head}{why}。如果要输密码、确认主机指纹或安装 herdr-core，请在自己的终端里运行：{cmd}", { head: t(r.timedOut ? "等了太久没加好" : "没加好"), why: why ? t("：{why}", { why }) : "", cmd }));
    err.command = cmd;
    throw err;
  }
}
