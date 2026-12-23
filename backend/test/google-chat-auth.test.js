import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, readFileSync, statSync, existsSync, readdirSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  SCOPES, AuthError, readClient, readToken, writeToken, deleteToken, signIn, refresh, revoke,
} from "../../examples/mods/google-chat/lib/auth.mjs";

const CONSTRAINT_SCOPES = [
  "https://www.googleapis.com/auth/chat.spaces.readonly",
  "https://www.googleapis.com/auth/chat.memberships.readonly",
  "https://www.googleapis.com/auth/chat.messages",
  "https://www.googleapis.com/auth/chat.users.readstate",
  "https://www.googleapis.com/auth/directory.readonly",
];
const CLIENT = { clientId: "cid.apps.googleusercontent.com", clientSecret: "csecret" };
const tmp = () => mkdtempSync(join(tmpdir(), "gchat-auth-"));
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
/** A fake fetch that records every call and answers from `answer(url, init)`. */
function fakeFetch(answer) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return answer(String(url), init);
  };
  f.calls = calls;
  return f;
}
const form = (init) => Object.fromEntries(new URLSearchParams(String(init.body)));

test("readClient: a missing file names its full path", async () => {
  const dir = tmp();
  assert.deepEqual(await readClient(dir), { missing: join(dir, "client_secret.json") });
});

test("readClient: a file that is not a Desktop client is bad", async () => {
  const dir = tmp();
  const file = join(dir, "client_secret.json");
  writeFileSync(file, JSON.stringify({ web: { client_id: "x", client_secret: "y" } }));
  const r1 = await readClient(dir);
  assert.equal(typeof r1.bad, "string");
  assert.ok(!("clientId" in r1));
  writeFileSync(file, "{ not json");
  assert.equal(typeof (await readClient(dir)).bad, "string");
  writeFileSync(file, JSON.stringify({ installed: { client_id: "x" } }));
  assert.equal(typeof (await readClient(dir)).bad, "string");
});

test("readClient: a Desktop client file gives its id and secret", async () => {
  const dir = tmp();
  writeFileSync(join(dir, "client_secret.json"), JSON.stringify({
    installed: {
      client_id: CLIENT.clientId, client_secret: CLIENT.clientSecret,
      auth_uri: "https://accounts.google.com/o/oauth2/auth", token_uri: "https://oauth2.googleapis.com/token",
      redirect_uris: ["http://localhost"],
    },
  }));
  assert.deepEqual(await readClient(dir), CLIENT);
});

test("token file: written 0600, holds only the refresh token, read back, deleted", async () => {
  const dir = tmp();
  assert.equal(await readToken(dir), null);
  await writeToken(dir, "1//refresh");
  const file = join(dir, "token.json");
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse((await import("node:fs")).readFileSync(file, "utf8")), { refresh_token: "1//refresh" });
  assert.equal(await readToken(dir), "1//refresh");
  await writeToken(dir, "1//second");
  assert.equal(await readToken(dir), "1//second");
  assert.deepEqual(readdirSync(dir), ["token.json"]);
  await deleteToken(dir);
  assert.equal(existsSync(file), false);
  await deleteToken(dir); // already gone: no error
  assert.equal(await readToken(dir), null);
});

test("token file: an existing 0644 file is replaced by a 0600 one, nothing else left", async () => {
  const dir = tmp();
  const file = join(dir, "token.json");
  writeFileSync(file, JSON.stringify({ refresh_token: "old" }), { mode: 0o644 });
  chmodSync(file, 0o644);
  writeFileSync(join(dir, "token.json.tmp"), "stale");
  await writeToken(dir, "1//new");
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { refresh_token: "1//new" });
  assert.deepEqual(readdirSync(dir), ["token.json"]);
});

test("token file: a damaged file reads as no token", async () => {
  const dir = tmp();
  writeFileSync(join(dir, "token.json"), "garbage");
  assert.equal(await readToken(dir), null);
});

test("SCOPES equal the constraint's list", () => {
  assert.deepEqual(SCOPES, CONSTRAINT_SCOPES);
});

/** Starts signIn and returns the auth URL it opened, the promise and the fake fetch. */
async function startSignIn(answer, opts = {}) {
  let opened;
  const gotUrl = new Promise((r) => { opened = r; });
  const fetch = fakeFetch(answer);
  const done = signIn({ client: CLIENT, openUrl: (u) => opened(new URL(u)), fetch, now: () => 1_000_000, ...opts });
  done.catch(() => {}); // asserted by each test
  return { url: await gotUrl, done, fetch };
}

