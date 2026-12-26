// The Google Chat mod's process: main.mjs through the real mod host, and its logic (lib/process.mjs) with a fake
// office, a fake ChatApi under the real Sync, a fake sign-in module and manual timers.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readManifest } from "../src/mods/manifest.js";
import { ModHost } from "../src/mods/host.js";
import { createChatMod } from "../../examples/mods/google-chat/lib/process.mjs";
import { Sync } from "../../examples/mods/google-chat/lib/sync.mjs";
import { ApiError } from "../../examples/mods/google-chat/lib/api.mjs";
import { AuthError } from "../../examples/mods/google-chat/lib/auth.mjs";

const MOD = fileURLToPath(new URL("../../examples/mods/google-chat/", import.meta.url));
const SDK = fileURLToPath(new URL("../mod-sdk/office.mjs", import.meta.url));
const [major, minor] = process.versions.node.split(".").map(Number);
const PERMISSION = major > 23 || (major === 23 && minor >= 5) || (major === 22 && minor >= 13);
const real = PERMISSION ? {} : { skip: `node ${process.version} has no stable --permission` };

const temps = [];
after(() => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });

// ---- main.mjs through the real host ----------------------------------------------------------------------------

test("main.mjs: no client_secret.json → the panel gets noClient with the full path after ready; the log has no path", real, async () => {
  const base = mkdtempSync(join(tmpdir(), "gchat-main-")); temps.push(base);
  const dir = join(base, "mods", "google-chat");
  cpSync(MOD, dir, { recursive: true, filter: (src) => !/[\\/]data([\\/]|$)/.test(src.slice(MOD.length - 1)) });
  const r = await readManifest(dir);
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.mod.main, "main.mjs");
  assert.deepEqual(r.mod.faces, ["chat", "list"]);
  const host = new ModHost({ mod: r.mod, sdkPath: SDK });
  const messages = [];
  const logs = [];
  let wake = () => {};
  host.on("message", (m) => { messages.push(m); wake(); });
  host.on("log", (l) => { logs.push(l); wake(); });
  host.start();
  after(() => host.stop());
  const path = join(realpathSync(dir), "data", "client_secret.json");
  const deadline = Date.now() + 8000;
  let status;
  while (!status && Date.now() < deadline) {
    host.send({ t: "panel.message", msg: { type: "ready" } });
    await new Promise((res) => { wake = res; setTimeout(res, 300); });
    status = messages.find((m) => m.t === "panel.post" && m.msg?.type === "status")?.msg;
  }
  assert.deepEqual(status, { type: "status", status: "noClient", path }, `logs: ${logs.join(" | ")}`);
  assert.ok(!messages.some((m) => m.t === "inbox.set" && m.entries.length), "nothing else runs");
  for (const l of logs) assert.ok(!l.includes(base) && !l.includes(realpathSync(base)), `a log line holds the path: ${l}`);
});

// ---- the logic, with fakes ----------------------------------------------------------------------------------------

const ME = "users/1";
const SECRET = "client-secret-XYZZY";
const REFRESH = "refresh-token-PLUGH";
const ACCESS = "access-token-FROTZ";
const ACCESS2 = "access-token-GNUSTO";
const T = (min) => new Date(Date.UTC(2026, 11, 20, 10, min)).toISOString();
const ms = (t) => Date.parse(t);

const msg = (space, id, sender, senderName, min, text, extra = {}) => ({
  name: `${space}/messages/${id}`,
  sender: { name: sender, displayName: senderName, type: "HUMAN" },
  createTime: T(min),
  text,
  formattedText: text,
  thread: { name: `${space}/threads/${id}` },
  ...extra,
});

const DM = "spaces/DM1";
const TEAM = "spaces/TEAM";
const NAMES = ["Hana Sato", "Ken Ito"];

/** A fake ChatApi over shared in-memory data; every call asks for a token first, as the real one does. */
function fakeWorld() {
  const w = {
    spaces: [
      { name: DM, spaceType: "DIRECT_MESSAGE", lastActiveTime: T(5) },
      { name: TEAM, spaceType: "SPACE", displayName: "Launch Team", lastActiveTime: T(4) },
    ],
    reads: { [DM]: T(1), [TEAM]: T(10) },
    msgs: {
      [DM]: [msg(DM, "a", "users/2", "Hana Sato", 2, "secret plans for friday"), msg(DM, "b", "users/2", "Hana Sato", 5, "are you there")],
      [TEAM]: [msg(TEAM, "t", "users/3", "Ken Ito", 4, "old team news")],
    },
    members: { [DM]: [{ name: ME, type: "HUMAN" }, { name: "users/2", displayName: "Hana Sato", type: "HUMAN" }] },
    people: { "users/2": { name: "Hana Sato", photoUrl: "https://lh3.googleusercontent.com/a/hana=s100" } },
    fail: {},
    calls: [],
    lists: [],
    sent: [],
    uploads: [],
    flat: false, // Google puts replies in threads into the conversation instead
    readsSet: [],
    mine: {},
    pics: {},
    fetched: [],
    reacts: [],
    tokens: [],
  };
  const check = (op) => {
    w.calls.push(op);
    const e = w.fail[op];
    if (e) { if (e.once) delete w.fail[op]; throw e; }
  };
  class FakeApi {
    constructor({ fetch, token, onUnauthorized }) { this.fetch = fetch; this.token = token; this.onUnauthorized = onUnauthorized; w.api = this; }
    async tok() { w.tokens.push(await this.token()); }
    async me() { await this.tok(); check("me"); return ME; }
    async listSpaces() { await this.tok(); check("listSpaces"); return w.spaces.map((s) => ({ ...s })); }
    async readState(s) { await this.tok(); check("readState"); return w.reads[s] ?? null; }
    async setReadState(s, t) { await this.tok(); check("setReadState"); w.readsSet.push([s, t]); w.reads[s] = t; return {}; }
    async members(s) { await this.tok(); check("members"); return w.members[s] || []; }
    async listMessages(s, { after, before, pageSize, desc, pageToken, thread } = {}) {
      await this.tok(); check("listMessages");
      w.lists.push({ s, after, before, pageSize, desc, pageToken });
      let list = (w.msgs[s] || []).slice().sort((x, y) => ms(x.createTime) - ms(y.createTime));
      if (after) list = list.filter((m) => ms(m.createTime) > ms(after));
      if (before) list = list.filter((m) => ms(m.createTime) < ms(before));
      if (thread) list = list.filter((m) => m.thread?.name === thread);
      if (desc) list.reverse();
      const start = pageToken ? Number(pageToken) : 0;
      const next = start + pageSize < list.length ? String(start + pageSize) : null;
      return { messages: list.slice(start, start + pageSize).map((m) => structuredClone(m)), nextPageToken: next };
    }
    async person(u) { await this.tok(); check("person"); return w.people[u] || { name: null, photoUrl: null }; }
    async upload(s, f) { await this.tok(); check("upload"); w.uploads.push({ s, ...f }); return { attachmentDataRef: { attachmentUploadToken: `up${w.uploads.length}` } }; }
    async send(s, text, thread, more = {}) {
      await this.tok(); check("send");
      w.sent.push({ s, text, thread, ...more });
      const m = msg(s, `sent${w.sent.length}`, ME, "Me Myself", 30 + w.sent.length, text);
      if (thread && !w.flat) Object.assign(m, { thread: { name: thread }, threadReply: true });
      w.msgs[s].push(m);
      return m;
    }
    async media(name) { await this.tok(); check("media"); w.fetched.push(name); return w.pics[name] ?? null; }
    async gif(url) { check("gif"); w.fetched.push(url); return w.pics[url] ?? null; }
    async listReactions(m, user) { await this.tok(); check("listReactions"); assert.equal(user, ME); return structuredClone(w.mine[m] || []); }
    async addReaction(m, emoji) {
      await this.tok(); check("addReaction");
      const r = { name: `${m}/reactions/r${w.reacts.length}`, emoji: { unicode: emoji } };
      w.reacts.push(["add", m, emoji]);
      (w.mine[m] ||= []).push(r);
      return r;
    }
    async removeReaction(name) { await this.tok(); check("removeReaction"); w.reacts.push(["remove", name]); return {}; }
    async photo(url) { check("photo"); return url.startsWith("https://") ? "data:image/png;base64,AAAA" : null; }
  }
  w.add = (space, m) => {
    w.msgs[space].push(m);
    w.spaces.find((s) => s.name === space).lastActiveTime = m.createTime;
  };
  return { w, FakeApi };
}

