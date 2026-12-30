// @ts-check
// The office's side of the hub's life: started when something can use it, its hook in Claude Code's settings, and what
// Settings shows of both. Without it everything works as before: asks are read from the screen.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HubClient } from "../../../hub/src/client.js";
import { hubDir } from "../../../hub/src/folder.js";
import { moveOld } from "../../../hub/src/old-name.js";
import { loadSettings } from "../../../hub/src/settings.js";
import { ensureHub, programOf } from "../../../hub/src/start.js";
import { t } from "../i18n.js";
import { differences, install, preview, settingsFile, status, uninstall } from "../../../hub/src/claude-settings.js";
import { remoteOff, remoteOn } from "../../../hub/src/take-over.js";

const SOURCE = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../hub");
const FIRST_MS = 3000, AGAIN_MS = 10_000;
/** A pairing whose window has not looked for so long has nobody in front of it. */
const LOOK_MS = 10_000;

export class HubService {
  /** @param {{ env: Record<string, string | undefined>, hasCodex: () => boolean, log: (...a: any[]) => void, firstMs?: number }} deps */
  constructor({ env, hasCodex, log, firstMs = FIRST_MS }) {
    this.env = env; this.hasCodex = hasCodex; this.log = log; this.firstMs = firstMs;
    this.dir = hubDir(env);
    const { version, built, name: program } = programOf(SOURCE);
    this.client = new HubClient({ dir: this.dir, name: "office", version, built, program });
    this.at = { file: settingsFile(env), dir: this.dir, source: SOURCE };
    /** How the pairing of this office goes. @type {import("../../../hub/src/remote/types.d.ts").Step | null} */
    this.pairing = null;
    this.lookMs = LOOK_MS;
    /** @type {NodeJS.Timeout | undefined} */
    this.looking = undefined;
    this.byHand = false; this.busy = false; this.stopped = false; this.joined = false;
    /** @type {NodeJS.Timeout | undefined} */
    this.timer = undefined;
    this.moved = Promise.resolve();
  }
  /** The hub's folder had another name before: it moves first, or what is set there would not be seen. */
  start() {
    this.moved = moveOld(this.env).catch((e) => this.log("the hub's older folder did not move:", e?.message ?? e)).then(() => {
      if (!this.stopped) { this.timer = setTimeout(() => this.#round(), this.firstMs); this.timer.unref?.(); }
    });
  }
  stop() { this.stopped = true; clearTimeout(this.timer); this.client.close(); }

  #looked() {
    clearTimeout(this.looking);
    if (this.pairing && this.pairing.step !== "done" && this.pairing.step !== "over") { this.looking = setTimeout(() => this.client.pairStop(), this.lookMs); this.looking.unref?.(); }
  }

  async #round() {
    await this.#ensure(false);
    if (this.stopped) return;
    this.timer = setTimeout(() => this.#round(), AGAIN_MS); this.timer.unref?.();
  }
  /** @param {boolean} force also after it was stopped by hand */
  async #ensure(force) {
    if (this.busy || this.client.state === "up" || this.client.state === "old") return;
    if (!force && status(this.at) !== "on" && !this.hasCodex() && !loadSettings(this.dir).remote) return;
    this.busy = true;
    try {
      const r = await ensureHub({ source: SOURCE, dir: this.dir, env: this.env, force });
      this.byHand = r === "stopped";
      if (r === "failed") this.log("the hub did not start");
      if (r !== "stopped" && !this.joined && !this.stopped) { this.joined = true; this.client.connect(); }
    } catch (e) { this.log("the hub did not start:", /** @type {any} */ (e)?.message ?? e); } finally { this.busy = false; }
  }

  ops = {
    hub_status: () => ({ hook: status(this.at), wrong: differences(this.at), hub: this.byHand ? "stopped" : this.client.state ?? "off", remote: loadSettings(this.dir).remote, ...preview(this.at) }),
    hub_hook: async (/** @type {{ on?: boolean }} */ { on }) => {
      if (!on && loadSettings(this.dir).remote) throw new Error(t("办公室正在管遥控器，它也要用这些 hook"));
      if (on) { install(this.at); await this.#ensure(true); } else uninstall(this.at);
      return this.ops.hub_status();
    },
    hub_stop: async () => { this.byHand = true; await this.client.stop(); return this.ops.hub_status(); },
    remote_status: async () => { this.#looked(); return { ...await this.client.remote(), pairing: this.pairing, hub: this.client.state ?? "off", adds: preview({ ...this.at, remote: true }) }; },
    remote_test: async (/** @type {{ broker?: any }} */ { broker }) => ({ result: await this.client.testRemote(broker) }),
    remote_save: async (/** @type {{ broker?: any, voice?: any, unpaired?: boolean }} */ { broker, voice, unpaired }) => this.client.setRemote({ broker, voice, unpaired }),
    remote_model: (/** @type {{ on?: boolean }} */ { on }) => { this.client.fetchModel(on === true); return { ok: true }; },
    remote_pair_start: async () => {
      this.pairing = null;
      if (this.heard !== this.client) { this.heard = this.client; this.client.on("pairing", (/** @type {any} */ step) => { this.pairing = step; this.#looked(); }); }
      const r = await this.client.pairStart();
      if (r.ok) { this.pairing ??= { step: "open", near: r.near > 0 }; this.#looked(); }
      return r;
    },
    remote_pair_digits: async (/** @type {{ text?: string }} */ { text }) => ({ result: await this.client.pairDigits(String(text ?? "")) }),
    remote_pair_accept: (/** @type {{ yes?: boolean }} */ { yes }) => { this.client.pairAccept(yes === true); return { ok: true }; },
    remote_pair_stop: () => { clearTimeout(this.looking); this.client.pairStop(); return { ok: true }; },
    remote_rename: (/** @type {{ pid?: string, name?: string }} */ { pid, name }) => { this.client.renameRemote(String(pid), String(name)); return { ok: true }; },
    remote_remove: (/** @type {{ pid?: string }} */ { pid }) => { this.client.removeRemote(String(pid)); return { ok: true }; },
    remote_give: async (/** @type {{ pid?: string }} */ { pid }) => ({ ok: await this.client.giveRemote(String(pid)) }),
    remote_on: (/** @type {{ broker?: any, unpaired?: boolean, paired?: boolean }} */ how) => remoteOn(this.client, this.at, how),
    remote_off: () => remoteOff(this.client, this.at),
    hub_start: async () => { await this.#ensure(true); return this.ops.hub_status(); },
  };
}
