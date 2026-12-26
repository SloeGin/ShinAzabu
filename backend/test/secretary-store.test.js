import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store, KEEP_MS } from "../src/secretary/store.js";

const DAY = 86400_000, MIN = 60_000;
const NOW = new Date(2026, 11, 22, 12, 0).getTime();
const EMPTY = { last: null, open: [], dropped: [] };

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "office-secretary-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "secretary");
  const clock = { now: NOW };
  const open = () => new Store({ dir, now: () => clock.now });
  const store = open();
  store.ensure({ soul: "default soul" });
  return { dir, clock, store, open };
}
const mode = (p) => fs.statSync(p).mode & 0o777;
const dayFile = (dir, name = "2026-12-22") => path.join(dir, "records", `${name}.jsonl`);
const read = (p) => fs.readFileSync(p, "utf8");
const age = (p, at) => fs.utimesSync(p, at / 1000, at / 1000);
function standup(store, id, at, names = ["material.md", "items.json", "selection.json", "report.md"]) {
  const d = store.standupDir(id);
  fs.mkdirSync(d, { recursive: true });
  for (const n of names) { fs.writeFileSync(path.join(d, n), n); age(path.join(d, n), at); }
  age(d, at);
  return d;
}

test("store: the folder holds home/, records/ and the two files of the secretary", (t) => {
  const { dir, store } = setup(t);
  assert.equal(store.home, path.join(dir, "home"));
  assert.equal(store.standupDir("s1"), path.join(dir, "home", "standup", "s1"));
  assert.equal(read(path.join(store.home, "soul.md")), "default soul");
  assert.equal(read(path.join(store.home, "memory.md")), "");
  for (const d of [dir, store.home, path.join(dir, "records"), path.join(store.home, "standup")]) assert.equal(mode(d), 0o700, d);
  for (const f of ["soul.md", "memory.md"]) assert.equal(mode(path.join(store.home, f)), 0o600, f);
});

test("store: ensure never overwrites soul.md or memory.md", (t) => {
  const { store } = setup(t);
  fs.writeFileSync(path.join(store.home, "soul.md"), "mine");
  fs.writeFileSync(path.join(store.home, "memory.md"), "kept");
  store.ensure({ soul: "default soul" });
  store.ensure();
  assert.equal(read(path.join(store.home, "soul.md")), "mine");
  assert.equal(read(path.join(store.home, "memory.md")), "kept");
});

test("store: records round-trip, rec only goes forward, one 0600 file per local day of rec", (t) => {
  const { dir, clock, store } = setup(t);
  const a = store.append({ at: NOW - 5000, kind: "done", text: "line one\nline two\n```\n" });
  const b = store.append({ at: NOW - 9000, kind: "prompt", text: "b" });   // happened earlier, written later
  clock.now = NOW - MIN;                                                   // the clock went back
  const c = store.append({ at: NOW, text: "c" });
  assert.equal(a.rec, NOW);
  assert.ok(b.rec > a.rec && c.rec > b.rec);
  assert.equal(new Set([a.id, b.id, c.id]).size, 3);
  assert.deepEqual(store.records(), [a, b, c]);
  assert.deepEqual(store.records({ from: b.rec, to: c.rec }), [b]);
  assert.equal(mode(path.join(dir, "records")), 0o700);
  assert.equal(mode(dayFile(dir)), 0o600);
  clock.now = NOW + DAY;
  const d = store.append({ text: "d" });
  assert.ok(read(dayFile(dir, "2026-12-23")).includes(d.id));
  assert.deepEqual(store.records(), [a, b, c, d]);
});

test("store: rec keeps going forward after a restart", (t) => {
  const { clock, store, open } = setup(t);
  store.append({ text: "a" });
  const b = store.append({ text: "b" });
  clock.now = NOW - DAY;
  assert.ok(open().append({ text: "c" }).rec > b.rec);
});

test("store: a half-written line loses nothing else", (t) => {
  const { dir, store } = setup(t);
  const a = store.append({ text: "a" });
  fs.appendFileSync(dayFile(dir), '{"id":"x","te');
  const b = store.append({ text: "b" });
  assert.deepEqual(store.records(), [a, b]);
});

test("store: state is replaced whole and stays 0600", (t) => {
  const { dir, store } = setup(t);
  assert.deepEqual(store.readState(), EMPTY);
  const s = { last: { id: "s1", from: 1, cutoff: 2, madeAt: 3, carriedIn: [] }, open: [{ id: "i1", title: "x" }], dropped: ["y"] };
  store.writeState(s);
  assert.deepEqual(store.readState(), s);
  assert.equal(mode(path.join(dir, "state.json")), 0o600);
  assert.ok(!fs.readdirSync(dir).some((n) => n.endsWith(".tmp")));
});

test("store: a corrupt state.json is set aside", (t) => {
  const { dir, store } = setup(t);
  for (const bad of ["{oops", "null", "[1]"]) {
    fs.writeFileSync(path.join(dir, "state.json"), bad);
    assert.deepEqual(store.readState(), EMPTY);
    assert.equal(read(path.join(dir, "state.json.bad")), bad);
    assert.ok(!fs.existsSync(path.join(dir, "state.json")));
  }
});