/** The sign-in module, faked: a client file, a token file, sign-in on demand, refresh and revoke recorded. */
function fakeAuth({ client = { clientId: "cid.apps.googleusercontent.com", clientSecret: SECRET }, token = REFRESH } = {}) {
  const a = {
    AuthError,
    client,
    token,
    written: [],
    deleted: 0,
    revoked: [],
    signIns: [],
    refreshes: 0,
    refreshError: null,
    async readClient(dir) { return typeof a.client === "function" ? a.client(dir) : a.client; },
    async readToken() { return a.token; },
    async writeToken(dir, t) { a.written.push(t); a.token = t; },
    async deleteToken() { a.deleted++; a.token = null; },
    signIn(o) {
      let resolve, reject;
      const p = new Promise((res, rej) => { resolve = res; reject = rej; });
      a.signIns.push({ o, resolve, reject });
      o.openUrl("https://accounts.google.com/o/oauth2/v2/auth?client_id=cid&state=s");
      return p;
    },
    async refresh({ client: c, refreshToken }) {
      a.refreshes++;
      assert.equal(c.clientSecret, SECRET);
      assert.equal(refreshToken, REFRESH);
      if (a.refreshError) throw a.refreshError;
      return { accessToken: a.refreshes === 1 ? ACCESS : ACCESS2, expiresAt: 1_000_000 + 3600_000 };
    },
    async revoke({ token: t }) { a.revoked.push(t); return true; },
  };
  return a;
}

function fakeOffice() {
  const o = { calls: [], logs: [], posts: [], handlers: {} };
  const rec = (t) => (...args) => o.calls.push([t, ...args]);
  o.inbox = { set: rec("inbox.set") };
  o.unread = rec("unread");
  o.trigger = rec("trigger");
  o.notify = rec("notify");
  o.openUrl = rec("openUrl");
  o.state = rec("state");
  o.panel = { post: (m) => { o.posts.push(structuredClone(m)); o.calls.push(["panel.post", m]); } };
  o.log = (text) => { o.logs.push(String(text)); };
  o.on = (type, fn) => { (o.handlers[type] ||= []).push(fn); return () => {}; };
  // As the SDK does: handlers are not awaited one after the other; an error is kept (and fails the test at the end).
  o.errors = [];
  o.emit = async (type, payload) => {
    for (const fn of o.handlers[type] || []) Promise.resolve().then(() => fn(payload)).catch((e) => o.errors.push(e));
    await settle();
  };
  o.page = (m) => o.emit("panel.message", m);
  o.of = (t) => o.calls.filter((c) => c[0] === t);
  o.lastPost = (type) => o.posts.filter((p) => p.type === type).at(-1);
  return o;
}

function fakeTimers() {
  let now = 1_000_000;
  const q = [];
  const t = {
    now: () => now,
    setTimeout: (fn, delay) => { const h = { fn, at: now + delay }; q.push(h); return h; },
    clearTimeout: (h) => { const i = q.indexOf(h); if (i >= 0) q.splice(i, 1); },
    async advance(d) {
      now += d;
      for (const h of q.slice().sort((a, b) => a.at - b.at)) {
        if (h.at <= now && q.includes(h)) { q.splice(q.indexOf(h), 1); h.fn(); }
      }
      await settle();
    },
    pending: () => q.map((h) => h.at - now),
  };
  return t;
}

const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };

async function setup(opts = {}) {
  const office = fakeOffice();
  const auth = fakeAuth(opts.auth);
  const { w, FakeApi } = fakeWorld();
  opts.world?.(w);
  const timers = fakeTimers();
  const saved = opts.saved ?? [];
  const mutes = { readMuted: async () => opts.muted ?? [], writeMuted: async (dir, ids) => { if (opts.noDisk) throw new Error("disk"); saved.push(ids); } };
  const mod = createChatMod({ office, dataDir: "/x/data", auth, ChatApi: FakeApi, Sync, fetch: async () => { throw new Error("no network"); },
    now: timers.now, timers, mutes });
  await mod.start();
  await settle();
  after(() => assert.deepEqual(office.errors, []));
  return { office, auth, w, timers, mod, saved };
}

test("no client file: status noClient with the path; nothing runs", async () => {
  const s = await setup({ auth: { client: { missing: "/x/data/client_secret.json" } } });
  await s.office.page({ type: "ready" });
  assert.deepEqual(s.office.lastPost("status"), { type: "status", status: "noClient", path: "/x/data/client_secret.json" });
  assert.equal(s.w.api, undefined, "no API client made");
  await s.office.page({ type: "signIn" });
  assert.equal(s.auth.signIns.length, 0);
});

test("no client file at start, then the file appears: ready reads it again", async () => {
  const s = await setup({ auth: { client: { missing: "/x/data/client_secret.json" }, token: null } });
  s.auth.client = { clientId: "cid", clientSecret: SECRET };
  await s.office.page({ type: "ready" });
  assert.deepEqual(s.office.lastPost("status"), { type: "status", status: "signedOut" });
});

test("a bad client file: status badClient with the reason", async () => {
  const s = await setup({ auth: { client: { bad: "not a Desktop app client" } } });
  await s.office.page({ type: "ready" });
  assert.deepEqual(s.office.lastPost("status"), { type: "status", status: "badClient", reason: "not a Desktop app client" });
});

test("sign-in: signingIn, a second click ignored, then the token is saved and the sync runs", async () => {
  const s = await setup({ auth: { token: null } });
  await s.office.page({ type: "ready" });
  assert.deepEqual(s.office.lastPost("status"), { type: "status", status: "signedOut" });
  await s.office.page({ type: "signIn" });
  await s.office.page({ type: "signIn" });
  assert.equal(s.auth.signIns.length, 1, "a second click while signing in is ignored");
  assert.equal(s.office.lastPost("status").status, "signingIn");
  assert.equal(s.office.of("openUrl").length, 1, "the consent page goes through office.openUrl");
  s.auth.signIns[0].resolve({ refreshToken: REFRESH, accessToken: ACCESS, expiresAt: 1_000_000 + 3600_000 });
  await settle();
  assert.deepEqual(s.auth.written, [REFRESH]);
  assert.equal(s.office.lastPost("status").status, "ok");
  assert.equal(s.auth.refreshes, 0, "the access token from sign-in is used");
  assert.ok(s.w.tokens.every((t) => t === ACCESS));
  const sets = s.office.of("inbox.set");
  assert.equal(sets.at(-1)[1].length, 1);
  assert.deepEqual(s.office.of("unread").at(-1), ["unread", 2]);
});

test("sign-in refused: back to signedOut with the reason", async () => {
  const s = await setup({ auth: { token: null } });
  await s.office.page({ type: "signIn" });
  s.auth.signIns[0].reject(new AuthError("access_denied"));
  await settle();
  assert.deepEqual(s.office.lastPost("status"), { type: "status", status: "signedOut", reason: "access_denied" });
  await s.office.page({ type: "signIn" });
  assert.equal(s.auth.signIns.length, 2, "a new click after the first ended signs in again");
});

test("start with a token: inbox and unread on every change; fresh messages trigger once and notify per conversation", async () => {
  const s = await setup();
  const set1 = s.office.of("inbox.set").at(-1)[1];
  assert.deepEqual(set1.map((e) => e.id), [DM]);
  assert.equal(set1[0].title, "Hana Sato");
  assert.deepEqual(s.office.of("unread").at(-1), ["unread", 2]);
  assert.equal(s.office.of("trigger").length, 0, "nothing at start");
  assert.equal(s.office.of("notify").length, 0);

  s.w.add(DM, msg(DM, "c", "users/2", "Hana Sato", 20, "lunch?"));
  s.w.add(DM, msg(DM, "d", "users/2", "Hana Sato", 21, "or coffee"));
  s.w.add(TEAM, msg(TEAM, "u", "users/3", "Ken Ito", 22, "plain space news"));
  const before = s.office.calls.length;
  await s.timers.advance(15000);
  const after = s.office.calls.slice(before).map((c) => c[0]).filter((t) => t !== "panel.post");
  assert.deepEqual(after, ["inbox.set", "unread", "trigger", "notify"], "unread first, then one trigger, one notification");
  assert.deepEqual(s.office.of("unread").at(-1), ["unread", 5]);
  assert.deepEqual(s.office.of("trigger"), [["trigger", "newMessage"]]);
  assert.deepEqual(s.office.of("notify")[0][1], { title: "Hana Sato", body: "or coffee", entryId: DM });

  const n = s.office.calls.length;
  await s.timers.advance(15000);
  assert.equal(s.office.of("trigger").length, 1, "no new messages: no trigger");
  assert.ok(s.office.calls.slice(n).some((c) => c[0] === "inbox.set"), "inbox set again on every sync");
});

