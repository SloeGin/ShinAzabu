import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { agentsIn } from "./model/world.js";
import { makeSource, sourceId, sweepOrca, RESTART, SOURCES, SOURCE_OPS } from "./sources/index.js";
import { HubService } from "./services/hub.js";
import { WeatherService, weatherConfig } from "./services/weather.js";
import { UsageService } from "./services/usage.js";
import { openablePath } from "./services/openpath.js";
import { notifier } from "./platform/notify.js";
import { replaceFile } from "./platform/replace-file.js";
import { Mods } from "./mods/manager.js";
import { Secretary } from "./secretary/index.js";
import { SHUTDOWN_KILL_MS } from "./mods/host.js";
import { createServer } from "./ws/server.js";
import { t, setLangSource } from "./i18n.js";

// connecting clients get hello/world once the machines, the first terminals and the local rooms have landed, or after
// this cap (remote rooms may come later)
const READY_MS = Number(process.env.SHINAZABU_READY_MS) || 5000;
const log = (...a) => console.error("[shinazabu]", ...a);
const guard = (name, fn) => { let busy = false; return () => { if (busy) return; busy = true; Promise.resolve().then(fn).catch((e) => log(name, "failed:", e?.message ?? e)).finally(() => { busy = false; }); }; };
const machineOf = (address) => { const i = String(address).indexOf("/"); return i < 0 ? null : address.slice(0, i); };

// the mods' office SDK, which each mod process may read (see mods/host.js)
const SDK_PATH = fileURLToPath(new URL("../mod-sdk/office.mjs", import.meta.url));

const defaultOpen = (url) => new Promise((resolve, reject) => {
  const cmd = process.platform === "darwin" ? "open" : "xdg-open";
  execFile(cmd, [url], (err) => (err ? reject(err) : resolve()));
});

