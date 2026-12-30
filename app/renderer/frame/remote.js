// @ts-check
// An imported theme's scene, seen from the office's page. The theme, the 3D scene and the floor planning run in a sandboxed frame
// (frame/scene.js); here stand objects with createOffice's and FloorPlans' members, so the rest of the page does not know. All words
// between them pass protocol.js.
import { forFrame, fromFrame, knownOf } from "./protocol.js";

/** What the scene hears of a pointer event. */
const INPUT = ["clientX", "clientY", "button", "buttons", "ctrlKey", "metaKey", "shiftKey", "altKey", "deltaX", "deltaY", "deltaMode", "pointerType", "pointerId"];
/** How long a scene may take to be ready and to answer, ms of a window on screen; messages a second it may send (it needs ~120). */
const LOAD_MS = 10000, ANSWER_MS = 5000, FLOOD = 1000;
/** Of the page's time a scene may take HEAVY_MS in each SPAN_MS; a beat of the watch later than LATE_MS is a page that could not move, or a computer that slept: LATES in a row are no sleep. */
const HEAVY_MS = 1000, SPAN_MS = 3000, LATE_MS = 3000, LATES = 3, TOO_MUCH = "it took too much of the office's time";
/** Good beats (about seconds) after which a scene counts as standing. */
const STEADY = 10;
/** Members of the real things that need no answer. */
const OFFICE = ["setView", "glideBy", "modEvent"], PEOPLE = ["expectReplace", "setActive", "setOpen", "summon", "placeAtSpots"];

/**
 * port: a MessagePort to the frame; canvas: the frame's element (its place on screen); onClick(type, detail): "person-click" | "buddies-click" | "sign-click" | "group-click" |
 * "thing-click"; onCursor(cursor): what the pointer should look like; onFail(why): once, and nothing works after it;
 * onSteady(): once, when it has run well for a while.
 * → { office, plans, ready: Promise<meta>, fail(why), input(event), tick() }
 * @param {any} port @param {{ canvas: any, onClick: (type: string, detail: any) => void, onCursor: (cursor: string) => void, onFail: (why: string) => void, onSteady?: () => void, now?: () => number, hidden?: () => boolean }} o
 */
