// @ts-check
// What the office shows, whatever it comes from: a source gives the scene (rooms, people …), the shared services put weather,
// usage, mods, inbox and secretary beside it. Emits "change" with the whole state at most once per 100 ms.
import { EventEmitter } from "node:events";

const COALESCE_MS = 100;

/** @import { Scene, SourceInfo, SourceStatus } from "../contracts/source.d.ts" */

export class Board extends EventEmitter {
  /** @type {SourceStatus | null} */ #status = null;
  /** @type {any} */ #timer = null;
  /** @param {{ source: SourceInfo }} deps */
  constructor({ source }) {
    super();
    this.source = source;
    /** @type {any[]} */ this.inbox = [];
    /** @type {any} */ this.weather = null;
    /** @type {any[]} */ this.usage = [];
    /** @type {any[]} */ this.mods = [];   // see mods/manager.js
    /** address → how often its posts changed. @type {Record<string, number>} */
    this.postsVer = {};
    /** @type {Record<string, any>} */
    this.secretary = { enabled: false, app: null, spaces: {}, status: "off", error: null, standup: null };
  }

  /** What the source knows. @returns {Scene} */
  scene() { throw new Error("a source gives its own scene"); }

  setInbox(/** @type {any[]} */ entries) { this.inbox = entries ?? []; this.changed(); }
  setPostsVersion(/** @type {string} */ address, /** @type {number} */ v) { this.postsVer[address] = v; this.changed(); }
  setWeather(/** @type {any} */ w) { this.weather = w ?? null; this.changed(); }
  setUsage(/** @type {any[]} */ list) { this.usage = list ?? []; this.changed(); }
  setMods(/** @type {any[]} */ list) { this.mods = list ?? []; this.changed(); }
  /** How the source itself is; null: well. @param {SourceStatus | null} status */
  setStatus(status) {
    if (JSON.stringify(status) === JSON.stringify(this.#status)) return;
    this.#status = status;
    this.changed();
  }
  get status() { return this.#status; }
  /** What is published about the secretary, but for `person`: that always comes from the source. A copy, so that
   *  a caller editing its object later does not change a state already sent (the diff would miss it). */
  setSecretary(/** @type {any} */ info) {
    const { person, ...rest } = info;
    this.secretary = structuredClone(rest);
    this.changed();
  }

  get() {
    const { rooms, people, shells, secretary, machines, forwards, docVersions, ...more } = this.scene();
    return {
      rooms, people, shells, secretary: { ...this.secretary, person: secretary },
      machines, inbox: this.inbox, forwards, weather: this.weather, usage: this.usage, mods: this.mods, docVersions, ...more,
      source: { ...this.source, status: this.#status },
    };
  }

  /** Something in it changed. */
  changed() {
    if (this.#timer) return;
    this.#timer = setTimeout(() => { this.#timer = null; this.emit("change", this.get()); }, COALESCE_MS);
    this.#timer.unref?.();
  }
}
