// Where the secretary is at reception (pure: no THREE, no DOM). props.reception puts the staff chair here, people.js the
// figure.
import { planFloor } from "./floorplan.js";

/** The staff chair in a reception rect; ry: which way its seat faces. */
export const receptionChair = (r) => ({ x: r.x0 + 1.25, z: r.z0 + 1.35, ry: Math.PI * 0.75 });

/**
 * On a floor of this layout.js plan → { pos: the chair, facing, stand: where they stand to wave } in world coordinates.
 * stand: beside the chair, on its window side, so that from the default view they hide neither the monitor nor the desk.
 */
export function secretarySpot(plan) {
  const r = planFloor(plan.floor.w, plan.floor.d).reception, c = receptionChair(r), { x, z } = plan.center;
  return { pos: [c.x + x, c.z + z], facing: c.ry, stand: [r.x0 + 0.95 + x, r.z0 + 1.95 + z] };
}
