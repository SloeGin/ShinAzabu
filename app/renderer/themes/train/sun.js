// The low sun: at dusk what mirrors it is brighter than the picture can show, and glows (scene/core.js bloom). Metal and water mirror it
// toward the eye, so that moves with the camera; else only the rims of the table cloths, as a whole table that bright is a white patch.
import { group } from "./kit.js";
import { look } from "./look.js";

export const SUN = 0xffe3b4;
/** Where it stands: a new vector of length 1. For the water it is lower than the light that throws the shadows, so its path reaches far out. */
export const toSun = (low = 1) => { const [x, y, z] = look.presets.dusk.dir.position; return new (globalThis.THREE.Vector3)(x, y * low, z).normalize(); };
export const LOW = 0.6;
/** How much sun there is, 0 to 1: from 17:00 it comes within ten minutes, toward 19:00 it goes. @param {number} minutes */
export const sunAt = (minutes) => Math.max(0, Math.min(1, (minutes - 1020) / 10, (1140 - minutes) / 10));

/** body: the train's own metres; near: the dining corner, which goes when a mod takes its place. cars: from, to; patterns: whose haze shines. */
export function createSun(body, near, { cars, patterns }) {
  const T = globalThis.THREE, g = group(body), own = [], keep = (x) => (own.push(x), x), all = []; g.name = "sun"; g.userData.live = true;
  const light = keep(new T.MeshBasicMaterial({ color: SUN, vertexColors: true, transparent: true, opacity: 0, depthWrite: false }));
  const put = (p, geo, x, y, z, seen) => {
    const P = geo.attributes.position, A = new Float32Array(P.count * 4); for (let i = 0; i < P.count; i++) A.set([1, 1, 1, seen(P.getX(i), P.getY(i))], i * 4); geo.setAttribute("color", new T.BufferAttribute(A, 4));
    const o = new T.Mesh(keep(geo), light); o.name = "sun edge"; o.position.set(x, y, z); o.userData.live = true; o.raycast = () => {}; o.visible = false; p.add(o); all.push(o); return o;
  };
  // The brass rail and the gilt moulding under the eaves are metal: the highlight is where the sun is mirrored toward the eye, so it
  // wanders along them as one looks around.
  const brass = keep(new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { sun: { value: toSun() }, level: { value: 0 }, color: { value: new T.Color(SUN) } },
    vertexShader: "varying vec3 vW, vN; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `uniform vec3 sun, color; uniform float level; varying vec3 vW, vN;
      void main() {
        vec3 h = normalize(sun + normalize(cameraPosition - vW)); float across = max(1.0 - h.x * h.x, 0.0001);
        float round = max(dot(normalize(vN), vec3(0.0, h.yz) / sqrt(across)), 0.0);
        gl_FragColor = vec4(color, level * min(1.0, 1.35 * pow(across, 34.0) * pow(round, 3.0)));
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`,
  }));
  const rail = (len, x, y, z, r) => { const o = new T.Mesh(keep(new T.CylinderGeometry(r, r, len, 16, 1, true).rotateZ(Math.PI / 2)), brass); o.name = "sun rail"; o.position.set(x, y, z); o.raycast = () => {}; o.visible = false; g.add(o); all.push(o); };
  for (const [a, b] of cars) { const len = b - a, mid = (a + b) / 2; rail(len - 0.1, mid, 1.12, 2.76, 0.03); rail(len - 0.02, mid, 2.944, -2.272, 0.042); }
  for (const x of [-0.93, 0.93]) put(near, new T.TorusGeometry(0.447, 0.015, 6, 20, Math.PI * 0.8).rotateX(Math.PI / 2), x, 0.762, 0.45, (u) => 0.65 - 0.8 * u).rotation.y = -0.4;
  let was = -1;
  return { set(k) { if (k === was) return; was = k; light.opacity = brass.uniforms.level.value = k; patterns.gild(0.3 * k); for (const o of all) o.visible = k > 0; }, dispose() { for (const o of own) o.dispose(); } };
}
