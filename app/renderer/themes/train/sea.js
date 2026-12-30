// The sea around the train: the line on its bank of gravel, water that mirrors, glints, and the torii far away. Only the line moves,
// sleepers and gravel together, by the clock alone, so a new shell goes on where the old one was; nothing here depends on how long the train is.
import { starfield } from "../shared/stars.js";
import { ctex, toon, toonMat, bx, cy, glowSprite, mulberry32 } from "../../scene/style.js";
import { group, add, extr, bake } from "./kit.js";
import { waterMirror } from "./mirror.js";
import { createWeather } from "./weather.js";
import { phaseOf } from "./look.js";
import { LOW, SUN, sunAt, toSun } from "./sun.js";

/** Metres a second; where the water stands (the floor is 0). */
export const SPEED = 0.22, WATER = -1.3;
const BED = -1.62, DEEP = -3.5, GRAVEL = 4, PITCH = 1.15, SLEEPERS = 270, SIZE = 1280, GLINTS = 420, SPARKS = 3600, OUTLINE = 0.3;
/** The bank under the sleepers, across the line: how far out, how high, how much of it is seen. */
const BANK = Object.freeze([[-6.4, DEEP + 0.02, 0], [-4.9, -2.55, 0.6], [-3.35, BED, 1], [3.35, BED, 1], [4.9, -2.55, 0.6], [6.4, DEEP + 0.02, 0]]);
/** By the time of day: the water near and far, the glints, the sleepers, the torii with its own glow. */
const PHASES = Object.freeze({
  mist: { near: "#7fa9ad", far: "#a9b8b6", glint: 0xffffff, shine: 0.22, sleeper: 0x5d4a3c, gravel: 0xe6e4dc, red: 0xd2402a, glow: 0x000000 },
  day: { near: "#4f9fb0", far: "#8fb9c4", glint: 0xffffff, shine: 0.22, sleeper: 0x5d4a3c, gravel: 0xffffff, red: 0xd2402a, glow: 0x000000 },
  dusk: { near: "#54607f", far: "#e39a72", glint: 0xffe0b0, shine: 0.22, sleeper: 0x5d4a3c, gravel: 0xd9b6a4, red: 0xd2402a, glow: 0x000000 },
  night: { near: "#1b3350", far: "#3a5578", glint: 0xc8d8f0, shine: 0.14, sleeper: 0x26303c, gravel: 0x4a5a70, red: 0xb03a2a, glow: 0x5c1a12 },
});

/** The gate, about 40 m wide, its feet in the water. */
function torii(parent, x, z, red) {
  const T = globalThis.THREE, g = group(parent, x, WATER, z, 0.12), dark = toon(0x2c2422), t = OUTLINE; g.name = "torii"; g.scale.setScalar(0.8);
  for (const s of [-1, 1]) {
    cy(g, 1.35, 1.6, 28.2, red, s * 11, 0, 0, t, 20); cy(g, 1.85, 1.95, 2.2, dark, s * 11, -0.2, 0, t, 18);
    for (const e of [-1, 1]) { cy(g, 0.7, 0.8, 11, red, s * 11, 0, e * 5, t, 12); bx(g, 0.6, 0.9, 11.5, red, s * 11, 7.6, e * 0.01, t); }
  }
  // the lintel hangs in the middle: its underside is at 27.7 over the pillars and at 27.1 over the tablet, so both reach into it
  bx(g, 29, 1.5, 1.3, red, 0, 19.2, 0, t); bx(g, 1.3, 7.2, 0.6, red, 0, 20.4, 0, t); bx(g, 2.4, 3.8, 0.7, dark, 0, 21.6, 0.6, t); bx(g, 1.7, 3.0, 0.1, toon(0xa58240), 0, 22, 1.05);
  const beam = (half, h, y, m, d) => { const s = new T.Shape(); s.moveTo(-half, 1.9); s.quadraticCurveTo(0, -0.9, half, 1.9); s.lineTo(half + 0.5, 1.9 + h); s.quadraticCurveTo(0, -0.9 + h, -half - 0.5, 1.9 + h); add(g, extr(s, d), m, false).position.set(0, y, -d / 2); };
  beam(16.5, 1.6, 26.6, red, 2.2); beam(18, 1.3, 28.2, dark, 3.0);
  // two weak lanterns at its feet, at night
  const lamps = group(g); lamps.name = "lantern"; lamps.userData.live = true; for (const s of [-1, 1]) { const o = glowSprite(0xffa05a, 13, 0.5, { fog: false }); o.position.set(s * 11, 3.2, 2.5); lamps.add(o); }
  bake(g); return { group: g, lamps };
}

