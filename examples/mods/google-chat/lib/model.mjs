// Pure model of the Google Chat mod: names, unread, inbox entries, notifications. No I/O.

const UNREAD_CAP = 100;
const LINE_MAX = 200;
export const FALLBACK_NAME = "Google Chat";

const ms = (t) => {
  const n = Date.parse(t);
  return Number.isNaN(n) ? 0 : n;
};
const firstName = (s) => String(s).trim().split(/\s+/)[0];
const oneLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

export function conversationName(space, members, me) {
  const type = space?.spaceType;
  if (type === "SPACE") return space.displayName || null;
  const others = (members || []).filter((m) => m && m.name !== me && m.type !== "BOT");
  if (type === "DIRECT_MESSAGE") {
    const o = others.find((m) => m.displayName);
    return o ? o.displayName : null;
  }
  const names = others.map((m) => m.displayName).filter(Boolean).map(firstName);
  if (!names.length) return space?.displayName || null;
  if (names.length === 1) return names[0];
  if (names.length <= 3) return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

/** Whether a message mentions the person themself (@all does not count). */
export const mentions = (msg, me) =>
  (msg.annotations || []).some((a) => a.type === "USER_MENTION" && a.userMention?.user?.name === me);

/** The unread messages, oldest first: the newest 100, and of the older ones those that mention the person. */
export function unreadOf(messages, lastReadTime, me) {
  const since = lastReadTime ? ms(lastReadTime) : -Infinity;
  const out = (messages || [])
    .filter((m) => ms(m.createTime) > since && m.sender?.name !== me)
    .sort((a, b) => ms(a.createTime) - ms(b.createTime));
  const cut = out.length - UNREAD_CAP;
  return cut > 0 ? out.filter((m, i) => i >= cut || mentions(m, me)) : out;
}

/** The conversations as the person wants to hear of them: a muted one's unread are only those that mention them. */
export function heard(convs, muted, me) {
  return convs.map((c) => (muted.has(c.id) ? { ...c, unread: c.unread.filter((m) => mentions(m, me)) } : c));
}

const newest = (list) => list.reduce((a, b) => (ms(b.createTime) >= ms(a.createTime) ? b : a));

export function inboxEntries(convs) {
  return (convs || [])
    .filter((c) => c.unread?.length)
    .map((c) => {
      const m = newest(c.unread);
      const who = m.sender?.displayName || "";
      const text = oneLine(m.text);
      const line = (who ? `${who}: ${text}` : text).slice(0, LINE_MAX);
      return { id: c.id, title: c.name || FALLBACK_NAME, line, at: ms(m.createTime) };
    })
    .sort((a, b) => b.at - a.at);
}

export function totalUnread(convs) {
  return (convs || []).reduce((n, c) => n + (c.unread?.length || 0), 0);
}

export function notifications(newMsgs, { me, shownConv }) {
  const best = new Map();
  for (const { conv, msg } of newMsgs || []) {
    if (msg.sender?.name === me) continue;
    if (conv.id === shownConv) continue;
    if (conv.kind !== "DIRECT_MESSAGE" && !mentions(msg, me)) continue;
    const prev = best.get(conv.id);
    if (!prev || ms(msg.createTime) >= ms(prev.msg.createTime)) best.set(conv.id, { conv, msg });
  }
  return [...best.values()].map(({ conv, msg }) => {
    const sender = msg.sender?.displayName || "";
    const title = conv.kind === "DIRECT_MESSAGE" || !conv.name ? sender : `${sender} (${conv.name})`;
    return { title: title || conv.name || FALLBACK_NAME, body: oneLine(msg.text).slice(0, LINE_MAX), entryId: conv.id };
  });
}
