// Pure floor plan of the Shin Azabu office floor (no THREE): every amenity rect, the free area F4 fills with
// desk-pod zones, the collaboration hub at the centre, the elevator entrance, ceiling bands, columns,
// mullion spacing and the point-light budget. Local coordinates: the floor is centred on (0, 0),
// x ∈ [−w/2, w/2], z ∈ [−d/2, d/2], floor top y = 0. Glass curtain walls on −z and −x (the city view),
// cut-away (dollhouse) sides on +z and +x, elevator lobby + reception along +z.
//
// Every number here is a world unit (1 ≈ 1 m). Heights are never scaled by floor size (Prompt v4: ≤ 7).

export const MIN_FLOOR = Object.freeze({ w: 18, d: 16 });

export const FLOOR = Object.freeze({
  slabT: 0.32,        // floor slab thickness below y = 0
  ceilY: 3.3,         // underside of the ceiling bands / top of the curtain wall
  ceilT: 0.22,        // ceiling band thickness (top at 3.52)
  coreH: 3.52,        // elevator core height (flush with the ceiling top)
  back: 3.4,          // −z band depth (meeting room, lounge, pantry)
  front: 3.4,         // +z band depth (lobby, reception, waiting)
  left: 2.6,          // −x band depth (printer corner, credenzas)
  right: 1.6,         // +x band depth (low cabinets, plants)
  aisle: 0.9,         // Prompt v4 §13 main aisle ≥ 0.9 between amenities and the free area
  ceilBand: 2.0,      // depth of the dollhouse ceiling band along each glass wall
  mullion: 1.6,       // target mullion spacing on the curtain walls
  column: 0.5,        // structural column size at the glass line
  doorClear: 0.8,     // Prompt v4 §13 door clearance
});

/**
 * The box a mod must fit, 3.8 along x by 3.0 along z (the model's front, +z), as offsets from the meeting room's
 * −x/−z corner: the room's wider margins along x keep it clear of the corner column and the door lane.
 */
export const MOD_BOX = Object.freeze({ dx0: 0.6, dx1: 4.4, dz0: 0.2, dz1: 3.2, h: 2.6, hNear: 1.2 });
/**
 * Office furniture along the front glass between waiting and the near plot, in order from waiting: the long planter,
 * then the bench. Lengths along x; `gap` kept from waiting, the bench flush with the plot, `sep` between the two.
 */
export const FRONT_FILL = Object.freeze({ pieces: Object.freeze([{ kind: "planter", len: 1.2 }, { kind: "bench", len: 1.1 }]), sep: 0.45, gap: 0.4 });
/** Rim of the near plot round its box (no door or column there, so only this). */
const NEAR_RIM = 0.2;
/** Reserved plot for a mod in the near (+x/+z) corner of every floor: the box plus the rim on every side, 4.2 × 3.4. */
const PLOT = Object.freeze({ w: MOD_BOX.dx1 - MOD_BOX.dx0 + 2 * NEAR_RIM, d: MOD_BOX.dz1 - MOD_BOX.dz0 + 2 * NEAR_RIM });

const r2 = (v) => Math.round(v * 1000) / 1000;
const rect = (name, x0, x1, z0, z1, h, extra = {}) => ({ name, x0: r2(x0), x1: r2(x1), z0: r2(z0), z1: r2(z1), h, ...extra });
export const rectW = (r) => r.x1 - r.x0;
export const rectD = (r) => r.z1 - r.z0;
export const rectC = (r) => [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
/** Open-interval overlap (touching edges do not overlap). */
export const overlaps = (a, b, eps = 1e-6) => a.x0 < b.x1 - eps && b.x0 < a.x1 - eps && a.z0 < b.z1 - eps && b.z0 < a.z1 - eps;
export const inside = (a, b, eps = 1e-6) => a.x0 >= b.x0 - eps && a.x1 <= b.x1 + eps && a.z0 >= b.z0 - eps && a.z1 <= b.z1 + eps;
/** Smallest gap between two disjoint rects (0 when touching or overlapping). */
export function gap(a, b) {
  const dx = Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1));
  const dz = Math.max(0, Math.max(a.z0, b.z0) - Math.min(a.z1, b.z1));
  return Math.hypot(dx, dz);
}
/** Evenly spaced positions in [a, b] with step close to `step` (both ends included). */
export function spaced(a, b, step) {
  const n = Math.max(1, Math.round((b - a) / step));
  return Array.from({ length: n + 1 }, (_, i) => r2(a + ((b - a) * i) / n));
}
/** Fill a run [a, b] with segments of `len` separated by `sep`, centred; returns [[s0, s1], …]. */
export function segments(a, b, len, sep) {
  const n = Math.floor((b - a + sep) / (len + sep));
  if (n <= 0) return [];
  const used = n * len + (n - 1) * sep, o = a + (b - a - used) / 2;
  return Array.from({ length: n }, (_, i) => [r2(o + i * (len + sep)), r2(o + i * (len + sep) + len)]);
}

