// The Google Chat mod's process: sign-in, the sync, the inbox, the fax, notifications and the panel protocol. The
// office (the SDK object), the sign-in module, ChatApi, Sync, fetch and the clock are injected, so this runs in tests
// without the SDK; main.mjs wires the real ones. Logs carry counts, statuses and codes only: never names, text,
// tokens, the client secret, conversation names or URLs.
//
// The panel protocol (each `msg` travels inside { type: "shinazabu", msg }):
//   page → process
//     { type: "ready" }                      the page has loaded: send everything again (the page then sends show for
//                                            the conversation it has, if any: the page is the truth for what is shown)
//     { type: "signIn" } / { type: "signOut" }
//     { type: "show", conv }                 show that conversation (conv: "spaces/…")
//     { type: "earlier", conv, before }      the 50 messages created before `before` (the oldest shown's time)
//     { type: "send", conv, text, thread?, quote?, ref?, files? }  thread: a message's thread name, to reply in it.
//                                            quote: { id, time } of a message (time: its updated, else its time).
//                                            files: ids of uploads, all of whose parts came; ref comes back in sent
//     { type: "upload", id, conv, name, mime, part, parts, data }   a part (0 …, in order) of a picture to send, base64
//     { type: "thread", conv, thread }       that thread's messages (its first one is older than what the page has)
//     { type: "react", conv, id, emoji, on } adds or takes away the person's reaction to message id
//     { type: "image", key }                 a picture's bytes (key: from a message's images)
//     { type: "mute", conv, on }             mutes a Space, or no longer: only messages that mention the person count
//     { type: "openLink", url }              https only, opened in the browser
//   process → page
//     { type: "status", status, path?, reason? }
//         status: "noClient" (path: the full path where client_secret.json goes), "badClient" (reason),
//         "signedOut" (reason when Google ended the sign-in), "signingIn", "ok", "offline" (reason: a code),
//         "error" (reason "noIdentity": signed in, but who the person is could not be told; nothing syncs; or an
//         HTTP code: spaces.list refused with a 4xx other than 401 / 429, e.g. "403" when the Chat API is not enabled
//         or not configured; "ok" again once it answers)
//     { type: "list", convs: [{ id, name, kind, user, initials, avatar?, last: { sender, text, at } | null, at, unread, muted }] }
//         by last activity, newest first. name may be null (a DM whose person is unknown). at: the row's time (the
//         newest message's, else the last activity's while that message is not fetched yet). user: the other
//         person of a DM ("users/…"), else null. avatar (that person's, a data: URL) only comes with the list sent on
//         ready / opening; the page keeps avatars by user.
//     { type: "conv", id, name, messages: [{ id, user, sender, initials, mine, at, time, text, formattedText, mentions, thread,
//         inThread, unread, reactions, images: [{ key, name, url }],
//         attachments: [{ name, url }] }], canThread, hasEarlier, prepend?, error? }
//         inThread: a reply in its thread (not the first message). unread: after the person's read time, when sent.
//         reactions: [{ emoji, label, count, mine }]; emoji null for a custom one (label: its short name). mine may be
//         known only later: then a reactions message follows.
//         updated: when it was edited, if it was. quote: { id, user, sender, text }, the message it quotes (sender
//         may be empty when only the user is known).
//         canThread: replying in threads is offered here: not in a Space that does not thread, nor in a direct message
//         or group chat once Google has put such a reply outside its thread (its documentation leaves this open).
//         oldest first. time: createTime as Chat gives it (send it back as earlier's `before`). mentions:
//         [{ user: "users/…", name }] for the formattedText's <users/…> (toHtml makes them "@Name").
//         Without prepend it replaces what the page shows (and makes the page show that conversation on the chat
//         face: the process sends one for inbox.picked); with prepend: true the messages go above the ones shown.
//         error: a code ("unknown", "403", "network" …) when it could not load; a prepend with an error has no
//         messages and hasEarlier true (the page offers "Load earlier" again).
//     { type: "thread", conv, thread, messages, error? }   the answer to thread, oldest first
//     { type: "reactions", conv, id, reactions }   a message's reactions, now with which are the person's
//     { type: "reacted", conv, id, emoji, on, ok, error? }   the answer to react
//     { type: "image", key, part, parts, mime, data }   a part (0 …) of a picture, base64; the parts' bytes in a row
//     { type: "image", key, error }   it cannot be shown: "tooBig", "notImage", "unknown" or a code
//     { type: "uploaded", id, next }   the parts before next are here; or { id, error }: "type", "size", "lost"
//     { type: "sent", conv, thread?, ref?, ok, misplaced?, error?, text? }   text: what was not sent, given back to its
//                          field. misplaced: sent, but Google did not put it in the thread
//     { type: "avatar", user, dataUrl }           a person's photo ("users/…"), once per page
//     { type: "opened" }   the panel was opened again at the process (a backend reconnect, a mod restart): the page
//                          answers with show for the conversation it has, if any
// The process learns the face from panel.face. Opened without an entry, the page asks for the list face itself.
// panel.opened's entryId does not choose the conversation, nor does what was shown before: a pick reaches the page too
// (shinazabu-open), which sends show; an entry carried over by a mod restart, or a conversation the page has left
// while the office was disconnected, must not replace what the page shows, nor be marked read.

