import "./zh.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { roomsFromRaw as roomsFrom } from "./over-herdr.js";

const fx = (n) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8"));
const terminals = fx("core-snapshot.json");
const local = fx("doc-local.json").value;
const remote = fx("doc-remote.json").value;
const machines = [{ name: "10.0.0.20", state: "connected" }];
const M = "10.0.0.20";
const run = (over = {}) => roomsFrom({ docs: { "": local, [M]: remote }, terminals, machines, ...over });

test("remote space ids are prefixed with the machine", () => {
  const { rooms } = run();
  const l = rooms.find((r) => r.id === local.spaces[0].id);
  assert.equal(l.machine, null);
  assert.equal(l.online, true);
  for (const s of remote.spaces) {
    const r = rooms.find((x) => x.id === `${M}/${s.id}`);
    assert.ok(r, s.id);
    assert.equal(r.machine, M);
    assert.equal(r.tabs.length, s.tabs.length);
    assert.equal(r.tabs[0].id, `${M}/${s.tabs[0].id}`);
  }
  assert.equal(rooms.length, local.spaces.length + remote.spaces.length);
});

test("a terminal with herdr.space label lands in that room; without status it is a shell", () => {
  const { people, shells } = run();
  const t5 = people.find((p) => p.address === `${M}/t5`);
  assert.equal(t5.room, `${M}/sp78797c904c02314f85456da80b6ec873`);
  assert.equal(t5.tab, `${M}/tb2c838e72a7a3ebb72464b3251db4461c`);
  const t14 = shells.find((s) => s.address === `${M}/t14`);
  assert.equal(t14.room, `${M}/sp78797c904c02314f85456da80b6ec873`);
  assert.ok(!people.some((p) => p.address === `${M}/t14`));
  // finished terminals are neither
  assert.ok(![...people, ...shells].some((x) => x.address === `${M}/t13`));
  assert.equal(people.find((p) => p.address === "t7").state, "working");
});

test("done with herdr.seen >= turn is idle; done with seen < turn stays done", () => {
  const base = terminals.find((t) => t.address === `${M}/t5`);
  const mk = (seen) => [{ ...base, labels: { ...base.labels, "herdr.seen": String(seen) } }];
  const p = (seen) => run({ terminals: mk(seen) }).people[0];
  assert.equal(p(23).state, "idle");
  assert.equal(p(24).state, "idle");
  assert.equal(p(22).state, "done");
  assert.equal(p(22).seenTurn, 22);
  assert.equal(p(22).turn, 23);
  const none = { ...base, labels: { "herdr.space": base.labels["herdr.space"] } };
  assert.equal(run({ terminals: [none] }).people[0].state, "done");
});

test("sub-agent sits in its parent's room", () => {
  const parent = terminals.find((t) => t.address === `${M}/t5`);
  const child = { ...parent, address: `${M}/t99`, parent: "t5", labels: {}, status: { app: "claude-code", state: "working" } };
  const { people } = run({ terminals: [parent, child] });
  const c = people.find((p) => p.address === `${M}/t99`);
  assert.equal(c.room, `${M}/${parent.labels["herdr.space"]}`);
  assert.equal(c.tab, `${M}/${parent.labels["herdr.tab"]}`);
  assert.equal(c.parent, `${M}/t5`);
});

test("name: labels.display > non-numeric tab name > title > address", () => {
  const base = terminals.find((t) => t.address === `${M}/t5`);
  const sp = base.labels["herdr.space"], tb = base.labels["herdr.tab"];
  const named = structuredClone(remote);
  const tab = named.spaces.find((s) => s.id === sp).tabs.find((t) => t.id === tb);
  const nm = (t, v) => run({ terminals: [t], docs: { "": local, [M]: v } }).people[0].name;
  tab.name = "fix login";
  assert.equal(nm(base, named), "fix login");
  assert.equal(nm({ ...base, labels: { ...base.labels, "herdr.display": "x" } }, named), "x");
  assert.equal(nm({ ...base, labels: { ...base.labels, display: "Bob" } }, named), "Bob");
  tab.name = "2";
  assert.equal(nm(base, named), base.title);
  assert.equal(nm({ ...base, title: "" }, named), `${M}/t5`);
});

