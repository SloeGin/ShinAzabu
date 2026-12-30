// The imported themes: folders in <configDir>/themes/. Main alone reads them, asks the person, and remembers the answer; the page
// can list and pick, never agree. The yes belongs to a hash of the files: one changed byte and it is asked again. What is
// loaded is what was hashed, from memory. Nothing here runs a theme's code.
import { known } from "./renderer/theme-supports.js";
import fs from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { ID_RE, readPackage, shown } from "./theme-package.js";

const MAX_PREVIEW = 1024 * 1024, MAX_REASON = 300, HASH_RE = /^[0-9a-f]{64}$/;
const plain = (o) => (o && typeof o === "object" && !Array.isArray(o) ? o : {});
const oneLine = (s) => String(s ?? "").replace(/[\p{Cc}\p{Zl}\p{Zp}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, " ").trim().slice(0, MAX_REASON);

export class ThemeLibrary {
  #on = null;                // the hash of the theme started last
  #dir; #stateFile; #ask; #run = randomUUID(); #loaded = new Map(); #skill;
  /** ask({ manifest, hash }) → "use" | "check" | "cancel": the native question (main.js). */
  constructor({ dir, stateFile, ask, skill = "" }) { this.#dir = dir; this.#stateFile = stateFile; this.#ask = ask; this.#skill = skill; }

  /** { agreed: { hash: { id, at } }, starting: hash | null, run, off: { id: reason } }; what cannot be read agrees to nothing. */
  #state() {
    let s = {}; try { s = plain(JSON.parse(fs.readFileSync(this.#stateFile, "utf8"))); } catch { /* none yet, or broken */ }
    return { agreed: Object.fromEntries(Object.entries(plain(s.agreed)).filter(([h, v]) => HASH_RE.test(h) && typeof plain(v).id === "string")), starting: HASH_RE.test(s.starting) ? s.starting : null, run: typeof s.run === "string" ? s.run : null, off: { ...plain(s.off) } };
  }
  #save(s) {
    fs.mkdirSync(path.dirname(this.#stateFile), { recursive: true });
    const next = `${this.#stateFile}.${process.pid}.tmp`; fs.writeFileSync(next, JSON.stringify(s, null, 2), { mode: 0o600 }); fs.renameSync(next, this.#stateFile);
  }
  #read(id) { return typeof id === "string" && ID_RE.test(id) ? readPackage(path.join(this.#dir, id)) : Promise.resolve({ ok: false, reasons: ["no such theme"] }); }

  async list() {
    let entries = []; try { entries = fs.readdirSync(this.#dir, { withFileTypes: true }); } catch { return []; }
    const { off } = this.#state(), out = [];
    for (const e of entries.filter((x) => !x.name.startsWith(".") && (x.isDirectory() || x.isSymbolicLink())).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = await readPackage(path.join(this.#dir, e.name)), id = e.name;
      if (!p.ok) { out.push({ id, name: { zh: shown(id), en: shown(id) }, version: "", author: "", preview: null, state: "refused", reasons: p.reasons.slice(0, 5).map(oneLine) }); continue; }
      const { name, version, author } = p.manifest, pic = p.files.get("preview.png");
      out.push({ id, name: { zh: name.zh, en: name.en }, version, author, preview: pic && pic.length <= MAX_PREVIEW ? `data:image/png;base64,${pic.toString("base64")}` : null, state: "ready", reasons: [], supports: known(p.manifest.supports), ...(Object.hasOwn(off, id) ? { off: oneLine(off[id]) } : {}) });
    }
    return out;
  }
  /** The person picked it in Settings: asks unless these very files were agreed to. → "use" | "cancel" | { check: folder } (a copy to review) | { refused } */
  async pick(id) {
    const p = await this.#read(id); if (!p.ok) return { refused: oneLine(p.reasons[0]) };
    if (!Object.hasOwn(this.#state().agreed, p.hash)) {
      const a = await this.#ask({ manifest: p.manifest, hash: p.hash });
      if (a === "check") return { check: this.#copyForReview(id, p) };
      if (a !== "use") return "cancel";
    }
    const s = this.#state(); s.agreed[p.hash] ??= { id, at: Date.now() }; delete s.off[id]; if (s.starting === p.hash) s.starting = null; this.#save(s);
    return "use";
  }
  /** For the office's start: the theme's hash (its files are now served), or why it stays off. */
  async start(id) {
    const p = await this.#read(id); if (!p.ok) return { off: oneLine(p.reasons[0]) };
    const s = this.#state();
    if (Object.hasOwn(s.off, id)) return { off: oneLine(s.off[id]) };
    if (!Object.hasOwn(s.agreed, p.hash)) return { off: Object.values(s.agreed).some((a) => a.id === id) ? "its files changed since you agreed to it" : "you have not agreed to it yet" };
    if (s.starting === p.hash && s.run !== this.#run) { s.off[id] = "it did not finish loading last time"; s.starting = null; this.#save(s); return { off: s.off[id] }; }
    s.starting = p.hash; s.run = this.#run; this.#save(s); this.#loaded.set(p.hash, { id, files: p.files }); this.#on = p.hash;
    return { hash: p.hash, manifest: p.manifest };
  }
  /**
   * The bytes that would be loaded, for an agent to read: <configDir>/theme-checks/<id>-<hash8>/ with our skill as REVIEW.md, INDEX.txt, and the files as 001.txt,
   * 002.png … An agent works in this folder, so nothing in it has a name of the theme's choosing (no CLAUDE.md, no .claude).
   */
  #copyForReview(id, { files, hash }) {
    const to = path.join(path.dirname(this.#stateFile), "theme-checks", `${id}-${hash.slice(0, 8)}`), index = [`Theme ${id}, fingerprint ${hash}`, "", "file     bytes  SHA-256  original path"];
    fs.rmSync(to, { recursive: true, force: true }); fs.mkdirSync(to, { recursive: true });
    [...files].forEach(([name, body], i) => {
      const ext = path.extname(name), as = `${String(i + 1).padStart(3, "0")}${[".png", ".webp"].includes(ext) ? ext : ".txt"}`;
      fs.writeFileSync(path.join(to, as), body); index.push(`${as}  ${body.length}  ${createHash("sha256").update(body).digest("hex")}  ${name}`);
    });
    fs.writeFileSync(path.join(to, "INDEX.txt"), `${index.join("\n")}\n`); fs.writeFileSync(path.join(to, "REVIEW.md"), this.#skill);
    return to;
  }
  /** It stands: it has run well for some seconds (remote.js). */
  up(hash) { const s = this.#state(); if (s.starting === hash) { s.starting = null; this.#save(s); } }
  /** The app quits or the window goes in good order: loading was cut short, not failed. */
  leave() { const s = this.#state(); if (s.starting && s.run === this.#run) { s.starting = null; this.#save(s); } }
  /** The page itself went down: the theme that was on stays off. → whether there was one */
  crashed(reason) { if (!this.#on) return false; this.failed(this.#on, reason); return true; }
  failed(hash, reason) {
    if (this.#on === hash) this.#on = null;
    const id = this.#loaded.get(hash)?.id; if (!id) return;
    const s = this.#state(); s.off[id] = oneLine(reason) || "it failed"; if (s.starting === hash) s.starting = null; this.#save(s);
  }
  /** Path → bytes of a theme started in this run, or null. */
  files(hash) { return this.#loaded.get(hash)?.files ?? null; }
}

const SAY = {
  en: { use: "Use it", check: "Have an agent check it", cost: "“Have an agent check it” hires a Claude that can only read. It uses some of your Claude allowance.", cancel: "Cancel", ask: "Use the theme you added?", by: (n, a, v, h) => `Name: ${n}\nAuthor: ${a}\nVersion: ${v}\nFingerprint: ${h}\n(The first three come from the theme's own file.)`,
    text: "This theme is a program, and the office cannot tell who wrote it or what is in it. It runs shut off from the rest of the office: it cannot see your conversations and cannot give your agents orders.\n\nIt can see the names of your spaces, how many agents work there and in what state, the names and addresses of your machines, what is left of your subscriptions, your mods and the weather.\n\nIt can draw false signs and windows in the office and play sounds. Never type a command or a password because something in the scene asks for it.\n\nNo check can prove that a program is harmless." },
  zh: { use: "使用", check: "让 agent 检查", cost: "“让 agent 检查”会雇一个只能读文件的 Claude，会用掉一些你的 Claude 用量。", cancel: "取消", ask: "使用你添加的这个主题？", by: (n, a, v, h) => `名字：${n}\n作者：${a}\n版本：${v}\n指纹：${h}\n（前三行来自主题自己的文件。）`,
    text: "这个主题是一段程序，办公室不知道是谁写的、里面有什么。它和办公室的其他部分隔开运行：看不到你的对话，也不能指挥你的 agent。\n\n它能看到 space 的名字，里面有多少 agent、各是什么状态，机器的名字和地址，订阅还剩多少用量，你装的 mod 和天气。\n\n它可以在画面里画出假的牌子和窗口，也可以播放声音。不要因为画面里的东西要求你，就输入命令或密码。\n\n任何检查都不能证明一个程序无害。" },
};
/** The native question for a theme: { options (dialog.showMessageBox), answers (by button) }. */
export function consentQuestion({ manifest, hash, lang, canCheck }) {
  const s = SAY[lang === "zh" ? "zh" : "en"], answers = canCheck ? ["cancel", "check", "use"] : ["cancel", "use"];
  return { answers, options: { type: "warning", noLink: true, message: s.ask, detail: `${s.by(manifest.name[lang === "zh" ? "zh" : "en"], manifest.author, manifest.version, hash.slice(0, 12))}\n\n${s.text}${canCheck ? `\n\n${s.cost}` : ""}`, buttons: answers.map((a) => s[a]), defaultId: 0, cancelId: 0 } };
}
