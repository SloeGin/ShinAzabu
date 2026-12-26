import { test } from "node:test";
import assert from "node:assert/strict";
import { ChatApi, ApiError } from "../../examples/mods/google-chat/lib/api.mjs";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
function fakeFetch(answer) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url: new URL(String(url)), init });
    return answer(new URL(String(url)), init, calls.length);
  };
  f.calls = calls;
  return f;
}
const api = (fetch, extra = {}) =>
  new ChatApi({ fetch, token: async () => "tok", onUnauthorized: async () => "tok2", ...extra });
const auth = (call) => call.init.headers?.authorization ?? call.init.headers?.Authorization;

test("listSpaces: follows every page with pageSize 1000", async () => {
  const fetch = fakeFetch((u) => {
    if (!u.searchParams.get("pageToken")) return json({ spaces: [{ name: "spaces/A" }], nextPageToken: "p2" });
    return json({ spaces: [{ name: "spaces/B" }] });
  });
  const spaces = await api(fetch).listSpaces();
  assert.deepEqual(spaces.map((s) => s.name), ["spaces/A", "spaces/B"]);
  assert.equal(fetch.calls.length, 2);
  assert.equal(fetch.calls[0].url.origin + fetch.calls[0].url.pathname, "https://chat.googleapis.com/v1/spaces");
  assert.equal(fetch.calls[0].url.searchParams.get("pageSize"), "1000");
  assert.equal(fetch.calls[1].url.searchParams.get("pageToken"), "p2");
  assert.equal(auth(fetch.calls[0]), "Bearer tok");
});

test("listMessages: before (Load earlier) filters createTime <, also with after", async () => {
  const fetch = fakeFetch(() => json({ messages: [] }));
  await api(fetch).listMessages("spaces/A", { before: "2026-12-20T10:00:00.123456Z", pageSize: 50, desc: true });
  assert.equal(fetch.calls[0].url.searchParams.get("filter"), 'createTime < "2026-12-20T10:00:00.123456Z"');
  await api(fetch).listMessages("spaces/A", { after: "2026-12-19T00:00:00Z", before: "2026-12-20T00:00:00Z", pageSize: 1 });
  assert.equal(fetch.calls[1].url.searchParams.get("filter"), 'createTime > "2026-12-19T00:00:00Z" AND createTime < "2026-12-20T00:00:00Z"');
});

test("listMessages: filter, order and page", async () => {
  const fetch = fakeFetch(() => json({ messages: [{ name: "spaces/A/messages/1" }], nextPageToken: "n" }));
  const r = await api(fetch).listMessages("spaces/A", { after: "2026-12-20T10:00:00Z", pageSize: 50, desc: true, pageToken: "t" });
  assert.deepEqual(r, { messages: [{ name: "spaces/A/messages/1" }], nextPageToken: "n" });
  const u = fetch.calls[0].url;
  assert.equal(u.pathname, "/v1/spaces/A/messages");
  assert.equal(u.searchParams.get("pageSize"), "50");
  assert.equal(u.searchParams.get("orderBy"), "createTime desc");
  assert.equal(u.searchParams.get("filter"), 'createTime > "2026-12-20T10:00:00Z"');
  assert.equal(u.searchParams.get("pageToken"), "t");

  const empty = fakeFetch(() => json({}));
  assert.deepEqual(await api(empty).listMessages("spaces/A", { pageSize: 50 }), { messages: [], nextPageToken: null });
  const u2 = empty.calls[0].url;
  assert.equal(u2.searchParams.get("filter"), null);
  assert.equal(u2.searchParams.get("pageToken"), null);
  assert.notEqual(u2.searchParams.get("orderBy"), "createTime desc");
});

test("readState / setReadState: users/me path, PATCH with updateMask", async () => {
  const fetch = fakeFetch((u, init) =>
    json({ name: "users/me/spaces/A/spaceReadState", lastReadTime: init.method === "PATCH" ? "2026-12-20T11:00:00Z" : "2026-12-20T09:00:00Z" }));
  const a = api(fetch);
  assert.equal(await a.readState("spaces/A"), "2026-12-20T09:00:00Z");
  assert.equal(fetch.calls[0].url.pathname, "/v1/users/me/spaces/A/spaceReadState");
  await a.setReadState("spaces/A", "2026-12-20T11:00:00Z");
  const c = fetch.calls[1];
  assert.equal(c.init.method, "PATCH");
  assert.equal(c.url.pathname, "/v1/users/me/spaces/A/spaceReadState");
  assert.equal(c.url.searchParams.get("updateMask"), "lastReadTime");
  assert.deepEqual(JSON.parse(c.init.body), { lastReadTime: "2026-12-20T11:00:00Z" });
  const none = fakeFetch(() => json({ name: "users/me/spaces/A/spaceReadState" }));
  assert.equal(await api(none).readState("spaces/A"), null);
});