test("machine offline keeps its rooms with online:false", () => {
  const { rooms } = run({ machines: [{ name: M, state: "unreachable" }] });
  const rs = rooms.filter((r) => r.machine === M);
  assert.equal(rs.length, remote.spaces.length);
  assert.ok(rs.every((r) => r.online === false));
  const gone = run({ machines: [] }).rooms.filter((r) => r.machine === M);
  assert.ok(gone.every((r) => r.online === false));
});

// ---- Fix 2b: room names for unnamed spaces ----
const sp = (over = {}, term = "t1") => ({
  id: "sp1", name: "", folder: "",
  tabs: [{ id: "tb1", name: "", root: { type: "row", children: [{ type: "block", content: { terminal: term } }] } }],
  ...over,
});
const nameOf = (space, terms, machine = "") => {
  const r = roomsFrom({ docs: { [machine]: { spaces: [space] } }, terminals: terms, machines: [{ name: "vps", state: "connected" }] });
  return r.rooms[0].name;
};
const term = (address, cwd, fg) => ({ address, state: "live", cwd, ...(fg ? { foreground: { cwd: fg } } : {}), labels: {} });

test("room name: named space keeps its name", () => {
  assert.equal(nameOf(sp({ name: "我的房间" }), [term("t1", "/x/proj")]), "我的房间");
});
test("room name: unnamed takes basename of first terminal foreground.cwd", () => {
  assert.equal(nameOf(sp(), [term("t1", "/a/shell", "/a/work/shinazabu")]), "shinazabu");
});
test("room name: falls back to terminal cwd without foreground", () => {
  assert.equal(nameOf(sp(), [term("t1", "/a/work/other")]), "other");
});
test("room name: home directory is ~", async () => {
  const os = await import("node:os");
  assert.equal(nameOf(sp(), [term("t1", os.homedir())]), "~");
  assert.equal(nameOf(sp({ folder: "/home/demo" }, "t9"), [], "vps"), "~");
});
test("room name: no terminal and empty folder is ~; folder basename otherwise", () => {
  assert.equal(nameOf(sp(), []), "~");
  assert.equal(nameOf(sp({ folder: "/a/b/folder-name" }), []), "folder-name");
});
test("room folder: a closed first terminal gives way to the next live one, not to the folder the space was made in", () => {
  const block = (terminal) => ({ type: "block", content: { terminal } });
  const space = sp({ folder: "/w/renamed-away", tabs: [
    { id: "tb1", name: "", root: { type: "row", children: [block("t1"), block("t2")] } },
    { id: "tb2", name: "", root: { type: "row", children: [block("t3")] } },
  ] });
  const room = (terms) => roomsFrom({ docs: { "": { spaces: [space] } }, terminals: terms }).rooms[0];
  const closed = { ...term("t1", "/w/old"), state: "finished" };
  assert.equal(room([closed, term("t3", "/w/now")]).folder, "/w/now", "another tab");
  assert.equal(room([closed, term("t3", "/w/now")]).name, "now");
  assert.equal(room([term("t3", "/w/now"), term("t2", "/w/split")]).folder, "/w/split", "the same tab first");
  assert.equal(room([closed]).folder, "/w/renamed-away", "none live");
});
test("room name: remote first-terminal lookup uses machine prefix", () => {
  const terms = [term("t1", "/local/wrong"), term("vps/t1", "/home/u/code/right")];
  assert.equal(nameOf(sp(), terms, "vps"), "right");
  assert.equal(nameOf(sp(), [term("vps/t1", "/home/u")], "vps"), "~");
  assert.equal(nameOf(sp(), [term("vps/t1", "/Users/u")], "vps"), "~");
});

