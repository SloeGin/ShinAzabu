import { test } from "node:test";
import assert from "node:assert/strict";
import * as model from "../../examples/mods/google-chat/lib/model.mjs";

const ME = "users/1";

const msg = (id, sender, text, createTime, extra = {}) => ({
  name: `spaces/AAA/messages/${id}`,
  sender: { name: sender, displayName: sender === ME ? "Me" : `Name ${sender}`, type: "HUMAN" },
  createTime,
  text,
  thread: { name: "spaces/AAA/threads/T1" },
  ...extra,
});
const conv = (id, kind, name, unread, extra = {}) => ({
  id, kind, name, lastActiveTime: "2026-12-20T10:00:00Z", lastReadTime: null,
  unread, last: unread[unread.length - 1] || null, ...extra,
});
const mention = (user) => ({ annotations: [{ type: "USER_MENTION", userMention: { user: { name: user }, type: "ADD" } }] });

test("conversationName: space uses displayName", () => {
  const { conversationName } = model;
  assert.equal(conversationName({ spaceType: "SPACE", displayName: "Team" }, [], ME), "Team");
});

test("conversationName: DM is the other member, null when unknown", () => {
  const { conversationName } = model;
  const members = [{ name: ME, displayName: "Me" }, { name: "users/2", displayName: "Hana Sato" }];
  assert.equal(conversationName({ spaceType: "DIRECT_MESSAGE", displayName: "" }, members, ME), "Hana Sato");
  assert.equal(conversationName({ spaceType: "DIRECT_MESSAGE" }, [{ name: ME, displayName: "Me" }, { name: "users/2" }], ME), null);
  assert.equal(conversationName({ spaceType: "DIRECT_MESSAGE" }, [], ME), null);
});

test("conversationName: group chat lists first names, 'A, B and 2 more' past three", () => {
  const { conversationName } = model;
  const m = (n, d) => ({ name: `users/${n}`, displayName: d });
  const sp = { spaceType: "GROUP_CHAT", displayName: "" };
  assert.equal(conversationName(sp, [m(1, "Me"), m(2, "Ann Lee"), m(3, "Bob Ray"), m(4, "Cy Doe")], ME), "Ann, Bob and Cy");
  assert.equal(conversationName(sp, [m(1, "Me"), m(2, "Ann Lee"), m(3, "Bob Ray"), m(4, "Cy Doe"), m(5, "Di Fox"), m(6, "Ed Gu")], ME), "Ann, Bob and 3 more");
  assert.equal(conversationName(sp, [m(1, "Me"), m(2, "Ann Lee"), m(3, "Bob Ray"), m(4, "Cy Doe"), m(5, "Di Fox")], ME), "Ann, Bob and 2 more");
});

test("unreadOf: excludes read and own messages", () => {
  const { unreadOf } = model;
  const ms = [
    msg("1", "users/2", "old", "2026-12-20T09:00:00Z"),
    msg("2", "users/2", "new", "2026-12-20T10:00:00Z"),
    msg("3", ME, "mine", "2026-12-20T10:01:00Z"),
  ];
  assert.deepEqual(unreadOf(ms, "2026-12-20T09:30:00Z", ME).map((m) => m.text), ["new"]);
  assert.deepEqual(unreadOf(ms, null, ME).map((m) => m.text), ["old", "new"]);
});

test("unreadOf: caps at 100 (the newest)", () => {
  const { unreadOf } = model;
  const ms = [];
  for (let i = 0; i < 130; i++) ms.push(msg(String(i), "users/2", `t${i}`, new Date(Date.UTC(2026, 11, 20, 0, 0, i)).toISOString()));
  const out = unreadOf(ms, null, ME);
  assert.equal(out.length, 100);
  assert.equal(out[99].text, "t129");
});

test("inboxEntries: newest first, line format, whitespace collapsed, cut to 200", () => {
  const { inboxEntries } = model;
  const a = conv("spaces/A", "SPACE", "Alpha", [msg("1", "users/2", "hello\n  there\tfriend", "2026-12-20T09:00:00Z")]);
  const b = conv("spaces/B", "SPACE", "Beta", [msg("2", "users/3", "x".repeat(500), "2026-12-20T11:00:00Z")]);
  const c = conv("spaces/C", "SPACE", "Gamma", []);
  const e = inboxEntries([a, b, c]);
  assert.deepEqual(e.map((x) => x.id), ["spaces/B", "spaces/A"]);
  assert.equal(e[1].line, "Name users/2: hello there friend");
  assert.equal(e[1].title, "Alpha");
  assert.equal(e[1].at, Date.parse("2026-12-20T09:00:00Z"));
  assert.equal(e[0].line.length, 200);
});

test("inboxEntries: DM with unknown name gets a null-safe title", () => {
  const { inboxEntries } = model;
  const d = conv("spaces/D", "DIRECT_MESSAGE", null, [msg("1", "users/2", "hi", "2026-12-20T09:00:00Z")]);
  const [e] = inboxEntries([d]);
  assert.equal(e.title, "Google Chat");
});

