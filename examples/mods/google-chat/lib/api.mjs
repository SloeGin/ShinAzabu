// A small Google Chat / People API client. fetch and the token source are injected, so nothing here touches the
// network on its own. Errors carry an HTTP status and Google's status word only: never URLs, names or text.
import { randomUUID } from "node:crypto";

const UPLOAD = "https://chat.googleapis.com/upload/v1/";
const CHAT = "https://chat.googleapis.com/v1/";
const PEOPLE = "https://people.googleapis.com/v1/";
const PHOTO_MAX = 256 * 1024;
const PHOTO_SIZE = 64;
const HOPS = 4; // requests for one picture, redirects included
const GIF_HOST = /^(?:media1?\.tenor\.com|c\.tenor\.com|(?:media[0-4]?|i)\.giphy\.com|[a-z0-9-]+\.googleusercontent\.com)$/;
const GOOGLE_HOST = /^(?:[a-z0-9-]+\.)+(?:googleusercontent|googleapis|google)\.com$/;

/** An https address on one of these hosts, with nothing odd in it (a port, a user), or null. */
function onHost(href, hosts) {
  let u;
  try { u = new URL(href); } catch { return null; }
  return u.protocol === "https:" && !u.port && !u.username && !u.password && hosts.test(u.hostname) ? u : null;
}
/** Whether a GIF is fetched from there: the hosts Chat's GIFs come from. Others are only a link. */
export const isGifUrl = (href) => onHost(href, GIF_HOST) !== null;

/** What a picture is by its first bytes: PNG, JPEG, GIF or WebP, else null. */
function pictureType(b) {
  if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (/^GIF8[79]a$/.test(b.toString("latin1", 0, 6))) return "image/gif";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}
const PICTURE = /^image\/(?:png|jpe?g|gif|webp)$/;
const tooBig = () => Object.assign(new Error("too big"), { code: "tooBig" });

/** A response's picture: { mime, bytes }, null when it is none; throws tooBig over max, without reading on. note: an
 *  upload's download, whose content type Google does not document: its bytes alone decide, and note hears why not. */
async function readPicture(res, max, note = null) {
  const drop = () => res.body?.cancel?.().catch(() => {});
  const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!note && !PICTURE.test(type)) { await drop(); return null; }
  if (Number(res.headers.get("content-length")) > max) { await drop(); throw tooBig(); }
  const chunks = [];
  let n = 0;
  for await (const c of res.body ?? []) { // leaving the loop cancels the body
    n += c.length;
    if (n > max) throw tooBig();
    chunks.push(c);
  }
  const bytes = Buffer.concat(chunks);
  const mime = pictureType(bytes);
  if (!mime) note?.(`not a picture: ${/^[\w.+-]+\/[\w.+-]{1,60}$/.test(type) ? type : "no type"}`);
  return mime ? { mime, bytes } : null;
}

export class ApiError extends Error {
  /** @param {number} status @param {string} [reason] Google's status word, e.g. PERMISSION_DENIED */
  constructor(status, reason = "") {
    super(`Google API ${status}${reason ? ` ${reason}` : ""}`);
    this.name = "ApiError";
    this.status = status;
    this.reason = reason;
  }
}

/** Builds `base + path` with the defined query values. Resource names (spaces/AAA) are put in the path as they are. */
function url(base, path, query = {}) {
  const u = new URL(path, base);
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") u.searchParams.set(k, String(v));
  return u.href;
}

async function errorOf(res) {
  let reason = "";
  try {
    const body = await res.json();
    if (typeof body?.error?.status === "string" && /^[A-Z_]{1,40}$/.test(body.error.status)) reason = body.error.status;
  } catch { /* not JSON */ }
  return new ApiError(res.status, reason);
}

const primary = (list) => (list || []).find((x) => x?.metadata?.primary) || (list || [])[0];

/** A thread's resource name, checked: it is put in a filter. */
function threadName(name) {
  if (typeof name !== "string" || !/^spaces\/[A-Za-z0-9_-]+\/threads\/[A-Za-z0-9_-]+$/.test(name)) throw new TypeError("not a thread name");
  return name;
}
/** A message's and a reaction's resource names, checked: they are put in the URL path. */
function messageName(name) {
  if (typeof name !== "string" || !/^spaces\/[A-Za-z0-9_-]+\/messages\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(name)) throw new TypeError("not a message name");
  return name;
}
function reactionName(name) {
  const m = /^(.+)\/reactions\/[A-Za-z0-9_=-][A-Za-z0-9._=-]*$/.exec(String(name));
  if (!m) throw new TypeError("not a reaction name");
  messageName(m[1]);
  return name;
}
/** A conversation's resource name, checked: it is put in the URL path. */
function space(name) {
  if (typeof name !== "string" || !/^spaces\/[A-Za-z0-9_-]+$/.test(name)) throw new TypeError("not a space name");
  return name;
}
const rfc3339 = (t) => (t instanceof Date ? t.toISOString() : typeof t === "number" ? new Date(t).toISOString() : String(t));