test("rooms: every shell in a space is an office terminal, except a starting agent and one that just was an agent", () => {
  const base = { state: "live", labels: { "herdr.space": local.spaces[0].id } };
  const { shells, people } = roomsFrom({
    docs: { "": local }, machines: [],
    terminals: [
      { ...base, address: "t1", labels: { ...base.labels, "shinazabu.embedded": "1" } },
      { ...base, address: "t2", argv: ["/bin/zsh", "-l"] },
      { ...base, address: "t4", argv: ["sh", "-c", "launch", "exec claude", "claude", "claude"] },
      { ...base, address: "t5", argv: ["/bin/zsh", "-l"] },
      { state: "live", address: "t6", labels: {} },
      { ...base, address: "t3", status: { state: "idle", app: "claude" }, labels: { ...base.labels, "shinazabu.embedded": "1" } },
    ],
    wasAgent: new Set(["t1", "t5"]),
  });
  const embedded = Object.fromEntries(shells.map((s) => [s.address, s.embedded]));
  assert.deepEqual(embedded, { t1: true, t2: true, t4: false, t5: false }, "t6 is in no space");
  assert.ok(people.some((p) => p.address === "t3") && !shells.some((s) => s.address === "t3"));
});

test("a person carries when their terminal was made, null when the core does not say", () => {
  assert.equal(run().people.find((p) => p.address === "t7").created, terminals.find((x) => x.address === "t7").created_ms);
  const old = terminals.map(({ created_ms, ...x }) => x);
  assert.ok(run({ terminals: old }).people.every((p) => p.created === null));
});

// the secretary's terminal is its own part of the world: counts, floors and lists never see it
const SEC = "shinazabu.secretary";
const sec = (over = {}) => ({ address: "s1", state: "live", labels: { [SEC]: "abc123def456" }, status: { app: "claude-code", state: "idle" }, turn: 2, status_ms: 10, created_ms: 5, title: "Claude Code", ...over });

test("secretary: the labelled terminal with this office's key is in no list", () => {
  const r = run({ terminals: [sec()], secretaryKey: "abc123def456" });
  assert.deepEqual([r.people, r.shells], [[], []]);
  assert.deepEqual(r.secretary, {
    address: "s1", room: null, tab: null, name: "秘书", app: "claude-code", state: "idle", seenTurn: 0, turn: 2,
    since: 10, created: 5, parent: null, activity: null, title: "Claude Code", background: null, kind: "secretary",
  });
  // seen and background turns count for it as for anyone
  assert.equal(run({ terminals: [sec({ status: { app: "claude-code", state: "done" } })], secretaryKey: "abc123def456" }).secretary.state, "done");
  assert.equal(run({ terminals: [sec({ labels: { [SEC]: "abc123def456", "herdr.seen": "2" }, status: { app: "claude-code", state: "done" } })], secretaryKey: "abc123def456" }).secretary.state, "idle");
});

test("secretary: another office's is in no list and is not this one's; a shell or none at all is null", () => {
  for (const secretaryKey of ["000000000000", undefined]) {
    const r = run({ terminals: [sec()], secretaryKey });
    assert.deepEqual([r.people, r.shells, r.secretary], [[], [], null]);
  }
  const shell = run({ terminals: [sec({ status: null, labels: { [SEC]: "abc123def456", "herdr.space": local.spaces[0].id } })], secretaryKey: "abc123def456" });
  assert.deepEqual([shell.people, shell.shells, shell.secretary], [[], [], null]);
  assert.equal(run().secretary, null);
});

test("secretary: its child agents and shells, at any depth, are in none of the lists", () => {
  const space = { "herdr.space": local.spaces[0].id };
  const terms = [
    sec(), sec({ address: "c1", parent: "s1", labels: space }),
    sec({ address: "c2", parent: "c1", labels: space }), sec({ address: "c3", parent: "s1", labels: space, status: null }),
  ];
  for (const secretaryKey of ["abc123def456", "000000000000"]) {
    const r = run({ terminals: terms, secretaryKey });
    assert.deepEqual([r.people, r.shells], [[], []]);
    assert.equal(r.secretary?.address ?? null, secretaryKey === "abc123def456" ? "s1" : null);
  }
});

test("secretary: one on another machine with the same key is not this office's; what an ended one started is still in no list", () => {
  assert.equal(run({ terminals: [sec({ address: "vps/s1" })], secretaryKey: "abc123def456" }).secretary, null);
  const child = { address: "c1", state: "live", parent: "s1", labels: {}, status: { app: "codex", state: "working" }, turn: 1 };
  assert.deepEqual(run({ terminals: [sec({ state: "finished" }), child], secretaryKey: "abc123def456" }).people, []);
});
