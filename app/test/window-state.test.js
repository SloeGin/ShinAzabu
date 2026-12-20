import test from "node:test";
import assert from "node:assert/strict";
import { defaultBounds, restoreBounds, windowStateFile, readWindowState, writeWindowState, FIXED } from "../window-state.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const laptop = { x: 0, y: 25, width: 1470, height: 931 };     // a 13" Air's work area (menu bar off the top)
const wide = { x: 0, y: 25, width: 2560, height: 1415 };
const right = { x: 1470, y: 0, width: 1920, height: 1080 };   // a second display to the right

test("defaultBounds: 85% of the work area, centred on it", () => {
  const b = defaultBounds(laptop);
  assert.equal(b.width, Math.round(1470 * 0.85));
  assert.equal(b.height, Math.round(931 * 0.85));
  assert.equal(b.x, Math.round(laptop.x + (laptop.width - b.width) / 2));
  assert.equal(b.y, Math.round(laptop.y + (laptop.height - b.height) / 2));
});

test("defaultBounds: at most 2000 × 1300 on a big display, never below the old 1100 × 760 when it fits", () => {
  const big = defaultBounds({ x: 0, y: 0, width: 3840, height: 2160 });
  assert.deepEqual([big.width, big.height], [2000, 1300]);
  const small = defaultBounds({ x: 0, y: 0, width: 1280, height: 800 });
  assert.deepEqual([small.width, small.height], [1100, 760]);
  // a work area smaller than that: the whole of it
  const tiny = defaultBounds({ x: 0, y: 0, width: 1024, height: 700 });
  assert.deepEqual(tiny, { x: 0, y: 0, width: 1024, height: 700 });
});

test("restoreBounds: the saved bounds when they still sit on a display", () => {
  const saved = { x: 100, y: 80, width: 1300, height: 850 };
  assert.deepEqual(restoreBounds(saved, [laptop]), saved);
  assert.deepEqual(restoreBounds({ x: 1600, y: 50, width: 1500, height: 900 }, [laptop, right]), { x: 1600, y: 50, width: 1500, height: 900 });
});

test("restoreBounds: null when the display it was on is gone or the state is junk", () => {
  assert.equal(restoreBounds({ x: 1600, y: 50, width: 1500, height: 900 }, [laptop]), null);   // the external display unplugged
  assert.equal(restoreBounds(null, [laptop]), null);
  assert.equal(restoreBounds({ x: "a", y: 0, width: 10, height: 10 }, [laptop]), null);
  assert.equal(restoreBounds({ x: 0, y: 0, width: 50, height: 40 }, [laptop]), null);   // too small to be a real window
});

test("restoreBounds: a window bigger than its display now (the resolution went down) is shrunk to fit it", () => {
  const b = restoreBounds({ x: 0, y: 25, width: 2400, height: 1350 }, [laptop]);
  assert.ok(b.width <= laptop.width && b.height <= laptop.height);
  assert.ok(b.x >= laptop.x && b.y >= laptop.y);
});

test("windowStateFile: window.json next to config.json (never config.json: the backend rewrites that one whole)", () => {
  assert.equal(windowStateFile({ SHINAZABU_CONFIG_DIR: "/tmp/x" }, "/home/u"), path.join("/tmp/x", "window.json"));
  assert.equal(windowStateFile({}, "/home/u"), path.join("/home/u", ".config", "shinazabu", "window.json"));
});

test("read / write window state: round trip; a missing or broken file reads as null", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ws-")), file = path.join(dir, "sub", "window.json");
  assert.equal(readWindowState(file), null);
  writeWindowState(file, { bounds: { x: 1, y: 2, width: 1300, height: 900 }, fullscreen: false, maximized: true });
  assert.deepEqual(readWindowState(file), { bounds: { x: 1, y: 2, width: 1300, height: 900 }, fullscreen: false, maximized: true });
  fs.writeFileSync(file, "{nope");
  assert.equal(readWindowState(file), null);
});

test("FIXED: screenshots, perf and capture runs keep the old fixed 1100 × 760 window", () => {
  assert.deepEqual(FIXED, { width: 1100, height: 760 });
});