test("read marking: only while visible, on the chat face, showing that conversation", async () => {
  const s = await setup();
  await s.office.emit("panel.opened", { entryId: DM, face: "chat" });
  await s.office.page({ type: "show", conv: DM }); // the page, opened with that entry, shows it
  const conv = s.office.lastPost("conv");
  assert.equal(conv.id, DM);
  assert.equal(conv.name, "Hana Sato");
  assert.deepEqual(conv.messages.map((m) => m.text), ["secret plans for friday", "are you there"]);
  assert.deepEqual(Object.keys(conv.messages[0]).sort(), ["at", "attachments", "formattedText", "id", "images", "inThread", "initials", "mentions", "mine", "reactions", "sender", "text", "thread", "time", "unread", "user"]);
  assert.equal(conv.messages[0].sender, "Hana Sato");
  assert.equal(conv.messages[0].mine, false);
  assert.equal(conv.messages[0].at, ms(T(2)));
  assert.equal(conv.hasEarlier, false);
  assert.deepEqual(s.w.readsSet, [], "not visible yet (no panel.visible event): nothing marked read");

  await s.office.emit("panel.face", { face: "list", index: 1 });
  await s.office.emit("panel.visible", { visible: true });
  assert.deepEqual(s.w.readsSet, [], "visible but on the list face: nothing marked read");

  await s.office.emit("panel.face", { face: "chat", index: 0 });
  assert.deepEqual(s.w.readsSet, [[DM, T(5)]], "visible, chat face, that conversation: its newest time is written");
  assert.deepEqual(s.office.of("unread").at(-1), ["unread", 0]);
  assert.deepEqual(s.office.of("inbox.set").at(-1)[1], []);

  // A new message in the shown conversation: no notification, the page gets it, then it is marked read.
  s.w.add(DM, msg(DM, "e", "users/2", "Hana Sato", 25, "see this"));
  await s.timers.advance(15000);
  assert.equal(s.office.of("notify").length, 0, "the conversation on the chat face of a visible panel is not notified");
  assert.equal(s.office.lastPost("conv").messages.at(-1).text, "see this");
  assert.deepEqual(s.w.readsSet.at(-1), [DM, T(25)]);

  // Hidden: a new message stays unread and is notified.
  await s.office.emit("panel.visible", { visible: false });
  s.w.add(DM, msg(DM, "f", "users/2", "Hana Sato", 26, "hello?"));
  await s.timers.advance(15000);
  assert.deepEqual(s.w.readsSet.at(-1), [DM, T(25)], "not visible: not marked read");
  assert.equal(s.office.of("notify").length, 1);
  assert.equal(s.office.lastPost("conv").messages.at(-1).text, "hello?", "the open page still gets it");
});

test("opened without an entry: the list, no conversation shown, nothing marked read", async () => {
  const s = await setup();
  await s.office.emit("panel.opened", { face: "chat" });
  await s.office.emit("panel.visible", { visible: true });
  await s.office.page({ type: "ready" });
  assert.equal(s.office.lastPost("status").status, "ok");
  const list = s.office.lastPost("list");
  assert.deepEqual(list.convs.map((c) => c.id), [DM, TEAM]);
  const dm = list.convs[0];
  assert.equal(dm.name, "Hana Sato");
  assert.equal(dm.kind, "DIRECT_MESSAGE");
  assert.equal(dm.initials, "HS");
  assert.equal(dm.unread, 2);
  assert.deepEqual(dm.last, { sender: "Hana Sato", text: "are you there", at: ms(T(5)) });
  assert.equal(list.convs[1].initials, "LT");
  assert.equal(list.convs[1].unread, 0);
  assert.equal(dm.at, ms(T(5)));
  assert.equal(s.office.posts.filter((p) => p.type === "conv").length, 0);
  assert.deepEqual(s.w.readsSet, []);
  const av = s.office.posts.find((p) => p.type === "avatar");
  assert.deepEqual(av, { type: "avatar", user: "users/2", dataUrl: "data:image/png;base64,AAAA" });
  assert.equal(dm.user, "users/2");
  assert.equal(list.convs[1].user, null);
  await s.office.page({ type: "ready" });
  assert.equal(s.office.lastPost("list").convs[0].avatar, "data:image/png;base64,AAAA", "a fetched photo comes with the list");
  assert.equal(s.w.calls.filter((c) => c === "photo").length, 1, "each photo fetched once");
});

test("inbox.picked: as opened with that entry; show from the page too", async () => {
  const s = await setup();
  await s.office.emit("panel.visible", { visible: true });
  await s.office.emit("panel.face", { face: "chat", index: 0 });
  await s.office.emit("inbox.picked", TEAM);
  assert.equal(s.office.lastPost("conv").id, TEAM);
  await s.office.page({ type: "show", conv: DM });
  assert.equal(s.office.lastPost("conv").id, DM);
  assert.deepEqual(s.w.readsSet, [[DM, T(5)]], "TEAM had nothing unread; DM is now shown and read");
  await s.office.page({ type: "show", conv: 42 });
  await s.office.page({ type: "show", conv: "spaces/NOPE" });
  assert.equal(s.office.lastPost("conv").error, "unknown");
});

test("earlier: the 50 before, as a prepend", async () => {
  const s = await setup({ world: (w) => { for (let i = 0; i < 60; i++) w.msgs[TEAM].unshift(msg(TEAM, `o${i}`, "users/3", "Ken Ito", 3, `older ${i}`, { createTime: new Date(Date.UTC(2026, 11, 19, 0, i)).toISOString() })); } });
  await s.office.page({ type: "show", conv: TEAM });
  const first = s.office.lastPost("conv");
  assert.equal(first.messages.length, 50);
  assert.equal(first.hasEarlier, true);
  assert.equal(first.prepend, undefined);
  await s.office.page({ type: "earlier", conv: TEAM, before: first.messages[0].time });
  const more = s.office.lastPost("conv");
  assert.equal(more.prepend, true);
  assert.equal(more.messages.length, 11);
  assert.equal(more.hasEarlier, false);
  assert.deepEqual(s.w.lists.at(-1), { s: TEAM, after: undefined, before: first.messages[0].time, pageSize: 50, desc: true, pageToken: undefined });
});

test("send: in the conversation or a thread; a failure keeps the text", async () => {
  const s = await setup();
  await s.office.page({ type: "show", conv: DM });
  await s.office.page({ type: "send", conv: DM, text: "on my way", thread: `${DM}/threads/a` });
  assert.deepEqual(s.w.sent[0], { s: DM, text: "on my way", thread: `${DM}/threads/a` });
  assert.deepEqual(s.office.lastPost("sent"), { type: "sent", conv: DM, ok: true, thread: `${DM}/threads/a` });
  const conv = s.office.lastPost("conv");
  assert.equal(conv.messages.at(-1).text, "on my way");
  assert.equal(conv.messages.at(-1).mine, true);

  await s.office.page({ type: "send", conv: DM, text: "plain" });
  assert.equal(s.w.sent[1].thread, undefined);

  s.w.fail.send = new ApiError(403, "PERMISSION_DENIED");
  await s.office.page({ type: "send", conv: DM, text: "nope words" });
  assert.deepEqual(s.office.lastPost("sent"), { type: "sent", conv: DM, ok: false, error: "403", text: "nope words" });

  const n = s.w.sent.length;
  await s.office.page({ type: "send", conv: DM, text: "   " });
  await s.office.page({ type: "send", conv: DM, text: "x", thread: "javascript:alert(1)" });
  assert.equal(s.w.sent.length, n, "empty text and a bad thread are not sent");
});

test("openLink: https only, through office.openUrl", async () => {
  const s = await setup();
  await s.office.page({ type: "openLink", url: "https://example.com/doc" });
  await s.office.page({ type: "openLink", url: "http://example.com/doc" });
  await s.office.page({ type: "openLink", url: "javascript:alert(1)" });
  await s.office.page({ type: "openLink", url: "not a url" });
  assert.deepEqual(s.office.of("openUrl"), [["openUrl", "https://example.com/doc"]]);
});

test("sign out: revokes, deletes the token, clears the inbox and the count, stops polling", async () => {
  const s = await setup();
  await s.office.page({ type: "signOut" });
  assert.deepEqual(s.auth.revoked, [REFRESH]);
  assert.equal(s.auth.deleted, 1);
  assert.deepEqual(s.office.of("inbox.set").at(-1), ["inbox.set", []]);
  assert.deepEqual(s.office.of("unread").at(-1), ["unread", 0]);
  assert.deepEqual(s.office.lastPost("status"), { type: "status", status: "signedOut" });
  const n = s.w.calls.length;
  await s.timers.advance(60000);
  assert.equal(s.w.calls.length, n, "no more polling");
});

