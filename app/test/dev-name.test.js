// The development copy of Electron carries the app's name: macOS takes the menu bar's and the Dock's from the bundle.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { nameBundle } from "../scripts/name-dev-app.mjs";

const mac = { skip: process.platform !== "darwin" && "macOS only" };
function bundle(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dev-name-")), app = path.join(dir, "Electron.app"), plist = path.join(app, "Contents", "Info.plist");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true })); fs.mkdirSync(path.dirname(plist), { recursive: true });
  fs.writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleName</key><string>Electron</string><key>CFBundleDisplayName</key><string>Electron</string><key>CFBundleExecutable</key><string>Electron</string></dict></plist>\n`);
  return { app, plist, read: () => JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", plist], { encoding: "utf8" })) };
}

test("the bundle takes the name, and nothing else in it changes; a second time there is nothing to do", mac, (t) => {
  const b = bundle(t);
  assert.equal(nameBundle(b.app, "Shin Azabu"), true);
  assert.deepEqual(b.read(), { CFBundleName: "Shin Azabu", CFBundleDisplayName: "Shin Azabu", CFBundleExecutable: "Electron" });
  const was = fs.statSync(b.plist).mtimeMs; assert.equal(nameBundle(b.app, "Shin Azabu"), false); assert.equal(fs.statSync(b.plist).mtimeMs, was);
});

test("npm start names it first, and a bundle that cannot be named does not keep the office from opening", mac, () => {
  const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.scripts.prestart, "node scripts/name-dev-app.mjs");
  assert.equal(nameBundle("/nowhere/Electron.app", "Shin Azabu"), false);
});
