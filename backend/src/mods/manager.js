// The mods the office knows: the folders in <configDir>/mods/ (scanMods), which of them run (a ModHost each), and what
// each one has told the office (inbox, unread, area state, log). It keeps the list in the world as `mods` and turns
// the mod's messages into broadcasts (mod_event, mod_panel) and notifications.
//
// Settings live in config.json under `mods`: { enabled: { id: true }, areas: { near: id|null, meeting: id|null },
// consented: { id: true } }. A mod runs only when it is enabled and consented. A mod holds at most one area and an area
// at most one mod. The renderer knows which areas a model fits; the backend does not check heights.
//
// Everything a mod sends is checked and copied field by field; anything else is dropped with a line in its log. Only
// panel.post's `msg` passes through whole (JSON, ≤ MAX_PANEL_BYTES).
//
// Passive (--shot / --perf): scan() still fills the world, nothing starts and nothing is written; the other
// operations throw.

import { ModHost, SHUTDOWN_KILL_MS } from "./host.js";
import { scanMods } from "./manifest.js";

export const MAX_ENTRIES = 200;
export const MAX_TITLE = 120;
export const MAX_LINE = 300;
export const MAX_UNREAD = 9999;
export const MAX_LOG_LINES = 50;
export const MAX_PANEL_BYTES = 256 * 1024;
const MAX_LOG_TEXT = 2000;
const MAX_NOTE_TITLE = 120;
const MAX_NOTE_BODY = 300;
const MAX_ENTRY_ID = 200;
export const AREAS = ["near", "meeting"];
// What a mod may trigger, per mod: a token bucket each, `burst` at once, then one per `per` ms. A mod's stderr lines
// share the log bucket. Drops are summed into one log line, at most every DROP_REPORT_MS.
export const RATES = Object.freeze({
  notify: { per: 5000, burst: 3 },
  openUrl: { per: 10_000, burst: 1 },
  trigger: { per: 50, burst: 20 },
  "panel.post": { per: 50, burst: 20 },
  log: { per: 50, burst: 20 },
});
export const DROP_REPORT_MS = 5000;

const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const isPlain = (v) => isObj(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const isStr = (v) => typeof v === "string";
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isEntryId = (v) => (isStr(v) && v.length > 0 && v.length <= MAX_ENTRY_ID) || isNum(v);
const clip = (s, n) => (s.length > n ? s.slice(0, n) : s);

class Refused extends Error {}

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => isStr(o[k])).map((k) => [k, o[k]]));
/** The manifest's area with only the fields the renderer uses (mod.json may carry more). */
const areaCopy = (a) => ({
  model: a.model, entry: a.entry, glass: a.glass,
  states: Object.fromEntries(Object.entries(a.states).map(([k, s]) => [k, pick(s, ["clip", "enter", "then"])])),
  events: Object.fromEntries(Object.entries(a.events).map(([k, e]) => [k, pick(e, ["play", "then"])])),
  bindings: a.bindings.map((b) => ({ count: b.count, show: [...b.show] })),
});

/** msg as a JSON copy, or the reason it cannot be one. */
function jsonCopy(msg) {
  let s;
  try { s = JSON.stringify(msg); } catch (e) { return { why: `not JSON (${e.message})` }; }
  if (s === undefined) return { why: "not JSON" };
  const bytes = Buffer.byteLength(s);
  if (bytes > MAX_PANEL_BYTES) return { why: `over ${MAX_PANEL_BYTES / 1024} KiB` };
  return { value: JSON.parse(s) };
}

export class Mods {
  constructor({ modsDir, sdkPath, getConfig, saveConfig, world, broadcast, notify, openUrl, passive = false, hostFactory = null, now = Date.now, timers = globalThis }) {
    Object.assign(this, { modsDir, sdkPath, getConfig, saveConfig, world, broadcast, notify, openUrl, passive, now, timers });
    this.hostFactory = hostFactory ?? ((mod) => new ModHost({ mod, sdkPath }));
    this.items = new Map();   // id → { id, mod|null, reason, host, status, log, unread, state, entries, panelOpen, ... }
    this.scanning = Promise.resolve();
  }