test("a refresh token revoked mid-session: signed out with the reason, inbox empty, unread 0, no retry storm", async () => {
  const s = await setup();
  assert.equal(s.auth.refreshes, 1);
  s.auth.refreshError = new AuthError("invalid_grant");
  await s.timers.advance(3600_000); // the access token has expired: the next round refreshes, and Google refuses
  assert.deepEqual(s.office.lastPost("status"), { type: "status", status: "signedOut", reason: "invalid_grant" });
  assert.deepEqual(s.office.of("inbox.set").at(-1), ["inbox.set", []]);
  assert.deepEqual(s.office.of("unread").at(-1), ["unread", 0]);
  assert.equal(s.auth.deleted, 1, "the dead token is removed");
  const n = s.auth.refreshes;
  await s.timers.advance(600000);
  assert.equal(s.auth.refreshes, n, "no retries");
});

test("offline: status offline while Google cannot be reached, ok again after a success", async () => {
  const s = await setup();
  await s.office.page({ type: "ready" });
  s.w.fail.listSpaces = Object.assign(new ApiError(503, "UNAVAILABLE"), { once: true });
  await s.timers.advance(15000);
  assert.equal(s.office.lastPost("status").status, "offline");
  await s.timers.advance(30000);
  assert.equal(s.office.lastPost("status").status, "ok");
});

test("me cannot be resolved for now: offline, tried again with backoff", async () => {
  const s = await setup({ world: (w) => { w.fail.me = Object.assign(new TypeError("fetch failed"), { once: true }); } });
  assert.equal(s.mod.status().status, "offline");
  assert.equal(s.w.calls.includes("listSpaces"), false);
  await s.timers.advance(30000);
  assert.equal(s.mod.status().status, "ok");
  assert.ok(s.w.calls.includes("listSpaces"));
});

test("logs carry counts, statuses and codes only: no secret, token, text or name", async () => {
  const s = await setup({ auth: { token: null } });
  await s.office.page({ type: "signIn" });
  s.auth.signIns[0].resolve({ refreshToken: REFRESH, accessToken: ACCESS, expiresAt: 1_000_000 + 3600_000 });
  await settle();
  await s.office.emit("panel.opened", { entryId: DM, face: "chat" });
  await s.office.page({ type: "show", conv: DM });
  await s.office.emit("panel.visible", { visible: true });
  s.w.add(DM, msg(DM, "z", "users/2", "Hana Sato", 40, "the launch code is 1234"));
  s.w.fail.readState = Object.assign(new ApiError(500), { once: true });
  await s.timers.advance(15000);
  await s.office.page({ type: "send", conv: DM, text: "my reply text" });
  s.w.fail.send = new ApiError(403);
  await s.office.page({ type: "send", conv: DM, text: "failed reply text" });
  await s.office.page({ type: "openLink", url: "https://example.com/private?code=abc" });
  await s.office.page({ type: "signOut" });
  // and a refresh failure in a new session
  s.auth.token = REFRESH;
  await s.office.page({ type: "signIn" });
  s.auth.signIns[1].reject(new AuthError("access_denied"));
  await settle();

  assert.ok(s.office.logs.length > 0, "something was logged");
  const words = [SECRET, REFRESH, ACCESS, ACCESS2, ...NAMES, "Launch Team", "Me Myself", "secret plans", "are you there",
    "launch code", "my reply text", "failed reply text", "example.com", "users/2", "spaces/", "cid"];
  for (const line of s.office.logs) for (const wd of words) assert.ok(!line.includes(wd), `log line "${line}" holds "${wd}"`);
});

const DM2 = "spaces/DM2";
const twoDms = (w) => {
  w.spaces.push({ name: DM2, spaceType: "DIRECT_MESSAGE", lastActiveTime: T(6) });
  w.reads[DM2] = T(1);
  w.msgs[DM2] = [msg(DM2, "m", ME, "Me Myself", 6, "my own words from the phone")];
  w.members[DM2] = [{ name: "users/3", displayName: "Ken Ito", type: "HUMAN" }, { name: ME, type: "HUMAN" }, { name: "users/bot", type: "BOT" }];
};

test("people/me refused (403): the id comes from DM membership, the sync runs, own messages are not unread", async () => {
  const s = await setup({ world: (w) => { twoDms(w); w.fail.me = new ApiError(403, "PERMISSION_DENIED"); } });
  assert.equal(s.mod.status().status, "ok");
  assert.ok(s.w.calls.filter((c) => c === "listSpaces").length >= 2, "the sync runs after the fallback");
  const entries = s.office.of("inbox.set").at(-1)[1];
  assert.deepEqual(entries.map((e) => e.id), [DM], "DM2 holds only the person's own message: not unread");
  assert.deepEqual(s.office.of("unread").at(-1), ["unread", 2]);
  const n = s.w.calls.filter((c) => c === "me").length;
  await s.timers.advance(600000);
  assert.equal(s.w.calls.filter((c) => c === "me").length, n, "people/me is not asked again");
});

test("people/me refused and only one DM: status error noIdentity, nothing syncs, no retry loop", async () => {
  const s = await setup({ world: (w) => { w.fail.me = new ApiError(403, "PERMISSION_DENIED"); } });
  await s.office.page({ type: "ready" });
  assert.deepEqual(s.office.lastPost("status"), { type: "status", status: "error", reason: "noIdentity" });
  assert.equal(s.office.of("inbox.set").length, 0);
  const calls = s.w.calls.length;
  await s.timers.advance(600000);
  assert.equal(s.w.calls.length, calls, "no retries, no polling");
  await s.office.page({ type: "signOut" });
  assert.deepEqual(s.auth.revoked, [REFRESH], "sign out still works");
});

test("people/me failing transiently keeps the backoff; the membership fallback is not used", async () => {
  const s = await setup({ world: (w) => { twoDms(w); w.fail.me = Object.assign(new ApiError(503), { once: true }); } });
  assert.equal(s.mod.status().status, "offline");
  assert.equal(s.w.calls.includes("members"), false);
  await s.timers.advance(30000);
  assert.equal(s.mod.status().status, "ok");
});

test("a deleted newest message: no reload loop, and the conversation is marked read up to the page's newest", async () => {
  const s = await setup();
  s.w.add(DM, msg(DM, "gone", "users/2", "Hana Sato", 20, "soon deleted"));
  await s.timers.advance(15000); // the sync has it as the conversation's latest
  s.w.msgs[DM] = s.w.msgs[DM].filter((m) => !m.name.endsWith("/gone")); // deleted in Chat; lastActiveTime stays
  await s.office.emit("panel.opened", { entryId: DM, face: "chat" });
  await s.office.page({ type: "show", conv: DM });
  await s.office.emit("panel.visible", { visible: true });
  assert.equal(s.office.lastPost("conv").messages.at(-1).text, "are you there");
  assert.deepEqual(s.w.readsSet, [[DM, T(5)]], "marked read with the newest time the page shows");
  const lists = s.w.calls.filter((c) => c === "listMessages").length;
  const convs = s.office.posts.filter((p) => p.type === "conv").length;
  for (let i = 0; i < 3; i++) await s.timers.advance(15000);
  assert.equal(s.w.calls.filter((c) => c === "listMessages").length, lists + 3, "read once a round (it is being looked at), no loop");
  assert.equal(s.office.posts.filter((p) => p.type === "conv").length, convs);
  // A real new message after that still reloads and is read.
  s.w.add(DM, msg(DM, "new", "users/2", "Hana Sato", 30, "fresh one"));
  await s.timers.advance(15000);
  assert.equal(s.office.lastPost("conv").messages.at(-1).text, "fresh one");
  assert.deepEqual(s.w.readsSet.at(-1), [DM, T(30)]);
});

// ---- final review fixes -----------------------------------------------------------------------------------------

test("list: a conversation read at start shows its newest message, fetched once; it is not unread and nothing notifies", async () => {
  const s = await setup();
  await s.office.emit("panel.opened", { face: "list" });
  await s.office.page({ type: "ready" });
  const team = s.office.lastPost("list").convs.find((c) => c.id === TEAM);
  assert.deepEqual(team.last, { sender: "Ken Ito", text: "old team news", at: ms(T(4)) });
  assert.equal(team.at, ms(T(4)));
  assert.equal(team.unread, 0);
  assert.deepEqual(s.office.of("unread").at(-1), ["unread", 2]);
  assert.equal(s.office.of("notify").length, 0);
  assert.equal(s.office.of("trigger").length, 0);
  assert.deepEqual(s.w.lists.filter((l) => l.s === TEAM), [{ s: TEAM, after: undefined, before: undefined, pageSize: 1, desc: true, pageToken: undefined }]);
});

