// Prompt v4 §4 camera + OrbitControls + per-frame target clamp (free orbit inside those parameters).
// The numbers below are Prompt v4's for a 20×20 floor; setFloorBounds() rescales position offset, distance
// limits, far plane and target clamp by s = max(w, d) / 20 (bounds.js) for a larger or smaller office.
// Deviation: minPolarAngle 0 (can look straight down) → π/4 (pitch at most 45°). Reason: the person's request (2026-12-04); the roof fade (polar < 0.61) therefore no longer triggers.
// Deviation: wheel = zoom → trackpad two-finger drag = pan, two-finger pinch (Ctrl+wheel) = zoom, mouse wheel still zooms. Reason: the person's request (2026-12-04).
import { deriveView, DEFAULT_BOUNDS } from "./bounds.js";
const R = () => globalThis.THREE;

export const CAMERA = Object.freeze({ fov: 30, near: 0.5, far: 800, position: [27, 23, 31], target: [0, 1.2, 0] });
export const ORBIT = Object.freeze({
  dampingFactor: 0.07, minDistance: 13, maxDistance: 85, maxPolarAngle: 0.48 * Math.PI,
  rotateSpeed: 0.6, zoomSpeed: 0.8, panSpeed: 0.6,
});
/** Highest camera pitch: 45° above the floor (polar angle from straight up ≥ π/4). */
export const MIN_POLAR = Math.PI / 4;
/** Trackpad: world units per pixel at the target distance are scaled by this; pinch zoom per wheel delta unit. */
export const GESTURE = Object.freeze({ pan: 1, pinch: 0.01, wheel: 0.0015 });

/**
 * What a wheel event means. Pinch on a trackpad arrives as ctrl+wheel (Chromium on macOS and Linux) → zoom;
 * a mouse wheel notch (wheelDeltaY a multiple of 120, no sideways part) → zoom; anything else (two-finger drag) → pan.
 */
export function wheelIntent(e) {
  if (e.ctrlKey) return "pinch";
  const wy = e.wheelDeltaY;
  if (!e.deltaX && typeof wy === "number" && wy !== 0 && wy % 120 === 0) return "wheel";
  if (e.deltaMode === 1 || e.deltaMode === 2) return "wheel";    // line / page scrolling = a mouse
  return "pan";
}

/** Wheel events closer than this belong to one gesture (a swipe and its momentum, or a run of notches). */
export const BURST_MS = 150;
/**
 * Per-gesture intent: a burst keeps the intent of its first event, so a trackpad swipe whose deltas happen to be
 * multiples of 40 px never zooms mid-pan and an accelerated mouse wheel never pans; a sideways part turns a burst
 * into a pan. Pinch (ctrl) is decided per event. → classify(e, now) → "pinch" | "wheel" | "pan".
 */
export function wheelClassifier(burstMs = BURST_MS) {
  let intent = null, last = -Infinity;
  return (e, now) => {
    const gap = now - last; last = now;
    if (e.ctrlKey) return "pinch";
    if (gap > burstMs || intent == null || intent === "pinch") intent = wheelIntent(e);
    else if (intent === "wheel" && e.deltaX) intent = "pan";
    return intent;
  };
}
/** Pinch delta clamp: ctrl + a real mouse wheel sends ±100 per notch; trackpad pinches send a few units. */
export const PINCH_MAX = 10;

/** Camera offset from target after a zoom by factor k (> 1 = farther), distance kept inside [min, max]. */
export function zoomOffset(off, k, min, max) {
  const d = Math.hypot(off.x, off.y, off.z) || 1;
  const nd = Math.max(min, Math.min(max, d * k));
  const f = nd / d;
  return { x: off.x * f, y: off.y * f, z: off.z * f };
}

/**
 * Ground-plane pan for a two-finger drag of (dx, dy) pixels: the floor follows the fingers.
 * az = camera azimuth around +y (atan2(off.x, off.z)); upp = world units per pixel. → {x, z} to add to target and camera.
 */
