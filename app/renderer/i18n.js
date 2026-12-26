// UI language. Call sites pass the Chinese text as the key: t("收件箱"), t("招人 · {name}", { name }).
// English is the default; "zh" returns the key itself. {name} placeholders are filled from vars either way.
import { EN } from "./i18n-en.js";

export const LANGS = ["en", "zh"];
export const LANG_KEY = "shinazabu.lang";

function saved() {
  try { const v = globalThis.localStorage?.getItem(LANG_KEY); return LANGS.includes(v) ? v : "en"; } catch { return "en"; }
}
let current = saved();

export const lang = () => current;
export function setLang(l) { current = LANGS.includes(l) ? l : "en"; return current; }
/** Persist the choice for the next start (localStorage may be blocked: then it is just not kept). */
export function saveLang(l) { try { globalThis.localStorage?.setItem(LANG_KEY, LANGS.includes(l) ? l : "en"); } catch { /* blocked */ } }

export function fill(text, vars) {
  return vars ? text.replace(/\{(\w+)\}/g, (m, k) => (k in vars && vars[k] != null ? String(vars[k]) : m)) : text;
}

/** A theme's { zh, en } text in the current language. */
export const said = (text) => (current === "zh" ? text.zh : text.en);

export function t(zh, vars) {
  const text = current === "zh" ? zh : Object.hasOwn(EN, zh) ? EN[zh] : zh;
  return fill(text, vars);
}