/**
 * Point-light budget of the floor (Prompt v4 §2 step 2, §7 rules: decay 1.6, intensity 0.5–1.2, distance 4–9).
 * Positions are relative to the anchor rect named in `at` (its centre) + dy. Everything else is emissive
 * + glow sprites + light pools (§11 / §9 indoor warm glow). 5 used, 7 left (F4 needs ≥ 4).
 */
export const FLOOR_LIGHTS = Object.freeze([
  { id: "hub", use: "hub pendants (collaboration area)", at: "hub", y: 3.0, color: 0xffd9a0, intensity: 1.0, distance: 7 },
  { id: "pantry", use: "pantry", at: "pantry", y: 2.9, color: 0xffd9a0, intensity: 0.85, distance: 6 },
  { id: "meeting", use: "meeting room", at: "meeting", y: 2.6, color: 0xffe2b8, intensity: 0.85, distance: 6 },
  { id: "lounge", use: "lounge floor lamp", at: "lounge", y: 1.6, color: 0xffc890, intensity: 0.95, distance: 5 },
  { id: "lobby", use: "reception", at: "reception", y: 3.0, color: 0xffd9a0, intensity: 0.85, distance: 6 },
]);
/** Daylight scale of indoor lamps per weather preset (point intensity, sprites, pools). Registered values are night values. */
export const DAYLIGHT_SCALE = Object.freeze({ day: 0.62, dusk: 0.85, mist: 0.75, night: 1, rainNight: 1, snowNight: 1 });
export const POINT_BUDGET = Object.freeze({ total: 12, floor: FLOOR_LIGHTS.length, reserveF4: 4 });

/**
 * planFloor(w, d) → the whole layout. Throws on sizes below MIN_FLOOR (buildFloor clamps first).
 * Returned rects: { name, x0, x1, z0, z1, h (height of what stands there), …extra }.
 */
