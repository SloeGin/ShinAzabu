// The welcome tour in the renderer: the Tour over the fake world, its coach marks following what is open (forms, the
// quick radial, the space list, drawers, the inbox), the New space folder typed in by itself, the suggested message put
// in the chat's message box; and, back in the real
// office after a welcome launch, the onboarded flag written through the backend.
import { Tour } from "./script.js";
import { bubbleFor } from "./bubbles.js";
import { CoachMarks, makeLocate } from "../ui/tour.js";
import { WELCOME } from "../fakeworld.js";
import * as lines from "./lines.js";
import { AgentViews, memoryStorage } from "../ui/views.js";
import { Drafts, MIN_LEFT_FREE } from "../ui/conversations.js";
import { forgetTermWidth } from "../ui/terminal.js";

/** What the tour types into the New space form's folder field in the space step. */
export const TOUR_FOLDER = "~/workspace/my_office";
const TYPE_MS = 60;

/**
 * onboardFlag(request, status) → { connected() }: sends settings_set { onboarded: true } on the first connection
 * (at once when status is already "connected"); a failure is retried on the next connection; nothing after a success.
 */
export function onboardFlag(request, status) {
  let state = "idle";   // idle | sending | done
  const connected = () => {
    if (state !== "idle") return;
    state = "sending";
    Promise.resolve().then(() => request("settings_set", { settings: { onboarded: true } }))
      .then(() => { state = "done"; }, () => { state = "idle"; });
  };
  if (status === "connected") connected();
  return { connected };
}

/**
 * The welcome world without its office scene (no WebGL, three.js failed): there is nothing to tour, so it finishes at once
 * (the app goes on to the real office) instead of leaving a first launch stuck. → true when it finished. Not a dev
 * --world welcome launch (dev): its finish only reopens the tour, which would finish again, and again.
 */
export function noSceneFinish({ welcome, dev = false, office, finish }) {
  if (!welcome || dev || office) return false;
  finish?.();
  return true;
}

/**
 * What the drawers remember (each agent's view, drafts, terminal widths) and where: localStorage in the real office;
 * in the welcome world memory only, so a tour neither inherits an earlier tour's (Replay) nor leaves any behind.
 * → { storage, views, drafts, forget(address) }
 */
export function drawerMemory({ welcome }) {
  const storage = welcome ? memoryStorage() : globalThis.localStorage;
  const views = new AgentViews({ storage });
  return { storage, views, drafts: new Drafts(storage), forget: (address) => { views.forget(address); forgetTermWidth(address, storage); } };
}

/** What is open now, as bubbleFor's ctx.ui reads it (ui: app.js's ui object, or null before it exists). */
export function uiState(ui) {
  const nr = ui?.newRoom, hr = ui?.hire, a = ui?.panel?.active;
  const formOpen = nr?.isOpen ? "new" : hr?.isOpen ? "hire" : null;
  return {
    formOpen,
    hireRoom: hr?.isOpen ? hr.roomId ?? null : null,
    radialRoom: ui?.radial?.isOpen ? ui.radial.room ?? null : null,
    dockList: !!ui?.dock?.listOpen,
    app: formOpen === "new" ? nr.app.value : formOpen === "hire" ? hr.app.value : null,
    folder: nr?.isOpen ? nr.folder.value : "",
    drawer: a?.address != null ? { address: a.address, view: a.root?.classList?.contains("term-drawer") ? "terminal" : "chat" } : null,
    inboxOpen: !!ui?.inbox?.open,
    folded: (ui?.panel?.panels ?? []).filter((p) => p.root?.classList?.contains("folded")).map((p) => p.address),
  };
}

/**
 * donePick({ tour, host }) → picked(address): the welcome tour's done step ends when their own agent is picked — its
 * sticker, its computer, the inbox (app.js calls picked) or a click on its drawer's folded strip (heard here, captured
 * before the strip unfolds; its × only closes the drawer, so never a pick). No tour: picked does nothing.
 */
export function donePick({ tour, host }) {
  const picked = (address) => { if (tour?.step === "done" && address === tour.own) tour.on({ type: "pick", address }); };
  if (tour) host.addEventListener("click", (e) => {
    const t = e.target;
    if (t?.closest?.(".convo-x")) return;
    const s = t?.closest?.(".convo.folded");
    if (s) picked(s.dataset.address);
  }, true);
  return picked;
}

