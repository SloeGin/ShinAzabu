import { Backend } from "./backend.js";
import { Store } from "./store.js";
import { renderDebug } from "./debug.js";
import { createOffice } from "./scene/office.js";
import { Floors } from "./floors.js";
import { THEMES } from "./themes/index.js";
import { themeId, savedTheme, saveTheme, syncChoices } from "./theme-choice.js";
import { remoteScene } from "./frame/remote.js";
import { whyText } from "./ui/theme-picker.js";
import { fakeWorld, withWalkIn, fakeOps, fakeTerm, withManifests, fakeMods, fakeUsage, fakeAsk, fakeTrouble, buddiesAt } from "./fakeworld.js";
import { parseFloor } from "./scene/bounds.js";
import { createMarkdown } from "./ui/markdown.js";
import { Conversations, whenPerson, MIN_LEFT_FREE } from "./ui/conversations.js";
import { isModAddress } from "./ui/modpanel.js";
import { termClient } from "./ui/terminal.js";
import { InboxView, describe } from "./ui/inbox.js";
import { ShownAsks } from "./ui/told-ask.js";
import { escCloses, drawerSwitch, drawerMove, caretToEnd, drawerFlip, drawerFold, drawerFoldAll, caretJump, flipKey, modKeyEvent } from "./ui/keys.js";
import { NewRoomForm, HireForm, WELCOME_APPS } from "./ui/new_room.js";
import { NewFloorForm } from "./ui/new_floor.js";
import { PortsPanel, ShownSync, shownRoom } from "./ui/ports.js";
import { SettingsForm, formValues } from "./ui/settings.js";
import { Attention } from "./ui/attention.js";
import { NameTags, typingTarget, takesSpace } from "./ui/nametags.js";
import { QuickRadial } from "./ui/radial.js";
import { NewGroupForm } from "./ui/new_group.js";
import { isTransport } from "./ui/dialog.js";
import { Dock, Toasts } from "./ui/dock.js";
import { SECRETARY, secretaryFigure, secretaryPick } from "./secretary.js";
import { can } from "./source.js";
import { known } from "./theme-supports.js";
import { GroupPanel } from "./ui/group-panel.js";
import { gathered } from "./groups.js";
import { SourceCard } from "./ui/source-card.js";
import { t, lang, saveLang } from "./i18n.js";
import { tourOps } from "./tour/ops.js";
import { tourTerm } from "./tour/term.js";
import { startTour, onboardFlag, noSceneFinish, drawerMemory, donePick } from "./tour/run.js";

const ov = window.shinazabu.sceneOverrides ?? {};
// the welcome tour's world (first launch, Replay, the web page): its own floor label and forms' apps
const welcome = ov.world === "welcome", localLabel = welcome ? t("欢迎") : null;
/** The office's look and floor plan; the scene and the plans must share one. */
let called = null, regather = () => {};                 // the group whose chat is open: its members are at its table (groups.js gathered)
let refused = null;                                      // { id, why }: the imported theme that was wanted and stays off
const themeDir = typeof ov.themedir === "string" ? ov.themedir : null;   // --theme-dir: the theme kit's preview of a folder
const imported = welcome ? null : await openImported(themeDir ?? ov.theme ?? savedTheme());
/** The scene of an imported theme, in its frame (a hoisted function), or null: one of the office's own, or it stays off. */
async function openImported(id) {
  if (typeof id !== "string" || Object.hasOwn(THEMES, id) || !window.shinazabu.themeStart) return null;
  // told here as well: were main's note of a failure not kept, the page would reload for ever
  const failed = themeDir ? null : (() => { try { return JSON.parse(sessionStorage.getItem("shinazabu.failed")); } catch { return null; } })();
  const { hash, manifest, off } = failed?.id === id ? { off: failed.why } : await window.shinazabu.themeStart(id).catch((e) => ({ off: String(e?.message ?? e) }));
  if (!hash) { refused = { id, why: off }; console.warn(`theme ${id} stays off: ${off}`); return null; }
  const scene = remoteScene({ host: document.getElementById("office"), hash, manifest, options: ov, onSteady: () => window.shinazabu.themeUp(hash), onFail: (why) => { if (themeDir) { window.__themeFailed = true; console.error(`THEME FAILED ${why}`); return; } console.error(`theme failed: ${why}`); try { sessionStorage.setItem("shinazabu.failed", JSON.stringify({ id, why })); } catch { /* blocked */ } window.shinazabu.themeFailed(hash, why).catch(() => {}).then(() => location.reload()); } });
  const meta = await scene.ready;
  return { scene, theme: { id: manifest.id, name: manifest.name, supports: known(manifest.supports), ...meta } };
}
const theme = imported ? imported.theme : THEMES[themeId({ themes: THEMES, override: ov.theme, world: ov.world, saved: savedTheme() })];
const store = new Store();
const backend = new Backend({ getBackend: () => window.shinazabu.getBackend() });
const el = document.getElementById("debug");
let status = "reconnecting…";

