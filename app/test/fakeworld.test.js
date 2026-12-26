// The fake world's mods (shots, the mod kit's preview).
import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { fakeMods, fakeOps, demoWorld, busyWorld, welcomeWorld, withWalkIn } from "../renderer/fakeworld.js";

test("fakeMods: a preview mod in the near plot with its state and unread entries; no opts keeps hello-fax", () => {
  const [m, ...rest] = fakeMods({ id: "google-chat", state: "unread", unread: 3 });
  assert.equal(rest.length, 0);
  assert.equal(m.id, "google-chat"); assert.equal(m.area, "near"); assert.equal(m.state, "unread");
  assert.equal(m.unread, 3); assert.equal(m.entries.length, 3);
  assert.equal(m.enabled, true); assert.equal(m.status, "running");
  assert.deepEqual(fakeMods({ id: "x", state: "idle", unread: 0 })[0].entries, []);
  assert.deepEqual(fakeMods().map((x) => x.id), ["hello-fax"]);
});

const until = async (fn, ms = 6000) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 20)); } };
function env(world = demoWorld()) {
  const ref = { w: world };
  const ops = fakeOps(() => ref.w, () => {}, { setWorld: (w) => { ref.w = w; } });
  const standup = () => ref.w.secretary.standup;
  return { ref, ops, standup };
}

test("fake worlds: demo and busy have an enabled secretary with a sample standup; welcome has none", () => {
  assert.equal(welcomeWorld().secretary, undefined);
  for (const w of [demoWorld(), busyWorld()]) {
    const s = w.secretary, rooms = new Map(w.rooms.map((r) => [r.id, r.name]));
    assert.equal(s.enabled, true); assert.equal(s.status, "ready"); assert.equal(s.error, null);
    assert.equal(s.person.kind, "secretary"); assert.equal(s.person.room, null); assert.ok(s.person.posts > 0);
    assert.ok(!w.people.some((p) => p.address === s.person.address), "not one of the people");
    assert.ok(Object.keys(s.spaces).length >= 3 && Object.keys(s.spaces).every((id) => rooms.has(id)));
    const u = s.standup;
    assert.equal(u.phase, "picking"); assert.equal(u.unseen, true);
    assert.ok(new Set(u.items.map((x) => x.room)).size >= 3, "several spaces");
    assert.deepEqual([...new Set(u.items.map((x) => x.status))].sort(), ["done", "open"]);
    for (const x of u.items) { assert.equal(x.space, rooms.get(x.room)); assert.ok(Object.hasOwn(s.spaces, x.room)); assert.ok(x.id && x.title && x.refs.length); }
    assert.ok(u.leftOut.some((x) => x.line) && u.leftOut.some((x) => x.line === ""));
    assert.equal(withWalkIn(w).secretary, s);
  }
  assert.deepEqual(demoWorld(), demoWorld(), "deterministic");
});

