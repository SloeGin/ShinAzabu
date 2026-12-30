// How this launch runs (pure: unit-tested in test/nav.test.js).
// - --world demo|busy|welcome|sizes:…: fake world and fake ops, no backend at all.
// - --shot / --perf against the real backend: a passive backend (SHINAZABU_PASSIVE=1): it never reaps forwards,
//   never stops forwards on exit, never notifies and refuses live actions, so it is safe next to a running office.
// - first launch (no onboarded flag, no tool flag): a normal run whose window opens on the welcome tour.
// - a normal run takes the single-instance lock: a second launch focuses the first window and quits.

import path from "node:path";

import { knownWorld, WORLD_NAMES, USAGE_NAMES, ASK_NAMES } from "./renderer/worldname.js";

/** The value of --name in argv, written "--name value" or "--name=value"; "" when the value is missing, null without the option. */
export function optionOf(argv, name) {
  for (let i = 0; i < argv.length; i++) { if (argv[i] === name) return argv[i + 1] ?? ""; if (argv[i].startsWith(`${name}=`)) return argv[i].slice(name.length + 1); }
  return null;
}
/** Why this launch must not go on, or null. A wrong world name would otherwise open the person's real office. */
export function launchError({ world = null, themeDir = null, usage = null, ask = null } = {}) {
  if (world !== null && !knownWorld(world)) return `--world ${world}: no such fake world (${WORLD_NAMES.join(", ")}, sizes:<people>,<people>…, bots:<members>,<members>…)`;
  if (usage !== null && !USAGE_NAMES.includes(usage)) return `--usage ${usage}: one of ${USAGE_NAMES.join(", ")}`;
  if (usage !== null && world === null) return "--usage: only with a fake world (--world demo, busy or sizes:…)";
  if (ask !== null && !ASK_NAMES.includes(ask)) return `--ask ${ask}: one of ${ASK_NAMES.join(", ")}`;
  if (ask !== null && world === null) return "--ask: only with a fake world (--world demo, busy or sizes:…)";
  if (themeDir === "") return "--theme-dir: which folder?";
  if (themeDir !== null && (world === null || world === "welcome")) return "--theme-dir: only with a fake world (--world demo, busy or sizes:…)";
  return null;
}

export function launchMode({ world = null, shot = false, perf = false } = {}) {
  const fake = knownWorld(world);
  const tool = !!shot || !!perf;
  return {
    backend: !fake,
    passive: !fake && tool,
    singleInstance: !fake && !tool,
  };
}

/**
 * The backend's environment: ELECTRON_RUN_AS_NODE, SHINAZABU_HOST=electron (notifications come back as stdout lines
 * for the app to show), plus SHINAZABU_PASSIVE=1 exactly when passive.
 */
export function backendEnv(env, { passive }) {
  const out = { ...env, ELECTRON_RUN_AS_NODE: "1", SHINAZABU_HOST: "electron" };
  if (passive) out.SHINAZABU_PASSIVE = "1"; else delete out.SHINAZABU_PASSIVE;
  return out;
}

/**
 * The backend's arguments to the app's own Node. --disable-sigusr1: SIGUSR1 would open its inspector to anything on
 * this machine that can send it a signal (mods are refused signals by their guard; this does not rely on that).
 */
export function backendArgs(main) {
  return ["--disable-sigusr1", main];
}

/** How long to wait before the backend is started again (ms), and the wait after that. 75: it ended by itself to change its source. */
export const restartDelay = (code, delay) => (code === 75 ? { wait: 0, next: delay } : { wait: delay, next: Math.min(delay * 2, 10000) });

/** A backend stdout line after the first: { notify: { title, body, address|null, entryId? } }, or null for anything else. */
export function hostMessage(line) {
  let m;
  try { m = JSON.parse(line); } catch { return null; }
  const n = m?.notify;
  if (!n || typeof n.title !== "string" || !n.title) return null;
  const entryId = (typeof n.entryId === "string" && n.entryId) || (typeof n.entryId === "number" && Number.isFinite(n.entryId)) ? n.entryId : undefined;
  return { notify: { title: n.title, body: typeof n.body === "string" ? n.body : "", address: typeof n.address === "string" && n.address ? n.address : null, ...(entryId !== undefined && { entryId }) } };
}

/** config.json: the backend's own rule (backend/src/main.js), SHINAZABU_CONFIG_DIR or ~/.config/shinazabu. */
export function configFile(env, home) {
  return path.join(env.SHINAZABU_CONFIG_DIR || path.join(home, ".config", "shinazabu"), "config.json");
}

/** First launch: config.json has no onboarded: true and no --world / --shot / --perf / --capture was given. */
export function isFirstRun(config, { world = null, shot = false, perf = false, capture = false } = {}) {
  return config?.onboarded !== true && !world && !shot && !perf && !capture;
}

/**
 * The scene overrides for the next window. "finish": the real office, told to record the onboarded flag (onboard=1),
 * except a dev --world welcome launch (no backend), which only restarts the tour. "replay": the tour again.
 */
export function welcomeTransition(overrides, action, { devWelcome = false } = {}) {
  const out = { ...overrides };
  delete out.onboard;
  delete out.weatherNotice;
  if (action === "finish" && !devWelcome) { delete out.world; out.onboard = "1"; }
  else out.world = "welcome";
  return out;
}
