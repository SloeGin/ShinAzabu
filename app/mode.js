// How this launch runs (pure: unit-tested in test/nav.test.js).
// - --world demo|busy|welcome: fake world and fake ops, no backend at all.
// - --shot / --perf against the real backend: a passive backend (SHINAZABU_PASSIVE=1): it never reaps forwards,
//   never stops forwards on exit, never notifies and refuses live actions, so it is safe next to a running office.
// - first launch (no onboarded flag, no tool flag): a normal run whose window opens on the welcome tour.
// - a normal run takes the single-instance lock: a second launch focuses the first window and quits.

import path from "node:path";

export const FAKE_WORLDS = ["demo", "busy", "welcome"]; // must match renderer/fakeworld.js fakeWorld()

export function launchMode({ world = null, shot = false, perf = false } = {}) {
  const fake = FAKE_WORLDS.includes(world);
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