test("store: resetSoul and clearMemory replace the text", (t) => {
  const { store } = setup(t);
  fs.writeFileSync(path.join(store.home, "memory.md"), "notes");
  store.resetSoul("fresh");
  store.clearMemory();
  assert.equal(read(path.join(store.home, "soul.md")), "fresh");
  assert.equal(read(path.join(store.home, "memory.md")), "");
});

test("store: clearRecords drops records, standups and carried items, keeps soul and memory", (t) => {
  const { dir, store } = setup(t);
  store.append({ text: "a" });
  standup(store, "s1", NOW);
  store.writeState({ last: { id: "s1" }, open: [{ id: "i1" }], dropped: ["t"] });
  fs.writeFileSync(path.join(dir, "state.json.bad"), "old item text");
  fs.writeFileSync(path.join(store.home, "memory.md"), "notes");
  store.clearRecords();
  assert.deepEqual(store.records(), []);
  assert.deepEqual(store.readState(), EMPTY);
  assert.ok(!fs.existsSync(path.join(dir, "state.json")), "nothing has to be written for it");
  assert.deepEqual(fs.readdirSync(path.join(store.home, "standup")), []);
  assert.ok(!fs.existsSync(path.join(dir, "state.json.bad")));
  assert.equal(read(path.join(store.home, "soul.md")), "default soul");
  assert.equal(read(path.join(store.home, "memory.md")), "notes");
});

test("store: clearRecords again: only what is from before, and not the standup begun since", (t) => {
  const { clock, store } = setup(t);
  store.append({ text: "old" }); clock.now += 1000;
  const before = clock.now; store.append({ text: "new" });
  standup(store, "s1", NOW); standup(store, "s2", NOW);
  store.clearRecords({ before, keep: "s2" });
  assert.deepEqual(store.records().map((r) => r.text), ["new"]);
  assert.deepEqual(fs.readdirSync(path.join(store.home, "standup")), ["s2"]);
});

test("store: next is later than every record, the cutoff and what was reached, also with the clock set back", (t) => {
  const { clock, store } = setup(t);
  assert.equal(store.next(), clock.now);
  store.writeState({ last: { id: "x", cutoff: NOW + 5000 }, open: [], dropped: [] });
  const again = new Store({ dir: store.dir, now: () => clock.now });
  assert.equal(again.next(), NOW + 5001);
  again.reach(NOW + 9000);
  assert.deepEqual([again.append({ text: "a" }).rec, again.next()], [NOW + 9001, NOW + 9002]);
});

test("store: prune drops records older than 30 days, never those since the cutoff", (t) => {
  const { dir, clock, store } = setup(t);
  assert.equal(KEEP_MS, 30 * DAY);
  clock.now = NOW - 40 * DAY; store.append({ text: "forty" });
  clock.now = NOW - 31 * DAY; const before = store.append({ text: "before" });
  const after = store.append({ text: "after" });
  clock.now = NOW - DAY; const fresh = store.append({ text: "fresh" });
  clock.now = NOW;
  store.prune({ cutoff: after.rec });
  assert.deepEqual(store.records(), [after, fresh]);
  assert.ok(before.rec < after.rec);
  assert.equal(fs.readdirSync(path.join(dir, "records")).length, 2);   // the emptied day is gone
  assert.equal(mode(dayFile(dir, "2026-11-21")), 0o600);
  store.prune({ cutoff: null });                                       // no standup yet: age alone decides
  assert.deepEqual(store.records(), [fresh]);
});

test("store: prune removes the temp file an office that died left among the records", (t) => {
  const { dir, store } = setup(t);
  fs.writeFileSync(`${dayFile(dir)}.tmp`, "record text");
  store.prune({ cutoff: null });
  assert.deepEqual(fs.readdirSync(path.join(dir, "records")), []);
});

test("store: prune keeps only report.md of an old standup, and that for 30 days", (t) => {
  const { store } = setup(t);
  const live = standup(store, "live", NOW - 29 * MIN);
  const done = standup(store, "done", NOW - 31 * MIN);
  const failed = standup(store, "failed", NOW - 31 * MIN, ["material.md"]);
  const gone = standup(store, "gone", NOW - 31 * DAY, ["report.md"]);
  store.prune({ cutoff: null });
  assert.equal(fs.readdirSync(live).length, 4);
  assert.deepEqual(fs.readdirSync(done), ["report.md"]);
  assert.ok(!fs.existsSync(failed));
  assert.ok(!fs.existsSync(gone));
  store.prune({ cutoff: null });
  assert.deepEqual(fs.readdirSync(done), ["report.md"]);
});

test("store: prune leaves the standup named by keep completely alone", (t) => {
  const { store } = setup(t);
  const names = ["items.json", "material.md"];
  const live = standup(store, "live", NOW - 120 * MIN, names);
  store.prune({ cutoff: null, keep: "live" });
  assert.deepEqual(fs.readdirSync(live).sort(), names);
  store.prune({ cutoff: null });
  assert.ok(!fs.existsSync(live));
});

test("store: prune on a folder that was never made does nothing", (t) => {
  const { dir } = setup(t);
  const none = new Store({ dir: path.join(dir, "nope") });
  none.prune({ cutoff: null });
  assert.deepEqual(none.records(), []);
  assert.ok(!fs.existsSync(path.join(dir, "nope")));
});