/** How far a gesture must move the camera before it counts: radians for rotate, a share of the distance for pan / zoom. */
const MOVED = { angle: 0.03, share: 0.02 };
/**
 * watchCamera(controls, send) → stop(): which moves the person makes with the camera, from OrbitControls' start / change /
 * end. OrbitControls sends start only for user input (camera.js's wheel handler sends it too), so setView, glides and
 * damping never count. Each gesture compares the camera now with the camera at its start: the azimuth or the polar angle
 * turned → send("rotate"), the target slid → send("pan"), the distance changed → send("zoom"); each kind once per gesture.
 */
export function watchCamera(controls, send) {
  let from = null, sent = null;
  const pose = () => {
    const c = controls.object.position, t = controls.target;
    const dx = c.x - t.x, dy = c.y - t.y, dz = c.z - t.z, dist = Math.hypot(dx, dy, dz) || 1;
    return { az: Math.atan2(dx, dz), polar: Math.acos(Math.max(-1, Math.min(1, dy / dist))), dist, t: { x: t.x, y: t.y, z: t.z } };
  };
  const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const check = () => {
    if (!from) return;
    const now = pose();
    const moved = {
      rotate: turn(now.az, from.az) > MOVED.angle || Math.abs(now.polar - from.polar) > MOVED.angle,
      pan: Math.hypot(now.t.x - from.t.x, now.t.y - from.t.y, now.t.z - from.t.z) > MOVED.share * from.dist,
      zoom: Math.abs(now.dist - from.dist) > MOVED.share * from.dist,
    };
    for (const k of Object.keys(moved)) if (moved[k] && !sent.has(k)) { sent.add(k); send(k); }
  };
  const start = () => { from = pose(); sent = new Set(); };
  const end = () => { check(); from = null; };
  controls.addEventListener("start", start);
  controls.addEventListener("change", check);
  controls.addEventListener("end", end);
  return () => { controls.removeEventListener("start", start); controls.removeEventListener("change", check); controls.removeEventListener("end", end); };
}

/**
 * startTour({ getWorld, setWorld, ui, office, floors, host, web, finish }) → Tour. ui / office / floors may be getters
 * (app.js's ui exists only after the request and term were wrapped with this tour). finish: once, at the end (Skip on
 * the end bubble, or its end button); the coach marks are gone by then. leftFree(px): what the drawers should leave free
 * on the left for the hint card (at least MIN_LEFT_FREE; more when a big window makes the card wider), on each change.
 */
