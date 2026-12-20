// Real weather for the office windows.
// Location: the person's city (config.weatherCity → Open-Meteo geocoding) or, when empty, the egress IP (ipapi.co,
// cached 24 h in config.weatherAuto). Weather: Open-Meteo current weather_code + visibility, every 20 min.
// Only these three hosts are ever contacted; nothing at all in passive mode or with config.realWeather === false.
import { t } from "../i18n.js";

export const POLL_MS = 20 * 60_000;
export const BACKOFF_MS = Object.freeze([60_000, 5 * 60_000, 20 * 60_000]);
export const IP_TTL_MS = 24 * 3600_000;
export const TIMEOUT_MS = 8000;
export const MAX_CITY = 80;

const FORECAST = "https://api.open-meteo.com/v1/forecast";
const GEOCODE = "https://geocoding-api.open-meteo.com/v1/search";
const IPGEO = "https://ipapi.co/json/";

/** WMO weather code + visibility (m) → { kind: "rain"|"snow"|"fog"|null, fog: "light"|"medium"|"heavy"|null }. */
export function classify(code, visibility) {
  const c = Number(code);
  let kind = null;
  if (c === 45 || c === 48) kind = "fog";
  else if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82) || (c >= 95 && c <= 99)) kind = "rain";
  else if ((c >= 71 && c <= 77) || c === 85 || c === 86) kind = "snow";
  const v = Number(visibility);
  let fog = Number.isFinite(v) && v >= 0 ? (v < 1000 ? "heavy" : v < 3000 ? "medium" : v < 8000 ? "light" : null) : null;
  if (kind === "fog" && !fog) fog = "light";
  // only a fog code is fog (humid cities model 3–8 km most days); rain/snow keep a band only when visibility is truly low
  if (kind !== "fog" && !(v < 3000)) fog = null;
  if (!kind) fog = null;
  return { kind, fog };
}

/** Short Chinese label for the settings status line. */
export const KIND_LABEL = Object.freeze({ rain: "雨", snow: "雪", fog: "雾" });

const finite = (x) => typeof x === "number" && Number.isFinite(x);

// A first-run desktop backend starts before the welcome screen is visible.
export function weatherConfig(config, host) {
  return host === "electron" && config.onboarded !== true ? { ...config, realWeather: false } : config;
}

export class WeatherService {
  /**
   * fetch: (url, {signal}) → Response-like; getConfig(): the live config; saveAuto(entry): persist the IP cache;
   * onChange(state|null); now(): ms; passive: never request.
   */
  constructor({ fetch, getConfig, saveAuto, onChange, now = Date.now, log = () => {}, passive = false, timers = globalThis }) {
    Object.assign(this, { fetchFn: fetch, getConfig, saveAuto, onChange, now, log, passive, timers });
    this.state = null;
    this.timer = null;
    this.gen = 0;
    this.failures = 0;
    this.stopped = false;
    this.ipTried = -Infinity;   // last ipapi.co attempt (success or not): at most one per 24 h
  }
  enabled() { return !this.passive && this.getConfig()?.realWeather !== false; }
  start() { this.refresh(); }
  stop() { this.stopped = true; this.gen++; if (this.timer) this.timers.clearTimeout(this.timer); this.timer = null; }
  /** Query now (start, or settings changed). A run still in flight is superseded: its result is dropped. */
  refresh() {
    if (this.stopped) return Promise.resolve(this.state);
    if (this.timer) { this.timers.clearTimeout(this.timer); this.timer = null; }
    const gen = ++this.gen;
    if (!this.enabled()) { this.#set(null); return Promise.resolve(null); }
    return this.#run(gen);
  }
  async #run(gen) {
    let next = null, ok = false;
    try {
      const loc = await this.#locate();
      if (gen !== this.gen) return this.state;
      const u = `${FORECAST}?latitude=${loc.lat}&longitude=${loc.lon}&current=weather_code,visibility`;
      const cur = (await this.#get(u))?.current;
      if (!cur || !finite(cur.weather_code)) throw new Error(t("天气服务返回的数据不对"));
      next = { ...classify(cur.weather_code, cur.visibility), code: cur.weather_code, place: loc.place, source: loc.source, at: this.now() };
      ok = true;
    } catch (e) {
      this.log("weather failed:", e?.message ?? e);
    }
    if (gen !== this.gen || this.stopped) return this.state;
    if (ok) { this.failures = 0; this.#set(next); } else { this.failures++; this.#set(null); }
    const wait = ok ? POLL_MS : BACKOFF_MS[Math.min(this.failures, BACKOFF_MS.length) - 1];
    this.timer = this.timers.setTimeout(() => { this.timer = null; this.refresh(); }, wait);
    this.timer?.unref?.();
    return this.state;
  }
  async #locate() {
    const cfg = this.getConfig() ?? {};
    const city = typeof cfg.weatherCity === "string" ? cfg.weatherCity.trim().slice(0, MAX_CITY) : "";
    if (city) {
      // the place name comes back in the UI language (config.language, absent = English)
      const lang = cfg.language === "zh" ? "zh" : "en";
      const r = (await this.#get(`${GEOCODE}?name=${encodeURIComponent(city)}&count=1&language=${lang}&format=json`))?.results?.[0];
      if (!r || !finite(r.latitude) || !finite(r.longitude)) throw new Error(t("找不到城市「{city}」", { city }));
      return { lat: r.latitude, lon: r.longitude, place: r.name || city, source: "city" };
    }
    const a = cfg.weatherAuto;
    if (a && finite(a.lat) && finite(a.lon) && finite(a.at) && this.now() - a.at < IP_TTL_MS && this.now() >= a.at) {
      return { lat: a.lat, lon: a.lon, place: a.place ?? "", source: "ip" };
    }
    if (this.now() - this.ipTried < IP_TTL_MS) throw new Error(t("IP 定位今天已试过"));
    this.ipTried = this.now();
    const g = await this.#get(IPGEO);
    if (!g || !finite(g.latitude) || !finite(g.longitude)) throw new Error(t("IP 定位失败"));
    const entry = { lat: g.latitude, lon: g.longitude, place: typeof g.city === "string" ? g.city : "", at: this.now() };
    try { this.saveAuto?.(entry); } catch (e) { this.log("weather cache save failed:", e?.message ?? e); }
    return { lat: entry.lat, lon: entry.lon, place: entry.place, source: "ip" };
  }
  async #get(url) {
    const ctl = new AbortController();
    const t = this.timers.setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const res = await this.fetchFn(url, { signal: ctl.signal, headers: { accept: "application/json" } });
      if (!res?.ok) throw new Error(`HTTP ${res?.status}`);
      return await res.json();
    } finally { this.timers.clearTimeout(t); }
  }
  #set(s) {
    const same = JSON.stringify(s) === JSON.stringify(this.state);
    this.state = s;
    if (!same) this.onChange?.(s);
  }
}
