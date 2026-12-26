// Space around the ship: stars, the ringed planet behind the left end with its moon, and the real weather in translation: rain is a
// meteor shower, snow an aurora over the planet's edge, fog cosmic dust. All of it is farther away than the camera ever gets, so
// nothing passes in front of the ship; a change fades and builds nothing.
import { ctex, glowSprite, mulberry32 } from "../../scene/style.js";
import { add, group } from "./kit.js";

const PI = Math.PI, FADE = 2;
/** How much haze: the planet has to stay recognisable at heavy. */
export const DUST = Object.freeze({ light: 0.16, medium: 0.32, heavy: 0.5 });
/** Distances from the middle of the ship (the camera stays within about 145), and of the planet from the first view. */
const FAR = Object.freeze({ specks: 150, haze: 166, meteors: 440, stars: 560, planet: 330 });
/** Behind each other in this order, all behind the ship's own glass. */
const ORDER = Object.freeze({ stars: -6, halo: -5, ring: -4, sky: -3, dust: -2 });

const planetTexture = () => ctex(2048, 1024, (g, w, h) => {
  const rnd = mulberry32(77), cols = ["#d98a5c", "#e9b483", "#c46a48", "#f0cfa2", "#b9573f", "#e2a06c", "#8f4a46", "#eac092"];
  let y = 0, i = 0; g.fillStyle = cols[0]; g.fillRect(0, 0, w, h);
  while (y < h) {
    const b = 24 + rnd() * 90, a = 6 + rnd() * 20, f = 2 + Math.floor(rnd() * 4), ph = rnd() * 7; g.fillStyle = cols[i++ % cols.length]; g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w; x += 16) g.lineTo(x, y + a * Math.sin((x / w) * 2 * PI * f + ph) + a * 0.5 * Math.sin((x / w) * 2 * PI * f * 3 + ph * 2));
    g.lineTo(w, h); g.fill(); y += b;
  }
  for (let k = 0; k < 26; k++) { const x = rnd() * w, yy = h * (0.2 + 0.6 * rnd()), a = 14 + rnd() * 70; g.fillStyle = k % 4 ? "rgba(247,224,190,.75)" : "#4f9a98"; g.beginPath(); g.ellipse(x, yy, a, a * 0.26, 0, 0, 7); g.fill(); }
});
const cloudTexture = () => ctex(1024, 512, (g, w, h) => {
  const rnd = mulberry32(31); g.fillStyle = "#8d8296"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) { const x = rnd() * w, y = rnd() * h, r = 40 + rnd() * 130, c = ["190,160,150", "120,120,160", "90,80,110"][i % 3]; for (const dx of [-w, 0, w]) { const q = g.createRadialGradient(x + dx, y, 0, x + dx, y, r); q.addColorStop(0, `rgba(${c},.3)`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.fillRect(x + dx - r, y - r, 2 * r, 2 * r); } }
});

