import { test } from "node:test";
import assert from "node:assert/strict";
import { Sync } from "../../examples/mods/google-chat/lib/sync.mjs";
import { ApiError } from "../../examples/mods/google-chat/lib/api.mjs";
import { AuthError } from "../../examples/mods/google-chat/lib/auth.mjs";

const ME = "users/1";
const T = (min) => new Date(Date.UTC(2026, 11, 20, 10, min)).toISOString();
const ms = (t) => Date.parse(t);

const msg = (space, id, sender, min, text = `text ${id}`, extra = {}) => ({
  name: `${space}/messages/${id}`,
  sender: { name: sender, type: "HUMAN" },
  createTime: T(min),
  text,
  ...extra,
});

/** A fake ChatApi over in-memory spaces, read states, messages, members and people. Records every call. */
function fakeApi() {
  const a = {
    calls: [],
    spaces: [],
    reads: {},
    msgs: {},
    memberLists: {},
    people: { "users/2": "Hana Sato", "users/3": "Ken Ito", "users/4": "Mei Abe" },
    fail: {}, // "op space" -> error to throw (once if .once)
    peopleCalls: [],
  };
  const check = (op, space) => {
    a.calls.push(`${op} ${space}`);
    for (const key of [`${op} ${space}`, `${op} *`]) {
      const e = a.fail[key];
      if (e) {
        if (e.once) delete a.fail[key];
        throw e;
      }
    }
  };
  a.listSpaces = async () => { check("listSpaces", ""); return a.spaces.map((s) => ({ ...s })); };
  a.readState = async (s) => { check("readState", s); return a.reads[s] ?? null; };
  a.setReadState = async (s, t) => { check("setReadState", s); a.reads[s] = t; return { lastReadTime: t }; };
  a.members = async (s) => { check("members", s); return a.memberLists[s] || []; };
  a.listMessages = async (s, { after, before, pageSize, desc, pageToken } = {}) => {
    check("listMessages", s);
    a.lastList = { space: s, after, before, pageSize, desc, pageToken };
    (a.lists ||= []).push(a.lastList);
    let list = (a.msgs[s] || []).slice().sort((x, y) => ms(x.createTime) - ms(y.createTime));
    if (after) list = list.filter((m) => ms(m.createTime) > ms(after));
    if (before) list = list.filter((m) => ms(m.createTime) < ms(before));
    if (desc) list.reverse();
    const start = pageToken ? Number(pageToken) : 0;
    const page = list.slice(start, start + pageSize);
    const next = start + pageSize < list.length ? String(start + pageSize) : null;
    return { messages: page.map((m) => structuredClone(m)), nextPageToken: next };
  };
  a.person = async (u) => {
    a.peopleCalls.push(u);
    check("person", u);
    return { name: a.people[u] ?? null, photoUrl: null };
  };
  return a;
}

function fakeTimers() {
  const t = { pending: [], cleared: 0 };
  t.setTimeout = (fn, delay) => { const h = { fn, delay }; t.pending.push(h); return h; };
  t.clearTimeout = (h) => { const i = t.pending.indexOf(h); if (i >= 0) { t.pending.splice(i, 1); t.cleared++; } };
  t.fire = () => t.pending.shift().fn();
  t.last = () => t.pending[t.pending.length - 1];
  return t;
}

function setup() {
  const api = fakeApi();
  const timers = fakeTimers();
  const changes = [];
  const signedOut = [];
  const logs = [];
  const sync = new Sync({
    api, me: ME, timers,
    onChange: (convs, info) => changes.push({ convs, fresh: info.fresh }),
    onSignedOut: (reason) => signedOut.push(reason),
    log: (line) => logs.push(line),
  });
  return { api, timers, changes, signedOut, logs, sync };
}

