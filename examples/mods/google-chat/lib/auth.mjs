// Sign-in for the Google Chat mod: the Desktop OAuth client file, the refresh-token file, a loopback sign-in with
// PKCE, refresh and revoke. fetch, the clock and the URL opener are injected. Errors carry reasons and HTTP statuses
// only: never tokens, codes or URLs that hold them.

import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { readFile, writeFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { ApiError } from "./api.mjs";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const CLIENT_FILE = "client_secret.json";
const TOKEN_FILE = "token.json";

export const SCOPES = [
  "https://www.googleapis.com/auth/chat.spaces.readonly",
  "https://www.googleapis.com/auth/chat.memberships.readonly",
  "https://www.googleapis.com/auth/chat.messages",
  "https://www.googleapis.com/auth/chat.users.readstate",
  "https://www.googleapis.com/auth/directory.readonly",
];

/** Signing in is needed again: `reason` is a short code (invalid_grant, access_denied, state mismatch, timeout …). */
export class AuthError extends Error {
  constructor(reason) {
    super(`Google sign-in: ${reason}`);
    this.name = "AuthError";
    this.reason = reason;
  }
}

/** The Desktop OAuth client from data/client_secret.json. */
export async function readClient(dataDir) {
  const file = join(dataDir, CLIENT_FILE);
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch (e) {
    if (e?.code === "ENOENT") return { missing: file };
    return { bad: "cannot be read" };
  }
  let data;
  try { data = JSON.parse(text); } catch { return { bad: "not JSON" }; }
  const c = data?.installed;
  if (!c || typeof c !== "object") return { bad: "not a Desktop app client" };
  if (typeof c.client_id !== "string" || !c.client_id || typeof c.client_secret !== "string" || !c.client_secret) {
    return { bad: "no client_id or client_secret" };
  }
  return { clientId: c.client_id, clientSecret: c.client_secret };
}

/** The saved refresh token, or null (no file, or a damaged one). */
export async function readToken(dataDir) {
  try {
    const t = JSON.parse(await readFile(join(dataDir, TOKEN_FILE), "utf8"))?.refresh_token;
    return typeof t === "string" && t ? t : null;
  } catch {
    return null;
  }
}

/** Saves the refresh token, and only it, readable by the person alone (0600). */
export async function writeToken(dataDir, refreshToken) {
  // A new file made 0600, then renamed over token.json: the token is never written into a file with a wider mode.
  const file = join(dataDir, TOKEN_FILE);
  const tmp = `${file}.tmp`;
  await rm(tmp, { force: true });
  try {
    await writeFile(tmp, JSON.stringify({ refresh_token: refreshToken }) + "\n", { mode: 0o600, flag: "wx" });
    await rename(tmp, file);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

export async function deleteToken(dataDir) {
  await rm(join(dataDir, TOKEN_FILE), { force: true });
}

const b64url = (buf) => buf.toString("base64url");

/** POSTs a form to the token endpoint. Any 400/401 → AuthError (the grant or client is no good: sign in again);
 *  other failures (429, 5xx) → ApiError. */
async function tokenCall(fetch, params) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(params).toString(),
  });
  let body = null;
  try { body = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    const code = typeof body?.error === "string" && /^[a-z_]{1,40}$/.test(body.error) ? body.error : "";
    if (res.status === 400 || res.status === 401) throw new AuthError(code || "unauthorized");
    throw new ApiError(res.status, code);
  }
  if (typeof body?.access_token !== "string") throw new AuthError("no access token");
  return body;
}

const expiry = (now, body) => now() + (Number(body.expires_in) || 3600) * 1000;

/**
 * Loopback sign-in: listens on 127.0.0.1 (a random port, path /cb), opens Google's consent page with PKCE S256 and a
 * random state, and exchanges the one code it gets. Closes after one callback or `timeoutMs`.
 * @returns {Promise<{ refreshToken: string, accessToken: string, expiresAt: number }>}
 */
export function signIn({ client, openUrl, fetch, timeoutMs = 300000, now = Date.now }) {
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const state = b64url(randomBytes(16));

  return new Promise((resolve, reject) => {
    let finished = false;
    let timer = null;
    const server = createServer();
    const finish = (err, value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      server.close();
      server.closeAllConnections?.();
      if (err) reject(err); else resolve(value);
    };
    const answer = (res, status, text) => {
      res.writeHead(status, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", connection: "close" });
      res.end(text + "\n");
    };

    let redirectUri;
    let taken = false;
    server.on("request", async (req, res) => {
      const u = new URL(req.url || "/", "http://127.0.0.1");
      if (req.method !== "GET" || u.pathname !== "/cb" || taken) return answer(res, 404, "Not found.");
      taken = true; // one callback only: whatever it says ends the sign-in
      const q = u.searchParams;
      if (q.get("state") !== state) {
        answer(res, 400, "Sign-in failed. You can close this tab.");
        return finish(new AuthError("state mismatch"));
      }
      const error = q.get("error");
      const code = q.get("code");
      if (error || !code) {
        answer(res, 400, "Sign-in was not completed. You can close this tab.");
        return finish(new AuthError(error && /^[a-z_]{1,40}$/.test(error) ? error : "no code"));
      }
      try {
        const body = await tokenCall(fetch, {
          grant_type: "authorization_code",
          code,
          code_verifier: verifier,
          redirect_uri: redirectUri,
          client_id: client.clientId,
          client_secret: client.clientSecret,
        });
        if (typeof body.refresh_token !== "string" || !body.refresh_token) throw new AuthError("no refresh token");
        answer(res, 200, "Signed in to Google Chat. You can close this tab.");
        finish(null, { refreshToken: body.refresh_token, accessToken: body.access_token, expiresAt: expiry(now, body) });
      } catch (e) {
        answer(res, 500, "Sign-in failed. You can close this tab.");
        finish(e);
      }
    });
    server.on("error", (e) => finish(e));
    server.listen(0, "127.0.0.1", () => {
      redirectUri = `http://127.0.0.1:${server.address().port}/cb`;
      timer = setTimeout(() => finish(new AuthError("timeout")), timeoutMs);
      const auth = new URL(AUTH_URL);
      for (const [k, v] of Object.entries({
        client_id: client.clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: SCOPES.join(" "),
        code_challenge: challenge,
        code_challenge_method: "S256",
        state,
        access_type: "offline",
        prompt: "consent",
      })) auth.searchParams.set(k, v);
      try {
        openUrl(auth.href);
      } catch (e) {
        finish(e);
      }
    });
  });
}

/**
 * A fresh access token. A revoked or expired grant (invalid_grant) throws AuthError; 429 / 5xx throw ApiError.
 * @returns {Promise<{ accessToken: string, expiresAt: number }>}
 */
export async function refresh({ client, refreshToken, fetch, now = Date.now }) {
  const body = await tokenCall(fetch, {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: client.clientId,
    client_secret: client.clientSecret,
  });
  return { accessToken: body.access_token, expiresAt: expiry(now, body) };
}

/** Revokes a token at Google. true when Google confirmed; false when it refused (already invalid, say). */
export async function revoke({ token, fetch }) {
  const u = new URL(REVOKE_URL);
  u.searchParams.set("token", token);
  const res = await fetch(u.href, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" } });
  await res.body?.cancel?.().catch(() => {});
  return res.ok;
}