test("members: every page, flattened to the member objects", async () => {
  const fetch = fakeFetch((u) => u.searchParams.get("pageToken")
    ? json({ memberships: [{ name: "spaces/A/members/2", member: { name: "users/2", displayName: "B", type: "HUMAN" } }] })
    : json({ memberships: [{ name: "spaces/A/members/1", member: { name: "users/1", displayName: "A", type: "HUMAN" } }, { name: "spaces/A/members/g" }], nextPageToken: "x" }));
  const m = await api(fetch).members("spaces/A");
  assert.deepEqual(m, [{ name: "users/1", displayName: "A", type: "HUMAN" }, { name: "users/2", displayName: "B", type: "HUMAN" }]);
  assert.equal(fetch.calls[0].url.pathname, "/v1/spaces/A/members");
});

test("send: the reply option only with a thread", async () => {
  const fetch = fakeFetch((u, init) => json({ name: "spaces/A/messages/9", ...JSON.parse(init.body) }));
  const a = api(fetch);
  const plain = await a.send("spaces/A", "hello");
  assert.equal(plain.name, "spaces/A/messages/9");
  let c = fetch.calls[0];
  assert.equal(c.init.method, "POST");
  assert.equal(c.url.pathname, "/v1/spaces/A/messages");
  assert.equal(c.url.searchParams.get("messageReplyOption"), null);
  assert.deepEqual(JSON.parse(c.init.body), { text: "hello" });

  await a.send("spaces/A", "in thread", "spaces/A/threads/T1");
  c = fetch.calls[1];
  assert.equal(c.url.searchParams.get("messageReplyOption"), "REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD");
  assert.deepEqual(JSON.parse(c.init.body), { text: "in thread", thread: { name: "spaces/A/threads/T1" } });
});

test("a 401 calls onUnauthorized once and retries with the new token", async () => {
  let refreshed = 0;
  const fetch = fakeFetch((u, init, n) => (n === 1 ? json({ error: { code: 401 } }, 401) : json({ spaces: [] })));
  const a = api(fetch, { onUnauthorized: async () => { refreshed++; return "tok2"; } });
  assert.deepEqual(await a.listSpaces(), []);
  assert.equal(refreshed, 1);
  assert.equal(auth(fetch.calls[0]), "Bearer tok");
  assert.equal(auth(fetch.calls[1]), "Bearer tok2");

  // A second 401 after the retry is an ApiError, not a loop.
  refreshed = 0;
  const always = fakeFetch(() => json({}, 401));
  const b = api(always, { onUnauthorized: async () => { refreshed++; return "tok2"; } });
  await assert.rejects(b.listSpaces(), (e) => e instanceof ApiError && e.status === 401);
  assert.equal(refreshed, 1);
  assert.equal(always.calls.length, 2);
});

test("other non-2xx throw ApiError with the status", async () => {
  const fetch = fakeFetch(() => json({ error: { code: 403, status: "PERMISSION_DENIED", message: "secret detail" } }, 403));
  await assert.rejects(api(fetch).listMessages("spaces/A", { pageSize: 50 }), (e) => {
    assert.ok(e instanceof ApiError);
    assert.equal(e.status, 403);
    assert.doesNotMatch(e.message, /spaces\/A|secret detail/);
    return true;
  });
  const busy = fakeFetch(() => json({}, 429));
  await assert.rejects(api(busy).listSpaces(), (e) => e instanceof ApiError && e.status === 429);
});