export function panDelta(dx, dy, az, upp, elevation = Math.PI / 2) {
  const rx = Math.cos(az), rz = -Math.sin(az);      // screen right on the floor
  const fx = -Math.sin(az), fz = -Math.cos(az);     // screen up on the floor (away from the camera)
  const v = dy / Math.max(0.2, Math.sin(elevation)); // a screen pixel up covers 1/sin(elevation) on the tilted floor
  return { x: (dx * rx - v * fx) * upp, z: (dx * rz - v * fz) * upp };
}

export const TARGET_BOX = Object.freeze({ x: [-7, 7], y: [0, 4], z: [-7, 7] });

/** Portrait screens: distance × (1 + (1 − aspect) × 1.1). */
export const portraitScale = (aspect) => (aspect < 1 ? 1 + (1 - aspect) * 1.1 : 1);

/** Clamp target into TARGET_BOX and move the camera by the same offset (no view jump). Returns true if it moved. */
export function clampTarget(target, cam, box = TARGET_BOX) {
  const c = (v, [a, b]) => Math.max(a, Math.min(b, v));
  const nx = c(target.x, box.x), ny = c(target.y, box.y), nz = c(target.z, box.z);
  const dx = nx - target.x, dy = ny - target.y, dz = nz - target.z;
  if (!dx && !dy && !dz) return false;
  target.x = nx; target.y = ny; target.z = nz;
  cam.x += dx; cam.y += dy; cam.z += dz;
  return true;
}

/**
 * Named views for screenshots / overrides: azimuth offset (rad, around +y from the default view),
 * polar angle (rad from +y; null = keep default) and distance factor.
 */
export const VIEWS = Object.freeze({
  default: { az: 0, polar: null, dist: 1 },
  rotated: { az: -1.25, polar: null, dist: 1 },   // swing round to the −x side (Prompt v4 §2.8 "the rotated one")
  top: { az: 0, polar: Math.PI / 4, dist: 1 },   // highest allowed view (45° pitch cap; the old 0.45 dollhouse view is gone)
  close: { az: 0, polar: null, dist: 0.62 },
  desks: { az: 0.3, polar: 0.92, dist: 0.4 },     // F4: close look at the desk pods (screenshots, inspection)
  person: { az: 0.12, polar: 1.0, dist: 0.3 },     // F5: closest look at one pod (with a target: --focus <address>)
});