import { unwrap } from "./unwrap.mjs";
import { heard, inboxEntries, mentions, totalUnread, notifications } from "./model.mjs";
import * as mutedFile from "./muted.mjs";
import { createPacer } from "./pacer.mjs";
import { createUploads } from "./uploads.mjs";
import { createMedia, gifsOf, isPicture } from "./media.mjs";
import { isGifUrl } from "./api.mjs";

const BACKOFF_S = [30, 60, 120, 240, 300];
const EARLY_MS = 60000; // the access token is refreshed this long before it expires
const SPACE = /^spaces\/[A-Za-z0-9_-]+$/;
const THREAD = /^spaces\/[A-Za-z0-9_-]+\/threads\/[A-Za-z0-9_-]+$/;
const POST_BUDGET = 200000; // bytes: a panel message stays well under the office's 256 KiB line limit
const AVATAR_BUDGET = 120000; // characters of avatars sent inside one list
const PART = 135000; // bytes of a picture in one message: 180 000 characters of base64
const LAST_MAX = 200;
const QUOTE_MAX = 300; // characters of a quoted message
const FORWARD_MAX = 4000; // … of a forwarded one: it is shown nowhere else
const FILES_MAX = 10; // pictures in one message
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;
const USER = /^users\/[A-Za-z0-9_-]+$/;
const PHOTO_RETRY_MS = 10 * 60 * 1000; // a failed photo is tried again at most this often
const OVERTAKEN_MAX = 3; // reads in a row not shown because something changed during them
const REACT_HOLD_MS = 10000; // a reaction on its way holds reads back for so long at most
const MINE_PARALLEL = 4; // messages whose own reactions are read at once
const MESSAGE = /^(spaces\/[A-Za-z0-9_-]+)\/messages\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const EMOJI = /^\p{RGI_Emoji}$/v;
const DM_SAMPLE = 5; // DMs read to find the person's id when people/me is refused

const ms = (t) => {
  const n = Date.parse(t);
  return Number.isNaN(n) ? 0 : n;
};
const oneLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const isAuth = (e) => e?.name === "AuthError" || e?.status === 401;
const transient = (e) => typeof e?.status !== "number" || e.status === 429 || e.status >= 500;
/** A short, safe code for an error: an HTTP status, a Node error code, or "network". */
const code = (e) => {
  if (typeof e?.status === "number" && e.status > 0) return String(e.status);
  if (typeof e?.code === "string" && /^[A-Z0-9_]{1,40}$/.test(e.code)) return e.code;
  return "network";
};
const reasonOf = (e) => (typeof e?.reason === "string" && /^[a-z_ ]{1,40}$/.test(e.reason) ? e.reason : code(e));

/** Up to two letters for an avatar without a photo: "Launch Team" → "LT", "Hana" → "H". */
export function initials(name) {
  const words = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((w) => Array.from(w)[0]).join("").toUpperCase();
}

function attachmentUrl(a) {
  if (typeof a?.downloadUri === "string" && a.downloadUri.startsWith("https://")) return a.downloadUri;
  const id = a?.driveDataRef?.driveFileId;
  if (typeof id === "string" && id) return `https://drive.google.com/open?id=${encodeURIComponent(id)}`;
  return null;
}

/**
 * The names of a message's mentioned people, from its USER_MENTION annotations: the "@Name" its text holds at
 * startIndex / length (else the user's displayName). @all and anything unclear are left out (the page says "@all" /
 * "@someone").
 */
function mentionsOf(m) {
  const text = String(m.text ?? "");
  const out = [];
  for (const a of Array.isArray(m.annotations) ? m.annotations : []) {
    const user = a?.userMention?.user;
    if (a?.type !== "USER_MENTION" || typeof user?.name !== "string" || !USER.test(user.name) || user.name === "users/all") continue;
    if (out.some((x) => x.user === user.name)) continue;
    const { startIndex: i, length: n } = a;
    const slice = Number.isInteger(i) && Number.isInteger(n) && i >= 0 && n > 1 && i + n <= text.length ? text.slice(i, i + n) : "";
    const name = slice.startsWith("@") ? slice.slice(1).trim() : (typeof user.displayName === "string" ? user.displayName.trim() : "");
    if (name) out.push({ user: user.name, name });
  }
  return out;
}

/** An emoji without its variation selectors: ❤️ and ❤ are the same reaction. */
const bare = (e) => String(e).replace(/\uFE0F/g, "");
const isEmoji = (e) => typeof e === "string" && e.length <= 40 && (EMOJI.test(e) || EMOJI.test(`${e}\uFE0F`));

/** A message's reactions for the page. mine: the person's own (bare emoji → reaction name), as far as known. */
function reactionsOf(m, mine) {
  return (Array.isArray(m.emojiReactionSummaries) ? m.emojiReactionSummaries : []).flatMap((r) => {
    const count = Number(r?.reactionCount) || 0;
    const emoji = typeof r?.emoji?.unicode === "string" && r.emoji.unicode ? r.emoji.unicode : null;
    if (count < 1 || (!emoji && !r?.emoji?.customEmoji)) return [];
    return [{ emoji, label: emoji ?? String(r.emoji.customEmoji.emojiName || ":emoji:"), count, mine: !!emoji && !!mine?.has(bare(emoji)) }];
  });
}