const render = () => renderDebug(el, store.state, status);
// a new world always resets the store; F5: people already on screen keep their sticker, nobody re-walks in
backend.on("world", (s) => { if (!fakeWorld(ov.world)) window.__office?.people?.expectReplace(); store.setWorld(s); ui?.reconnected(); });
backend.on("patch", (ops) => store.apply(ops));
// The saved language and theme live in the backend config (settings_set); localStorage is only the copy read at startup. If
// they differ (a config edited by hand, another window), adopt the backend's and reload once (theme-choice.js).
let choicesChecked = false;
const checkChoices = () => {
  if (choicesChecked || fakeWorld(ov.world)) return;
  choicesChecked = true;
  let session = null; try { session = sessionStorage; } catch { /* blocked */ }
  syncChoices({ config: () => backend.request("settings_get", {}), shown: { language: lang(), theme: theme.id }, themes: THEMES, session, fixed: ov.theme === theme.id, imported: (id) => !!window.shinazabu.themeStart && id !== refused?.id,
    save: (k, v) => (k === "theme" ? saveTheme(v) : saveLang(v)), reload: () => location.reload() }).catch(() => { choicesChecked = false; });
};
// back from the welcome tour: the onboarded flag goes through the backend, which owns config.json
const onboard = ov.onboard === "1" && !fakeWorld(ov.world) ? onboardFlag((op, a) => backend.request(op, a), backend.status) : null;
backend.on("status", (s) => { status = s === "connected" ? "connected" : "reconnecting…"; render(); if (s === "connected") { checkChoices(); onboard?.connected(); } });
store.on("change", render);
window.shinazabu.onBackendRestart(() => backend.reconnect());
// a file dropped anywhere but a conversation must not navigate the window to it
for (const t of ["dragover", "drop"]) window.addEventListener(t, (e) => { if (!e.defaultPrevented) e.preventDefault(); });
window.addEventListener("keydown", (e) => { if (e.key === "F1") { el.hidden = !el.hidden; e.preventDefault(); } });
render();
// a fake world (--world demo | busy) has no backend process (app/mode.js): never wait for one
if (!fakeWorld(ov.world)) backend.connect();

