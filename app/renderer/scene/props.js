// Office props built from primitives (Prompt v4 §9: big masses → medium parts → small objects; §12 helpers).
// Every builder models in local space with its front facing +z and is placed by a Group (x, z, ry).
// Outlines: big masses t = 0.026, medium 0.012–0.02, objects under 0.3 none (§7). Small objects go into the
// instance batches (K.I) and are skipped below detail 3. Interior bodies use K.warm(c): toon + emissive
// 0x3a2412 driven by the floor's interior lamp (§9 indoor warm glow). Text and logos are original.

import { bx, cy, cn, ic, rod, vplane, ctex, glowSprite, lightPool, basic, toon, toonMat, FONT_SANS, FONT_SERIF, mulberry32 } from "./style.js";
import { monsteraOutline, drawOutline } from "./plants.js";
const R = () => globalThis.THREE;
const PI = Math.PI;

export const COLORS = Object.freeze({
  wood: 0xa07850, woodDark: 0x6a5444, woodLight: 0xc4a27c, white: 0xe6e1d7, offWhite: 0xd8d2c6, wall: 0xcfc7b8,
  metal: 0x9aa0ad, dark: 0x3a4053, charcoal: 0x2e3242, chair: 0x3b3f52,
  teal: 0x2f7a78, mustard: 0xd29a3a, terracotta: 0xc4673e, sage: 0x8aa37a, navy: 0x3a4f7a, rose: 0xc98a8a,
});

/** Group at (x, y, z) turned by ry, added to p. */
export function G(p, x, z, ry = 0, y = 0) {
  const g = new (R().Group)();
  g.position.set(x, y, z); g.rotation.y = ry;
  p.add(g);
  return g;
}

/** Text / art panels (MeshBasic for lit faces, toon for printed paper). */
function panel(p, w, h, tex, x, y, z, ry = 0, { lit = false, color = 0xffffff, K } = {}) {
  const T = R();
  const m = lit ? new T.MeshBasicMaterial({ map: tex, color }) : toonMat({ map: tex, color });
  K?.own(m); K?.own(tex);
  return vplane(p, w, h, m, x, y, z, ry);
}

// Shin Azabu: the two rooflines fold into a single S. 512 × 96 grid. Vector master: art/signage/shin-azabu.svg.
function drawLobbyPlaque(c, w, h) {
  c.scale(w / 512, h / 96);
  c.fillStyle = "#142d32";
  c.fillRect(0, 0, 512, 96);
  c.save();
  c.translate(19, 10);
  const facet = (color, ...points) => {
    c.fillStyle = color;
    c.beginPath();
    for (const [x, y] of points) c.lineTo(x, y);
    c.closePath();
    c.fill();
  };
  facet("#c59450", [0, 18], [32, 0], [64, 18], [50, 26], [32, 16], [21, 22],
    [64, 46], [64, 58], [32, 76], [0, 58], [14, 50], [32, 60], [43, 54], [0, 30]);
  facet("#ffe7ad", [0, 18], [32, 0], [32, 16], [21, 22]);
  facet("#ffe7ad", [64, 58], [32, 76], [32, 60], [43, 54]);
  facet("#eabe77", [0, 18], [21, 22], [64, 46], [64, 58], [43, 54], [0, 30]);
  c.restore();

  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#fff6df";
  c.font = '600 39px "Helvetica Neue", Arial, sans-serif';
  c.letterSpacing = "3px";
  c.fillText("SHIN AZABU", 233, 50, 261);
  c.fillStyle = "#eac483";
  c.font = `bold 35px ${FONT_SERIF}`;
  c.fillText("新麻布", 438, 50, 113);
}