export function overPort(port, { canvas, onClick, onCursor, onFail, onSteady = () => {}, now = () => performance.now(), hidden = () => document.hidden }) {
  const T = /** @type {any} */ (globalThis).THREE, camera = new T.PerspectiveCamera(); camera.matrixAutoUpdate = false;
  let isReady = false, over = false, gen = 0, released = -Infinity, known = knownOf(null), /** @type {any} */ last = null, /** @type {any} */ selected = null, /** @type {any} */ world = null, /** @type {any} */ mods = null;
  /** @type {any} */ let plan = null, /** @type {any} */ current = null, changed = () => {}, /** @type {(meta: any) => void} */ gotReady = () => {};
  const ready = new Promise((r) => { gotReady = r; }), /** @type {any[]} */ queue = [], /** @type {Set<(r: any) => void>} */ areas = new Set(), /** @type {Map<string, string>} */ sent = new Map();
  /** @param {any} m */ const post = (m) => { if (over) return; if (isReady) port.postMessage(m); else queue.push(m); };
  /** @param {string} on @param {string} fn @param {any[]} args */ const call = (on, fn, ...args) => post({ k: "call", on, fn, args });
  /** Only when it differs from what was sent last. @param {string} on @param {string} fn @param {any} arg */
  const tell = (on, fn, arg) => { const now = JSON.stringify(arg ?? null); if (sent.get(fn) !== now) { sent.set(fn, now); call(on, fn, arg); } };
  const learn = () => { known = knownOf({ ...world, mods: mods ?? world?.mods }); if (selected != null && !known.addresses.has(selected)) selected = null; };
  /** @param {string} why */ const fail = (why) => { if (over) return; over = true; port.close?.(); onFail(why); };

  /** @type {Record<string, (m: any) => void>} */
  const on = {
    ready(m) { if (isReady) return; isReady = true; waited = 0; for (const q of queue.splice(0)) port.postMessage(q); gotReady(m.meta); },
    state(m) {
      last = m;
      camera.projectionMatrix.fromArray(m.proj); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      camera.matrixWorld.fromArray(m.world); camera.matrixWorldInverse.copy(camera.matrixWorld).invert(); camera.matrix.copy(camera.matrixWorld); camera.position.setFromMatrixPosition(camera.matrixWorld);
    },
    plan(m) { if (m.gen !== gen) return; plan = m.plan; if (plan) current = plan.machine; changed(); },
    // one click for each release the page itself saw: a theme cannot open drawers under someone who is typing
    click({ type, k, ...detail }) { if (performance.now() - released > 1000) return; released = -Infinity; onClick(`${type}-click`, detail); },
    cursor({ cursor }) { onCursor(cursor); },
    area({ k, ...r }) { for (const f of areas) f(r.error ? { id: r.id, error: "the theme could not show the model" } : r); },
    pong(m) { answered = Math.max(answered, Math.min(m.n, pinged)); },
    failed(m) { fail(`the theme reported: ${m.why || "an error"}`); },
  };
  // the watch: called about once a second (remoteScene). Time counts only while the window is on screen, and a gap (the computer slept) as one beat.
  let beat = now(), waited = 0, pinged = 0, answered = 0, second = now(), many = 0, late = 0, good = 0, span = now(), spent = 0;
  const tick = () => {
    if (over) return;
    const step = now() - beat; beat = now(); if (hidden()) { late = 0; return; }
    if (step > LATE_MS) { if (++late >= LATES) fail(TOO_MUCH); return; }
    late = 0; waited += step;
    if (!isReady) { if (waited >= LOAD_MS) fail("it was not ready within 10 seconds"); return; }
    if (answered >= pinged) { waited = 0; if (++good === STEADY) onSteady(); post({ k: "ping", n: ++pinged }); } else if (waited >= ANSWER_MS) fail("it stopped answering");
  };
  const flood = () => { if (now() - second >= 1000) { second = now(); many = 0; } if (++many > FLOOD) fail("it sent too many messages"); return over; };
  // reading a message is work too: the data is unpacked when it is first asked for. What a click opens is the page's own work.
  port.onmessage = (/** @type {{ data: any }} */ e) => {
    if (over || flood()) return;
    const from = now(); if (from - span >= SPAN_MS) { span = from; spent = 0; }
    const m = fromFrame(e.data, known); if (m && m.k !== "click") on[m.k]?.(m);
    spent += now() - from; if (spent > HEAVY_MS) { fail(TOO_MUCH); return; }
    if (m?.k === "click") on.click(m);
  };

  /** @type {any} */ const people = {
    heads: () => last?.heads ?? [], secretaryHead: () => last?.secretary ?? null,
    where: (/** @type {string} */ a) => last?.recs[a] ?? null, inZone: (/** @type {string} */ id) => Object.values(last?.recs ?? {}).filter((r) => r.zone === id).length,
    get selected() { return selected; },
    select(/** @type {any} */ a) { selected = a != null && known.addresses.has(String(a)) ? String(a) : null; call("people", "select", selected); return selected; },
  };
  for (const fn of PEOPLE) people[fn] = (/** @type {any[]} */ ...a) => call("people", fn, ...a);
  /** @type {any} */ const office = {
    camera, core: { canvas }, people, get plan() { return plan; },
    setSecretary: (/** @type {any} */ s) => tell("office", "setSecretary", s ? { state: s.state ?? null, attention: s.attention === true } : null),
    setMods(/** @type {any} */ list) { mods = list; learn(); tell("office", "setMods", forFrame({ mods: list }).mods); },
    setUsage: (/** @type {any} */ list) => tell("office", "setUsage", forFrame({ usage: list }).usage), setRealWeather: (/** @type {any} */ w) => tell("office", "setRealWeather", forFrame({ weather: w }).weather),
    onAreaResult(/** @type {(r: any) => void} */ f) { areas.add(f); return () => areas.delete(f); },
    /** The ring's search for someone, done beside the scene. */
    seek(/** @type {any[]} */ ...a) { call("office", "seek", ...a); return true; },
    outline: () => null,          // only the welcome tour asks, and it is always in the office's own theme
  };
  for (const fn of OFFICE) office[fn] = (/** @type {any[]} */ ...a) => { call("office", fn, ...a); return true; };
  const plans = {
    get plan() { return plan; }, get current() { return current; }, onChange(/** @type {() => void} */ f) { changed = f; },
    setWorld(/** @type {any} */ w) { world = w; learn(); const { machines, rooms, people: ps, shells, groups } = forFrame(w); tell("plans", "setWorld", { machines, rooms, people: ps, shells, ...(groups ? { groups } : {}) }); changed(); },
    show(/** @type {any} */ m, /** @type {any} */ opts = {}) { const to = m ?? null; if (to !== current) plan = null; current = to; post({ k: "call", on: "plans", fn: "show", args: [to, opts], gen: ++gen }); changed(); },
    hold: (/** @type {boolean} */ on_) => call("plans", "hold", on_), turnPage: () => call("plans", "turnPage"),
    anew() { plan = null; current = null; sent.delete("setWorld"); call("plans", "anew"); }, forget: (/** @type {string} */ a) => { sent.delete("setWorld"); call("plans", "forget", String(a)); },
  };
  /** A pointer event of the page, told to the scene. @param {any} e */
  const input = (e) => { if (e.type === "pointerup" && e.button === 0) released = performance.now(); if (isReady) post({ k: "input", type: e.type, ...Object.fromEntries(INPUT.filter((key) => key in e).map((key) => [key, e[key]])) }); };
  return { office, plans, ready, fail, input, tick };
}