test("signIn: loopback + PKCE end to end against a fake token endpoint", async () => {
  const { url, done, fetch } = await startSignIn(() =>
    json({ access_token: "ya29.a", refresh_token: "1//r", expires_in: 3599, token_type: "Bearer" }));
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  const q = url.searchParams;
  assert.equal(q.get("response_type"), "code");
  assert.equal(q.get("client_id"), CLIENT.clientId);
  assert.equal(q.get("access_type"), "offline");
  assert.equal(q.get("prompt"), "consent");
  assert.equal(q.get("code_challenge_method"), "S256");
  assert.deepEqual(q.get("scope").split(" "), CONSTRAINT_SCOPES);
  assert.ok(q.get("state").length >= 16);
  const redirect = new URL(q.get("redirect_uri"));
  assert.equal(redirect.hostname, "127.0.0.1");
  assert.equal(redirect.pathname, "/cb");
  assert.ok(Number(redirect.port) > 0);

  // The browser: an unrelated request first (a favicon) does not end the sign-in.
  const fav = await globalThis.fetch(`${redirect.origin}/favicon.ico`);
  assert.equal(fav.status, 404);
  await fav.text();
  const page = await globalThis.fetch(`${redirect.href}?state=${q.get("state")}&code=4/abc&scope=x`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /^text\/plain/);
  assert.match(await page.text(), /close this tab/i);

  assert.deepEqual(await done, { refreshToken: "1//r", accessToken: "ya29.a", expiresAt: 1_000_000 + 3599_000 });
  assert.equal(fetch.calls.length, 1);
  const call = fetch.calls[0];
  assert.equal(call.url, "https://oauth2.googleapis.com/token");
  assert.equal(call.init.method, "POST");
  const body = form(call.init);
  assert.equal(body.grant_type, "authorization_code");
  assert.equal(body.code, "4/abc");
  assert.equal(body.redirect_uri, q.get("redirect_uri"));
  assert.equal(body.client_id, CLIENT.clientId);
  assert.equal(body.client_secret, CLIENT.clientSecret);
  assert.match(body.code_verifier, /^[A-Za-z0-9_-]{43,128}$/);
  const challenge = createHash("sha256").update(body.code_verifier).digest("base64url");
  assert.equal(challenge, q.get("code_challenge"));

  // The listener is closed after the one callback.
  await assert.rejects(globalThis.fetch(`${redirect.href}?state=${q.get("state")}&code=again`));
});

test("signIn: a wrong state rejects and never reaches the token endpoint", async () => {
  const { url, done, fetch } = await startSignIn(() => json({}));
  const redirect = url.searchParams.get("redirect_uri");
  const page = await globalThis.fetch(`${redirect}?state=wrong&code=4/abc`);
  assert.equal(page.status, 400);
  await page.text();
  await assert.rejects(done, (e) => e instanceof AuthError && /state/.test(e.reason));
  assert.equal(fetch.calls.length, 0);
});

test("signIn: error= from Google rejects with that reason", async () => {
  const { url, done } = await startSignIn(() => json({}));
  const q = url.searchParams;
  const page = await globalThis.fetch(`${q.get("redirect_uri")}?state=${q.get("state")}&error=access_denied`);
  await page.text();
  await assert.rejects(done, (e) => e instanceof AuthError && e.reason === "access_denied");
});

test("signIn: no answer within the timeout rejects and closes the listener", async () => {
  const { url, done } = await startSignIn(() => json({}), { timeoutMs: 50 });
  await assert.rejects(done, (e) => e instanceof AuthError && e.reason === "timeout");
  await assert.rejects(globalThis.fetch(url.searchParams.get("redirect_uri")));
});

test("signIn: a token answer without a refresh token rejects", async () => {
  const { url, done } = await startSignIn(() => json({ access_token: "a", expires_in: 3600 }));
  const q = url.searchParams;
  const page = await globalThis.fetch(`${q.get("redirect_uri")}?state=${q.get("state")}&code=c`);
  assert.equal(page.status, 500);
  await page.text();
  await assert.rejects(done, (e) => e instanceof AuthError);
});

test("refresh: a fresh access token with its expiry", async () => {
  const fetch = fakeFetch(() => json({ access_token: "ya29.b", expires_in: 3600 }));
  const r = await refresh({ client: CLIENT, refreshToken: "1//r", fetch, now: () => 5000 });
  assert.deepEqual(r, { accessToken: "ya29.b", expiresAt: 5000 + 3600_000 });
  const body = form(fetch.calls[0].init);
  assert.equal(fetch.calls[0].url, "https://oauth2.googleapis.com/token");
  assert.equal(body.grant_type, "refresh_token");
  assert.equal(body.refresh_token, "1//r");
  assert.equal(body.client_id, CLIENT.clientId);
  assert.equal(body.client_secret, CLIENT.clientSecret);
});

test("refresh: invalid_grant (revoked or expired) is an AuthError with a reason", async () => {
  const fetch = fakeFetch(() => json({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, 400));
  await assert.rejects(refresh({ client: CLIENT, refreshToken: "1//r", fetch }),
    (e) => e instanceof AuthError && e.reason === "invalid_grant");
});

test("refresh: a 400 or 401 without an OAuth error code is still an AuthError", async () => {
  for (const status of [400, 401]) {
    const fetch = fakeFetch(() => new Response("<html>bad</html>", { status, headers: { "content-type": "text/html" } }));
    await assert.rejects(refresh({ client: CLIENT, refreshToken: "1//r", fetch }),
      (e) => e instanceof AuthError && e.reason === "unauthorized");
  }
});

test("refresh: a 503 is not an AuthError and carries its status", async () => {
  const fetch = fakeFetch(() => json({ error: "backend" }, 503));
  await assert.rejects(refresh({ client: CLIENT, refreshToken: "1//r", fetch }),
    (e) => !(e instanceof AuthError) && e.status === 503);
});

test("revoke: posts the token to the revoke endpoint", async () => {
  const fetch = fakeFetch(() => new Response("{}", { status: 200 }));
  assert.equal(await revoke({ token: "1//r", fetch }), true);
  const u = new URL(fetch.calls[0].url);
  assert.equal(u.origin + u.pathname, "https://oauth2.googleapis.com/revoke");
  assert.equal(u.searchParams.get("token"), "1//r");
  assert.equal(fetch.calls[0].init.method, "POST");
  const bad = fakeFetch(() => json({ error: "invalid_token" }, 400));
  assert.equal(await revoke({ token: "gone", fetch: bad }), false);
});