export function startTour({ getWorld, setWorld, ui, office, floors, host, web = false, weatherNotice = false, finish,
  raf = globalThis.requestAnimationFrame?.bind(globalThis), caf = globalThis.cancelAnimationFrame?.bind(globalThis),
  schedule = (ms, fn) => setTimeout(fn, ms), cancel = clearTimeout, now, leftFree = null }) {
  const get = (x) => (typeof x === "function" ? x() : x);
  let frame = 0, shown = null, typed = false, typing = null, over = false;
  let watched = null, unwatch = null, seen = null;   // the controls being watched; the step / page the last change was
  let flown = false;   // an intro page put the camera on something (zoomed in) and nothing has put it back yet
  const tour = new Tour({ getWorld, setWorld, schedule, cancel,
    finish: () => { over = true; stopTyping(); unwatch?.(); unwatch = null; if (frame) caf?.(frame); frame = 0; coach.hide(); finish?.(); } });
  const locate = makeLocate({ office: () => get(office), doc: host.ownerDocument });
  const coach = new CoachMarks({ host, locate, raf, caf, ...(now ? { now } : {}),
    onNext: () => tour.next(),
    onSkip: () => tour.skip(),   // the end card shows no Skip: its end button is the only way out
    onEnd: () => tour.end(),
  });

  const stopTyping = () => { if (typing) { cancel(typing); typing = null; } };
  // the space step: the New space form's empty folder fills in like a person typing; once per tour, stops when the form
  // closes, the step moves on or the person types over it
  const autotype = (u) => {
    const nr = u?.newRoom;
    if (typed || tour.step !== "space" || !nr?.isOpen || nr.folder.value !== "") return;
    typed = true;
    const field = nr.folder, Ev = field.ownerDocument.defaultView.Event;
    let i = 0;
    const step = () => {
      typing = null;
      if (tour.step !== "space" || !nr.isOpen || field.value !== TOUR_FOLDER.slice(0, i)) return;
      field.value = TOUR_FOLDER.slice(0, ++i);
      field.dispatchEvent(new Ev("input", { bubbles: true }));
      if (i < TOUR_FOLDER.length) typing = schedule(TYPE_MS, step);
    };
    typing = schedule(TYPE_MS, step);
  };

  // the message and find steps: the chat they must write in starts with the suggested line (once per agent; Enter sends it)
  const suggested = new Set();
  const suggest = (u) => {
    const want = tour.step === "message" ? [tour.own, lines.suggestedOwnMessage] : tour.step === "find" ? [WELCOME.colleague, lines.suggestedColleagueMessage] : null;
    const p = u?.panel?.active, box = p?.input;
    if (!want || want[0] == null || p?.address !== want[0] || suggested.has(want[0]) || !box || box.disabled || p.root?.classList?.contains("term-drawer")) return;
    suggested.add(want[0]);
    if (box.value !== "") return;
    box.value = want[1];
    box.dispatchEvent(new box.ownerDocument.defaultView.Event("input", { bubbles: true }));
  };

  // the camera lesson: real input on the office's controls (they exist once the scene does)
  const watch = () => {
    const c = get(office)?.controls;
    if (!c || c === watched || typeof c.addEventListener !== "function") return;
    unwatch?.(); watched = c;
    unwatch = watchCamera(c, (kind) => tour.on({ type: "camera", kind }));
  };

  // the intro flies the camera to what each page shows (setView: not input, so never a tick in the camera lesson); the
  // blog agent is held at its desk meanwhile, so the camera aims at its seat (where it is walking to), not where it is now
  const fly = (page) => {
    const o = get(office), plan = get(floors)?.plan;
    if (!o?.setView) return;
    const seat = (a) => { const s = plan?.seats?.[a]; return s?.pos ? { x: s.pos[0], z: s.pos[1] } : null; };
    const where = (a) => { const w = o.people?.where?.(a); return w ? { x: w.x, z: w.z } : null; };
    let at = null;
    if (page === 2) { const p = plan?.zones?.[WELCOME.blogRoom]?.sign?.pos; at = p ? { x: p[0], z: p[1] } : null; }
    else if (page === 3) at = seat(WELCOME.blogAgent) ?? where(WELCOME.blogAgent);
    else if (page === 4) at = seat(WELCOME.blogShell) ?? where(WELCOME.blogShell);
    else if (page === 5) { o.setView("default"); flown = false; return; }
    if (at) { o.setView("person", at); flown = true; }
  };
  const hold = () => get(office)?.people?.summon?.(WELCOME.blogAgent);

  // what happens once as a step (or an intro page) begins
  const began = () => {
    const at = `${tour.step}:${tour.page}`;
    if (at === seen) return;
    seen = at;
    // a hands-on step's ring comes in from the whole window: the mask is gone, now it is their turn
    if (tour.step !== "welcome") coach.shrink();
    if (tour.step === "welcome") { hold(); fly(tour.page); }
    // out of the intro (Skip on a zoomed-in page) with the camera still on something: back to the default view
    else if (flown) { flown = false; get(office)?.setView?.("default"); }
    // find: the message box they just sent from lets go of the keyboard, so holding Space shows the name tags
    if (tour.step === "find") {
      const a = host.ownerDocument.activeElement;
      if (a && a !== host.ownerDocument.body && a.closest?.(".convo")) a.blur?.();
    }
  };

  const refresh = () => {
    if (over) return;
    const u = get(ui);
    began(); watch();
    // close and tidy: how many drawers are open (a strip folded from one still has its ×), every look
    if (tour.step === "close" || tour.step === "tidy") { tour.on({ type: "drawers", open: (u?.panel?.panels ?? []).length }); if (over) return; }
    autotype(u); suggest(u);
    const w = getWorld() ?? {};
    const roomNames = Object.fromEntries((w.rooms ?? []).map((r) => [r.id, r.name]));
    const b = bubbleFor({ step: tour.step, page: tour.page },
      { own: tour.own, shell: tour.shell, ownRoom: tour.ownRoom, stray: tour.stray, web, weatherNotice, roomNames, camera: tour.camera, ui: uiState(u) });
    const key = JSON.stringify(b);
    if (key !== shown) { shown = key; coach.show(b); room(); }
  };
  // the hint card's room on the left: read when a bubble shows and when the window changes size
  let roomPx = null;
  const room = () => {
    const px = coach.cardRoom();
    if (px == null || !leftFree) return;
    const want = Math.max(MIN_LEFT_FREE, px);
    if (want !== roomPx) { roomPx = want; leftFree(want); }
  };
  host.ownerDocument.defaultView?.addEventListener("resize", () => { if (!over) room(); });
  // the overlay never breaks the tour: its change listeners run inside the fake ops the forms and drawers wait on
  tour.onChange(() => { try { refresh(); } catch (e) { console.error("tour overlay:", e); } });
  // what is open changes without telling the tour (forms, radial, drawers, inbox): looked at every frame
  const loop = () => { frame = raf?.(loop) || 0; refresh(); };
  frame = raf?.(loop) || 0;
  refresh();
  return tour;
}
