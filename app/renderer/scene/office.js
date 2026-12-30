/* =====================================================================
   Shin Azabu — three.js r128 diorama (Prompt v4, era style pack = modern)
   ---------------------------------------------------------------------
   "Prompt v4" is the generic spec for cel-shaded three.js miniature dioramas (renderer, camera, light, weather, style
   rules) that this scene was built from. It is not part of this repository: comments cite its sections as §n, and
   every place this scene departs from it is listed as a numbered deviation (F2-*, F3-*, ...) with its reason.

   F2 built the base: renderer/post (core.js), style kit (style.js), weather presets (weather.js),
   camera (camera.js), floor-bounds scaling (bounds.js). F3 built the office floor (now themes/azabu/floor.js + floorplan.js,
   props.js, plants.js, skyline.js; its own §2 header with placement table, light budget, motion list and
   self-check is at the top of floor.js). F4 adds the desk-pod zones (zones.js from the pure layout.js plan; floors.js picks the machine), F5 the paper-sticker people
   (people.js; pure parts in characters.js and walk.js; its own header with deviations F5-* is at the top of people.js).

   Deviations (Prompt v4 §2.6; F2 numbered F2-1…F2-8, F3 continues with F3-1… at the top of floor.js):
   F2-1. §5 base and tray, §6 nameplate: not used → the office floor size changes with the number of spaces/agents. Reason: the person's request (2026-12-04).
   F2-2. Consequently: every value fixed by the 20×20 base is scaled by the floor extent, s = max(width, depth) / 20, identical to Prompt v4 at 20×20 (bounds.js):
     look-at clamp x,z ∈ [−7, 7] → 0.7 of the floor half-width per axis (relative to the floor center), y ∈ [0, 4] unchanged;
     initial camera offset (27,23,31)−(0,1.2,0) → × s; minDistance 13 → 13·s, maxDistance 85 → 85·s, far 260 → 260·s;
     shadow camera ±15 → ±15·s, far 60 → 60·s, targeted at the floor center, sun position offset × s (direction unchanged), mapSize 2048 unchanged;
     FogExp2 density → table value ÷ s (distant things are swallowed by fog in the same proportion); distant skylight radius R 120 → 120·s;
     rain, snow and firefly range = floor extent, counts × s² (density unchanged); mist puff center range ±6.5 → 0.65 of the floor half-width.
   F2-3. Weather preset choice: one fixed preset → switches automatically by local time (mist 6–9, day 9–17, dusk 17–19, night 19–6;
     at night use rainNight/snowNight when the real weather is rain/snow, otherwise night). Reason: original design. SHINAZABU_TIME / SHINAZABU_WEATHER can override.
   F2-3b. Real weather (2026-12-04): rain and snow in day/morning/dusk, and fog at any time, are overlays; see the deviations in weather.js.
     Values inside the preset table are never changed.
   F2-4. Fog density: mist uses "light" 0.0075 (original design "fog density: light").
   F2-5. Distant light event in night: fireworks → not done (original design: distant building window lights slowly fade on and off, implemented in F3); the rest of that preset is unchanged.
   F2-6. Page structure: a single HTML canvas → ES modules in the Electron renderer + an HTML overlay (F1 debug panel, toggled with the F1 key);
     three.js loads from local vendor/three/ instead of jsdelivr (CSP script-src 'self'; constraints-web require no CDN).
   F2-7. "The whole script wrapped in one IIFE": changed to ES modules (module scope is equivalent to IIFE + 'use strict').
   F2-8. Weather particles (rain, snow, mist puffs, fireflies): from F3 on they sit in the outdoor band outside the glass curtain wall (Weather.setOutdoor, see floor.js F3-6);
     the ceiling band is registered in weather.roofs.

   [Floor plan table] The full floor plan table is at the top of floor.js (F3). Content area: within the floor extent, y ∈ [0, 7] (height does not scale with floor area).

   [Light budget table] (PointLight total ≤ 12) F3 floor 5 (see floor.js), F4 workstations 0 (desk lamps use only bulb + Sprite + light pool, see zones.js), F5 people 0, 7 remain.
   The weather's Ambient / Hemisphere / Directional lights are not counted (§4). LightRegistry throws RangeError on the 13th.

   [Motion and sound list]
   Weather particles: rain (rainNight, §11 rain module), snow (snowNight), mist puffs (mist), sunlight dust (day, dusk), fireflies (night).
   Lights: LightRegistry.update drives them uniformly by §11 type (none registered in this step). Sound: muted by default (original design).
   ===================================================================== */

