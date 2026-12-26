import "./zh.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { feedRaw, newWorld, overHerdr } from "./over-herdr.js";
import { Files } from "../src/services/files.js";
import { landedPath } from "../src/sources/herdr/terminals.js";

const world = () => { const w = newWorld(); feedRaw(w, [{ address: "t1", state: "live" }, { address: "vps/t5", state: "live" }]); return w; };

test("landedPath: JSON or the last line", () => {
  assert.equal(landedPath('{"path":"/home/u/.herdr/put/a.png"}'), "/home/u/.herdr/put/a.png");
  assert.equal(landedPath("copying…\n/home/u/a.png\n"), "/home/u/a.png");
});

test("put_files: local paths as they are; remote files copied with hc put; folders and bad paths refused", async () => {
  const calls = [];
  const f = new Files({ world: world(), stat: (p) => ({ isDirectory: () => p.endsWith("/dir") }),
    terminals: overHerdr({}, { run: async (cmd, args) => { calls.push(args); return { code: 0, stdout: JSON.stringify({ path: `/home/u/put/${args.at(-1).split("/").pop()}` }), stderr: "" }; } }) });
  assert.deepEqual(await f.put({ address: "t1", paths: ["/Users/me/a b.png", "/Users/me/dir"] }), { paths: ["/Users/me/a b.png", "/Users/me/dir"], copied: false });
  assert.equal(calls.length, 0, "local: nothing copied");
  assert.deepEqual(await f.put({ address: "vps/t5", paths: ["/Users/me/a.png"] }), { paths: ["/home/u/put/a.png"], copied: true });
  assert.deepEqual(calls[0], ["put", "--json", "vps/t5", "/Users/me/a.png"]);
  await assert.rejects(f.put({ address: "vps/t5", paths: ["/Users/me/dir"] }), /文件夹/);
  await assert.rejects(f.put({ address: "t1", paths: ["relative.txt"] }), /不是本机/);
  await assert.rejects(f.put({ address: "t9", paths: ["/a"] }), /未知终端/);
  await assert.rejects(f.put({ address: "t1", paths: Array(21).fill("/a") }), /最多/);
});
