// macOS knows a program on the local network by the UUID in its executable, and every app made with the same Electron has the
// same one: when another of them was asked about before, macOS neither asks for ours nor lets it through (Apple's TN3179).
// So ours gets one of its own. electron-builder calls this before it signs; the working copy gets it from name-dev-app.mjs.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const THIN_64 = 0xfeedfacf, LC_UUID = 0x1b;
/** Always the same for a name, so that an update stays the app that was allowed. @param {string} name @returns {Buffer} */
export function uuidOf(name) {
  const b = crypto.createHash("sha256").update(name).digest().subarray(0, 16);
  b[6] = (b[6] & 0x0f) | 0x80; b[8] = (b[8] & 0x3f) | 0x80;   // version 8: made our own way
  return b;
}
/** Puts it into the program's bytes; false when it is there. Its signature is void then. @param {Buffer} program @param {Buffer} uuid */
export function putUuid(program, uuid) {
  if (program.length < 32 || program.readUInt32LE(0) !== THIN_64) throw new Error("not a program for one kind of processor");
  for (let i = 0, at = 32, n = program.readUInt32LE(16); i < n; i++) {
    if (program.readUInt32LE(at) === LC_UUID) return !program.subarray(at + 8, at + 24).equals(uuid) && !!uuid.copy(program, at + 8);
    at += program.readUInt32LE(at + 4);
  }
  throw new Error("a program without a UUID");
}
/** @param {{ electronPlatformName: string, appOutDir: string, packager: { appInfo: { productFilename: string, id: string } } }} context */
export default function afterPack({ electronPlatformName, appOutDir, packager: { appInfo: { productFilename: name, id } } }) {
  if (electronPlatformName !== "darwin") return;
  const file = path.join(appOutDir, `${name}.app`, "Contents/MacOS", name), program = fs.readFileSync(file);
  if (putUuid(program, uuidOf(id))) fs.writeFileSync(file, program);
}
