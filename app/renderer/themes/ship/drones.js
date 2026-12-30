// Working buddies on board: small white cylinders that float behind the chair on waves of antigravity, each on a line of thought from
// the person's head, cut when one fails. One whose work is done rises
// through a portal that opens above it; a failed one is red, a colour no carpet has.
import { flock, joined } from "../shared/flock.js";
import { toonMat, smoothstep, OUTLINE_COLOR } from "../../scene/style.js";

const MOST = 4, PI = Math.PI, BLUE = 0x1f86e0, FAILED = 0xe0301e, WHITE = 0xd8d7d4, WAVES = 3, PERIOD = 2.4;
/** The portal: its height (one for all: whatever is above it is cut off), its radius, and seconds after leaving: open, all the way through, shut. */
const PORTAL = 3.3, RADIUS = 0.28, OPEN = 0.9, THROUGH = 2.3, SHUT = 2.9;
const openness = (/** @type {number | null} */ out) => (out === null ? 0 : smoothstep(Math.min(1, out / OPEN)) * (1 - smoothstep(Math.min(1, Math.max(0, (out - THROUGH) / (SHUT - THROUGH))))));
/** Around the back of the chair: [angle from straight behind, height, distance]. */
const PLACES = [[0, 2.1, 0.5], [-0.62, 1.66, 0.52], [0.62, 1.76, 0.52], [0.1, 1.46, 0.7]];
/** Half the outline of the cylinder, from the middle of the bottom to the middle of the top: [radius, height]; q: how much larger. */
const HALF = (q = 0) => [[0, -0.14 - q], [0.07 + q, -0.14 - q], [0.094 + q, -0.125 - q], [0.1 + q, -0.1], [0.1 + q, 0.1], [0.094 + q, 0.125 + q], [0.07 + q, 0.14 + q], [0, 0.146 + q]];

/** Rings whose colour says how strong they are (red) and whether something failed (green). */
function waveMaterial(T) {
  const m = new T.MeshBasicMaterial({ color: BLUE, transparent: true, depthWrite: false, side: T.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uFailed = { value: new T.Color(FAILED) };
    s.fragmentShader = `uniform vec3 uFailed;\n${s.fragmentShader.replace("#include <color_fragment>", "diffuseColor.rgb = mix(diffuseColor.rgb, uFailed, vColor.g); diffuseColor.a *= vColor.r;")}`;
  };
  return m;
}

/** A disc into another dimension: arms that turn inwards, a bright rim. See-through, as the camera looks at it from above. */
function portalMaterial(T, clock) {
  const m = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: T.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = clock;
    s.vertexShader = `varying vec2 vAt;\n${s.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>\n\tvAt = position.xz / ${RADIUS.toFixed(2)};`)}`;
    s.fragmentShader = `varying vec2 vAt; uniform float uTime;\n${s.fragmentShader.replace("#include <color_fragment>", `
      float r = length(vAt), arm = 0.5 + 0.5 * sin(atan(vAt.y, vAt.x) * 3.0 + 7.0 * log(r + 0.08) + uTime * 5.0), rim = smoothstep(0.8, 0.93, r);
      vec3 deep = mix(vec3(0.05, 0.02, 0.2), vec3(0.42, 0.2, 0.95), arm * smoothstep(0.05, 0.6, r));
      diffuseColor = vec4(mix(deep, vec3(0.45, 0.85, 1.0), rim), mix(0.62 + 0.2 * arm, 1.0, rim));`)}`;
  };
  return m;
}

/** A line of short dashes that run from the head to the cylinder. */
function thoughtMaterial(T, clock) {
  const m = new T.MeshBasicMaterial({ color: BLUE, transparent: true, opacity: 0.75, depthWrite: false });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = clock;
    s.vertexShader = `varying float vAlong;\n${s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n#ifdef USE_INSTANCING\n\tvAlong = (position.y + 0.5) * length(instanceMatrix[1].xyz);\n#endif")}`;
    s.fragmentShader = `varying float vAlong; uniform float uTime;\n${s.fragmentShader.replace("#include <color_fragment>", "if (fract(vAlong * 14.0 - uTime * 1.6) > 0.55) discard;")}`;
  };
  return m;
}