/** scale: how the theme wants its floor shown (Scale); views: its named views, on top of VIEWS. Camera now; OrbitControls once the canvas exists (attach). */
export function createCamera(aspect, bounds = DEFAULT_BOUNDS, { scale = null, views = null } = {}) {
  const T = R();
  const camera = new T.PerspectiveCamera(CAMERA.fov, aspect, CAMERA.near, CAMERA.far);
  let view = deriveView(bounds, scale), own = scale;
  const tgt = () => (own?.home ? new T.Vector3(...own.home.target) : new T.Vector3(CAMERA.target[0] + view.center.x, CAMERA.target[1], CAMERA.target[2] + view.center.z));
  // home: Prompt v4 offset (27, 23, 31) − target, × floor scale s, × portrait factor
  const home = (a) => (own?.home ? new T.Vector3(...own.home.position).sub(tgt()) : new T.Vector3(...CAMERA.position).sub(new T.Vector3(...CAMERA.target)).multiplyScalar(view.s))
    .multiplyScalar(portraitScale(a)).add(tgt());
  let controls = null, wheelDom = null, wheelEnd = 0;
  /** The default view as last taken, so that a new floor size can tell whether someone has moved the camera since. */
  let framed = null;
  let glide = null;   // { t0, ms, step(e) } — an eased camera move (a slide, or a turn about a point), e: 0 → 1
  const classify = wheelClassifier();
  const onWheel = (e) => {
    if (!controls || !controls.enabled) return;
    e.preventDefault(); e.stopImmediatePropagation();
    // a wheel gesture (a burst: one swipe, one pinch, a run of notches) is user input like a drag: start … change … end,
    // as OrbitControls sends them (the welcome tour's camera lesson listens; a glide in progress gives way, as to a drag)
    if (wheelEnd) clearTimeout(wheelEnd); else controls.dispatchEvent({ type: "start" });
    const kind = classify(e, performance.now());
    const off = camera.position.clone().sub(controls.target);
    if (kind === "pan") {
      const h = wheelDom?.clientHeight || 800;
      const upp = (2 * off.length() * Math.tan((camera.fov * Math.PI) / 360)) / h * GESTURE.pan;
      const elev = Math.asin(Math.min(1, Math.max(-1, off.y / (off.length() || 1))));
      const d = panDelta(e.deltaX, e.deltaY, Math.atan2(off.x, off.z), upp, elev);
      controls.target.x += d.x; controls.target.z += d.z;
      camera.position.x += d.x; camera.position.z += d.z;
    } else {
      const dy = kind === "pinch" ? Math.max(-PINCH_MAX, Math.min(PINCH_MAX, e.deltaY)) : e.deltaY;
      const k = Math.exp(dy * (kind === "pinch" ? GESTURE.pinch : GESTURE.wheel));
      const o = zoomOffset(off, k, controls.minDistance, controls.maxDistance);
      camera.position.set(controls.target.x + o.x, controls.target.y + o.y, controls.target.z + o.z);
    }
    clampTarget(controls.target, camera.position, view.clamp);
    controls.dispatchEvent({ type: "change" });
    wheelEnd = setTimeout(() => { wheelEnd = 0; controls?.dispatchEvent({ type: "end" }); }, BURST_MS);
  };
  const limits = () => {
    camera.far = view.far; camera.updateProjectionMatrix();
    if (controls) { controls.minDistance = view.minDistance; controls.maxDistance = view.maxDistance; }
  };
  camera.position.copy(home(aspect));
  camera.lookAt(tgt());
  framed = { position: camera.position.clone(), target: tgt() };
  limits();

  const glideHome = (ms = 700) => {
    const p0 = camera.position.clone(), t0 = controls.target.clone(), p1 = home(camera.aspect), t1 = tgt();
    framed = { position: p1.clone(), target: t1.clone() };
    glide = { t0: performance.now(), ms, home: true, step: (e) => { camera.position.lerpVectors(p0, p1, e); controls.target.lerpVectors(t0, t1, e); } };
  };

  const api = {
    camera,
    get controls() { return controls; },
    get view() { return view; },
    attach(dom) {
      // registered before OrbitControls so its own wheel zoom never sees the event
      dom.addEventListener("wheel", onWheel, { passive: false });
      wheelDom = dom;
      controls = new T.OrbitControls(camera, dom);
      controls.target.copy(tgt());
      controls.enableDamping = true;
      Object.assign(controls, ORBIT);
      controls.minPolarAngle = MIN_POLAR;
      controls.addEventListener?.("start", () => { glide = null; });   // a drag / zoom by hand wins over a glide
      limits();
      controls.update();
      return controls;
    },
    update() {
      if (!controls) return;
      if (glide) {
        const k = Math.min(1, (performance.now() - glide.t0) / glide.ms), e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
        glide.step(e);
        if (k >= 1) glide = null;
      }
      controls.update(); clampTarget(controls.target, camera.position, view.clamp);
    },
    /** Slide the view by (dx, dz) on the floor over ms (eased): camera and target together, so angle and zoom stay. */
    glideBy(dx, dz, ms = 650) {
      if (!controls || !(Math.abs(dx) + Math.abs(dz) > 1e-3)) return false;
      const c0 = camera.position.clone(), t0 = controls.target.clone();
      glide = { t0: performance.now(), ms, step: (e) => {
        camera.position.set(c0.x + dx * e, c0.y, c0.z + dz * e); controls.target.set(t0.x + dx * e, t0.y, t0.z + dz * e);
      } };
      return true;
    },
    /**
     * Turn the camera where it stands (like turning one's head): yaw left / right (radians about +y) and pitch up / down.
     * The look-at point becomes where the new view meets the floor at the current target's height, so the orbit keeps
     * working from there. → { target, distance, ok }: ok when that point is inside the target box, the distance and the
     * tilt inside the orbit limits (else the controls would move the camera itself).
     */
    turnPose(yaw, pitch = 0) {
      const C = camera.position, T0 = controls ? controls.target : tgt();
      const d = T0.clone().sub(C).normalize();
      const az = Math.atan2(d.x, d.z) + yaw, el = Math.asin(Math.max(-1, Math.min(1, d.y))) + pitch;
      const dir = new T.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
      if (dir.y > -1e-3) return { ok: false };
      const t = (T0.y - C.y) / dir.y;
      const target = C.clone().addScaledVector(dir, t);
      const box = view.clamp ?? TARGET_BOX, polar = Math.acos(-dir.y);
      const inBox = target.x >= box.x[0] && target.x <= box.x[1] && target.z >= box.z[0] && target.z <= box.z[1];
      const minD = controls?.minDistance ?? 0, maxD = controls?.maxDistance ?? Infinity;
      const minP = controls?.minPolarAngle ?? 0, maxP = controls?.maxPolarAngle ?? Math.PI;
      return { target, distance: t, ok: inBox && t >= minD && t <= maxD && polar >= minP - 1e-6 && polar <= maxP + 1e-6 };
    },
    /** turnPose, eased over ms: the camera stays where it is, only where it looks moves. */
    turnInPlace(yaw, pitch = 0, ms = 700) {
      if (!controls || (Math.abs(yaw) < 1e-4 && Math.abs(pitch) < 1e-4)) return false;
      const c0 = camera.position.clone(), start = controls.target.clone();
      const d = start.clone().sub(c0).normalize();
      const az0 = Math.atan2(d.x, d.z), el0 = Math.asin(Math.max(-1, Math.min(1, d.y)));
      const dir = new T.Vector3();
      glide = { t0: performance.now(), ms, step: (e) => {
        const az = az0 + yaw * e, el = el0 + pitch * e;
        dir.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
        camera.position.copy(c0);
        if (dir.y < -1e-3) controls.target.copy(c0).addScaledVector(dir, (start.y - c0.y) / dir.y);
      } };
      return true;
    },
    get gliding() { return !!glide; },
    resize(a) { camera.aspect = a; camera.updateProjectionMatrix(); },
    polar() { return controls ? controls.getPolarAngle() : 1; },
    /** New floor extent: rescale limits/clamp and go back to the default framing when reframe: true (initial frame). A theme
     *  with a view of its own (a ship that grows and shrinks): the camera also goes there, gently, if nobody has moved it. */
    setFloorBounds(b, { reframe = false, scale: sc = null } = {}) {
      const still = !!sc?.home && !!own?.home && !!controls && !!framed && (glide ? glide.home === true : camera.position.distanceTo(framed.position) < 0.05 && controls.target.distanceTo(framed.target) < 0.05);
      own = sc; view = deriveView(b, sc);
      limits();
      if (reframe) api.setView("default"); else if (still) glideHome();
      return view;
    },
    /** Named view; at: optional {x, z, shiftX?} look-at point on the floor (screenshots: --focus), clamped like any target. */
    setView(name, at = null) {
      const v = VIEWS[name] ?? views?.[name];
      if (!v) return false;
      const t = tgt();
      if (at) { t.x = at.x; t.z = at.z; t.y = 0.8; }
      const s = new T.Spherical().setFromVector3(home(camera.aspect).sub(t));
      s.theta += v.az;
      if (v.polar != null) s.phi = v.polar;
      s.radius = Math.max(view.minDistance, Math.min(view.maxDistance, (v.dist < 1 && own?.closeUp ? own.closeUp : s.radius) * v.dist));
      s.makeSafe();
      const off = new T.Vector3().setFromSpherical(s);
      // F6: at.shiftX = fraction of the view width to move the look-at point right, so the subject sits left of the
      // conversation drawer (camera and target move together along the screen's right vector: the angle is unchanged)
      const sx = Number(at?.shiftX) || 0;
      if (sx) {
        const right = new T.Vector3().crossVectors(off.clone().negate(), camera.up).normalize();
        t.addScaledVector(right, sx * 2 * s.radius * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
      }
      camera.position.copy(off.add(t));
      framed = name === "default" && !at ? { position: camera.position.clone(), target: t.clone() } : null; if (glide?.home) glide = null;
      if (controls) { controls.target.copy(t); controls.update(); clampTarget(controls.target, camera.position, view.clamp); } else camera.lookAt(t);
      return true;
    },
    dispose() { if (wheelEnd) clearTimeout(wheelEnd); wheelDom?.removeEventListener("wheel", onWheel); controls?.dispose(); },
  };
  return api;
}