export function makeProps(K) {
  const { I } = K;
  const C = COLORS, W = K.warm;
  const small = K.detail >= 3, mid = K.detail >= 2;

  // ------------------------------------------------------------ seating
  function officeChair(p, x, z, ry, color = C.chair) {
    if (!mid) return;
    const g = G(p, x, z, ry);
    bx(g, 0.46, 0.07, 0.44, color, 0, 0.42, 0, 0.012);
    bx(g, 0.44, 0.5, 0.06, color, 0, 0.5, -0.21, 0.012);
    cy(g, 0.025, 0.025, 0.34, C.metal, 0, 0.08, 0, 0, 8);
    if (small) for (let k = 0; k < 5; k++) { const a = (k / 5) * PI * 2; I("box", g, Math.sin(a) * 0.14, 0.05, Math.cos(a) * 0.14, 0.04, 0.03, 0.28, C.charcoal, 0, a, 0); I("sph", g, Math.sin(a) * 0.27, 0.025, Math.cos(a) * 0.27, 0.05, 0.05, 0.05, 0x1c1c26); }
    return g;
  }
  function stool(p, x, z, color = C.mustard) {
    if (!mid) return;
    cy(p, 0.18, 0.18, 0.06, color, x, 0.66, z, 0.012, 14);
    cy(p, 0.025, 0.025, 0.66, C.metal, x, 0, z, 0, 8);
    cy(p, 0.16, 0.16, 0.02, C.metal, x, 0.25, z, 0, 14);
  }
  /** Sofa, w wide; back along −z, seat facing +z. */
  function sofa(p, x, z, ry, w = 2.2, color = C.teal) {
    const g = G(p, x, z, ry);
    const cush = new (R().Color)(color).offsetHSL(0, 0, 0.06).getHex();
    bx(g, w, 0.24, 0.86, W(color), 0, 0.1, 0, 0.02);
    bx(g, w, 0.56, 0.22, W(color), 0, 0.1, -0.32, 0.02);
    for (const sx of [-1, 1]) bx(g, 0.2, 0.36, 0.86, W(color), sx * (w / 2 - 0.1), 0.1, 0, 0.02);
    const n = w > 1.4 ? (w > 2 ? 3 : 2) : 1, cw = (w - 0.44) / n;
    if (mid) for (let i = 0; i < n; i++) bx(g, cw - 0.04, 0.12, 0.6, cush, -w / 2 + 0.22 + cw * (i + 0.5), 0.34, 0.08, 0.012);
    if (small) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) I("cyl", g, sx * (w / 2 - 0.12), 0.05, sz * 0.34, 0.05, 0.1, 0.05, C.woodDark);
      I("box", g, -w / 2 + 0.42, 0.62, -0.12, 0.34, 0.3, 0.1, C.mustard, -0.25, 0.15, 0);
      I("box", g, w / 2 - 0.42, 0.62, -0.12, 0.34, 0.3, 0.1, C.rose, -0.25, -0.2, 0);
    }
    return g;
  }
  function armchair(p, x, z, ry, color = C.mustard) {
    const g = G(p, x, z, ry);
    bx(g, 0.8, 0.26, 0.78, W(color), 0, 0.1, 0, 0.016);
    bx(g, 0.8, 0.5, 0.18, W(color), 0, 0.1, -0.3, 0.016);
    for (const sx of [-1, 1]) bx(g, 0.14, 0.34, 0.78, W(color), sx * 0.33, 0.1, 0, 0.016);
    if (small) for (const sx of [-1, 1]) for (const sz of [-1, 1]) I("cyl", g, sx * 0.32, 0.05, sz * 0.3, 0.04, 0.1, 0.04, C.woodDark);
    return g;
  }
  function bench(p, x, z, ry, len = 1.4) {
    const g = G(p, x, z, ry);
    bx(g, len, 0.06, 0.38, W(C.woodLight), 0, 0.42, 0, 0.012);
    for (const sx of [-1, 1]) bx(g, 0.05, 0.42, 0.34, C.charcoal, sx * (len / 2 - 0.1), 0, 0, 0);
    return g;
  }

  // ------------------------------------------------------------ tables, storage
  function table(p, x, z, ry, w, d, h = 0.74, top = C.white, leg = C.woodDark, t = 0.014) {
    const g = G(p, x, z, ry);
    bx(g, w, 0.05, d, W(top), 0, h - 0.05, 0, t);
    if (mid) for (const sx of [-1, 1]) for (const sz of [-1, 1]) bx(g, 0.05, h - 0.05, 0.05, leg, sx * (w / 2 - 0.08), 0, sz * (d / 2 - 0.08), 0);
    return g;
  }
  function rug(p, x, z, w, d, color, border = 0xe6dccb) {
    bx(p, w, 0.012, d, W(border), x, 0, z, 0);
    bx(p, w - 0.16, 0.014, d - 0.16, W(color), x, 0, z, 0);
  }
  /** Low credenza (doors toward +z) with things on top. */
  function credenza(p, x, z, ry, len = 1.6, h = 0.78, seed = 1) {
    const g = G(p, x, z, ry), rnd = mulberry32(seed);
    bx(g, len, h, 0.48, W(C.woodLight), 0, 0, 0, 0.016);
    if (mid) {
      const n = Math.max(2, Math.round(len / 0.55));
      for (let i = 1; i < n; i++) bx(g, 0.012, h - 0.1, 0.01, C.woodDark, -len / 2 + (len * i) / n, 0.05, 0.245, 0);
      for (let i = 0; i < n; i++) bx(g, 0.1, 0.02, 0.02, C.metal, -len / 2 + (len * (i + 0.5)) / n, h - 0.18, 0.255, 0);
    }
    if (small) {
      let u = -len / 2 + 0.12;
      while (u < len / 2 - 0.3) {
        const kind = rnd();
        if (kind < 0.45) { const nb = 3 + Math.floor(rnd() * 4); for (let b = 0; b < nb; b++) { const bh = 0.2 + rnd() * 0.08; I("box", g, u + b * 0.045, h + bh / 2, -0.02, 0.04, bh, 0.16, K.pick(K.bookColors, rnd)); } u += nb * 0.045 + 0.12; }
        else if (kind < 0.7) { I("cyl", g, u + 0.07, h + 0.06, 0, 0.12, 0.12, 0.12, K.pick([0xb8673e, 0xe6e1d7, 0x3a3f4f], rnd)); I("ico", g, u + 0.07, h + 0.2, 0, 0.2, 0.18, 0.2, 0x5f8a56); u += 0.26; }
        else if (kind < 0.85) { I("box", g, u + 0.1, h + 0.11, -0.05, 0.18, 0.22, 0.02, C.charcoal, -0.15, 0.2, 0); I("box", g, u + 0.1, h + 0.11, -0.04, 0.14, 0.17, 0.021, K.pick(K.candy, rnd), -0.15, 0.2, 0); u += 0.28; }
        else { for (let b = 0; b < 3; b++) I("box", g, u + 0.08, h + 0.015 + b * 0.03, 0, 0.22, 0.028, 0.3, K.pick([0xe6e1d7, 0x9fb5d8, 0xd8c08a], rnd), 0, rnd() * 0.3, 0); u += 0.3; }
      }
    }
    return g;
  }
  /** Open bookshelf: back + sides + top + shelves; books stand on the shelves in front of the back (§9). */
  function bookshelf(p, x, z, ry, w = 1.0, h = 1.6, seed = 5) {
    const g = G(p, x, z, ry), rnd = mulberry32(seed), D = 0.34, c = W(C.woodLight);
    bx(g, w, h, 0.03, c, 0, 0, -D / 2 + 0.015, 0.012);
    for (const sx of [-1, 1]) bx(g, 0.03, h, D, c, sx * (w / 2 - 0.015), 0, 0, 0.012);
    bx(g, w, 0.03, D, c, 0, h - 0.03, 0, 0.012);
    const nS = Math.max(2, Math.round(h / 0.38));
    for (let i = 0; i < nS; i++) bx(g, w - 0.06, 0.025, D - 0.03, c, 0, i * (h / nS), 0.015, 0);
    if (small) for (let i = 0; i < nS; i++) {
      const y0 = i * (h / nS) + 0.025, room = h / nS - 0.06;
      let u = -w / 2 + 0.05;
      while (u < w / 2 - 0.08) {
        if (rnd() < 0.12) { I("ico", g, u + 0.07, y0 + 0.09, 0.02, 0.15, 0.14, 0.15, 0x5f8a56); u += 0.16; continue; }
        const bh = Math.min(room, 0.18 + rnd() * 0.1), bw = 0.03 + rnd() * 0.025;
        I("box", g, u + bw / 2, y0 + bh / 2, 0.02, bw, bh, 0.2, K.pick(K.bookColors, rnd), 0, 0, rnd() < 0.1 ? 0.25 : 0);
        u += bw + 0.004;
      }
    }
    return g;
  }

  // ------------------------------------------------------------ lights and glow (registered by the caller)
  /** Floor lamp; returns { shade material, sprite, pool } for the light registry. */
  function floorLamp(p, x, z) {
    cy(p, 0.16, 0.18, 0.04, C.charcoal, x, 0, z, 0, 14);
    rod(p, [x, 0.04, z], [x, 1.45, z], 0.015, C.charcoal);
    const shade = basic(0xffd7a6);
    cy(p, 0.16, 0.22, 0.28, shade, x, 1.42, z, 0, 16);
    const sp = glowSprite(0xffc890, 1.1, 0.55); sp.position.set(x, 1.56, z); p.add(sp);
    const pool = lightPool(1.3, 1.3, 0xffc890, 0.28, 0, 0.026); pool.position.x = x; pool.position.z = z; p.add(pool);
    return { glows: [shade], sprites: [sp], pools: [pool] };
  }
  /** Pendant lamp hanging from `top` down to y. */
  function pendant(p, x, y, z, top = 3.3, color = 0xffd9a0) {
    rod(p, [x, y + 0.2, z], [x, top, z], 0.006, C.charcoal);
    cy(p, 0.05, 0.05, 0.02, C.charcoal, x, top - 0.02, z, 0, 10);
    const T = R();
    const shadeM = toon(C.charcoal);
    const sh = new T.Mesh(new T.ConeGeometry(0.22, 0.2, 18, 1, true), shadeM);
    sh.material = new T.MeshToonMaterial({ color: C.charcoal, gradientMap: shadeM.gradientMap, side: T.DoubleSide }); K.own(sh.material);
    sh.position.set(x, y + 0.1, z); sh.castShadow = true; p.add(sh);
    const ol = new T.Mesh(new T.ConeGeometry(0.24, 0.22, 18, 1, true), new T.MeshBasicMaterial({ color: 0x15111f, side: T.BackSide })); K.own(ol.material);
    sh.add(ol);
    const bulb = basic(0xfff1d6);
    const b = new T.Mesh(new T.SphereGeometry(0.06, 12, 8), bulb); b.position.set(x, y + 0.02, z); p.add(b);
    const sp = glowSprite(color, 0.7, 0.45); sp.position.set(x, y - 0.02, z); p.add(sp);
    return { glows: [bulb], sprites: [sp] };
  }

  // ------------------------------------------------------------ office kit
  /** A laptop whose user sits on its local +z side (lid hinged at −z): ry 0 faces a person at +z, PI one at −z. */
  function laptop(p, x, y, z, ry, screen = 0x9fb5d8) {
    if (!small) return;
    const g = G(p, x, z, ry, y);
    I("box", g, 0, 0.01, 0, 0.34, 0.02, 0.24, 0xc8ccd6);
    I("box", g, 0, 0.13, -0.12, 0.34, 0.23, 0.015, 0x2e3242, -0.25, 0, 0);
    const sc = vplane(g, 0.3, 0.19, basic(screen), 0, 0.135, -0.105, 0); sc.rotation.x = -0.25;
  }
  function mug(p, x, y, z, color) { if (small) I("cyl", p, x, y + 0.05, z, 0.07, 0.1, 0.07, color); }
  function paperStack(p, x, y, z, ry = 0, n = 3) { if (small) for (let i = 0; i < n; i++) I("box", p, x, y + 0.006 + i * 0.008, z, 0.21, 0.006, 0.29, i % 2 ? 0xf0ece2 : 0xe6e1d7, 0, ry + i * 0.08, 0); }

  // ------------------------------------------------------------ canvases
  const whiteboardTex = () => ctex(512, 280, (g, w, h) => {
    g.fillStyle = "#b3aea4"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#3a68d4"; g.lineWidth = 4; g.lineCap = "round";
    g.font = `900 30px ${FONT_SANS}`; g.fillStyle = "#3a68d4"; g.fillText("今週のスプリント", 24, 46);
    g.strokeRect(28, 80, 120, 56); g.strokeRect(200, 80, 120, 56); g.strokeRect(372, 80, 110, 56);
    g.beginPath(); g.moveTo(150, 108); g.lineTo(196, 108); g.moveTo(322, 108); g.lineTo(368, 108); g.stroke();
    g.font = `bold 20px ${FONT_SANS}`; g.fillText("plan", 62, 115); g.fillText("build", 232, 115); g.fillText("ship!", 400, 115);
    g.strokeStyle = "#c4513a"; g.beginPath(); g.ellipse(430, 108, 70, 40, 0, 0, PI * 2); g.stroke();
    g.strokeStyle = "#2e3242"; g.lineWidth = 3; g.beginPath(); g.moveTo(36, 240); g.lineTo(110, 200); g.lineTo(170, 222); g.lineTo(240, 170); g.stroke();
    const notes = ["#ffd36e", "#ff8a8a", "#7fd1ff", "#9be38f", "#f6a5ff"];
    notes.forEach((c, i) => { g.save(); g.translate(290 + i * 42, 190 + (i % 2) * 18); g.rotate((i - 2) * 0.06); g.fillStyle = c; g.fillRect(0, 0, 36, 36); g.restore(); });
  });
  const posterTex = (seed, title) => ctex(200, 280, (g, w, h) => {
    const rnd = mulberry32(seed);
    g.fillStyle = "#e8e0cf"; g.fillRect(0, 0, w, h);
    const cols = ["#1c9c8c", "#ff8f3a", "#3a68d4", "#ffd36e", "#c4513a"];
    for (let i = 0; i < 5; i++) { g.fillStyle = cols[Math.floor(rnd() * cols.length)]; g.beginPath(); g.arc(30 + rnd() * 140, 40 + rnd() * 150, 16 + rnd() * 40, 0, PI * 2); g.fill(); }
    g.fillStyle = "#2e3242"; g.font = `900 22px ${FONT_SANS}`; g.textAlign = "center"; g.fillText(title, w / 2, h - 36);
  });
  const monsteraPrintTex = () => ctex(200, 260, (g, w, h) => {
    g.fillStyle = "#efe8da"; g.fillRect(0, 0, w, h);
    const pts = monsteraOutline();                                   // the same outline as the 3D leaves (§9)
    g.fillStyle = "#3f7a45"; drawOutline(g, pts, 100, 220, 190, -0.15); g.fill();
    g.strokeStyle = "#2e5a34"; g.lineWidth = 2; g.beginPath(); g.moveTo(100, 220); g.lineTo(88, 120); g.stroke();
  });
  const screenTex = () => ctex(256, 144, (g, w, h) => {
    g.fillStyle = "#1e2a44"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#cfd8e8"; g.font = `bold 14px ${FONT_SANS}`; g.fillText("Q4 ロードマップ", 12, 22);
    const cols = ["#5fd0b8", "#ffd36e", "#7fd1ff", "#ff9f5a"];
    for (let i = 0; i < 8; i++) { g.fillStyle = cols[i % 4]; const bh = 20 + ((i * 37) % 70); g.fillRect(20 + i * 28, h - 16 - bh, 18, bh); }
  });

  // ------------------------------------------------------------ amenities
  /** Collaboration hub (visual centre): long table + chairs + whiteboard + pendants. Local origin = hub centre. */
  function hub(p, x, z) {
    const g = G(p, x, z, 0);
    rug(g, 0, 0.15, 4.4, 2.6, 0x6f7f62, 0xb8ac98);
    table(g, 0, 0.15, 0, 3.4, 1.1, 0.74, 0x8f6e4c, C.charcoal, 0.02);
    for (let i = 0; i < 4; i++) {
      const u = -1.2 + i * 0.8;
      officeChair(g, u, 0.15 + 0.85, PI, [C.teal, C.mustard, C.terracotta, C.navy][i]);
      officeChair(g, u, 0.15 - 0.85, 0, [C.navy, C.terracotta, C.mustard, C.teal][i]);
    }
    if (small) {
      laptop(g, -1.0, 0.74, 0.3, 0); laptop(g, 0.6, 0.74, -0.3, PI + 0.1);   // each on its user's half, keys toward them
      mug(g, -0.4, 0.74, 0.3, 0xffffff); mug(g, 0.2, 0.74, -0.3, 0xff8f3a); mug(g, 1.3, 0.74, 0.35, 0x3a68d4);
      paperStack(g, 1.0, 0.74, 0.0, 0.3); paperStack(g, -0.2, 0.74, 0.4, -0.2, 2);
      I("box", g, -1.45, 0.75, 0.0, 0.08, 0.02, 0.08, 0xffd36e); I("box", g, -1.35, 0.75, 0.06, 0.08, 0.02, 0.08, 0xff8a8a);
    }
    // whiteboard on a wheeled stand, behind the table (−z side), facing +z
    const wb = G(g, -0.2, -1.45, 0);
    // toned down (frame grey, the face's light × 0.77): in the afternoon sun straight through the windows a full-white
    // board blooms into a blank glow; this way the drawing stays readable in the brightest light. A faint glow of its
    // own (its drawing as the emissive map, so lines and notes glow too) keeps it the lit centrepiece of the hub
    bx(wb, 1.9, 1.05, 0.05, 0x9c9993, 0, 0.95, 0, 0.016);
    const wt = whiteboardTex(); K.own(wt);
    vplane(wb, 1.82, 0.98, (() => { const m = toonMat({ map: wt, color: 0xc4c4c4, emissive: 0xffffff, emissiveMap: wt, emissiveIntensity: 0.08 }); K.own(m); return m; })(), 0, 1.475, 0.031);
    for (const sx of [-1, 1]) { bx(wb, 0.04, 1.9, 0.04, C.metal, sx * 0.97, 0.06, 0, 0); bx(wb, 0.05, 0.03, 0.5, C.metal, sx * 0.97, 0.05, 0, 0); }
    bx(wb, 1.9, 0.03, 0.08, C.metal, 0, 0.92, 0.05, 0);
    if (small) { I("cyl", wb, -0.5, 0.95, 0.08, 0.025, 0.12, 0.025, 0x3a68d4, 0, 0, PI / 2); I("cyl", wb, -0.3, 0.95, 0.08, 0.025, 0.12, 0.025, 0xc4513a, 0, 0, PI / 2); }
    // three pendants over the table
    const lamps = [-1.1, 0, 1.1].map((u) => pendant(g, u, 1.62, 0.15, 3.3));
    const pool = lightPool(2.4, 1.6, 0xffd9a0, 0.3, 0, 0.026); pool.position.set(0, pool.position.y + 0.02, 0.15); g.add(pool);
    if (mid) K.plants.snakePlant(g, K.leaf, 2.0, -1.4, 0.9, 11, 0xe6e1d7);
    return { group: g, glows: lamps.flatMap((l) => l.glows), sprites: lamps.flatMap((l) => l.sprites), pools: [pool] };
  }

  /** Glass meeting room in the far corner. Rect in floor coords; partitions on +x and +z with a door gap. */
  function meetingRoom(p, r, door, { furniture = true, glass = true } = {}) {
    const g = G(p, 0, 0, 0);
    const w = r.x1 - r.x0, d = r.z1 - r.z0, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    if (glass) meetingGlass(g, r, door);
    if (furniture) meetingFurniture(g, r, w, d, cx, cz);
    return g;
  }
  /** The partitions, door, frame, bulkhead and sign (what makes the room a glass room). */
  function meetingGlass(g, r, door) {
    // partitions: frame posts + top rail + glass + frosted manifestation band (y 1.0–1.25)
    const frame = C.dark, gl = K.glass, band = K.frost;
    const zf = r.z1, xf = r.x1, d = r.z1 - r.z0;
    const segZ = [[r.x0 + 0.5, door.x0], [door.x1, xf]];                                  // +z wall (door gap)
    for (const [a, b] of segZ) {
      vplane(g, b - a, 2.6, gl, (a + b) / 2, 1.3, zf);
      vplane(g, b - a, 0.24, band, (a + b) / 2, 1.12, zf + 0.004);
    }
    vplane(g, d - 0.5, 2.6, gl, xf, 1.3, (r.z0 + 0.5 + zf) / 2, PI / 2);
    vplane(g, d - 0.5, 0.24, band, xf + 0.004, 1.12, (r.z0 + 0.5 + zf) / 2, PI / 2);
    for (const px of [r.x0 + 0.5, door.x0, door.x1, xf]) bx(g, 0.07, 2.62, 0.07, frame, px, 0, zf, 0.012);
    for (const pz of [r.z0 + 0.5, (r.z0 + zf) / 2]) bx(g, 0.07, 2.62, 0.07, frame, xf, 0, pz, 0.012);
    bx(g, xf - r.x0 - 0.5, 0.08, 0.08, frame, (r.x0 + 0.5 + xf) / 2, 2.6, zf, 0.012);
    bx(g, 0.08, 0.08, zf - r.z0 - 0.5, frame, xf, 2.6, (r.z0 + 0.5 + zf) / 2, 0.012);
    bx(g, xf - r.x0 - 0.5, 0.7, 0.08, W(C.wall), (r.x0 + 0.5 + xf) / 2, 2.68, zf, 0.016);  // bulkhead over the partition
    bx(g, 0.08, 0.7, zf - r.z0 - 0.5, W(C.wall), xf, 2.68, (r.z0 + 0.5 + zf) / 2, 0.016);
    // door leaf, ajar
    const dl = G(g, door.x0, zf, -0.55);
    vplane(dl, door.x1 - door.x0, 2.3, gl, (door.x1 - door.x0) / 2, 1.15, 0);
    bx(dl, 0.03, 0.5, 0.05, C.metal, door.x1 - door.x0 - 0.1, 0.85, 0.03, 0);
    // room sign on the bulkhead
    const st = ctex(256, 64, (c, cw, ch) => { c.fillStyle = "#2e3242"; c.fillRect(0, 0, cw, ch); c.fillStyle = "#e8e2d6"; c.font = `900 30px ${FONT_SANS}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("会議室  A", cw / 2, ch / 2 + 2); });
    panel(g, 0.9, 0.22, st, (r.x0 + door.x0) / 2 + 0.6, 3.03, zf + 0.07, 0, { K });
  }
  /** Carpet, table, chairs, screen and plant. */
  function meetingFurniture(g, r, w, d, cx, cz) {
    const xf = r.x1;
    bx(g, w - 0.3, 0.012, d - 0.3, W(0x5f6c84), cx, 0, cz, 0);                           // carpet
    // table + chairs + screen
    table(g, cx + 0.2, cz, 0, 2.6, 1.05, 0.74, C.woodLight, C.charcoal, 0.02);
    for (const u of [-0.8, 0, 0.8]) { officeChair(g, cx + 0.2 + u, cz + 0.8, PI, C.navy); officeChair(g, cx + 0.2 + u, cz - 0.8, 0, C.navy); }
    const tv = G(g, r.x0 + 0.65, cz, PI / 2);
    bx(tv, 0.08, 1.0, 0.08, C.charcoal, 0, 0, 0, 0); bx(tv, 0.6, 0.04, 0.4, C.charcoal, 0, 0, 0, 0);
    bx(tv, 1.5, 0.88, 0.06, C.charcoal, 0, 1.0, 0, 0.016);
    const sct = screenTex();
    panel(tv, 1.42, 0.8, sct, 0, 1.44, 0.035, 0, { lit: true, color: 0xd8ccba, K });
    if (small) { laptop(g, cx - 0.2, 0.74, cz - 0.2, PI); mug(g, cx + 0.7, 0.74, cz - 0.2, 0xffffff); paperStack(g, cx + 0.3, 0.74, cz + 0.25, 0.4, 2); I("cyl", g, cx + 0.2, 0.74 + 0.11, cz, 0.08, 0.22, 0.08, 0xd8e8f0); }
    if (mid) K.plants.fiddleFig(g, K.leaf, xf - 0.45, r.z0 + 0.75, 1.7, 21);
  }

  /** Lounge against the −z glass: sofa (back to the window), armchairs, coffee table, rug, lamp, cat. r = lounge rect. */
  function lounge(p, r) {
    const g = G(p, 0, 0, 0);
    const cx = (r.x0 + r.x1) / 2, z0 = r.z0;
    rug(g, cx, z0 + 1.75, 3.8, 2.3, 0xa8704a, 0xc8bca8);
    const s = sofa(g, cx, z0 + 1.0, 0, 2.2, C.teal);
    armchair(g, cx - 1.65, z0 + 2.0, PI / 2 - 0.25, C.mustard);
    armchair(g, cx + 1.65, z0 + 2.0, -PI / 2 + 0.25, C.terracotta);
    table(g, cx, z0 + 2.15, 0, 1.1, 0.6, 0.4, C.woodLight, C.woodDark, 0.012);
    if (small) {
      mug(g, cx - 0.25, 0.4, z0 + 2.1, 0xffffff); mug(g, cx + 0.3, 0.4, z0 + 2.25, 0x1c9c8c);
      for (let i = 0; i < 3; i++) I("box", g, cx + 0.15, 0.4 + 0.012 + i * 0.022, z0 + 2.05, 0.24, 0.02, 0.32, [0xc4513a, 0x3a68d4, 0xe6e1d7][i], 0, 0.2 * i, 0);
    }
    const lamp = floorLamp(g, r.x1 - 0.35, z0 + 0.55);
    if (mid) K.plants.monstera(g, K.leaf, r.x0 + 0.35, z0 + 0.6, 0.95, 31, 0xe6e1d7);
    const cat = mid ? sleepingCat(s, -0.55, 0.47, 0.05) : null;
    return { group: g, lamp, cat };
  }
  /** Sleeping cat curled on a cushion (an optional animal in the original design): breathes slowly. */
  function sleepingCat(p, x, y, z) {
    const g = G(p, x, z, 0.4, y);
    const fur = toon(0xd98a4a), dark = toon(0x8a4a2a);
    const body = new (R().Mesh)(new (R().SphereGeometry)(0.17, 14, 10), fur);
    body.scale.set(1.25, 0.62, 1); body.position.set(0, 0.1, 0); body.castShadow = true; g.add(body);
    ic(g, 0.085, fur, 0.17, 0.11, 0.07);
    cn(g, 0.03, 0.06, dark, 0.15, 0.17, 0.04); cn(g, 0.03, 0.06, dark, 0.21, 0.17, 0.1);
    const tail = new (R().Mesh)(new (R().TorusGeometry)(0.16, 0.025, 6, 16, PI * 0.9), dark);
    tail.rotation.x = PI / 2; tail.position.set(0, 0.05, 0); g.add(tail);
    return { body, update(t) { body.scale.y = 0.62 * (1 + 0.035 * Math.sin(t * 2.4)); } };
  }

  /** Pantry in the right far corner: counter run on the −z glass, fridge, vending machine, high table, bins. */
  function pantry(p, r) {
    const g = G(p, 0, 0, 0);
    const z0 = r.z0, cx = (r.x0 + r.x1) / 2;
    bx(g, r.x1 - r.x0 - 0.2, 0.01, r.z1 - r.z0 - 0.2, W(0x857e74), cx, 0, (r.z0 + r.z1) / 2, 0);   // tiled floor patch
    const c0 = r.x0 + 0.3, c1 = r.x1 - 2.1;                                                      // counter run
    const cl = c1 - c0, cc = (c0 + c1) / 2;
    bx(g, cl, 0.86, 0.62, W(0xaea696), cc, 0, z0 + 0.43, 0.02);
    bx(g, cl + 0.04, 0.04, 0.66, W(0x8a7a6a), cc, 0.86, z0 + 0.43, 0.012);
    if (mid) for (let i = 1; i < Math.round(cl / 0.6); i++) bx(g, 0.012, 0.74, 0.01, C.offWhite, c0 + i * 0.6, 0.06, z0 + 0.745, 0);
    // sink + faucet: the plate's top (0.905) stands just proud of the worktop (0.90), the basin (0.908) proud of the
    // plate, so no two tops share a plane
    bx(g, 0.5, 0.025, 0.36, C.metal, c0 + 0.5, 0.88, z0 + 0.45, 0);
    bx(g, 0.4, 0.003, 0.26, W(0x7d838c), c0 + 0.5, 0.905, z0 + 0.47, 0);
    if (mid) { rod(g, [c0 + 0.5, 0.9, z0 + 0.22], [c0 + 0.5, 1.15, z0 + 0.22], 0.012, C.metal); rod(g, [c0 + 0.5, 1.15, z0 + 0.22], [c0 + 0.5, 1.12, z0 + 0.38], 0.012, C.metal); }
    // coffee machine (steam source)
    const cm = G(g, c0 + 1.3, z0 + 0.42, 0, 0.9);
    bx(cm, 0.38, 0.5, 0.36, C.charcoal, 0, 0, 0, 0.012);
    bx(cm, 0.3, 0.04, 0.2, C.metal, 0, 0.06, 0.1, 0);
    bx(cm, 0.12, 0.08, 0.06, 0x1c1c26, 0, 0.3, 0.17, 0);
    const scr = vplane(cm, 0.1, 0.06, basic(0x7fd1ff), 0.1, 0.42, 0.181); scr.userData.glow = true;
    if (small) { I("cyl", cm, 0, 0.13, 0.1, 0.07, 0.09, 0.07, 0xffffff); I("cyl", cm, 0.27, 0.06, 0.02, 0.1, 0.12, 0.1, 0xc4513a); }
    // kettle, microwave, fruit, mugs
    if (mid) {
      bx(g, 0.5, 0.3, 0.36, C.offWhite, c0 + 2.1, 0.9, z0 + 0.4, 0.012);
      bx(g, 0.32, 0.22, 0.02, 0x1c1c26, c0 + 2.05, 0.94, z0 + 0.585, 0);
      cy(g, 0.08, 0.1, 0.2, C.metal, c0 + 1.75, 0.9, z0 + 0.45, 0, 12);
    }
    if (small) {
      cy(g, 0.17, 0.12, 0.06, C.woodLight, c0 + 2.7, 0.9, z0 + 0.5, 0, 14);
      [[0, 0, 0xff8f3a], [0.07, 0.03, 0xd8263a], [-0.06, 0.04, 0xffd36e], [0.02, -0.06, 0x9be38f]].forEach(([dx, dz, c]) => I("sph", g, c0 + 2.7 + dx, 1.0, z0 + 0.5 + dz, 0.09, 0.09, 0.09, c));
      for (let i = 0; i < 4; i++) mug(g, c0 + 0.95 + i * 0.09, 0.9, z0 + 0.66, [0xffffff, 0x1c9c8c, 0xffd36e, 0xff8a8a][i]);
      I("cyl", g, c0 + 0.12, 1.02, z0 + 0.35, 0.12, 0.24, 0.12, 0xf0ece2);
    }
    // fridge + vending machine at the end
    const fx = r.x1 - 1.85;
    bx(g, 0.78, 1.86, 0.7, W(0xb4b8c0), fx, 0, z0 + 0.45, 0.02);
    bx(g, 0.8, 0.012, 0.01, C.metal, fx, 1.22, z0 + 0.805, 0);
    if (mid) { bx(g, 0.03, 0.4, 0.04, C.metal, fx + 0.3, 1.32, z0 + 0.82, 0); bx(g, 0.03, 0.5, 0.04, C.metal, fx + 0.3, 0.6, z0 + 0.82, 0); }
    if (small) { I("box", g, fx - 0.15, 1.5, z0 + 0.81, 0.08, 0.08, 0.01, 0xffd36e); I("box", g, fx + 0.05, 1.42, z0 + 0.81, 0.07, 0.07, 0.01, 0x7fd1ff); }
    // vending machine, after the street-corner one in 雨の夜、街角の灯り: red body, lit header, a bright window of drinks
    // with red / blue price lamps under each row, coin panel and pickup slot. Every lit part is its own basic material
    // (vend: the floor's lighting scales them with the lamps, so they glow at night and sit quiet by day)
    const vx = r.x1 - 0.75;
    const vg = G(g, vx, z0 + 0.46);
    const lit = (c) => { const m = new (R().MeshBasicMaterial)({ color: c }); K.own(m); return m; };
    const hdrM = lit(0xff7a80), winM = lit(0xa9c2dc), redM = lit(0xff5a5a), blueM = lit(0x5aa8ff), coinM = lit(0xff6060);
    bx(vg, 0.86, 1.82, 0.72, W(0xcf3e4b), 0, 0, 0, 0.02);                 // body, front face at +0.36
    bx(vg, 0.76, 0.16, 0.02, hdrM, 0, 1.6, 0.37, 0);                     // header
    bx(vg, 0.72, 0.8, 0.02, winM, 0, 0.76, 0.37, 0);                     // window (face +0.38)
    if (mid) {
      const DRINK = [0xe2433f, 0x2f86e6, 0xf2f2f2, 0x3fbf6f, 0xffb000, 0x9a5be0, 0x61d3ff, 0xf57fb0, 0x3a3a46, 0xc8e86b];
      for (let row = 0; row < 3; row++) for (let k = 0; k < 6; k++) {
        const x = -0.27 + k * 0.108, y = 0.8 + row * 0.26;
        bx(vg, 0.07, 0.16, 0.04, W(DRINK[(row * 7 + k * 3) % DRINK.length]), x, y, 0.39, 0);
        bx(vg, 0.05, 0.02, 0.02, row % 2 ? redM : blueM, x, y - 0.03, 0.42, 0);
      }
      bx(vg, 0.12, 0.22, 0.03, 0x1a1c24, 0.26, 0.45, 0.375, 0);          // coin panel
      bx(vg, 0.08, 0.06, 0.02, coinM, 0.26, 0.6, 0.395, 0);               // its lamp
    }
    bx(vg, 0.5, 0.14, 0.04, 0x1a1c24, 0, 0.18, 0.37, 0);                 // pickup slot
    const vm = [hdrM, winM, redM, blueM, coinM];
    // high table + stools
    const tx = (r.x0 + fx - 0.4) / 2;
    table(g, tx, z0 + 2.3, 0, 1.8, 0.7, 1.02, C.woodLight, C.charcoal, 0.016);
    for (const u of [-0.6, 0, 0.6]) stool(g, tx + u, z0 + 2.95, [C.mustard, C.teal, C.terracotta][Math.round(u / 0.6) + 1]);
    if (small) { mug(g, tx - 0.4, 1.02, z0 + 2.3, 0xffffff); mug(g, tx + 0.3, 1.02, z0 + 2.2, 0xff8f3a); tinyPlantI(g, tx, 1.02, z0 + 2.3); }
    // sorted bins + water dispenser by the right edge
    [[0x3a68d4, "can"], [0x1c9c8c, "PET"], [0x8a8f9f, "burnable"]].forEach(([c], i) => bx(g, 0.34, 0.62, 0.34, W(c), r.x1 - 0.35, 0, z0 + 1.55 + i * 0.4, 0.012));
    if (mid) { bx(g, 0.34, 0.95, 0.34, W(C.offWhite), r.x1 - 0.35, 0, z0 + 2.85, 0.012); cy(g, 0.13, 0.13, 0.4, new (R().MeshBasicMaterial)({ color: 0x7fb8e8, transparent: true, opacity: 0.55 }), r.x1 - 0.35, 0.95, z0 + 2.85, 0, 14); }
    // pantry sign hanging under the ceiling band
    const pt = ctex(256, 64, (c, w, h) => { c.fillStyle = "#e8e2d6"; c.fillRect(0, 0, w, h); c.fillStyle = "#c4513a"; c.font = `900 28px ${FONT_SANS}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("PANTRY ☕ 給湯室", w / 2, h / 2 + 2); });
    panel(g, 1.1, 0.27, pt, cc, 2.55, z0 + 2.02, 0, { K });
    if (mid) for (const sx of [-0.45, 0.45]) rod(g, [cc + sx, 2.68, z0 + 2.02], [cc + sx, 3.3, z0 + 2.02], 0.005, C.charcoal);
    return { group: g, steamAt: [c0 + 1.3, 1.25, z0 + 0.55], vend: vm };
  }
  function tinyPlantI(p, x, y, z) { I("cyl", p, x, y + 0.05, z, 0.1, 0.1, 0.1, 0xb8673e); I("ico", p, x, y + 0.15, z, 0.16, 0.14, 0.16, 0x5f8a56); }

  /** Printer corner on the −x glass: copier, paper shelf, shredder, corkboard. r = printer rect. Fronts face +x. */
  function printerCorner(p, r) {
    const g = G(p, 0, 0, 0);
    const x0 = r.x0, z0 = r.z0;
    const cp = G(g, x0 + 0.65, z0 + 0.7, PI / 2);                                            // copier facing +x
    bx(cp, 0.9, 0.82, 0.66, W(0xdcdad4), 0, 0, 0, 0.02);
    bx(cp, 0.9, 0.12, 0.62, W(0xc8c6c0), 0, 0.82, -0.02, 0.012);
    if (mid) { for (let i = 0; i < 3; i++) bx(cp, 0.8, 0.012, 0.01, 0x8a8f9f, 0, 0.18 + i * 0.2, 0.335, 0); bx(cp, 0.5, 0.03, 0.3, C.offWhite, 0.15, 0.6, 0.38, 0); }
    vplane(cp, 0.2, 0.12, basic(0x7fd1ff), -0.25, 0.9, 0.31).rotation.x = -0.6;
    if (small) paperStack(cp, 0.15, 0.63, 0.42, 0, 4);
    // open paper shelf (back + sides + shelves), reams on the shelves
    const sh = G(g, x0 + 0.35, z0 + 1.75, PI / 2);
    const sc = W(C.white);
    bx(sh, 0.9, 1.2, 0.03, sc, 0, 0, -0.17, 0.012);
    for (const sx of [-1, 1]) bx(sh, 0.03, 1.2, 0.36, sc, sx * 0.435, 0, 0, 0.012);
    for (let i = 0; i < 4; i++) bx(sh, 0.84, 0.025, 0.33, sc, 0, i * 0.39, 0.01, 0);
    if (small) for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) I("box", sh, -0.27 + k * 0.27, i * 0.39 + 0.1, 0.02, 0.22, 0.16, 0.28, [0xf0ece2, 0xe6e1d7, 0x9fb5d8, 0xd8c08a][(i + k) % 4]);
    // shredder + bin
    bx(g, 0.36, 0.6, 0.3, W(C.charcoal), x0 + 0.3, 0, z0 + 2.5, 0.012);
    if (mid) cy(g, 0.15, 0.12, 0.34, C.metal, x0 + 0.85, 0, z0 + 2.5, 0.012, 14);
    // corkboard on legs facing +x
    const cb = G(g, x0 + 1.75, z0 + 1.7, PI / 2);
    const ct = ctex(256, 160, (c, w, h) => {
      c.fillStyle = "#b8895a"; c.fillRect(0, 0, w, h);
      const rnd = mulberry32(9), cols = ["#ffd36e", "#ff8a8a", "#7fd1ff", "#9be38f", "#f0ece2", "#f6a5ff"];
      for (let i = 0; i < 11; i++) { c.save(); c.translate(14 + rnd() * 210, 12 + rnd() * 110); c.rotate((rnd() - 0.5) * 0.3); c.fillStyle = cols[i % 6]; c.fillRect(0, 0, 30 + rnd() * 16, 30 + rnd() * 14); c.fillStyle = "#c4513a"; c.beginPath(); c.arc(16, 4, 3, 0, PI * 2); c.fill(); c.restore(); }
    });
    bx(cb, 1.3, 0.85, 0.05, W(C.woodDark), 0, 0.75, 0, 0.016);
    panel(cb, 1.22, 0.77, ct, 0, 1.175, 0.031, 0, { K });
    for (const sx of [-1, 1]) { bx(cb, 0.04, 0.78, 0.04, C.charcoal, sx * 0.6, 0, 0, 0); bx(cb, 0.05, 0.03, 0.45, C.charcoal, sx * 0.6, 0, 0, 0); }
    if (mid) K.plants.snakePlant(g, K.leaf, x0 + 0.35, z0 + 2.95, 0.8, 41);
    return g;
  }

  /** Elevator core in the near-left corner; doors on the +x face; logo + wall clock. Returns door leaves and the clock. */
  function elevatorCore(p, core, doors, ceilY) {
    const g = G(p, 0, 0, 0);
    const w = core.x1 - core.x0, d = core.z1 - core.z0, cx = (core.x0 + core.x1) / 2, cz = (core.z0 + core.z1) / 2;
    bx(g, w, core.h, d, W(0xb4aa98), cx, 0, cz, 0.026);
    // outer (+z) face at the cut edge: wood-slat strip + a framed print, so the big face is never blank
    if (mid) { for (let x = core.x0 + 0.3; x < core.x1 - 0.2; x += 0.14) bx(g, 0.06, 2.6, 0.03, W(C.wood), x, 0.2, core.z1 + 0.04, 0); }
    // the cap band reaches 1.5 cm above the core (and the ceiling band, both flush at core.h): its top is the roof,
    // never in the same plane as theirs
    bx(g, w + 0.02, 0.135, d + 0.02, W(0x8f939f), cx, core.h - 0.12, cz, 0);
    // wood-slat cladding on the +x face between the doors
    const fx = core.x1 + 0.02;
    if (mid) for (let z = core.z0 + 0.08; z < core.z1 - 0.05; z += 0.12) {
      if (doors.some((dd) => z > dd.z0 - 0.18 && z < dd.z1 + 0.18)) continue;
      bx(g, 0.03, 2.4, 0.06, W(C.wood), fx, 0, z, 0);
    }
    const leaves = doors.map((dd) => {
      const dzc = (dd.z0 + dd.z1) / 2, dw = dd.z1 - dd.z0;
      bx(g, 0.06, 2.3, dw + 0.24, C.dark, fx, 0, dzc, 0.012);                       // frame
      const half = (k) => { const m = bx(g, 0.04, 2.12, dw / 2 - 0.01, W(0xb4b8c2), fx + 0.03, 0.02, dzc + k * (dw / 4), 0); return m; };
      const L = half(-1), Rr = half(1);
      const ind = basic(0xff9f5a);
      vplane(g, 0.04, 0.16, basic(0x1c1c26), fx + 0.07, 2.42, dzc, PI / 2).scale.set(6, 1, 1);
      vplane(g, 0.12, 0.06, ind, fx + 0.075, 2.42, dzc, PI / 2);
      return { L, Rr, z: dzc, dw, open: 0, target: 0 };
    });
    // call buttons between the doors
    const bz = (doors[0].z1 + doors[1].z0) / 2;
    bx(g, 0.03, 0.3, 0.12, C.metal, fx + 0.02, 1.0, bz, 0);
    const btn = basic(0xffe2b8);
    for (const dy of [1.08, 1.2]) { const b = new (R().Mesh)(new (R().CircleGeometry)(0.022, 12), btn); b.position.set(fx + 0.04, dy, bz); b.rotation.y = PI / 2; g.add(b); }
    // Lobby plaque above the lifts. Keep the lettering legible after dark.
    const lt = ctex(1536, 288, drawLobbyPlaque);
    const lz0 = doors[0].z0 - 0.1, lz1 = doors[1].z1 + 0.1;
    const width = lz1 - lz0, height = width * 96 / 512, z = (lz0 + lz1) / 2;
    bx(g, 0.05, height + 0.022, width + 0.022, W(0xb69762), fx + 0.025, 2.85 - height / 2 - 0.011, z, 0);
    panel(g, width, height, lt, fx + 0.052, 2.85, z, PI / 2, { K, lit: true, color: 0xdedede });
    // wall clock on the +x face, left of the doors (real local time; hands animated)
    const ck = clock(g, fx + 0.03, 2.2, (core.z0 + doors[0].z0) / 2, PI / 2, 0.24);
    // posters on the −z face (toward the office)
    const pz = core.z0 - 0.03;
    panel(g, 0.6, 0.84, posterTex(3, "TEAM"), cx - 0.6, 1.6, pz, PI, { K });
    panel(g, 0.6, 0.84, monsteraPrintTex(), cx + 0.5, 1.6, pz, PI, { K });
    return { group: g, leaves, clock: ck };
  }

  /** Round wall clock: canvas face (ticks), hour + minute + second hands. Circle stays a true circle (§13). */
  function clock(p, x, y, z, ry, r = 0.24) {
    const g = G(p, x, z, ry, y);
    cy(g, r + 0.025, r + 0.025, 0.05, C.charcoal, 0, -0.025, 0, 0, 32).rotation.x = PI / 2;
    const ft = ctex(128, 128, (c) => {
      c.fillStyle = "#f2ede2"; c.beginPath(); c.arc(64, 64, 63, 0, PI * 2); c.fill();
      c.strokeStyle = "#2e3242";
      for (let i = 0; i < 60; i++) { const a = (i / 60) * PI * 2, big = i % 5 === 0; c.lineWidth = big ? 4 : 1.5; c.beginPath(); c.moveTo(64 + Math.sin(a) * (big ? 46 : 52), 64 - Math.cos(a) * (big ? 46 : 52)); c.lineTo(64 + Math.sin(a) * 58, 64 - Math.cos(a) * 58); c.stroke(); }
    });
    const fm = toonMat({ map: ft, transparent: true }); K.own(fm); K.own(ft);
    const face = new (R().Mesh)(new (R().CircleGeometry)(r, 32), fm); face.position.z = 0.03; g.add(face);
    const hand = (len, wd, c, zz) => {
      const pivot = new (R().Group)(); pivot.position.z = zz; g.add(pivot);
      const m = new (R().Mesh)(new (R().BoxGeometry)(wd, len, 0.008), basic(c)); m.position.y = len / 2 - 0.02; pivot.add(m);
      return pivot;
    };
    const hh = hand(r * 0.55, 0.022, 0x2e3242, 0.038), mh = hand(r * 0.82, 0.014, 0x2e3242, 0.044), sh = hand(r * 0.86, 0.006, 0xc4513a, 0.05);
    return { group: g, dynamic: [hh, mh, sh], set({ h, m, s }) { hh.rotation.z = -h; mh.rotation.z = -m; sh.rotation.z = -s; } };
  }

  /** Reception counter: L-shaped, front toward the elevators (−x), staff side toward the camera. r = reception rect. */
  function reception(p, r) {
    const g = G(p, 0, 0, 0);
    const x0 = r.x0, z0 = r.z0, z1 = r.z1;
    bx(g, 0.5, 1.08, z1 - z0, W(0xaea696), x0 + 0.25, 0, (z0 + z1) / 2, 0.02);                    // long side
    bx(g, 2.2, 1.08, 0.5, W(0xaea696), x0 + 1.1, 0, z0 + 0.25, 0.02);                            // return
    bx(g, 0.62, 0.04, z1 - z0 + 0.08, W(C.woodLight), x0 + 0.27, 1.08, (z0 + z1) / 2, 0.012);
    bx(g, 2.3, 0.04, 0.62, W(C.woodLight), x0 + 1.12, 1.08, z0 + 0.27, 0.012);
    if (mid) for (let z = z0 + 0.1; z < z1 - 0.05; z += 0.14) bx(g, 0.03, 0.9, 0.07, W(C.wood), x0 - 0.02, 0.08, z, 0);  // slatted front
    // staff desk pushed up against the return: its back edge (z0 + 0.5) under the counter top's overhang
    const dz = z0 + 0.8;
    bx(g, 1.4, 0.04, 0.6, W(C.woodLight), x0 + 1.25, 0.72, dz, 0.012);                           // staff desk
    bx(g, 0.05, 0.72, 0.55, W(0xaea696), x0 + 1.92, 0, dz, 0);
    officeChair(g, x0 + 1.25, dz + 0.55, PI * 0.75, C.charcoal);
    // monitor on the desk facing the staff seat (its turned corners stay clear of the counter top, which ends at z0 + 0.62)
    const mn = G(g, x0 + 1.1, dz, PI * 0.15, 0.76);
    bx(mn, 0.16, 0.02, 0.12, C.charcoal, 0, 0, 0, 0); bx(mn, 0.03, 0.22, 0.03, C.charcoal, 0, 0.02, -0.02, 0);
    bx(mn, 0.56, 0.34, 0.03, C.charcoal, 0, 0.2, 0, 0.012);
    vplane(mn, 0.52, 0.3, basic(0x9fb5d8), 0, 0.37, 0.017);
    // invisible click box over the monitor (stand to top): a click on the reception computer (floor.pickReception)
    const pickMat = new (R().MeshBasicMaterial)({ visible: false }); K.own(pickMat);
    const pk = new (R().Mesh)(new (R().BoxGeometry)(0.66, 0.62, 0.3), pickMat);
    pk.position.set(0, 0.28, 0); pk.name = "reception-pick"; mn.add(pk);
    if (small) {
      I("box", mn, 0, -0.005, 0.25, 0.4, 0.02, 0.13, 0xd8d2c6);
      I("cyl", g, x0 + 0.27, 1.12 + 0.04, z0 + 0.6, 0.08, 0.06, 0.08, 0xc8a24a);                 // bell
      I("cyl", g, x0 + 0.27, 1.12 + 0.12, z1 - 0.4, 0.12, 0.24, 0.12, 0xd8e8f0);                 // vase
      for (let i = 0; i < 6; i++) { const a = i * 1.05; I("sph", g, x0 + 0.27 + Math.sin(a) * 0.06, 1.12 + 0.32 + (i % 2) * 0.05, z1 - 0.4 + Math.cos(a) * 0.06, 0.07, 0.07, 0.07, [0xff8a8a, 0xffd36e, 0xffffff, 0xf6a5ff][i % 4]); }
      mug(g, x0 + 1.7, 0.76, dz + 0.1, 0x1c9c8c);
      paperStack(g, x0 + 0.85, 0.76, dz + 0.15, 0.2, 2);
    }
    // name plate on the counter top edge facing +z/+x (visible to the camera)
    const nt = ctex(256, 64, (c, cw, ch) => { c.fillStyle = "#2e3242"; c.fillRect(0, 0, cw, ch); c.fillStyle = "#e8e2d6"; c.font = `900 26px ${FONT_SANS}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("受付 RECEPTION", cw / 2, ch / 2 + 2); });
    panel(g, 1.2, 0.3, nt, x0 + 1.15, 0.62, z0 - 0.035, PI, { K });
    return g;
  }

  /** Waiting corner: two armchairs, side table, magazine rack, plant. r = waiting rect. */
  function waiting(p, r) {
    const g = G(p, 0, 0, 0);
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    rug(g, cx, cz, r.x1 - r.x0, r.z1 - r.z0, 0x66748e, 0xb8ac98);
    armchair(g, cx - 0.75, cz + 0.2, PI * 0.85, C.terracotta);
    armchair(g, cx + 0.75, cz + 0.2, -PI * 0.85, C.sage);
    cy(g, 0.28, 0.28, 0.04, W(C.woodLight), cx, 0.46, cz - 0.25, 0.012, 20);
    cy(g, 0.04, 0.04, 0.46, C.charcoal, cx, 0, cz - 0.25, 0, 8);
    if (small) { for (let i = 0; i < 3; i++) I("box", g, cx + 0.02 * i, 0.5 + i * 0.02, cz - 0.25, 0.22, 0.015, 0.3, [0x3a68d4, 0xffd36e, 0xc4513a][i], 0, i * 0.4, 0); mug(g, cx - 0.15, 0.5, cz - 0.15, 0xffffff); }
    if (mid) K.plants.fiddleFig(g, K.leaf, r.x1 - 0.1, r.z0 + 0.15, 1.6, 51, C.charcoal);
    return g;
  }

  /** Planter box with snake plants (front edge). */
  function planterBox(p, x0, x1, z, seed) {
    const g = G(p, 0, 0, 0), len = x1 - x0, cx = (x0 + x1) / 2;
    bx(g, len, 0.42, 0.5, W(C.woodLight), cx, 0, z, 0.016);
    bx(g, len - 0.08, 0.02, 0.42, 0x4a3628, cx, 0.408, z, 0);   // soil top 0.428: just above the rim (0.42), never in its plane
    if (mid) for (let u = x0 + 0.3; u < x1 - 0.2; u += 0.45) K.plants.snakePlant(g, K.leaf, u, z, 0.75, seed + Math.round(u * 10), C.charcoal, 0.42);
    return g;
  }

  return { officeChair, stool, sofa, armchair, bench, table, rug, credenza, bookshelf, floorLamp, pendant, laptop, mug, paperStack, hub, meetingRoom, lounge, pantry, printerCorner, elevatorCore, clock, reception, waiting, planterBox, posterTex, panel: (p, w, h, t, x, y, z, ry, o) => panel(p, w, h, t, x, y, z, ry, { ...o, K }) };
}

/** Clock hand angles (radians clockwise from 12) for a Date: pure, for the wall clock and tests. */
export function clockAngles(date) {
  const h = date.getHours() % 12, m = date.getMinutes(), s = date.getSeconds();
  return { h: ((h + m / 60) / 12) * PI * 2, m: ((m + s / 60) / 60) * PI * 2, s: (s / 60) * PI * 2 };
}