export function buildDrones(ctx) {
  const T = globalThis.THREE, cut = [new T.Plane(new T.Vector3(0, -1, 0), PORTAL)], clock = { value: 0 }, turned = (points) => new T.LatheGeometry(points.map(([x, y]) => new T.Vector2(x, y)), 28), tube = (r, h, y) => new T.CylinderGeometry(r, r, h, 28, 1, true).translate(0, y, 0), plain = (color, more = {}) => new T.MeshBasicMaterial({ color, clippingPlanes: cut, ...more });
  const wave = (n) => ({
    name: "wave", geometry: new T.RingGeometry(0.076, 0.1, 36).rotateX(-PI / 2), material: Object.assign(waveMaterial(T), { clippingPlanes: cut }),
    move(/** @type {any} */ o, /** @type {number} */ t) {
      const k = (((t + (o.out ?? 0) + o.seed) / PERIOD + n / WAVES) % 1 + 1) % 1;
      return { y: -0.17 - k * 0.09, wide: 0.75 + k * 1.35, color: [Math.min(1, k * 8) * (1 - k) ** 0.9 * (o.failed && o.out === null ? 0.8 : 1), o.failed ? 1 : 0, 0] };
    },
  });
  const portal = {
    name: "portal", geometry: new T.CircleGeometry(1, 40).rotateX(-PI / 2).scale(RADIUS, 1, RADIUS), material: portalMaterial(T, clock),
    move(/** @type {any} */ o) { const size = Math.max(0.01, o.size * smoothstep(o.k)); return { y: (PORTAL - o.y) / size, wide: openness(o.out) / size, color: [1, 1, 1] }; },
  };
  const near = (/** @type {any} */ h) => h.head && Math.hypot(h.head.x - h.chair[0], h.head.z - h.chair[1]) < 1.6;
  const all = flock(ctx, {
    most: MOST, leave: SHUT + 0.05, number: { fill: "#d8f4ff", edge: "#0f3a66", size: 0.36, up: 0.34 },
    parts: [
      { name: "buddy", geometry: turned(HALF()), material: toonMat({ side: T.DoubleSide, clippingPlanes: cut }), color: (o) => (o.failed ? 0xd8402f : WHITE) },
      { geometry: turned(HALF(0.014)), material: plain(OUTLINE_COLOR, { side: T.BackSide }) },
      { geometry: joined([tube(0.102, 0.008, -0.075), tube(0.102, 0.008, 0.1)]), material: plain(0x8d8f98) },
      { geometry: joined([tube(0.103, 0.03, 0.05), new T.CircleGeometry(0.066, 24).rotateX(PI / 2).translate(0, -0.143, 0)]), material: plain(0xffffff), color: (o) => (o.failed ? 0xffc9bf : BLUE) },
      ...Array.from({ length: WAVES }, (_, n) => wave(n)), portal,
    ],
    string: { material: thoughtMaterial(T, clock), r: 0.006, end: 0.15, held: true, tie: (h) => (near(h) ? [h.head.x, h.head.y - 0.05, h.head.z] : null) },
    place(o, h, t, out) {
      const [a, y, r] = PLACES[o.i % MOST], gone = out ?? 0, still = o.failed ? Math.max(0, 1 - gone * 2) : 0, at = t - gone;      // it leaves from where it was
      const yaw = h.facing + PI + a + (o.failed ? 0 : Math.sin(at * 0.35 + o.seed) * 0.08), from = y - still * 0.12 + (o.failed ? 0 : Math.sin(at * 0.7 + o.seed) * 0.035);
      o.size = 0.95 + 0.35 * o.big; o.y = from + (PORTAL + 0.25 - from) * Math.min(1, gone / THROUGH) ** 2;
      return { x: h.chair[0] + Math.sin(yaw) * r, y: o.y, z: h.chair[1] + Math.cos(yaw) * r, yaw: h.facing, tilt: still * 0.35, size: o.size };
    },
  });
  return { ...all, update(dt, t, head) { clock.value = t; all.update(dt, t, head); } };
}