test("list: until a read conversation's newest message is fetched, its row time is its last activity", async () => {
  const s = await setup({ world: (w) => { w.fail.listMessages = new ApiError(503); } });
  await s.office.emit("panel.opened", { face: "list" });
  await s.office.page({ type: "ready" });
  const team = s.office.lastPost("list").convs.find((c) => c.id === TEAM);
  assert.equal(team.last, null);
  assert.equal(team.at, ms(T(4)));
});

test("spaces.list refused with a non-transient 4xx (Chat API disabled): status error with the code, ok again after", async () => {
  const s = await setup();
  await s.office.page({ type: "ready" });
  s.w.fail.listSpaces = new ApiError(403, "PERMISSION_DENIED");
  await s.timers.advance(15000);
  assert.deepEqual(s.office.lastPost("status"), { type: "status", status: "error", reason: "403" });
  assert.ok(s.timers.pending().includes(15000) && !s.timers.pending().some((d) => d >= 30000), "not backed off");
  delete s.w.fail.listSpaces;
  await s.timers.advance(15000);
  assert.deepEqual(s.office.lastPost("status"), { type: "status", status: "ok" });
});

test("spaces.list refused at the first round: status error before any list", async () => {
  const s = await setup({ world: (w) => { w.fail.listSpaces = new ApiError(403, "PERMISSION_DENIED"); } });
  await s.office.page({ type: "ready" });
  assert.deepEqual(s.office.lastPost("status"), { type: "status", status: "error", reason: "403" });
  assert.equal(s.office.posts.filter((p) => p.type === "list").length, 0);
});

test("a line break only Google's formatted text has does not reach the page", async () => {
  const text = "Should I just do the renaming here?";
  const s = await setup({ world: (w) => { w.msgs[DM].push(msg(DM, "wrap", "users/2", "Hana Sato", 5, text, { formattedText: "Should I just\ndo the renaming here?" })); } });
  await s.office.page({ type: "show", conv: DM });
  assert.equal(s.office.lastPost("conv").messages.find((x) => x.id === `${DM}/messages/wrap`).formattedText, text);
});

test("mentions: each message carries its USER_MENTION annotations resolved to names", async () => {
  const text = "hi @Hana Sato and @all, ping @Ghost";
  const formattedText = "hi <users/2> and <users/all>, ping <users/77>";
  const annotations = [
    { type: "USER_MENTION", startIndex: 3, length: 10, userMention: { user: { name: "users/2", type: "HUMAN" }, type: "MENTION" } },
    { type: "USER_MENTION", startIndex: 18, length: 4, userMention: { user: { name: "users/all", type: "HUMAN" }, type: "MENTION" } },
    { type: "USER_MENTION", startIndex: 29, length: 99, userMention: { user: { name: "users/77", type: "HUMAN" }, type: "MENTION" } },
    { type: "USER_MENTION", startIndex: 0, length: 2, userMention: { user: { name: "javascript:x" } } },
    { type: "SLASH_COMMAND", startIndex: 0, length: 2 },
  ];
  const s = await setup({ world: (w) => { w.msgs[DM].push(msg(DM, "men", "users/2", "Hana Sato", 5, text, { formattedText, annotations })); } });
  await s.office.page({ type: "show", conv: DM });
  const m = s.office.lastPost("conv").messages.find((x) => x.id === `${DM}/messages/men`);
  assert.equal(m.formattedText, formattedText);
  assert.deepEqual(m.mentions, [{ user: "users/2", name: "Hana Sato" }], "a slice that is not @Name, a bad id and other kinds are left out");
});

test("reopened without an entry (a backend reconnect): the page is asked what it shows; that is shown, read, not notified", async () => {
  const s = await setup();
  await s.office.emit("panel.opened", { face: "chat" });
  await s.office.page({ type: "show", conv: TEAM });
  await s.office.emit("panel.visible", { visible: true });
  // the office reconnects; meanwhile the page moved on to DM (its show was lost)
  const convs = s.office.posts.filter((p) => p.type === "conv").length;
  await s.office.emit("panel.opened", { face: "chat" });
  assert.equal(s.office.posts.filter((p) => p.type === "conv").length, convs, "TEAM is not pushed back onto the page");
  assert.deepEqual(s.office.posts.at(-1), { type: "opened" }, "the page is asked what it shows");
  assert.deepEqual(s.w.readsSet, []);
  await s.office.page({ type: "show", conv: DM }); // the page's answer
  assert.equal(s.office.lastPost("conv").id, DM);
  assert.deepEqual(s.w.readsSet, [[DM, T(5)]]);
  s.w.add(DM, msg(DM, "n", "users/2", "Hana Sato", 20, "while reading"));
  await s.timers.advance(15000);
  assert.equal(s.office.of("notify").length, 0, "the conversation being read is not notified");
});

test("reopened with an old entry (a mod restart): nothing is shown or read until the page says what it shows", async () => {
  const s = await setup();
  await s.office.emit("panel.opened", { entryId: DM, face: "chat" });
  await s.office.emit("panel.visible", { visible: true });
  assert.equal(s.office.posts.filter((p) => p.type === "conv").length, 0, "the entry does not override the page");
  assert.deepEqual(s.office.posts.filter((p) => p.type === "opened"), [{ type: "opened" }]);
  assert.deepEqual(s.w.readsSet, []);
  await s.office.page({ type: "show", conv: TEAM });
  assert.equal(s.office.lastPost("conv").id, TEAM);
  assert.deepEqual(s.w.readsSet, [], "TEAM has nothing unread; DM was never shown");
});

test("earlier: a failed fetch is a prepend with no messages, hasEarlier and the code", async () => {
  const s = await setup();
  await s.office.page({ type: "show", conv: DM });
  const before = s.office.lastPost("conv").messages[0].time;
  s.w.fail.listMessages = Object.assign(new ApiError(500), { once: true });
  await s.office.page({ type: "earlier", conv: DM, before });
  assert.deepEqual(s.office.lastPost("conv"), { type: "conv", id: DM, name: "Hana Sato", messages: [], hasEarlier: true, prepend: true, error: "500" });
  await s.office.page({ type: "earlier", conv: DM, before: "not a time" });
  assert.equal(s.office.lastPost("conv").error, "unknown", "a bad time is refused, and the page hears it");
});

test("photos: a failed photo is tried again on a later list, at most once per 10 minutes", async () => {
  const s = await setup({ world: (w) => { w.fail.photo = new ApiError(500); } });
  const photos = () => s.w.calls.filter((c) => c === "photo").length;
  await s.office.emit("panel.opened", { face: "list" });
  await s.office.page({ type: "ready" });
  assert.equal(photos(), 1);
  await s.office.page({ type: "ready" });
  await s.timers.advance(15000);
  assert.equal(photos(), 1, "not again within 10 minutes");
  delete s.w.fail.photo;
  await s.timers.advance(600000);
  await s.office.page({ type: "ready" });
  assert.equal(photos(), 2);
  assert.equal(s.office.lastPost("avatar").dataUrl, "data:image/png;base64,AAAA");
  await s.office.page({ type: "ready" });
  assert.equal(photos(), 2, "a fetched photo is not fetched again");
});

const KEN = "https://lh3.googleusercontent.com/a/ken=s100";

test("avatars: a sender's photo is posted once per page, over two messages and refreshes; messages carry user and initials", async () => {
  const s = await setup({ world: (w) => {
    w.people["users/3"] = { name: "Ken Ito", photoUrl: KEN };
    w.msgs[TEAM].push(msg(TEAM, "t2", "users/3", "Ken Ito", 5, "two"));
  } });
  const of = (u) => s.office.posts.filter((p) => p.type === "avatar" && p.user === u);
  await s.office.page({ type: "ready" });
  await s.office.page({ type: "show", conv: TEAM });
  await s.timers.advance(1000);
  await s.office.page({ type: "show", conv: TEAM });
  await s.timers.advance(1000);
  assert.equal(of("users/3").length, 1);
  const m = s.office.lastPost("conv").messages.at(-1);
  assert.equal(m.user, "users/3");
  assert.equal(m.initials, "KI");
  await s.office.page({ type: "ready" });
  await s.office.page({ type: "show", conv: TEAM });
  await s.timers.advance(1000);
  assert.equal(of("users/3").length, 2, "a new page gets it again");
});

