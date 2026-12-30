// Which project each bot works on, and who is in which group: Orca's public commands do not say. A process of its own, which loads
// the client of Orca's own command line (argv[2]), asks two things that only read, and prints no more than the office needs.
const [, , client] = process.argv;
const LIMIT_MS = 6000;
(async () => {
  const { RuntimeClient } = require(client);
  const ask = async (method, key) => {
    try { const l = (await new RuntimeClient().call(method, {}, { timeoutMs: LIMIT_MS }))?.result?.[key]; return Array.isArray(l) ? l.filter((x) => x && typeof x === "object") : null; } catch { return null; }
  };
  const bots = await ask("bots.list", "bots"), groups = await ask("bots.groups.list", "groups");
  const out = {
    projects: bots && bots.map((b) => ({ id: b.id, projectId: b.projectId })),
    groups: groups && groups.map((g) => ({ id: g.id, name: g.name, members: (Array.isArray(g.members) ? g.members : []).map((m) => ({ bot: m?.botId, chat: m?.sessionId })) })),
  };
  process.stdout.write(JSON.stringify(out), () => process.exit(0));
})().catch(() => process.exit(1));