import { createCore } from "./core.js";
import { createCamera } from "./camera.js";
import { buddyLayer } from "./buddies.js";
import { createPeople, makeBodies, atlasLoader } from "./people.js";
import CHARACTERS from "../assets/characters/index.js";
import { parseFloor, boundsOf } from "./bounds.js";
import { plan } from "../layout.js";
import { Weather, minutesOf, presetName, parseTime } from "./weather.js";
import { THEMES, DEFAULT_THEME } from "../themes/index.js";
import { Fader, LightRegistry } from "./style.js";
import { usageFeed } from "./usage.js";
import { createModPlots, nearestThing } from "./modplots.js";

/**
 * The weather where the person is (backend state.weather). set(w): tells the shell that stands and the light, once per change;
 * built(shell): a new shell hears what it is now. A shell without setWeather leaves it to the look's overlay.
 */
export function realWeather({ shell, changed }) {
  let now = null;
  return {
    get now() { return now; },
    built(s) { s?.setWeather?.(now); },
    set(w) {
      const next = w && typeof w === "object" ? { kind: w.kind ?? null, fog: w.fog ?? null } : null;
      if (JSON.stringify(next) === JSON.stringify(now)) return;
      now = next; shell()?.setWeather?.(now); changed();
    },
  };
}

/** A theme's shell, standing: rain and snow know where they may fall, and it knows the weather. */
export function standShell(theme, ctx, plan, { real, weather, usage = null }) {
  const shell = theme.buildShell(ctx, plan, { detail: DETAIL });
  weather.setOutdoor(shell.outdoor);
  real.built(shell);
  usage?.built(shell);
  return shell;
}

const RECHECK_MS = 30000;
const DETAIL = 3;       // Prompt v4's three detail layers: all of them

/** Whether the theme's shell must be built again for this plan. key: of the one that stands, or null. */
export function shellFor(key, theme, p) { const next = theme.shellKey(p); return { rebuild: next !== key, key: next }; }

/**
 * overrides: { time?: "HH:MM", weather?: preset name or alias, view?: camera view name, floor?: "WxD", probes?: "1" } (validated here).
 * Returns a small API; the render loop runs until dispose().
 */