test("person: People API by user id, primary name and photo, Google's own default picture too", async () => {
  const fetch = fakeFetch(() => json({
    resourceName: "people/123",
    names: [{ displayName: "Other", metadata: { primary: false } }, { displayName: "Hana Sato", metadata: { primary: true } }],
    photos: [{ url: "https://lh3.googleusercontent.com/a/x=s100", metadata: { primary: true } }],
  }));
  assert.deepEqual(await api(fetch).person("users/123"), { name: "Hana Sato", photoUrl: "https://lh3.googleusercontent.com/a/x=s100" });
  const u = fetch.calls[0].url;
  assert.equal(u.origin + u.pathname, "https://people.googleapis.com/v1/people/123");
  assert.equal(u.searchParams.get("personFields"), "names,photos");
  assert.equal(auth(fetch.calls[0]), "Bearer tok");

  const plain = fakeFetch(() => json({ photos: [{ url: "https://lh3.googleusercontent.com/a/d=s100", default: true }] }));
  assert.deepEqual(await api(plain).person("users/9"), { name: null, photoUrl: "https://lh3.googleusercontent.com/a/d=s100" });
});

test("me: the person's Chat user name from People API's people/me id", async () => {
  const fetch = fakeFetch(() => json({ resourceName: "people/1234567890", etag: "e" }));
  assert.equal(await api(fetch).me(), "users/1234567890");
  const u = fetch.calls[0].url;
  assert.equal(u.origin + u.pathname, "https://people.googleapis.com/v1/people/me");
  assert.equal(u.searchParams.get("personFields"), "metadata");
  assert.equal(auth(fetch.calls[0]), "Bearer tok");
  const odd = fakeFetch(() => json({ resourceName: "nobody" }));
  await assert.rejects(api(odd).me(), (e) => e instanceof ApiError);
});

test("photo: 64 px, image/* only, at most 256 KiB, as a data URL, no token sent", async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const fetch = fakeFetch(() => new Response(png, { status: 200, headers: { "content-type": "image/png" } }));
  const a = api(fetch);
  assert.equal(await a.photo("https://lh3.googleusercontent.com/a/x=s100"), `data:image/png;base64,${png.toString("base64")}`);
  assert.equal(fetch.calls[0].url.href, "https://lh3.googleusercontent.com/a/x=s64");
  assert.equal(auth(fetch.calls[0]), undefined);
  await a.photo("https://lh3.googleusercontent.com/a/y");
  assert.equal(fetch.calls[1].url.href, "https://lh3.googleusercontent.com/a/y=s64");

  const html = fakeFetch(() => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } }));
  assert.equal(await api(html).photo("https://lh3.googleusercontent.com/a/x"), null);
  const big = fakeFetch(() => new Response(Buffer.alloc(256 * 1024 + 1), { status: 200, headers: { "content-type": "image/jpeg" } }));
  assert.equal(await api(big).photo("https://lh3.googleusercontent.com/a/x"), null);
  const never = fakeFetch(() => { throw new Error("must not fetch"); });
  assert.equal(await api(never).photo("http://example.com/x.png"), null);
  assert.equal(await api(never).photo("not a url"), null);
});

test("listMessages: one thread, alone and with a time; a bad thread name is refused without a call", async () => {
  const fetch = fakeFetch(() => json({ messages: [] }));
  await api(fetch).listMessages("spaces/A", { thread: "spaces/A/threads/T", pageSize: 1000 });
  assert.equal(fetch.calls[0].url.searchParams.get("filter"), "thread.name = spaces/A/threads/T");
  await api(fetch).listMessages("spaces/A", { after: "2026-12-20T10:00:00Z", thread: "spaces/A/threads/T", pageSize: 9 });
  assert.equal(fetch.calls[1].url.searchParams.get("filter"), 'createTime > "2026-12-20T10:00:00Z" AND thread.name = spaces/A/threads/T');
  await assert.rejects(api(fetch).listMessages("spaces/A", { thread: "spaces/A/threads/T OR x", pageSize: 9 }), TypeError);
  assert.equal(fetch.calls.length, 2);
});