/** A ball in three steps of light from its own sun: the hour moves that sun, never the light on board. */
function ballMaterial(T, sun, map, color) {
  return new T.ShaderMaterial({
    uniforms: { sun, map: { value: map }, tint: { value: new T.Color(color) }, plain: { value: map ? 0 : 1 } },
    vertexShader: "varying vec2 vUv; varying vec3 vN; void main() { vUv = uv; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform vec3 sun; uniform sampler2D map; uniform vec3 tint; uniform float plain; varying vec2 vUv; varying vec3 vN; void main() { float d = dot(normalize(vN), sun); float k = d > 0.35 ? 1.0 : d > 0.0 ? 0.66 : 0.36; vec3 c = mix(texture2D(map, vUv).rgb, vec3(1.0), plain) * tint * k; gl_FragColor = vec4(c + vec3(0.02, 0.025, 0.05), 1.0); }",
  });
}
function auroraMaterial(T) {
  return new T.ShaderMaterial({
    uniforms: { strength: { value: 0 }, time: { value: 0 } }, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
    vertexShader: "varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform float strength; uniform float time; varying vec2 p;
      void main() {
        float a = atan(p.y, p.x), r = length(p), foot = 41.0 + 1.6 * sin(a * 5.0 + time * 0.21) + 1.1 * sin(a * 11.0 - time * 0.16);
        float h = (r - foot) / (15.0 + 6.0 * sin(a * 3.0 + time * 0.11));
        float rays = 0.62 + 0.24 * sin(a * 70.0 + 5.0 * sin(a * 7.0 + time * 0.13)) + 0.14 * sin(a * 163.0 - time * 0.3);
        float veil = 0.55 + 0.45 * sin(a * 2.0 + time * 0.07 + 1.2);
        float v = smoothstep(0.0, 0.1, h) * pow(max(0.0, 1.0 - h), 1.5) * rays * veil;
        gl_FragColor = vec4(mix(vec3(0.24, 0.95, 0.56), vec3(0.62, 0.32, 0.95), smoothstep(0.12, 0.7, h)), v * strength * 0.85);
      }`,
  });
}

/** Streaks on a far dome, all falling the same way. Each has its own rhythm and three paths it takes in turn. */
function createMeteors(T, parent) {
  const N = 700, rnd = mulberry32(2026), g = new T.BufferGeometry(), P = new Float32Array(N * 12), K = new Float32Array(N * 12), index = [], fall = new T.Vector3(-0.5, -0.84, 0.2).normalize();
  const path = () => {
    for (;;) {
      const a = rnd() * 2 * PI, y = -0.92 + rnd() * 1.35, q = Math.sqrt(1 - y * y), s = new T.Vector3(q * Math.cos(a), y, q * Math.sin(a)), f = fall.clone().addScaledVector(s, -fall.dot(s));
      if (f.length() < 0.55) continue; f.normalize();
      if (f.y < -0.45) return { s, f, len: 0.16 + rnd() * 0.12 };
    }
  };
  const list = Array.from({ length: N }, () => ({ every: 6 + rnd() * 9, from: rnd() * 15, lasts: 1 + rnd() * 0.9, bright: 0.5 + rnd() * 0.5, paths: [path(), path(), path()] }));
  const head = new T.Vector3(), tail = new T.Vector3(), side = new T.Vector3();
  const lay = (i, m, k, light) => {
    const { s, f, len } = m.paths[Math.floor(m.at ?? 0) % 3], on = (v, w) => v.copy(s).multiplyScalar(Math.cos(w)).addScaledVector(f, Math.sin(w)).multiplyScalar(FAR.meteors);
    on(head, k * len); on(tail, k * len - 0.09 * m.bright - 0.03); side.crossVectors(s, f).multiplyScalar(0.7 + 0.8 * m.bright);
    [[head, 1], [head, -1], [tail, 0.15], [tail, -0.15]].forEach(([v, w], j) => { const o = i * 12 + j * 3; P[o] = v.x + side.x * w; P[o + 1] = v.y + side.y * w; P[o + 2] = v.z + side.z * w; const c = j < 2 ? light : 0; K[o] = c * 1.5; K[o + 1] = c * 1.65; K[o + 2] = c * 1.8; });
  };
  list.forEach((m, i) => { lay(i, m, 0, 0); index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3); });
  g.setAttribute("position", new T.BufferAttribute(P, 3)); g.setAttribute("color", new T.BufferAttribute(K, 3)); g.setIndex(index);
  const mesh = add(parent, g, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false }), false);
  mesh.frustumCulled = false; mesh.renderOrder = ORDER.sky; let clock = 0;
  return {
    mesh, set: (v) => { mesh.material.opacity = v; },
    update(dt) {
      clock += dt;
      list.forEach((m, i) => {
        const c = (clock + m.from) / m.every, n = Math.floor(c), k = ((c - n) * m.every) / m.lasts;
        if (k < 1) { m.at = n; m.lit = true; lay(i, m, k, m.bright * Math.sin(PI * k)); } else if (m.lit) { m.lit = false; for (let j = 0; j < 12; j++) K[i * 12 + j] = 0; }
      });
      g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true;
    },
  };
}

/** One strength that walks to its goal in FADE seconds, from wherever it is. */
function fader(show) {
  let now = 0, goal = 0, rate = 0; show(0);
  return { to(v, atOnce) { goal = v; rate = Math.abs(v - now) / FADE; if (atOnce) show((now = v)); }, update(dt) { if (now !== goal) { now = now < goal ? Math.min(goal, now + rate * dt) : Math.max(goal, now - rate * dt); show(now); } }, get now() { return now; } };
}

/** → { group, setTime(minutes), setWeather(real), update(dt, t) }. Freed with the group (kit.js free). */
export function createOutside(parent, plan) {
  const T = globalThis.THREE, g = group(parent, plan.center.x, 0, plan.center.z), rnd = mulberry32(9); g.userData.live = true; g.name = "space";
  const points = (n, at, size, extra) => {
    const pos = [], col = []; for (let i = 0; i < n; i++) { const a = rnd() * 2 * PI, y = Math.max(-1, rnd() * 1.7 - 1.25), q = Math.sqrt(1 - Math.min(1, y * y)), r = at(), k = 0.35 + 0.65 * rnd(); pos.push(r * q * Math.cos(a), r * y, r * q * Math.sin(a)); col.push(k, k, k * (0.9 + 0.2 * rnd())); }
    const geo = new T.BufferGeometry(); geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); geo.setAttribute("color", new T.Float32BufferAttribute(col, 3));
    const p = new T.Points(geo, new T.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true, fog: false, transparent: true, ...extra })); p.frustumCulled = false; return p;
  };
  const stars = points(1500, () => FAR.stars, 2.4); stars.renderOrder = ORDER.stars; stars.name = "space stars"; g.add(stars);

  // the planet: behind the left end as the first view sees it, whatever the length of the ship
  const eye = new T.Vector3(...plan.scale.home.position), look = new T.Vector3(plan.own.left - 3, 3.0, plan.center.z - 4.5).sub(eye).normalize(), p = group(g); p.position.copy(eye).addScaledVector(look, FAR.planet).sub(g.position);
  const view = look.clone().negate(), right = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), view).normalize(), under = new T.Vector3().crossVectors(right, view).normalize(), sun = { value: view.clone() };
  const ball = add(p, new T.SphereGeometry(40, 64, 40), ballMaterial(T, sun, planetTexture(), 0xb4b0b8), false); ball.rotation.set(0.35, 0.6, 0.3); ball.name = "space planet";
  const moon = add(p, new T.SphereGeometry(6, 32, 20), ballMaterial(T, sun, null, 0x9aa2b2), false); moon.position.set(75, 40, 10); moon.name = "space moon";
  const halo = glowSprite(0x8fc4ff, 150, 0.4, { fog: false }); halo.renderOrder = ORDER.halo; p.add(halo);
  for (const [a, b, o] of [[54, 72, 0.42], [75, 78, 0.3]]) { const r = add(p, new T.RingGeometry(a, b, 96), new T.MeshBasicMaterial({ color: 0xe6c9a0, transparent: true, opacity: o, side: T.DoubleSide, fog: false, depthWrite: false })); r.rotation.set(-1.25, 0.35, 0); r.renderOrder = ORDER.ring; r.name = "space ring"; }

  const meteors = createMeteors(T, g); meteors.mesh.name = "space meteors";
  const aurora = add(p, new T.RingGeometry(38, 64, 160, 1), auroraMaterial(T), false); aurora.name = "space aurora"; aurora.renderOrder = ORDER.sky; aurora.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), view);
  const dust = group(g); dust.name = "space dust";
  const haze = add(dust, new T.SphereGeometry(FAR.haze, 32, 20), new T.MeshBasicMaterial({ map: cloudTexture(), color: 0x9a94a6, side: T.BackSide, transparent: true, opacity: 0, fog: false, depthWrite: false }), false); haze.name = "dust haze"; haze.renderOrder = ORDER.dust;
  const specks = points(700, () => FAR.specks + rnd() * 10, 2, { opacity: 0, depthWrite: false }); specks.renderOrder = ORDER.dust; specks.name = "dust specks"; dust.add(specks);

  const fades = {
    rain: fader((v) => { meteors.mesh.visible = v > 0; meteors.set(v); }),
    snow: fader((v) => { aurora.visible = v > 0; aurora.material.uniforms.strength.value = v; }),
    fog: fader((v) => { dust.visible = v > 0; haze.material.opacity = v; specks.material.opacity = Math.min(1, v * 1.8); }),
  };
  let started = false, minutes = null;
  return {
    group: g,
    setTime(m) {
      if (m === minutes) return; minutes = m;
      const a = ((m - 720) / 1440) * 2 * PI;   // noon: from behind the viewer; midnight: only the lower edge is lit
      sun.value.copy(view).multiplyScalar(Math.cos(a)).addScaledVector(right, Math.sin(a)).addScaledVector(under, 0.5).normalize();
    },
    setWeather(real) {
      const kind = real?.kind ?? null, fog = Object.hasOwn(DUST, real?.fog ?? "") ? real.fog : kind === "fog" ? "light" : null;
      fades.rain.to(kind === "rain" ? 1 : 0, !started); fades.snow.to(kind === "snow" ? 1 : 0, !started); fades.fog.to(fog ? DUST[fog] : 0, !started);
    },
    update(dt, t) {
      started = true;
      for (const f of Object.values(fades)) f.update(dt);
      if (fades.rain.now) meteors.update(dt);
      if (fades.snow.now) aurora.material.uniforms.time.value += dt;
      if (fades.fog.now) dust.rotation.y += dt * 0.006;
      ball.rotation.y = 0.6 + t * 0.004;
    },
  };
}