  // ---- config ----

  #cfg() {
    const m = this.getConfig()?.mods;
    const obj = (v) => (isObj(v) ? v : {});
    const areas = obj(m?.areas);
    return {
      enabled: { ...obj(m?.enabled) },
      consented: { ...obj(m?.consented) },
      areas: Object.fromEntries(AREAS.map((a) => [a, isStr(areas[a]) ? areas[a] : null])),
    };
  }
  #save(mods) {
    if (this.passive) return;
    this.saveConfig({ ...this.getConfig(), mods });
  }
  #runs(cfg, id) { return cfg.enabled[id] === true && cfg.consented[id] === true; }

  // ---- scan ----

  /** Reads the mods folder again: new mods appear (and start if enabled), gone ones stop and free their area. */
  scan() {
    const run = this.scanning.then(() => this.#scan());
    this.scanning = run.catch(() => {});
    return run;
  }

  async #scan() {
    const found = await scanMods(this.modsDir);
    const seen = new Set();
    const stops = [];
    for (const r of found) {
      const id = r.ok ? r.mod.id : r.id;
      seen.add(id);
      let it = this.items.get(id);
      if (!it) {
        it = { id, mod: null, reason: null, host: null, status: "stopped", log: [], unread: 0, state: "idle", entries: [],
          buckets: {}, drops: new Map(), dropReportAt: -Infinity, dropTimer: null, panelOpen: null /* { entryId?, face? } while open */ };
        this.items.set(id, it);
      }
      const next = r.ok ? r.mod : null;
      if (JSON.stringify(next) !== JSON.stringify(it.mod) && it.host) {   // changed or broken: the old process goes
        stops.push(this.#dropHost(it));
      }
      it.mod = next;
      it.reason = r.ok ? null : r.reason;
      if (next && !(isObj(next.area?.states) && Object.hasOwn(next.area.states, it.state))) it.state = "idle";
    }
    for (const [id, it] of this.items) {
      if (seen.has(id)) continue;
      if (it.host) stops.push(this.#dropHost(it));
      this.items.delete(id);
    }
    // an area held by a mod that is gone, broken or has no area any more is free again
    const cfg = this.#cfg();
    let changed = false;
    for (const a of AREAS) {
      const holder = cfg.areas[a];
      if (holder != null && !this.items.get(holder)?.mod?.area) { cfg.areas[a] = null; changed = true; }
    }
    if (changed) this.#save(cfg);
    await Promise.all(stops);
    // only mods without a process yet: a host that exists is running, failed (until re-enabled) or waiting in its
    // crash backoff, and start() would reset its crash count (a changed manifest dropped its host above)
    for (const it of this.items.values()) if (it.mod && !it.host && this.#runs(cfg, it.id)) this.#start(it);
    this.#publish();
  }

  // ---- processes ----

  #start(it) {
    if (this.passive || !it.mod) return;
    if (!it.mod.main) { it.status = "running"; return; }   // nothing to run: an area or panel only
    if (!it.host) {
      const host = this.hostFactory(it.mod);
      it.host = host;
      host.on("status", (s) => {
        if (it.host !== host) return;
        const was = it.status;
        it.status = s;
        // a process that (re)started while the panel is open: it would not know otherwise
        if (s === "running" && was !== "running" && it.panelOpen) {
          host.send(this.#openedMsg(it.panelOpen));
          if (typeof it.panelVisible === "boolean") host.send({ t: "panel.visible", visible: it.panelVisible });
        }
        this.#publish();
      });
      // the mod's own output shares its log bucket; the host's lines (exited, crashed, killed) always get through
      host.on("log", (line, from) => { if (it.host === host && (from !== "mod" || this.#allow(it, "log"))) this.#log(it, String(line)); });
      host.on("message", (msg) => {
        if (it.host !== host) return;
        try { this.#receive(it, msg); } catch (e) { this.#log(it, `office: ${msg?.t} failed: ${e?.message ?? e}`); }
      });
    }
    it.host.start();
    it.status = it.host.status ?? it.status;
  }

  #dropHost(it) {
    const host = it.host;
    it.host = null;
    it.status = "stopped";
    return Promise.resolve(host.stop()).catch(() => {});
  }

  async #stop(it) {
    if (it.host) { await it.host.stop(); it.status = it.host.status ?? "stopped"; }
    else it.status = "stopped";
  }

  /** Stops every mod process (backend exit). */
  /** The backend is shutting down: stop every process, SIGKILL after SHUTDOWN_KILL_MS (before main.js's exit killer). */
  async stopAll() {
    await Promise.all([...this.items.values()].map((it) => (it.host ? Promise.resolve(it.host.stop(SHUTDOWN_KILL_MS)).catch(() => {}) : null)));
  }

  // ---- messages from a mod ----

  /** Takes a token from the mod's bucket for `kind`; false (and the drop counted) when it is empty. */
  #allow(it, kind) {
    const rate = RATES[kind];
    const t = this.now();
    let ok = true;
    if (rate) {
      const b = (it.buckets[kind] ??= { tokens: rate.burst, at: t });
      b.tokens = Math.min(rate.burst, b.tokens + Math.max(0, t - b.at) / rate.per);
      b.at = t;
      if (b.tokens >= 1) b.tokens -= 1;
      else { ok = false; it.drops.set(kind, (it.drops.get(kind) ?? 0) + 1); }
    }
    if (it.drops.size && t - it.dropReportAt >= DROP_REPORT_MS) this.#reportDrops(it);
    else if (it.drops.size && it.dropTimer == null) {   // the rest are reported once the 5 s are up, even if the mod goes quiet
      it.dropTimer = this.timers.setTimeout(() => { it.dropTimer = null; if (it.drops.size) this.#reportDrops(it); }, it.dropReportAt + DROP_REPORT_MS - t);
      it.dropTimer?.unref?.();
    }
    return ok;
  }

  #reportDrops(it) {
    if (it.dropTimer != null) { this.timers.clearTimeout(it.dropTimer); it.dropTimer = null; }
    const what = [...it.drops].map(([k, n]) => `${n} ${k}`).join(", ");
    it.drops.clear();
    it.dropReportAt = this.now();
    this.#log(it, `office: rate limit: dropped ${what}`);
  }

  #receive(it, msg) {
    if (!this.#allow(it, msg.t)) return;
    const drop = (why) => this.#log(it, `office: dropped ${msg.t}: ${why}`);
    const area = it.mod?.area ?? null;
    switch (msg.t) {
      case "inbox.set": {
        if (!Array.isArray(msg.entries)) return drop("entries must be a list");
        const out = [];
        let bad = 0;
        for (const e of msg.entries) {
          if (out.length >= MAX_ENTRIES) break;
          if (!isPlain(e) || !isEntryId(e.id) || !isStr(e.title) || !(e.line === undefined || isStr(e.line)) || !isNum(e.at)) { bad++; continue; }
          out.push({ id: e.id, title: clip(e.title, MAX_TITLE), line: clip(e.line ?? "", MAX_LINE), at: e.at });
        }
        if (bad) this.#log(it, `office: inbox.set: dropped ${bad} entr${bad === 1 ? "y" : "ies"} (each needs id, title, line and at)`);
        if (msg.entries.length > MAX_ENTRIES + bad) this.#log(it, `office: inbox.set: kept the first ${MAX_ENTRIES} entries`);
        it.entries = out;
        break;
      }
      case "unread":
        if (!isNum(msg.n)) return drop("n must be a number");
        it.unread = Math.min(MAX_UNREAD, Math.max(0, Math.floor(msg.n)));
        break;
      case "state":
        if (!isStr(msg.name)) return drop("name must be a string");
        if (!area || !Object.hasOwn(area.states, msg.name)) return drop(`no state "${clip(msg.name, 80)}" in mod.json`);
        it.state = msg.name;
        break;
      case "trigger":
        if (!isStr(msg.event)) return drop("event must be a string");
        if (!area || !Object.hasOwn(area.events, msg.event)) return drop(`no event "${clip(msg.event, 80)}" in mod.json`);
        // with the unread count as it stands now, so an event's "arrive{count}" picks the clip for the newest item
        this.broadcast({ type: "mod_event", id: it.id, event: msg.event, count: it.unread });
        return;
      case "panel.post": {
        const c = jsonCopy(msg.msg);
        if (c.why) return drop(c.why);
        this.broadcast({ type: "mod_panel", id: it.id, msg: c.value });
        return;
      }
      case "notify":
        if (!isStr(msg.title) || !msg.title || !(msg.body === undefined || isStr(msg.body))) return drop("needs a title (and a text body)");
        const entryId = isEntryId(msg.entryId) ? msg.entryId : undefined;
        if (msg.entryId !== undefined && entryId === undefined) this.#log(it, "office: notify entryId ignored: it must be a string or a number");
        // sound "done", like an agent that finished: Settings' Sound switch applies to it
        Promise.resolve(this.notify({ title: clip(msg.title, MAX_NOTE_TITLE), body: clip(msg.body ?? "", MAX_NOTE_BODY), sound: "done", address: `mod:${it.id}`, ...(entryId !== undefined && { entryId }) }))
          .catch((e) => this.#log(it, `office: notify failed: ${e?.message ?? e}`));
        return;
      case "openUrl":
        if (!isStr(msg.url)) return drop("url must be a string");
        try {
          Promise.resolve(this.openUrl(msg.url)).catch((e) => this.#log(it, `office: openUrl failed: ${e?.message ?? e}`));
        } catch (e) { return drop(e?.message ?? String(e)); }
        return;
      case "log":
        if (!isStr(msg.text)) return drop("text must be a string");
        this.#log(it, msg.text);
        return;
      default:
        return this.#log(it, `office: unknown message "${clip(msg.t, 80)}"`);
    }
    this.#publish();
  }

  #log(it, line) {
    it.log.push(clip(line, MAX_LOG_TEXT));
    if (it.log.length > MAX_LOG_LINES) it.log.splice(0, it.log.length - MAX_LOG_LINES);
    this.#publish();
  }

  // ---- operations ----

  #live() { if (this.passive) throw new Refused("mods: passive mode (read-only)"); }
  #item(id) {
    const it = this.items.get(id);
    if (!it) throw new Refused(`unknown mod ${String(id)}`);
    return it;
  }

  /** mod_set: { id, enabled?, area?, consent? }. Enabling needs consent (given now or before). */
  async set({ id, enabled, area, consent } = {}) {
    this.#live();
    const it = this.#item(id);
    if (!it.mod) throw new Refused(`mod ${id} is not valid: ${it.reason}`);
    if (enabled !== undefined && typeof enabled !== "boolean") throw new Refused("enabled must be true or false");
    if (consent !== undefined && typeof consent !== "boolean") throw new Refused("consent must be true or false");
    if (area !== undefined && area !== null && !AREAS.includes(area)) throw new Refused(`area must be ${AREAS.join(", ")} or null`);
    if (area != null && !it.mod.area) throw new Refused(`mod ${id} has no area`);
    const cfg = this.#cfg();
    if (consent === true) cfg.consented[id] = true;
    if (consent === false) { delete cfg.consented[id]; delete cfg.enabled[id]; }
    if (enabled === true && cfg.consented[id] !== true) throw new Refused(`mod ${id} needs consent before it is enabled`);
    if (enabled === true) cfg.enabled[id] = true;
    if (enabled === false) delete cfg.enabled[id];
    if (area !== undefined) {
      for (const a of AREAS) if (cfg.areas[a] === id) cfg.areas[a] = null;   // a mod holds one area
      if (area) cfg.areas[area] = id;                                         // the old holder loses it
    }
    this.#save(cfg);
    // (re)start only when asked to: an area change must not restart a mod that failed
    if (!this.#runs(cfg, id)) await this.#stop(it);
    else if (enabled === true || consent === true) this.#start(it);
    this.#publish();
  }

  #send(id, msg) {
    this.#live();
    const it = this.#item(id);
    return it.host ? it.host.send(msg) : false;
  }
  #entryId(entryId, optional) {
    if (optional && entryId === undefined) return;
    if (!isEntryId(entryId)) throw new Refused("entryId must be a string or a number");
  }

  /** A face of the mod's manifest (`faces`) → its index; anything else is refused. */
  #faceIndex(it, face) {
    const i = Array.isArray(it.mod?.faces) && typeof face === "string" ? it.mod.faces.indexOf(face) : -1;
    if (i < 0) throw new Refused(`unknown face ${JSON.stringify(String(face)).slice(0, 40)} for mod ${it.id}`);
    return i;
  }
  #openedMsg({ entryId, face } = {}) {
    return { t: "panel.opened", ...(entryId === undefined ? {} : { entryId }), ...(face === undefined ? {} : { face }) };
  }

  /** The panel opened (from an inbox entry, the area's entry object or the reception radial), showing `face` (a mod
   *  with faces). Remembered, so a process that restarts while it is open is told again. */
  panelOpened(id, entryId, face) {
    this.#entryId(entryId, true);
    this.#live();
    const it = this.#item(id);
    if (face != null) this.#faceIndex(it, face);
    it.panelOpen = { ...(entryId === undefined ? {} : { entryId }), ...(face == null ? {} : { face }) };
    return this.#send(id, this.#openedMsg(it.panelOpen));
  }
  /** The office turned the panel to another face (`index` in the manifest's `faces`). */
  panelFace(id, face, index) {
    this.#live();
    const it = this.#item(id);
    if (this.#faceIndex(it, face) !== index) throw new Refused(`face ${face} is not at index ${String(index).slice(0, 20)}`);
    if (it.panelOpen) it.panelOpen.face = face;
    return this.#send(id, { t: "panel.face", face, index });
  }
  /** The panel can be seen (or not) by the person. */
  panelVisible(id, visible) {
    this.#live();
    const it = this.#item(id);
    if (typeof visible !== "boolean") throw new Refused("visible must be true or false");
    it.panelVisible = visible;
    return this.#send(id, { t: "panel.visible", visible });
  }
  panelClosed(id) {
    this.#live();
    const it = this.#item(id);
    it.panelOpen = null; it.panelVisible = undefined;
    return this.#send(id, { t: "panel.closed" });
  }
  /** A message from the mod's panel to its process. → false when it was dropped (not running, or not reading). */
  panelMessage(id, msg) {
    this.#live();
    this.#item(id);
    const c = jsonCopy(msg);
    if (c.why) throw new Refused(`panel message ${c.why}`);
    return this.#send(id, { t: "panel.message", msg: c.value });
  }
  inboxPicked(id, entryId) {
    this.#entryId(entryId, false);
    return this.#send(id, { t: "inbox.picked", entryId });
  }

  // ---- world ----

  #publish() {
    const cfg = this.#cfg();
    const list = [...this.items.values()].sort((a, b) => a.id.localeCompare(b.id)).map((it) => {
      const m = it.mod;
      const area = m?.area ? AREAS.find((a) => cfg.areas[a] === it.id) ?? null : null;
      return {
        id: it.id,
        name: m?.name ?? it.id,
        version: m?.version ?? "",
        icon: m?.icon ?? null,
        faces: m?.faces ?? null,   // the panel's faces (2 to 6 ids) the office turns between; null: none
        panel: m?.panel ?? null,   // the manifest's panel page (shinazabu-mod://<id>/<panel>); null: the mod has no panel
        area,
        glass: m?.area ? m.area.glass : null,
        manifestArea: m?.area ? areaCopy(m.area) : null,
        enabled: cfg.enabled[it.id] === true,
        consented: cfg.consented[it.id] === true,
        status: m ? it.status : "invalid",
        reason: it.reason,
        log: [...it.log],
        unread: it.unread,
        state: it.state,
        entries: it.entries.map((e) => ({ ...e })),
      };
    });
    this.world.setMods(list);
  }
}