// The office diorama is the main view; if WebGL or the vendored three.js fails, fall back to the debug panel.
try {
  window.__office = imported ? imported.scene.office : createOffice(document.getElementById("office"), ov, theme);
} catch (e) {
  console.error("office scene failed:", e);
  el.hidden = false;
}
noSceneFinish({ welcome, dev: ov.dev === "1", office: window.__office, finish: () => window.shinazabu.finishWelcome?.() });
/** Mod area model load results: id → { fits } | { error } (Settings shows why a model is not in the office). */
const areaResults = new Map();
window.__areaResults = areaResults;
// F4: one floor per machine, desk-pod zones from the world (or a fake world: --world demo | busy)
if (window.__office) {
  const fb = parseFloor(ov.floor);
  const floors = new Floors({
    theme, plans: imported?.scene.plans, office: window.__office, host: document.getElementById("floors"), fade: document.getElementById("floorfade"),
    notice: document.getElementById("floornotice"), storage: welcome ? null : localStorage,
    minFloor: fb ? { w: fb.maxX - fb.minX, d: fb.maxZ - fb.minZ } : null,
    machine: typeof ov.machine === "string" ? (ov.machine === "local" ? null : ov.machine) : undefined,
    selection: () => (window.__ui?.panel?.isOpen ? window.__ui.sceneAddress(window.__ui.panel.address) : null),
    onAdd: welcome ? null : () => window.__ui?.addFloor?.(), canAdd: () => can(fake ?? store.state, "machines"),   // the ＋ after the floor tabs (none on the welcome floor: no other floors)
    localLabel,
  });
  window.__floors = floors;
  let fake = fakeWorld(ov.world);
  // the mod kit's preview (--mod-dir): only that mod, in the near plot, in --mod-state with --mod-unread messages
  if (fake && typeof ov.mod === "string") fake = { ...fake, mods: fakeMods({ id: ov.mod, slot: ov.modslot, state: ov.modstate ?? "idle", unread: Number(ov.modunread) || 0 }) };
  if (fake && ov.idle === "spots") fake = { ...fake, people: fake.people.map((p) => (p.kind === "terminal" ? p : { ...p, state: "idle" })) };
  if (fake && typeof ov.realweather === "string") {
    const [kind, fog] = ov.realweather.split(":");
    fake = { ...fake, weather: { kind: ["rain", "snow", "fog"].includes(kind) ? kind : null, fog: fog || null, place: "Test", source: "city", at: Date.now() } };
  }
  if (fake && typeof ov.ask === "string") fake = fakeAsk(fake, ov.ask);
  if (fake && ov.trouble !== undefined) fakeTrouble();
  if (fake && typeof ov.usage === "string") fake = { ...fake, usage: fakeUsage(ov.usage) };
  window.__fakeWorld = fake;
  const show = () => { try { window.__office.setSecretary(secretaryFigure(fake ?? store.state)); floors.setWorld(gathered(fake ?? store.state, called)); } catch (e) { console.error("floors failed:", e); } window.__ui?.refresh(); };
  regather = () => { try { floors.setWorld(gathered(fake ?? store.state, called)); } catch (e) { console.error("floors failed:", e); } };
  // F7: fake new_room / hire add to the fake world (the new zone appears, the person walks in); fake mod ops change its mods
  window.__setFakeWorld = (w) => { if (!fake) return; fake = w; window.__fakeWorld = w; syncMods(); show(); };
  if (!fake) store.on("change", show);
  // real weather (backend state.weather; a fake world can carry its own for shots)
  const syncWeather = () => window.__office?.setRealWeather?.((fake ?? store.state)?.weather ?? null);
  if (!fake) store.on("change", syncWeather);
  syncWeather();
  // what is left of the agent subscriptions (backend state.usage), for a theme that shows it
  const syncUsage = () => window.__office?.setUsage?.((fake ?? store.state)?.usage ?? []);
  if (!fake) store.on("change", syncUsage);
  syncUsage();
  // mod areas: world mods → every floor's near plot / meeting room; one-shot area triggers from the backend. Load
  // results (fits or error) are kept per mod for Settings; nothing is sent to the backend.
  window.__office.onAreaResult((r) => { areaResults.set(r.id, r.error ? { error: r.error } : { fits: r.fits }); if (window.__ui?.settings?.isOpen) window.__ui.settings.renderMods(); });
  // (patches change the world in place, so every change is passed on; setMods only acts on what differs)
  const syncMods = () => window.__office?.setMods((fake ?? store.state)?.mods ?? []);
  if (!fake) store.on("change", syncMods);
  syncMods();
  // a fake world's mods (examples/mods, served by the main process in fake-world mode) get their area from mod.json
  if (fake?.mods?.length) {
    const ids = fake.mods.map((m) => m.id);
    Promise.all(ids.map((id) => fetch(`shinazabu-mod://${id}/mod.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null)))
      .then((list) => window.__setFakeWorld(withManifests(fake, Object.fromEntries(ids.map((id, i) => [id, list[i]])))));
  }
  backend.on("mod_event", (m) => { if (typeof m?.id === "string" && typeof m?.event === "string") window.__office?.modEvent(m.id, m.event, m.count); });
  show();
  // the made-up bots' buddies finish, fail and come, a step every 3 s
  if (fake && ov.world === "bots") { let step = 0; setInterval(() => { fake = buddiesAt(fake, ++step); window.__fakeWorld = fake; show(); }, 3000); }
  // F5 shots: --walkin <ms> adds a person to the fake world after that long (they walk in from the elevator);
  // --focus <address> puts the camera close on that person's seat (--focus @x,z: on that floor point)
  if (fake && Number(ov.walkin) > 0) setTimeout(() => { fake = withWalkIn(fake); window.__fakeWorld = fake; show(); }, Number(ov.walkin));
  if (fake && ov.idle === "spots") setTimeout(() => window.__office?.people?.placeAtSpots(), 300);
  if (themeDir) setTimeout(() => { if (!window.__themeFailed) console.warn(`THEME READY ${themeDir}`); }, 1500);
  if (typeof ov.focus === "string") setTimeout(() => {
    const plot = /^plot:(near|meeting)$/.exec(ov.focus)?.[1];   // --focus plot:near: close on that mod plot's centre
    const pr = plot && floors.plan?.modSlots[plot].plot;
    if (pr) { window.__office.setView("person", { x: (pr.x0 + pr.x1) / 2, z: (pr.z0 + pr.z1) / 2 }); return; }
    const at = /^@(-?[\d.]+),(-?[\d.]+)$/.exec(ov.focus);   // --focus @x,z: a point on the floor (floor-local, metres)
    if (at) { const c = floors.plan?.center ?? { x: 0, z: 0 }; window.__office.setView("person", { x: +at[1] + c.x, z: +at[2] + c.z }); return; }
    const seats = floors.plan?.seats ?? {}, s = ov.focus === "desk" ? Object.values(seats)[0] : seats[ov.focus];   // --focus desk: anybody's
    if (s) window.__office.setView("person", { x: s.pos[0], z: s.pos[1] }); else console.warn(`focus: no seat for ${ov.focus}`);
  }, 300);
}
window.__backend = backend; window.__store = store;

// ---- F6: conversation panel + inbox ----
// A fake world (--world demo | busy) also gets fake ops: shots never send keys or text to a live terminal.
const fakeState = () => window.__fakeWorld ?? null;
const ui = (() => {
  const getState = () => fakeState() ?? store.state;
  // (a fake world's hello-fax gets a new fax every minute, as its process would every few; not during --perf)
  // what the drawers leave free on the left while the tour runs: its hint card's room (grows with a big window)
  let tourLeft = MIN_LEFT_FREE, panel = null;
  // the welcome world runs the tour: it hears the fake ops and drives the fake terminals (one tourTerm per tour)
  const tour = fakeState() && welcome ? startTour({ getWorld: fakeState, setWorld: (w) => window.__setFakeWorld?.(w), ui: () => window.__ui,
    office: () => window.__office, floors: () => window.__floors, host: document.getElementById("ui"), web: ov.web === "1", weatherNotice: ov.weatherNotice === "1",
    leftFree: (px) => { tourLeft = px; if (panel) panel.minLeftFree = px; },
    finish: () => { if (panel) panel.minLeftFree = 0; window.shinazabu.finishWelcome?.(); } }) : null;
  const fakeRequest = fakeState() ? fakeOps(getState, undefined, {
    setWorld: (w) => window.__setFakeWorld?.(w), toast: (t) => toasts?.show(t),
    modPanel: (id, msg) => panel.deliverMod(id, msg), modEvent: (id, event, count) => window.__office?.modEvent(id, event, count),
    modEvery: ov.perf || ov.mod || welcome ? 0 : 60_000,
  }) : null;
  const request = tour ? tourOps(fakeRequest, tour) : fakeRequest ?? ((op, args) => backend.request(op, args));
  let toasts = null;
  const connected = () => !!fakeState() || backend.status === "connected";
  const host = document.getElementById("ui");
  const people = () => window.__office?.people;
  // office terminals: a fake world's echoing shell for shots, else term_* over the backend socket
  const term = tour ? tourTerm(fakeTerm(), tour) : fakeState() ? fakeTerm() : termClient(backend);
  // the view (chat / terminal) an agent never opened before starts in: Settings, read when the backend connects
  // and the chat history kept (a change re-reads the open chats' posts)
  let agentView = "chat", chatHistory = null;
  const loadAgentView = () => Promise.resolve(request("settings_get", {})).then((c) => { ({ agentView, chatHistory } = formValues(c)); }, () => {});
  if (connected()) loadAgentView();   // a fake world, or a backend that connected before this ran
  backend.on("status", (s) => { if (s === "connected" && !fakeState()) loadAgentView(); });
  /** Whom a drawer's address is in the scene: a mod nobody (null), the secretary (their terminal's address in the chat) their figure. */
  const sceneAddress = (a) => (a == null || isModAddress(a) ? null : panel.isSecretary(a) ? SECRETARY : a);
  // F6+: several conversations (and terminal drawers) side by side; the active one's person is selected in the scene
  // the welcome world remembers views, drafts and widths in memory only: nothing carries between tours or into the office
  const { storage, views, drafts, forget: forgetMemory } = drawerMemory({ welcome });
  panel = new Conversations({
    host, getState, request, connected, markdown: createMarkdown(window), term, views, drafts, storage, defaultView: () => agentView, localLabel, onGroup: (id) => openGroup(id),
    onTermActive: (a) => people()?.setActive?.(a),
    // a mod's panel ("mod:<id>") is never a person: the scene's selection stays as it is
    onActivate: (a) => { if (!isModAddress(a)) people()?.select(sceneAddress(a)); },
    onClose: (a, next) => { const was = sceneAddress(a); if (was != null && people()?.selected === was) people().select(sceneAddress(next)); },
    onOpen: (open) => people()?.setOpen?.(open.filter((a) => !isModAddress(a))),   // an open drawer keeps its agent at the desk
    onModFocus: (on) => window.shinazabu?.setModFocus?.(on),   // a mod page has the focus: main catches (Shift+)Cmd+←/→ and Esc (onModKey)
    // while the welcome tour runs the drawers leave the left free for its hint card; a real office folds only for room
    minLeftFree: tour ? tourLeft : 0,
    // the switches that let the secretary read a space, with the keyboard on the first one
    onSpaces: () => { dock.toggleList(true); (dock.list.querySelector('button[data-act="sec"]') ?? dock.roomsBtn).focus(); },
  });
  panel.onLeft = (name) => toasts?.show({ title: t("{name} 离开了", { name }), body: t("TA 已经不在 Orca 里了。") });   // their drawer was open
  // forgetMemory(address): gone for good (dismissed, or its space closed): nothing kept for it — its view, its terminal's width
  // a mod's messages to its panel (dropped when its panel is not open)
  backend.on("mod_panel", (m) => { if (typeof m?.id === "string") panel.deliverMod(m.id, m.msg); });
  /** A mod's panel: from an inbox entry (entryId), its area's entry object, or the reception computer's radial. */
  const openMod = (address, entryId) => panel.open(address, { entryId });
  const isTerminal = (address) => (getState().shells ?? []).some((s) => s.address === address && s.embedded);
  /** An office terminal's drawer (its desk's monitor, management, a hired shell). */
  const openTerminal = (address) => { people()?.select(address); return panel.open(address, { kind: "terminal" }); };
  // opening someone's conversation (sticker, computer, inbox) also calls them back to their desk if they are wandering;
  // an office terminal's address opens its terminal drawer instead; → the drawer
  // the welcome tour's done step: their own agent picked (its sticker, its computer, the inbox, its folded strip) ends it
  const picked = donePick({ tour, host });
  // the secretary (their figure, the inbox, a notification): their panel, on every floor alike and with no camera move
  const openSecretary = () => panel.openSecretary(secretaryPick(getState()));
  const openPerson = (address) => {
    if (panel.isSecretary(address)) return openSecretary();
    picked(address);
    if (isTerminal(address)) return openTerminal(address);
    people()?.select(address); people()?.summon?.(address); return panel.open(address);
  };
  /** A mod's inbox entry picked (inbox row, or a notification that names it). */
  const pickModEntry = (id, entryId) => {
    Promise.resolve().then(() => request("mod_inbox_pick", { id, entryId })).catch(() => {});   // the mod learns its entry was picked; the panel opens regardless
    openMod("mod:" + id, entryId);
  };
  /** Inbox pick: switch to the person's floor if needed, put the camera on them, select them and open the panel. */
  const focusPerson = (address, entryId) => {
    if (isModAddress(address)) { if (entryId === undefined) openMod(address); else pickModEntry(address.slice(4), entryId); return; }   // a mod's notification: its panel, no camera move
    if (panel.isSecretary(address)) { openSecretary(); return; }
    picked(address);
    const floors = window.__floors, office = window.__office;
    const { machine } = describe(getState(), address);
    const look = () => {
      const away = (gathered(getState(), called).people ?? []).some((p) => p.address === address && p.at != null);   // called to a group's place: not at the desk, nor on the way there
      const s = away ? null : floors?.plan?.seats?.[address], w = office?.people?.where(address);
      const at = s ? { x: s.pos[0], z: s.pos[1] } : w ? { x: w.x, z: w.z } : null;
      // keep the person clear of the drawers on the right and the secretary's panel on the left: in the middle between them
      if (at) office.setView("person", { ...at, shiftX: panel.viewShift(address) });
      openPerson(address);
    };
    if (floors && (floors.current ?? null) !== (machine ?? null) && floors.switchTo(machine)) setTimeout(look, 600); else look();
  };
  const groupPanel = new GroupPanel({ host, getState, request, connected, onPerson: (address, chat) => { openPerson(address); if (chat) panel.showChat(address, chat); }, markdown: createMarkdown(window), onCall: (id) => { if (called !== id) { called = id; regather(); } }, onLink: () => orcaActions.linkFirst() });
  /** A group's panel (its place, a chat of it, the space list). The camera stays where it is. */
  const openGroup = (id) => {
    closeForms(); ports.close(); dock.toggleList(false); dock.update(); groupPanel.open(id);
  };
  // what only Orca's own window does, and what it needs first
  const inOrca = async (op, args, title, body) => {
    let error = null; try { const r = await request(op, args); if (r?.ok === false) error = r.error ?? ""; } catch (e) { error = isTransport(e) ? t("Orca 没有回应，请自己打开 Orca") : e.message; }
    toasts.show(error === null ? { title, body } : { level: "error", title, body: error });
  };
  const orcaActions = {
    newBot: () => inOrca("orca_open", {}, t("在 Orca 里新建 bot"), t("建好后，TA 会自己来办公室。")),
    fire: (address) => { const p = (getState().people ?? []).find((x) => x.address === address); const chat = p?.chats?.[0]?.id; inOrca(chat ? "reveal" : "orca_open", chat ? { address, chat } : {}, t("在 Orca 里删除 {name}", { name: p?.name ?? "" }), t("删除后不能恢复，TA 会从办公室离开。")); },
    linkFirst: () => { closeForms(); settings.open(); settings.showTab("source"); settings.source.askLink(); },
  };
  const newGroup = new NewGroupForm({ host, getState, request, connected, toast: (x) => toasts.show(x), onCreated: () => toasts.show({ title: t("组群建好了"), body: t("桌子马上就摆出来。") }) });
  const inbox = new InboxView({ host, onPick: focusPerson, localLabel, onPickMod: pickModEntry });

  // ---- F7: new space, hire (an agent or an office terminal), ports, settings ----
  toasts = new Toasts({ host });
  backend.on("toast", (t) => toasts.show(t));
  const floorNow = () => window.__floors?.current ?? null;
  const hex = (n) => (typeof n === "number" ? "#" + n.toString(16).padStart(6, "0") : typeof n === "string" ? n : null);
  /** Put the camera on a space's rug (switching floors first if needed). */
  const lookAt = (roomId, { tries = 0 } = {}) => {
    const floors = window.__floors, office = window.__office;
    const room = (getState().rooms ?? []).find((r) => r.id === roomId);
    if (!floors || !office) return;
    const m = room ? room.machine ?? null : (roomId.includes("/") ? roomId.slice(0, roomId.indexOf("/")) : null);
    if ((floors.current ?? null) !== m) { if (floors.switchTo(m) || floors.switching) setTimeout(() => lookAt(roomId, { tries }), 650); return; }
    const z = floors.plan?.zones?.[roomId];
    // a new space shows up with the next world change: wait for its zone (up to ~10 s)
    if (!z) { if (tries < 50) setTimeout(() => lookAt(roomId, { tries: tries + 1 }), 200); return; }
    office.setView("desks", { x: (z.rect.x0 + z.rect.x1) / 2, z: (z.rect.z0 + z.rect.z1) / 2 });
  };
  const apps = welcome ? WELCOME_APPS : undefined;
  const awaitAgent = (address, hired = false) => whenPerson(getState, address, (a) => {
    if (hired) toasts.show({ title: t("招到人了"), body: t("终端 {address}", { address: a }) });
    openPerson(a);
  }, {
    onTimeout: (a) => toasts.show({ title: t("智能体尚未就绪"), body: t("请在 Herdr 中检查终端 {address}", { address: a }) }),
  });
  const newRoom = new NewRoomForm({
    host, request, connected, getState, apps, localLabel,
    onCreated: (r, args) => {
      toasts.show({ title: t("空间建好了"), body: `${args.machine ?? localLabel ?? t("本机")} · ${args.name || args.folder}` });
      if (r?.room) lookAt(r.room);
      if (args?.app === "shell" && r?.address) openTerminal(r.address);   // a new space with just a shell: its terminal drawer
      else if (r?.address) awaitAgent(r.address);   // a new agent: its conversation, once it is in the world
    },
  });
  const hire = new HireForm({
    host, request, connected, getState, apps, localLabel,
    onHired: (r, args) => {
      if (args?.app === "shell" && r?.address) { openTerminal(r.address); return; }   // Hire → Shell: the office terminal opens in its drawer
      if (r?.address) awaitAgent(r.address, true);   // the new agent's conversation opens once it is in the world (the camera stays)
    },
  });
  /** Show a machine's floor once it is in the world (machine.list refreshes right after the add; up to ~15 s). */
  const goFloor = (name, tries = 0) => {
    const floors = window.__floors;
    if (!floors) return;
    const known = (getState().machines ?? []).some((m) => m.name === name);
    if (known) { floors.switchTo(name); return; }
    if (tries < 30) setTimeout(() => goFloor(name, tries + 1), 500);
  };
  const newFloor = new NewFloorForm({
    host, request, connected,
    onAdded: (r) => { toasts.show({ title: t("新楼层加好了"), body: `${r?.name ?? ""}${r?.target && r.target !== r.name ? ` · ${r.target}` : ""}` }); if (r?.name) goFloor(r.name); },
  });
  // the themes folder; a theme agreed to (again) may start again in this session
  const imports = window.shinazabu.themeList ? { list: () => window.shinazabu.themeList(), folder: () => window.shinazabu.themeFolder(), pick: async (id) => { const a = await window.shinazabu.themePick(id); if (a === "use") try { sessionStorage.removeItem("shinazabu.failed"); } catch { /* blocked */ } if (a?.check) { const r = await request("theme_review", { folder: a.check }); if (r?.address) awaitAgent(r.address, true); } return a; } } : null;
  if (refused) {
    let told = null; const now = JSON.stringify(refused); try { told = sessionStorage.getItem("shinazabu.told"); sessionStorage.setItem("shinazabu.told", now); } catch { /* blocked: said at each load */ }
    if (told !== now) toasts.show({ title: t("主题“{id}”没有打开，先用麻布办公室", { id: refused.id }), body: whyText(refused.why, { words: false }) });
  }
  const replay = !fakeState() && window.shinazabu.replayWelcome ? () => window.shinazabu.replayWelcome() : null;
  const settings = new SettingsForm({ host, theme, imports, request, connected, getState, replay, weather: () => getState()?.weather ?? null, mods: () => getState()?.mods ?? [], areaResults: () => areaResults, onSaved: (v) => {
    agentView = v.agentView;
    if (v.chatHistory !== chatHistory) { chatHistory = v.chatHistory; panel.refreshPosts(); }
    toasts.show({ title: t("设置已保存") });
  } });
  store.on("change", () => { if (settings.isOpen) { settings.refreshWeather(); settings.source.sync(); } });
  const sourceCard = new SourceCard({ host, getState, start: () => request("orca_start", {}) });
  const shown = new ShownSync(request);
  const asks = new ShownAsks(request, () => document.visibilityState === "visible", (address) => panel.viewOf(address)), syncAsks = () => { if (!fakeState()) asks.sync(store.state); };
  store.on("change", syncAsks); backend.on("world", () => { asks.forget(); syncAsks(); }); document.addEventListener("visibilitychange", syncAsks); syncAsks();
  const ports = new PortsPanel({ host, getState, request, connected, getFloor: floorNow, onRoom: () => syncShown() });
  const syncShown = () => shown.sync(shownRoom(getState(), floorNow(), ports.isOpen ? ports.roomId : null));
  const dock = new Dock({
    host, getState, getFloor: floorNow, request, connected, localLabel,
    zoneColor: (id) => hex(window.__floors?.plan?.zones?.[id]?.color),
    actions: {
      newFloor: () => { closeForms(); newFloor.open(); },
      forget: (address) => { window.__floors?.forget(address); forgetMemory(address); },
      roomClosed: (addresses) => addresses.forEach(forgetMemory),
      newRoom: (machine) => { closeForms(); newRoom.open({ machine }); },
      hire: (id) => { closeForms(); hire.open(id); },
      ports: (id) => ports.open(id),
      portsOpen: () => ports.isOpen,
      closePorts: () => ports.close(),
      settings: () => { closeForms(); settings.open(); if (attention.list.length) settings.goTo(attention.list[0].tab); },
      settingsOpen: () => settings.isOpen,
      closeSettings: () => settings.close(),
      look: (id) => lookAt(id),
      openPerson: (a) => focusPerson(a),
      group: (id) => openGroup(id),
      newGroup: () => { closeForms(); newGroup.open(); }, newBot: orcaActions.newBot, linkFirst: orcaActions.linkFirst, toast: (x) => toasts.show(x),
      openTerminal: (a) => focusPerson(a),   // the camera goes to its desk; openPerson routes a terminal to its drawer
      fullscreen: window.shinazabu?.toggleFullscreen ? () => window.shinazabu.toggleFullscreen() : undefined,
    },
  });
  const attention = new Attention({ request, connected, soon: () => settings.isOpen, onChange: (list) => { dock.setAttention(list); settings.setAttention(list); } });
  if (!welcome) attention.start();
  window.shinazabu?.onFullscreen?.((on) => dock.setFullscreen(on));
  if (welcome) dock.setBtn.hidden = true;   // the tour (also the web page): its settings would go nowhere
  dock.root.append(ports.root);   // the ports menu hangs under the toolbar like the space list
  const forms = [newFloor, newRoom, hire, settings, groupPanel, newGroup];
  const closeForms = () => forms.forEach((f) => f.close());
  // a form has the keys to itself; the group chat only while the focus is not in a drawer beside it
  const inFront = (f) => f.isOpen && !(f === groupPanel && document.activeElement?.closest?.(".convo"));
  // the floor can change without a world change (tab click, fade): keep set_shown and the dock in step, cheaply
  setInterval(() => { syncShown(); syncAsks(); dock.update(); ports.update(); }, 500);

  const refresh = () => { sourceCard.update(); radial.update(); inbox.setState(getState()); panel.update(); dock.update(); ports.update(); forms.forEach((f) => f.isOpen && f.update()); syncShown(); };
  store.on("change", () => { if (!fakeState()) refresh(); });
  backend.on("status", () => { panel.update(); dock.update(); ports.update(); forms.forEach((f) => f.isOpen && f.update()); });
  // hold Space: name tags over everyone (agent type, name, space colour). A focused button gives up its focus instead of
  // being clicked by Space; fields and terminals keep their Space.
  const tags = new NameTags({ host, getState, getOffice: () => window.__office, zoneColor: (id) => window.__floors?.plan?.zones?.[id]?.color ?? null });
  window.addEventListener("keydown", (e) => {
    if (e.code !== "Space" && e.key !== " ") return;
    if (e.ctrlKey || e.metaKey || e.altKey || takesSpace(e.target) || forms.some(inFront)) return;
    e.preventDefault();
    const a = document.activeElement;
    if (a && a !== document.body) a.blur?.();
    if (!e.repeat) tags.show();
  }, true);
  window.addEventListener("keyup", (e) => { if (e.code === "Space" || e.key === " ") tags.hide(); });
  window.addEventListener("blur", () => tags.hide());
  // a click on a space's sign: the quick radial there (Find / Dismiss → one slice per person, Close, Hire;
  // Find opens the selected drawer with the focus in it; the second ring's hub goes back)
  const radial = new QuickRadial({
    host, getState, request, connected, tags, getOffice: () => window.__office,
    zoneColor: (id) => hex(window.__floors?.plan?.zones?.[id]?.color),
    actions: {
      hire: (id) => { closeForms(); if (can(getState(), "hire")) hire.open(id); else orcaActions.newBot(); },
      fire: orcaActions.fire, linkFirst: orcaActions.linkFirst, group: (id) => openGroup(id),
      open: (address) => openPerson(address)?.focusMain?.(),
      forget: (address) => { window.__floors?.forget(address); forgetMemory(address); },
      roomClosed: (addresses) => addresses.forEach(forgetMemory),
      toast: (x) => toasts.show(x),
      openMod: (id) => openMod("mod:" + id),
      manageMods: () => { closeForms(); settings.open(); settings.showTab("mods"); },
    },
  });
  // Cmd+← / Cmd+→ (Alt off the Mac): the drawer to the left / right becomes active; with Shift the active drawer moves
  // there (capture: a terminal drawer keeps its keys to itself)
  const drawerKeys = (e) => {
    if (!panel.isOpen || forms.some(inFront)) return;
    // in a text field the caret goes to the start / end of the whole text first; the switch comes once it is there
    if (caretToEnd(e, e.target)) { e.preventDefault(); e.stopPropagation(); return; }
    // Shift+Cmd+← / → (Shift+Alt off the Mac): the active drawer moves one place left / right
    const to = drawerMove(e, e.target);
    if (to && panel.move(to)) { e.preventDefault(); e.stopPropagation(); return; }
    const dir = drawerSwitch(e, e.target);
    if (dir && panel.cycle(dir)) { e.preventDefault(); e.stopPropagation(); return; }
    // In the browser, handle the vertical shortcuts here; Electron catches them in main.
    if (!window.shinazabu?.onFlip && drawerFlip(e, e.target)) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) panel.flip(-1); }
    if (!window.shinazabu?.onFoldPanel && drawerFold(e, e.target)) { e.preventDefault(); e.stopPropagation(); if (!e.repeat && !panel.composing && !panel.fold()) caretJump(e.target, 1); }
    if (!window.shinazabu?.onFoldPanels && drawerFoldAll(e, e.target)) { e.preventDefault(); e.stopPropagation(); if (!e.repeat && !panel.composing) panel.foldAll(); }
  };
  window.addEventListener("keydown", drawerKeys, true);
  // Cmd+↑ (sent by main, so a mod panel's page cannot swallow it): the active drawer turns over; when nothing
  // turns, a text field with the focus (a form's, a dialog's, a composer's) gets the caret jump main took from it
  window.shinazabu?.onFlip?.((dir) => { flipKey(dir, (d) => panel.isOpen && !forms.some(inFront) && panel.flip(d), document.activeElement); });
  window.shinazabu?.onFoldPanel?.(() => {
    if (panel.composing) return;
    if (!panel.isOpen || forms.some(inFront) || !panel.fold()) caretJump(document.activeElement, 1);
  });
  // Cmd+← / Cmd+→ (also with Shift) / Esc while a mod panel's page has the focus (main catches them: the page gets no
  // key event): the page is asked first; not used there, or no answer within 150 ms → the office switches drawers /
  // moves the active drawer or handles Esc (panel.modKey). No page has the focus after all: the office's own key handling, as
  // if the key had reached the office page.
  window.shinazabu?.onModKey?.((key, shift = false) => panel.modKey(key, {
    shift,
    blocked: () => forms.some(inFront),
    office: () => { const e = modKeyEvent(key, document.activeElement, undefined, shift); if (key === "Escape") officeKeys(e); else drawerKeys(e); },
  }));
  window.shinazabu?.onWindowFocus?.(() => panel.pageFocus());
  // a press outside the drawers (the scene, the dock, the inbox) takes the keyboard focus away from them
  window.addEventListener("pointerdown", (e) => panel.pointerDown(e.target), true);
  // Cmd+W (sent by main instead of closing the window): an open form or the quick radial first, else the active drawer;
  // nothing open → nothing happens
  window.shinazabu?.onClosePanel?.(() => {
    const f = forms.find(inFront);
    if (f) { f.close(); dock.update(); return; }
    if (radial.isOpen) { radial.close(); return; }
    if (panel.isOpen) panel.close();
  });
  // Shift+Cmd+↓: every drawer folds into a strip (none closes); a click on a strip opens that one again
  window.shinazabu?.onFoldPanels?.(() => { if (!panel.composing) panel.foldAll(); });
  // Cmd+O: the New space form on this floor, as the dock's button opens it (other forms and the quick radial give way);
  // opened from the keyboard, the keyboard goes to its folder field (not on to a terminal drawer still focused)
  window.shinazabu?.onNewRoom?.(() => {
    if (!can(getState(), "rooms")) return;
    if (!newRoom.isOpen) { if (radial.isOpen) radial.close(); closeForms(); newRoom.open({ machine: floorNow() }); dock.update(); }
    newRoom.folder?.focus?.();
  });
  // a desktop notification was clicked: that person, on their floor, as an inbox pick does
  window.shinazabu?.onOpenPerson?.((a, entryId) => focusPerson(a, entryId));
  window.addEventListener("sign-click", (e) => { const d = e.detail; if (d?.room) radial.open(d.room, d.x, d.y); });
  window.addEventListener("group-click", (e) => { const d = e.detail; if (d?.group) { if (can(getState(), "groups")) radial.openGroup(d.group, d.x, d.y); else openGroup(d.group); } });
  window.addEventListener("person-click", (e) => { const a = e.detail?.address; if (a) openPerson(a); });
  // a click on a mod area's entry object opens its panel (the reception computer: Task 10)
  window.addEventListener("thing-click", (e) => { const th = e.detail?.thing; if (isModAddress(th)) openMod(th); else if (th === "reception") radial.openMods(e.detail.x, e.detail.y); });
  const officeKeys = (e) => {
    // forms first (their own IME rule), then the ports panel and the space list, then F6's inbox and conversation
    for (const f of forms) if (inFront(f) && f.handleKey(e)) { e.preventDefault(); return; }
    if (radial.handleKey(e)) { e.preventDefault(); return; }
    // Esc also lets go of a focused button (so Space / Enter no longer press it); fields keep their own Esc
    if (e.key === "Escape") { const a = document.activeElement; if (a && a !== document.body && !typingTarget(a)) a.blur?.(); }
    if (!escCloses(e, panel.composing)) return;
    if (dock.handleKey(e) || ports.handleKey(e)) { e.preventDefault(); return; }
    if (inbox.open) { inbox.toggle(false); e.preventDefault(); }
  };
  window.addEventListener("keydown", officeKeys);
  document.addEventListener("pointerdown", (e) => {
    radial.outside(e.target);
    if (inbox.open && !inbox.root.contains(e.target)) inbox.toggle(false);
    if (dock.listOpen && !dock.root.contains(e.target)) dock.toggleList(false);
    if (ports.isOpen && !dock.root.contains(e.target)) { ports.close(); dock.update(); }
    // the drop-down forms: a click outside puts them away (not on their own button: its click toggles)
    if (settings.isOpen && !settings.card.contains(e.target) && !dock.setBtn.contains(e.target)) { settings.close(); dock.update(); }
    if (newFloor.isOpen && !newFloor.card.contains(e.target) && !e.target?.closest?.(".floor-tab.add")) newFloor.close();
  });
  refresh();
  // shots: --open <address> opens a conversation (secretary: their panel), --inbox opens the list
  if (typeof ov.open === "string") ov.open.split(",").filter(Boolean).forEach((a, i) => setTimeout(() => focusPerson(a), 400 + i * 300));
  if (ov.inbox === "1") setTimeout(() => inbox.toggle(true), 400);
  if (ov.tags === "1") setTimeout(() => tags.show(), 400);
  // shots: --radial <roomId>[:<ring>[:<n>]] opens that space's quick radial in the middle (ring "fire": the second one; hovering slice n)
  if (typeof ov.radial === "string") setTimeout(() => {
    const [, id, lvl, hv] = /^(.*?)(?::(main|fire|join|leave)(?::(\d+!?))?)?$/.exec(ov.radial);   // Orca's ids hold colons; "group/<id>": a group's ring
    if (id.startsWith("group/")) radial.openGroup(id.slice(6), innerWidth / 2, innerHeight / 2); else radial.open(id, innerWidth / 2, innerHeight / 2);
    if (lvl && lvl !== "main") radial._level(2, lvl);
    if (hv != null) radial._hover(radial.slices[parseInt(hv, 10)]?.key ?? null);
    if (hv?.endsWith("!")) radial._pick(radial.slices[parseInt(hv, 10)]);   // …:<n>! also clicks it once (asks)
  }, 900);
  // F7 shots: --form new[:<typed folder>] | hire:<roomId> | ports[:<roomId>] | settings[:general|theme|agent|secretary|mods|keys] | spaces
  if (typeof ov.form === "string") setTimeout(() => {
    const [kind, arg] = [ov.form.split(":")[0], ov.form.slice(ov.form.indexOf(":") + 1)];
    const has = ov.form.includes(":");
    if (kind === "new") {
      newRoom.open({ machine: floorNow() });
      if (has) { newRoom.folder.value = arg; newRoom.folder.dispatchEvent(new Event("input")); newRoom._placeholder(); }
    } else if (kind === "hire") hire.open(arg);
    else if (kind === "ports") ports.open(has ? arg : undefined);
    else if (kind === "settings") { settings.open(); if (has) settings.goTo(arg); }
    else if (kind === "floor") newFloor.open();
    else if (kind === "group") { if (has) openGroup(arg); else newGroup.open(); }
    else if (kind === "link") { settings.open(); settings.source.linking = true; settings.source.render(); }
    else if (kind === "spaces") dock.toggleList(true);
    else if (kind === "create" && fakeState()) { // fake world only: fill and submit (never against a live backend)
      while (tour?.step === "welcome") tour.next();   // the welcome world: straight to the tour's space step
      if (tour?.step === "camera") for (const kind of ["rotate", "pan", "zoom"]) tour.on({ type: "camera", kind });
      newRoom.open({ machine: floorNow() }); newRoom.folder.value = arg; newRoom.submit();
    }
  }, 900);
  const reconnected = () => { panel.reconnected(); shown.reset(); syncShown(); ports.reconnected(); forms.forEach((f) => f.reconnected()); };
  // the floor tabs' ＋: the new-floor panel drops from there; a second click puts it away
  const addFloor = () => { if (newFloor.isOpen) { newFloor.close(); return; } dock.toggleList(false); ports.close(); closeForms(); newFloor.open(); dock.update(); };
  return { openGroup, group: groupPanel, sceneAddress, tour, tags, radial, panel, inbox, refresh, reconnected, focusPerson, openMod, newFloor, addFloor, newRoom, hire, settings, ports, dock, toasts, lookAt };
})();
window.__ui = ui;
