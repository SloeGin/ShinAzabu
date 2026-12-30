// The development copy of Electron carries the app's name: macOS takes the menu bar's and the Dock's from the bundle.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { nameBundle, ownProgram } from "../scripts/name-dev-app.mjs";
import afterPack, { putUuid, uuidOf } from "../scripts/own-identity.mjs";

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

// ---- an identity of its own for macOS's Local Network permission ----
const ID = "io.github.sloegin.shinazabu", uuid = (f) => execFileSync("dwarfdump", ["--uuid", f], { encoding: "utf8" }).match(/UUID: (\S+)/)[1].replaceAll("-", "").toLowerCase();
test("the UUID: the same for a name every time, another for another name", () => {
  assert.deepEqual(uuidOf(ID), uuidOf(ID)); assert.notDeepEqual(uuidOf(ID), uuidOf(`${ID}.dev`)); assert.equal(uuidOf(ID).length, 16);
  for (const b of [Buffer.alloc(0), Buffer.alloc(64), Buffer.from("#!/bin/sh\necho this is no program of that kind\n")]) assert.throws(() => putUuid(b, uuidOf(ID)));
});
test("the working copy's Electron gets it, runs with it, and is left alone the next time", mac, (t) => {
  const b = bundle(t), file = path.join(b.app, "Contents/MacOS/Electron"); fs.mkdirSync(path.dirname(file)); fs.copyFileSync(createRequire(import.meta.url)("electron"), file);
  ownProgram(b.app, `${ID}.other`);   // npm start may have given this one its own already
  assert.equal(ownProgram(b.app, `${ID}.dev`), true); assert.equal(uuid(file), uuidOf(`${ID}.dev`).toString("hex")); assert.equal(fs.statSync(file).mode & 0o111, 0o111);
  const alone = path.join(path.dirname(b.app), "alone"); fs.copyFileSync(file, alone);   // inside a bundle codesign looks at the whole of it
  assert.match(execFileSync("sh", ["-c", 'codesign --verify "$1" && codesign -dv "$1" 2>&1', "sh", alone], { encoding: "utf8" }), /Identifier=io\.github\.sloegin\.shinazabu\.dev/);
  const { ino } = fs.statSync(file); assert.equal(ownProgram(b.app, `${ID}.dev`), false); assert.equal(fs.statSync(file).ino, ino); assert.deepEqual(fs.readdirSync(path.dirname(file)), ["Electron"]);
  assert.equal(ownProgram("/nowhere/Electron.app", ID), false);
});
test("the packed app gets it before it is signed, on macOS only", mac, (t) => {
  const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).build; assert.equal(pkg.afterPack, "scripts/own-identity.mjs"); assert.match(pkg.mac.extendInfo.NSLocalNetworkUsageDescription, /network/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "own-id-")); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); const file = path.join(dir, "Shin Azabu.app/Contents/MacOS/Shin Azabu"); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.copyFileSync(process.execPath, file); fs.chmodSync(file, 0o755);
  const go = (electronPlatformName) => afterPack({ electronPlatformName, appOutDir: dir, packager: { appInfo: { productFilename: "Shin Azabu", id: ID } } });
  const was = uuid(file); go("linux"); assert.equal(uuid(file), was); go("darwin"); assert.equal(uuid(file), uuidOf(ID).toString("hex"));
});