test("fake ops: a sample standup walks from prepare to ready", async () => {
  const { ref, ops, standup } = env();
  assert.equal(await ops("secretary_standup", { do: "prepare" }), null);
  assert.equal(standup().phase, "collecting");
  await until(() => standup().phase === "listing");
  assert.equal(ref.w.secretary.person.state, "working");
  await until(() => standup().phase === "picking");
  assert.equal(standup().unseen, true);
  await ops("secretary_standup", { do: "seen" });
  assert.equal(standup().unseen, false);
  await assert.rejects(ops("secretary_standup", { do: "report", ids: [] }), /至少选一个/);
  await assert.rejects(ops("secretary_standup", { do: "report", ids: ["nope"] }), /没有这个条目/);
  await assert.rejects(ops("secretary_standup", { do: "drop", itemId: standup().items.find((x) => x.status === "done").id }), /没做完/);
  await assert.rejects(ops("secretary_standup", { do: "retry" }), /重试/);
  await assert.rejects(ops("secretary_standup", { do: "what" }), /prepare/);
  const open = standup().items.find((x) => x.status === "open");
  await ops("secretary_standup", { do: "drop", itemId: open.id });
  assert.ok(!standup().items.some((x) => x.id === open.id));
  await ops("secretary_standup", { do: "report", ids: [standup().items[0].id] });
  assert.equal(standup().phase, "reporting");
  await until(() => standup().phase === "ready");
  assert.match(standup().report, /^## /);
  assert.ok(standup().report.includes(standup().items[0].title), "from the ticked items");
  assert.ok(!standup().report.includes(standup().items[1].title));
  assert.equal(standup().unseen, true);
  assert.equal(ref.w.secretary.person.state, "idle");
  await assert.rejects(ops("secretary_standup", { do: "report", ids: [standup().items[0].id] }), /没有等待选择/);
});

test("fake ops: the secretary's settings, spaces and clears behave like the backend's", async () => {
  const { ref, ops, standup } = env();
  const s = () => ref.w.secretary;
  await assert.rejects(ops("secretary_set", { app: "vim" }), /不支持/);
  await assert.rejects(ops("secretary_set", { enabled: "yes" }), /true or false/);
  await assert.rejects(ops("secretary_space", { roomId: standup().items[0].room, allowed: 1 }), /true or false/);
  await assert.rejects(ops("secretary_space", { roomId: "nowhere", allowed: true }), /未知房间/);
  await assert.rejects(ops("secretary_clear", { what: "all" }), /soul/);
  await assert.rejects(ops("secretary_open", { what: "x" }), /folder/);
  const id = standup().items[0].room;
  await ops("secretary_space", { roomId: id, allowed: false });
  assert.equal(Object.hasOwn(s().spaces, id), false);
  assert.equal(standup().phase, "idle", "a standup in progress is given up");
  await ops("secretary_standup", { do: "prepare" });
  await until(() => standup().phase === "picking");
  assert.ok(standup().items.length && !standup().items.some((x) => x.room === id));
  for (const room of Object.keys(s().spaces)) await ops("secretary_space", { roomId: room, allowed: false });
  await ops("secretary_standup", { do: "prepare" });
  assert.equal(standup().empty, "no-spaces");
  await ops("secretary_clear", { what: "records" });
  assert.equal(standup().empty, null);
  await ops("secretary_set", { enabled: false });
  assert.equal(s().enabled, false); assert.equal(s().status, "off"); assert.equal(s().person, null); assert.equal(s().standup, null);
  await assert.rejects(ops("secretary_standup", { do: "prepare" }), /秘书没有打开/);
  await assert.rejects(ops("secretary_space", { roomId: id, allowed: true }), /秘书没有打开/);
  await ops("secretary_set", { app: "codex" });
  assert.equal(s().app, "codex"); assert.equal(s().person, null);
  await ops("secretary_set", { enabled: true });
  assert.equal(s().status, "starting");
  await until(() => s().status === "ready");
  assert.equal(s().person.app, "codex");
  assert.equal(standup().phase, "idle");
});

test("fake ops: posts and reply find the secretary by address; other ops on people do not", async () => {
  const { ref, ops } = env();
  const a = ref.w.secretary.person.address;
  const posts = await ops("posts", { address: a });
  assert.ok(posts.length >= 3);
  assert.ok((await ops("reply", { address: a })).markdown);
  await assert.rejects(ops("rename", { address: a, name: "x" }), /unknown person/);
  await assert.rejects(ops("dismiss", { address: a }), /unknown terminal/);
});

test("fake ops: a world with no secretary refuses their ops", async () => {
  const { ops } = env(welcomeWorld());
  await assert.rejects(ops("secretary_set", { app: "claude" }), /秘书/);
});

test("fake ops: sealed and deleted items do not come back", async () => {
  const { ref, ops, standup } = env();
  const prepare = async () => { await ops("secretary_standup", { do: "prepare" }); await until(() => standup().phase !== "collecting" && standup().phase !== "listing"); };
  const id = standup().items[0].room, others = standup().items.filter((x) => x.room !== id).length;
  await ops("secretary_space", { roomId: id, allowed: false });
  await ops("secretary_space", { roomId: id, allowed: true });
  await prepare();
  assert.equal(standup().items.length, others, "only what is newer than the space's allowedAt");
  assert.ok(![...standup().items, ...standup().leftOut].some((x) => x.room === id || x.space === ref.w.rooms.find((r) => r.id === id).name));
  await ops("secretary_clear", { what: "records" });
  await prepare();
  assert.equal(standup().phase, "idle"); assert.equal(standup().empty, "nothing");
});

test("fake ops: secretary_watch is taken; the last report's time stays through the next standup", async () => {
  let w = demoWorld(); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const req = fakeOps(() => w, () => {}, { setWorld: (x) => { w = x; }, modEvery: 0 }), u = () => w.secretary.standup;
  assert.equal(await req("secretary_watch", { on: true }), null);
  await assert.rejects(req("secretary_watch", { on: "yes" }));
  await req("secretary_standup", { do: "report", ids: [u().items[0].id] }); await wait(1000);
  const { madeAt, from } = u(); assert.ok(madeAt);
  await req("secretary_standup", { do: "prepare" });
  assert.deepEqual([u().phase, u().madeAt, u().from], ["collecting", madeAt, from]);
  await wait(1300); assert.deepEqual([u().phase, u().madeAt], ["picking", madeAt]);
  await req("secretary_clear", { what: "records" });
  assert.equal(u().madeAt, null);
});

test("fake ops: with nothing new the last report is back, and it is said", async () => {
  const { ref, ops, standup } = env();
  await ops("secretary_standup", { do: "report", ids: [standup().items[0].id] }); await until(() => standup().phase === "ready");
  const { report, id, madeAt, from, to } = standup();
  for (const r of Object.keys(ref.w.secretary.spaces)) { await ops("secretary_space", { roomId: r, allowed: false }); await ops("secretary_space", { roomId: r, allowed: true }); }
  await ops("secretary_standup", { do: "prepare" });
  const u = standup();
  assert.deepEqual([u.phase, u.empty, u.report, u.id, u.madeAt, u.from, u.to, u.unseen, u.items, u.leftOut], ["ready", "nothing", report, id, madeAt, from, to, false, [], []]);
});
