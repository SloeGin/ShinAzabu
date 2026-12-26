// Floor bounds → every Prompt v4 number that the fixed 20×20 base used to pin down.
// The person's direction (2026-12-04): no tray, the office floor grows with spaces/agents. Prompt v4 values are
// kept exactly at 20×20 and scaled by s = max(width, depth) / 20 otherwise. Pure (no THREE) for node --test.

export const REF_SIZE = 20;               // Prompt v4 §5 base edge
export const REF = Object.freeze({
  clampHalf: 13,                          // target clamp x, z ∈ [−13, 13] → 1.3 of the half extent per axis (past the floor's
                                          // edge). Deviation from §4's ±7: two drawers are often open at once and cover more than
                                          // half the window, so the view has to slide far enough to bring the whole floor into
                                          // the part left of them
  clampY: [0, 4],                         // height clamp is about the scene's height, not its footprint: unchanged
  minDistance: 13, maxDistance: 85, far: 800,   // far: Tokyo Tower (≈ 380 out, tip ≈ 163 up) and the haze sea (r 700) from the farthest zoom
  shadowExtent: 15, shadowNear: 1, shadowFar: 60,
  skyR: 120,                              // §12 far sky-light radius
  particleHalf: 10, mistHalf: 6.5,        // §11 rain/snow fill the base; §4 mist puffs within ±6.5
});
export const DEFAULT_BOUNDS = Object.freeze({ minX: -10, maxX: 10, minZ: -10, maxZ: 10 });

export function normBounds(b = DEFAULT_BOUNDS) {
  const n = (v, d) => (Number.isFinite(v) ? v : d);
  let { minX, maxX, minZ, maxZ } = { minX: n(b.minX, -10), maxX: n(b.maxX, 10), minZ: n(b.minZ, -10), maxZ: n(b.maxZ, 10) };
  if (maxX - minX < 4) { const c = (minX + maxX) / 2; minX = c - 2; maxX = c + 2; }
  if (maxZ - minZ < 4) { const c = (minZ + maxZ) / 2; minZ = c - 2; maxZ = c + 2; }
  return { minX, maxX, minZ, maxZ };
}
/** "32x24" → bounds centred on the origin, or null. */
export function parseFloor(s) {
  if (typeof s !== "string") return null;
  const m = /^\s*(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*$/i.exec(s);
  if (!m) return null;
  const w = +m[1], d = +m[2];
  if (!(w >= 4 && w <= 200 && d >= 4 && d <= 200)) return null;
  return { minX: -w / 2, maxX: w / 2, minZ: -d / 2, maxZ: d / 2 };
}

/** scale: the theme's own (contracts/theme.d.ts Scale); what it leaves out follows the longer side of the floor. */
export function deriveView(bounds, scale = null) {
  const b = normBounds(bounds);
  const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const s = (scale?.size ?? Math.max(w, d)) / REF_SIZE;
  const k = REF.clampHalf / (REF_SIZE / 2);
  return {
    bounds: b, s, center: { x: cx, z: cz }, half: { x: w / 2, z: d / 2 },
    clamp: { x: [cx - k * w / 2, cx + k * w / 2], y: [...REF.clampY], z: [cz - k * d / 2, cz + k * d / 2] },
    minDistance: scale?.minDistance ?? REF.minDistance * s, maxDistance: scale?.maxDistance ?? REF.maxDistance * s, far: REF.far * s,
    shadow: { extent: scale?.shadow ?? REF.shadowExtent * s, near: REF.shadowNear, far: REF.shadowFar * s },
    fogScale: 0.5 / s,                    // FogExp2 density ÷ 2s: the city spreads ≈ 2× as far out as the presets were tuned for; ÷ s keeps the same haze over the same fraction of the view
    skyR: REF.skyR * s,
    particles: { x: [b.minX, b.maxX], z: [b.minZ, b.maxZ] },
    mist: { x: [cx - (REF.mistHalf / 10) * w / 2, cx + (REF.mistHalf / 10) * w / 2], z: [cz - (REF.mistHalf / 10) * d / 2, cz + (REF.mistHalf / 10) * d / 2] },
  };
}
/** The floor of a plan, as bounds. */
export const boundsOf = (p) => ({ minX: p.center.x - p.floor.w / 2, maxX: p.center.x + p.floor.w / 2, minZ: p.center.z - p.floor.d / 2, maxZ: p.center.z + p.floor.d / 2 });