export function planFloor(w, d) {
  if (!(w >= MIN_FLOOR.w && d >= MIN_FLOOR.d)) throw new RangeError(`floor ${w}×${d} below minimum ${MIN_FLOOR.w}×${MIN_FLOOR.d}`);
  const F_ = FLOOR, hx = w / 2, hz = d / 2;
  const L = -hx, R = hx, B = -hz, N = hz;   // N = near edge (+z)

  // ---- −z band: meeting room (far corner) · lounge · pantry (right corner)
  const meeting = rect("meeting", L, L + 6.0, B, B + F_.back, F_.ceilY, { door: { x0: L + 4.5, x1: L + 5.4, z: B + F_.back } });
  const pantry = rect("pantry", R - 6.0, R, B, B + F_.back, 1.9);
  const loungeSpan = rect("lounge-span", meeting.x1 + 0.6, pantry.x0 - 0.6, B, B + F_.back, 1.6);
  const lw = 4.6, lc = (loungeSpan.x0 + loungeSpan.x1) / 2;
  const lounge = rect("lounge", lc - lw / 2, lc + lw / 2, B, B + F_.back, 1.6);
  // window-side fillers either side of the lounge (plants, credenzas)
  const backFill = [
    ...segments(loungeSpan.x0, lounge.x0 - 0.3, 1.2, 0.5).map(([a, b], i) => rect(`back-fill-l${i}`, a, b, B + 0.3, B + 1.5, 1.8)),
    ...segments(lounge.x1 + 0.3, loungeSpan.x1, 1.2, 0.5).map(([a, b], i) => rect(`back-fill-r${i}`, a, b, B + 0.3, B + 1.5, 1.8)),
  ];

  // ---- +z band: elevator core (left corner) · landing · reception · waiting · fillers · near corner
  const core = rect("core", L, L + 3.2, N - 4.2, N, F_.coreH);
  const doors = [
    { i: 0, x: core.x1, z0: r2(N - 3.4), z1: r2(N - 2.4), face: "+x" },
    { i: 1, x: core.x1, z0: r2(N - 1.9), z1: r2(N - 0.9), face: "+x" },
  ];
  const landing = rect("landing", core.x1, core.x1 + 1.4, N - F_.front, N, 0);       // kept empty (door clearance)
  const reception = rect("reception", L + 5.0, L + 8.6, N - 2.8, N - 0.4, 1.1);
  const waiting = rect("waiting", reception.x1 + 0.6, reception.x1 + 3.4, N - 2.6, N - 0.3, 0.95);
  // the near plot (+x/+z corner) is reserved for a mod: 4.2 along the front edge, the front band's 3.4 deep. Waiting ends
  // at L + 12.0 and the plot starts at R − 4.2, so at the narrowest floor (18) they are 1.8 apart: waiting never moves.
  const near = rect("plot-near", R - PLOT.w, R, N - PLOT.d, N, 2.4);
  // the long planter and the bench along the front glass in the strip between them: both when they fit, else the bench
  // alone (the planter stays in the plot as its default content), else neither (both in the plot). The run keeps 0.4
  // from waiting and butts against the plot (the plot keeps its own 0.2 rim), bench last, flush with the plot's edge.
  // nearKeeps: what the plot's default content draws; the strip pieces are amenities and stay when a mod takes the plot.
  const FF = FRONT_FILL, fa = waiting.x1 + FF.gap, fb = near.x0 - 0.02;   // 0.02: the bench's outline stays off the plot
  const runLen = (ps) => ps.reduce((t, q) => t + q.len, 0) + FF.sep * Math.max(0, ps.length - 1);
  const out = [FF.pieces, FF.pieces.slice(1), []].find((ps) => runLen(ps) <= fb - fa + 1e-9);
  let fx = fb - runLen(out);
  const frontFill = out.map((q) => { const r = rect(`front-${q.kind}`, fx, fx + q.len, N - 1.4, N - 0.35, 1.2, { kind: q.kind }); fx += q.len + FF.sep; return r; });
  const nearKeeps = FF.pieces.filter((q) => !out.includes(q)).map((q) => q.kind);

  // ---- −x band: printer corner (after the meeting room) · credenzas + plants up to the core
  const printer = rect("printer", L, L + 2.3, meeting.z1 + 0.6, meeting.z1 + 3.4, 1.5);
  const leftFill = segments(printer.z1 + 0.5, core.z0 - 0.5, 1.6, 0.6).map(([a, b], i) => rect(`left-fill${i}`, L + 0.15, L + 0.85, a, b, 1.8));

  // ---- +x band: low cabinets + plants between the pantry and the near corner
  const rightFill = segments(pantry.z1 + 0.5, near.z0 - 0.4, 1.5, 0.55).map(([a, b], i) => rect(`right-fill${i}`, R - 0.85, R - 0.15, a, b, 1.6));

  const plots = { near, meeting };
  const amenities = [meeting, lounge, pantry, ...backFill, core, reception, waiting, ...frontFill, near, printer, ...leftFill, ...rightFill];

  // ---- the open middle: F4 lays out zones here; nothing of the floor's own stands inside except the hub
  // hubInside: the collaboration hub stands in the middle of freeRect (original design) — lay zones out in zoneRects
  const freeRect = rect("free", L + F_.left + F_.aisle, R - F_.right - F_.aisle, B + F_.back + F_.aisle, N - F_.front - F_.aisle, 0, { hubInside: true });
  const [fcx, fcz] = rectC(freeRect);
  const hub = rect("hub", fcx - 2.4, fcx + 2.4, fcz - 1.7, fcz + 1.7, 2.6);   // visual centre: long table + whiteboard + pendants
  // every usable zone area = freeRect minus the hub and a 0.3 walk-around: left / right full-depth strips and
  // the strips in front of (+z) and behind (−z) the hub; disjoint, together they tile freeRect minus the hub ring
  const zoneRects = [
    rect("zones-left", freeRect.x0, hub.x0 - 0.3, freeRect.z0, freeRect.z1, 0),
    rect("zones-right", hub.x1 + 0.3, freeRect.x1, freeRect.z0, freeRect.z1, 0),
    rect("zones-front", hub.x0 - 0.3, hub.x1 + 0.3, hub.z1 + 0.3, freeRect.z1, 0),
    rect("zones-back", hub.x0 - 0.3, hub.x1 + 0.3, freeRect.z0, hub.z0 - 0.3, 0),
  ];

  // ---- entrance: in front of the elevator doors, midway between them (people walk in and out here)
  const entrance = [r2(core.x1 + 0.7), r2((doors[0].z0 + doors[1].z1) / 2)];

  // ---- ceilings (dollhouse fade group): bands along both glass walls + the meeting room's own ceiling
  const ceilings = [
    rect("ceil-back", L, R, B, B + F_.ceilBand, F_.ceilY),
    rect("ceil-left", L, L + F_.ceilBand, B + F_.ceilBand, core.z0, F_.ceilY),
    rect("ceil-meeting", L + F_.ceilBand, meeting.x1, B + F_.ceilBand, meeting.z1, F_.ceilY),
  ];

  // ---- structural columns on the glass line, only in the gaps between amenities
  const c = F_.column;
  const columns = [
    rect("col-corner", L, L + c, B, B + c, F_.ceilY),
    rect("col-back-a", meeting.x1 + 0.05, meeting.x1 + 0.05 + c, B, B + c, F_.ceilY),
    rect("col-back-b", pantry.x0 - 0.05 - c, pantry.x0 - 0.05, B, B + c, F_.ceilY),
    rect("col-left-a", L, L + c, printer.z1 + 0.0, printer.z1 + c, F_.ceilY),
  ];

  // ---- curtain wall mullions (positions along each glass wall)
  const mullions = { back: spaced(L, R, F_.mullion), left: spaced(B, N, F_.mullion) };

  // ---- lights resolved to positions
  const byName = { hub, pantry, meeting, lounge, reception };
  const lights = FLOOR_LIGHTS.map((l) => { const [x, z] = rectC(byName[l.at]); return { ...l, x: r2(x), z: r2(z) }; });

  return {
    w, d, hx, hz, L, R, B, N,
    meeting, lounge, loungeSpan, pantry, backFill, core, doors, landing, reception, waiting, frontFill, nearKeeps, plots,
    printer, leftFill, rightFill, amenities, freeRect, hub, zoneRects, entrance, ceilings, columns, mullions, lights,
  };
}

