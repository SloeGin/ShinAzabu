import test from "node:test";
import assert from "node:assert/strict";
import { KIND, encodeFrame, FrameReader } from "../src/sources/herdr/frames.js";

test("frames: header is channel u32 LE, kind u8, len u32 LE", () => {
  assert.deepEqual([...encodeFrame(7, KIND.DATA, Buffer.from("hi"))], [7, 0, 0, 0, 0, 2, 0, 0, 0, 0x68, 0x69]);
});

test("frames: a reader reassembles frames split anywhere, several per chunk", () => {
  const all = Buffer.concat([encodeFrame(0, KIND.DATA, '{"id":1}'), encodeFrame(3, KIND.DATA, Buffer.from("你好", "utf8")), encodeFrame(3, KIND.CLOSE)]);
  for (let cut = 1; cut < all.length; cut++) {
    const r = new FrameReader();
    const got = [...r.push(all.subarray(0, cut)), ...r.push(all.subarray(cut))];
    assert.deepEqual(got.map((f) => [f.channel, f.kind, f.payload.toString("utf8")]), [[0, 0, '{"id":1}'], [3, 0, "你好"], [3, 2, ""]]);
  }
});

test("frames: a length over 16 MiB throws", () => {
  const h = Buffer.alloc(9); h.writeUInt32LE(1, 0); h.writeUInt32LE(16 * 1024 * 1024 + 1, 5);
  assert.throws(() => new FrameReader().push(h), /too large/);
});
