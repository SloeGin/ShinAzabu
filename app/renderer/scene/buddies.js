// The working buddies of the people at their desks: tells the theme who has how many, or shows a number itself when the theme has no
// picture of its own (or its picture fails).
import { buddiesOf, listed } from "../buddies.js";
import { ctex, FONT_SANS } from "./style.js";

/** A number on a round plate; dispose with freeNumber. */
export function numberSprite(text, { size = 0.4, fill = "#ffffff", edge = "#2a2436", plate = null } = {}) {
  const T = globalThis.THREE, map = ctex(256, 160, (k, w, h) => {
    k.clearRect(0, 0, w, h);
    if (plate) { k.fillStyle = plate; k.beginPath(); k.roundRect(12, 12, w - 24, h - 24, 64); k.fill(); }
    k.font = `800 ${String(text).length > 2 ? 92 : 112}px ${FONT_SANS}`; k.textAlign = "center"; k.textBaseline = "middle"; k.lineJoin = "round";
    if (edge) { k.strokeStyle = edge; k.lineWidth = 20; k.strokeText(String(text), w / 2, h / 2 + 6); }
    k.fillStyle = fill; k.fillText(String(text), w / 2, h / 2 + 6);
  });
  const s = new T.Sprite(new T.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false }));
  s.scale.set(size * 1.6, size, 1); s.raycast = () => {};
  return s;
}
export function freeNumber(s) { s.parent?.remove(s); s.material.map.dispose(); s.material.dispose(); }

/** The nearest of balls [{ address, at: Vector3, r }] that the ray hits → { address, distance } | null. */
export function nearestBall(ray, balls) {
  const T = globalThis.THREE, ball = new T.Sphere(), p = new T.Vector3(); let best = null;
  for (const b of balls) {
    ball.set(b.at, b.r); if (!ray.ray.intersectSphere(ball, p)) continue;
    const distance = p.distanceTo(ray.ray.origin); if (!best || distance < best.distance) best = { address: b.address, distance };
  }
  return best;
}

/** Without a picture of the theme's own: the number beside the person, orange with a failed one. */
function plates(ctx) {
  const root = new globalThis.THREE.Group(), made = new Map(); root.name = "buddies"; ctx.scene.add(root);
  const drop = (a) => { freeNumber(made.get(a).sprite); made.delete(a); };
  return {
    set(list) {
      const here = new Set(list.map((b) => b.address)); for (const a of [...made.keys()]) if (!here.has(a)) drop(a);
      for (const b of list) {
        const key = `${b.working}/${b.failed}`, was = made.get(b.address);
        if (was && was.key !== key) drop(b.address);
        const sprite = made.get(b.address)?.sprite ?? numberSprite(b.working + b.failed, { edge: null, plate: b.failed ? "#d9581e" : "#3d4a78", size: 0.34 });
        made.set(b.address, { key, sprite }); root.add(sprite);
        sprite.position.set(b.chair[0] - Math.sin(b.facing) * 0.35 + Math.cos(b.facing) * 0.45, 1.75, b.chair[1] - Math.cos(b.facing) * 0.35 - Math.sin(b.facing) * 0.45);
      }
    },
    update() {},
    pick: (ray) => nearestBall(ray, [...made].map(([address, { sprite }]) => ({ address, at: sprite.position, r: 0.24 }))),
    dispose() { for (const a of [...made.keys()]) drop(a); ctx.scene.remove(root); },
  };
}

/** sync(plan, people, { reset }) whenever either changed; reset: other people altogether, so nobody is seen leaving. */
export function buddyLayer(ctx, theme) {
  let own = !!theme.buildBuddies, last = "[]", list = [], layer = null, open = new Set();
  const guard = (f) => {
    try { return f(); } catch (e) {
      if (!own) throw e;
      console.error("the theme's buddies failed, a number is shown:", e); own = false;
      try { layer?.dispose(); } catch { /* it is gone either way */ }
      layer = plates(ctx); layer.set(list);
    }
  };
  const build = () => guard(() => { layer = own ? theme.buildBuddies(ctx) : plates(ctx); });
  return {
    sync(plan, people, { reset = false } = {}) {
      list = people.flatMap((p) => { const b = buddiesOf(p), s = b && plan?.seats?.[p.address]; return s ? [{ address: p.address, ...b, chair: [s.chair[0], s.chair[1]], stand: [s.stand[0], s.stand[1]], facing: s.facing, seatY: s.seatY }] : []; });
      open = new Set(people.filter(listed).map((p) => p.address));
      const now = JSON.stringify(list); if (now === last && !reset) return;
      if (reset && layer) { layer.dispose(); layer = null; last = "[]"; }
      if (now === last) return;
      last = now; if (!layer) build();
      guard(() => layer.set(list));
    },
    update(dt, t, head = () => null) { if (layer) guard(() => layer.update(dt, t, head)); },
    /** Whose buddies a ray hits, of those with a list to open → { address, distance } | null. */
    pick(ray) { const h = layer && open.size ? guard(() => layer.pick?.(ray)) : null; return h && open.has(h.address) ? { address: h.address, distance: Number(h.distance) || 0 } : null; },
    dispose() { layer?.dispose(); layer = null; },
  };
}
