import { walkable, type Point, type World } from '../core';

/**
 * Corridor width along a marching route (#119). A regiment on the move asks how much free ground lies to either side
 * of its route, from the same walkability the pathfinder uses (cliffs, deep water, gate walls, Structure footprints all
 * count as blocked). The answer sets how many files the formation can have at that point: a column through a gate
 * opening, over an 8 m bridge, across a ford or between two cliffs, the full line on open ground.
 */
export interface Clearance { left: number; right: number }

const PROBE_STEP = 0.5;

/** Free metres to the left and right of `point`, measured along `normal`, up to `limit` each side. A blocked point has none. */
export function lateralClearance(w: World, point: Point, normal: Point, limit: number): Clearance {
  const free = (x: number, z: number) => walkable({ x, z }, w.map, w.structures, w.units);
  if (!free(point.x, point.z)) return { left: 0, right: 0 };
  const reach = (sign: number) => {
    let distance = 0;
    while (distance < limit) {
      const next = distance + PROBE_STEP;
      if (!free(point.x + normal.x * sign * next, point.z + normal.z * sign * next)) break;
      distance = next;
    }
    return distance;
  };
  return { left: reach(1), right: reach(-1) };
}

/** Files a formation can have where the corridor has this clearance: unit centres keep one radius from blocked ground. */
/**
 * Files in a squeeze (#130): a unit keeps its radius and a hand's width from blocked ground, and neighbours stand a
 * body's width plus half a metre apart . In the 10 m gate opening that
 * is six footmen or four knights abreast.
 */
export const CORRIDOR_EDGE_MARGIN = 0.2;
export const CORRIDOR_BODY_GAP = 0.45;
export const corridorPitch = (radius: number) => 2 * radius + CORRIDOR_BODY_GAP;
export function filesThatFit(clearance: Clearance, radius: number, spacing: number, natural: number) {
  const usable = clearance.left + clearance.right - 2 * radius;
  if (usable <= 0) return 1;
  return Math.max(1, Math.min(natural, Math.floor(usable / spacing + 1e-9) + 1));
}

/** Lazily measured corridor along one polyline, sampled every `SAMPLE` metres of its length. */
export const CORRIDOR_SAMPLE = 2;
export class CorridorProfile {
  private readonly clearances: (Clearance | undefined)[] = [];
  constructor(private readonly w: World, private readonly points: readonly Point[], private readonly lengths: readonly number[], private readonly limit: number) {}
  get total() { return this.lengths.at(-1) ?? 0; }

  /** Point, unit tangent and normal at a distance along the polyline. */
  at(progress: number) {
    const total = this.total, at = Math.max(0, Math.min(total, progress));
    const points = this.points, lengths = this.lengths;
    let index = 1;
    while (index < points.length - 1 && at > lengths[index]) index++;
    const a = points[index - 1] ?? points[0], b = points[index] ?? a, span = lengths[index] - lengths[index - 1];
    const fraction = span > 1e-6 ? Math.max(0, Math.min(1, (at - lengths[index - 1]) / span)) : 1;
    const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz) || 1;
    return { point: { x: a.x + dx * fraction, z: a.z + dz * fraction }, tangent: { x: dx / length, z: dz / length }, normal: { x: -dz / length, z: dx / length } };
  }

  clearanceAt(progress: number): Clearance {
    const index = Math.max(0, Math.round(Math.max(0, Math.min(this.total, progress)) / CORRIDOR_SAMPLE));
    let cached = this.clearances[index];
    if (!cached) {
      const { point, normal } = this.at(index * CORRIDOR_SAMPLE);
      cached = this.clearances[index] = lateralClearance(this.w, point, normal, this.limit);
    }
    return cached;
  }

  /** Fewest files that fit anywhere in [from, to]. */
  minFiles(from: number, to: number, radius: number, spacing: number, natural: number) {
    let files = natural;
    const first = Math.floor(Math.max(0, from) / CORRIDOR_SAMPLE), last = Math.ceil(Math.min(this.total, to) / CORRIDOR_SAMPLE);
    for (let index = first; index <= last && files > 1; index++) files = Math.min(files, filesThatFit(this.clearanceAt(index * CORRIDOR_SAMPLE), radius, spacing, natural));
    return files;
  }
}