/** Three conversations: A (space, unread from users/2 and one own message), B (DM, read), C (group chat, unread). */
function world(api) {
  api.spaces = [
    { name: "spaces/A", spaceType: "SPACE", displayName: "Team", lastActiveTime: T(5) },
    { name: "spaces/B", spaceType: "DIRECT_MESSAGE", displayName: "", lastActiveTime: T(2) },
    { name: "spaces/C", spaceType: "GROUP_CHAT", displayName: "", lastActiveTime: T(4) },
  ];
  api.reads = { "spaces/A": T(1), "spaces/B": T(3), "spaces/C": T(0) };
  api.msgs = {
    "spaces/A": [msg("spaces/A", "a0", "users/2", 0), msg("spaces/A", "a1", "users/2", 2), msg("spaces/A", "a2", ME, 3), msg("spaces/A", "a3", "users/3", 5)],
    "spaces/B": [msg("spaces/B", "b1", "users/2", 2)],
    "spaces/C": [msg("spaces/C", "c1", "users/3", 4, "hello\nthere")],
  };
  api.memberLists = {
    "spaces/B": [{ name: ME, type: "HUMAN" }, { name: "users/2", type: "HUMAN" }],
    "spaces/C": [{ name: ME, type: "HUMAN" }, { name: "users/3", type: "HUMAN" }, { name: "users/4", type: "HUMAN" }, { name: "users/9", type: "BOT" }],
  };
}
const byId = (sync) => Object.fromEntries(sync.convs().map((c) => [c.id, c]));
const count = (api, prefix) => api.calls.filter((c) => c.startsWith(prefix)).length;

test("sync start: read state for every conversation once, messages only for those active after their read time", async () => {
  const { api, sync, changes, timers } = setup();
  world(api);
  sync.start();
  await sync.tick(); // the first round, already running
  assert.equal(count(api, "listSpaces"), 1);
  assert.deepEqual(api.calls.filter((c) => c.startsWith("readState")).sort(), ["readState spaces/A", "readState spaces/B", "readState spaces/C"]);
  // Unread counting reads A and C (active after their read time); B (read) only has its newest message fetched, once.
  assert.deepEqual(api.lists.filter((l) => l.pageSize === 100).map((l) => l.space).sort(), ["spaces/A", "spaces/C"]);
  assert.deepEqual(api.lists.filter((l) => l.pageSize !== 100), [{ space: "spaces/B", after: undefined, before: undefined, pageSize: 1, desc: true, pageToken: undefined }]);
  const c = byId(sync);
  // A: a1 and a3 from others after read time T(1); a2 is the person's own (sent from the phone) and never unread.
  assert.deepEqual(c["spaces/A"].unread.map((m) => m.name), ["spaces/A/messages/a1", "spaces/A/messages/a3"]);
  assert.equal(c["spaces/A"].last.name, "spaces/A/messages/a3");
  assert.equal(c["spaces/B"].unread.length, 0);
  assert.equal(c["spaces/C"].unread.length, 1);
  assert.deepEqual(sync.convs().map((x) => x.id), ["spaces/A", "spaces/C", "spaces/B"], "by last activity");
  assert.equal(changes.length, 2, "reported, then again with the read conversations' newest messages");
  assert.deepEqual(changes[0].fresh, [], "nothing is fresh at start");
  assert.deepEqual(changes[1].fresh, []);
  assert.equal(timers.pending.length, 1);
  assert.equal(timers.last().delay, 15000);
  assert.equal(sync.delay(), 15000);
  // Unread counting asks for at most 100 messages, newest first, after the read time.
  const counting = api.lists.find((l) => l.space === "spaces/A");
  assert.equal(counting.pageSize, 100);
  assert.equal(counting.desc, true);
});

test("sync names: a DM is the other person, a group chat first names; each person is looked up once", async () => {
  const { api, sync } = setup();
  world(api);
  await sync.tick();
  await sync.tick();
  const c = byId(sync);
  assert.equal(c["spaces/A"].name, "Team");
  assert.equal(c["spaces/B"].name, "Hana Sato");
  assert.equal(c["spaces/C"].name, "Ken and Mei");
  assert.equal(c["spaces/C"].kind, "GROUP_CHAT");
  assert.equal(c["spaces/C"].unread[0].sender.displayName, "Ken Ito", "senders carry names");
  assert.equal(c["spaces/A"].unread[0].sender.displayName, "Hana Sato");
  const counts = {};
  for (const u of api.peopleCalls) counts[u] = (counts[u] || 0) + 1;
  for (const [u, n] of Object.entries(counts)) assert.equal(n, 1, `${u} looked up once`);
  assert.ok(!api.peopleCalls.includes("users/9"), "bots are not looked up");
  assert.equal(count(api, "members"), 2, "members once per conversation; none for a named space");
});

