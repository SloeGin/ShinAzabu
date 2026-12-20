import "./zh.js";
import test from "node:test";
import assert from "node:assert/strict";
import { weatherConfig, classify, WeatherService, POLL_MS, BACKOFF_MS, IP_TTL_MS } from "../src/services/weather.js";

const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const FORECAST = (code, visibility = 20000) => ok({ current: { weather_code: code, visibility } });

/** Manual timers: run(ms) fires what is due. */
function clock() {
  let now = 1_000_000, id = 0;
  const q = new Map();
  return {
    now: () => now,
    timers: {
      setTimeout: (fn, ms) => { const k = ++id; q.set(k, { fn, at: now + ms }); return k; },
      clearTimeout: (k) => q.delete(k),
    },
    pending: () => [...q.values()].map((t) => t.at - now).sort((a, b) => a - b),
    async advance(ms) {
      now += ms;
      for (const [k, t] of [...q]) if (t.at <= now) { q.delete(k); t.fn(); }
      await new Promise((r) => setImmediate(r));
    },
  };
}

function make({ config = {}, routes = {}, passive = false } = {}) {
  const c = clock(), calls = [], changes = [], saved = [];
  const fetch = async (url) => {
    calls.push(url);
    for (const [k, v] of Object.entries(routes)) if (url.includes(k)) return typeof v === "function" ? v(url) : v;
    throw new Error("network down");
  };
  const svc = new WeatherService({
    fetch, getConfig: () => config, saveAuto: (e) => { saved.push(e); config.weatherAuto = e; },
    onChange: (s) => changes.push(s), now: c.now, timers: c.timers, passive,
  });
  return { svc, c, calls, changes, saved, config };
}

test("classify: WMO codes and visibility bands", () => {
  assert.deepEqual(classify(0, 30000), { kind: null, fog: null });
  assert.deepEqual(classify(45, 5000), { kind: "fog", fog: "light" });
  assert.deepEqual(classify(48, 30000), { kind: "fog", fog: "light" }, "a fog code is at least light");
  assert.deepEqual(classify(45, 800), { kind: "fog", fog: "heavy" });
  assert.deepEqual(classify(3, 2000), { kind: null, fog: null }, "only a fog code is fog");
  assert.deepEqual(classify(61, 5000), { kind: "rain", fog: null }, "rain keeps a fog band only below 3 km");
  for (const c of [51, 61, 67, 80, 82, 95, 99]) assert.equal(classify(c, 20000).kind, "rain", `code ${c}`);
  for (const c of [71, 75, 77, 85, 86]) assert.equal(classify(c, 20000).kind, "snow", `code ${c}`);
  assert.deepEqual(classify(63, 2500), { kind: "rain", fog: "medium" }, "rain keeps its kind, fog band rides along");
  assert.deepEqual(classify(2, undefined), { kind: null, fog: null });
});

test("city wins: geocode then forecast, IP never asked", async () => {
  const t = make({ config: { weatherCity: "上海" }, routes: { "geocoding-api": ok({ results: [{ name: "上海", latitude: 31.2, longitude: 121.5 }] }), "api.open-meteo.com": FORECAST(61) } });
  const s = await t.svc.refresh();
  assert.equal(t.calls.length, 2);
  assert.ok(t.calls[0].includes(encodeURIComponent("上海")));
  assert.ok(t.calls[1].includes("latitude=31.2") && t.calls[1].includes("longitude=121.5"));
  assert.ok(!t.calls.some((u) => u.includes("ipapi")));
  assert.equal(s.kind, "rain"); assert.equal(s.place, "上海"); assert.equal(s.source, "city");
  assert.deepEqual(t.c.pending(), [POLL_MS], "next poll in 20 min");
});

test("geocoded place name follows config.language (absent = English)", async () => {
  for (const [language, want] of [[undefined, "en"], ["en", "en"], ["zh", "zh"]]) {
    const t = make({ config: { weatherCity: "Ottawa", language }, routes: { "geocoding-api": ok({ results: [{ name: "Ottawa", latitude: 45.4, longitude: -75.7 }] }), "api.open-meteo.com": FORECAST(0) } });
    await t.svc.refresh();
    assert.ok(t.calls[0].includes(`language=${want}`), `${language} → ${want}: ${t.calls[0]}`);
  }
});

test("no city: IP lookup once, cached 24 h", async () => {
  const t = make({ routes: { ipapi: ok({ latitude: 43.6, longitude: -79.4, city: "Toronto" }), "api.open-meteo.com": FORECAST(73) } });
  assert.equal((await t.svc.refresh()).kind, "snow");
  assert.equal(t.saved.length, 1); assert.equal(t.saved[0].place, "Toronto");
  await t.c.advance(POLL_MS);
  assert.equal(t.calls.filter((u) => u.includes("ipapi")).length, 1, "cached");
  await t.c.advance(IP_TTL_MS);
  assert.ok(t.calls.filter((u) => u.includes("ipapi")).length >= 2, "asked again after 24 h");
});

