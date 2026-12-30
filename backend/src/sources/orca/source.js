// @ts-check
// The Orca source: agents are Orca's bots (contracts/source.d.ts).
import path from "node:path";
import { HubAsks } from "../../services/hub-asks.js";
import { Inbox } from "../../services/inbox.js";
import { run } from "../../platform/run.js";
import { OrcaCli } from "./cli.js";
import { findOrca } from "./find.js";
import { Manage } from "./manage.js";
import { Seen } from "./seen.js";
import { Serve } from "./serve.js";
import { t } from "../../i18n.js";
import { Talk } from "./talk.js";
import { BotWorld, ORCA } from "./world.js";

/** @param {any} deps as sources/herdr/source.js, and for tests: find, pace @returns {import("../../contracts/source.d.ts").Source} */
export function orcaSource({ env, config, configDir, passive, log, guard = (/** @type {string} */ _n, /** @type {() => any} */ fn) => () => { Promise.resolve(fn()).catch(() => {}); }, hubClient = null, onCalled = () => {}, find = () => findOrca(env), pace }) {
  const world = new BotWorld({ find, connect: (bin) => new OrcaCli({ bin, env, log }), seen: new Seen(path.join(configDir, "orca-seen.json"), { passive }), log, ...(pace && { pace }) });
  // a Claude bot's hook tells what it asks; any other bot that waits is answered in Orca
  const hub = hubClient && new HubAsks({ client: hubClient, people: { whose: (ask) => world.whose(ask.origin.chat), state: (address, ask) => world.state(address, ask.origin.chat) } });
  world.hub = hub;
  hub?.on("change", () => world.retell());
  hub?.on("called", onCalled);
  const inbox = new Inbox({ agents: /** @type {any} */ ({ readAsk: async () => ({ screen: "", plan: null }) }), world: /** @type {any} */ (world), conversations: { markSeen: async (address) => world.look(address) }, hub });
  /** @type {any} */ let ticking = null;
  const serve = new Serve({ file: path.join(configDir, "orca-serve.json"), env, log, up: async () => await world.cli?.status() === "ready" });
  /** Only the person's button comes here. */
  const startOrca = async () => {
    const bin = world.cli?.bin;
    if (!bin) return { ok: false, error: t("没有找到 Orca") };
    world.starting = true; world.soon();
    const r = await serve.start(bin);
    if (!r.ok) world.starting = false;
    world.soon();
    return r;
  };
  const talk = new Talk({ world, max: () => config?.chatHistory });
  const manage = new Manage({ world, file: path.join(configDir, "orca-link.json"), env });
  const ops = {
    ...manage.ops,
    posts: (/** @type {any} */ a) => talk.posts(a), send: (/** @type {any} */ a) => talk.send(a), reveal: (/** @type {any} */ a) => talk.reveal(a),
    orca_start: startOrca,
    ask_shown: (/** @type {any} */ { ids }) => { hub?.shown(ids); },
    ask_answer: (/** @type {any} */ a) => hub?.answer(a) ?? { ok: false, reason: "gone" },
    ask_release: (/** @type {any} */ a) => { hub?.release(a); },
    ask_here: (/** @type {any} */ a) => { hub?.here(a); },
    mark_seen: (/** @type {{ address: string }} */ { address }) => { world.look(address); return null; },
  };
  return {
    ...ORCA, board: world, ops, passiveOps: ["posts", "group_room"], ready: world.ready, terminals: null, conversations: null,
    exec: (_machine, argv, opts) => run(argv, opts),
    start() { if (!passive) serve.sweep(); world.start(); ticking = setInterval(guard("inbox", () => inbox.tick()), pace?.inbox ?? 500); ticking.unref?.(); }, observe(state) { talk.observe(state); }, async stop() { clearInterval(ticking); world.stop(); await serve.stop(); },
  };
}