test("sync tick: messages only where lastActiveTime moved; read state again only where there is unread", async () => {
  const { api, sync } = setup();
  world(api);
  await sync.tick();
  api.calls.length = 0;
  api.spaces[1].lastActiveTime = T(8); // B moved
  api.msgs["spaces/B"].push(msg("spaces/B", "b2", "users/2", 8, "new one"));
  await sync.tick();
  assert.deepEqual(api.calls.filter((c) => c.startsWith("listMessages")), ["listMessages spaces/B"]);
  assert.equal(api.lastList.after, T(3), "nothing loaded yet: only messages after the read time");
  // B now has unread too, so all three are read again.
  assert.deepEqual(api.calls.filter((c) => c.startsWith("readState")).sort(), ["readState spaces/A", "readState spaces/B", "readState spaces/C"]);
  api.calls.length = 0;
  api.reads["spaces/A"] = T(9); // read on another device
  api.reads["spaces/B"] = T(9);
  await sync.tick();
  assert.equal(count(api, "listMessages"), 0);
  assert.equal(byId(sync)["spaces/A"].unread.length, 0, "read elsewhere clears it here");
  api.calls.length = 0;
  await sync.tick();
  assert.deepEqual(api.calls.filter((c) => c.startsWith("readState")), ["readState spaces/C"], "only C still has unread");
  api.spaces[0].lastActiveTime = T(12);
  await sync.tick();
  assert.equal(api.lastList.space, "spaces/A");
  assert.equal(api.lastList.after, T(5), "after the last message seen");
});

test("sync fresh: only others' new messages after the first sync; own phone messages are never unread", async () => {
  const { api, sync, changes } = setup();
  world(api);
  await sync.tick();
  api.spaces[1].lastActiveTime = T(9);
  api.msgs["spaces/B"].push(msg("spaces/B", "b2", "users/2", 8, "from Hana"), msg("spaces/B", "b3", ME, 9, "my reply from the phone"));
  await sync.tick();
  const { fresh } = changes[changes.length - 1];
  assert.deepEqual(fresh.map((f) => f.msg.name), ["spaces/B/messages/b2"]);
  assert.equal(fresh[0].conv.id, "spaces/B");
  assert.equal(fresh[0].conv.name, "Hana Sato");
  assert.equal(fresh[0].msg.sender.displayName, "Hana Sato");
  const b = byId(sync)["spaces/B"];
  assert.deepEqual(b.unread.map((m) => m.name), ["spaces/B/messages/b2"]);
  assert.equal(b.last.name, "spaces/B/messages/b3");
  // Only the person's own message: no fresh, no unread.
  api.spaces[0].lastActiveTime = T(10);
  api.msgs["spaces/A"].push(msg("spaces/A", "a4", ME, 10));
  await sync.tick();
  assert.deepEqual(changes[changes.length - 1].fresh, []);
  assert.equal(byId(sync)["spaces/A"].unread.length, 2);
  // A conversation that appears after the first sync (a new DM) counts as fresh.
  api.spaces.push({ name: "spaces/D", spaceType: "DIRECT_MESSAGE", lastActiveTime: T(11) });
  api.memberLists["spaces/D"] = [{ name: ME, type: "HUMAN" }, { name: "users/4", type: "HUMAN" }];
  api.msgs["spaces/D"] = [msg("spaces/D", "d1", "users/4", 11, "hi")];
  await sync.tick();
  assert.deepEqual(changes[changes.length - 1].fresh.map((f) => f.msg.name), ["spaces/D/messages/d1"]);
});

test("sync: a 403 / 404 on one conversation drops it this round and the others still update (Review Focus 4)", async () => {
  const { api, sync, changes } = setup();
  world(api);
  api.fail["readState spaces/B"] = Object.assign(new ApiError(404, "NOT_FOUND"), { once: true });
  await sync.tick();
  assert.deepEqual(sync.convs().map((c) => c.id).sort(), ["spaces/A", "spaces/C"]);
  assert.equal(sync.delay(), 15000, "a gone conversation is not a failed round");
  api.spaces[0].lastActiveTime = T(9);
  api.spaces[2].lastActiveTime = T(9);
  api.msgs["spaces/A"].push(msg("spaces/A", "a9", "users/2", 9));
  api.msgs["spaces/C"].push(msg("spaces/C", "c9", "users/3", 9));
  api.fail["listMessages spaces/A"] = new ApiError(403, "PERMISSION_DENIED");
  const n = changes.length;
  await sync.tick();
  const c = byId(sync);
  assert.equal(c["spaces/A"], undefined, "A is dropped");
  assert.deepEqual(c["spaces/C"].unread.map((m) => m.name), ["spaces/C/messages/c1", "spaces/C/messages/c9"]);
  assert.ok(c["spaces/B"], "B is back once it answers again");
  assert.equal(sync.delay(), 15000);
  assert.deepEqual(changes.slice(n).flatMap((x) => x.fresh.map((f) => f.msg.name)), ["spaces/C/messages/c9"]);
});