test("reactions: list the person's own (every page), add, remove; bad names are refused without a call", async () => {
  const M = "spaces/A/messages/m1.m1";
  const fetch = fakeFetch((u, init) => {
    if (init.method !== "GET") return json({ name: `${M}/reactions/r9` });
    return u.searchParams.get("pageToken") ? json({ reactions: [{ name: `${M}/reactions/r2`, emoji: { unicode: "👍" } }] })
      : json({ reactions: [{ name: `${M}/reactions/r1`, emoji: { unicode: "🎉" } }], nextPageToken: "n" });
  });
  const a = api(fetch);
  assert.deepEqual((await a.listReactions(M, "users/1")).map((r) => r.emoji.unicode), ["🎉", "👍"]);
  assert.equal(fetch.calls[0].url.pathname, `/v1/${M}/reactions`);
  assert.equal(fetch.calls[0].url.searchParams.get("filter"), 'user.name = "users/1"');
  await a.addReaction(M, "👍");
  const add = fetch.calls.at(-1);
  assert.deepEqual([add.init.method, add.url.pathname, JSON.parse(add.init.body)], ["POST", `/v1/${M}/reactions`, { emoji: { unicode: "👍" } }]);
  await a.removeReaction(`${M}/reactions/r9`);
  const del = fetch.calls.at(-1);
  assert.deepEqual([del.init.method, del.url.pathname], ["DELETE", `/v1/${M}/reactions/r9`]);
  const n = fetch.calls.length;
  await assert.rejects(async () => a.addReaction("spaces/A/../B", "👍"), TypeError);
  await assert.rejects(async () => a.removeReaction("spaces/A"), TypeError);
  await assert.rejects(async () => a.listReactions(M, 'users/1" OR'), TypeError);
  assert.equal(fetch.calls.length, n);
});

// ---- pictures -------------------------------------------------------------------------------------------------------

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 7)]);
const picture = (bytes = PNG, type = "image/png", headers = {}) => new Response(bytes, { headers: { "content-type": type, ...headers } });
const to = (location, status = 302) => new Response(null, { status, headers: { location } });
const TENOR = "https://media.tenor.com/x/cat.gif";
const GIF = Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(50, 1)]);

test("media: downloaded with the token; a redirect is followed without it, https only", async () => {
  const fetch = fakeFetch((u) => (u.host === "chat.googleapis.com" ? to("https://lh3.googleusercontent.com/m") : picture()));
  const r = await api(fetch).media("spaces/A/messages/m/attachments/a=", 1000);
  assert.deepEqual([r.mime, Buffer.compare(r.bytes, PNG)], ["image/png", 0]);
  assert.equal(fetch.calls[0].url.href, "https://chat.googleapis.com/v1/media/spaces/A/messages/m/attachments/a=?alt=media");
  assert.equal(auth(fetch.calls[0]), "Bearer tok");
  assert.equal(auth(fetch.calls[1]), undefined);
  assert.ok(fetch.calls.every((c) => c.init.redirect === "manual"));
  const plain = fakeFetch(() => to("http://lh3.googleusercontent.com/m"));
  assert.equal(await api(plain).media("r", 1000), null);
  assert.equal(plain.calls.length, 1);
  const evil = fakeFetch(() => to("https://evil.example/m"));
  assert.equal(await api(evil).media("r", 1000), null);
  assert.equal(evil.calls.length, 1, "nor to a host that is not Google's");
  await assert.rejects(async () => api(fetch).media("../people/me", 1000), TypeError);
});

test("media: a 401 gets a fresh token once; another failure is an ApiError", async () => {
  const fetch = fakeFetch((u, init, n) => (n === 1 ? json({}, 401) : picture()));
  assert.equal((await api(fetch).media("r", 1000)).mime, "image/png");
  assert.equal(auth(fetch.calls[1]), "Bearer tok2");
  await assert.rejects(api(fakeFetch(() => json({}, 403))).media("r", 1000), (e) => e instanceof ApiError && e.status === 403);
});

test("gif: no token, only from known GIF hosts, at every hop", async () => {
  const fetch = fakeFetch(() => picture(GIF, "image/gif"));
  assert.equal((await api(fetch).gif(TENOR, 1000)).mime, "image/gif");
  assert.equal(auth(fetch.calls[0]), undefined);
  for (const u of ["https://media3.giphy.com/media/a/giphy.gif", "https://lh7-us.googleusercontent.com/x"]) assert.ok(await api(fetch).gif(u, 1000), u);
  const n = fetch.calls.length;
  for (const u of ["http://media.tenor.com/x.gif", "https://evil.example/x.gif", "https://media.tenor.com.evil.example/x", "https://127.0.0.1/x", "https://u:p@media.tenor.com/x", "https://media.tenor.com:8443/x", "nope"]) {
    assert.equal(await api(fetch).gif(u, 1000), null, u);
  }
  assert.equal(fetch.calls.length, n, "nothing asked of them");
  const away = fakeFetch(() => to("https://evil.example/x.gif"));
  assert.equal(await api(away).gif(TENOR, 1000), null);
  assert.equal(away.calls.length, 1);
  const loop = fakeFetch(() => to(TENOR));
  assert.equal(await api(loop).gif(TENOR, 1000), null);
  assert.ok(loop.calls.length <= 5);
});

