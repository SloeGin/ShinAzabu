import "./zh.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { roomsFrom } from "../src/model/rooms.js";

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
