// Google Chat panel. It runs in a sandboxed frame with no network: everything comes from the mod's process (the
// protocol is documented atop lib/process.mjs). Two faces the office turns between: "chat" (one conversation, newest at
// the bottom, the composer) and "list" (the conversations). Message text is untrusted: it reaches the DOM only through
// format.js toHtml (escaped, then Chat's simple formatting); every other string goes in with textContent. Links never
// navigate the frame: the page asks the process to open them (https only).
//   to the mod:     parent.postMessage({ type: "shinazabu", msg }, "*")
//                     msg: ready | signIn | signOut | show { conv } | earlier { conv, before } | send { conv, text, thread?, quote?, ref?, files? }
//                          | upload { id, conv, name, mime, part, parts, data }
//                          | thread { conv, thread } | react { conv, id, emoji, on } | image { key }
//                          | openLink { url }
//                     after ready, and when the process asks (opened), show for the conversation the page has: the page
//                     is the truth for what is shown
//   to the office:  parent.postMessage({ type: "shinazabu-face", face }, "*")   ask for a face
//                   parent.postMessage({ type: "shinazabu-key", seq, handled }, "*")   the answer to a key question
//   from the office: { type: "shinazabu", msg } (status, list, conv, thread, sent, uploaded, reactions, reacted, image, avatar, opened), shinazabu-open { entryId, lang,
//                    theme, face, faces }, shinazabu-face { face, index }, shinazabu-visible { visible },
//                    shinazabu-key { key, shift, seq } ((Shift+)Cmd+← / Cmd+→ / Esc while the page has the focus: used
//                    here or not)
// Keys: on the list face the search box has the focus, on the chat face the composer. In the search box ↑ / ↓ move
// a highlight over all visible rows, Enter opens it. Tab / Shift+Tab go round: search, the direct messages' heading (Enter
// folds it), their rows, the Spaces' heading, their rows. In a section's rows ↑ / ↓ / Page Up / Page Down stay within it.
// The office's Cmd+↓ (a turn to the chat face) opens the highlighted row, or with none says the last shown again.
import { toHtml } from "./format.js";
import { colorIndex } from "./avatar.js";
import { continues, reconcile, threads } from "./timeline.js";
import { bare, overlay } from "./reactions.js";
import { createImages } from "./images.js";
import { sections } from "./sections.js";

const TEXT = {
  en: {
    search: "Search conversations", signIn: "Sign in with Google", signOut: "Sign out", back: "Conversations",
    earlier: "Load earlier", loadingEarlier: "Loading…", send: "Send", compose: "Message", reply: "Reply in thread",
    replies: (n) => (n === 1 ? "1 reply" : `${n} replies`), fresh: (n) => `${n} new`, newReplies: "New replies in a thread",
    composeThread: "Reply in thread…", unknown: "Unknown person",
    noConvs: "No conversations.", section: { dm: "Direct messages", space: "Spaces" }, noMatch: "Nothing matches.", pick: (key) => `Pick a conversation from the list (${key}+↑).`,
    loading: "Loading…", empty: "No messages yet.", sending: "Sending…", attachment: "attachment",
    connecting: "Connecting…", someone: "someone",
    noClient: (path) => `The client file is missing: ${path}. See README.md.`,
    badClient: (r) => `The client file is not usable (${r}). See README.md.`,
    signedOut: (r) => (r ? `Signed out (${r}).` : "Not signed in."),
    signingIn: "Signing in… finish in your browser.",
    offline: (r) => `Offline${r ? ` (${r})` : ""}. Trying again.`,
    error: (r) => r === "noIdentity"
      ? "Error: noIdentity. Signed in, but which Chat user you are could not be told, so nothing syncs. See README.md."
      : `Error: ${r || "unknown"}. See README.md.`,
    convError: (c) => `This conversation could not be loaded (${c}).`,
    notSent: (c) => `Not sent (${c}).`, notReacted: (c) => `Reaction not saved (${c}).`,
    react: (e) => `React with ${e}`, moreEmoji: "More emoji", findEmoji: "Search emoji", enlarge: "Enlarge",
    quote: "Quote", remove: "Remove", picture: "Picture", misplaced: "Sent, but Google Chat put it in the conversation, not in the thread.",
    refused: { type: "Only PNG, JPEG, GIF and WebP pictures can be attached.", size: "Pictures can be 20 MB at most.", many: "10 pictures a message at most." },
    muted: "Muted", mute: "Mute: only messages that mention you count", unmute: "Muted: only messages that mention you count. Unmute",
  },
  zh: {
    search: "搜索会话", signIn: "使用 Google 登录", signOut: "退出登录", back: "会话列表",
    earlier: "加载更早的消息", loadingEarlier: "正在加载…", send: "发送", compose: "消息", reply: "在话题中回复",
    replies: (n) => `${n} 条回复`, fresh: (n) => `${n} 条新`, newReplies: "话题里有新回复",
    composeThread: "在话题中回复…", unknown: "未知联系人",
    noConvs: "没有会话。", section: { dm: "私信", space: "Spaces" }, noMatch: "没有匹配的会话。", pick: (key) => `从会话列表中选一个（${key}+↑）。`,
    loading: "正在加载…", empty: "还没有消息。", sending: "正在发送…", attachment: "附件",
    connecting: "正在连接…", someone: "某人",
    noClient: (path) => `缺少客户端文件：${path}。请看 README.md。`,
    badClient: (r) => `客户端文件不可用（${r}）。请看 README.md。`,
    signedOut: (r) => (r ? `已退出登录（${r}）。` : "尚未登录。"),
    signingIn: "正在登录…请在浏览器中完成。",
    offline: (r) => `离线${r ? `（${r}）` : ""}。正在重试。`,
    error: (r) => r === "noIdentity"
      ? "错误：noIdentity。已登录，但无法确定你是哪个 Chat 用户，因此没有同步。请看 README.md。"
      : `错误：${r || "unknown"}。请看 README.md。`,
    convError: (c) => `无法加载这个会话（${c}）。`,
    notSent: (c) => `未发送（${c}）。`, notReacted: (c) => `表情未保存（${c}）。`,
    react: (e) => `用 ${e} 回应`, moreEmoji: "更多表情", findEmoji: "搜索表情", enlarge: "放大",
    quote: "引用", remove: "移除", picture: "图片", misplaced: "已发送，但 Google Chat 把它放在了会话里，没有放进话题。",
    refused: { type: "只能添加 PNG、JPEG、GIF 和 WebP 图片。", size: "图片最大 20 MB。", many: "一条消息最多 10 张图片。" },
    muted: "已静音", mute: "静音：只有 @你 的消息才算未读", unmute: "已静音：只有 @你 的消息才算未读。点击取消静音",
  },
};
const SIGNED_IN = new Set(["ok", "offline", "error"]);
const ENDED = new Set(["signedOut", "noClient", "badClient"]); // no session: what the old one showed goes
const PRESS_MS = 300;       // a window focus this soon after a press in the page came from that press
const SEND_WAIT_MS = 20000; // a send with no reply by then gives its text back
const FILES_WAIT_MS = 180000; // … one with pictures
const FILE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const FILE_MAX = 20 * 1024 * 1024;
const FILES_MAX = 10;
const PART = 135000; // bytes of a picture in one message (a multiple of 3): 180 000 characters of base64
const PARTS_AHEAD = 3; // parts sent before the process says it has them, …
const PARTS_PAUSE_MS = 200; // … so often at most: the office lets 50 messages a second through
const FLASH_MS = 1600;
const QUICK = ["👍", "❤️", "😂", "🎉", "👀", "✅"]; // the reactions one press away
const AVATAR = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/;
const isHttps = (u) => typeof u === "string" && /^https:\/\//i.test(u);
const str = (v) => (typeof v === "string" ? v : "");

/**
 * Starts the page in `win`, talking to the office through `office` (the parent window). timers: setTimeout /
 * clearTimeout (the window's; tests pass their own).
 */