test("avatars: a bot's message has a user and initials, and no person is looked up for it", async () => {
  const bot = { name: "users/bot7", displayName: "Deploy Bot", type: "BOT" };
  const s = await setup({ world: (w) => { w.msgs[TEAM] = [msg(TEAM, "x", bot.name, bot.displayName, 4, "done", { sender: bot })]; } });
  s.w.calls.length = 0;
  await s.office.page({ type: "show", conv: TEAM });
  assert.ok(!s.w.calls.includes("person"));
  const m = s.office.lastPost("conv").messages[0];
  assert.deepEqual([m.user, m.initials], ["users/bot7", "DB"]);
});

test("threads: canThread but in Spaces that do not thread; unread only for others' messages after the read time", async () => {
  const FLAT = "spaces/FLAT";
  const s = await setup({ world: (w) => {
    w.spaces.push({ name: FLAT, spaceType: "SPACE", displayName: "Flat", lastActiveTime: T(4), spaceThreadingState: "UNTHREADED_MESSAGES" });
    w.msgs[FLAT] = [];
    w.reads[TEAM] = T(3);
    w.msgs[TEAM].push(msg(TEAM, "mine", ME, "Me", 6, "mine"), msg(TEAM, "old", "users/3", "Ken Ito", 2, "old"));
  } });
  await s.office.page({ type: "show", conv: TEAM });
  const c = s.office.lastPost("conv");
  assert.equal(c.canThread, true);
  assert.deepEqual(c.messages.map((m) => [m.text, m.unread]), [["old", false], ["old team news", true], ["mine", false]]);
  await s.office.page({ type: "show", conv: DM });
  assert.equal(s.office.lastPost("conv").canThread, true);
  await s.office.page({ type: "show", conv: FLAT });
  assert.equal(s.office.lastPost("conv").canThread, false);
});

test("threads: one thread's messages on request, oldest first; another conversation's thread is refused without a call", async () => {
  const thread = { name: `${TEAM}/threads/t` };
  const s = await setup({ world: (w) => { w.msgs[TEAM].push(msg(TEAM, "r1", "users/2", "Hana Sato", 6, "re", { thread, threadReply: true }), msg(TEAM, "z", "users/2", "Hana Sato", 7, "else")); } });
  await s.office.page({ type: "thread", conv: TEAM, thread: thread.name });
  const p = s.office.lastPost("thread");
  assert.deepEqual([p.conv, p.thread, p.messages.map((m) => m.text)], [TEAM, thread.name, ["old team news", "re"]]);
  const n = s.w.lists.length;
  await s.office.page({ type: "thread", conv: DM, thread: thread.name });
  assert.equal(s.w.lists.length, n);
  s.w.fail.listMessages = new ApiError(500);
  await s.office.page({ type: "thread", conv: TEAM, thread: thread.name });
  assert.deepEqual(s.office.lastPost("thread"), { type: "thread", conv: TEAM, thread: thread.name, messages: [], error: "500" });
});

// ---- reactions ------------------------------------------------------------------------------------------------------

const MA = `${DM}/messages/a`;
const summary = (unicode, reactionCount) => ({ emoji: { unicode }, reactionCount });
const withReactions = (w) => {
  w.msgs[DM][0].emojiReactionSummaries = [summary("👍", 3), { emoji: { customEmoji: { uid: "u", emojiName: ":ship:" } }, reactionCount: 1 }];
  w.mine[MA] = [{ name: `${MA}/reactions/mine1`, emoji: { unicode: "👍" } }];
};
const seen = async (s, conv) => {
  await s.office.emit("panel.opened", { face: "chat" });
  await s.office.emit("panel.visible", { visible: true });
  await s.office.page({ type: "show", conv });
};
const count = (s, op) => s.w.calls.filter((c) => c === op).length;

test("reactions: the conversation comes first, then which are the person's; asked only where there are any, and once", async () => {
  const s = await setup({ world: withReactions });
  await s.office.page({ type: "ready" });
  await s.office.page({ type: "show", conv: DM });
  const conv = s.office.posts.find((p) => p.type === "conv");
  assert.deepEqual(conv.messages[0].reactions, [
    { emoji: "👍", label: "👍", count: 3, mine: false }, { emoji: null, label: ":ship:", count: 1, mine: false }]);
  assert.deepEqual(conv.messages[1].reactions, []);
  const r = s.office.lastPost("reactions");
  assert.deepEqual([r.conv, r.id, r.reactions[0]], [DM, MA, { emoji: "👍", label: "👍", count: 3, mine: true }]);
  assert.ok(s.office.posts.indexOf(r) > s.office.posts.indexOf(conv));
  assert.equal(count(s, "listReactions"), 1);
  await s.office.page({ type: "show", conv: DM });
  assert.equal(count(s, "listReactions"), 1, "the same summary is not asked about again");
  assert.equal(s.office.lastPost("conv").messages[0].reactions[0].mine, true);
});

test("react: adds, removes the person's own, and answers; already so counts as done", async () => {
  const s = await setup({ world: withReactions });
  await s.office.page({ type: "show", conv: DM });
  await s.office.page({ type: "react", conv: DM, id: MA, emoji: "🎉", on: true });
  assert.deepEqual(s.w.reacts, [["add", MA, "🎉"]]);
  assert.deepEqual(s.office.lastPost("reacted"), { type: "reacted", conv: DM, id: MA, emoji: "🎉", on: true, ok: true });
  await s.office.page({ type: "react", conv: DM, id: MA, emoji: "👍", on: false });
  assert.deepEqual(s.w.reacts.at(-1), ["remove", `${MA}/reactions/mine1`]);
  await s.office.page({ type: "react", conv: DM, id: `${DM}/messages/b`, emoji: "👀", on: false });
  assert.equal(s.w.reacts.length, 2, "nothing to remove");
  assert.equal(s.office.lastPost("reacted").ok, true);
  s.w.fail.addReaction = new ApiError(409);
  await s.office.page({ type: "react", conv: DM, id: MA, emoji: "👀", on: true });
  assert.equal(s.office.lastPost("reacted").ok, true);
  s.w.fail.addReaction = new ApiError(403);
  await s.office.page({ type: "react", conv: DM, id: MA, emoji: "🚀", on: true });
  assert.deepEqual(s.office.lastPost("reacted"), { type: "reacted", conv: DM, id: MA, emoji: "🚀", on: true, ok: false, error: "403" });
});

test("react: only one emoji, on a message of that conversation", async () => {
  const s = await setup();
  for (const bad of [{ emoji: "hello" }, { emoji: "👍👍" }, { emoji: "" }, { id: `${TEAM}/messages/t` }, { id: 7 }, { conv: "x" }]) {
    await s.office.page({ type: "react", conv: DM, id: MA, emoji: "👍", on: true, ...bad });
  }
  assert.deepEqual(s.w.reacts, []);
  for (const emoji of ["❤️", "❤", "👨‍👩‍👧", "✅"]) await s.office.page({ type: "react", conv: DM, id: MA, emoji, on: true });
  assert.equal(s.w.reacts.length, 4);
});

test("a round reads the conversation being looked at again, though its activity time did not move; an unchanged one posts nothing", async () => {
  const s = await setup();
  await seen(s, DM);
  await s.timers.advance(15000); // the read marks settle
  const convs = () => s.office.posts.filter((p) => p.type === "conv").length;
  const n = convs();
  const reads = () => s.w.lists.filter((l) => l.s === DM && l.pageSize === 50).length;
  const r = reads();
  await s.timers.advance(15000);
  assert.equal(reads(), r + 1, "read once in a round");
  assert.equal(convs(), n, "nothing changed: nothing posted");
  s.w.msgs[DM][0].emojiReactionSummaries = [summary("🎉", 1)];
  await s.timers.advance(15000);
  assert.equal(s.office.lastPost("conv").messages[0].reactions[0].emoji, "🎉");
  await s.office.emit("panel.visible", { visible: false });
  const hidden = reads();
  await s.timers.advance(15000);
  assert.equal(reads(), hidden, "not while hidden");
  await s.office.emit("panel.visible", { visible: true });
  await s.office.emit("panel.face", { face: "list", index: 1 });
  await s.timers.advance(15000);
  assert.equal(reads(), hidden, "not on the list face");
});

// ---- pictures -------------------------------------------------------------------------------------------------------

const upload = (name, contentType = "image/png") => ({ contentName: name, contentType, source: "UPLOADED_CONTENT", downloadUri: "https://chat.google.com/d",
  attachmentDataRef: { resourceName: `media-${name}` } });