/** Sand and broken stone, seamless. */
function gravel(c, w, h) {
  const rnd = mulberry32(31), tones = ["#9e9584", "#beb5a3", "#afa695", "#cfc8b7", "#8e8679", "#bab3a6"]; c.fillStyle = "#aba291"; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 1500; i++) {
    const x = rnd() * w, y = rnd() * h, a = 4 + rnd() * 7, b = a * (0.6 + rnd() * 0.3), turn = rnd() * 3.14, tone = tones[Math.floor(rnd() * tones.length)];
    for (const u of [-w, 0, w]) for (const v of [-h, 0, h]) if (x + u > -14 && x + u < w + 14 && y + v > -14 && y + v < h + 14) for (const [d, f] of [[2, "#81796b"], [0, tone]]) { c.fillStyle = f; c.beginPath(); c.ellipse(x + u, y + v + d, a, b, turn, 0, 6.283); c.fill(); }
  }
}

/** left: the train's left end, z: its middle. */
export function createSea(ctx, parent, { left, z }) {
  const T = globalThis.THREE, g = group(parent), own = [], keep = (x) => (own.push(x), x), mid = left + 12, line = left + 36, rnd = mulberry32(7);
  g.name = "sea"; g.userData.live = true;
  const water = keep(ctex(1024, 1024, () => {})), paint = (P) => {
    const c = water.image.getContext("2d"), f = c.createRadialGradient(512, 512, 0, 512, 512, 512); f.addColorStop(0, P.near); f.addColorStop(0.1, P.near); f.addColorStop(0.45, P.far); f.addColorStop(1, P.far); c.fillStyle = f; c.fillRect(0, 0, 1024, 1024); water.needsUpdate = true;
  };
  const bed = new T.Mesh(keep(new T.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2)), keep(new T.MeshBasicMaterial({ map: water }))); bed.position.set(mid, DEEP, z); g.add(bed);
  const tie = keep(toonMat()), sleepers = new T.InstancedMesh(keep(new T.BoxGeometry(0.34, 0.16, 5.6)), tie, SLEEPERS), m = new T.Matrix4(); sleepers.name = "sleepers"; sleepers.frustumCulled = false; g.add(sleepers);
  const rails = [-1.75, 1.75].flatMap((u) => [bx(g, 300, 0.16, 0.12, 0x5b5552, line, BED + 0.08, z + u), bx(g, 300, 0.02, 0.07, 0xa9a39a, line, BED + 0.245, z + u)]);
  // the line sinks out of sight at both ends: a sheet over it with the bed's own colours, clear near the train and solid at the end
  const cover = (k) => Math.min(1, 1.25 * (1 - k)) ** 1.5, ENDS = [[line - 158, line - 78], [line + 158, line + 72]];
  const sheet = keep(new T.MeshBasicMaterial({ map: water, vertexColors: true, transparent: true, depthWrite: false })), ends = ENDS.map(([out, near]) => {
    const e = new T.BufferGeometry(), n = 8, P = [], U = [], A = [], I = [];
    for (let i = 0; i <= n; i++) for (const w of [-5, 5]) { const k = i / n, x = out + (near - out) * k; P.push(x, 0, z + w); U.push(0.5 + (x - mid) / SIZE, 0.5 - w / SIZE); A.push(1, 1, 1, cover(k)); }
    for (let i = 0; i < n; i++) { const a = 2 * i; if (near > out) I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); else I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    e.setAttribute("position", new T.Float32BufferAttribute(P, 3)); e.setAttribute("uv", new T.Float32BufferAttribute(U, 2)); e.setAttribute("color", new T.Float32BufferAttribute(A, 4)); e.setIndex(I);
    const o = new T.Mesh(keep(e), sheet); o.name = "line end"; o.position.y = BED + 0.29; o.renderOrder = -3; o.raycast = () => {}; g.add(o); return o;
  });
  // the bank: under water like the line, so not in the mirror; its foot and both its ends melt into the sea bed
  const stones = keep(ctex(512, 512, gravel)); stones.wrapS = stones.wrapT = T.RepeatWrapping;
  const earth = keep(new T.MeshBasicMaterial({ map: stones, vertexColors: true, transparent: true, depthWrite: false })), bank = (() => {
    const e = new T.BufferGeometry(), P = [], U = [], A = [], I = [], w = BANK.length, [[lo, a], [hi, b]] = ENDS, n = 8;
    const along = [...Array.from({ length: n + 1 }, (_, i) => [lo + (a - lo) * i / n, 1 - cover(i / n)]), ...Array.from({ length: n + 1 }, (_, i) => [b + (hi - b) * i / n, 1 - cover(1 - i / n)])];
    along.forEach(([x, seen], i) => {
      let v = 0; BANK.forEach(([u, y, k], j) => { if (j) v += Math.hypot(u - BANK[j - 1][0], y - BANK[j - 1][1]); const c = y === BED ? 1 : 0.86; P.push(x, y, z + u); U.push(x / GRAVEL, v / GRAVEL); A.push(c, c, c, k * seen); });
      if (i) for (let j = 1; j < w; j++) { const q = i * w + j, p = q - w; I.push(p - 1, p, q - 1, q - 1, p, q); }
    });
    e.setAttribute("position", new T.Float32BufferAttribute(P, 3)); e.setAttribute("uv", new T.Float32BufferAttribute(U, 2)); e.setAttribute("color", new T.Float32BufferAttribute(A, 4)); e.setIndex(I);
    const o = new T.Mesh(keep(e), earth); o.name = "ballast"; o.renderOrder = -4; o.raycast = () => {}; g.add(o); return o;
  })();
  const red = keep(toonMat()), gate = torii(g, mid - 72, z - 335, red);

  const shine = keep(new T.MeshBasicMaterial({ transparent: true, depthWrite: false })), glints = new T.InstancedMesh(keep(new T.PlaneGeometry(1, 0.09).rotateX(-Math.PI / 2)), shine, GLINTS); glints.name = "glints"; glints.renderOrder = -1; glints.frustumCulled = false; glints.raycast = () => {}; g.add(glints);
  const spots = Array.from({ length: GLINTS }, () => { const r = 8 + 120 * rnd() ** 1.4, a = rnd() * 6.283; return [mid + Math.cos(a) * r * 1.6, Math.sin(a) * r, 1.2 + rnd() * 3.4 + r * 0.03, rnd() * 6.283]; }).filter((p) => Math.abs(p[1]) > 5.5); glints.count = spots.length;
  // sparks of the low sun: short level strokes of light that come and go in place, a few wherever one looks from, many along its path
  const fire = keep(new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { sun: { value: toSun(LOW) }, color: { value: new T.Color(SUN) }, level: { value: 0 }, time: { value: 0 } },
    vertexShader: `attribute vec4 spark; uniform vec3 sun; uniform float time; varying vec2 vP; varying float vK;
      void main() {
        vec3 h = sun + normalize(cameraPosition - spark.xyz); vec2 lean = h.xz / h.y; float near = exp(-dot(lean, lean) / 0.2), rank = fract(spark.w * 13.7);
        // a few are seen from everywhere, the rest only near the sun's path
        float on = smoothstep(0.0, 0.03, max(near, 0.1) - rank), beat = max(sin(time * (0.5 + 0.7 * fract(spark.w * 7.3)) + spark.w * 6.283), 0.0); vK = on * beat;
        vP = position.xy * 2.0; float size = (0.35 + 0.75 * pow(fract(spark.w * 5.1), 3.0)) * (0.8 + 0.5 * near) * vK;
        vec4 at = viewMatrix * vec4(spark.xyz, 1.0); at.xy += position.xy * vec2(size * 1.25, 0.05 + size * 0.17); gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `uniform vec3 color; uniform float level; varying vec2 vP; varying float vK;
      void main() {
        // one short stroke of a brush, pointed at both ends
        float inside = 1.0 - vP.x * vP.x - abs(vP.y); if (inside <= 0.0) discard;
        gl_FragColor = vec4(color, level * smoothstep(0.0, 0.2, inside) * min(1.0, 1.6 * vK));
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`,
  })), dot = new T.PlaneGeometry(1, 1), field = keep(new T.InstancedBufferGeometry()); field.index = dot.index; field.setAttribute("position", dot.attributes.position); field.instanceCount = SPARKS;
  field.setAttribute("spark", new T.InstancedBufferAttribute(new Float32Array(Array.from({ length: SPARKS }, () => { const r = 6 + 70 * rnd() ** 1.3, a = rnd() * 6.283, u = Math.sin(a) * r; return [mid + Math.cos(a) * r * 1.5, WATER + 0.035, z + u + Math.sign(u) * 5.2, rnd()]; }).flat()), 4));
  const sparks = new T.Mesh(field, fire); sparks.name = "sun sparks"; sparks.renderOrder = -1; sparks.frustumCulled = false; sparks.raycast = () => {}; g.add(sparks);
  // the ship's stars, only those above the horizon; the still water mirrors them
  const stars = starfield({ rnd: mulberry32(9), n: 900, at: () => 560, size: 2.4, height: (r) => 0.02 + 0.96 * r() ** 1.3, extra: { depthWrite: false } }); keep(stars.geometry); keep(stars.material);
  stars.name = "night stars"; stars.renderOrder = -6; stars.raycast = () => {}; stars.position.set(mid, 0, z); g.add(stars);
  const mirror = waterMirror({ size: SIZE, map: water, y: WATER, hide: [bed, bank, sleepers, glints, sparks, ...rails, ...ends], points: [stars] }); mirror.mesh.position.x = mid; mirror.mesh.position.z = z; g.add(mirror.mesh);
  const weather = createWeather(g, { x: mid, z, water: WATER }); g.userData.weather = weather.now;

  const move = (t) => {
    const s = (SPEED * t) % PITCH; for (let i = 0; i < SLEEPERS; i++) sleepers.setMatrixAt(i, m.makeTranslation(line + (i - SLEEPERS / 2) * PITCH - s, BED, z)); sleepers.instanceMatrix.needsUpdate = true; stones.offset.x = (SPEED * t / GRAVEL) % 1;
    spots.forEach(([x, u, w, a], i) => glints.setMatrixAt(i, m.makeScale(w * (0.6 + 0.4 * Math.sin(t * 0.5 + a)), 1, 1).setPosition(x, WATER + 0.03, z + u))); glints.instanceMatrix.needsUpdate = true;
    fire.uniforms.time.value = t;
  };
  let sun = 0;
  const setTime = (minutes) => {
    const n = weather.now, clear = 1 - Math.min(1, Math.max(n.rain, n.snow, n.fog)); sun = sunAt(minutes) * clear; fire.uniforms.level.value = sun; sparks.visible = sun > 0;
    const phase = phaseOf(minutes); stars.material.opacity = phase === "night" ? clear : 0; stars.visible = stars.material.opacity > 0; if (phase === g.userData.phase) return; g.userData.phase = phase; const P = PHASES[phase];
    paint(P); tie.color.setHex(P.sleeper); earth.color.setHex(P.gravel); shine.color.setHex(P.glint); shine.opacity = P.shine; red.color.setHex(P.red); red.emissive.setHex(P.glow); gate.lamps.visible = phase === "night"; weather.setPhase(phase);
  };
  const hour = () => { const d = ctx.now?.() ?? new Date(); setTime(d.getHours() * 60 + d.getMinutes()); };
  hour(); move(0);
  return {
    setWeather: weather.set, sun: () => sun,
    update(dt, t) { hour(); weather.update(dt, t); move(t); mirror.update(t, weather.now.rain, sun); },
    dispose() { weather.dispose(); mirror.dispose(); sleepers.dispose(); glints.dispose(); for (const o of own) o.dispose(); },
  };
}