export function startPanel(win, office = win.parent, { timers = win } = {}) {
  const doc = win.document;
  const $ = (id) => doc.getElementById(id);
  const mk = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  let lang = "en";
  let face = null;        // the face the office shows
  let status = null;      // the last status message
  let convs = [];         // the list, newest activity first
  let gotList = false;    // a list came since signing in ("Loading…" until then)
  const avatars = new Map(); // user id → data: URL
  // The conversation on the chat face: { id, name, messages, hasEarlier, error, loading, earlierAsked } or null.
  let current = null;
  let note = null;        // under the composer: { kind: "sending" } | { kind: "error", code } | { kind: "reaction", code }
  // Per conversation not on the chat face: what its composer held, { text, error }: a draft left when switching,
  // or text a failed send gave back (error: its code). Restored when that conversation is shown again.
  const drafts = new Map();
  // Sends waiting for their answer, by conversation and thread (sendKey), oldest first: { text, quote, files, ref?, timer }. All is kept
  // until the answer says sent; a failure or no answer in SEND_WAIT_MS gives it back.
  const pending = new Map();
  const sendKey = (conv, thread) => `${conv}\n${thread || ""}`;
  // What goes with the text in a field, by sendKey: { quote: a message or null, files: [{ file, url: a blob: URL }] }.
  const adds = new Map();
  let refs = 0; // sends with pictures so far
  // Threads, by conversation, until the session ends: open (threads unfolded), fresh (thread → ids of replies that came
  // unread and were not opened yet), drafts (thread → text), notes (thread → as note above), extra (thread → messages read
  // by name), asked (threads asked for since the conversation was shown).
  const threadStates = new Map();
  const threadState = (conv) => {
    let s = threadStates.get(conv);
    if (!s) threadStates.set(conv, s = { open: new Set(), fresh: new Map(), drafts: new Map(), notes: new Map(), extra: new Map(), asked: new Set() });
    return s;
  };
  // The person's reactions on their way: message id → bare emoji → { emoji, on: as it is to be, sent: as last sent, timer }.
  // One at a time per emoji; the chips show them already (reactions.js overlay).
  const reacting = new Map();
  let picker = null;      // the emoji picker's { id: the message, from: the button that opened it }, or null
  let emojis = null;      // emoji.js, loaded when the picker first opens
  const images = createImages({ win, timers, ask: (key) => toMod({ type: "image", key }), changed: (key) => holdPlace(() => {
    for (const el of [...$("msgs").querySelectorAll(".pic")]) if (el.dataset.key === key) fillPicture(el);
  }) });
  let askAgain = false;   // the process was opened again: pictures that had not come are asked for with the next conv
  let viewing = null;     // the picture tile shown large, or null
  let stick = true;       // keep the chat scrolled to the newest message (false once the person scrolls up)
  const lastRow = new Map(); // section → the row last highlighted with the focus in its rows
  const folded = new Set(); // the list's sections folded by the person
  let hl = null;          // the highlighted row's conversation id (always a visible row), or null
  let chatAsked = false;  // the page asked for the chat face: the turn that answers it shows what the page chose

  const T = () => TEXT[lang] ?? TEXT.en;
  const toMod = (msg) => office.postMessage({ type: "shinazabu", msg }, "*");
  // Asked even when it seems to show already: a turn the page asked for may still be on its way (the office ignores a no-op).
  const askFace = (f) => {
    if (f === "chat" && face !== "chat") chatAsked = true;
    office.postMessage({ type: "shinazabu-face", face: f }, "*");
  };
  const listed = (id) => convs.find((c) => c.id === id);
  const nameOf = (id, name) => name ?? listed(id)?.name ?? T().unknown;

  const clock = (at) => {
    const d = new Date(at);
    if (!at || Number.isNaN(d.getTime())) return "";
    const loc = lang === "zh" ? "zh-CN" : "en";
    const today = new Date().toDateString() === d.toDateString();
    return today ? d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString(loc, { month: "short", day: "numeric" });
  };
  const fullTime = (at) => (at ? new Date(at).toLocaleString(lang === "zh" ? "zh-CN" : "en") : "");

  // ---- drawing ---------------------------------------------------------------------------------------------------

  function renderLabels() {
    const t = T();
    doc.documentElement.lang = lang;
    $("search").setAttribute("placeholder", t.search);
    $("search").setAttribute("aria-label", t.search);
    $("signIn").textContent = t.signIn;
    $("signOut").textContent = t.signOut;
    $("back").title = t.back;
    $("back").setAttribute("aria-label", t.back);
    $("send").textContent = t.send;
    $("text").setAttribute("placeholder", t.compose);
    $("newReplies").textContent = t.newReplies;
    $("pickerSearch").setAttribute("placeholder", t.findEmoji);
    $("pickerSearch").setAttribute("aria-label", t.findEmoji);
  }

  function statusLine() {
    const t = T();
    const s = status?.status;
    const reason = str(status?.reason);
    switch (s) {
      case undefined: return t.connecting;
      case "noClient": return t.noClient(str(status.path));
      case "badClient": return t.badClient(reason);
      case "signedOut": return t.signedOut(reason);
      case "signingIn": return t.signingIn;
      case "offline": return t.offline(reason);
      case "error": return t.error(reason);
      case "ok": return "";
      default: return reason || String(s);
    }
  }

  function renderStatus() {
    const line = statusLine();
    $("status").hidden = !line;
    $("status").classList.toggle("bad", status?.status === "error" || status?.status === "badClient" || status?.status === "noClient");
    $("statusText").textContent = line;
    $("signIn").hidden = status?.status !== "signedOut";
    const signedIn = SIGNED_IN.has(status?.status);
    $("list").hidden = !signedIn || face !== "list";
    $("chat").hidden = !signedIn || face === "list";
  }

  /** A bell, struck through when muted. */
  function bell(off) {
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    for (const d of ["M3.5 11.5h9l-1.2-1.8V7a3.3 3.3 0 0 0-6.6 0v2.7zM6.7 13.4a1.4 1.4 0 0 0 2.6 0", ...(off ? ["M2.5 2.5l11 11"] : [])]) {
      const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      svg.append(path);
    }
    return svg;
  }

  /** The button by the name: for a Space the list has. */
  function renderMute() {
    const c = current && listed(current.id);
    const b = $("mute");
    b.hidden = c?.kind !== "SPACE";
    if (b.hidden) return;
    const label = c.muted ? T().unmute : T().mute;
    b.setAttribute("aria-pressed", String(!!c.muted));
    b.setAttribute("aria-label", label);
    b.title = label;
    b.replaceChildren(bell(c.muted));
  }

  /** A person's photo, or their initials on their colour. Without a user, the id (a conversation) picks the colour. */
  function avatarEl({ user, id, initials }) {
    const who = user || id;
    const url = avatars.get(who);
    if (url) {
      const img = mk("img", "avatar");
      img.alt = "";
      img.src = url;
      img.dataset.who = who;
      return img;
    }
    const span = mk("span", `avatar c${colorIndex(who)}`, str(initials) || "?");
    span.setAttribute("aria-hidden", "true");
    span.dataset.who = str(who);
    return span;
  }

  /** A conversation's row; hidden while its section is folded or the search does not match it. */
  function rowEl(c, visible) {
    const li = mk("li");
    li.hidden = !visible;
    const b = mk("button", "conv");
    b.type = "button";
    if (c.unread > 0) b.classList.add("has-unread");
    if (current?.id === c.id) b.classList.add("current");
    if (hl === c.id && visible) b.classList.add("hl");
    b.dataset.id = c.id;
    b.id = `row-${c.id.replace(/[^\w-]/g, "-")}`;
    b.tabIndex = -1; // Tab stops at the section's rows as one; the highlight says which
    b.setAttribute("role", "option");
    b.setAttribute("aria-selected", String(hl === c.id && visible));
    li.setAttribute("role", "presentation");
    const main = mk("span", "main");
    const top = mk("span", "top");
    top.append(mk("span", "name", nameOf(c.id, c.name)));
    if (c.muted) {
      b.classList.add("is-muted");
      const m = mk("span", "muted");
      m.setAttribute("role", "img");
      m.setAttribute("aria-label", T().muted);
      m.append(bell(true));
      top.append(m);
    }
    top.append(mk("span", "at", clock(c.last?.at || c.at)));
    const bottom = mk("span", "bottom");
    const last = c.last ? (c.last.sender ? `${c.last.sender}: ${str(c.last.text)}` : str(c.last.text)) : "";
    const unread = mk("span", "unread", String(c.unread || 0));
    unread.hidden = !(c.unread > 0);
    bottom.append(mk("span", "last", last), unread);
    main.append(top, bottom);
    b.append(avatarEl(c), main);
    b.addEventListener("click", () => pick(c.id));
    li.append(b);
    return li;
  }

  /** A section: its heading, which folds it, and its rows, which scroll on their own. */
  function sectionEl(id) {
    const box = mk("section", "section");
    box.dataset.section = id;
    const head = mk("button", "section-head");
    head.type = "button";
    const unread = mk("span", "unread");
    head.append(mk("span", "caret"), mk("span", "title"), unread);
    head.addEventListener("click", () => {
      if (!folded.delete(id)) folded.add(id);
      renderList();
      keepHl();
    });
    const rows = mk("ul");
    rows.tabIndex = 0;
    rows.setAttribute("role", "listbox");
    box.append(head, rows);
    return box;
  }

  function renderList() {
    const t = T();
    const q = $("search").value.trim().toLowerCase();
    let seen = 0;
    // the sections' nodes stay over new lists: the focus and each one's scroll position are theirs
    reconcile($("convs"), sections(convs).map((s) => {
      const match = (c) => !q || nameOf(c.id, c.name).toLowerCase().includes(q);
      const matches = s.rows.filter(match).length;
      seen += matches;
      const open = !!q || !folded.has(s.id); // a search looks in folded sections too
      return { key: s.id, make: () => sectionEl(s.id), update: (box) => {
        box.hidden = !matches;
        box.classList.toggle("folded", !open);
        const [head, rows] = box.children;
        head.setAttribute("aria-expanded", String(open));
        head.querySelector(".title").textContent = t.section[s.id];
        head.querySelector(".unread").textContent = String(s.unread);
        head.querySelector(".unread").hidden = !s.unread;
        rows.hidden = !open;
        rows.setAttribute("aria-label", t.section[s.id]);
        rows.replaceChildren(...s.rows.map((c) => rowEl(c, open && match(c))));
      } };
    }));
    $("noConvs").hidden = seen > 0 || SIGNED_IN.has(status?.status) === false || status?.status === "error";
    $("noConvs").textContent = !gotList ? t.loading : convs.length ? t.noMatch : t.noConvs;
  }

  /** One message: its avatar and name (not when it continues the one before), text, files, and what can be done with it. */
  function messageEl(m, cont, canReply, canQuote) {
    const t = T();
    const box = mk("div", "msg");
    box.dataset.id = str(m.id);
    if (m.mine) box.classList.add("mine");
    if (cont) box.classList.add("cont");
    else box.append(avatarEl({ user: m.user, id: m.sender, initials: m.initials }));
    const col = mk("div", "col");
    if (!cont) {
      const head = mk("div", "head");
      const at = mk("span", "at", clock(m.at));
      at.title = fullTime(m.at);
      head.append(mk("span", "sender", str(m.sender) || t.unknown), at);
      col.append(head);
    }
    if (m.quote) {
      const q = quoted(m.quote);
      const b = mk("button", "quote");
      b.type = "button";
      b.disabled = !q.here;
      b.dataset.quote = str(m.quote.id);
      b.append(mk("span", "who", q.sender), mk("span", "what", q.text));
      col.append(b);
    }
    const body = mk("div", "text");
    if (cont) body.title = fullTime(m.at);
    // escaped by toHtml (mention names too): the only innerHTML here
    body.innerHTML = toHtml(str(m.formattedText) || str(m.text), { mentions: m.mentions, someone: t.someone });
    col.append(body);
    const pics = Array.isArray(m.images) ? m.images.filter((x) => typeof x?.key === "string") : [];
    if (pics.length) {
      const row = mk("div", "pics");
      for (const x of pics) {
        const b = mk("button", "pic");
        b.type = "button";
        b.dataset.key = x.key;
        b.dataset.name = str(x.name);
        if (isHttps(x.url)) b.dataset.link = x.url;
        row.append(b);
        fillPicture(b);
      }
      col.append(row);
    }
    const files = Array.isArray(m.attachments) ? m.attachments : [];
    if (files.length) {
      const row = mk("div", "files");
      for (const a of files) {
        const f = mk("button", "attachment", str(a?.name) || t.attachment);
        f.type = "button";
        if (isHttps(a?.url)) f.dataset.url = a.url;
        else f.disabled = true;
        row.append(f);
      }
      col.append(row);
    }
    col.append(mk("div", "extras"));
    box.append(col, actionsEl(m, canReply, canQuote));
    return box;
  }

  const line = (m) => str(m?.text).replace(/\s+/g, " ").trim();
  /** A quoted message as it is shown: as the page has it, else as it came with the quoting one. here: it can be gone to. */
  function quoted(q) {
    const m = messagesWith(q.id)[0];
    const sender = str(m?.sender) || str(q.sender) || str(current?.messages.find((x) => q.user && x.user === q.user)?.sender) || T().unknown;
    return { sender, text: line(m) || str(q.text) || T().picture, here: !!m };
  }

  /** Goes to a message and marks it for a moment; a folded thread it is in opens. */
  function goTo(id) {
    const m = messagesWith(id)[0];
    if (!m) return;
    if (m.inThread && m.thread && !threadState(current.id).open.has(m.thread)) setThread(m.thread, true);
    const el = [...$("msgs").querySelectorAll(".msg")].find((x) => x.dataset.id === id);
    if (!el) return;
    el.scrollIntoView?.({ block: "center" });
    el.classList.add("flash");
    timers.setTimeout(() => el.classList.remove("flash"), FLASH_MS);
  }

  /** A picture's tile as its state is: waiting, the picture, or (it cannot be shown) a file button with its link. */
  function fillPicture(b) {
    const { key, name, link } = b.dataset;
    const s = images.state(key);
    if (s.url) {
      const img = mk("img");
      img.alt = name;
      img.src = s.url;
      b.title = T().enlarge;
      b.replaceChildren(img);
    } else if (s.error) {
      const f = mk("button", "attachment", name || T().attachment);
      f.type = "button";
      if (link) f.dataset.url = link;
      else f.disabled = true;
      b.replaceWith(f);
    } else {
      b.setAttribute("aria-label", name);
      images.watch(b, key);
    }
  }

  function openViewer(tile) {
    const s = images.state(tile.dataset.key);
    if (!s.url) return;
    viewing = tile;
    const img = mk("img");
    img.alt = tile.dataset.name;
    img.src = s.url;
    $("viewer").replaceChildren(img);
    $("viewer").hidden = false;
    $("viewer").focus();
  }

  function closeViewer() {
    const tile = viewing;
    viewing = null;
    $("viewer").hidden = true;
    $("viewer").replaceChildren();
    if (tile?.isConnected) tile.focus();
  }

  /** What can be done with a message, shown on hover and while something in it has the focus. */
  function actionsEl(m, canReply, canQuote) {
    const t = T();
    const bar = mk("div", "acts");
    const add = (cls, text, label) => {
      const b = mk("button", cls, text);
      b.type = "button";
      b.title = label;
      b.setAttribute("aria-label", label);
      bar.append(b);
      return b;
    };
    for (const e of QUICK) add("act", e, t.react(e)).dataset.emoji = e;
    add("act more", "＋", t.moreEmoji);
    if (canReply) {
      const b = add("act reply", null, t.reply);
      b.append(mk("span", "sr", t.reply));
      b.dataset.thread = m.thread;
    }
    if (canQuote) {
      const b = add("act do-quote", null, t.quote);
      b.append(mk("span", "sr", t.quote));
    }
    return bar;
  }

  /** What stands under a message's text: its reactions. The message's own node stays. */
  function updateExtras(box, m) {
    const list = overlay(m.reactions, new Map([...(reacting.get(m.id)?.values() ?? [])].map((c) => [c.emoji, c.on])));
    reconcile(box.querySelector(".extras"), !list.length ? [] : [{ key: "reactions", make: () => mk("div", "reactions"),
      update: (row) => reconcile(row, list.map((x) => ({ key: `r:${bare(x.emoji ?? x.label)}`, make: () => mk("button", "chip-react"), update: (b) => updateChip(b, x) }))) }]);
  }

  function updateChip(b, x) {
    b.type = "button";
    b.disabled = !x.emoji;
    if (x.emoji) b.dataset.emoji = x.emoji;
    b.classList.toggle("mine", !!x.mine);
    b.setAttribute("aria-pressed", String(!!x.mine));
    b.replaceChildren(mk("span", "emoji", str(x.label)), mk("span", "n", String(x.count)));
  }

  /** What a message's node is drawn from: while it is the same the node stays. */
  const sigOf = (m, cont, canReply, canQuote) => JSON.stringify([lang, cont, canReply, canQuote, m.quote && quoted(m.quote), m.sender, m.user, m.initials, m.at, m.text, m.formattedText, m.mentions, m.attachments, m.images]);
  const messageItem = (m, cont, canReply, canQuote) => ({ key: `m:${str(m.id)}`, sig: sigOf(m, cont, canReply, canQuote), make: () => messageEl(m, cont, canReply, canQuote),
    update: (box) => updateExtras(box, m) });
  const withCont = (list, canQuote) => list.map((m, i) => messageItem(m, continues(list[i - 1], m), false, canQuote));

  /** The timeline: a row (li) per first message, with its thread folded under it; kept over refreshes. */
  function renderTimeline() {
    const st = current ? threadState(current.id) : null;
    const rows = current ? threads(current.messages, st.extra) : [];
    let prev = null;
    reconcile($("msgs"), rows.map((r) => {
      const cont = !!r.root && continues(prev, r.root);
      prev = r.replies.length ? null : r.root; // after a thread a new group starts
      return { key: r.key, make: () => mk("li", "item"), update: (li) => updateRow(li, r, cont, st) };
    }));
    for (const r of rows) {
      if (!r.partial || st.asked.has(r.thread)) continue; // also with an answer from an earlier showing: it may be old
      st.asked.add(r.thread);
      toMod({ type: "thread", conv: current.id, thread: r.thread });
    }
  }

  function updateRow(li, r, cont, st) {
    const canReply = !!r.thread && !!current.canThread;
    const open = !!r.thread && st.open.has(r.thread);
    const items = [];
    if (r.root) items.push(messageItem(r.root, cont, canReply, true));
    if (r.replies.length) items.push({ key: "row", make: () => threadRowEl(r.thread), update: (b) => updateThreadRow(b, r, st, open) });
    if (open && r.replies.length) items.push({ key: "replies", make: () => mk("div", "replies"), update: (box) => reconcile(box, withCont(r.replies, canReply)) });
    if (open && canReply) items.push({ key: "box", make: () => threadBoxEl(r.thread, st), update: (box) => updateThreadBox(box, r.thread, st) });
    reconcile(li, items);
    li.classList.toggle("fresh", (st.fresh.get(r.thread)?.size ?? 0) > 0);
  }

  function threadRowEl(thread) {
    const b = mk("button", "thread-row");
    b.type = "button";
    b.dataset.thread = thread;
    b.append(mk("span", "caret"), mk("span", "faces"), mk("span", "count"), mk("span", "new"), mk("span", "at"));
    return b;
  }

  /** The folded thread: up to three faces, how many replies, how many new, the latest one's time. */
  function updateThreadRow(b, r, st, open) {
    const t = T();
    const part = (cls) => b.querySelector(`:scope > .${cls}`);
    const people = new Map(r.replies.map((m) => [m.user || m.sender, m]));
    part("faces").replaceChildren(...[...people.values()].slice(0, 3).map((m) => avatarEl({ user: m.user, id: m.sender, initials: m.initials })));
    part("count").textContent = t.replies(r.replies.length);
    const fresh = st.fresh.get(r.thread)?.size ?? 0;
    part("new").textContent = fresh ? t.fresh(fresh) : "";
    part("new").hidden = !fresh;
    part("at").textContent = clock(r.replies.at(-1).at);
    b.setAttribute("aria-expanded", String(open));
  }

  function threadBoxEl(thread, st) {
    const box = mk("div", "thread-box");
    const text = mk("textarea", "thread-text");
    text.rows = 1;
    text.dataset.thread = thread;
    text.value = st.drafts.get(thread) ?? "";
    const go = mk("button", "btn primary thread-send");
    go.type = "button";
    const row = mk("div", "row");
    row.append(text, go);
    box.append(mk("div", "adds"), row, mk("p", "note"));
    return box;
  }

  function updateThreadBox(box, thread, st) {
    box.querySelector(".thread-text").setAttribute("placeholder", T().composeThread);
    box.querySelector(".thread-text").setAttribute("aria-label", T().composeThread);
    box.querySelector(".thread-send").textContent = T().send;
    drawNote(box.querySelector(".note"), st.notes.get(thread));
    drawAdds(box.querySelector(".adds"), adds.get(sendKey(current.id, thread)));
  }

  /** The thread's field on the page, or undefined. */
  const threadField = (thread) => [...$("msgs").querySelectorAll(".thread-text")].find((el) => el.dataset.thread === thread);

  function setThread(thread, open, { focus = false } = {}) {
    const st = threadState(current.id);
    if (open) { st.open.add(thread); st.fresh.delete(thread); } else st.open.delete(thread);
    renderChat({ scroll: "hold" });
    if (open && focus) threadField(thread)?.focus();
  }

  /** The first row with new replies that is out of view, or undefined. */
  function hiddenFresh() {
    const box = $("scroll").getBoundingClientRect();
    return [...$("msgs").children].find((li) => {
      if (!li.classList.contains("fresh")) return false;
      const r = li.getBoundingClientRect();
      return r.bottom <= box.top || r.top >= box.bottom;
    });
  }
  const renderNewReplies = () => { $("newReplies").hidden = !hiddenFresh(); };

  /**
   * Draws (fn) and keeps the view: the newest in view stays in view, a person reading further up keeps what they read in
   * place when something above it grows. "bottom": to the newest; "prepend": older messages go in above; "hold": the
   * scroll position as it was (something under the pointer opened or closed).
   */
  function holdPlace(fn, scroll = "keep") {
    const box = $("scroll");
    const top = box.scrollTop;
    const fromBottom = box.scrollHeight - top;
    const edge = box.getBoundingClientRect().top;
    const anchor = [...$("msgs").children].find((li) => li.getBoundingClientRect().bottom > edge);
    const anchorAt = anchor?.getBoundingClientRect().top;
    if (scroll === "bottom") stick = true;
    fn();
    if (scroll === "prepend") box.scrollTop = box.scrollHeight - fromBottom;
    else if (stick && scroll !== "hold") box.scrollTop = box.scrollHeight;
    else {
      box.scrollTop = top;
      if (scroll === "keep" && anchor?.isConnected) box.scrollTop += anchor.getBoundingClientRect().top - anchorAt;
      if (scroll === "hold") stick = atBottom(); // what opened may have put the bottom far below, without a scroll
    }
    renderNewReplies();
  }

  /** Whether the newest is in view; as it was while the face is not drawn. */
  function atBottom() {
    const box = $("scroll");
    return box.clientHeight > 0 ? box.scrollHeight - box.scrollTop - box.clientHeight < 40 : stick;
  }

  function renderChat({ scroll = "keep" } = {}) {
    holdPlace(drawChat, scroll);
  }

  function drawChat() {
    const t = T();
    $("convName").textContent = current ? nameOf(current.id, current.name) : "";
    renderMute();
    const msgs = current?.messages ?? [];
    renderTimeline();
    $("earlier").hidden = !current?.hasEarlier;
    $("earlier").disabled = !!current?.earlierAsked;
    $("earlier").textContent = current?.earlierAsked ? t.loadingEarlier : t.earlier;
    let line = "";
    if (!current) line = t.pick(/Mac/i.test(win.navigator?.platform ?? "") ? "Cmd" : "Alt");
    else if (current.error) line = t.convError(current.error);
    else if (current.loading) line = t.loading;
    else if (!msgs.length) line = t.empty;
    $("convNote").hidden = !line;
    $("convNote").classList.toggle("bad", !!current?.error);
    $("convNote").textContent = line;
    $("composer").hidden = !current || !!current.error;
    renderNote();
  }

  // ---- the list from the keyboard ----------------------------------------------------------------------------------

  /** The section's rows that have the focus (themselves, or a row in them), or null. */
  const focusedRows = () => doc.activeElement?.closest?.("#convs ul") ?? null;
  const visibleIds = (within = $("convs")) => [...within.querySelectorAll("li")].filter((li) => !li.hidden).map((li) => li.firstChild.dataset.id);

  /** The highlight drawn on its row (and that row scrolled into view), or on none. */
  function drawHl({ scroll = false } = {}) {
    for (const b of $("convs").querySelectorAll(".conv")) {
      const on = b.dataset.id === hl && !b.parentElement.hidden;
      b.classList.toggle("hl", on);
      b.setAttribute("aria-selected", String(on));
      if (on && scroll) b.scrollIntoView?.({ block: "nearest" });
    }
    const ul = focusedRows();
    if (!ul) return;
    const row = ul.querySelector(".conv.hl");
    if (row) {
      ul.setAttribute("aria-activedescendant", row.id);
      lastRow.set(ul.parentElement.dataset.section, hl);
    } else ul.removeAttribute("aria-activedescendant");
  }

  /** After the rows changed: the highlight stays on its conversation while visible, else on the first visible row
   *  (when there was one, or a search is typed), else none. */
  function keepHl({ orFirst = hl !== null } = {}) {
    const ids = visibleIds(focusedRows() ?? undefined);
    if (hl !== null && ids.includes(hl)) return;
    hl = orFirst ? (ids[0] ?? null) : null;
    drawHl({ scroll: true });
  }

  function moveHl(by, within) {
    const ids = visibleIds(within);
    if (!ids.length) return;
    const at = ids.indexOf(hl);
    hl = ids[at < 0 ? 0 : Math.max(0, Math.min(ids.length - 1, at + by))];
    drawHl({ scroll: true });
  }

  /** How far Page Up / Down goes: the rows in view less one, which stays in view. */
  function pageOf(ul) {
    const h = ul.querySelector("li:not([hidden]) .conv")?.offsetHeight;
    return h ? Math.max(1, Math.floor(ul.clientHeight / h) - 1) : 1;
  }

  /** Tab on the list face: the next stop of search, heading, rows, heading, rows, round again. */
  function tabList(from, back) {
    const stops = [$("search")];
    for (const box of $("convs").children) {
      if (box.hidden) continue;
      const [head, rows] = box.children;
      stops.push(head);
      if (!rows.hidden) stops.push(rows);
    }
    const at = stops.findIndex((x) => x.contains(from));
    if (at < 0) return false;
    stops[(at + (back ? -1 : 1) + stops.length) % stops.length].focus();
    return true;
  }

  /** The list face showing and the page holding the focus: the search box takes it. */
  function focusSearch() {
    if (face === "list" && !$("list").hidden && doc.hasFocus()) $("search").focus();
  }

  /** The chat face showing with a composer and the page holding the focus: the composer takes it (a conversation
   *  opened from the keyboard can be typed into at once). */
  function focusComposer() {
    if (face === "chat" && !$("chat").hidden && !$("composer").hidden && doc.hasFocus()) $("text").focus();
  }

  // ---- the office's keys -----------------------------------------------------------------------------------------

  /** Cmd+← / Cmd+→ in a text field whose caret is not at that end of the whole text: the caret goes there. With
   *  shift (Shift+Cmd+← / →) the selection is extended to that end instead; only a caret collapsed at that end lets go
   *  (as in the office's own fields): a selection already reaching it keeps the key and changes nothing. */
  function caretToEnd(key, shift = false) {
    const el = doc.activeElement;
    if (el !== $("text") && el !== $("search") && !el?.classList.contains("thread-text")) return false;
    const to = key === "ArrowLeft" ? 0 : el.value.length;
    if (shift) {
      if (el.selectionStart === to && el.selectionEnd === to) return false;
      if (to ? el.selectionEnd === to : el.selectionStart === to) return true;
      if (to) el.setSelectionRange(el.selectionStart, to, "forward"); else el.setSelectionRange(0, el.selectionEnd, "backward");
      if (el.tagName === "TEXTAREA") el.scrollTop = to ? el.scrollHeight : 0;
      return true;
    }
    if (el.selectionStart === to && el.selectionEnd === to) return false;
    el.setSelectionRange(to, to);
    if (el.tagName === "TEXTAREA") el.scrollTop = to ? el.scrollHeight : 0;
    return true;
  }

  /** Esc: the emoji picker or the large picture closes, else the quote over the field with the focus goes, else the thread whose field has the focus folds, else the search goes; nothing to undo lets the office fold. */
  function escape() {
    if (picker) {
      closePicker();
      return true;
    }
    if (viewing) {
      closeViewer();
      return true;
    }
    const field = doc.activeElement;
    const thread = field?.classList.contains("thread-text") ? field.dataset.thread : null;
    if ((thread || field === $("text")) && current && adds.get(sendKey(current.id, thread))?.quote) {
      setQuote(thread, null);
      return true;
    }
    if (thread) {
      setThread(field.dataset.thread, false);
      focusComposer();
      return true;
    }
    if (face === "list" && $("search").value) {
      $("search").value = "";
      renderList();
      keepHl();
      return true;
    }
    return false;
  }

  function onKey(d) {
    const handled = d.key === "ArrowLeft" || d.key === "ArrowRight" ? caretToEnd(d.key, d.shift === true)
      : d.key === "Escape" ? escape() : false;
    office.postMessage({ type: "shinazabu-key", seq: d.seq, handled }, "*");
  }

  /** The office turned to the chat face from the list (Cmd+↓, the header button): the highlighted conversation, or
   *  the last one shown said again. A turn the page asked for shows what the page chose already. */
  function listToChat(asked) {
    const id = hl !== null && visibleIds().includes(hl) ? hl : null;
    hl = null;
    if (asked) return;
    if (id !== null) {
      if (current?.id !== id) open(id);
      renderList();
      renderChat({ scroll: "bottom" });
      toMod({ type: "show", conv: id });
    } else {
      renderList();
      tellShown();
    }
  }

  function drawNote(n, what) {
    n.className = "note";
    n.classList.toggle("bad", ["error", "reaction", "refused"].includes(what?.kind));
    n.textContent = what?.kind === "sending" ? T().sending : what?.kind === "error" ? T().notSent(what.code)
      : what?.kind === "reaction" ? T().notReacted(what.code) : what?.kind === "refused" ? T().refused[what.code]
      : what?.kind === "misplaced" ? T().misplaced : "";
  }
  /** Over a field: the message quoted and the pictures attached, each with a button that takes it away. */
  function drawAdds(el, x) {
    const t = T();
    const off = (what) => {
      const b = mk("button", "remove", "×");
      b.type = "button";
      b.dataset.what = what;
      b.title = t.remove;
      b.setAttribute("aria-label", t.remove);
      return b;
    };
    const items = [];
    if (x?.quote) {
      const q = mk("div", "quote");
      q.append(mk("span", "who", str(x.quote.sender) || t.unknown), mk("span", "what", line(x.quote) || t.picture), off("quote"));
      items.push(q);
    }
    (x?.files ?? []).forEach((f, i) => {
      const box = mk("div", "add-pic");
      const img = mk("img");
      img.alt = f.file.name;
      img.src = f.url;
      box.append(img, off(String(i)));
      items.push(box);
    });
    el.replaceChildren(...items);
  }

  function renderNote() {
    drawNote($("sendNote"), note);
    drawAdds($("composer").querySelector(".adds"), current && adds.get(sendKey(current.id, null)));
  }

  /** Draws what is around the composer, or with a thread around that thread's field. */
  function renderField(thread) {
    if (!thread) return renderNote();
    const box = threadField(thread)?.closest(".thread-box");
    if (box) updateThreadBox(box, thread, threadState(current.id));
  }

  function addsOf(thread) {
    const key = sendKey(current.id, thread);
    if (!adds.has(key)) adds.set(key, { quote: null, files: [] });
    return adds.get(key);
  }

  function setQuote(thread, m) {
    addsOf(thread).quote = m;
    renderField(thread);
    (thread ? threadField(thread) : $("text"))?.focus();
  }

  /** Attaches dropped or pasted files to a field: pictures; the rest is refused with a note. */
  function attach(thread, files) {
    if (!current || current.error) return;
    const x = addsOf(thread);
    let refused = null;
    for (const file of files) {
      if (!FILE_TYPES.has(file.type)) refused = "type";
      else if (file.size > FILE_MAX) refused = "size";
      else if (x.files.length >= FILES_MAX) refused = "many";
      else x.files.push({ file, url: win.URL.createObjectURL(file) });
    }
    const what = refused ? { kind: "refused", code: refused } : null;
    if (!thread) note = what;
    else if (what) threadState(current.id).notes.set(thread, what);
    else threadState(current.id).notes.delete(thread);
    renderField(thread);
    (thread ? threadField(thread) : $("text"))?.focus();
  }

  function removeAdd(thread, what) {
    const x = addsOf(thread);
    if (what === "quote") x.quote = null;
    else dropUrls(x.files.splice(Number(what), 1));
    renderField(thread);
    (thread ? threadField(thread) : $("text"))?.focus();
  }
  const dropUrls = (files) => { for (const f of files) win.URL.revokeObjectURL(f.url); };

  function renderAll() {
    renderLabels();
    renderStatus();
    renderList();
    renderChat();
  }

  // ---- actions ---------------------------------------------------------------------------------------------------

  /** Show a conversation on the chat face: tell the process which, then ask the office for the face. */
  function pick(id) {
    if (current?.id !== id) open(id);
    renderList();
    renderChat({ scroll: "bottom" });
    toMod({ type: "show", conv: id });
    askFace("chat");
  }

  /** A new conversation on the chat face, until its messages come. */
  function open(id) {
    const box = $("text");
    if (picker) closePicker({ refocus: false });
    if (viewing) closeViewer();
    images.clear();
    if (current && current.id !== id && (box.value.trim() || note?.kind === "error")) {
      drafts.set(current.id, { text: box.value, error: note?.kind === "error" ? note.code : null });
    }
    current = { id, name: null, messages: [], hasEarlier: false, canThread: false, error: null, loading: true, earlierAsked: false };
    threadState(id).asked.clear();
    const d = drafts.get(id);
    drafts.delete(id);
    box.value = d?.text ?? "";
    note = d?.error ? { kind: "error", code: d.error } : null;
  }

  /** Sends a field's text: the composer's, or with a thread that thread's field's, as a reply in it. */
  function send(thread = null) {
    const box = thread ? threadField(thread) : $("text");
    const text = box?.value ?? "";
    if (!current || current.error) return;
    const conv = current.id;
    const key = sendKey(conv, thread);
    const { quote = null, files = [] } = adds.get(key) ?? {};
    if (!text.trim() && !files.length) return;
    adds.delete(key);
    const p = { text, quote, files, timer: null };
    p.timer = timers.setTimeout(() => {
      if (settle(key, p)) notSent(conv, thread, "timeout", p);
    }, files.length ? FILES_WAIT_MS : SEND_WAIT_MS);
    pending.set(key, [...(pending.get(key) ?? []), p]);
    const m = { type: "send", conv, text, ...(thread ? { thread } : {}), ...(quote ? { quote: { id: quote.id, time: quote.updated ?? quote.time } } : {}) };
    if (files.length) {
      p.ref = `s${++refs}`;
      sendFiles(key, p, m).catch(() => { if (settle(key, p)) notSent(conv, thread, "unreadable", p); });
    } else toMod(m);
    box.value = "";
    if (thread) {
      const st = threadState(conv);
      st.drafts.delete(thread);
      st.notes.set(thread, { kind: "sending" });
      updateThreadBox(box.closest(".thread-box"), thread, st);
    } else {
      note = { kind: "sending" };
      renderNote();
    }
  }

  /** Gives the process a send's pictures in parts, then the message (m); stops when the send is given up meanwhile. */
  async function sendFiles(key, p, m) {
    const waits = () => pending.get(key)?.includes(p);
    const ids = p.files.map((f, i) => `${p.ref}-${i}`);
    for (const [i, { file }] of p.files.entries()) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const parts = Math.max(1, Math.ceil(bytes.length / PART));
      for (let part = 0; part < parts; part++) {
        if (!waits()) return;
        toMod({ type: "upload", id: ids[i], conv: m.conv, name: file.name, mime: file.type, part, parts,
          data: base64(bytes.subarray(part * PART, (part + 1) * PART)) });
        const last = part + 1 === parts;
        if (!last && (part + 1) % PARTS_AHEAD) continue;
        await new Promise((done) => { p.wait = { id: ids[i], next: part + 1, done }; });
        if (!last) await new Promise((done) => { timers.setTimeout(done, PARTS_PAUSE_MS); });
      }
    }
    if (waits()) toMod({ ...m, ref: p.ref, files: ids });
  }

  function base64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return win.btoa(s);
  }

  /** The process has a picture's parts so far, or will not take it: then the send is given back. */
  function onUploaded(m) {
    for (const [key, list] of pending) {
      const p = list.find((x) => x.wait?.id === m.id);
      if (!p) continue;
      if (!m.error) {
        if (m.next >= p.wait.next) p.wait.done();
        return;
      }
      const [conv, thread] = key.split("\n");
      if (settle(key, p)) notSent(conv, thread || null, str(m.error), p);
      return;
    }
  }

  /** Takes a send off the waiting list; false when it is not on it any more. */
  function settle(key, p) {
    const list = pending.get(key) ?? [];
    if (!list.includes(p)) return false;
    timers.clearTimeout(p.timer);
    list.splice(list.indexOf(p), 1);
    if (!list.length) pending.delete(key);
    return true;
  }

  /** A send (p) that did not go: its text, quote and pictures back in its field, or its draft, with the code. */
  function notSent(conv, thread, code, p) {
    const back = p.text;
    const x = adds.get(sendKey(conv, thread));
    if (p.quote || p.files.length) adds.set(sendKey(conv, thread), { quote: x?.quote ?? p.quote, files: [...p.files, ...(x?.files ?? [])] });
    const join = (now) => (now ? (back ? `${back}\n${now}` : now) : back);
    if (thread) {
      const st = threadState(conv);
      const box = current?.id === conv ? threadField(thread) : null;
      const text = join(box ? box.value : st.drafts.get(thread));
      st.drafts.set(thread, text);
      st.notes.set(thread, { kind: "error", code });
      st.open.add(thread); // the text is seen again, also when the thread was folded meanwhile
      if (box) box.value = text;
      if (current?.id === conv) setThread(thread, true);
      return;
    }
    if (current?.id !== conv) {
      drafts.set(conv, { text: join(drafts.get(conv)?.text), error: code });
      return;
    }
    note = { kind: "error", code };
    if (back) $("text").value = join($("text").value);
    renderNote();
  }

  /** A message on the chat face, by id: of the timeline or of a thread read by name. */
  function messagesWith(id) {
    if (!current) return [];
    return [current.messages, ...threadState(current.id).extra.values()].flat().filter((m) => m.id === id);
  }

  /** The person's reaction to a message, put on or taken off (on: undefined turns it round). Shown at once. */
  function react(id, emoji, on) {
    const m = messagesWith(id)[0];
    if (!m || !emoji) return;
    if (!reacting.has(id)) reacting.set(id, new Map());
    const mine = reacting.get(id);
    const key = bare(emoji);
    const was = mine.get(key);
    const now = was ? was.on : !!m.reactions?.some((x) => x.emoji && bare(x.emoji) === key && x.mine);
    const want = on ?? !now;
    if (note?.kind === "reaction") note = null;
    if (was) was.on = want; // one is on its way: its answer sends the next, if still needed
    else if (want !== now) {
      const c = { emoji, on: want, sent: null, timer: null };
      mine.set(key, c);
      sendReaction(current.id, id, c);
    }
    renderChat();
  }

  function sendReaction(conv, id, c) {
    c.sent = c.on;
    c.timer = timers.setTimeout(() => reacted({ conv, id, emoji: c.emoji, on: c.sent, ok: false, error: "timeout" }), SEND_WAIT_MS);
    toMod({ type: "react", conv, id, emoji: c.emoji, on: c.on });
  }

  /** The answer to a react: done (the message has it from now on), or undone with a note. */
  function reacted(m) {
    const mine = reacting.get(m.id);
    const c = mine?.get(bare(m.emoji));
    if (!c || c.sent !== m.on) return;
    timers.clearTimeout(c.timer);
    if (m.ok) for (const x of messagesWith(m.id)) x.reactions = overlay(x.reactions, new Map([[c.emoji, c.sent]]));
    if (m.ok && c.on !== c.sent) sendReaction(m.conv, m.id, c);
    else mine.delete(bare(m.emoji));
    if (!mine.size) reacting.delete(m.id);
    if (current?.id !== m.conv) return;
    if (!m.ok) note = { kind: "reaction", code: str(m.error) || "unknown" };
    renderChat();
  }

  // ---- the emoji picker --------------------------------------------------------------------------------------------

  async function openPicker(id, from) {
    if (picker?.from === from) return closePicker();
    picker = { id, from };
    const box = $("picker");
    box.hidden = false;
    $("pickerSearch").value = "";
    placePicker(from);
    $("pickerSearch").focus();
    emojis ??= (await import("./emoji.js")).EMOJI;
    if (picker) drawPicker();
  }

  /** Below the button, or above it when there is more room; inside the page's edges. */
  function placePicker(from) {
    const box = $("picker");
    const b = from.getBoundingClientRect();
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    const below = b.bottom + h + 12 <= win.innerHeight;
    box.style.left = `${Math.max(8, Math.min(b.right - w, win.innerWidth - w - 8))}px`;
    box.style.top = `${Math.max(8, below ? b.bottom + 4 : b.top - h - 4)}px`;
  }

  function drawPicker() {
    const q = $("pickerSearch").value.trim().toLowerCase();
    const first = [];
    const rest = [];
    for (const [e, en, zh] of emojis) {
      if (!q || en.startsWith(q) || zh.startsWith(q)) first.push(e);
      else if (en.includes(q) || zh.includes(q)) rest.push(e);
    }
    $("pickerGrid").replaceChildren(...[...first, ...rest].map((e) => {
      const b = mk("button", null, e);
      b.type = "button";
      b.dataset.emoji = e;
      return b;
    }));
    $("pickerGrid").scrollTop = 0;
  }

  function closePicker({ refocus = true } = {}) {
    const from = picker?.from;
    picker = null;
    $("picker").hidden = true;
    if (refocus && from?.isConnected) from.focus();
  }

  function pickEmoji(emoji) {
    const id = picker?.id;
    if (!id || !emoji) return;
    closePicker();
    react(id, emoji, true);
  }

  /** No session any more (signed out, no or a bad client file): nothing of the old one stays on the page. */
  function forget() {
    convs = [];
    gotList = false;
    current = null;
    hl = null;
    note = null;
    avatars.clear();
    lastRow.clear();
    threadStates.clear();
    for (const x of [...adds.values(), ...[...pending.values()].flat()]) dropUrls(x.files);
    adds.clear();
    for (const mine of reacting.values()) for (const c of mine.values()) timers.clearTimeout(c.timer);
    reacting.clear();
    if (viewing) closeViewer();
    images.clear();
    if (picker) closePicker({ refocus: false });
    drafts.clear();
    for (const list of pending.values()) for (const p of list) timers.clearTimeout(p.timer);
    pending.clear();
    $("text").value = "";
    renderList();
    renderChat({ scroll: "bottom" });
  }

  /** The page is the truth for what is shown: the process hears it after ready and whenever it asks. */
  function tellShown() {
    if (current) toMod({ type: "show", conv: current.id });
  }

  // ---- from the process ------------------------------------------------------------------------------------------

  const messagesOf = (m) => (Array.isArray(m.messages) ? m.messages.filter((x) => x && typeof x === "object") : []);

  /** Replies that came unread in a folded thread are new until it is opened, also once Google has them as read. */
  function markFresh(conv, messages) {
    const st = threadState(conv);
    for (const x of messages) {
      if (!x.unread || !x.inThread || !x.thread || st.open.has(x.thread)) continue;
      if (!st.fresh.has(x.thread)) st.fresh.set(x.thread, new Set());
      st.fresh.get(x.thread).add(x.id);
    }
  }

  function onThread(m) {
    if (current?.id !== m.conv || typeof m.thread !== "string" || m.error) return;
    threadState(m.conv).extra.set(m.thread, messagesOf(m));
    markFresh(m.conv, messagesOf(m));
    renderChat();
  }

  function onConv(m) {
    if (typeof m.id !== "string") return;
    const messages = messagesOf(m);
    if (m.prepend) {
      if (current?.id !== m.id) return;
      // a failed "Load earlier" (error, no messages, hasEarlier true): the button is offered again
      const have = new Set(current.messages.map((x) => x.id));
      current.messages = [...messages.filter((x) => !have.has(x.id)), ...current.messages];
      current.hasEarlier = !!m.hasEarlier;
      current.earlierAsked = false;
      markFresh(m.id, messages);
      renderChat({ scroll: "prepend" });
      return;
    }
    const fresh = current?.id !== m.id;
    if (fresh) open(m.id);
    // A refresh of the conversation shown: the latest page replaces the newest messages; what "Load earlier" brought
    // (older than the page's oldest) stays above it, so the person reading further up keeps it.
    let kept = [];
    if (!fresh && messages.length && !m.error) {
      const ids = new Set(messages.map((x) => x.id));
      const oldest = Math.min(...messages.map((x) => (typeof x.at === "number" ? x.at : Infinity)));
      kept = current.messages.filter((x) => !ids.has(x.id) && typeof x.at === "number" && x.at < oldest);
    }
    Object.assign(current, { name: m.name ?? null, messages: [...kept, ...messages],
      canThread: m.canThread === true,
      hasEarlier: kept.length ? current.hasEarlier : !!m.hasEarlier, error: m.error ? String(m.error) : null,
      loading: false, earlierAsked: false });
    markFresh(m.id, messages);
    if (askAgain) images.again();
    askAgain = false;
    renderList();
    renderChat({ scroll: fresh ? "bottom" : "keep" });
    if (fresh && face !== "chat") askFace("chat"); // a conversation the process shows (an inbox entry): on the chat face
  }

  function onSent(m) {
    if (typeof m.conv !== "string") return;
    const thread = typeof m.thread === "string" ? m.thread : null;
    const key = sendKey(m.conv, thread);
    const p = pending.get(key)?.find((x) => x.ref === m.ref);
    if (!p) return; // no send waits for it: given back already (timed out), or from before this page
    settle(key, p);
    if (!m.ok) return notSent(m.conv, thread, str(m.error) || "unknown", p);
    dropUrls(p.files);
    if (m.misplaced && current?.id === m.conv) {
      note = { kind: "misplaced" };
      renderNote();
    }
    if (pending.has(key)) return; // another send still on its way: "Sending…" stays
    if (thread) {
      const st = threadState(m.conv);
      st.notes.delete(thread);
      const box = current?.id === m.conv ? threadField(thread) : null;
      if (box) updateThreadBox(box.closest(".thread-box"), thread, st);
    } else if (current?.id === m.conv) {
      note = null;
      renderNote();
    } else {
      // a conversation no longer shown: what waits for it there is no longer an error
      const d = drafts.get(m.conv);
      if (d) { d.error = null; if (!d.text.trim()) drafts.delete(m.conv); }
    }
  }

  function onMod(m) {
    switch (m?.type) {
      case "status":
        status = m;
        if (ENDED.has(m.status)) forget();
        else if (!SIGNED_IN.has(m.status)) gotList = false;
        renderStatus();
        renderList();
        break;
      case "list":
        if (!Array.isArray(m.convs)) return;
        gotList = true;
        convs = m.convs.filter((c) => c && typeof c.id === "string");
        for (const c of convs) if (typeof c.avatar === "string" && AVATAR.test(c.avatar)) avatars.set(c.user || c.id, c.avatar);
        renderList();
        keepHl();
        renderMute();
        if (current && current.name == null) $("convName").textContent = nameOf(current.id, null);
        break;
      case "conv": onConv(m); break;
      case "thread": onThread(m); break;
      case "sent": onSent(m); break;
      case "uploaded": onUploaded(m); break;
      case "reacted": reacted(m); break;
      case "reactions":
        if (current?.id !== m.conv || !Array.isArray(m.reactions)) return;
        for (const x of messagesWith(m.id)) x.reactions = m.reactions;
        renderChat();
        break;
      case "image": images.onPart(m); break;
      case "opened": askAgain = true; tellShown(); break; // the process was opened again (a reconnect, a restart): say what is shown
      case "avatar":
        if (typeof m.user === "string" && typeof m.dataUrl === "string" && AVATAR.test(m.dataUrl)) {
          avatars.set(m.user, m.dataUrl);
          for (const el of [...doc.querySelectorAll(".avatar")]) if (el.dataset.who === m.user) el.replaceWith(avatarEl({ user: m.user }));
        }
        break;
      default: break;
    }
  }

  // ---- wiring ----------------------------------------------------------------------------------------------------

  win.addEventListener("message", (e) => {
    const d = e.data;
    if (e.source !== office || !d || typeof d !== "object") return;
    if (d.type === "shinazabu-open") {
      lang = String(d.lang ?? "").startsWith("zh") ? "zh" : "en";
      doc.documentElement.classList.toggle("dark", d.theme === "dark");
      if (typeof d.face === "string") face = d.face;
      const entry = typeof d.entryId === "string" ? d.entryId : null;
      if (entry && current?.id !== entry) open(entry);
      renderAll();
      toMod({ type: "ready" }); // the process sends everything again
      tellShown();
      askFace(entry ? "chat" : "list");
      focusSearch();
    } else if (d.type === "shinazabu-face") {
      if (typeof d.face !== "string") return;
      const was = face;
      const asked = chatAsked;
      chatAsked = false;
      face = d.face;
      if (face !== "chat") {
        if (picker) closePicker({ refocus: false });
        if (viewing) closeViewer();
      }
      renderStatus();
      if (face !== "list") renderChat();
      if (was === "list" && face === "chat") listToChat(asked);
      focusSearch();
      focusComposer();
    } else if (d.type === "shinazabu-key") {
      onKey(d);
    } else if (d.type === "shinazabu") {
      onMod(d.msg);
    }
  });

  $("scroll").addEventListener("scroll", () => {
    stick = atBottom();
    renderNewReplies();
  });
  $("signIn").addEventListener("click", () => toMod({ type: "signIn" }));
  $("signOut").addEventListener("click", () => toMod({ type: "signOut" }));
  $("search").addEventListener("input", () => {
    renderList();
    keepHl({ orFirst: hl !== null || !!$("search").value.trim() });
  });
  // The keys of the list face (see the top): the highlight moves, not the scroll; Enter opens the highlighted row. On a
  // heading Enter and Space are its own (they fold it), and the arrows do nothing.
  $("list").addEventListener("keydown", (e) => {
    if (e.target !== $("search") && !$("convs").contains(e.target)) return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.keyCode === 229) return;
    if (e.key === "Tab") {
      if (tabList(e.target, e.shiftKey)) e.preventDefault();
      return;
    }
    if (e.shiftKey || e.target.closest(".section-head")) return;
    const ul = e.target.closest("#convs ul");
    const by = { ArrowDown: 1, ArrowUp: -1, ...(ul ? { PageDown: pageOf(ul), PageUp: -pageOf(ul) } : {}) }[e.key];
    if (by) {
      e.preventDefault();
      moveHl(by, ul ?? undefined);
    } else if (e.key === "Enter" && hl !== null && visibleIds().includes(hl)) {
      e.preventDefault();
      pick(hl);
    }
  });
  // The focus coming to a section's rows highlights the row it was on last, else the conversation shown, else the first;
  // on a heading, and back in an empty search box, no row is highlighted.
  $("list").addEventListener("focusin", (e) => {
    if (e.target.matches("#convs ul")) {
      const ids = visibleIds(e.target);
      if (!ids.includes(hl)) hl = [lastRow.get(e.target.parentElement.dataset.section), current?.id].find((id) => ids.includes(id)) ?? ids[0] ?? null;
    } else if (e.target.matches(".section-head") || (e.target === $("search") && !e.target.value.trim() && $("convs").contains(e.relatedTarget))) {
      hl = null;
    } else return;
    drawHl({ scroll: true });
  });
  // The page gaining the focus from a mouse press (text to select, a link, a row): the press decides where the focus
  // goes. Only a focus without one (keys from the office, the window coming back) puts it in the search box / composer.
  let pressedAt = -Infinity;
  doc.addEventListener("pointerdown", () => { pressedAt = Date.now(); }, true);
  win.addEventListener("focus", (e) => {
    if (e.target !== win || Date.now() - pressedAt < PRESS_MS) return;
    // a field has it already (a thread's, the picker's), or the list's sections
    if (/^(?:INPUT|TEXTAREA)$/.test(doc.activeElement?.tagName ?? "") || (face === "list" && $("convs").contains(doc.activeElement))) return;
    focusSearch();
    focusComposer();
  });
  // A click that left the focus on nothing (blank space, message text without a selection): the search box / composer
  // takes it, so typing and ↑ / ↓ work at once. A click on a field, a row or a button keeps its own focus; a drag
  // that selected text keeps the selection.
  doc.addEventListener("click", () => {
    const at = doc.activeElement;
    if (at && at !== doc.body && at !== doc.documentElement) return;
    if (!(win.getSelection()?.isCollapsed ?? true)) return;
    focusSearch();
    focusComposer();
  });
  $("back").addEventListener("click", () => askFace("list"));
  $("mute").addEventListener("click", () => {
    const c = current && listed(current.id);
    if (c) toMod({ type: "mute", conv: c.id, on: !c.muted });
  });
  $("earlier").addEventListener("click", () => {
    if (!current?.hasEarlier || current.earlierAsked) return;
    current.earlierAsked = true;
    renderChat();
    // the oldest shown's createTime: the process reads the 50 before it (no page tokens, so a refresh changes nothing)
    const oldest = current.messages[0];
    const before = typeof oldest?.time === "string" ? oldest.time
      : typeof oldest?.at === "number" && Number.isFinite(oldest.at) ? new Date(oldest.at).toISOString() : "";
    toMod({ type: "earlier", conv: current.id, before });
  });
  $("msgs").addEventListener("click", (e) => {
    const pic = e.target.closest?.(".pic");
    if (pic) return openViewer(pic);
    const link = e.target.closest?.("[data-url]");
    if (link) {
      e.preventDefault();
      const url = link.getAttribute("data-url");
      if (isHttps(url)) toMod({ type: "openLink", url });
      return;
    }
    const go = e.target.closest?.(".thread-send");
    if (go) return send(threadOfBox(go));
    const row = e.target.closest?.(".thread-row");
    if (row) return setThread(row.dataset.thread, row.getAttribute("aria-expanded") !== "true");
    const emoji = e.target.closest?.(".chip-react, .act[data-emoji]");
    if (emoji) return react(emoji.closest(".msg").dataset.id, emoji.dataset.emoji);
    const more = e.target.closest?.(".act.more");
    if (more) return openPicker(more.closest(".msg").dataset.id, more);
    const off = e.target.closest?.(".remove");
    if (off) return removeAdd(threadOfBox(off), off.dataset.what);
    const q = e.target.closest?.(".quote");
    if (q?.dataset.quote) return goTo(q.dataset.quote);
    const quote = e.target.closest?.(".do-quote");
    if (quote) {
      const m = messagesWith(quote.closest(".msg").dataset.id)[0];
      if (m) setQuote(m.inThread ? m.thread : null, m); // Chat quotes a reply only in its own thread
      return;
    }
    const reply = e.target.closest?.(".reply");
    if (reply) setThread(reply.dataset.thread, true, { focus: true });
  });
  const threadOfBox = (el) => el.closest(".thread-box").querySelector(".thread-text").dataset.thread;
  const sends = (e) => e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229;
  $("msgs").addEventListener("input", (e) => {
    if (e.target.classList?.contains("thread-text")) threadState(current.id).drafts.set(e.target.dataset.thread, e.target.value);
  });
  $("msgs").addEventListener("keydown", (e) => {
    if (!e.target.classList?.contains("thread-text") || !sends(e)) return;
    e.preventDefault();
    send(e.target.dataset.thread);
  });
  $("composer").addEventListener("click", (e) => {
    const off = e.target.closest?.(".remove");
    if (off) removeAdd(null, off.dataset.what);
  });
  // Files dragged in: to the open thread they are over, else to the composer. Dropped anywhere they never replace the page.
  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes("Files");
  const dropThread = (el) => el.closest?.(".thread-box, .replies")?.parentElement.querySelector(".thread-text")?.dataset.thread ?? null;
  const markDrop = (el) => {
    for (const x of doc.querySelectorAll(".drop")) if (x !== el) x.classList.remove("drop");
    el?.classList.add("drop");
  };
  doc.addEventListener("dragover", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    const ok = face === "chat" && !!current && !current.error;
    e.dataTransfer.dropEffect = ok ? "copy" : "none";
    const thread = ok ? dropThread(e.target) : null;
    markDrop(!ok ? null : thread ? threadField(thread).closest(".thread-box") : $("composer"));
  });
  doc.addEventListener("dragleave", (e) => { if (!e.relatedTarget) markDrop(null); });
  doc.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    markDrop(null);
    if (face === "chat") attach(dropThread(e.target), [...e.dataTransfer.files]);
  });
  doc.addEventListener("paste", (e) => {
    const thread = e.target.classList?.contains("thread-text") ? e.target.dataset.thread : null;
    const files = [...(e.clipboardData?.files ?? [])];
    if ((!thread && e.target !== $("text")) || !files.length || e.clipboardData.getData("text/plain")) return;
    e.preventDefault();
    attach(thread, files);
  });
  $("viewer").addEventListener("click", closeViewer);
  $("pickerSearch").addEventListener("input", () => { if (emojis) drawPicker(); });
  $("pickerSearch").addEventListener("keydown", (e) => {
    if (!sends(e)) return;
    e.preventDefault();
    pickEmoji($("pickerGrid").firstElementChild?.dataset.emoji);
  });
  $("pickerGrid").addEventListener("click", (e) => pickEmoji(e.target.closest?.("button")?.dataset.emoji));
  doc.addEventListener("pointerdown", (e) => {
    if (picker && !$("picker").contains(e.target) && !picker.from.contains(e.target)) closePicker({ refocus: false });
  });
  $("newReplies").addEventListener("click", () => {
    hiddenFresh()?.scrollIntoView?.({ block: "center" });
    renderNewReplies();
  });
  $("send").addEventListener("click", () => send());
  $("text").addEventListener("keydown", (e) => {
    if (!sends(e)) return;
    e.preventDefault();
    send();
  });

  renderAll();
}

if (typeof window !== "undefined" && window.document?.getElementById("chat")) startPanel(window);