const KEY = `${DM}/messages/a#0`;
const pictures = (bytes) => (w) => {
  w.msgs[DM][0].attachment = [upload("cat.png"), upload("notes.pdf", "application/pdf"), { contentName: "drive.png", contentType: "image/png", source: "DRIVE_FILE", driveDataRef: { driveFileId: "F" } }];
  w.msgs[DM][0].attachedGifs = [{ uri: "https://media.tenor.com/g.gif" }, { uri: "https://elsewhere.example/g.gif" }, { uri: "javascript:x" }];
  w.pics["media-cat.png"] = { mime: "image/png", bytes };
  w.pics["https://media.tenor.com/g.gif"] = { mime: "image/gif", bytes: Buffer.from("GIF89a") };
};
const run = async (s, ms) => { for (let t = 0; t < ms; t += 50) await s.timers.advance(50); };
const parts = (s, key = KEY) => s.office.posts.filter((p) => p.type === "image" && p.key === key);

test("pictures: uploaded pictures and known GIFs are images; other files, Drive files and other hosts stay attachments", async () => {
  const s = await setup({ world: pictures(Buffer.alloc(10)) });
  await s.office.page({ type: "show", conv: DM });
  const m = s.office.lastPost("conv").messages[0];
  assert.deepEqual(m.images, [
    { key: KEY, name: "cat.png", url: "https://chat.google.com/d" },
    { key: `${DM}/messages/a#1`, name: "GIF", url: "https://media.tenor.com/g.gif" }]);
  assert.deepEqual(m.attachments.map((a) => a.name), ["notes.pdf", "drive.png", "GIF"]);
  assert.equal(m.attachments[2].url, "https://elsewhere.example/g.gif");
});

test("pictures: come in parts that make the same bytes, at 14 a second; asked twice, downloaded once", async () => {
  const bytes = Buffer.from(Array.from({ length: 1048576 }, (_, i) => (i * 31) % 251));
  const s = await setup({ world: pictures(bytes) });
  await s.office.emit("panel.opened", { face: "chat" });
  await s.office.page({ type: "show", conv: DM });
  await Promise.all([s.office.page({ type: "image", key: KEY }), s.office.page({ type: "image", key: KEY })]);
  await run(s, 3000);
  const got = parts(s).slice(0, 8);
  assert.deepEqual(got.map((p) => [p.part, p.parts, p.mime]), Array.from({ length: 8 }, (_, i) => [i, 8, "image/png"]));
  assert.ok(got.every((p) => p.data.length <= 180000));
  assert.equal(Buffer.compare(Buffer.concat(got.map((p) => Buffer.from(p.data, "base64"))), bytes), 0);
  assert.deepEqual(s.w.fetched, ["media-cat.png"]);
  await s.office.page({ type: "image", key: KEY });
  await run(s, 1500);
  assert.deepEqual(s.w.fetched, ["media-cat.png"], "kept in memory");
});

test("pictures: one never shown is refused without a request; one that is none, or fails, says so", async () => {
  const s = await setup({ world: pictures(Buffer.alloc(10)) });
  await s.office.page({ type: "image", key: KEY });
  assert.deepEqual(parts(s), [{ type: "image", key: KEY, error: "unknown" }]);
  assert.deepEqual(s.w.fetched, []);
  await s.office.page({ type: "show", conv: DM });
  delete s.w.pics["media-cat.png"];
  await s.office.page({ type: "image", key: KEY });
  assert.equal(parts(s).at(-1).error, "notImage");
  s.w.fail.media = Object.assign(new Error("x"), { code: "tooBig" });
  await s.office.page({ type: "image", key: KEY });
  assert.equal(parts(s).at(-1).error, "tooBig");
  s.w.fail.media = new ApiError(503);
  await s.office.page({ type: "image", key: KEY });
  assert.equal(parts(s).at(-1).error, "503");
});

test("pictures: another conversation, a closed panel or signing out drops the parts that wait; signing out forgets them", async () => {
  for (const leave of [(s) => s.office.page({ type: "show", conv: TEAM }), (s) => s.office.emit("panel.closed"), (s) => s.office.page({ type: "signOut" })]) {
    const s = await setup({ world: pictures(Buffer.alloc(1048576, 3)) });
    await s.office.emit("panel.opened", { face: "chat" });
    await s.office.page({ type: "show", conv: DM });
    await s.office.page({ type: "image", key: KEY });
    await leave(s);
    const n = parts(s).length;
    assert.ok(n < 8);
    await run(s, 2000);
    assert.equal(parts(s).length, n);
  }
});

test("media cache: the least recently used goes first; a failure is not kept", async () => {
  const { createMedia } = await import("../../examples/mods/google-chat/lib/media.mjs");
  const asked = [];
  const api = { media: async (n) => { asked.push(n); if (n === "media-bad") throw new ApiError(500); return { mime: "image/png", bytes: Buffer.alloc(40) }; } };
  const media = createMedia({ api, cacheMax: 100 });
  const [a, b, c, bad] = ["a", "b", "c", "bad"].map((n) => media.note({ name: `${DM}/messages/${n}`, attachment: [upload(n)] })[0].key);
  await media.get(a); await media.get(b); await media.get(a); await media.get(c); await media.get(a);
  assert.deepEqual(asked, ["media-a", "media-b", "media-c"]);
  await media.get(b);
  assert.equal(asked.at(-1), "media-b", "b had to go");
  await assert.rejects(media.get(bad));
  await assert.rejects(media.get(bad));
  assert.equal(asked.filter((n) => n === "media-bad").length, 2);
});

// ---- review fixes: a read that a reaction overtook --------------------------------------------------------------------

/** listMessages answers with what was there when asked, but only once let go. */
function slowReads(s) {
  const real = s.w.api.listMessages.bind(s.w.api);
  const held = [];
  s.w.api.listMessages = async (...a) => { const r = await real(...a); await new Promise((go) => held.push(go)); return r; };
  return { go: async () => { held.shift()?.(); await settle(); }, held };
}
const likes = (s) => s.office.posts.filter((p) => p.type === "conv").map((p) => p.messages[0].reactions[0]);

test("react: a read from before the reaction, answered after it, is not shown; the next one is", async () => {
  const s = await setup({ world: withReactions });
  await seen(s, DM);
  s.w.msgs[DM][1].text = "edited"; // so that the read under way has something to post
  const slow = slowReads(s);
  await s.timers.advance(15000); // a round reads the conversation: held, with 3
  assert.equal(slow.held.length, 1);
  const n = likes(s).length;
  await s.office.page({ type: "react", conv: DM, id: MA, emoji: "👍", on: false });
  s.w.msgs[DM][0].emojiReactionSummaries = [summary("👍", 2)];
  assert.equal(s.office.lastPost("reacted").ok, true);
  await slow.go();
  assert.equal(likes(s).length, n, "the old count is not posted");
  await slow.go();
  assert.deepEqual([likes(s).at(-1).count, likes(s).at(-1).mine], [2, false]);
});

test("react: a read answered while the reaction is on its way is held back too, but not for ever", async () => {
  const s = await setup({ world: withReactions });
  await seen(s, DM);
  await s.timers.advance(15000);
  let done;
  s.w.api.addReaction = () => new Promise((r) => { done = r; });
  await s.office.page({ type: "react", conv: DM, id: MA, emoji: "🎉", on: true });
  s.w.msgs[DM][0].emojiReactionSummaries = [summary("👍", 3), summary("🎉", 1)];
  const n = likes(s).length;
  await s.timers.advance(15000 - 6000);
  await s.timers.advance(6000);
  assert.ok(likes(s).length > n, "a reaction that hangs holds nothing back after 10 s");
  done({ name: `${MA}/reactions/x`, emoji: { unicode: "🎉" } });
  await settle();
  const s2 = await setup({ world: withReactions });
  await s2.office.page({ type: "show", conv: DM });
  let done2;
  s2.w.api.addReaction = () => new Promise((r) => { done2 = r; });
  await s2.office.page({ type: "react", conv: DM, id: MA, emoji: "🎉", on: true });
  s2.w.msgs[DM][0].emojiReactionSummaries = [summary("👍", 3), summary("🎉", 1)];
  const n2 = likes(s2).length;
  await s2.office.page({ type: "send", conv: DM, text: "hi" }); // reads the conversation again
  assert.equal(likes(s2).length, n2);
  done2({ name: `${MA}/reactions/x`, emoji: { unicode: "🎉" } });
  await settle();
  const last = s2.office.lastPost("conv");
  assert.equal(last.messages.at(-1).text, "hi");
  assert.deepEqual(last.messages[0].reactions[1], { emoji: "🎉", label: "🎉", count: 1, mine: true });
});

test("threads: replies are unread by the read time from before the conversation was shown, though it is read by now", async () => {
  const thread = { name: `${DM}/threads/a` };
  const s = await setup({ world: (w) => { w.msgs[DM].push(msg(DM, "r1", "users/2", "Hana Sato", 4, "re", { thread, threadReply: true })); } });
  await seen(s, DM);
  assert.ok(s.w.readsSet.length > 0, "marked read already");
  await s.office.page({ type: "thread", conv: DM, thread: thread.name });
  assert.equal(s.office.lastPost("thread").messages.at(-1).unread, true);
});

