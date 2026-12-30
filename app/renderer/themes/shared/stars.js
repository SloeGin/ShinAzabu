// @ts-check
// Stars, or specks of dust: small points all around that keep their size however far away they are.

/**
 * at() → how far from the middle; height(rnd) → −1 … 1, 0 = level with the middle; extra: more settings of the material.
 * @param {{ rnd: () => number, n: number, at: () => number, size: number, height?: (rnd: () => number) => number, extra?: object }} o
 */
export function starfield({ rnd, n, at, size, height = (r) => Math.max(-1, r() * 1.7 - 1.25), extra = {} }) {
  const T = /** @type {any} */ (globalThis).THREE, pos = [], col = [], geo = new T.BufferGeometry();
  for (let i = 0; i < n; i++) {
    const a = rnd() * 2 * Math.PI, y = height(rnd), q = Math.sqrt(1 - Math.min(1, y * y)), r = at(), k = 0.35 + 0.65 * rnd();
    pos.push(r * q * Math.cos(a), r * y, r * q * Math.sin(a)); col.push(k, k, k * (0.9 + 0.2 * rnd()));
  }
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); geo.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  const p = new T.Points(geo, new T.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true, fog: false, transparent: true, ...extra })); p.frustumCulled = false; return p;
}
