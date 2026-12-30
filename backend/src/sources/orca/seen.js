// @ts-check
// Up to when the person has seen each bot's work (ms): Orca does not tell what was looked at in the office.
import fs from "node:fs";
import path from "node:path";
import { replaceFile } from "../../platform/replace-file.js";

export class Seen {
  /** @type {Record<string, number>} */ #at = {};
  /** passive: remembered, not written. @param {string} file @param {{ passive?: boolean }} [opts] */
  constructor(file, { passive = false } = {}) {
    this.file = file; this.passive = passive;
    /** The office never looked at Orca before. */
    this.isNew = !fs.existsSync(file);
    try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(file, "utf8")))) if (typeof v === "number" && v > 0) this.#at[k] = v; } catch { /* none, or not readable: as if new */ }
  }
  all() { return { ...this.#at }; }
  /** @param {string} bot @param {number} at @returns {boolean} whether that is news */
  mark(bot, at) {
    if (!(at > (this.#at[bot] ?? 0))) return false;
    this.#at[bot] = at;
    if (!this.passive) try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); replaceFile(this.file, JSON.stringify(this.#at, null, 2)); } catch { /* kept until the end of this run */ }
    return true;
  }
}