test("sync: a conversation gone from spaces.list is dropped", async () => {
  const { api, sync } = setup();
  world(api);
  await sync.tick();
  api.spaces = api.spaces.filter((s) => s.name !== "spaces/A");
  await sync.tick();
  assert.deepEqual(sync.convs().map((c) => c.id).sort(), ["spaces/B", "spaces/C"]);
});

test("sync: a 5xx on one conversation leaves the others updated, retries it next round and backs off", async () => {
  const { api, sync } = setup();
  world(api);
  await sync.tick();
  api.spaces[0].lastActiveTime = T(9);
  api.spaces[2].lastActiveTime = T(9);
  api.msgs["spaces/A"].push(msg("spaces/A", "a9", "users/2", 9));
  api.msgs["spaces/C"].push(msg("spaces/C", "c9", "users/3", 9));
  api.fail["listMessages spaces/A"] = Object.assign(new ApiError(503), { once: true });
  await sync.tick();
  assert.equal(byId(sync)["spaces/C"].unread.length, 2);
  assert.equal(byId(sync)["spaces/A"].unread.length, 2, "A keeps what it had");
  assert.equal(sync.delay(), 30000);
  api.calls.length = 0;
  await sync.tick();
  assert.ok(api.calls.includes("listMessages spaces/A"), "A is fetched again");
  assert.equal(byId(sync)["spaces/A"].unread.length, 3);
  assert.equal(sync.delay(), 15000);
});