test("a conversation missing from the next list drops out (Review Focus 2)", () => {
  const { inboxEntries, totalUnread } = model;
  const a = conv("spaces/A", "SPACE", "Alpha", [msg("1", "users/2", "a", "2026-12-20T09:00:00Z"), msg("2", "users/2", "b", "2026-12-20T09:01:00Z")]);
  const b = conv("spaces/B", "SPACE", "Beta", [msg("3", "users/3", "c", "2026-12-20T10:00:00Z")]);
  assert.equal(totalUnread([a, b]), 3);
  assert.equal(inboxEntries([a, b]).length, 2);
  assert.equal(totalUnread([a]), 2);
  assert.deepEqual(inboxEntries([a]).map((x) => x.id), ["spaces/A"]);
});

test("own phone message is not unread and yields no notification (Review Focus 3)", () => {
  const { unreadOf, notifications } = model;
  const mine = msg("1", ME, "from phone", "2026-12-20T10:00:00Z", mention(ME));
  assert.deepEqual(unreadOf([mine], null, ME), []);
  const dm = conv("spaces/D", "DIRECT_MESSAGE", "Hana", []);
  assert.deepEqual(notifications([{ conv: dm, msg: mine }], { me: ME, shownConv: null }), []);
});

test("notifications: DM yes, mention yes, plain space message no", () => {
  const { notifications } = model;
  const dm = conv("spaces/D", "DIRECT_MESSAGE", "Hana", []);
  const sp = conv("spaces/S", "SPACE", "Team", []);
  const o = { me: ME, shownConv: null };
  const r1 = notifications([{ conv: dm, msg: msg("1", "users/2", "hi", "2026-12-20T10:00:00Z") }], o);
  assert.equal(r1.length, 1);
  assert.equal(r1[0].entryId, "spaces/D");
  assert.equal(r1[0].title, "Name users/2");
  assert.equal(r1[0].body, "hi");
  const r2 = notifications([{ conv: sp, msg: msg("2", "users/2", "@me look", "2026-12-20T10:00:00Z", mention(ME)) }], o);
  assert.equal(r2.length, 1);
  assert.equal(r2[0].title, "Name users/2 (Team)");
  assert.equal(r2[0].entryId, "spaces/S");
  assert.deepEqual(notifications([{ conv: sp, msg: msg("3", "users/2", "plain", "2026-12-20T10:00:00Z") }], o), []);
  assert.deepEqual(notifications([{ conv: sp, msg: msg("4", "users/2", "other", "2026-12-20T10:00:00Z", mention("users/9")) }], o), []);
});

test("notifications: not for the shown conversation", () => {
  const { notifications } = model;
  const dm = conv("spaces/D", "DIRECT_MESSAGE", "Hana", []);
  const n = [{ conv: dm, msg: msg("1", "users/2", "hi", "2026-12-20T10:00:00Z") }];
  assert.deepEqual(notifications(n, { me: ME, shownConv: "spaces/D" }), []);
  assert.equal(notifications(n, { me: ME, shownConv: "spaces/X" }).length, 1);
});

test("notifications: one per conversation, its newest", () => {
  const { notifications } = model;
  const dm = conv("spaces/D", "DIRECT_MESSAGE", "Hana", []);
  const r = notifications([
    { conv: dm, msg: msg("2", "users/2", "second", "2026-12-20T10:01:00Z") },
    { conv: dm, msg: msg("1", "users/2", "first", "2026-12-20T10:00:00Z") },
  ], { me: ME, shownConv: null });
  assert.equal(r.length, 1);
  assert.equal(r[0].body, "second");
});

test("notifications: DM with unknown name and sender without displayName still has a title", () => {
  const { notifications } = model;
  const dm = conv("spaces/D", "DIRECT_MESSAGE", null, []);
  const m = { ...msg("1", "users/2", "hi", "2026-12-20T10:00:00Z"), sender: { name: "users/2", type: "HUMAN" } };
  const [n] = notifications([{ conv: dm, msg: m }], { me: ME, shownConv: null });
  assert.equal(n.title, "Google Chat");
});

test("unreadOf: the cap keeps older messages that mention the person", () => {
  const at = (i) => new Date(Date.UTC(2026, 11, 20, 0, 0, i)).toISOString();
  const list = Array.from({ length: 130 }, (_, i) => msg(String(i), "users/2", `t${i}`, at(i), i === 3 ? mention(ME) : i === 4 ? mention("users/9") : undefined));
  const out = model.unreadOf(list, null, ME);
  assert.deepEqual([out.length, out[0].text, out[1].text], [101, "t3", "t30"]);
});

test("heard: a muted conversation keeps only the unread that mention the person; others are as they were", () => {
  const plain = msg("1", "users/2", "plain", "2026-12-20T10:00:00Z");
  const all = msg("2", "users/2", "@all", "2026-12-20T10:01:00Z", mention("users/all"));
  const me = msg("3", "users/2", "@me", "2026-12-20T10:02:00Z", mention(ME));
  const a = { id: "spaces/A", unread: [plain, all, me] };
  const b = { id: "spaces/B", unread: [plain] };
  const [x, y] = model.heard([a, b], new Set(["spaces/A"]), ME);
  assert.deepEqual(x.unread, [me]);
  assert.equal(y, b);
  assert.equal(a.unread.length, 3, "the conversation itself is not changed");
});
