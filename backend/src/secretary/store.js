// The secretary's files under <configDir>/secretary: the conversation backup (records/), what the last standup left
// (state.json), where the agents were last (places.json) and the agent's working folder (home/). Folders are 0700 and
// files 0600: all of it is private.
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

export const KEEP_MS = 30 * 86400_000;
const REPLACE_MS = 30 * 60_000;   // until then a report can be replaced, so its standup is kept whole
const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.jsonl$/;
const emptyState = () => ({ last: null, open: [], dropped: [] });

const two = (n) => String(n).padStart(2, "0");
const day = (t) => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const list = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { if (e.code === "ENOENT") return []; throw e; } };
const text = (file) => { try { return fs.readFileSync(file, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };
const rm = (p) => fs.rmSync(p, { recursive: true, force: true });
function folder(dir) { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.chmodSync(dir, 0o700); }
// temp file + rename: a reader, or an office that dies here, sees the old text or the new one, never half of it
function put(file, body) {
  folder(path.dirname(file));
  const tmp = `${file}.tmp`;
  rm(tmp);
  fs.writeFileSync(tmp, body, { mode: 0o600, flag: "wx" });
  fs.renameSync(tmp, file);
}
const parse = (line) => { try { const r = JSON.parse(line); return typeof r?.rec === "number" ? r : null; } catch { return null; } };

export class Store {
  constructor({ dir, now = Date.now, log = () => {} }) {
    Object.assign(this, { dir, now, log });
    this.home = path.join(dir, "home");
    this.recordsDir = path.join(dir, "records");
    this.standups = path.join(this.home, "standup");
    this.stateFile = path.join(dir, "state.json");
    this.placesFile = path.join(dir, "places.json");
    this.lastRec = null;   // the latest rec there was, or later (see next); read from disk when first needed
  }

  standupDir(id) { return path.join(this.standups, id); }

  ensure({ soul = "" } = {}) {
    for (const d of [this.dir, this.recordsDir, this.home, this.standups]) folder(d);
    for (const [name, body] of [["soul.md", soul], ["memory.md", ""]]) {
      const file = path.join(this.home, name);
      if (!fs.existsSync(file)) put(file, body);
    }
  }

  /**
   * The rec a record written now would get. It is when the record was written, but later than every record, cutoff and
   * access there was: windows and access compare it, so it never goes back, whatever the clock does.
   */
  next() {
    if (this.lastRec == null) {
      this.lastRec = Math.max(0, this.records().at(-1)?.rec ?? 0, this.readState().last?.cutoff ?? 0);
    }
    return Math.max(this.now(), this.lastRec + 1);
  }
  /** Every later record comes after `rec`. */
  reach(rec) { this.next(); this.lastRec = Math.max(this.lastRec, rec); }

  append(record) {
    const rec = this.next();
    const out = { ...record, id: `r${randomBytes(6).toString("hex")}`, rec };
    folder(this.recordsDir);
    const fd = fs.openSync(path.join(this.recordsDir, `${day(rec)}.jsonl`), "a+", 0o600);
    try {
      // after a half-written line (the office died) start on a new one, or this record is lost with it
      const { size } = fs.fstatSync(fd), last = Buffer.alloc(1);
      const torn = size > 0 && fs.readSync(fd, last, 0, 1, size - 1) === 1 && last[0] !== 10;
      fs.writeSync(fd, `${torn ? "\n" : ""}${JSON.stringify(out)}\n`);
    } finally { fs.closeSync(fd); }
    this.lastRec = rec;
    return out;
  }

  dayFiles() { return list(this.recordsDir).filter((e) => DAY_FILE.test(e.name)).map((e) => path.join(this.recordsDir, e.name)); }

  records({ from = 0, to = Infinity } = {}) {
    const out = [];
    for (const file of this.dayFiles()) {
      for (const line of (text(file) ?? "").split("\n")) {
        const r = parse(line);
        if (r && r.rec >= from && r.rec < to) out.push(r);
      }
    }
    return out.sort((a, b) => a.rec - b.rec);
  }

  readState() {
    const body = text(this.stateFile);
    if (body == null) return emptyState();
    try {
      const s = JSON.parse(body);
      if (!s || typeof s !== "object" || Array.isArray(s)) throw new Error("not an object");
      return { ...emptyState(), ...s };
    } catch (e) {
      // kept for the person to look at; a standup must not be blocked by it
      fs.renameSync(this.stateFile, `${this.stateFile}.bad`);
      this.log(`secretary: state.json is unreadable (${e.message}), kept as state.json.bad`);
      return emptyState();
    }
  }

  writeState(state) { put(this.stateFile, JSON.stringify(state, null, 2)); }
  /** Where the agents were last (see Recorder), an object by address; null when nothing was saved yet. Throws when it can't be used. */
  readPlaces() {
    const body = text(this.placesFile);
    if (body == null) return null;
    const all = JSON.parse(body), num = Number.isFinite;
    const ok = (e) => e && (e.room === null || typeof e.room === "string") && (e.created === null || num(e.created)) && num(e.movedAt) && num(e.clock);
    if (!all || typeof all !== "object" || Array.isArray(all) || !Object.values(all).every(ok)) throw new Error("not a list of places");
    return all;
  }
  writePlaces(places) { put(this.placesFile, JSON.stringify(places)); }
  /** A file the office writes into the agent's folder; name may have folders in it. */
  writeHome(name, body) { put(path.join(this.home, name), body); }
  resetSoul(body) { put(path.join(this.home, "soul.md"), body); }
  clearMemory() { put(path.join(this.home, "memory.md"), ""); }

  /**
   * Deletes the records written before `before`, the standups but `keep`, and what the last one left. Each part is tried
   * whatever becomes of the others. Nothing has to be written for it, unless there are newer records.
   */
  clearRecords({ before = Infinity, keep = null } = {}) {
    let failed = null;
    const each = (things, fn) => { for (const x of things) try { fn(x); } catch (e) { failed ??= e; } };
    each([this.stateFile, `${this.stateFile}.bad`, `${this.stateFile}.tmp`], rm);
    each(list(this.recordsDir).map((e) => path.join(this.recordsDir, e.name)), (file) => {
      const kept = DAY_FILE.test(path.basename(file)) ? text(file).split("\n").filter((line) => parse(line)?.rec >= before) : [];
      if (kept.length) put(file, `${kept.join("\n")}\n`); else rm(file);
    });
    each(list(this.standups).filter((e) => e.name !== keep).map((e) => path.join(this.standups, e.name)), rm);
    if (failed) throw failed;
  }

  /** The standup folders without a report. */
  unfinished() { return list(this.standups).filter((e) => !fs.existsSync(path.join(this.standups, e.name, "report.md"))).map((e) => e.name); }

  /** What the standups were made from: only their reports stay, and nothing of those in `gone`. */
  clearWork({ keep = null, gone = [] } = {}) {
    for (const e of list(this.standups)) {
      if (e.name === keep) continue;
      const dir = path.join(this.standups, e.name), files = e.isDirectory() ? list(dir).map((f) => f.name) : [];
      if (gone.includes(e.name) || !files.includes("report.md")) rm(dir);
      else for (const f of files) if (f !== "report.md") rm(path.join(dir, f));
    }
  }

  // records: gone after KEEP_MS, but never while newer than the last cutoff (no standup yet: cutoff is null).
  // standups: only report.md once it can't be replaced, and that for KEEP_MS.
  // keep: the id of the standup in progress, which may sit at the pick step for hours.
  prune({ cutoff, keep = null }) {
    const old = this.now() - KEEP_MS;
    for (const e of list(this.recordsDir)) if (e.name.endsWith(".tmp")) rm(path.join(this.recordsDir, e.name));   // a rewrite cut short
    for (const file of this.dayFiles()) {
      const lines = (text(file) ?? "").split("\n").filter(Boolean);
      const kept = lines.filter((line) => { const r = parse(line); return r && (r.rec >= old || (cutoff != null && r.rec >= cutoff)); });
      if (!kept.length) rm(file);
      else if (kept.length < lines.length) put(file, `${kept.join("\n")}\n`);
    }
    for (const e of list(this.standups)) {
      if (e.name === keep) continue;
      const dir = path.join(this.standups, e.name);
      if (!e.isDirectory()) { rm(dir); continue; }
      // by the files, not the folder: removing files from it makes the folder look new again
      const files = list(dir).map((f) => f.name);
      const touched = files.length ? Math.max(...files.map((f) => fs.lstatSync(path.join(dir, f)).mtimeMs)) : fs.statSync(dir).mtimeMs;
      const age = this.now() - touched;
      if (age <= REPLACE_MS) continue;
      for (const f of files) if (f !== "report.md") rm(path.join(dir, f));
      if (age > KEEP_MS || !files.includes("report.md")) rm(dir);
    }
  }
}