export function createOffice(host, overrides = {}, theme = THEMES[DEFAULT_THEME]) {
  const T = globalThis.THREE, { look } = theme;
  if (!T || !T.OrbitControls || !T.EffectComposer || !T.UnrealBloomPass) throw new Error("three.js r128 vendor scripts not loaded");
  const ov = {
    time: parseTime(overrides.time) != null ? overrides.time : null,
    weather: presetName(look, overrides.weather),
    view: typeof overrides.view === "string" ? overrides.view : null,
    floor: parseFloor(overrides.floor),
    probes: overrides.probes === "1",   // F2 shadow probes: the real floor replaced them (ignored since F3)
  };
  for (const k of ["time", "weather", "floor"]) if (overrides[k] && !ov[k]) console.warn(`ignored invalid override ${k}=${overrides[k]}`);

  const scene = new T.Scene();
  const aspect = (host.clientWidth || 1) / (host.clientHeight || 1);
  // until the first world arrives: the theme's floor with nobody on it
  const least = ov.floor && { w: ov.floor.maxX - ov.floor.minX, d: ov.floor.maxZ - ov.floor.minZ };
  let shown = plan([], [], null, { theme, minFloor: least }), bounds = boundsOf(shown), shellKey = null;
  const cam = createCamera(aspect, bounds, { scale: shown.scale, views: theme.views });
  const core = createCore(host, scene, cam.camera);
  cam.attach(core.canvas);
  if (ov.view && !cam.setView(ov.view)) console.warn(`unknown view ${ov.view}`);

  const weather = new Weather({
    scene, renderer: core.renderer, presets: look.presets, fogLevel: "light",
    onSkyMid: (c) => { document.body.style.background = c; },
  });
  const lights = new LightRegistry();
  const fader = new Fader();
  weather.setFloorBounds(bounds, shown.scale);
  // the scene clock: real local time, or the --time override (wall clock and weather agree)
  const otm = parseTime(ov.time);
  const now = () => { const d = new Date(); if (otm != null) d.setHours(Math.floor(otm / 60), otm % 60); return d; };
  const ctx = { scene, lights, fader, weather, now, look };
  const real = realWeather({ shell: () => floor, changed: () => applyWeather() });
  const usage = usageFeed({ shell: () => floor });
  const makeFloor = () => {
    shellKey = theme.shellKey(shown);
    return standShell(theme, ctx, shown, { real, weather, usage });
  };
  let floor = makeFloor();
  // mod areas (near plot, meeting room): every floor shows the same areas; a floor rebuild re-applies them (attach)
  const areaListeners = new Set();
  const modPlots = createModPlots({ modPalette: look.modPalette, onResult: (r) => { for (const f of areaListeners) { try { f(r); } catch (e) { console.error(e); } } } });
  modPlots.attach(floor);
  // F4: the desk-pod zones of the shown machine (a sibling group of the frozen floor group)
  let zones = null, zonePlan = null, crowd = [], tablesSeen = 0;
  /** The plan with those at a group's table marked as there who are: they stay a while after the group's chat was left. */
  const withThere = (p) => (people && Object.keys(p.groups ?? {}).length ? { ...p, groups: Object.fromEntries(Object.entries(p.groups).map(([id, g]) => [id, { ...g, members: g.members.map((m) => ({ ...m, here: people.tableOf(m.address) === id })) }])) } : p);
  // F5: the sticker people of the shown floor (one instanced layer per body; textures shared by everyone)
  let people = null;
  try {
    people = createPeople(ctx, {
      camera: cam.camera, canvas: core.canvas, getFloor: () => floor, bodies: makeBodies(CHARACTERS, atlasLoader()),
      pickExtra: (ray) => zones?.pickScreen?.(ray) ?? null,      // a click on someone's computer = a click on them ({ address, distance })
      pickSign: (ray) => zones?.pickSign?.(ray) ?? null,        // a click on a space's sign: its quick radial ("sign-click", { room, distance })
      pickGroup: (ray) => zones?.pickGroup?.(ray) ?? null,      // a click on a group's place: "group-click", { group, distance }
      pickBuddies: (ray) => buddies.pick(ray),                 // a click on somebody's working buddies, when there is a list of them: "buddies-click"
      // a click on a mod's entry object ("mod:<id>") or the reception computer ("reception"): "thing-click". The
      // computer is only furniture in the welcome tour: its ring leads to Settings, which has nothing to set there
      pickThing: (ray) => { const r = overrides.world === "welcome" ? null : floor?.pickModEntry?.(ray); return nearestThing(modPlots.pick(ray), r ? { thing: "reception", distance: r.distance } : null); },
      onThingHover: (thing) => modPlots.hover(thing),
    });
  } catch (e) { console.error("people layer failed:", e); }
  const buddies = buddyLayer(ctx, theme), headOf = (address) => people?.headOf(address) ?? null;

  // real weather from the backend (state.weather): rain / snow / fog on top of the time-of-day preset
  const choose = () => look.choose({ minutes: otm ?? minutesOf(new Date()), real: real.now, forced: ov.weather });
  // weather preset + registry-wide daylight factor for every lamp (floor, F4 desk lamps, …) together
  const applyWeather = () => { const { name, overlay } = choose(); weather.apply(name, overlay); lights.setDaylight(look.daylight[name] ?? 1); };
  applyWeather();
  const recheck = setInterval(applyWeather, RECHECK_MS);

  const onResize = () => { const a = core.resize(); if (a) cam.resize(a); };
  window.addEventListener("resize", onResize);

  const clock = new T.Clock();
  let t = 0, raf = 0, frames = 0;
  // --perf <s>: after a 3 s warm-up, record rAF intervals (real frame pacing, GPU included) and the CPU time of
  // each tick for <s> seconds, then log one "PERF {…}" line (main.js prints it and quits).
  // --perf-load k renders every frame k times (k − 1 extra full composer passes): if pacing still holds 60 fps,
  // the GPU has at least k× headroom. GPU timer queries are not exposed in Chromium, and gl.finish / readPixels
  // only wait on the compositor, so this is the reliable headroom measure.
  const perfSecs = Number(overrides.perf) || 0, perfLoad = Math.max(1, Math.min(8, Math.round(Number(overrides.perfload) || 1)));
  const perf = perfSecs > 0 ? { start: performance.now() + 3000, end: performance.now() + 3000 + perfSecs * 1000, last: 0, iv: [], cpu: [], calls: 0, tris: 0, done: false } : null;
  if (perf) core.renderer.info.autoReset = false;            // count every pass of a frame (scene + bloom)
  const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
  const perfFrame = (t0, t1) => {
    const now = performance.now();
    const info = core.renderer.info.render;
    if (now >= perf.start && !perf.done) {
      if (perf.last) perf.iv.push(t0 - perf.last);
      perf.cpu.push(t1 - t0);
      perf.calls = info.calls; perf.tris = info.triangles;
      if (now >= perf.end) {
        perf.done = true;
        const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
        const db = core.renderer.getDrawingBufferSize(new T.Vector2());
        console.log("PERF " + JSON.stringify({
          frames: perf.iv.length, avgMs: +avg(perf.iv).toFixed(2), p95Ms: +pct(perf.iv, 0.95).toFixed(2), maxMs: +Math.max(...perf.iv).toFixed(2),
          dropped: perf.iv.filter((v) => v > 25).length,
          cpuAvgMs: +avg(perf.cpu).toFixed(2), cpuP95Ms: +pct(perf.cpu, 0.95).toFixed(2),
          drawCalls: perf.calls, triangles: perf.tris, buffer: [db.x, db.y], pixelRatio: core.renderer.getPixelRatio(),
          floor: `${shown.floor.w}x${shown.floor.d}`, detail: DETAIL, zones: zonePlan ? Object.keys(zonePlan.zones).length : 0,
          desks: zones?.desks ?? 0, seated: zonePlan ? Object.keys(zonePlan.seats).length : 0, people: people?.count ?? 0, preset: weather.name, load: perfLoad,
        }));
      }
    }
    perf.last = t0;
    core.renderer.info.reset();
  };
  const tick = () => {
    raf = requestAnimationFrame(tick);
    const t0 = performance.now();
    const dt = Math.min(clock.getDelta(), 0.05);
    t += dt; frames++;
    cam.update();
    fader.update(dt, cam.polar());
    lights.update(dt, t);
    floor?.update(dt, t);
    modPlots.update(dt);
    zones?.update(dt, t);
    people?.update(dt); buddies.update(dt, t, headOf);
    if (people && zones && zonePlan && people.tablesVer !== tablesSeen) { tablesSeen = people.tablesVer; zones.setState(withThere(zonePlan), crowd); }
    weather.update(dt, t, cam.camera);
    core.render(dt);
    if (perf) { for (let k = 1; k < perfLoad; k++) core.render(0); perfFrame(t0, performance.now()); }
  };
  tick();

  const api = {
    scene, camera: cam.camera, get controls() { return cam.controls; }, core, weather, lights, fader,
    get bounds() { return bounds; },
    /** The theme's shell (contracts/theme.d.ts Shell). */
    get floor() { return floor; },
    /** The built zones (F4): seatAnchor(address), deskAnchor(zone, slot), setState … (see zones.js). */
    get zones() { return zones; },
    get plan() { return zonePlan; },
    /**
     * Show one machine's floor from a layout.js plan: rebuilds the shell when the theme's shellKey
     * differs, rebuilds only the zones whose zoneKey changed (online/offline and people are state, not geometry), and
     * applies people states (screens, lamps, laptops) when they changed. force: rebuild every zone (floor switch).
     * reframe: back to the default camera framing. reset: a floor switch (F5: people are placed at once, nobody walks
     * in). → { built: [zoneId], removed: [zoneId] }
     */
    applyPlan(p, persons = [], { force = false, reframe = false, reset = false } = {}) {
      if (!p) return false;
      if (shellFor(shellKey, theme, p).rebuild) {
        // the old floor is disposed completely (geometry, materials, textures, lights, fader entries, roofs), and camera
        // limits, shadows, fog and particles follow the new one; the mods' areas are applied again (attach)
        shown = p; bounds = boundsOf(p);
        cam.setFloorBounds(bounds, { reframe, scale: p.scale });
        weather.setFloorBounds(bounds, p.scale);
        modPlots.detach(floor); floor.dispose();
        floor = makeFloor();
        modPlots.attach(floor);
        force = true;
      } else if (reframe) cam.setView("default");
      if (reframe && ov.view) cam.setView(ov.view);      // keep the --view override across the first plan / floor switch
      // per-zone rebuilds: only zones whose geometry key changed are rebuilt; online and people are state
      if (!zones) { zones = theme.buildDesks(ctx, p, { detail: DETAIL }); force = false; }
      zonePlan = p; crowd = persons;
      people?.sync(p, persons, { reset }); buddies.sync(p, persons, { reset });
      const r = zones.setState(withThere(p), persons, { force }); tablesSeen = people?.tablesVer ?? 0;
      return r;
    },
    /** World-space seat anchor for F5: { position (y = seat top), facing, zone, slot, chair, desk, approach } | null. */
    seatAnchor(address, out) { return zones?.seatAnchor(address, out) ?? null; },
    /** The sticker people (F5): sync, pick, select, where, expectReplace … (see people.js). */
    get people() { return people; },
    /** The secretary at reception: { state, attention } | null. The people layer keeps it across floors and rebuilds. */
    setSecretary(spec) { people?.setSecretary(spec); },
    /** World corners of a tour target, for its outline box: { person } the sticker as drawn, { computer } the monitor,
     *  { sign } the space's sign → [{ x, y, z }] | null. */
    outline(target) {
      if (target?.person != null) return people?.outline(target.person) ?? null;
      return zones?.outline(target) ?? null;
    },
    /** World `mods`: each area's mod model on every floor (loaded once per mod version), state / unread on its animator. */
    setMods(mods) { modPlots.setMods(mods); },
    /** A mod's one-shot event (broadcast mod_event): its area animation trigger. */
    modEvent(id, event) { modPlots.modEvent(id, event); },
    /** Model load results, one per load: fn({ id, fits } | { id, error }); returns an unsubscribe function. */
    onAreaResult(fn) { areaListeners.add(fn); return () => areaListeners.delete(fn); },
    get modPlots() { return modPlots; },
    get preset() { return weather.name; },
    get frames() { return frames; },
    /** Backend state.weather ({kind, fog, …} | null): applied at once, nothing rebuilt. */
    setRealWeather(w) {
      real.set(w);
    },
    /** Backend state.usage: what is left of the agent subscriptions. */
    setUsage(list) { usage.set(list); },
    get overlay() { return weather.overlay; },
    setView(name, at) { return cam.setView(name, at); },
    /** Slide the view (camera and target together) by (dx, dz) over ms: the quick radial finds someone off-screen. */
    glideBy(dx, dz, ms) { return cam.glideBy(dx, dz, ms); },
    /** Turn the camera where it stands (yaw, pitch in radians) over ms; turnPose: where it would then look, and if allowed. */
    turnInPlace(yaw, pitch, ms) { return cam.turnInPlace(yaw, pitch, ms); },
    turnPose(yaw, pitch) { return cam.turnPose(yaw, pitch); },
    dispose() {
      cancelAnimationFrame(raf); clearInterval(recheck);
      window.removeEventListener("resize", onResize);
      people?.dispose(); people = null; buddies.dispose();
      zones?.dispose(); zones = null;
      modPlots.dispose(); areaListeners.clear();
      floor?.dispose(); floor = null;
      cam.dispose(); weather.dispose(); core.dispose();
      scene.traverse((o) => { o.geometry?.dispose(); });
    },
  };
  return api;
}
