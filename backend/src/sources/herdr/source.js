// The herdr source: agents are what runs in herdr-core's terminals, rooms are its spaces. Puts the terminals and all the
// services that need them together (contracts/source.d.ts).
import path from "node:path";
import { World, HERDR } from "../../model/world.js";
import { HerdrTerminals } from "./terminals.js";
import { TerminalPeople } from "./people.js";
import { ScreenAgents } from "../../services/screen-agents.js";
import { HubAgents, HubAsks } from "../../services/hub-asks.js";
import { TermSessions } from "../../services/term.js";
import { Posts } from "../../services/posts.js";
import { Machines } from "../../services/machines.js";
import { Files } from "../../services/files.js";
import { Conversations } from "../../services/conversation.js";
import { Inbox } from "../../services/inbox.js";
import { Actions } from "../../services/actions.js";
import { Leftovers } from "../../services/leftover.js";
import { Forwards } from "../../services/forward.js";

/**
 * @param {{ env: any, config: any, configDir: string, passive: boolean, boot: string, hubClient: any, toast: (t: any) => void, log: (...a: any[]) => void,
 *   guard: (name: string, fn: () => any) => () => void, onRecord: (event: any) => void, onCalled: (address: string) => void }} deps
 *   hubClient: what agents ask, told by themselves (null: read from the screen only)
 */
export function herdrSource({ env, config, configDir, passive, boot, hubClient, toast, log, guard, onRecord, onCalled }) {
  const terminals = HerdrTerminals.connect({ env, log });
  const folk = new TerminalPeople({ terminals }), hub = hubClient && new HubAsks({ client: hubClient, people: folk });
  const screenAgents = new ScreenAgents({ terminals });
  const agents = hub ? new HubAgents({ inner: screenAgents, hub }) : screenAgents;
  const world = new World({ agents });
  const conversations = new Conversations({ terminals, world });
  const inbox = new Inbox({ agents, world, conversations, hub });
  // the conversation panel's posts: one per ask / finished turn, the newest Settings → chatHistory (1–20, default 5)
  // per agent, older ones read from the transcript when a panel opens (Hakoniwa's office conversation)
  const posts = new Posts({
    world, log, max: () => config.chatHistory,
    fetchReply: (address, options) => conversations.reply(address, options),
    fetchHistory: (address, n) => conversations.history(address, n),
    onRecord,
  });
  const machines = new Machines({ terminals });
  const files = new Files({ terminals, world });
  const actions = new Actions({ terminals, world, checksDir: path.join(configDir, "theme-checks") });
  const leftovers = new Leftovers({ terminals, agents, log });   // an agent that exits into its shell keeps a desk as an office terminal
  const terms = new TermSessions({ world, terminals, log });
  const forwards = new Forwards({ terminals, world, boot, platform: process.platform, notify: toast, passive, log });
  hub?.on("called", onCalled);

  const ops = {
    // what the person sends is part of the conversation (a prompt post)
    send: async ({ address, text }) => { const r = await actions.send(address, text); if (r?.ok !== false) posts.addPrompt(address, text); return r; },
    approve: ({ address, want, askId }) => inbox.answer(address, want, askId),
    ask_shown: ({ ids }) => { hub?.shown(ids); },
    ask_answer: (a) => hub?.answer(a) ?? { ok: false, reason: "gone" },
    ask_release: (a) => { hub?.release(a); },
    ask_here: (a) => { hub?.here(a); },
    interrupt: ({ address }) => actions.interrupt(address),
    // hire {roomId, app, name?, resume?}: the room is looked up in the world (unknown / offline rooms are rejected)
    hire: (a) => actions.hireRoom(a ?? {}),
    new_room: (a) => actions.newRoom(a),
    theme_review: (a) => actions.reviewTheme(a),
    term_attach: (a, c) => terms.attach(a, c),
    term_input: (a, c) => terms.input(a, c),
    term_resize: (a, c) => terms.resize(a, c),
    term_focus: (a, c) => terms.focus(a, c),
    term_detach: (a, c) => terms.detach(a, c),
    dismiss: ({ address }) => actions.dismiss(address),
    dismiss_check: ({ address }) => actions.dismissCheck(address),
    forward_start: ({ roomId, port }) => forwards.start(roomId, Number(port)),
    forward_stop: ({ address }) => forwards.stop(address),
    list_dirs: (a) => actions.listDirs(a),
    list_sessions: (a) => actions.listSessions(a ?? {}),
    reply: ({ address }) => conversations.reply(address),
    posts: ({ address, check }) => posts.list(address, { check: !!check }),   // check: after the terminal view (see Posts.list)
    close_room: ({ roomId }) => actions.closeRoom({ roomId }),
    // files dropped on a conversation: local paths as they are, or copied beside a remote terminal
    put_files: (a) => files.put(a),
    // New floor: ssh-config hosts not added yet, and adding one
    ssh_hosts: () => machines.sshHosts(world.machines.flatMap((m) => [m.name, m.target])),
    add_machine: (a) => machines.add(a),
    mark_seen: ({ address }) => conversations.markSeen(address),
    rename: (a) => actions.rename(a),
    set_shown: ({ room }) => { forwards.setShown(room); },
  };

  let timers = [];
  return {
    ...HERDR, board: world, ops, terminals, conversations,
    passiveOps: ["reply", "posts", "ssh_hosts", "list_dirs", "list_sessions", "set_shown", "dismiss_check"],
    ready: terminals.ready,
    exec: (...a) => terminals.exec(...a),
    start() {
      terminals.on("machines", (list) => world.setMachines(list));
      terminals.on("rooms", (machine, records, version) => world.setRooms(machine, records, version));
      terminals.on("terminals", (list) => { folk.terminal(list); world.setTerminals(list); });
      terminals.on("terminal", (address, terminal) => { folk.terminal(address, terminal); if (!terminal) hub?.gone(address); world.setTerminal(address, terminal); });
      terminals.start();
      // never block request handling
      timers = [
        setInterval(guard("conversations", () => conversations.tick()), 3000),
        setInterval(guard("inbox", () => inbox.tick()), 500),
        setInterval(guard("forwards", () => forwards.tick()), 5000),
      ];
      for (const t of timers) t.unref?.();
    },
    observe(state) {
      try { posts.observe(state); } catch (e) { log("posts failed:", e?.message ?? e); }
      if (passive) return;
      try { leftovers.observe(state); } catch (e) { log("leftovers failed:", e?.message ?? e); }
    },
    async stop() {
      for (const t of timers) clearInterval(t);
      posts.stop();
      leftovers.stop();
      try { if (!passive) await forwards.stopAll(); } catch (e) { log("stopAll failed:", e?.message ?? e); }
      terminals.stop();
    },
  };
}