/** The message m quotes, or null. Its author comes as a name or as "users/…". */
function quoteOf(m) {
  const q = m.quotedMessageMetadata;
  if (!q) return null;
  const from = q.quotedMessageSnapshot ?? {};
  const sender = typeof from.sender === "string" ? from.sender : "";
  const text = String(from.text ?? "");
  const max = q.quoteType === "FORWARD" ? FORWARD_MAX : QUOTE_MAX;
  return { id: typeof q.name === "string" ? q.name : null, user: USER.test(sender) ? sender : null, sender: USER.test(sender) ? "" : sender,
    text: text.length > max ? `${text.slice(0, max)}…` : text };
}

function messageView(m, { me, readTime, mine, images }) {
  const named = mentionsOf(m);
  return {
    id: m.name,
    user: m.sender?.name || null,
    sender: m.sender?.displayName || "",
    initials: initials(m.sender?.displayName),
    mine: !!me && m.sender?.name === me,
    at: ms(m.createTime),
    time: typeof m.createTime === "string" ? m.createTime : null,
    text: m.text || "",
    formattedText: unwrap(m.formattedText ?? m.text ?? "", m.text ?? "", named),
    mentions: named,
    thread: m.thread?.name || null,
    inThread: m.threadReply === true,
    unread: m.sender?.name !== me && ms(m.createTime) > ms(readTime),
    reactions: reactionsOf(m, mine),
    images,
    ...(m.lastUpdateTime && m.lastUpdateTime !== m.createTime ? { updated: m.lastUpdateTime } : {}),
    ...(m.quotedMessageMetadata ? { quote: quoteOf(m) } : {}),
    attachments: [
      ...(m.attachment || []).filter((a) => !isPicture(a)).map((a) => ({ name: a?.contentName || "attachment", url: attachmentUrl(a) })),
      ...gifsOf(m).filter((u) => !isGifUrl(u)).map((u) => ({ name: "GIF", url: u })),
    ],
  };
}

const size = (msg) => Buffer.byteLength(JSON.stringify(msg));

/** A conv message cut down to the budget: formatted text dropped first, then long texts shortened. */
function fitConv(msg) {
  if (size(msg) <= POST_BUDGET) return msg;
  for (const m of msg.messages) m.formattedText = m.text;
  for (const max of [2000, 500, 100]) {
    if (size(msg) <= POST_BUDGET) break;
    for (const m of msg.messages) if (m.text.length > max) m.text = m.formattedText = m.text.slice(0, max) + "…";
  }
  return msg;
}

/**
 * @param {{ office: object, dataDir: string, auth: object, ChatApi: Function, Sync: Function, fetch: Function,
 *   now?: () => number, timers?: { setTimeout: Function, clearTimeout: Function },
 *   mutes?: { readMuted: Function, writeMuted: Function } }} deps
 */
