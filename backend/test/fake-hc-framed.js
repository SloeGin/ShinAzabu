// Fake framed `hc connect` for tests. Usage: node fake-hc-framed.js <scenario>
// scenarios: basic | missing | oversize | malformed (attach reply without a result) | silent (never answers the attach)
//            | old (hello reply without framed: true, attach ignored) | closeexit (exits on CLOSE without the empty CLOSE reply)
import fs from "node:fs";
import { encodeFrame, FrameReader, KIND } from "../src/sources/herdr/frames.js";

const scenario = process.argv[2] || "basic";
const log = process.env.FAKE_HC_LOG;
const CH = 5;
const out = (b) => process.stdout.write(b);
const rpc = (obj) => out(encodeFrame(0, KIND.DATA, JSON.stringify(obj)));
const reader = new FrameReader();
let framed = false;
let buf = Buffer.alloc(0);

function onFrame(f) {
  const hex = f.kind === KIND.CREDIT || f.kind === KIND.RESIZE || f.kind === KIND.FOCUS;
  if (log) fs.appendFileSync(log, JSON.stringify({ channel: f.channel, kind: f.kind, payload: f.payload.toString(hex ? "hex" : "utf8") }) + "\n");
  if (f.channel === 0 && f.kind === KIND.DATA) {
    const msg = JSON.parse(f.payload.toString("utf8"));
    if (msg.method !== "terminal.attach") return;
    if (scenario === "oversize") {
      const h = Buffer.alloc(9);
      h.writeUInt32LE(0xffffffff, 5);
      out(h);
      return setInterval(() => {}, 1000); // stays alive: the client must kill us
    }
    if (scenario === "malformed") return rpc({ jsonrpc: "2.0", id: msg.id });
    if (scenario === "silent" || scenario === "old") return setInterval(() => {}, 1000); // the client must kill us
    if (scenario === "missing") {
      return rpc({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: "not_found", data: { kind: "not_found" } } });
    }
    // in one chunk, as it can happen: a listener added only after the answer would miss the first paint
    const answer = { jsonrpc: "2.0", id: msg.id, result: { channel: CH, terminal: { address: msg.params.terminal }, resize_notifications: false, automatic_input: false } };
    out(Buffer.concat([encodeFrame(0, KIND.DATA, JSON.stringify(answer)), encodeFrame(CH, KIND.DATA, "$ ")]));
  } else if (f.channel === CH && f.kind === KIND.DATA) {
    if (f.payload.toString("utf8") === "exit\r") {
      out(encodeFrame(CH, KIND.CLOSE, JSON.stringify({ reason: "exited", exit_code: 0, signal: null })));
      process.exit(0);
    }
    out(encodeFrame(CH, KIND.DATA, f.payload));
  } else if (f.channel === CH && f.kind === KIND.CLOSE) {
    if (scenario === "closeexit") process.exit(0);
    out(encodeFrame(CH, KIND.CLOSE));
    process.exit(0);
  }
}

process.stdin.on("data", (chunk) => {
  if (!framed) {
    buf = Buffer.concat([buf, chunk]);
    const i = buf.indexOf(10);
    if (i < 0) return;
    const msg = JSON.parse(buf.subarray(0, i).toString("utf8"));
    if (log) fs.appendFileSync(log, JSON.stringify({ hello: msg.params }) + "\n");
    out(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { core: "fake", ...(scenario === "old" ? {} : { framed: true }), generation: 1 } }) + "\n");
    framed = true;
    chunk = buf.subarray(i + 1);
    buf = Buffer.alloc(0);
    if (!chunk.length) return;
  }
  for (const f of reader.push(chunk)) onFrame(f);
});
