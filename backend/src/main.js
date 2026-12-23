import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { CoreClient, findHc } from "./core/client.js";
import { CoreLines } from "./core/lines.js";
import { World } from "./model/world.js";
import { AttachStream } from "./core/attach.js";
import { TermSessions } from "./services/term.js";
import { WeatherService, weatherConfig } from "./services/weather.js";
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
import { Mods } from "./mods/manager.js";
import { SHUTDOWN_KILL_MS } from "./mods/host.js";
import { createServer } from "./ws/server.js";
import { t, setLangSource } from "./i18n.js";

const RETRY_MS = Number(process.env.SHINAZABU_RETRY_MS) || 2000;
// connecting clients get hello/world once the first machine.list, the events snapshot and the local herdr-app doc
// have landed, or after this cap (remote docs may come later)
const READY_MS = Number(process.env.SHINAZABU_READY_MS) || 5000;
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
const RECONCILE_MS = Number(process.env.SHINAZABU_RECONCILE_MS) || 10000;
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

  const hc = findHc(env);
  const boot = env.SHINAZABU_BOOT || crypto.randomBytes(8).toString("hex");
  const token = crypto.randomBytes(16).toString("hex");
  const config = readConfig();
  setLangSource(() => config.language);
  // passive (SHINAZABU_PASSIVE=1, set by the app for --shot / --perf): another instance may own the forwards and
  // the notifications. No forward reaping, no stopAll on exit, no notifications or sounds, no live actions.
  const passive = env.SHINAZABU_PASSIVE === "1";

  const world = new World();
  const events = new CoreClient({ command: hc });
  const docs = new CoreClient({ command: hc });
  const local = new CoreClient({ command: hc });
  const rpc = new CoreLines({ main: local, make: () => new CoreClient({ command: hc }) });   // a silent ssh machine holds back only its own requests

  let server;
  const toast = (t) => server?.broadcast({ type: "toast", level: t.level ?? "info", title: t.title ?? "", body: t.body ?? "" });

  const conversations = new Conversations({ core: rpc, world });
  const inbox = new Inbox({ core: rpc, world, conversations });
  // the conversation panel's posts: one per ask / finished turn, the newest Settings → chatHistory (1–20, default 5)
  // per agent, older ones read from the transcript when a panel opens (Hakoniwa's office conversation)
  const posts = new Posts({
    world, log, max: () => config.chatHistory,
    fetchReply: (address, options) => conversations.reply(address, options),
    fetchHistory: (address, n) => conversations.history(address, n),
  });
  const machines = new Machines({ hc });
  const files = new Files({ hc, world });
  const actions = new Actions({ core: rpc, world });
  const leftovers = new Leftovers({ core: rpc, log });   // an agent that exits into its shell keeps a desk as an office terminal
  const terms = new TermSessions({ world, openStream: () => new AttachStream({ command: hc }), log });
  const forwards = new Forwards({ core: rpc, world, boot, platform: process.platform, notify: toast, passive });
  // inside the app (SHINAZABU_HOST=electron) a notification is a stdout line the app shows as its own
  const post = env.SHINAZABU_HOST === "electron" ? (n) => out(JSON.stringify({ notify: n })) : null;
  const notes = notifier({ settings: config, passive, post });
  const writeConfig = (next) => { fs.mkdirSync(configDir, { recursive: true }); fs.writeFileSync(configFile, JSON.stringify(next, null, 2)); };
  // real weather (rain / snow / fog at the person's place): no requests in passive mode, with realWeather: false,
  // or with SHINAZABU_NO_NET=1 (tests)
  const weather = new WeatherService({
    fetch: (...a) => globalThis.fetch(...a), getConfig: () => weatherConfig(config, env.SHINAZABU_HOST), log, passive: passive || env.SHINAZABU_NO_NET === "1",
    // merge into the live config (not a re-read: a corrupt file would read as {} and lose every setting)
    saveAuto: (entry) => { config.weatherAuto = entry; writeConfig({ ...config }); },
    onChange: (w) => world.setWeather(w),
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

  const handlers = {
    // what the person sends is part of the conversation (a prompt post)
    send: async ({ address, text }) => { const r = await actions.send(address, text); if (r?.ok !== false) posts.addPrompt(address, text); return r; },
    approve: ({ address, want, askId }) => inbox.answer(address, want, askId),
    interrupt: ({ address }) => actions.interrupt(address),
    // hire {roomId, app, name?, resume?}: the room is looked up in the world (unknown / offline rooms are rejected)
    hire: (a) => actions.hireRoom(a ?? {}),
    new_room: (a) => actions.newRoom(a),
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
    // a Cmd / Ctrl click on a path in the drawer of `address`: a relative path is its space's folder's; this machine's
    // files only (a remote agent's paths are on another computer)
    open_path: async ({ path: p, address } = {}) => {
      const w = world.get(), who = [...w.people, ...(w.shells ?? [])].find((x) => x.address === address);
      const room = who ? w.rooms.find((r) => r.id === who.room) : null;
      if ((room?.machine ?? machineOf(String(address ?? ""))) != null) throw new Error(t("只能打开本机的文件"));
      return openUrl(await openablePath(p, { base: room?.folder ?? null }));
    },
    list_dirs: (a) => actions.listDirs(a),
    list_sessions: (a) => actions.listSessions(a ?? {}),
    reply: ({ address }) => conversations.reply(address),
    posts: ({ address, check }) => posts.list(address, { check: !!check }),   // check: after the terminal view (see Posts.list)
    close_room: ({ roomId }) => actions.closeRoom({ roomId }),
    // New floor: ssh-config hosts not added yet, and hc machine add
    // files dropped on a conversation: local paths as they are, or copied beside a remote terminal (hc put)
    put_files: (a) => files.put(a),
    ssh_hosts: () => machines.sshHosts(world.machines.flatMap((m) => [m.name, m.target])),
    add_machine: async (a) => { const r = await machines.add(a); refreshMachines(); return r; },
    mark_seen: ({ address }) => conversations.markSeen(address),
    rename: (a) => actions.rename(a),
    settings_get: () => readConfig(),
    settings_set: (a) => {
      const patch = a && typeof a.settings === "object" && a.settings ? a.settings : a;
      const next = { ...readConfig(), ...patch };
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

  const ready = { machines: deferred(), snapshot: deferred(), doc: deferred() };
  const readyCap = new Promise((r) => { const t = setTimeout(r, READY_MS); t.unref?.(); });
  const whenReady = Promise.race([Promise.all([ready.machines.promise, ready.snapshot.promise, ready.doc.promise]), readyCap]);

  server = await createServer({ token, getState: () => world.get(), handle, ready: whenReady, log });
  world.on("change", (state) => {
    server.update(state);
    try { posts.observe(state); } catch (e) { log("posts failed:", e?.message ?? e); }
    if (passive) return;
    try { notes.observe(state); } catch (e) { log("notify failed:", e?.message ?? e); }
    try { leftovers.observe(state); } catch (e) { log("leftovers failed:", e?.message ?? e); }
  });
  out(JSON.stringify({ port: server.port, token }));
  weather.start();
  mods.scan().catch((e) => log("mods scan failed:", e?.message ?? e));

  // ---- docs and machines ----
  const fetchLocalDoc = guard("local doc", async () => {
    const d = await rpc.call("doc.get", { name: "herdr-app" });
    world.setDoc(null, d?.value ?? {}, d?.version ?? 0);
    ready.doc.resolve();
  });
  const polling = new Set();
  const pollRemote = async (machine) => {
    if (!machine || polling.has(machine)) return;
    polling.add(machine);
    try {
      const d = await rpc.call("doc.get", { name: "herdr-app", on: machine });
      world.setDoc(machine, d?.value ?? {}, d?.version ?? 0);
    } catch { /* offline: keep the last doc */ } finally { polling.delete(machine); }
  };
  const remotes = () => world.machines.filter((m) => m.name && m.state === "connected").map((m) => m.name);
  const refreshMachines = guard("machine.list", async () => {
    const r = await rpc.call("machine.list", {});
    world.setMachines(r?.machines ?? []);
    ready.machines.resolve();
    await Promise.all(remotes().filter((m) => !(m in world.docs)).map(pollRemote));
  });

  // ---- core clients ----
  events.on("snapshot", (list) => { world.applySnapshot(list); ready.snapshot.resolve(); });
  events.on("event", (e) => {
    try {
      world.applyEvent(e);
      if ((e?.type === "created" || e?.type === "removed") && machineOf(e.terminal)) pollRemote(machineOf(e.terminal));
    } catch (err) { log("event handling failed:", err?.message ?? err); }
  });
  // an agent's status cleared (the shell was in the foreground for a moment, e.g. as a turn ends): the core may report
  // it again without an event, so read every terminal again shortly after (the world keeps the last status meanwhile)
  const reread = guard("reread", async () => { const r = await rpc.call("terminal.list", {}); if (Array.isArray(r?.terminals)) world.reconcile(r.terminals); });
  let rereadTimers = [];
  world.on("status-cleared", () => {
    if (rereadTimers.length) return;
    rereadTimers = [1200, 3000].map((ms) => { const x = setTimeout(() => { reread(); rereadTimers = rereadTimers.filter((y) => y !== x); }, ms); x.unref?.(); return x; });
  });
  let resyncing = false;
  events.on("missed", async () => {
    if (resyncing) return;
    resyncing = true;
    try { events.stop(); await attempt("events resync", events, () => events.subscribe({})); } finally { resyncing = false; }
  });
  docs.on("event", (e) => { if (e?.type === "doc" && (e.data?.name ?? "herdr-app") === "herdr-app") fetchLocalDoc(); });
  docs.on("snapshot", () => fetchLocalDoc());
  for (const [n, c] of [["events", events], ["docs", docs], ["rpc", local]]) {
    c.on("down", () => log(`${n} connection down`));
    c.on("up", () => log(`${n} connection up`));
  }

  let stopping = false;
  const attempt = async (name, client, after) => {
    while (!stopping) {
      try { await client.start(); if (after) await after(); return; } catch (e) {
        log(`${name}: core not reachable (${e?.message ?? e}); retrying`);
        client.stop();
        await new Promise((r) => setTimeout(r, RETRY_MS));
      }
    }
  };
  const connectAll = async () => {
    await attempt("rpc", local, async () => { await refreshMachines(); });
    await Promise.all([
      attempt("events", events, () => events.subscribe({})),
      attempt("docs", docs, () => docs.subscribe({ docs: ["herdr-app"] })),
    ]);
  };
  connectAll();

  // ---- ticks (never block request handling) ----
  const timers = [
    setInterval(guard("conversations", () => conversations.tick()), 3000),
    setInterval(guard("inbox", () => inbox.tick()), 500),
    setInterval(guard("forwards", () => forwards.tick()), 5000),
    setInterval(refreshMachines, 15000),
    // re-read every terminal: corrects anything the event stream did not carry (a foreground's folder) or lost
    setInterval(guard("reconcile", async () => { const r = await rpc.call("terminal.list", {}); if (Array.isArray(r?.terminals) && world.reconcile(r.terminals)) log("reconcile: terminals corrected"); }), RECONCILE_MS),
    setInterval(() => remotes().forEach(pollRemote), 5000),
  ];
  for (const t of timers) t.unref?.();

  // ---- lifecycle ----
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    for (const t of timers) clearInterval(t);
    weather.stop();
    posts.stop();
    leftovers.stop();
    const killer = setTimeout(() => exit(0), SHUTDOWN_KILL_MS + 300);   // after the mods' SIGKILL (mods/host.js)
    await Promise.all([
      (async () => { try { if (!passive) await forwards.stopAll(); } catch (e) { log("stopAll failed:", e?.message ?? e); } })(),
      mods.stopAll().catch((e) => log("mods stopAll failed:", e?.message ?? e)),   // SIGKILL at SHUTDOWN_KILL_MS
    ]);
    clearTimeout(killer);
    rpc.stop();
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