test("failures: null weather, back off 1 → 5 → 20 min, recover", async () => {
  let up = false;
  const t = make({ config: { weatherAuto: { lat: 1, lon: 2, place: "x", at: 1_000_000 } }, routes: { "api.open-meteo.com": () => { if (!up) throw new Error("timeout"); return FORECAST(45, 500); } } });
  assert.equal(await t.svc.refresh(), null);
  assert.deepEqual(t.c.pending(), [BACKOFF_MS[0]]);
  await t.c.advance(BACKOFF_MS[0]);
  assert.deepEqual(t.c.pending(), [BACKOFF_MS[1]]);
  await t.c.advance(BACKOFF_MS[1]);
  assert.deepEqual(t.c.pending(), [BACKOFF_MS[2]]);
  await t.c.advance(BACKOFF_MS[2]);
  assert.deepEqual(t.c.pending(), [BACKOFF_MS[2]], "capped at 20 min");
  up = true;
  await t.c.advance(BACKOFF_MS[2]);
  assert.equal(t.svc.state.kind, "fog"); assert.equal(t.svc.state.fog, "heavy");
  assert.deepEqual(t.c.pending(), [POLL_MS]);
});

test("garbage replies never crash and leave weather null", async () => {
  for (const body of [null, {}, { current: {} }, { current: { weather_code: "x" } }]) {
    const t = make({ config: { weatherCity: "A" }, routes: { "geocoding-api": ok({ results: [{ latitude: 1, longitude: 2 }] }), "api.open-meteo.com": ok(body) } });
    assert.equal(await t.svc.refresh(), null);
  }
  const t = make({ config: { weatherCity: "Nowhere" }, routes: { "geocoding-api": ok({ results: [] }) } });
  assert.equal(await t.svc.refresh(), null);
  const h = make({ config: { weatherCity: "A" }, routes: { "geocoding-api": { ok: false, status: 503, json: async () => ({}) } } });
  assert.equal(await h.svc.refresh(), null);
});

test("passive or realWeather:false: zero requests, weather null", async () => {
  const p = make({ passive: true });
  assert.equal(await p.svc.refresh(), null); assert.equal(p.calls.length, 0); assert.deepEqual(p.c.pending(), []);
  const off = make({ config: { realWeather: false, weatherCity: "上海" } });
  assert.equal(await off.svc.refresh(), null); assert.equal(off.calls.length, 0);
});

test("refresh supersedes a run in flight; turning it off clears the weather", async () => {
  let release;
  const config = { weatherCity: "Old" };
  const t = make({
    config,
    routes: {
      "geocoding-api": (u) => ok({ results: [{ name: u.includes("Old") ? "Old" : "New", latitude: 1, longitude: 2 }] }),
      "api.open-meteo.com": () => new Promise((r) => { release = r; }),
    },
  });
  const first = t.svc.refresh();
  await new Promise((r) => setImmediate(r));
  config.weatherCity = "New";
  t.routes = null;
  const slow = release;
  const second = t.svc.refresh();
  await new Promise((r) => setImmediate(r));
  release(FORECAST(61)); slow(FORECAST(0));
  await first; await second;
  assert.equal(t.svc.state.place, "New", "the old run's answer was dropped");
  assert.equal(t.c.pending().length, 1, "one timer, not two");
  config.realWeather = false;
  await t.svc.refresh();
  assert.equal(t.svc.state, null); assert.equal(t.changes.at(-1), null);
  assert.deepEqual(t.c.pending(), []);
});

test("a failed IP lookup is not retried for 24 h (only the forecast backs off)", async () => {
  const t = make({ routes: { ipapi: { ok: false, status: 429, json: async () => ({}) } } });
  assert.equal(await t.svc.refresh(), null);
  for (const ms of [BACKOFF_MS[0], BACKOFF_MS[1], BACKOFF_MS[2], BACKOFF_MS[2]]) await t.c.advance(ms);
  assert.equal(t.calls.filter((u) => u.includes("ipapi")).length, 1);
  await t.c.advance(IP_TTL_MS);
  assert.equal(t.calls.filter((u) => u.includes("ipapi")).length, 2);
});

test("desktop weather waits for onboarding and respects an existing opt-out", async () => {
  const config = {};
  const t = make({ config: weatherConfig(config, "electron") });
  await t.svc.refresh();
  assert.deepEqual(t.calls, []);
  assert.equal(weatherConfig(config, undefined), config);
  config.onboarded = true;
  assert.equal(weatherConfig(config, "electron"), config);
  config.realWeather = false;
  assert.equal(weatherConfig(config, "electron").realWeather, false);
});
