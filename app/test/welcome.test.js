import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { welcomeWorld, WELCOME, fakeOps } from "../renderer/fakeworld.js";
import { agentFor } from "../renderer/agents.js";

test("welcome world: two local spaces, each one idle akemi agent and one office shell, no machines", () => {
  const w = welcomeWorld();
  assert.deepEqual(w.rooms.map((r) => [r.id, r.name, r.machine]), [["sp-blog", "blog", null], ["sp-api", "api-server", null]]);
  assert.deepEqual(w.people.map((p) => [p.address, p.room, p.app, p.state]), [["wa-blog", "sp-blog", "akemi-code", "idle"], ["wa-api", "sp-api", "akemi-code", "idle"]]);
  assert.equal(w.people.find((p) => p.address === WELCOME.colleague).name, "Fix login timeout");
  assert.deepEqual(w.shells.map((s) => [s.address, s.room, s.embedded]), [["ws-blog", "sp-blog", true], ["ws-api", "sp-api", true]]);
  assert.deepEqual(w.machines, []); assert.deepEqual(w.inbox, []);
});
test("agentFor: akemi-code is Akemi Code", () => assert.equal(agentFor("akemi-code").name, "Akemi Code"));
test("fakeOps: new_room with app akemi adds an akemi-code person", async () => {
  let w = welcomeWorld();
  const ops = fakeOps(() => w, () => {}, { setWorld: (x) => { w = x; } });
  const r = await ops("new_room", { folder: "~/workspace/my_office", app: "akemi" });
  const p = w.people.find((x) => x.address === r.address);
  assert.equal(p.app, "akemi-code");
  assert.equal(p.name, "akemi");
});
