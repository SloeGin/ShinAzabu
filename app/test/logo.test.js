// The logo's three layouts, and today's lift plaque, which keeps its own.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { LOGOS, drawMark } from "../renderer/scene/logo.js";
import { drawLobbyPlaque } from "../renderer/themes/azabu/props.js";

const INK = { mid: "#1", hi: "#2", lo: "#3", name: "#4", jp: "#5", line: "#6" };
/** A canvas context that writes down every call and every property set, and follows translate and scale. */
function recorder() {
  const log = [], points = [], stack = []; let m = [1, 0, 0];      // scale, dx, dy
  const own = {
    save() { stack.push([...m]); }, restore() { m = stack.pop(); }, translate(x, y) { m = [m[0], m[1] + x * m[0], m[2] + y * m[0]]; }, scale(k) { m = [m[0] * k, m[1], m[2]]; },
    lineTo(x, y) { points.push([m[1] + x * m[0], m[2] + y * m[0]]); },
    fillRect(x, y, w, h) { for (const [a, b] of [[x, y], [x + w, y + h]]) points.push([m[1] + a * m[0], m[2] + b * m[0]]); },
    measureText(s) { const px = Number(/([\d.]+)px/.exec(k.font)[1]); return { width: s.length * px * 0.62, actualBoundingBoxAscent: px * 0.75, actualBoundingBoxDescent: 0 }; },
    fillText(s, x, y) { const px = Number(/([\d.]+)px/.exec(k.font)[1]), w = s.length * px * 0.62 + (s.length - 1) * parseFloat(k.letterSpacing || "0"); points.push([x, y - px * 0.75], [x + w, y]); },
  };
  const k = new Proxy({}, { get: (t, p) => (p in t ? t[p] : (...a) => { log.push([p, ...a]); return own[p]?.(...a); }), set: (t, p, v) => { log.push([p, v]); t[p] = v; return true; } });
  return { k, log, points };
}

test("three layouts: 8:1, 3:1 and 1:1, with the mark and both names inside the canvas", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(LOGOS).map(([n, l]) => [n, l.ratio])), { wide: 8, standard: 3, stacked: 1 });
  for (const [name, l] of Object.entries(LOGOS)) {
    const h = 256, w = h * l.ratio, { k, log, points } = recorder();
    l.draw(k, w, h, INK);
    for (const [x, y] of points) assert.ok(x >= 0 && x <= w && y >= 0 && y <= h, `${name}: ${x}, ${y}`);
    assert.deepEqual(log.filter(([c]) => c === "fillText").map(([, s]) => s), ["SHIN AZABU", "新麻布"], name);
    for (const c of ["mid", "hi", "lo", "name", "jp"]) assert.ok(log.some(([p, v]) => p === "fillStyle" && v === INK[c]), `${name}: ${c}`);
  }
});
test("the mark is the vector master's, at any height", () => {
  const { k, points } = recorder(); drawMark(k, 10, 20, 152, INK);
  assert.deepEqual([Math.min(...points.map((p) => p[0])), Math.max(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[1]))], [10, 138, 20, 172]);
});
test("the lift plaque is drawn as before", () => {
  const { k, points, log } = recorder(); drawLobbyPlaque(k, 1536, 288);
  const seen = [points, log.filter(([c]) => ["fillStyle", "font", "letterSpacing", "fillText"].includes(c))];
  assert.equal(createHash("sha1").update(JSON.stringify(seen)).digest("hex"), "53c2e1da717b36b4b24548fe94a7bd2438c419b6");
});
