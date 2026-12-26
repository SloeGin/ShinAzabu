// @ts-check
// herdr-core binary frame codec: [channel u32 LE][kind u8][len u32 LE][payload].
export const KIND = { DATA: 0, CREDIT: 1, CLOSE: 2, RESIZE: 3, FOCUS: 4, FACTS: 5 };

const HEADER = 9;
const MAX_PAYLOAD = 16 * 1024 * 1024;

export function encodeFrame(channel, kind, payload = Buffer.alloc(0)) {
  const body = typeof payload === "string" ? Buffer.from(payload, "utf8") : payload;
  if (body.length > MAX_PAYLOAD) throw new Error("frame too large");
  const header = Buffer.alloc(HEADER);
  header.writeUInt32LE(channel, 0);
  header.writeUInt8(kind, 4);
  header.writeUInt32LE(body.length, 5);
  return Buffer.concat([header, body]);
}

export class FrameReader {
  constructor() {
    this.pending = Buffer.alloc(0);
  }

  push(chunk) {
    this.pending = this.pending.length ? Buffer.concat([this.pending, chunk]) : chunk;
    const frames = [];
    while (this.pending.length >= HEADER) {
      const len = this.pending.readUInt32LE(5);
      if (len > MAX_PAYLOAD) throw new Error("frame too large");
      if (this.pending.length < HEADER + len) break;
      frames.push({
        channel: this.pending.readUInt32LE(0),
        kind: this.pending.readUInt8(4),
        payload: Buffer.from(this.pending.subarray(HEADER, HEADER + len)),
      });
      this.pending = this.pending.subarray(HEADER + len);
    }
    return frames;
  }
}