export class ChatApi {
  /**
   * @param {{ fetch: typeof fetch, token: () => Promise<string>, onUnauthorized: () => Promise<string> }} o
   *   token: the current access token; onUnauthorized: called once after a 401, returns a fresh one.
   */
  constructor({ fetch, token, onUnauthorized }) {
    this.fetch = fetch;
    this.token = token;
    this.onUnauthorized = onUnauthorized;
  }

  /** One authorized call, answered in JSON; type: the body is bytes of that type, not JSON. A 401 gets one fresh token and one retry; any other non-2xx throws ApiError. */
  async call(method, href, body, type = null) {
    const send = (tok) => {
      const headers = { authorization: `Bearer ${tok}`, accept: "application/json" };
      const init = { method, headers };
      if (body !== undefined) {
        headers["content-type"] = type ?? "application/json";
        init.body = type ? body : JSON.stringify(body);
      }
      return this.fetch(href, init);
    };
    let res = await send(await this.token());
    if (res.status === 401) {
      await res.body?.cancel?.().catch(() => {});
      res = await send(await this.onUnauthorized());
    }
    if (!res.ok) throw await errorOf(res);
    const text = await res.text();
    return text ? JSON.parse(text) : {};
  }

  /** Every page of `key` from a list endpoint. */
  async all(base, path, key, query) {
    const out = [];
    let pageToken;
    do {
      const r = await this.call("GET", url(base, path, { ...query, pageToken }));
      out.push(...(r[key] || []));
      pageToken = r.nextPageToken;
    } while (pageToken);
    return out;
  }

  /** All conversations (spaces, DMs, group chats), every page. */
  listSpaces() {
    return this.all(CHAT, "spaces", "spaces", { pageSize: 1000 });
  }

  /**
   * One page of a conversation's messages.
   * @param {string} name  spaces/AAA
   * @param {{ after?: string|number|Date, before?: string|number|Date, pageSize: number, desc?: boolean,
   *   pageToken?: string, thread?: string }} o  after / before: only messages created after / before that time;
   *   thread: only that thread's
   * @returns {Promise<{ messages: object[], nextPageToken: string|null }>}
   */
  async listMessages(name, { after, before, pageSize, desc = false, pageToken, thread } = {}) {
    const filter = [];
    if (after !== undefined && after !== null) filter.push(`createTime > "${rfc3339(after)}"`);
    if (before !== undefined && before !== null) filter.push(`createTime < "${rfc3339(before)}"`);
    if (thread !== undefined) filter.push(`thread.name = ${threadName(thread)}`);
    const r = await this.call("GET", url(CHAT, `${space(name)}/messages`, {
      pageSize,
      pageToken,
      orderBy: desc ? "createTime desc" : undefined,
      filter: filter.length ? filter.join(" AND ") : undefined,
    }));
    return { messages: r.messages || [], nextPageToken: r.nextPageToken || null };
  }

  /** The person's lastReadTime in a conversation (RFC 3339), or null. */
  async readState(name) {
    const r = await this.call("GET", url(CHAT, `users/me/${space(name)}/spaceReadState`));
    return r.lastReadTime || null;
  }

  /** Writes the person's lastReadTime in a conversation. */
  setReadState(name, time) {
    return this.call("PATCH", url(CHAT, `users/me/${space(name)}/spaceReadState`, { updateMask: "lastReadTime" }),
      { lastReadTime: rfc3339(time) });
  }

  /** The conversation's members as Chat user objects ({ name: "users/…", displayName, type }), every page. */
  async members(name) {
    const list = await this.all(CHAT, `${space(name)}/members`, "memberships", { pageSize: 1000 });
    return list.map((m) => m?.member).filter(Boolean);
  }

  /**
   * Posts a message; with a thread name, replies in that thread (or starts a new one if it is gone).
   * @param {{ quote?: { name: string, lastUpdateTime: string }, attachments?: object[] }} more  attachments: upload's answers
   */
  send(name, text, thread, { quote, attachments } = {}) {
    const body = {
      ...(text || !attachments?.length ? { text } : {}),
      ...(thread ? { thread: { name: thread } } : {}),
      ...(quote ? { quotedMessageMetadata: { name: messageName(quote.name), lastUpdateTime: quote.lastUpdateTime } } : {}),
      ...(attachments?.length ? { attachment: attachments } : {}),
    };
    return this.call("POST", url(CHAT, `${space(name)}/messages`, {
      messageReplyOption: thread ? "REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD" : undefined,
    }), body);
  }

