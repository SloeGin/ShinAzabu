// Settings → Theme: one list of cards, first the office's own, then what is in the themes folder, each with its picture and who made it. Names,
// authors and reasons come from the theme's own files: always text, never markup.
import { said, t } from "../i18n.js";

const mk = (tag, cls = "", text = null) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
/** Why a theme stays off, in the language on screen (main and the frame's watch say it in English; what a theme itself
 * says is marked as its words, and left out without `words`: they could pass for the office's). */
export function whyText(why, { words = true } = {}) {
  const known = {
    "its files changed since you agreed to it": t("它的文件在你同意之后改过"), "you have not agreed to it yet": t("你还没有同意使用它"), "it did not finish loading last time": t("上次没有加载完"),
    "it was not ready within 10 seconds": t("10 秒内没有准备好"), "it stopped answering": t("它没有反应了"), "it sent too many messages": t("它发来的消息太多"), "the window crashed while it was on": t("用它的时候窗口崩溃了"),
    "it took too much of the office's time": t("它占用了太多时间，办公室动不了"),
  };
  const own = /^the theme reported: (.*)$/s.exec(String(why ?? ""));
  if (own) return words ? t("主题自己报告：“{said}”", { said: own[1].replace(/[“”"]/g, "'").slice(0, 120) }) : t("它自己报了一个错误，内容在“设置”里");
  return Object.hasOwn(known, why) ? known[why] : String(why ?? "");
}

/**
 * imports: { list(), pick(id), folder() } (main's library), or null: only the office's own.
 * → { el, value, buttons: Map<id, button> (in the order shown), set(id), rescan(): Promise, imported(id) }
 */
export function themePicker({ themes, value, imports, onChange }) {
  const el = mk("div", "theme-picker"), rows = mk("div", "theme-rows"), extra = new Set();
  rows.setAttribute("role", "radiogroup"); rows.setAttribute("aria-label", t("主题"));
  const p = {
    el, value, buttons: new Map(), imported: (id) => extra.has(id),
    set(v) { p.value = v; for (const [id, b] of p.buttons) { b.classList.toggle("on", id === v); b.setAttribute("aria-checked", String(id === v)); } },
    async rescan() {
      const list = await imports.list().catch(() => []);
      for (const id of extra) p.buttons.delete(id);
      extra.clear(); rows.replaceChildren(...own, ...list.map((x) => { extra.add(x.id); return row(x); }));
      p.set(p.value);
    },
  };
  function row({ id, name, version, author, preview, state, reasons, off, builtIn = false }) {
    const b = mk("button", "theme-row"); b.type = "button"; b.dataset.value = id; b.setAttribute("role", "radio");
    let pic = mk("span", "theme-pic theme-pic-none"); if (preview) { pic = mk("img", "theme-pic"); pic.src = preview; pic.alt = ""; }
    const text = mk("span", "theme-text"), who = builtIn ? t("自带的") : [version, author && t("作者：{author}", { author }), t("你添加的")].filter(Boolean).join(" · ");
    text.append(mk("span", "theme-name", said(name)), mk("span", "theme-who", who));
    if (state === "refused") { b.disabled = true; for (const r of reasons) text.append(mk("span", "theme-why", r)); } else if (off) text.append(mk("span", "theme-why", t("现在关着：{why}", { why: whyText(off) })));
    b.append(pic, text); b.addEventListener("click", () => { if (b.disabled) return; p.set(id); onChange?.(id); });
    p.buttons.set(id, b);
    return b;
  }
  const own = Object.values(themes).map((x) => row({ id: x.id, name: x.name, preview: `./assets/themes/${x.id}.jpg`, builtIn: true }));
  rows.append(...own); p.set(value);
  if (imports) {
    const bar = mk("div", "theme-bar"), act = (cls, text, f) => { const b = mk("button", `btn ghost ${cls}`, text); b.type = "button"; b.addEventListener("click", f); bar.append(b); };
    act("theme-folder", t("打开主题文件夹"), () => imports.folder()); act("theme-rescan", t("重新扫描"), () => p.rescan());
    el.append(bar);
  }
  el.append(rows);
  return p;
}