/**
 * Puts the frame into host, under a clear sheet that takes the pointer and tells the scene of it. The frame itself never gets a real press or key:
 * a real one would let its script take the keyboard (BlockingFocusWithoutUserActivation in main.js holds only without one).
 * options: the scene's switches (time, view, perf …); manifest: the theme's.
 * @param {{ host: any, hash: string, manifest: any, options: Record<string, any>, onFail: (why: string) => void, onSteady: () => void }} o
 */
export function remoteScene({ host, hash, manifest, options, onFail, onSteady }) {
  const f = document.createElement("iframe"), sheet = document.createElement("div"), { port1, port2 } = new MessageChannel();
  f.setAttribute("sandbox", "allow-scripts"); f.setAttribute("allow", ""); f.inert = true; f.tabIndex = -1; f.title = "office"; f.src = `shinazabu-scene://${hash}/scene.html`;
  f.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0;pointer-events:none"; sheet.style.cssText = "position:absolute;inset:0;touch-action:none";
  const r = overPort(port1, {
    canvas: sheet, onSteady, onFail: (why) => { f.remove(); sheet.remove(); onFail(why); }, onCursor: (cursor) => { sheet.style.cursor = cursor; },
    onClick: (type, detail) => window.dispatchEvent(new CustomEvent(type, { detail })),
  });
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "pointerleave", "wheel", "contextmenu"]) sheet.addEventListener(type, (/** @type {any} */ e) => {
    if (type === "pointerdown") sheet.setPointerCapture(e.pointerId);          // a drag goes on over the drawers, as in the office's own scene
    if (type === "wheel" || type === "contextmenu") e.preventDefault();
    r.input(e);
  }, { passive: false });
  f.addEventListener("load", () => f.contentWindow?.postMessage({ k: "init", options, manifest }, "*", [port2]), { once: true });
  setInterval(r.tick, 1000);                             // for as long as the page stands: a failed scene ends with a reload
  host.append(f, sheet);
  return { ...r, frame: f };
}
