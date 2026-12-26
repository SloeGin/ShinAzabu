// @ts-check
// Which theme the office opens with. The choice lives in the backend's config (settings_set, key "theme"), like the language;
// localStorage only holds the copy read at startup, before the backend answers.
import { DEFAULT_THEME } from "./themes/index.js";

export const THEME_KEY = "shinazabu.theme";
const local = () => { try { return globalThis.localStorage; } catch { return undefined; } };

/** The saved copy, or null. @param {any} [store] */
export function savedTheme(store = local()) { try { return store?.getItem(THEME_KEY) ?? null; } catch { return null; } }
/** @param {string} id @param {any} [store] */
export function saveTheme(id, store = local()) { try { store?.setItem(THEME_KEY, id); } catch { /* blocked: then it is just not kept */ } }

/** The theme to show. override: --theme. The welcome tour speaks of floors and of Azabu, so it is always in the first theme.
 * @param {{ themes: Record<string, any>, override?: unknown, world?: unknown, saved?: unknown }} o @returns {string} */
export function themeId({ themes, override, world, saved }) {
  if (world === "welcome") return DEFAULT_THEME;
  for (const id of [override, saved]) if (typeof id === "string" && Object.hasOwn(themes, id)) return id;
  return DEFAULT_THEME;
}

/**
 * The config's language and theme against the ones on screen (a config edited by hand, another window, a new computer): save the
 * copies and reload once. session (sessionStorage) guards against a loop; without it nothing is reloaded. fixed: --theme was given.
 * imported(id): whether an id the office does not have may be an imported theme to start; one main refused is not asked for again.
 * Rejects when the config cannot be read.
 * @param {{ config: () => Promise<any>, shown: { language: string, theme: string }, themes: Record<string, any>, session: any, save: (key: "language" | "theme", value: string) => void, reload: () => void, fixed?: boolean, imported?: (id: string) => boolean }} o
 */
export async function syncChoices({ config, shown, themes, session, save, reload, fixed = false, imported = () => false }) {
  const cfg = await config();
  const want = { language: cfg?.language === "zh" ? "zh" : "en", theme: fixed ? shown.theme : typeof cfg?.theme === "string" && !Object.hasOwn(themes, cfg.theme) && imported(cfg.theme) ? cfg.theme : themeId({ themes, saved: cfg?.theme }) };
  if (want.language === shown.language && want.theme === shown.theme) return;
  const key = `${want.language} ${want.theme}`;
  try {
    if (session.getItem("shinazabu.sync") === key) return;
    session.setItem("shinazabu.sync", key);
  } catch { return; }
  if (want.language !== shown.language) save("language", want.language);
  if (want.theme !== shown.theme) save("theme", want.theme);
  reload();
}
