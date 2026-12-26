import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { agentsIn, World } from "./model/world.js";
import { HerdrTerminals } from "./sources/herdr/terminals.js";
import { ScreenAgents } from "./services/screen-agents.js";
import { TermSessions } from "./services/term.js";
import { WeatherService, weatherConfig } from "./services/weather.js";
import { UsageService } from "./services/usage.js";
import { Posts } from "./services/posts.js";
import { Machines } from "./services/machines.js";
import { Files } from "./services/files.js";
import { Conversations } from "./services/conversation.js";
import { Inbox } from "./services/inbox.js";
import { Actions } from "./services/actions.js";
import { Leftovers } from "./services/leftover.js";
import { Forwards } from "./services/forward.js";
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

  const terminals = HerdrTerminals.connect({ env, log });
  const agents = new ScreenAgents({ terminals });
  const world = new World({ agents });

  let server;
  const toast = (t) => server?.broadcast({ type: "toast", level: t.level ?? "info", title: t.title ?? "", body: t.body ?? "" });

  const conversations = new Conversations({ terminals, world });
  const inbox = new Inbox({ agents, world, conversations });
  // the conversation panel's posts: one per ask / finished turn, the newest Settings → chatHistory (1–20, default 5)
  // per agent, older ones read from the transcript when a panel opens (Hakoniwa's office conversation)
  const posts = new Posts({
    world, log, max: () => config.chatHistory,
    fetchReply: (address, options) => conversations.reply(address, options),
    fetchHistory: (address, n) => conversations.history(address, n),
    onRecord: (event) => secretary.onRecord(event),
  });
  const machines = new Machines({ terminals });
  const files = new Files({ terminals, world });
  const actions = new Actions({ terminals, world, checksDir: path.join(configDir, "theme-checks") });
  const leftovers = new Leftovers({ terminals, agents, log });   // an agent that exits into its shell keeps a desk as an office terminal
  const terms = new TermSessions({ world, terminals, log });
  const forwards = new Forwards({ terminals, world, boot, platform: process.platform, notify: toast, passive, log });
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
    exec: (...a) => terminals.exec(...a), onChange: (list) => world.setUsage(list), log, passive: passive || env.SHINAZABU_NO_NET === "1",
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

  const secretary = new Secretary({
    configDir, terminals, world, conversations, passive, log,
    getConfig: () => config,
    // written first: what could not be saved does not count
    saveConfig: (next) => { writeConfig({ ...config, secretary: next.secretary }); config.secretary = next.secretary; },
    openPath: (p) => openUrl(p),
    notify: (n) => notes.notify(n),
  });

  const handlers = {
    // what the person sends is part of the conversation (a prompt post)
    send: async ({ address, text }) => { const r = await actions.send(address, text); if (r?.ok !== false) posts.addPrompt(address, text); return r; },
    approve: ({ address, want, askId }) => inbox.answer(address, want, askId),
    interrupt: ({ address }) => actions.interrupt(address),
    // hire {roomId, app, name?, resume?}: the room is looked up in the world (unknown / offline rooms are rejected)
    hire: (a) => actions.hireRoom(a ?? {}),
    new_room: (a) => actions.newRoom(a),
    theme_review: (a) => actions.reviewTheme(a),
    term_attach: (a, c) => terms.attach(a, c),
    term_input: (a, c) => terms.input(a, c),
    term_resize: (a, c) => terms.resize(a, c),
    term_focus: (a, c) => terms.focus(a, c),
    term_detach: (a, c) => terms.detach(a, c),
    dismiss: ({ address }) => actions.dismiss(address),
    dismiss_check: ({ address }) => actions.dismissCheck(address),
    forward_start: ({ roomId, port }) => forwards.start(roomId, Number(port)),
    forward_stop: ({ address }) => forwards.stop(address),
    open_url: ({ url }) => openWebUrl(url),
    // a Cmd / Ctrl click on a path in the drawer of `address`: a relative path is its space's folder's (for the secretary,
    // their own folder); this machine's files only (a remote agent's paths are on another computer)
    open_path: async ({ path: p, address } = {}) => {
      const w = world.get(), who = [...agentsIn(w), ...(w.shells ?? [])].find((x) => x.address === address);
      const room = who ? w.rooms.find((r) => r.id === who.room) : null;
      if ((room?.machine ?? machineOf(String(address ?? ""))) != null) throw new Error(t("只能打开本机的文件"));
      return openUrl(await openablePath(p, { base: who?.kind === "secretary" ? secretary.home : room?.folder ?? null }));
    },
    list_dirs: (a) => actions.listDirs(a),
    list_sessions: (a) => actions.listSessions(a ?? {}),
    reply: ({ address }) => conversations.reply(address),
    posts: ({ address, check }) => posts.list(address, { check: !!check }),   // check: after the terminal view (see Posts.list)
    close_room: ({ roomId }) => actions.closeRoom({ roomId }),
    // New floor: ssh-config hosts not added yet, and adding one
    // files dropped on a conversation: local paths as they are, or copied beside a remote terminal
    put_files: (a) => files.put(a),
    ssh_hosts: () => machines.sshHosts(world.machines.flatMap((m) => [m.name, m.target])),
    add_machine: (a) => machines.add(a),
    mark_seen: ({ address }) => conversations.markSeen(address),
    rename: (a) => actions.rename(a),
    settings_get: () => readConfig(),
    settings_set: (a) => {
      const patch = a && typeof a.settings === "object" && a.settings ? a.settings : a;
      const next = { ...readConfig(), ...patch };
      // the secretary's ops are the only ones that change its settings: a form can send back an old copy
      if (config.secretary) next.secretary = config.secretary; else delete next.secretary;
      const wkey = (c) => `${weatherConfig(c, env.SHINAZABU_HOST).realWeather !== false}|${typeof c.weatherCity === "string" ? c.weatherCity.trim() : ""}|${c.language === "zh" ? "zh" : "en"}`;
      const before = wkey(config);
      for (const k of Object.keys(config)) delete config[k];
      Object.assign(config, next); // notifier and weather read this live object
      writeConfig(next);
      if (before !== wkey(next)) weather.refresh();
      return next;
    },
    set_shown: ({ room }) => { forwards.setShown(room); },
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
  };
  // passive: only reads (and local view state) go through; mark_seen is a silent no-op so a shot never turns done → idle
  const PASSIVE_OK = new Set(["reply", "posts", "ssh_hosts", "list_dirs", "list_sessions", "settings_get", "set_shown", "dismiss_check"]);
  const handle = async (op, args, client) => {
    const h = handlers[op];
    if (!h) throw new Error(`unknown op ${op}`);
    if (passive && op === "mark_seen") return null;
    if (passive && !PASSIVE_OK.has(op)) throw new Error(t("只读模式（--shot / --perf），不执行操作"));
    return h(args ?? {}, client);
  };

  const readyCap = new Promise((r) => { const t = setTimeout(r, READY_MS); t.unref?.(); });
  const whenReady = Promise.race([terminals.ready, readyCap]);

  server = await createServer({ token, getState: () => world.get(), handle, ready: whenReady, log });
  world.on("change", (state) => {
    server.update(state);
    try { posts.observe(state); } catch (e) { log("posts failed:", e?.message ?? e); }
    try { secretary.observe(state); } catch (e) { log("secretary failed:", e?.message ?? e); }
    if (passive) return;
    try { notes.observe(state); } catch (e) { log("notify failed:", e?.message ?? e); }
    try { leftovers.observe(state); } catch (e) { log("leftovers failed:", e?.message ?? e); }
  });
  out(JSON.stringify({ port: server.port, token }));
  weather.start();
  mods.scan().catch((e) => log("mods scan failed:", e?.message ?? e));
  whenReady.then(() => { if (!stopping) usage.start(); });
  whenReady.then(() => secretary.start()).catch((e) => log("secretary failed:", e?.message ?? e));

  terminals.on("machines", (list) => world.setMachines(list));
  terminals.on("rooms", (machine, records, version) => world.setRooms(machine, records, version));
  terminals.on("terminals", (list) => world.setTerminals(list));
  terminals.on("terminal", (address, terminal) => world.setTerminal(address, terminal));
  terminals.start();

  // ---- ticks (never block request handling) ----
  const timers = [
    setInterval(guard("conversations", () => conversations.tick()), 3000),
    setInterval(guard("inbox", () => inbox.tick()), 500),
    setInterval(guard("forwards", () => forwards.tick()), 5000),
  ];
  for (const t of timers) t.unref?.();

  // ---- lifecycle ----
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    for (const t of timers) clearInterval(t);
    weather.stop();
    usage.stop();
    posts.stop();
    try { secretary.stop(); } catch (e) { log("secretary stop failed:", e?.message ?? e); }
    leftovers.stop();
    const killer = setTimeout(() => exit(0), SHUTDOWN_KILL_MS + 300);   // after the mods' SIGKILL (mods/host.js)
    await Promise.all([
      (async () => { try { if (!passive) await forwards.stopAll(); } catch (e) { log("stopAll failed:", e?.message ?? e); } })(),
      mods.stopAll().catch((e) => log("mods stopAll failed:", e?.message ?? e)),   // SIGKILL at SHUTDOWN_KILL_MS
    ]);
    clearTimeout(killer);
    terminals.stop();
    exit(0);
  };
  stdin.on("end", shutdown);
  stdin.on("close", shutdown);
  stdin.resume();
  const origPpid = process.ppid;
  const watch = setInterval(() => {
    let gone = process.ppid !== origPpid;
    if (!gone) { try { process.kill(origPpid, 0); } catch (e) { if (e?.code === "ESRCH") gone = true; } }
    if (gone) shutdown();
  }, 2000);
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  process.on("unhandledRejection", (e) => { log("unhandledRejection:", e?.stack ?? e); shutdown(); });
  process.on("uncaughtException", (e) => { log("uncaughtException:", e?.stack ?? e); shutdown(); });

  return { server, world, shutdown, watch };
}

start().catch((e) => { console.error("[shinazabu] fatal:", e); process.exit(1); });