test("pictures: by type and first bytes; over the limit the download stops", async () => {
  const get = (res, max = 1000) => api(fakeFetch(() => res)).gif(TENOR, max);
  assert.equal(await get(picture(Buffer.from("<html>"), "image/png")), null);
  assert.equal(await get(picture(PNG, "text/html")), null);
  assert.equal(await get(picture(Buffer.from("<svg xmlns='x'/>"), "image/svg+xml")), null);
  assert.equal((await get(picture(PNG, "image/jpeg"))).mime, "image/png", "the bytes say what it is");
  await assert.rejects(get(picture(PNG, "image/png", { "content-length": "5000" })), (e) => e.code === "tooBig");
  let cancelled = false;
  let sent = 0;
  const endless = new ReadableStream({ pull(c) { sent++; c.enqueue(sent === 1 ? new Uint8Array(PNG) : new Uint8Array(400)); }, cancel() { cancelled = true; } });
  await assert.rejects(get(new Response(endless, { headers: { "content-type": "image/png" } })), (e) => e.code === "tooBig");
  assert.ok(cancelled && sent < 10);
});

test("media: an upload is known by its bytes, whatever type the answer claims; what is no picture says why", async () => {
  for (const type of ["application/octet-stream", "", "binary/octet-stream"]) {
    assert.equal((await api(fakeFetch(() => picture(PNG, type))).media("r", 1000))?.mime, "image/png", type);
  }
  const moved = fakeFetch((u) => (u.host === "chat.googleapis.com" ? to("https://lh3.googleusercontent.com/m") : picture(PNG, "application/octet-stream")));
  assert.equal((await api(moved).media("r", 1000))?.mime, "image/png");
  const why = [];
  const note = (x) => why.push(x);
  assert.equal(await api(fakeFetch(() => picture(Buffer.from("<html>"), "text/html; charset=utf-8"))).media("r", 1000, note), null);
  assert.equal(await api(fakeFetch(() => to("https://evil.example/m?secret=1"))).media("r", 1000, note), null);
  assert.deepEqual(why, ["not a picture: text/html", "redirected to evil.example"]);
  await assert.rejects(api(fetch).media("a//b", 1000), (e) => e instanceof TypeError && e.code === "BAD_NAME");
});

test("send: with a quote and attachments; no empty text", async () => {
  const fetch = fakeFetch(() => json({}));
  const attachments = [{ attachmentDataRef: { attachmentUploadToken: "T" } }];
  await api(fetch).send("spaces/A", "", undefined, { attachments, quote: { name: "spaces/A/messages/1", lastUpdateTime: "2026-12-20T10:00:00Z" } });
  assert.deepEqual(JSON.parse(fetch.calls[0].init.body), { attachment: attachments,
    quotedMessageMetadata: { name: "spaces/A/messages/1", lastUpdateTime: "2026-12-20T10:00:00Z" } });
});

test("upload: one multipart request, the name as JSON and the bytes as they are; a 401 is tried again", async () => {
  const fetch = fakeFetch((u, init, n) => (n === 1 ? json({}, 401) : json({ attachmentDataRef: { attachmentUploadToken: "T" } })));
  const bytes = Buffer.from([0, 255, 13, 10, 45, 45]);
  const r = await api(fetch).upload("spaces/A", { name: 'a"\r\n.png', mime: "image/png", bytes });
  assert.deepEqual(r, { attachmentDataRef: { attachmentUploadToken: "T" } });
  const { url, init } = fetch.calls[1];
  assert.equal(url.origin + url.pathname, "https://chat.googleapis.com/upload/v1/spaces/A/attachments:upload");
  assert.equal(url.searchParams.get("uploadType"), "multipart");
  const boundary = /^multipart\/related; boundary=(\S+)$/.exec(init.headers["content-type"])[1];
  const body = Buffer.from(init.body);
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ filename: 'a"\r\n.png' })}\r\n--${boundary}\r\nContent-Type: image/png\r\n\r\n`;
  assert.deepEqual(body, Buffer.concat([Buffer.from(head), bytes, Buffer.from(`\r\n--${boundary}--\r\n`)]));
  await assert.rejects(api(fetch).upload("spaces/../x", { name: "a", mime: "image/png", bytes }), TypeError);
});
