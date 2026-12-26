// What any Terminals (src/contracts/terminals.d.ts) has to do. make(seed) → { terminals, rooms() } with
//   seed.rooms: [{ id, machine, tabs: [[address, …], …] }]: rooms whose terminals are live
//   seed.gone: addresses that have finished, in no room;  seed.refuse: send answers { ok: false, reason: "draft" }
//   seed.down: there is no connection
// and rooms() → the ids the core has now. connected(seed) → a Terminals not started yet; seed.unlisted: a machine that answers
// without a list of rooms. echo() → a Terminals whose terminal "t9" prints "$ " when attached.
import test from "node:test";
import assert from "node:assert/strict";

export function contract(name, make, echo, connected) {
  const check = (what, fn) => test(`${name}: ${what}`, fn);
  const R1 = { id: "r1", machine: null, tabs: [["a1", "a2"], ["a3"]] }, V1 = { id: "vps/r1", machine: "vps", tabs: [["vps/b1"]] };
  const byAddress = async (t, address, all = true) => (await t.list({ all })).find((x) => x.address === address);

  check("list gives the live ones, with all the finished ones too", async () => {
    const { terminals } = await make({ rooms: [R1], gone: ["old"] });
    assert.deepEqual((await terminals.list()).map((x) => x.address).sort(), ["a1", "a2", "a3"]);
    assert.equal((await byAddress(terminals, "old")).life, "finished");
  });

  check("run starts one in no room, with its marks", async () => {
    const { terminals } = await make({});
    const { address } = await terminals.run({ argv: ["x"], cwd: "/w", marks: { secretary: "k" }, keep: true });
    const x = await byAddress(terminals, address, false);
    assert.deepEqual([x.room, x.marks, x.argv, x.cwd], [null, { secretary: "k" }, ["x"], "/w"]);
  });

  check("addToRoom starts one in a tab of its own, on the room's machine", async () => {
    const { terminals } = await make({ rooms: [R1, V1] });
    const { address } = await terminals.addToRoom("vps/r1", { cwd: "/w", name: "Ann", marks: { embedded: true } });
    const x = await byAddress(terminals, address), b1 = await byAddress(terminals, "vps/b1");
    assert.match(address, /^vps\//);
    assert.deepEqual([x.room, x.name, x.marks], ["vps/r1", "Ann", { embedded: true }]);
    assert.ok(x.tab?.startsWith("vps/") && x.tab !== b1.tab);
  });

  check("addToRoom with an unknown room rejects and leaves no terminal behind", async () => {
    const { terminals } = await make({ rooms: [R1] });
    await assert.rejects(terminals.addToRoom("nope", { cwd: "/w" }));
    assert.equal((await terminals.list({ all: true })).length, 3);
  });

  check("createRoom makes a room with one terminal", async () => {
    const { terminals, rooms } = await make({ rooms: [R1] });
    const { address, room } = await terminals.createRoom({ machine: "vps", folder: "/f", name: "New", argv: ["x"], terminalName: "Bo" });
    const x = await byAddress(terminals, address);
    assert.match(room, /^vps\//);
    assert.deepEqual([x.room, x.name], [room, "Bo"]);
    assert.ok(rooms().includes(room));
  });

  check("closeRoom ends the live terminals of that room only, and the room goes; a second time there is nothing", async () => {
    const { terminals, rooms } = await make({ rooms: [R1, V1] });
    assert.deepEqual(await terminals.closeRoom("r1"), { closed: 3 });
    assert.deepEqual((await terminals.list()).map((x) => x.address), ["vps/b1"]);
    assert.deepEqual(rooms(), ["vps/r1"]);
    assert.deepEqual(await terminals.closeRoom("r1"), { closed: 0 });
  });

  check("mark changes the given marks and keeps the others", async () => {
    const { terminals } = await make({ rooms: [R1] });
    await terminals.mark("a1", { seenTurn: 2 });
    await terminals.mark("a1", { embedded: true });
    await terminals.mark("a1", { seenTurn: 3, seenEnd: 9 });
    assert.deepEqual((await byAddress(terminals, "a1")).marks, { embedded: true, seenTurn: 3, seenEnd: 9 });
  });

  check("rename: the tab gets the name only with its first terminal", async () => {
    const { terminals } = await make({ rooms: [R1] });
    assert.deepEqual(await terminals.rename("a1", "Ada"), { tab: true });
    assert.deepEqual(await terminals.rename("a2", "Bo"), { tab: false });
    assert.deepEqual([(await byAddress(terminals, "a1")).name, (await byAddress(terminals, "a2")).name], ["Ada", "Bo"]);
  });

  check("end, then remove", async () => {
    const { terminals } = await make({ rooms: [R1] });
    await terminals.end("a1");
    assert.equal((await terminals.look("a1")).life, "finished");
    await terminals.remove("a1");
    assert.equal(await byAddress(terminals, "a1"), undefined);
  });

  check("send passes on that the core refused the text; a missing terminal is not_found", async () => {
    const { terminals } = await make({ rooms: [R1], refuse: true });
    const r = await terminals.send("a1", "hi");
    assert.deepEqual([r.ok, r.reason], [false, "draft"]);
    await assert.rejects(terminals.send("zz", "hi"), (e) => e.kind === "not_found");
  });

  check("without a connection a request rejects as down, and says that it was not sent", async () => {
    const { terminals } = await make({ down: true });
    await assert.rejects(terminals.send("a1", "hi"), (e) => e.kind === "down" && e.unsent === true);
  });

  check("openStream: what comes together with the answer to open reaches a listener added before", async () => {
    const s = echo().openStream(), got = [];
    s.on("data", (d) => got.push(String(d)));
    const ended = new Promise((r) => s.on("end", r));
    await s.open({ address: "t9", cols: 80, rows: 24 });
    assert.deepEqual(got.slice(0, 1).concat(got.length ? [] : await new Promise((r) => s.once("data", (d) => r([String(d)])))), ["$ "]);
    s.close();
    assert.equal((await ended).reason, "detached");
  });

  check("start tells everything there is, then ready; and after that each change", async () => {
    const t = connected({ rooms: [R1, V1], unlisted: "box" }), heard = [];
    for (const what of ["machines", "terminals", "rooms", "terminal"]) t.on(what, (...a) => heard.push([what, ...a]));
    let ready = false;
    t.ready.then(() => { ready = true; });
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual([ready, heard], [false, []], "nothing before start");
    t.start();
    await t.ready;
    const told = (what, first) => heard.filter((h) => h[0] === what && (first === undefined || h[1] === first)).at(-1);
    assert.deepEqual(told("machines")[1].map((m) => [m.name, m.state]), [["vps", "connected"], ["box", "connected"]]);
    assert.deepEqual(told("terminals")[1].map((x) => x.address).sort(), ["a1", "a2", "a3", "vps/b1"]);
    assert.deepEqual(told("rooms", null)[2].map((r) => [r.id, r.tabs.map((tab) => tab.terminals)]), [["r1", R1.tabs]]);
    await new Promise((r) => setTimeout(r, 5));                    // the other machines may answer later
    assert.deepEqual(told("rooms", "vps")[2].map((r) => [r.id, r.machine]), [["vps/r1", "vps"]]);
    assert.equal(told("rooms", "box")[2], null, "answered, but has no list");
    const { address } = await t.run({ cwd: "/w" });
    assert.deepEqual([told("terminal", address)[2].address, told("terminal", address)[2].life], [address, "live"]);
    await t.end(address);
    await t.remove(address);
    assert.equal(told("terminal", address)[2], null);
    t.stop();
  });
}
