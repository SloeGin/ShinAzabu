// The real weather on the sea: rain with rings on the water, snow that vanishes on it, fog as a pale curtain between the train and the
// torii. Never over the train, which has no roof. A change fades; the first word a new shell hears counts at once.
import { ctex, mulberry32 } from "../../scene/style.js";

/** How much of what is behind the curtain is hidden. */
const FOG = Object.freeze({ light: 0.5, medium: 0.75, heavy: 0.92 }), FADE = 2.5, KEEP_OFF = 3.5, TOP = 13, RINGS = 170;
const TINT = Object.freeze({ mist: "#c3c8d6", day: "#cfd8df", dusk: "#a98a96", night: "#28324e" }), DROP = Object.freeze({ mist: 0xdfe6f2, day: 0xe8eef4, dusk: 0xe6cfd0, night: 0x8fa2cc });
const END = "\n#include <tonemapping_fragment>\n#include <encodings_fragment>\n}";

/** x, z: the middle; water: its height. */
export function createWeather(parent, { x: mx, z: mz, water }) {
  const T = globalThis.THREE, rnd = mulberry32(23), own = [], keep = (o) => (own.push(o), o), H = TOP - water, now = { rain: 0, snow: 0, fog: 0 }, want = { rain: 0, snow: 0, fog: 0 }; let told = false, ran = false;
  const place = (reach) => { const side = rnd() < 0.62 ? -1 : 1, z = side * (KEEP_OFF + (reach - KEEP_OFF) * rnd() ** 1.5); return [mx + 12 + (rnd() - 0.5) * 130, mz + z]; };
  const shader = (vertexShader, fragmentShader) => keep(new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { time: { value: 0 }, level: { value: 0 }, color: { value: new T.Color() } }, vertexShader, fragmentShader: fragmentShader + END }));
  const cloud = (name, make, points, attrs, material) => { const g = keep(new T.BufferGeometry()); for (const [k, v, n] of attrs) g.setAttribute(k, new T.BufferAttribute(new Float32Array(v), n)); g.name = name; const o = new make(g, material); o.name = name; o.frustumCulled = false; o.visible = false; o.raycast = () => {}; parent.add(o); return o; };

  // a streak: its lower end where it is now, its upper end 0.4 m higher; both wrap together
  const at = [], from = []; for (let i = 0; i < 1500; i++) { const [x, z] = place(45), y = rnd() * H; at.push(x, 0, z, x + 0.03, 0.4, z); from.push(y, y); }
  const rain = cloud("rain", T.LineSegments, 0, [["position", at, 3], ["from", from, 1]], shader(
    `attribute float from; uniform float time; varying float vA; void main() { float y = mod(from - time * 11.0, ${H.toFixed(1)}); vA = smoothstep(0.0, 1.5, ${H.toFixed(1)} - y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, ${water.toFixed(2)} + y + position.y, position.z, 1.0); }`,
    "uniform vec3 color; uniform float level; varying float vA; void main() { gl_FragColor = vec4(color, 0.3 * level * vA);"));
  const pos = [], seeds = []; for (let i = 0; i < 1300; i++) { const [x, z] = place(45); pos.push(x, rnd() * H, z); seeds.push(rnd()); }
  const snow = cloud("snow", T.Points, 0, [["position", pos, 3], ["seed", seeds, 1]], shader(
    `attribute float seed; uniform float time; varying float vA; void main() { float y = mod(position.y - time * (0.45 + 0.35 * seed), ${H.toFixed(1)}); vA = smoothstep(0.0, 0.35, y) * smoothstep(0.0, 1.5, ${H.toFixed(1)} - y);
      vec4 p = modelViewMatrix * vec4(position.x + 0.18 * sin(time * 0.6 + seed * 40.0), ${water.toFixed(2)} + y, position.z, 1.0); gl_PointSize = (3.0 + 3.0 * seed) * clamp(60.0 / -p.z, 0.6, 2.5); gl_Position = projectionMatrix * p; }`,
    "uniform vec3 color; uniform float level; varying float vA; void main() { float r = length(gl_PointCoord - 0.5); if (r > 0.5) discard; gl_FragColor = vec4(color, 0.8 * level * vA * (1.0 - smoothstep(0.25, 0.5, r)));"));

  // rings: the red of their colour is how strong they are
  const ringMat = keep(new T.MeshBasicMaterial({ transparent: true, depthWrite: false })); ringMat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <color_fragment>", "diffuseColor.a *= vColor.r;"); };
  const rings = new T.InstancedMesh(keep(new T.RingGeometry(0.82, 1, 20).rotateX(-Math.PI / 2)), ringMat, RINGS), spots = Array.from({ length: RINGS }, () => [...place(16), rnd(), 1.1 + rnd()]), m = new T.Matrix4(), c = new T.Color();
  rings.name = "rings"; rings.frustumCulled = false; rings.visible = false; rings.raycast = () => {}; parent.add(rings);
  const ripple = (t) => { spots.forEach(([x, z, s, every], i) => { const k = (t / every + s) % 1, r = 0.05 + 0.3 * k; rings.setMatrixAt(i, m.makeScale(r, 1, r).setPosition(x, water + 0.035, z)); rings.setColorAt(i, c.setRGB((1 - k) * 0.5 * now.rain, 0, 0)); }); rings.instanceMatrix.needsUpdate = true; rings.instanceColor.needsUpdate = true; };
  ripple(0);

  const veil = keep(ctex(8, 256, (g, w, h) => { const f = g.createLinearGradient(0, 0, 0, h); f.addColorStop(0, "rgba(255,255,255,0)"); f.addColorStop(0.55, "rgba(255,255,255,1)"); f.addColorStop(1, "rgba(255,255,255,1)"); g.fillStyle = f; g.fillRect(0, 0, w, h); }));
  const curtain = new T.Mesh(keep(new T.CylinderGeometry(230, 230, 90, 48, 1, true)), keep(new T.MeshBasicMaterial({ map: veil, transparent: true, depthWrite: false, side: T.BackSide, fog: false }))); curtain.name = "fog"; curtain.position.set(mx, water + 45, mz); curtain.visible = false; curtain.raycast = () => {}; parent.add(curtain);
  const show = (t) => {
    rain.visible = rings.visible = now.rain > 0; snow.visible = now.snow > 0; curtain.visible = now.fog > 0; curtain.material.opacity = now.fog;
    for (const [o, k] of [[rain, "rain"], [snow, "snow"]]) { o.material.uniforms.time.value = t; o.material.uniforms.level.value = now[k]; }
    if (rings.visible) ripple(t);
  };
  return {
    now,
    setPhase(phase) { curtain.material.color.set(TINT[phase]); ringMat.color.setHex(DROP[phase]); for (const o of [rain, snow]) o.material.uniforms.color.value.setHex(DROP[phase]); },
    set(real) { want.rain = real?.kind === "rain" ? 1 : 0; want.snow = real?.kind === "snow" ? 1 : 0; want.fog = FOG[real?.fog] ?? (real?.kind === "fog" ? FOG.light : 0); if (!told && !ran) { Object.assign(now, want); show(0); } told = true; },
    update(dt, t) { ran = true; for (const k of ["rain", "snow", "fog"]) now[k] += Math.max(-dt / FADE, Math.min(dt / FADE, want[k] - now[k])); show(t); },
    dispose() { for (const o of [rain, snow, rings, curtain]) parent.remove(o); rings.dispose(); for (const o of own) o.dispose(); },
  };
}
