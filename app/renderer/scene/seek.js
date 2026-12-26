// Bringing someone into view, clear of the ring that points at them (ui/radial.js). In the page, or inside an imported theme's frame.
/** The ring's outer radius on screen, px. */
export const RING_R = 96;
const SEEK_MS = 650;

/**
 * The camera turn that finds someone, as { yaw, pitch } (radians, the camera staying where it is), or null: the
 * cheapest first, a turn left or right before any tilt (cost |yaw| + 2·|pitch|). ok(yaw, pitch): whether they can be
 * seen after that turn (and the turn is allowed).
 */
export function searchTurn(ok, { step = Math.PI / 60, maxYaw = (7 * Math.PI) / 18, pitches = [0, 4, 8, 12].map((d) => (d * Math.PI) / 180) } = {}) {
  const cands = [];
  for (let a = 0; a <= maxYaw + 1e-9; a += step) {
    for (const p of pitches) for (const yaw of a ? [a, -a] : [0]) for (const pitch of p ? [p, -p] : [0]) if (yaw || pitch) cands.push({ yaw, pitch });
  }
  cands.sort((x, y) => Math.abs(x.yaw) + 2 * Math.abs(x.pitch) - (Math.abs(y.yaw) + 2 * Math.abs(y.pitch)));
  return cands.find((c) => ok(c.yaw, c.pitch)) ?? null;
}
/**
 * Where on screen to bring a person the radial points at, or null when they can already be seen: { x, y } inside the
 * window, away from the ring. at: their head on screen ({x, y}, or null when behind the camera / not drawn); ring: the
 * ring's centre; w, h: the window. Out of view = off the window (with a margin) or under the ring.
 */
export function seekPoint(at, ring, w, h, { r = RING_R, margin = 60 } = {}) {
  const inside = at && at.x > margin && at.x < w - margin && at.y > margin + 40 && at.y < h - margin;
  if (inside && Math.hypot(at.x - ring.x, at.y - ring.y) > r + 24) return null;
  let dx = w / 2 - ring.x, dy = h / 2 - ring.y, d = Math.hypot(dx, dy);
  if (d < 60) { dx = 0; dy = -1; d = 1; }                                    // ring in the middle: above it
  const reach = r + 170;
  return { x: Math.max(100, Math.min(w - 100, ring.x + (dx / d) * reach)), y: Math.max(130, Math.min(h - 90, ring.y + (dy / d) * reach)) };
}

/**
 * Someone the ring points at is out of view (wandering, off-screen, under the ring): turn the camera where it stands (the smallest turn
 * left or right, a tilt only if that is not enough) until they can be seen clear of the ring; a slide only when no allowed
 * turn finds them. ring, size: on the canvas, px. → whether the camera moves.
 */
export function seekHead(office, address, ring, size, T = globalThis.THREE) {
  const camera = office?.camera, people = office?.people;
  if (!camera || !T || !people) return false;
  const head = people.heads?.().find((h) => h.address === address) ?? (() => {
    const w = people.where?.(address);
    return w ? { x: w.x, y: w.y + 1.4, z: w.z } : null;
  })();
  if (!head) return false;
  const v = new T.Vector3();
  const seen = (cam) => {
    v.set(head.x, head.y, head.z).project(cam);
    const at = v.z < 1 && v.z > -1 ? { x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height } : null;
    return { at, ok: seekPoint(at, ring, size.width, size.height) === null };
  };
  const now = seen(camera);
  if (now.ok) return false;
  // the world point under a screen point, at height y
  const ground = (sx, sy, y) => {
    const nx = (sx / size.width) * 2 - 1, ny = -(sy / size.height) * 2 + 1;
    const o = new T.Vector3(nx, ny, -1).unproject(camera), dir = new T.Vector3(nx, ny, 1).unproject(camera).sub(o);
    if (Math.abs(dir.y) < 1e-6) return null;
    const t = (y - o.y) / dir.y;
    return t > 0 ? { x: o.x + dir.x * t, y, z: o.z + dir.z * t } : null;
  };
  if (office.turnPose && office.turnInPlace && camera.clone) {
    const probe = camera.clone();
    const turn = searchTurn((yaw, pitch) => {
      const pose = office.turnPose(yaw, pitch);
      if (!pose?.ok) return false;
      probe.position.copy(camera.position); probe.lookAt(pose.target); probe.updateMatrixWorld?.();
      return seen(probe).ok;
    });
    if (turn) return office.turnInPlace(turn.yaw, turn.pitch, 450 + (900 * (Math.abs(turn.yaw) + Math.abs(turn.pitch))) / Math.PI);
  }
  if (!office.glideBy) return false;
  const p = seekPoint(now.at, ring, size.width, size.height), q = p && ground(p.x, p.y, head.y);
  return q ? office.glideBy(head.x - q.x, head.z - q.z, SEEK_MS) : false;
}