// ---- muted Spaces ----------------------------------------------------------------------------------------------------

const atMe = { annotations: [{ type: "USER_MENTION", userMention: { user: { name: ME } } }] };
const teamRow = (s) => s.office.lastPost("list").convs.find((c) => c.id === TEAM);
const lastOf = (s, t) => s.office.of(t).at(-1)?.[1];
const quietDm = (w) => { w.reads[DM] = T(9); };

test("mute: a plain message shows nowhere and moves nothing; a mention counts, is in the inbox and notifies", async () => {
  const s = await setup({ world: quietDm, muted: [TEAM] });
  await s.office.page({ type: "ready" });
  assert.equal(teamRow(s).muted, true);
  s.w.add(TEAM, msg(TEAM, "u", "users/3", "Ken Ito", 20, "lunch?"));
  await s.timers.advance(15000);
  assert.equal(teamRow(s).unread, 0);
  assert.equal(teamRow(s).last.text, "lunch?", "the row still says what was last");
  assert.deepEqual([lastOf(s, "unread"), lastOf(s, "inbox.set")], [0, []]);
  assert.deepEqual([s.office.of("trigger").length, s.office.of("notify").length], [0, 0]);
  s.w.add(TEAM, msg(TEAM, "v", "users/3", "Ken Ito", 21, "@Me look", atMe));
  await s.timers.advance(15000);
  assert.equal(teamRow(s).unread, 1);
  assert.equal(lastOf(s, "unread"), 1);
  assert.deepEqual(lastOf(s, "inbox.set").map((e) => e.line), ["Ken Ito: @Me look"]);
  assert.deepEqual([s.office.of("trigger").length, s.office.of("notify").length], [1, 1]);
});

test("mute: takes effect at once, both ways, and is saved", async () => {
  const s = await setup({ world: (w) => { quietDm(w); w.reads[TEAM] = T(1); } });
  await s.office.page({ type: "ready" });
  assert.deepEqual([teamRow(s).unread, teamRow(s).muted], [1, false]);
  await s.office.page({ type: "mute", conv: TEAM, on: true });
  assert.deepEqual([teamRow(s).unread, teamRow(s).muted, lastOf(s, "unread")], [0, true, 0]);
  await s.office.page({ type: "mute", conv: TEAM, on: false });
  assert.deepEqual([teamRow(s).unread, teamRow(s).muted, lastOf(s, "unread")], [1, false, 1]);
  assert.deepEqual(s.saved, [[TEAM], []]);
});

test("mute: only a Space that is there; one that cannot be saved holds until the restart, and the log says so", async () => {
  const s = await setup({ noDisk: true });
  await s.office.page({ type: "ready" });
  for (const m of [{ conv: DM, on: true }, { conv: "spaces/NONE", on: true }, { conv: TEAM, on: "yes" }, { on: true }]) await s.office.page({ type: "mute", ...m });
  assert.ok(s.office.lastPost("list").convs.every((c) => !c.muted));
  await s.office.page({ type: "mute", conv: TEAM, on: true });
  assert.equal(teamRow(s).muted, true);
  assert.ok(s.office.logs.some((l) => /muted Spaces could not be saved/.test(l)));
});

test("mute: looking at a muted Space still marks it read at Google", async () => {
  const s = await setup({ world: (w) => { quietDm(w); w.reads[TEAM] = T(1); }, muted: [TEAM] });
  await seen(s, TEAM);
  assert.deepEqual(s.w.readsSet, [[TEAM, T(4)]]);
});

test("threads: a direct message whose reply Google puts outside the thread says so, and offers threads no more", async () => {
  const s = await setup({ world: (w) => { w.flat = true; } });
  await s.office.page({ type: "show", conv: DM });
  await s.office.page({ type: "send", conv: DM, text: "re", thread: `${DM}/threads/a` });
  assert.deepEqual(s.office.lastPost("sent"), { type: "sent", conv: DM, thread: `${DM}/threads/a`, ok: true, misplaced: true });
  assert.equal(s.office.lastPost("conv").canThread, false);
  await s.office.page({ type: "send", conv: TEAM, text: "re", thread: `${TEAM}/threads/t` });
  assert.equal(s.office.lastPost("sent").misplaced, true);
  await s.office.page({ type: "show", conv: TEAM });
  assert.equal(s.office.lastPost("conv").canThread, true, "a Space threads; only that thread was gone");
});

test("quotes: a quoting message carries who and what it quotes; an edited message its version", async () => {
  const s = await setup({ world: (w) => {
    w.msgs[DM][0].lastUpdateTime = T(3);
    w.msgs[DM][1].quotedMessageMetadata = { name: `${DM}/messages/a`, lastUpdateTime: T(3), quoteType: "REPLY",
      quotedMessageSnapshot: { sender: "users/2", text: "x".repeat(900) } };
  } });
  await s.office.page({ type: "show", conv: DM });
  const [a, b] = s.office.lastPost("conv").messages;
  assert.equal(a.updated, T(3));
  assert.equal("quote" in a, false);
  assert.deepEqual([b.quote.id, b.quote.user, b.quote.sender, b.quote.text.length], [`${DM}/messages/a`, "users/2", "", 301]);
});

test("quotes: sent with the message's name and version; another conversation's message is refused", async () => {
  const s = await setup();
  await s.office.page({ type: "send", conv: DM, text: "yes", quote: { id: `${DM}/messages/a`, time: T(2) } });
  assert.deepEqual(s.w.sent, [{ s: DM, text: "yes", thread: undefined, quote: { name: `${DM}/messages/a`, lastUpdateTime: T(2) } }]);
  await s.office.page({ type: "send", conv: DM, text: "yes", quote: { id: `${TEAM}/messages/t`, time: T(2) } });
  await s.office.page({ type: "send", conv: DM, text: "yes", quote: { id: `${DM}/messages/a`, time: "soon" } });
  assert.equal(s.w.sent.length, 1);
});

const part = (id, n, parts, data, more = {}) => ({ type: "upload", id, conv: DM, name: "cat.png", mime: "image/png", part: n, parts, data: Buffer.from(data).toString("base64"), ...more });

test("files: parts are put together, uploaded and attached; the answer carries ref; without text it is sent too", async () => {
  const s = await setup();
  await s.office.page(part("s1-0", 0, 2, "ab"));
  assert.deepEqual(s.office.lastPost("uploaded"), { type: "uploaded", id: "s1-0", next: 1 });
  await s.office.page(part("s1-0", 1, 2, "cd"));
  await s.office.page({ type: "send", conv: DM, text: "", ref: "s1", files: ["s1-0"] });
  assert.equal(s.w.uploads.length, 1);
  assert.deepEqual([s.w.uploads[0].s, s.w.uploads[0].name, s.w.uploads[0].mime, String(s.w.uploads[0].bytes)], [DM, "cat.png", "image/png", "abcd"]);
  assert.deepEqual(s.w.sent[0].attachments, [{ attachmentDataRef: { attachmentUploadToken: "up1" } }]);
  assert.deepEqual(s.office.lastPost("sent"), { type: "sent", conv: DM, ref: "s1", ok: true });
  await s.office.page({ type: "send", conv: DM, text: "again", ref: "s2", files: ["s1-0"] });
  assert.deepEqual(s.office.lastPost("sent"), { type: "sent", conv: DM, ref: "s2", ok: false, error: "lost", text: "again" }, "the bytes are not kept");
});

test("files: a lost part, a type that is no picture and too many bytes are refused; a refused upload sends nothing", async () => {
  const s = await setup();
  await s.office.page(part("a-0", 1, 2, "cd"));
  assert.deepEqual(s.office.lastPost("uploaded"), { type: "uploaded", id: "a-0", error: "lost" });
  await s.office.page(part("b-0", 0, 1, "x", { mime: "text/html" }));
  assert.equal(s.office.lastPost("uploaded").error, "type");
  await s.office.page(part("c-0", 0, 99999, "x"));
  assert.equal(s.office.lastPost("uploaded").error, "size");
  s.w.fail.upload = new ApiError(403, "PERMISSION_DENIED");
  await s.office.page(part("d-0", 0, 1, "x"));
  await s.office.page({ type: "send", conv: DM, text: "look", ref: "d", files: ["d-0"] });
  assert.deepEqual(s.office.lastPost("sent"), { type: "sent", conv: DM, ref: "d", ok: false, error: "403", text: "look" });
  assert.equal(s.w.sent.length, 0);
});