  /** Uploads a file ({ name, mime, bytes }) to a conversation; → what send takes as an attachment. */
  async upload(name, file) {
    const boundary = `part-${randomUUID()}`;
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ filename: file.name })}\r\n`
        + `--${boundary}\r\nContent-Type: ${file.mime}\r\n\r\n`),
      file.bytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    return this.call("POST", url(UPLOAD, `${space(name)}/attachments:upload`, { uploadType: "multipart" }), body,
      `multipart/related; boundary=${boundary}`);
  }

  /** A person's own reactions to a message ({ name, emoji }), every page. */
  listReactions(message, user) {
    if (!/^users\/[A-Za-z0-9_-]+$/.test(String(user))) throw new TypeError("not a user name");
    return this.all(CHAT, `${messageName(message)}/reactions`, "reactions", { pageSize: 200, filter: `user.name = "${user}"` });
  }

  /** Adds the person's reaction to a message; → the reaction. */
  addReaction(message, emoji) {
    return this.call("POST", url(CHAT, `${messageName(message)}/reactions`), { emoji: { unicode: emoji } });
  }

  removeReaction(name) {
    return this.call("DELETE", url(CHAT, reactionName(name)));
  }

  /** A Chat user (users/123) from the People API: primary name and photo (Google's own default picture too). */
  async person(userName) {
    const m = /^users\/([A-Za-z0-9_-]+)$/.exec(String(userName));
    if (!m) throw new TypeError("not a user name");
    const id = m[1];
    const r = await this.call("GET", url(PEOPLE, `people/${id}`, { personFields: "names,photos" }));
    const name = primary(r.names)?.displayName || null;
    const photo = primary(r.photos);
    return { name, photoUrl: photo?.url || null };
  }

  /**
   * The signed-in person's Chat user name (users/123). A person's Chat user id is their People API id, so this is
   * people/me's resourceName. Asks only for metadata (the id). Not confirmed under the mod's scopes: when it is refused,
   * the process finds the id from DM membership instead.
   */
  async me() {
    const r = await this.call("GET", url(PEOPLE, "people/me", { personFields: "metadata" }));
    const m = /^people\/([A-Za-z0-9_-]+)$/.exec(String(r?.resourceName ?? ""));
    if (!m) throw new ApiError(0, "NO_PERSON");
    return `users/${m[1]}`;
  }

  /** Follows a picture's address, without the token, over https and these hosts only. null when it leads elsewhere. */
  async #picture(href, hosts, max, hops, note = null) {
    for (let u = onHost(href, hosts); u && hops > 0; hops--) {
      const res = await this.fetch(u.href, { method: "GET", redirect: "manual" });
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel?.().catch(() => {});
        u = onHost(new URL(res.headers.get("location") ?? "", u).href, hosts);
        continue;
      }
      if (!res.ok) throw await errorOf(res);
      return readPicture(res, max, note);
    }
    return null;
  }

  /** An uploaded picture ({ mime, bytes }) by its attachmentDataRef's resourceName; null when it is no picture:
   *  note then hears why, in words for the log. */
  async media(resourceName, max, note = () => {}) {
    if (typeof resourceName !== "string" || !/^[\w\-./=+~%]+$/.test(resourceName) || /(^|\/)\.{0,2}(\/|$)/.test(resourceName)) throw Object.assign(new TypeError("not a media name"), { code: "BAD_NAME" });
    const href = url(CHAT, `media/${resourceName}`, { alt: "media" });
    const send = (tok) => this.fetch(href, { method: "GET", redirect: "manual", headers: { authorization: `Bearer ${tok}` } });
    let res = await send(await this.token());
    if (res.status === 401) {
      await res.body?.cancel?.().catch(() => {});
      res = await send(await this.onUnauthorized());
    }
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel?.().catch(() => {});
      const next = res.headers.get("location") ?? "";
      if (!onHost(next, GOOGLE_HOST)) {
        let host = "nowhere";
        try { host = new URL(next).hostname; } catch { /* no address */ }
        note(`redirected to ${host}`);
        return null;
      }
      return this.#picture(next, GOOGLE_HOST, max, HOPS - 1, note);
    }
    if (!res.ok) throw await errorOf(res);
    return readPicture(res, max, note);
  }

  /** A GIF ({ mime, bytes }) from one of the hosts Chat's GIFs come from; null from anywhere else. */
  gif(href, max) {
    return this.#picture(href, GIF_HOST, max, HOPS);
  }

  /**
   * A photo as a data: URL, sized 64 px. Only https, only image/*, at most 256 KiB; otherwise null. No token is sent:
   * photo URLs are public, and the token never goes to a host the API did not name.
   */
  async photo(photoUrl) {
    let u;
    try { u = new URL(photoUrl); } catch { return null; }
    if (u.protocol !== "https:") return null;
    // Google photo URLs end in a size option (…=s100, …=s100-c); replace it, or add one.
    u.pathname = u.pathname.replace(/=s\d+[^/=]*$/, "") + `=s${PHOTO_SIZE}`;
    const res = await this.fetch(u.href, { method: "GET" });
    if (!res.ok) throw new ApiError(res.status);
    const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const declared = Number(res.headers.get("content-length"));
    if (!/^image\/[a-z0-9.+-]+$/.test(type) || declared > PHOTO_MAX) {
      await res.body?.cancel?.().catch(() => {});
      return null;
    }
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > PHOTO_MAX) return null;
    return `data:${type};base64,${bytes.toString("base64")}`;
  }
}