export function createChatMod({ office, dataDir, auth, ChatApi, Sync, fetch, now = Date.now, timers = globalThis, mutes = mutedFile }) {
  let status = null; // the last status message
  let client = null; // { clientId, clientSecret }
  let session = null; // the signed-in session: { refreshToken, access, refreshing, api, sync, me, retry, tries }
  let initing = null;
  let signingIn = false;
  let synced = false; // the session's sync has reported once
  const panel = { open: false, visible: false, face: null, shown: null };
  // The conversation the page has: { id, at, time, seenLast }: its newest message's time (ms and RFC 3339, null when
  // it has none) and the name of the conversation's latest message (Sync's last) when it was loaded. The page is
  // current when its newest is at least as new as Sync's last, or Sync's last has not changed since (a deleted
  // newest message can stay as Sync's last without ever coming back in a page).
  let posted = null;
  const loading = new Map(); // conv id → { p, again }
  const reading = new Set();
  const photos = new Map(); // photo URL → data: URL (or null while fetching / when there is none / failed)
  const photoFailed = new Map(); // photo URL → when fetching it failed (tried again PHOTO_RETRY_MS later)
  let photoChain = Promise.resolve();
  const faces = new Map(); // photo URL → the users it belongs to
  const facesSent = new Set(); // users whose photo the page has
  const pacer = createPacer({ timers });
  // The person's own reactions, by message: { sig: the summary they were read for, mine: bare emoji → reaction name }.
  const own = new Map();
  const reactsOut = new Set(); // reactions on their way: { conv, at }
  const reactRev = new Map(); // message → how many reactions started or ended on it: a read from before one is old
  let shownRead = null; // { id, time }: the person's read time in the conversation shown, from before it was shown

  const uploads = createUploads();
  const flat = new Set(); // direct messages and group chats where Google put a reply outside its thread
  /** Whether replying in threads is offered (see the protocol). */
  const canThread = (v) => !!v && (v.kind === "SPACE" ? v.threading !== "UNTHREADED_MESSAGES" : !flat.has(v.id));

  let muted = new Set(); // the muted Spaces' ids
  let saving = Promise.resolve();

  const log = (line) => office.log(`google-chat: ${line}`);
  const post = (msg) => office.panel.post(msg);
  const setStatus = (s, extra = {}) => {
    status = { type: "status", status: s };
    for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== null && v !== "") status[k] = v;
    post(status);
  };
  /** Whether the page has the conversation up to Sync's latest message (see posted). */
  const current = (v) => posted?.id === v.id &&
    (!v.last || (posted.at !== null && ms(v.last.createTime) <= posted.at) || v.last.name === posted.seenLast);
  const seeing = () => panel.open && panel.visible && panel.face === "chat" && !!panel.shown;
  const view = (s, id) => s?.sync?.convs().find((c) => c.id === id) || null;

  // ---- sign-in and the session -----------------------------------------------------------------------------------

  function init() {
    initing ??= (async () => {
      const c = await auth.readClient(dataDir);
      if (c.missing) {
        client = null;
        log("no client file (data/client_secret.json); see README.md");
        return setStatus("noClient", { path: c.missing });
      }
      if (c.bad) {
        client = null;
        log(`the client file is not usable (${c.bad})`);
        return setStatus("badClient", { reason: c.bad });
      }
      client = c;
      const token = await auth.readToken(dataDir);
      if (!token) return setStatus("signedOut");
      begin(token, null);
    })().finally(() => { initing = null; });
    return initing;
  }

  function begin(refreshToken, access) {
    const s = { refreshToken, access, refreshing: null, api: null, media: null, sync: null, me: null, retry: null, tries: 0 };
    session = s;
    synced = false;
    const renew = () => {
      s.refreshing ??= auth.refresh({ client, refreshToken, fetch, now })
        .then((r) => { s.access = r; return r.accessToken; })
        .finally(() => { s.refreshing = null; });
      return s.refreshing;
    };
    s.api = new ChatApi({
      fetch,
      token: async () => (s.access && now() < s.access.expiresAt - EARLY_MS ? s.access.accessToken : renew()),
      onUnauthorized: () => { s.access = null; return renew(); },
    });
    s.media = createMedia({ api: s.api, log: (why) => log(`a picture could not be fetched (${why})`) });
    setStatus("ok");
    return resolveMe(s);
  }

  /**
   * Who is signed in (their users/… id), then the sync. People API's people/me first; when it refuses (a 4xx other
   * than 429), the members of the person's DMs. 429 / 5xx / network: tried again with backoff. When neither can
   * tell, status "error" with reason "noIdentity", and no retry.
   */
  async function resolveMe(s) {
    s.retry = null;
    if (s !== session) return;
    try {
      try {
        s.me = await s.api.me();
      } catch (e) {
        if (isAuth(e) || transient(e)) throw e;
        if (s !== session) return;
        log(`people/me refused (${code(e)}); finding the id from DM members`);
        s.me = await meFromMembers(s);
      }
    } catch (e) {
      if (s !== session) return;
      if (isAuth(e)) return endedByGoogle(s, reasonOf(e));
      if (!transient(e)) {
        log(`could not tell who is signed in (${code(e)}); not tried again`);
        return setStatus("error", { reason: "noIdentity" });
      }
      const delay = BACKOFF_S[Math.min(s.tries++, BACKOFF_S.length - 1)];
      log(`could not tell who is signed in (${code(e)}); again in ${delay} s`);
      setStatus("offline", { reason: code(e) });
      s.retry = timers.setTimeout(() => resolveMe(s), delay * 1000);
      return;
    }
    if (s !== session) return;
    if (!s.me) {
      log("could not tell who is signed in (fewer than 2 DMs with different people); not tried again");
      return setStatus("error", { reason: "noIdentity" });
    }
    if (status?.status === "offline") setStatus("ok");
    s.sync = new Sync({
      api: watched(s),
      me: s.me,
      timers,
      onChange: (convs, info) => changed(s, convs, info),
      onSignedOut: (reason) => endedByGoogle(s, reason),
      log: (line) => office.log(line),
    });
    s.sync.start();
  }

  /**
   * The person's id from membership: the one human member common to up to 5 DMs. Needs at least 2 DMs whose other
   * member differs, so that exactly one id is common to all; otherwise null.
   */
  async function meFromMembers(s) {
    const dms = (await s.api.listSpaces()).filter((x) => x?.spaceType === "DIRECT_MESSAGE" && x.name).slice(0, DM_SAMPLE);
    let common = null;
    let used = 0;
    for (const dm of dms) {
      if (s !== session) return null;
      const humans = new Set((await s.api.members(dm.name)).filter((m) => m?.type === "HUMAN" && m.name).map((m) => m.name));
      if (humans.size < 2) continue; // a DM with only the person (or a bot) tells nothing
      common = common ? new Set([...common].filter((id) => humans.has(id))) : humans;
      used++;
    }
    return used >= 2 && common?.size === 1 ? [...common][0] : null;
  }

  /**
   * The API as the sync sees it: spaces.list tells whether Google can be reached ("offline" / "ok"), and whether the
   * Chat API answers at all: another 4xx (the API not enabled, the Chat app not configured) is status "error" with the
   * code, until it answers.
   */
  function watched(s) {
    const api = s.api;
    const w = Object.create(api);
    w.listSpaces = async () => {
      try {
        const r = await api.listSpaces();
        if (s === session && (status?.status === "offline" || status?.status === "error")) setStatus("ok");
        return r;
      } catch (e) {
        if (s === session && !isAuth(e)) {
          if (transient(e)) {
            if (status?.status !== "offline") setStatus("offline", { reason: code(e) });
          } else if (status?.status !== "error" || status.reason !== code(e)) {
            log(`spaces.list refused (${code(e)}); see README.md`);
            setStatus("error", { reason: code(e) });
          }
        }
        throw e;
      }
    };
    return w;
  }

  /** Ends the session: no polling, nothing kept. */
  function end(s) {
    s.sync?.stop();
    s.media?.clear();
    if (s.retry) timers.clearTimeout(s.retry);
    s.retry = null;
    if (session === s) session = null;
    synced = false;
    posted = null;
    loading.clear();
    reading.clear();
    photos.clear();
    photoFailed.clear();
    faces.clear();
    own.clear();
    uploads.clear();
    flat.clear();
    reactRev.clear();
    shownRead = null;
    facesSent.clear();
    pacer.clear();
    office.inbox.set([]);
    office.unread(0);
  }

  /** Google refused the sign-in (revoked, expired): back to "Sign in with Google", with the reason. */
  async function endedByGoogle(s, reason) {
    if (s !== session) return;
    end(s);
    log(`signed out by Google (${reasonOf({ reason })})`);
    setStatus("signedOut", { reason: reasonOf({ reason }) });
    await auth.deleteToken(dataDir).catch((e) => log(`could not delete the token file (${code(e)})`));
  }

  async function signIn() {
    if (signingIn || !client || session) return; // signing in cannot be cancelled: a second click is ignored
    signingIn = true;
    setStatus("signingIn");
    try {
      const r = await auth.signIn({ client, openUrl: (u) => office.openUrl(u), fetch, now });
      await auth.writeToken(dataDir, r.refreshToken);
      log("signed in");
      await begin(r.refreshToken, { accessToken: r.accessToken, expiresAt: r.expiresAt });
    } catch (e) {
      const reason = reasonOf(e);
      log(`sign-in failed (${reason})`);
      setStatus("signedOut", { reason });
    } finally {
      signingIn = false;
    }
  }

  async function signOut() {
    const s = session;
    if (!s) return;
    end(s);
    setStatus("signedOut");
    try {
      const ok = await auth.revoke({ token: s.refreshToken, fetch });
      log(`signed out; Google ${ok ? "revoked the token" : "refused to revoke the token"}`);
    } catch (e) {
      log(`signed out; revoking failed (${code(e)})`);
    }
    await auth.deleteToken(dataDir).catch((e) => log(`could not delete the token file (${code(e)})`));
  }

  // ---- the sync's reports ----------------------------------------------------------------------------------------

  function changed(s, convs, { fresh, round = false }) {
    if (s !== session) return;
    synced = true;
    // What the office and the list are told; convs keeps every unread message, for marking read.
    const told = heard(convs, muted, s.me);
    fresh = fresh.filter(({ conv, msg }) => !muted.has(conv.id) || mentions(msg, s.me));
    office.inbox.set(inboxEntries(told));
    office.unread(Math.min(totalUnread(told), 9999));
    if (fresh.length) {
      office.trigger("newMessage");
      const notes = notifications(fresh, { me: s.me, shownConv: seeing() ? panel.shown : null });
      for (const n of notes) office.notify(n);
      log(`${fresh.length} new message(s), ${notes.length} notification(s)`);
    }
    if (!panel.open) return;
    postList(s, convs, false);
    if (!panel.shown) return;
    const v = convs.find((c) => c.id === panel.shown);
    if (!v) {
      if (posted?.id !== panel.shown) {
        posted = { id: panel.shown, at: null, time: null, seenLast: null };
        post({ type: "conv", id: panel.shown, name: null, messages: [], hasEarlier: false, error: "unknown" });
      }
      return;
    }
    // A reaction or an edit does not move a conversation's activity time: the one looked at is read again every round.
    if (!current(v) || (round && seeing())) refresh(s, v.id);
    else maybeRead();
  }

  function postList(s, convs, withAvatars) {
    let budget = withAvatars ? AVATAR_BUDGET : 0;
    const later = [];
    const list = heard(convs, muted, s.me).map((c) => {
      const row = { id: c.id, name: c.name ?? null, kind: c.kind, user: c.user ?? null, initials: initials(c.name) };
      const avatar = c.user && c.photoUrl ? photos.get(c.photoUrl) : null;
      if (avatar && withAvatars) {
        if (avatar.length <= budget) { row.avatar = avatar; budget -= avatar.length; facesSent.add(c.user); } else later.push([c.user, avatar]);
      }
      row.last = c.last ? { sender: c.last.sender?.displayName || "", text: oneLine(c.last.text).slice(0, LAST_MAX), at: ms(c.last.createTime) } : null;
      row.at = row.last?.at || ms(c.lastActiveTime);
      row.unread = c.unread.length;
      row.muted = muted.has(c.id);
      return row;
    });
    const msg = { type: "list", convs: list };
    if (size(msg) > POST_BUDGET) for (const r of list) if (r.last) r.last.text = r.last.text.slice(0, 40);
    post(msg);
    for (const [user, d] of later) sendFace(user, d);
    for (const c of convs) if (c.user && c.photoUrl) wantPhoto(s, c.user, c.photoUrl);
  }

  /** The photos of the people who sent these messages (bots have none), for the chat face. */
  function wantFaces(s, messages) {
    const users = new Set(messages.filter((m) => m.sender?.name && m.sender.type !== "BOT").map((m) => m.sender.name));
    for (const user of users) {
      if (facesSent.has(user)) continue;
      s.sync.person(user).then((p) => { if (s === session && p?.photoUrl) wantPhoto(s, user, p.photoUrl); }, () => {});
    }
  }

  /** A person's photo, fetched once and given to the page once. */
  function wantPhoto(s, user, url) {
    if (!faces.has(url)) faces.set(url, new Set());
    faces.get(url).add(user);
    const got = photos.get(url);
    if (got) return sendFace(user, got);
    if (photos.has(url)) {
      const failed = photoFailed.get(url);
      if (failed === undefined || now() - failed < PHOTO_RETRY_MS) return;
    }
    photoFailed.delete(url);
    photos.set(url, null);
    photoChain = photoChain.then(async () => {
      if (s !== session) return;
      try {
        const d = await s.api.photo(url);
        if (s !== session || !d) return;
        photos.set(url, d);
        for (const u of faces.get(url) ?? []) sendFace(u, d);
      } catch (e) {
        if (s !== session) return;
        photoFailed.set(url, now());
        log(`a photo could not be fetched (${code(e)})`);
      }
    });
  }

  function sendFace(user, dataUrl) {
    if (!panel.open || facesSent.has(user)) return;
    facesSent.add(user);
    pacer.push(() => post({ type: "avatar", user, dataUrl }), { tag: "avatar", first: true });
  }

  /** A page that has just loaded has no photos. */
  function newPage() {
    pacer.clear();
    uploads.clear();
    facesSent.clear();
  }

  // ---- the panel -------------------------------------------------------------------------------------------------

  const viewOf = (s, m, readTime) => messageView(m, { me: s.me, readTime, mine: own.get(m.name)?.mine, images: s.media.note(m) });

  function convMsg(s, id, r, extra = {}) {
    const v = view(s, id);
    return fitConv({ type: "conv", id, name: v?.name ?? null, messages: r.messages.map((m) => viewOf(s, m, v?.lastReadTime)),
      canThread: canThread(v), hasEarlier: r.hasEarlier, ...extra });
  }

  /** Loads the latest page of a conversation and gives it to the page; then marks it read if the person sees it. */
  function refresh(s, id) {
    const running = loading.get(id);
    if (running) { running.again = true; return running.p; }
    const job = { again: false, p: null };
    if (posted?.id !== id) shownRead = { id, time: view(s, id)?.lastReadTime ?? null };
    let overtaken = 0;
    job.p = (async () => {
      try {
        do {
          job.again = false;
          const seenLast = view(s, id)?.last?.name ?? null; // before the load: a message that comes during it reloads
          const r = await s.sync.messages(id);
          if (s !== session || panel.shown !== id) return;
          // Asked again during the read, or a reaction is on its way: what was read may be from before it, and would turn
          // the page's counts back. It is read again (a reaction does so when it is through).
          if (posted?.id === id && posted.json) {
            if (job.again && overtaken++ < OVERTAKEN_MAX) continue;
            if ([...reactsOut].some((x) => x.conv === id && now() - x.at < REACT_HOLD_MS)) continue;
          }
          const top = r.messages.at(-1);
          const msg = convMsg(s, id, r);
          const json = JSON.stringify(msg, (k, v) => (k === "unread" ? undefined : v)); // having been read is no change
          const same = posted?.id === id && posted.json === json;
          posted = { id, at: top ? ms(top.createTime) : null, time: top?.createTime ?? null, seenLast, json };
          if (!same) post(msg);
          wantFaces(s, r.messages);
          wantMine(s, id, r.messages);
        } while (job.again && s === session);
      } catch (e) {
        if (s !== session) return;
        log(`a conversation could not be read (${code(e)})`);
        if (posted?.id !== id && panel.shown === id) {
          post({ type: "conv", id, name: view(s, id)?.name ?? null, messages: [], hasEarlier: false, error: code(e) });
        }
        return;
      } finally {
        if (loading.get(id) === job) loading.delete(id);
      }
      await maybeRead();
    })();
    loading.set(id, job);
    return job.p;
  }

  /**
   * Marks the shown conversation read: only while the panel is visible, on the chat face, and the page has that
   * conversation up to its newest message. Nothing else marks read.
   */
  async function maybeRead() {
    const s = session;
    if (!s?.sync || !seeing() || posted?.id !== panel.shown) return;
    const id = panel.shown;
    const v = view(s, id);
    if (!v || !current(v) || !posted.time || reading.has(id)) return;
    if (!v.unread.some((m) => ms(m.createTime) <= posted.at)) return; // nothing the page shows is unread
    reading.add(id);
    try {
      await s.sync.markRead(id, posted.time);
    } catch (e) {
      if (s === session) log(`marking read failed (${code(e)})`);
    } finally {
      reading.delete(id);
    }
  }

  function show(id) {
    if (typeof id !== "string" || !SPACE.test(id)) return;
    if (panel.shown === id && loading.has(id)) return loading.get(id).p; // asked twice (ready and the page's show)
    if (panel.shown !== id) pacer.drop("img");
    panel.shown = id;
    posted = null;
    const s = session;
    if (!s?.sync || !synced) return; // loaded when the first sync reports
    if (!view(s, id)) {
      posted = { id, at: null, time: null, seenLast: null };
      post({ type: "conv", id, name: null, messages: [], hasEarlier: false, error: "unknown" });
      return;
    }
    return refresh(s, id);
  }

  /** The 50 messages before `before`, as a prepend; when they cannot be read, a prepend with none and the code. */
  async function earlier(id, before) {
    if (typeof id !== "string" || !SPACE.test(id)) return;
    const s = session;
    const failed = (error) => post({ type: "conv", id, name: view(s, id)?.name ?? null, messages: [], hasEarlier: true, prepend: true, error });
    if (!s?.sync || !view(s, id) || typeof before !== "string" || !TIME.test(before) || Number.isNaN(Date.parse(before))) return failed("unknown");
    try {
      const r = await s.sync.messages(id, { before });
      if (s !== session) return; // a page no longer showing it drops the prepend
      post(convMsg(s, id, r, { prepend: true }));
      wantFaces(s, r.messages);
      wantMine(s, id, r.messages);
    } catch (e) {
      if (s !== session) return;
      log(`earlier messages could not be read (${code(e)})`);
      failed(code(e));
    }
  }

  /** Which reactions are the person's, for messages whose summary is new: the summaries do not say. */
  async function wantMine(s, conv, messages) {
    for (const m of messages) if (!m.emojiReactionSummaries?.length) own.delete(m.name);
    const todo = messages.filter((m) => m.emojiReactionSummaries?.length)
      .map((m) => ({ m, sig: JSON.stringify(m.emojiReactionSummaries) })).filter(({ m, sig }) => own.get(m.name)?.sig !== sig);
    for (const { m, sig } of todo) own.set(m.name, { sig, mine: own.get(m.name)?.mine ?? new Map() });
    const worker = async () => {
      for (let next = todo.shift(); next && s === session; next = todo.shift()) {
        const { m, sig } = next;
        const before = JSON.stringify(reactionsOf(m, own.get(m.name)?.mine));
        const rev = reactRev.get(m.name);
        try {
          const list = await s.api.listReactions(m.name, s.me);
          if (s !== session || own.get(m.name)?.sig !== sig) continue;
          if (reactRev.get(m.name) !== rev) { own.get(m.name).sig = null; continue; } // read before a reaction: asked again
          own.get(m.name).mine = new Map(list.filter((r) => r?.emoji?.unicode).map((r) => [bare(r.emoji.unicode), r.name]));
          const reactions = reactionsOf(m, own.get(m.name).mine);
          if (JSON.stringify(reactions) !== before) pacer.push(() => post({ type: "reactions", conv, id: m.name, reactions }), { tag: "reactions", first: true });
        } catch (e) {
          if (s !== session) return;
          if (own.get(m.name)?.sig === sig) own.get(m.name).sig = null; // asked again with the next refresh
          log(`a message's reactions could not be read (${code(e)})`);
        }
      }
    };
    await Promise.all(Array.from({ length: MINE_PARALLEL }, worker));
  }

  /** A picture for the page, in parts; not once the page has left its conversation. */
  async function image(key) {
    const s = session;
    if (!s?.media || typeof key !== "string") return;
    if (!s.media.has(key)) return post({ type: "image", key, error: "unknown" });
    const wanted = () => s === session && !!panel.shown && key.startsWith(`${panel.shown}/`);
    let got;
    try {
      got = await s.media.get(key);
    } catch (e) {
      if (!wanted()) return;
      const error = e?.code === "tooBig" ? "tooBig" : code(e);
      log(`a picture could not be fetched (${error})`);
      return post({ type: "image", key, error });
    }
    if (!wanted()) return;
    if (!got) return post({ type: "image", key, error: "notImage" });
    const parts = Math.max(1, Math.ceil(got.bytes.length / PART));
    for (let part = 0; part < parts; part++) {
      pacer.push(() => post({ type: "image", key, part, parts, mime: got.mime,
        data: got.bytes.subarray(part * PART, (part + 1) * PART).toString("base64") }), { tag: "img" });
    }
  }

  async function react({ conv, id, emoji, on }) {
    if (typeof id !== "string" || MESSAGE.exec(id)?.[1] !== conv || !isEmoji(emoji) || typeof on !== "boolean") return;
    const s = session;
    const answer = (extra) => post({ type: "reacted", conv, id, emoji, on, ...extra });
    if (!s?.api || !s.me) return answer({ ok: false, error: "signedOut" });
    const out = { conv, at: now() };
    reactsOut.add(out);
    const touch = () => reactRev.set(id, (reactRev.get(id) ?? 0) + 1);
    touch();
    let failed = null;
    try {
      if (on) {
        const r = await s.api.addReaction(id, emoji).catch((e) => { if (e?.status !== 409) throw e; return null; });
        if (s !== session) return;
        if (!own.has(id)) own.set(id, { sig: null, mine: new Map() });
        own.get(id).mine.set(bare(emoji), r?.name ?? null);
      } else {
        const name = own.get(id)?.mine.get(bare(emoji))
          ?? (await s.api.listReactions(id, s.me)).find((r) => r?.emoji?.unicode && bare(r.emoji.unicode) === bare(emoji))?.name;
        if (name) await s.api.removeReaction(name).catch((e) => { if (e?.status !== 404) throw e; });
        if (s !== session) return;
        own.get(id)?.mine.delete(bare(emoji));
      }
    } catch (e) {
      if (s !== session) return;
      failed = code(e);
      log(`a reaction could not be saved (${failed})`);
    } finally {
      reactsOut.delete(out);
    }
    touch();
    const read = panel.shown === conv ? refresh(s, conv) : null; // the counts as Google has them now; a read under way is old
    answer(failed ? { ok: false, error: failed } : { ok: true });
    await read;
  }

  const threadOf = (conv, thread) => typeof thread === "string" && THREAD.test(thread) && thread.startsWith(`${conv}/`);

  /** A thread's messages, for replies whose first message the page does not have. */
  async function thread({ conv, thread: name }) {
    if (typeof conv !== "string" || !SPACE.test(conv) || !threadOf(conv, name)) return;
    const s = session;
    const v = view(s, conv);
    if (!v) return;
    // new is what was unread when the conversation was shown: by now it is marked read
    const readTime = shownRead?.id === conv ? shownRead.time : v.lastReadTime;
    try {
      const messages = await s.sync.thread(conv, name);
      if (s !== session || panel.shown !== conv && panel.shown !== null) return;
      post(fitConv({ type: "thread", conv, thread: name, messages: messages.map((m) => viewOf(s, m, readTime)) }));
      wantFaces(s, messages);
      wantMine(s, conv, messages);
    } catch (e) {
      if (s !== session) return;
      log(`a thread could not be read (${code(e)})`);
      post({ type: "thread", conv, thread: name, messages: [], error: code(e) });
    }
  }

  function upload(m) {
    if (typeof m.id !== "string" || m.id.length > 100 || typeof m.conv !== "string" || !SPACE.test(m.conv)) return;
    if (session?.api) post({ type: "uploaded", id: m.id, ...uploads.part(m) });
  }

  async function send({ conv, text, thread, quote, ref, files = [] }) {
    if (typeof conv !== "string" || !SPACE.test(conv) || typeof text !== "string") return;
    if (!Array.isArray(files) || files.length > FILES_MAX || (!text.trim() && !files.length)) return;
    if (thread !== undefined && thread !== null && !threadOf(conv, thread)) return;
    if (quote && (MESSAGE.exec(quote.id)?.[1] !== conv || !TIME.test(quote.time))) return;
    const where = { conv, ...(thread ? { thread } : {}), ...(typeof ref === "string" ? { ref } : {}) };
    const s = session;
    if (!s?.api) return post({ type: "sent", ...where, ok: false, error: "signedOut", text });
    const pictures = uploads.take(conv, files);
    if (!pictures) return post({ type: "sent", ...where, ok: false, error: "lost", text });
    let misplaced = false;
    try {
      const attachments = [];
      for (const p of pictures) attachments.push(await s.api.upload(conv, p));
      if (s !== session) return;
      const r = await s.api.send(conv, text, thread || undefined, {
        ...(quote ? { quote: { name: quote.id, lastUpdateTime: quote.time } } : {}),
        ...(attachments.length ? { attachments } : {}),
      });
      misplaced = !!thread && typeof r?.thread?.name === "string" && r.thread.name !== thread;
    } catch (e) {
      log(`sending failed (${code(e)})`);
      return post({ type: "sent", ...where, ok: false, error: code(e), text });
    }
    if (s !== session) return;
    if (misplaced && view(s, conv)?.kind !== "SPACE") flat.add(conv);
    post({ type: "sent", ...where, ok: true, ...(misplaced ? { misplaced } : {}) });
    if (panel.shown === conv) await refresh(s, conv);
  }

  /** Mutes a Space, or no longer: shown at once, then saved. */
  function mute({ conv, on }) {
    const s = session;
    if (typeof on !== "boolean" || view(s, conv)?.kind !== "SPACE" || muted.has(conv) === on) return;
    if (on) muted.add(conv);
    else muted.delete(conv);
    if (synced) changed(s, s.sync.convs(), { fresh: [] });
    const ids = [...muted];
    saving = saving.then(() => mutes.writeMuted(dataDir, ids)).catch((e) => log(`the muted Spaces could not be saved (${code(e)})`));
    return saving;
  }

  function openLink(url) {
    let u;
    try { u = new URL(String(url)); } catch { return; }
    if (u.protocol === "https:") office.openUrl(u.href);
  }

  /** Everything the page needs, for a page that has just loaded or a panel that has just opened. */
  function sendState() {
    if (status) post(status);
    const s = session;
    if (s?.sync && synced) postList(s, s.sync.convs(), true);
    if (panel.shown) return show(panel.shown);
  }

  async function onPage(m) {
    switch (m?.type) {
      case "ready":
        panel.open = true;
        panel.shown = null; // the page says what it shows (show, right after ready)
        posted = null;
        newPage();
        if (!client && !session && !signingIn) await init();
        return sendState();
      case "signIn": return signIn();
      case "signOut": return signOut();
      case "show": return show(m.conv);
      case "earlier": return earlier(m.conv, m.before);
      case "send": return send(m);
      case "upload": return upload(m);
      case "thread": return thread(m);
      case "react": return react(m);
      case "image": return image(m.key);
      case "mute": return mute(m);
      case "openLink": return openLink(m.url);
      default: return undefined;
    }
  }

  return {
    async start() {
      office.on("panel.message", onPage);
      // Neither the entry nor what was shown before chooses what is shown (see the protocol above): the page may have
      // moved on while the office was away. It says, answering "opened" (or after ready). Until then nothing is read.
      office.on("panel.opened", ({ face } = {}) => {
        panel.open = true;
        if (face !== undefined) panel.face = face;
        panel.shown = null;
        posted = null;
        newPage();
        sendState();
        post({ type: "opened" });
      });
      office.on("panel.closed", () => {
        Object.assign(panel, { open: false, visible: false, shown: null });
        posted = null;
        newPage();
      });
      office.on("panel.face", ({ face }) => { panel.face = face; return maybeRead(); });
      office.on("panel.visible", ({ visible }) => { panel.visible = visible === true; return maybeRead(); });
      office.on("inbox.picked", (id) => { panel.open = true; return show(id); });
      muted = new Set(await mutes.readMuted(dataDir));
      log("started");
      await init();
    },
    /** The last status message (for tests). */
    status: () => status,
  };
}
