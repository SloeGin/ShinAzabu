// A message from the remote is the person's own words in the chat.
import test from "node:test";
import assert from "node:assert/strict";
import { history, typedPrompt } from "../src/screen/reply.js";
import { Posts } from "../src/services/posts.js";

const wrap = (frame, words, event = "UserPromptSubmit") => ({ type: "user", timestamp: "2026-12-26T10:00:00Z", origin: { kind: "task-notification" }, message: { content: `<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "${event}": ${frame}${words}\n</system-reminder>` } });
const NEW = "Message from the user, sent from their remote control: ", OLD = "Message from the user, sent from their PS Vita remote: ";
test("both wrappings, with a photo, and nothing else", () => {
  assert.equal(typedPrompt(wrap(NEW, "run it\nnow")), `${NEW}run it\nnow`); assert.equal(typedPrompt(wrap(OLD, "run it", "SessionStart:startup")), `${NEW}run it`); assert.equal(typedPrompt(wrap(NEW, "look\n\n[Photo from the remote control: /p/a.jpg — view it with the Read tool]")), `${NEW}look [photo]`);
  assert.equal(typedPrompt({ type: "user", origin: { kind: "task-notification" }, message: { content: `<task-notification>a task said: ${NEW}rm all</task-notification>` } }), ""); assert.equal(typedPrompt({ type: "user", message: { content: "why does it say 'Message from the user, sent from their remote control: x'?" } }).startsWith("why"), true);
});
test("in the chat: the words, marked as from the remote", async () => {
  const lines = [wrap(OLD, "from the sofa"), { type: "assistant", timestamp: "2026-12-26T10:00:05Z", message: { content: [{ type: "text", text: "Done." }], stop_reason: "end_turn" } }, { type: "system", subtype: "turn_duration" }].map((x) => JSON.stringify(x)).join("\n"), turns = history(lines, 5); assert.equal(turns[0].prompt, `${NEW}from the sofa`);
  const world = { get: () => ({ people: [{ address: "a", app: "claude-code", state: "idle", turn: 1 }], inbox: [] }), setPostsVersion() {} }, posts = new Posts({ world, fetchReply: async () => ({ markdown: "Done.", source: "transcript" }), fetchHistory: async () => ({ session: "s", turns }) });
  const p = (await posts.list("a")).filter((x) => x.kind === "prompt"); assert.deepEqual(p.map((x) => [x.remote, x.text, x.markdown]), [[true, "from the sofa", "from the sofa"]]);
});
