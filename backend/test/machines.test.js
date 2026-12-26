import "./zh.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { overHerdr } from "./over-herdr.js";
import { Machines, parseSshHosts, checkAdd } from "../src/services/machines.js";

test("parseSshHosts: Host names in order, once, without patterns", () => {
  const text = "Host github.com\n  HostName github.com\nHost buildbox vps\nHost *\nHost 10.0.0.*\nhost buildbox\n  Host   box-2  \n# Host commented\n";
  assert.deepEqual(parseSshHosts(text), ["github.com", "buildbox", "vps", "box-2"]);
});

test("checkAdd: a plain ssh target and an optional simple name; nothing a shell would read", () => {
  assert.deepEqual(checkAdd({ target: " can@10.0.0.7:2222 ", name: "" }), { target: "can@10.0.0.7:2222", name: null });
  assert.deepEqual(checkAdd({ target: "vps", name: "gpu-box" }), { target: "vps", name: "gpu-box" });
  for (const bad of ["", "a b", "x;rm -rf", "-oProxyCommand=x", "$(id)", "a'b"]) assert.throws(() => checkAdd({ target: bad }), /ssh/, bad);
  assert.throws(() => checkAdd({ target: "vps", name: "有空格 的名字" }), /名字|name/i);
});

test("sshHosts hides machines already added; add runs hc machine add --json and explains a failure with the command", async () => {
  const calls = [];
  let reply = { code: 0, stdout: JSON.stringify({ name: "buildbox" }), stderr: "" };
  const m = new Machines({ home: "/h", readFile: () => "Host buildbox\nHost 10.0.0.20\n", terminals: overHerdr({}, { run: async (cmd, args, o) => { calls.push([cmd, args, o.timeout]); return reply; } }) });
  assert.deepEqual(m.sshHosts(["10.0.0.20"]), { hosts: ["buildbox"] });
  assert.deepEqual(await m.add({ target: "buildbox" }), { ok: true, name: "buildbox", target: "buildbox" });
  assert.deepEqual(calls[0].slice(0, 2), ["/bin/hc", ["machine", "add", "--json", "buildbox"]]);
  await m.add({ target: "u@1.2.3.4", name: "lab" });
  assert.deepEqual(calls[1][1], ["machine", "add", "--json", "--name", "lab", "u@1.2.3.4"]);
  reply = { code: 1, stdout: "", stderr: "Permission denied (publickey,password).\n" };
  await assert.rejects(m.add({ target: "buildbox" }), (e) => /Permission denied/.test(e.message) && /hc machine add buildbox/.test(e.message) && e.command === "hc machine add buildbox");
  const none = new Machines({ terminals: overHerdr({}), readFile: () => { throw new Error("ENOENT"); } });
  assert.deepEqual(none.sshHosts([]), { hosts: [] });
});