/** Light budget check (Prompt v4 §13 point-light count): floor lights + reserve fit in 12 and obey §7 ranges. */
export function checkLightBudget(lights = FLOOR_LIGHTS, { total = 12, reserve = 4 } = {}) {
  const bad = lights.filter((l) => !(l.intensity >= 0.5 && l.intensity <= 1.2 && l.distance >= 4 && l.distance <= 9));
  return { used: lights.length, left: total - lights.length, ok: lights.length + reserve <= total && bad.length === 0, bad };
}

/**
 * The mod box inside a plot, 3.8 (x) × 3.0 (z), front +z in both: `meeting` boxes are 2.6 high at x0 + 0.6…4.4,
 * z0 + 0.2…3.2; `near` ones are 1.2 high, the plot inset by its 0.2 rim on every side.
 */
export function modBox(plot, which) {
  const M = MOD_BOX;
  if (which === "near") return rect(`mod-box-${which}`, plot.x0 + NEAR_RIM, plot.x1 - NEAR_RIM, plot.z0 + NEAR_RIM, plot.z1 - NEAR_RIM, M.hNear);
  return rect(`mod-box-${which}`, plot.x0 + M.dx0, plot.x0 + M.dx1, plot.z0 + M.dz0, plot.z0 + M.dz1, M.h);
}
