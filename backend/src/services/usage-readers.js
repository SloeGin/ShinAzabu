// @ts-check
// What is left of the agent subscriptions: how each program's answer (usage-ask.sh) reads, and which three are shown. Only the
// numbers are taken: the answers also carry account ids and plan names, which go nowhere.

/** @typedef {{ span: "5H" | "WK" | "MO", left: number, resetsAt: number | null }} Window left: percent; resetsAt: ms */
/** @typedef {{ app: string, name: string, code: string, icon: string, windows: (Window & { timeLeft: number | null })[], at: number, stale: boolean }} Entry timeLeft: percent of the window's time; less `left` than that: used up early at this pace */

const MIN = 60_000, SHOWN = 3;
/** @type {(v: any) => any} */
const obj = (v) => (v && typeof v === "object" ? v : {});
/** @type {(v: any) => any[]} */
const list = (v) => (Array.isArray(v) ? v : []);
/** Every JSON object the program printed, one a line. @param {unknown} text @returns {any[]} */
function answers(text) {
  return String(text ?? "").split("\n").flatMap((l) => { try { const v = JSON.parse(l); return v && typeof v === "object" && !Array.isArray(v) ? [v] : []; } catch { return []; } });
}
/** An ISO time, or seconds. @param {unknown} v */
function ms(v) { const n = typeof v === "number" ? v * 1000 : typeof v === "string" ? Date.parse(v) : NaN; return Number.isFinite(n) ? n : null; }
/** [the window], or [] when `used` is no number. @param {Window["span"]} span @param {unknown} used percent @param {unknown} resets @returns {Window[]} */
function win(span, used, resets) {
  return typeof used === "number" && Number.isFinite(used) ? [{ span, left: Math.max(0, Math.min(100, Math.round(100 - used))), resetsAt: ms(resets) }] : [];
}

/** @param {unknown} text */
function claude(text) {
  const r = answers(text).find((a) => a.type === "control_response")?.response;
  if (obj(r).subtype !== "success") return null;
  const l = obj(obj(r.response).rate_limits);
  return [...win("5H", obj(l.five_hour).utilization, obj(l.five_hour).resets_at), ...win("WK", obj(l.seven_day).utilization, obj(l.seven_day).resets_at)];
}
/** @param {unknown} text */
function codex(text) {
  const r = answers(text).find((a) => a.id === 2)?.result;
  if (!r || typeof r !== "object") return null;
  const l = obj(r.rateLimitsByLimitId ? obj(r.rateLimitsByLimitId).codex : r.rateLimits), slots = [obj(l.primary), obj(l.secondary)];
  const of = (/** @type {Window["span"]} */ span, /** @type {number} */ mins) => { const w = slots.find((x) => x.windowDurationMins === mins); return w ? win(span, w.usedPercent, w.resetsAt) : []; };
  return [...of("5H", 300), ...of("WK", 10080)];
}
/** @param {unknown} text */
function antigravity(text) {
  const r = answers(text).find((a) => a.status);
  if (r?.status !== "SUCCESS") return null;
  const buckets = list(obj(obj(r.command).data).groups).flatMap((g) => list(obj(g).buckets)).map(obj);
  const of = (/** @type {Window["span"]} */ span, /** @type {string} */ id) => { const b = buckets.find((x) => x.id === id); return b && typeof b.remaining_fraction === "number" ? win(span, 100 * (1 - b.remaining_fraction), b.reset_time) : []; };
  return [...of("5H", "gemini-5h"), ...of("WK", "gemini-weekly")];
}
/** @param {unknown} text */
function kiro(text) {
  const r = answers(text).find((a) => a.id === 3)?.result;
  if (obj(r).success !== true) return null;
  const d = obj(r.data), c = list(d.usageBreakdowns).map(obj).find((b) => b.resourceType === "CREDIT");
  return c && c.hasLimit !== false && c.limit > 0 && typeof c.used === "number" ? win("MO", 100 * c.used / c.limit, d.billingCycleReset) : [];
}

/**
 * parse(what the program printed): its windows; [] for an account without limits; null when that was no answer.
 * @type {{ app: string, name: string, code: string, icon: string, everyMs: number, staleMs: number, parse: (text: unknown) => Window[] | null }[]}
 */
export const READERS = [
  { app: "claude", name: "Claude", code: "CLDE", icon: "claude", everyMs: 5 * MIN, staleMs: 30 * MIN, parse: claude },
  { app: "codex", name: "Codex", code: "CODX", icon: "codex", everyMs: 5 * MIN, staleMs: 30 * MIN, parse: codex },
  { app: "antigravity", name: "Antigravity", code: "AGY", icon: "antigravity", everyMs: 5 * MIN, staleMs: 30 * MIN, parse: antigravity },
  { app: "kiro", name: "Kiro", code: "KIRO", icon: "kiro", everyMs: 30 * MIN, staleMs: 120 * MIN, parse: kiro },
];

/** When the window that ends at `end` began. @param {Window["span"]} span @param {number} end */
function began(span, end) {
  if (span !== "MO") return end - (span === "5H" ? 5 : 7 * 24) * 60 * MIN;
  const d = new Date(end), day = d.getUTCDate(); d.setUTCDate(0);     // the last day of the month before
  if (day < d.getUTCDate()) d.setUTCDate(day);
  return d.getTime();
}
/** @param {Window} w @param {number} now @returns {Entry["windows"][number]} */
function shown(w, now) {
  if (w.resetsAt == null) return { ...w, timeLeft: null };
  if (now >= w.resetsAt) return { ...w, left: 100, timeLeft: null };  // a new window; when it ends is not known yet
  return { ...w, timeLeft: Math.max(0, Math.min(100, Math.round(100 * (w.resetsAt - now) / (w.resetsAt - began(w.span, w.resetsAt))))) };
}

/** The entries to show, tightest first. @param {Map<string, { windows: Window[], at: number }>} readings @param {number} now @returns {Entry[]} */
export function rank(readings, now) {
  const tight = (/** @type {Entry} */ e) => Math.min(...e.windows.map((w) => w.left));
  return READERS.flatMap(({ app, name, code, icon, staleMs }) => {
    const r = readings.get(app);
    if (!r?.windows.length) return [];
    // signed out, or gone in another way: once every window has passed since, nothing of the answer is true any more
    const stale = now - r.at >= staleMs; if (stale && r.windows.every((w) => w.resetsAt != null && now >= w.resetsAt)) return [];
    return [{ app, name, code, icon, windows: r.windows.map((w) => shown(w, now)), at: r.at, stale }];
  }).sort((a, b) => tight(a) - tight(b) || (a.code < b.code ? -1 : 1)).slice(0, SHOWN);
}
