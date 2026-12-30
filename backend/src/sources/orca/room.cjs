// A group's room as Orca gives it (bots.groups.read) → what the office shows of it: everybody's words in the order they were said.
// Pure; used by manage.cjs, in the process that holds the link. The person's message and each bot's answer to it are one record in Orca.
const TEXT_MAX = 60000;
const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
const text = (v, max = TEXT_MAX) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v) => (Number.isFinite(v) ? v : null);

/**
 * @param {any} page
 * @returns {{ items: { id: string, kind: "me" | "said" | "asked" | "failed" | "waits", at: number, text: string, bot?: string, name?: string,
 *   auto?: true, images?: number, unasked?: true }[], earlier: number | null, replies: string }}
 * me: the person's; said: a bot's answer; asked: a bot had another one speak (text: whom); failed: text says why; waits: no answer yet.
 * unasked: nobody was to answer it. earlier: read before this number for more. replies: "all" | "mentions" | a bot's id.
 */
function roomOf(page) {
  const items = [], messages = list(page?.messages).filter((m) => typeof m.id === "string" && num(m.sequence) !== null).sort((a, b) => a.sequence - b.sequence);
  for (const m of messages) {
    const at = num(m.createdAt) ?? 0, turns = list(m.turns), asks = list(m.remoteAsks);
    if (m.author?.kind === "bot") items.push({ id: m.id, kind: "asked", at, bot: text(m.author.id, 200), name: text(m.author.name, 200), text: turns.map((x) => text(x.botName, 200)).join(", ") });
    else items.push({ id: m.id, kind: "me", at, text: text(m.text), ...((m.memorySource || m.automationRun) && { auto: true }), ...(list(m.images).length && { images: list(m.images).length }), ...(!turns.length && !asks.length && { unasked: true }) });
    for (const x of turns) {
      const who = { id: `${m.id}/${text(x.operationId, 200)}`, bot: text(x.botId, 200), name: text(x.botName, 200) }, ended = num(x.endedAt);
      if (typeof x.reply === "string" && x.reply) items.push({ ...who, kind: "said", at: ended ?? at, text: text(x.reply) });
      else if (x.error || x.revoked || x.stopped) items.push({ ...who, kind: "failed", at: ended ?? at, text: text(x.error, 500) });
      else if (ended !== null || x.reply === null) items.push({ ...who, kind: "said", at: ended ?? at, text: "" });
      else items.push({ ...who, kind: "waits", at, text: "" });
    }
    for (const x of asks) {
      const who = { id: `${m.id}/${text(x.requestId, 200)}`, name: text(x.name, 200) };
      if (x.reply?.kind === "answer") items.push({ ...who, kind: "said", at, text: text(x.reply.text) });
      else if (x.stopped || x.state === "failed" || x.state === "unknown") items.push({ ...who, kind: "failed", at, text: text(x.error, 500) });
      else items.push({ ...who, kind: "waits", at, text: "" });
    }
  }
  // by the time each was said; those still to answer come last. The sort keeps what has the same time as it is in the room.
  items.sort((a, b) => Number(a.kind === "waits") - Number(b.kind === "waits") || a.at - b.at);
  const mode = page?.group?.replyMode;
  return { items, earlier: page?.hasEarlier === true && messages.length ? messages[0].sequence : null, replies: mode?.kind === "bot" ? text(mode.botId, 200) : mode?.kind === "mentions" ? "mentions" : "all" };
}
module.exports = { roomOf };