export async function start({
  env = process.env,
  stdin = process.stdin,
  openUrl = defaultOpen,
  exit = (code) => process.exit(code),
  out = (line) => process.stdout.write(line + "\n"),
} = {}) {
  const configDir = env.SHINAZABU_CONFIG_DIR || path.join(os.homedir(), ".config", "shinazabu");
  const configFile = path.join(configDir, "config.json");
  const readConfig = () => { try { return JSON.parse(fs.readFileSync(configFile, "utf8")) ?? {}; } catch { return {}; } };

  const boot = env.SHINAZABU_BOOT || crypto.randomBytes(8).toString("hex");
  const token = crypto.randomBytes(16).toString("hex");
  const config = readConfig();
  setLangSource(() => config.language);
  // passive (SHINAZABU_PASSIVE=1, set by the app for --shot / --perf): another instance may own the forwards and
  // the notifications. No forward reaping, no stopAll on exit, no notifications or sounds, no live actions.
  const passive = env.SHINAZABU_PASSIVE === "1";

  let server;
  const toast = (t) => server?.broadcast({ type: "toast", level: t.level ?? "info", title: t.title ?? "", body: t.body ?? "" });
  // what agents ask, told by themselves through the hub; never in passive mode, in tests only with a folder of its own
  const hubOn = !passive && (!!env.AGENT_REMOTE_DIR || env.SHINAZABU_NO_NET !== "1");
  const hubService = hubOn ? new HubService({ env, hasCodex: () => agentsIn(world.get()).some((p) => p.app === "codex"), log }) : null;
  const source = makeSource(sourceId(env, config), {
    env, config, configDir, passive, boot, hubClient: hubService?.client ?? null, toast, log, guard,
    onRecord: (event) => secretary.onRecord(event), onCalled: (address) => { if (!passive) notes.called(world.get(), address); },
  });
  const world = source.board;
  if (!passive && source.id !== "orca") sweepOrca({ configDir, env, log });   // Orca's own source does it before it starts another
  const fixed = SOURCES.includes(env.SHINAZABU_SOURCE);
  if (fixed) world.source = { ...world.source, fixed };

  // inside the app (SHINAZABU_HOST=electron) a notification is a stdout line the app shows as its own
  const post = env.SHINAZABU_HOST === "electron" ? (n) => out(JSON.stringify({ notify: n })) : null;
  const notes = notifier({ settings: config, passive, post });
  const writeConfig = (next) => { fs.mkdirSync(configDir, { recursive: true }); replaceFile(configFile, JSON.stringify(next, null, 2)); };
  // real weather (rain / snow / fog at the person's place): no requests in passive mode, with realWeather: false,
  // or with SHINAZABU_NO_NET=1 (tests)
  const weather = new WeatherService({
    fetch: (...a) => globalThis.fetch(...a), getConfig: () => weatherConfig(config, env.SHINAZABU_HOST), log, passive: passive || env.SHINAZABU_NO_NET === "1",
    // merge into the live config (not a re-read: a corrupt file would read as {} and lose every setting)
    saveAuto: (entry) => { config.weatherAuto = entry; writeConfig({ ...config }); },
    onChange: (w) => world.setWeather(w),
  });

  // what is left of the agent subscriptions: their programs are asked on this machine; not in passive mode or tests
  const usage = new UsageService({
    exec: (...a) => source.exec(...a), onChange: (list) => world.setUsage(list), log, passive: passive || env.SHINAZABU_NO_NET === "1",
  });

  // only http(s) urls reach the browser: the open_url op and a mod's openUrl
  const openWebUrl = (url) => {
    if (!/^https?:\/\//i.test(String(url))) throw new Error("only http(s) urls can be opened");
    return openUrl(String(url));
  };
  const modsDir = path.join(configDir, "mods");
  const mods = new Mods({
    modsDir, sdkPath: SDK_PATH, world, passive,
    // merged into the live config, like weatherAuto
    getConfig: () => config,
    saveConfig: (next) => { config.mods = next.mods; writeConfig({ ...config }); },
    broadcast: (msg) => server?.broadcast(msg),
    notify: (n) => notes.notify(n),
    openUrl: openWebUrl,
  });

  // the secretary works in a terminal: a source without them has none, and their settings stay as they are
  const secretary = !source.terminals ? { ops: {}, home: null, start() {}, stop() {}, observe() {}, onRecord() {} } : new Secretary({
    configDir, terminals: source.terminals, world, conversations: source.conversations, passive, log,
    getConfig: () => config,
    // written first: what could not be saved does not count
    saveConfig: (next) => { writeConfig({ ...config, secretary: next.secretary }); config.secretary = next.secretary; },
    openPath: (p) => openUrl(p),
    notify: (n) => notes.notify(n),
  });

  const handlers = {
    ...source.ops,
    open_url: ({ url }) => openWebUrl(url),
    // a Cmd / Ctrl click on a path in the drawer of `address`: a relative path is its space's folder's (for the secretary,
    // their own folder); this machine's files only (a remote agent's paths are on another computer)
    open_path: async ({ path: p, address } = {}) => {
      const w = world.get(), who = [...agentsIn(w), ...(w.shells ?? [])].find((x) => x.address === address);
      const room = who ? w.rooms.find((r) => r.id === who.room) : null;
      if ((room?.machine ?? machineOf(String(address ?? ""))) != null) throw new Error(t("只能打开本机的文件"));
      return openUrl(await openablePath(p, { base: who?.kind === "secretary" ? secretary.home : room?.folder ?? null }));
    },
    settings_get: () => readConfig(),
    settings_set: (a) => {
      const patch = a && typeof a.settings === "object" && a.settings ? a.settings : a;
      const next = { ...readConfig(), ...patch };
      // the secretary's ops are the only ones that change its settings: a form can send back an old copy
      if (config.secretary) next.secretary = config.secretary; else delete next.secretary;
      if (config.source) next.source = config.source; else delete next.source;   // source_set alone changes it
      const wkey = (c) => `${weatherConfig(c, env.SHINAZABU_HOST).realWeather !== false}|${typeof c.weatherCity === "string" ? c.weatherCity.trim() : ""}|${c.language === "zh" ? "zh" : "en"}`;
      const before = wkey(config);
      for (const k of Object.keys(config)) delete config[k];
      Object.assign(config, next); // notifier and weather read this live object
      writeConfig(next);
      if (before !== wkey(next)) weather.refresh();
      return next;
    },
    // the source: only written here, and read when the backend starts
    source_set: ({ id }) => {
      if (!SOURCES.includes(id)) throw new Error(`unknown source ${id}`);
      if (fixed) throw new Error(t("数据源由 SHINAZABU_SOURCE 决定"));
      if (id === source.id) return { restart: false };
      writeConfig({ ...config, source: id });
      config.source = id;
      setTimeout(() => shutdown(RESTART), 100);   // after the answer
      return { restart: true };
    },
    // mods (Settings → Mods, the areas and the mod panel)
    mod_set: (a) => mods.set(a),
    mod_rescan: () => mods.scan(),
    mod_open_folder: () => { fs.mkdirSync(modsDir, { recursive: true }); return openUrl(modsDir); },
    mod_panel_open: ({ id, entryId, face }) => { mods.panelOpened(id, entryId, face); },
    mod_panel_visible: ({ id, visible }) => { mods.panelVisible(id, visible); },
    mod_panel_face: ({ id, face, index }) => { mods.panelFace(id, face, index); },
    mod_panel_close: ({ id }) => { mods.panelClosed(id); },
    mod_panel_send: ({ id, msg }) => { mods.panelMessage(id, msg); },   // dropped (mod not reading) still resolves
    mod_inbox_pick: ({ id, entryId }) => { mods.inboxPicked(id, entryId); },
    // the secretary (Settings → Secretary, the Spaces list and the Standup view)
    ...secretary.ops,
    ...hubService?.ops,
  };
  // passive: only reads (and local view state) go through; mark_seen is a silent no-op so a shot never turns done → idle
  const PASSIVE_OK = new Set(["settings_get", ...source.passiveOps]);
  const handle = async (op, args, client) => {
    const h = handlers[op];
    if (!h) throw new Error(SOURCE_OPS.has(op) ? t("这个数据源不支持此操作") : `unknown op ${op}`);
    if (passive && op === "mark_seen") return null;
    if (passive && !PASSIVE_OK.has(op)) throw new Error(t("只读模式（--shot / --perf），不执行操作"));
    return h(args ?? {}, client);
  };

  const readyCap = new Promise((r) => { const t = setTimeout(r, READY_MS); t.unref?.(); });
  const whenReady = Promise.race([source.ready, readyCap]);

  server = await createServer({ token, getState: () => world.get(), handle, ready: whenReady, log });
  world.on("change", (state) => {
    server.update(state);
    source.observe(state);
    try { secretary.observe(state); } catch (e) { log("secretary failed:", e?.message ?? e); }
    if (passive) return;
    try { notes.observe(state); } catch (e) { log("notify failed:", e?.message ?? e); }
  });
  out(JSON.stringify({ port: server.port, token }));
  weather.start();
  mods.scan().catch((e) => log("mods scan failed:", e?.message ?? e));
  whenReady.then(() => { if (!stopping) { usage.start(); hubService?.start(); } });
  whenReady.then(() => secretary.start()).catch((e) => log("secretary failed:", e?.message ?? e));

  source.start();

  // ---- lifecycle ----
  let stopping = false;
  const shutdown = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    weather.stop();
    usage.stop();
    hubService?.stop();
    try { secretary.stop(); } catch (e) { log("secretary stop failed:", e?.message ?? e); }
    const killer = setTimeout(() => exit(code), SHUTDOWN_KILL_MS + 300);   // after the mods' SIGKILL (mods/host.js)
    await Promise.all([
      source.stop().catch((e) => log("source stop failed:", e?.message ?? e)),
      mods.stopAll().catch((e) => log("mods stopAll failed:", e?.message ?? e)),   // SIGKILL at SHUTDOWN_KILL_MS
    ]);
    clearTimeout(killer);
    exit(code);
  };
  stdin.on("end", () => shutdown());
  stdin.on("close", () => shutdown());
  stdin.resume();
  const origPpid = process.ppid;
  const watch = setInterval(() => {
    let gone = process.ppid !== origPpid;
    if (!gone) { try { process.kill(origPpid, 0); } catch (e) { if (e?.code === "ESRCH") gone = true; } }
    if (gone) shutdown();
  }, 2000);
  process.on("SIGTERM", () => shutdown());
  process.on("SIGINT", () => shutdown());
  process.on("unhandledRejection", (e) => { log("unhandledRejection:", e?.stack ?? e); shutdown(); });
  process.on("uncaughtException", (e) => { log("uncaughtException:", e?.stack ?? e); shutdown(); });

  return { server, world, shutdown, watch };
}

start().catch((e) => { console.error("[shinazabu] fatal:", e); process.exit(1); });
