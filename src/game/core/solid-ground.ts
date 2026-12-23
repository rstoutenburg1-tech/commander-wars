import { statsFor } from '../units';
import { walkableGround } from './navigation';
import type { Point, Unit, World } from './types';

/**
 * Measuring "a unit's body is inside something solid" (#142), independently of the rules that keep units out, so a soak can
 * check them. The Unreal client's soak mirrors these two functions: sample the body circle and the step, and ask the same
 * ground query the export's `walkableGround` answers (Terrain, cliffs, deep water, gate walls, obstacles, the edge of the playable ground). Structure footprints are not part of it: a besieger presses right up to the Keep it is hitting.
 */

/** A body counts as overlapping when a sample this fraction of its radius out is on blocked ground (a little slack for rounding). */
export const BODY_SAMPLE_FRACTION = 0.9;
const RING = 12, INNER = 0;

/** True when any sample of the body circle of `radius` centred on `p` is on blocked ground. */
export function bodyOverlapsBlockedGround(w: World, p: Point, radius: number): boolean {
  const ground = (q: Point) => walkableGround(q, w.map);
  if (!ground(p)) return true;
  for (let i = 0; i < RING; i++) {
    const a = i / RING * Math.PI * 2, r = radius * BODY_SAMPLE_FRACTION;
    if (!ground({ x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r })) return true;
  }
  for (let i = 0; i < INNER; i++) {
    const a = (i + 0.5) / INNER * Math.PI * 2, r = radius * BODY_SAMPLE_FRACTION * 0.5;
    if (!ground({ x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r })) return true;
  }
  return false;
}

/** True when the straight step from `a` to `b` passes over a point (every quarter metre) that is on blocked ground. */
export function segmentCrossesBlockedGround(w: World, a: Point, b: Point): boolean {
  const length = Math.hypot(b.x - a.x, b.z - a.z), count = Math.max(1, Math.ceil(length / 0.25));
  for (let i = 1; i < count; i++) if (!walkableGround({ x: a.x + (b.x - a.x) * i / count, z: a.z + (b.z - a.z) * i / count }, w.map)) return true;
  return false;
}

/** The collision radius the rules use for a unit. */
export const bodyRadius = (w: World, unit: Pick<Unit, 'kind'>) => statsFor(w, unit.kind).radius;