test("sync backoff: 429 / 5xx / network → 30, 60, 120, 240, 300, 300 s; a success returns to 15 s", async () => {
  const { api, sync, timers, logs } = setup();
  world(api);
  sync.start();
  await sync.tick();
  const seen = [];
  const errors = [new ApiError(429), new ApiError(500), new TypeError("fetch failed"), new ApiError(503), new ApiError(429), new ApiError(429)];
  for (const e of errors) {
    api.fail["listSpaces "] = e;
    await timers.fire();
    seen.push(timers.last().delay);
    assert.equal(sync.delay(), timers.last().delay);
  }
  assert.deepEqual(seen, [30000, 60000, 120000, 240000, 300000, 300000]);
  assert.equal(timers.pending.length, 1, "one timer at a time");
  delete api.fail["listSpaces "];
  await timers.fire();
  assert.equal(timers.last().delay, 15000);
  assert.equal(sync.delay(), 15000);
  assert.equal(byId(sync)["spaces/A"].unread.length, 2, "state kept through the failures");
  for (const line of logs) assert.doesNotMatch(line, /Hana|Team|text|spaces\//, "logs carry counts and codes only");
  assert.ok(logs.some((l) => /429/.test(l)));
});

test("sync: AuthError from the token source → onSignedOut(reason), polling stops (Review Focus 1)", async () => {
  const { api, sync, timers, signedOut, changes } = setup();
  world(api);
  sync.start();
  await sync.tick();
  api.fail["listSpaces "] = new AuthError("invalid_grant");
  await timers.fire();
  assert.deepEqual(signedOut, ["invalid_grant"]);
  assert.equal(timers.pending.length, 0, "no further polling");
  assert.deepEqual(sync.convs(), []);
  const n = api.calls.length;
  await sync.tick();
  assert.equal(api.calls.length, n, "a stopped sync makes no calls");
  assert.equal(signedOut.length, 1);
  assert.equal(changes.length, 2, "only the first round's reports");
});

test("sync: AuthError during one conversation's call also signs out", async () => {
  const { api, sync, signedOut, timers } = setup();
  world(api);
  api.fail["readState spaces/C"] = new AuthError("unauthorized");
  sync.start();
  await sync.tick();
  assert.deepEqual(signedOut, ["unauthorized"]);
  assert.equal(timers.pending.length, 0);
});

test("sync markRead: writes the newest message time and clears unread", async () => {
  const { api, sync, changes } = setup();
  world(api);
  await sync.tick();
  await sync.markRead("spaces/A");
  assert.equal(api.reads["spaces/A"], T(5));
  assert.ok(api.calls.includes("setReadState spaces/A"));
  assert.equal(byId(sync)["spaces/A"].unread.length, 0);
  assert.equal(byId(sync)["spaces/A"].lastReadTime, T(5));
  assert.deepEqual(changes[changes.length - 1].fresh, []);
  const n = changes.length;
  await sync.markRead("spaces/A"); // nothing newer: no write
  assert.equal(count(api, "setReadState"), 1);
  assert.equal(changes.length, n);
});

test("sync messages: the latest 50, oldest first; earlier pages 50 more", async () => {
  const { api, sync } = setup();
  world(api);
  api.msgs["spaces/B"] = Array.from({ length: 120 }, (_, i) => msg("spaces/B", `m${i}`, i % 2 ? ME : "users/2", i));
  api.spaces[1].lastActiveTime = T(119);
  await sync.tick();
  const first = await sync.messages("spaces/B");
  assert.equal(first.messages.length, 50);
  assert.equal(first.messages[0].name, "spaces/B/messages/m70");
  assert.equal(first.messages[49].name, "spaces/B/messages/m119");
  assert.equal(first.hasEarlier, true);
  assert.equal(first.messages[0].sender.displayName, "Hana Sato");
  const second = await sync.messages("spaces/B", { before: first.messages[0].createTime });
  assert.equal(second.messages[0].name, "spaces/B/messages/m20");
  assert.equal(second.messages[49].name, "spaces/B/messages/m69");
  assert.equal(second.hasEarlier, true);
  assert.deepEqual([api.lastList.pageSize, api.lastList.desc, api.lastList.before, api.lastList.pageToken], [50, true, T(70), undefined]);
  const third = await sync.messages("spaces/B", { before: second.messages[0].createTime });
  assert.equal(third.messages.length, 20);
  assert.equal(third.hasEarlier, false);
  assert.equal(byId(sync)["spaces/B"].last.name, "spaces/B/messages/m119");
});

test("sync stop: no more timers, a round in flight does not report", async () => {
  const { api, sync, timers, changes } = setup();
  world(api);
  sync.start();
  sync.stop();
  await sync.tick();
  assert.equal(timers.pending.length, 0);
  assert.equal(changes.length, 0);
});

test("sync fresh: a new message already read on another device in the same round is not fresh", async () => {
  const { api, sync, changes } = setup();
  world(api);
  await sync.tick();
  api.spaces[1].lastActiveTime = T(8);
  api.msgs["spaces/B"].push(msg("spaces/B", "b2", "users/2", 8));
  api.reads["spaces/B"] = T(8);
  await sync.tick();
  assert.deepEqual(changes[changes.length - 1].fresh, []);
  assert.equal(byId(sync)["spaces/B"].unread.length, 0);
});

for (const op of ["members", "readState"]) {
  test(`sync fresh: a conversation whose ${op} fails once at start does not report its old unread later`, async () => {
    const { api, sync, changes } = setup();
    world(api);
    api.fail[`${op} spaces/C`] = Object.assign(new ApiError(503), { once: true });
    await sync.tick();
    assert.equal(byId(sync)["spaces/C"], undefined);
    await sync.tick();
    assert.equal(byId(sync)["spaces/C"].unread.length, 1, "loaded now");
    assert.deepEqual(changes.flatMap((c) => c.fresh.map((f) => f.msg.name)), [], "the old unread is not fresh");
    api.spaces[2].lastActiveTime = T(9);
    api.msgs["spaces/C"].push(msg("spaces/C", "c9", "users/3", 9));
    await sync.tick();
    assert.deepEqual(changes[changes.length - 1].fresh.map((f) => f.msg.name), ["spaces/C/messages/c9"]);
  });
}

test("sync: a persistent 400 on one conversation is skipped without backoff; the others update", async () => {
  const { api, sync } = setup();
  world(api);
  await sync.tick();
  api.fail["listMessages spaces/A"] = new ApiError(400, "INVALID_ARGUMENT");
  for (let i = 0; i < 3; i++) {
    api.spaces[0].lastActiveTime = T(20 + i);
    api.spaces[2].lastActiveTime = T(20 + i);
    api.msgs["spaces/C"].push(msg("spaces/C", `c${20 + i}`, "users/3", 20 + i));
    await sync.tick();
    assert.equal(sync.delay(), 15000);
  }
  assert.equal(byId(sync)["spaces/C"].unread.length, 4);
  assert.ok(byId(sync)["spaces/A"], "A is kept, tried again each round");
});

test("sync: a persistent 503 on one conversation stops holding the poll back after the third round", async () => {
  const { api, sync } = setup();
  world(api);
  await sync.tick();
  api.fail["listMessages spaces/A"] = new ApiError(503);
  api.spaces[0].lastActiveTime = T(20);
  const delays = [];
  for (let i = 0; i < 4; i++) {
    api.calls.length = 0;
    await sync.tick();
    assert.ok(api.calls.includes("listMessages spaces/A"), "still tried every round");
    delays.push(sync.delay());
  }
  assert.deepEqual(delays, [30000, 60000, 15000, 15000]);
  delete api.fail["listMessages spaces/A"];
  api.msgs["spaces/A"].push(msg("spaces/A", "a20", "users/2", 20));
  await sync.tick();
  assert.equal(byId(sync)["spaces/A"].unread.length, 3);
  assert.equal(sync.delay(), 15000);
});

test("sync messages: a refresh between two earlier requests does not restart them (earlier goes by createTime)", async () => {
  const { api, sync } = setup();
  world(api);
  api.msgs["spaces/B"] = Array.from({ length: 160 }, (_, i) => msg("spaces/B", `m${i}`, "users/2", i));
  await sync.tick();
  const latest = await sync.messages("spaces/B");
  const one = await sync.messages("spaces/B", { before: latest.messages[0].createTime });
  assert.equal(one.messages[0].name, "spaces/B/messages/m60");
  await sync.messages("spaces/B"); // a refresh of the latest page in between
  const two = await sync.messages("spaces/B", { before: one.messages[0].createTime });
  assert.deepEqual([two.messages[0].name, two.messages.at(-1).name], ["spaces/B/messages/m10", "spaces/B/messages/m59"], "older, not the same again");
  assert.equal(two.hasEarlier, true, "50 came back");
});

test("sync start: a read conversation's newest message is fetched once; it is neither unread nor fresh", async () => {
  const { api, sync, changes } = setup();
  world(api);
  await sync.tick();
  const b = byId(sync)["spaces/B"];
  assert.equal(b.last.name, "spaces/B/messages/b1");
  assert.equal(b.last.sender.displayName, "Hana Sato", "the sender has a name");
  assert.equal(b.unread.length, 0);
  assert.ok(changes.every((c) => c.fresh.length === 0));
  api.lists.length = 0;
  await sync.tick();
  assert.deepEqual(api.lists, [], "not fetched again");
  assert.deepEqual(changes.at(-1).fresh, []);
});

test("sync start: a transient failure fetching a read conversation's newest message is tried next round, without backoff", async () => {
  const { api, sync } = setup();
  world(api);
  api.fail["listMessages spaces/B"] = Object.assign(new ApiError(503), { once: true });
  await sync.tick();
  assert.equal(byId(sync)["spaces/B"].last, null);
  assert.equal(sync.delay(), 15000);
  await sync.tick();
  assert.equal(byId(sync)["spaces/B"].last.name, "spaces/B/messages/b1");
});

test("sync: a non-transient 4xx on spaces.list (Chat API disabled) is not backed off", async () => {
  const { api, sync, logs } = setup();
  world(api);
  api.fail["listSpaces "] = new ApiError(403, "PERMISSION_DENIED");
  await sync.tick();
  await sync.tick();
  assert.equal(sync.delay(), 15000);
  assert.ok(logs.some((l) => /403/.test(l)));
  delete api.fail["listSpaces "];
  api.fail["listSpaces "] = Object.assign(new ApiError(429), { once: true });
  await sync.tick();
  assert.equal(sync.delay(), 30000, "429 still backs off");
});

test("sync person: looked up once per user; a DM says who the other person is", async () => {
  const { api, sync } = setup();
  world(api);
  sync.start();
  await sync.running;
  api.peopleCalls.length = 0;
  const a = await sync.person("users/77");
  const b = await sync.person("users/77");
  assert.deepEqual(a, { name: null, photoUrl: null });
  assert.equal(a, b);
  assert.deepEqual(api.peopleCalls, ["users/77"]);
  assert.equal(byId(sync)["spaces/B"].user, "users/2");
  assert.equal(byId(sync)["spaces/C"].user, null);
  assert.equal(byId(sync)["spaces/A"].user, null);
});

test("sync: onChange says when it comes from a round, not from markRead", async () => {
  const api = fakeApi();
  world(api);
  const infos = [];
  const sync = new Sync({ api, me: ME, timers: fakeTimers(), onChange: (_, info) => infos.push(info) });
  sync.start();
  await sync.running;
  assert.equal(infos[0].round, true);
  infos.length = 0;
  await sync.markRead("spaces/A");
  assert.ok(infos.length === 1 && !infos[0].round);
});
