// One change to a group, a look into its room or a message to it, asked of Orca as its owner: only somebody who holds a link the person made may do it. A process of its own,
// which loads the client of Orca's own command line. The link comes on stdin, never on a command line, and is never printed.
// stdin: { client, pairing, link, job } → stdout: { ok: true, group?, room? } or { ok: false, kind, message }
const { roomOf } = require("./room.cjs");
const LIMIT_MS = 15000, SEND_MS = 11000;
const HERE = new Set(["127.0.0.1", "localhost", "[::1]"]);
const say = (x) => process.stdout.write(JSON.stringify(x), () => process.exit(0));
const no = (kind, message = "") => { throw Object.assign(new Error(message), { kind }); };
let text = ""; process.stdin.setEncoding("utf8"); process.stdin.on("data", (d) => { text += d; });
process.stdin.on("end", async () => {
  let link = "";
  try {
    const { client, pairing, link: given, job } = JSON.parse(text); link = given;
    const offer = require(pairing).parsePairingCode(link);
    if (!offer) no("bad-link");
    let host = ""; try { host = new URL(offer.endpoint).hostname; } catch { /* no address */ }
    if (!HERE.has(host)) no("not-here");
    const { RuntimeClient } = require(client), orca = new RuntimeClient(undefined, LIMIT_MS, link, null);
    const call = async (method, params, timeoutMs = LIMIT_MS) => (await orca.call(method, params, { timeoutMs }))?.result;
    if (job.do === "try") { await call("status.get"); return say({ ok: true }); }
    if (job.do === "new") return say({ ok: true, group: (await call("bots.groups.create", { name: job.name, botIds: job.members, openTab: false }))?.group?.id ?? null });
    if (job.do === "close") { await call("bots.groups.delete", { groupId: job.group }); return say({ ok: true }); }
    if (job.do === "read") return say({ ok: true, room: roomOf(await call("bots.groups.read", { groupId: job.group, includeReplies: true, ...(job.before && { beforeSequence: job.before }) })) });
    // members are changed as they are in Orca at this moment; its revision refuses what somebody else changed meanwhile
    const g = (await call("bots.groups.list", {}, job.do === "send" ? SEND_MS : LIMIT_MS))?.groups?.find((x) => x?.id === job.group);
    if (!g || !Array.isArray(g.members)) no("gone");
    if (job.do === "send") {
      // Orca takes a message id once and gives that message back the next time: no word of it means asking again, never saying it twice
      const send = () => call("bots.groups.send", { groupId: g.id, revision: g.revision, messageId: job.id, text: job.text }, SEND_MS);
      try { await send(); } catch (e) { if (kindOf(e) !== "unsure") throw e; await send(); }
      return say({ ok: true });
    }
    if (job.do === "replies") { await call("bots.groups.update", { groupId: g.id, revision: g.revision, replyMode: job.to === "all" || job.to === "mentions" ? { kind: job.to } : { kind: "bot", botId: job.to } }); return say({ ok: true }); }
    if (g.remoteMembers?.length) no("remote");
    const were = g.members.map((m) => m.botId), ids = job.do === "join" ? [...new Set([...were, job.bot])] : were.filter((b) => b !== job.bot);
    if (!ids.length) no("last");
    if (ids.length !== were.length) await call("bots.groups.update", { groupId: g.id, revision: g.revision, name: g.name, botIds: ids });
    say({ ok: true });
  } catch (e) {
    const said = String(e?.message ?? ""), kind = kindOf(e);
    say({ ok: false, kind, message: (link ? said.split(link).join("…") : said).replace(/orca:\/\/\S+/g, "…").slice(0, 300) });
  }
});
function kindOf(e) {
  const code = String(e?.code ?? ""), said = String(e?.message ?? "");
  return e?.kind ?? (code === "unauthorized" ? "refused-link" : /timeout|timed.?out/i.test(code) || /timed? ?out/i.test(said) ? "unsure" : code === "runtime_error" || code === "invalid_argument" ? "refused" : "unsure");
}
