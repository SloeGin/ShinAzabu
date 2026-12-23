// The office helper for a mod's background process. A mod loads it with
//   import { pathToFileURL } from "node:url";
//   const { office } = await import(pathToFileURL(process.env.SHINAZABU_SDK).href);
// and talks to the office through it: one JSON message per line, { t: "<name>", ...args }, on stdout (to the office)
// and stdin (from the office). stdout belongs to the office: a mod writes its own output with office.log() or to
// stderr (console.error), which both show in Settings → Mods.

import { createInterface } from "node:readline";

const send = (t, args) => { process.stdout.write(JSON.stringify({ t, ...args }) + "\n"); };

const EVENTS = new Set(["panel.message", "panel.opened", "panel.closed", "panel.face", "panel.visible", "inbox.picked"]);
const handlers = new Map();   // type → [fn]

/** The argument a handler gets for each message from the office. */
const payload = {
  "panel.message": (m) => m.msg,                                        // whatever the panel posted
  "panel.opened": (m) => ({ ...(m.entryId === undefined ? {} : { entryId: m.entryId }), ...(m.face === undefined ? {} : { face: m.face }) }),
  "panel.closed": () => undefined,
  "panel.face": (m) => ({ face: m.face, index: m.index }),               // the office turned the panel to this face
  "panel.visible": (m) => ({ visible: m.visible === true }),             // the panel can (not) be seen now
  "inbox.picked": (m) => m.entryId,
};

function receive(line) {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (!m || typeof m !== "object" || !EVENTS.has(m.t)) return;
  for (const fn of handlers.get(m.t) ?? []) {
    Promise.resolve().then(() => fn(payload[m.t](m))).catch((e) => console.error(`office: ${m.t} handler failed:`, e));
  }
}

// Reading stdin keeps the process alive while the office is connected. When the office closes the pipe (it stopped, or
// died without stopping the mod) the mod exits, timers or not: an office that starts again runs a new copy.
createInterface({ input: process.stdin, crlfDelay: Infinity }).on("line", receive).on("close", () => process.exit(0));

export const office = {
  inbox: {
    /** The mod's full inbox list, replacing the previous one: [{ id, title, line, at }]. */
    set(entries) { send("inbox.set", { entries }); },
  },
  /** How many unread items: drives the area's bindings and the office's unread marker. */
  unread(n) { send("unread", { n }); },
  /** Sets the area's state (a key of area.states in mod.json). */
  state(name) { send("state", { name }); },
  /** Plays a one-shot area event (a key of area.events in mod.json). */
  trigger(event) { send("trigger", { event }); },
  panel: {
    /** A message to the mod's open panel. */
    post(msg) { send("panel.post", { msg }); },
  },
  /** A system notification; clicking it opens the mod's panel. */
  notify({ title, body, entryId } = {}) { send("notify", { title, body, entryId }); },
  /** Opens an http(s) URL in the system browser. */
  openUrl(url) { send("openUrl", { url }); },
  /** A line for Settings → Mods. */
  log(text) { send("log", { text: String(text) }); },
  /**
   * Listens for the office: "panel.message" (fn(msg)), "panel.opened" (fn({ entryId?, face? })), "panel.closed" (fn()),
   * "panel.face" (fn({ face, index }): the panel turned to that face), "panel.visible" (fn({ visible }): whether the person can see the panel), "inbox.picked" (fn(entryId)). Returns a function that removes the listener.
   */
  on(type, fn) {
    if (!EVENTS.has(type)) throw new Error(`office.on: unknown event "${type}"`);
    if (typeof fn !== "function") throw new TypeError("office.on: fn must be a function");
    const list = handlers.get(type) ?? [];
    handlers.set(type, [...list, fn]);
    return () => handlers.set(type, (handlers.get(type) ?? []).filter((f) => f !== fn));
  },
};
