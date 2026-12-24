import { roundBox, type GroundBox, type Point } from '../core';

/**
 * Attack slots (#118). A melee attacker does not converge on its target's centre: it takes a slot on a ring around
 * the target (ring 0 touches it, ring 1 stands one rank behind, and so on). Ring 0 is the only ring that may swing;
 * the rest queue behind and step up as slots free. Slots are plain data derived from positions, so they are
 * recomputed every tick and need no state of their own (replays and prediction rebuild the same assignment).
 */
export interface SlotTuning {
  /** Metres between a unit's edge and the target's edge on ring 0. */
  gap: number;
  /** Arc length one slot takes along a ring, larger than the widest attacker's diameter. */
  pitch: number;
  /** Radial distance between one ring and the next. */
  ringSpacing: number;
  maxRings: number;
  /** For Structures and gates: fraction of a ring (either side of the attacker's bearing) that may be used. */
  structureArc: number;
}

export interface Slot { ring: number; index: number; count: number; point: Point }

export function ringRadius(targetRadius: number, attackerRadius: number, ring: number, tune: SlotTuning) {
  return targetRadius + attackerRadius + tune.gap + ring * tune.ringSpacing;
}
export function ringCount(radius: number, tune: SlotTuning) {
  return Math.max(3, Math.floor(Math.PI * 2 * radius / tune.pitch));
}
/** Number of attackers that can swing at once: the slots of ring 0. */
export function ringZeroCapacity(targetRadius: number, attackerRadius: number, tune: SlotTuning) {
  return ringCount(ringRadius(targetRadius, attackerRadius, 0, tune), tune);
}
export function slotPoint(target: Point, radius: number, index: number, count: number): Point {
  const angle = index * Math.PI * 2 / count;
  return { x: target.x + Math.sin(angle) * radius, z: target.z + Math.cos(angle) * radius };
}
/**
 * What places are dealt round: a circle of `radius`, or with `box` the turned footprint of a Kingdom building, whose rings run
 * along its real edges.
 */
export interface SlotTarget extends Point { radius: number; box?: GroundBox }
/** Ring `ring` of a target for an attacker: how many places it has, where place `index` is, and how far round (in places) a point lies. */
function ringOf(target: SlotTarget, attackerRadius: number, ring: number, tune: SlotTuning) {
  if (target.box) {
    const round = roundBox(target.box, ringRadius(0, attackerRadius, ring, tune)), count = Math.max(3, Math.floor(round.length / tune.pitch));
    return { count, at: (index: number) => round.at(index * round.length / count), position: (p: Point) => round.nearest(p) / round.length * count % count };
  }
  const radius = ringRadius(target.radius, attackerRadius, ring, tune), count = ringCount(radius, tune);
  return { count, at: (index: number) => slotPoint(target, radius, index, count), position: (p: Point) => ((Math.atan2(p.x - target.x, p.z - target.z) / (Math.PI * 2)) % 1 + 1) % 1 * count };
}
/** The number of places to swing from round a target. */
export const placesToSwing = (target: SlotTarget, attackerRadius: number, tune: SlotTuning) => ringOf(target, attackerRadius, 0, tune).count;
const slotKey = (ring: number, index: number) => ring * 65536 + index;

/** Claims slots of one target in order; each claim takes the free slot nearest the attacker's own bearing. */
export class SlotBook {
  private taken = new Set<number>();
  constructor(readonly target: SlotTarget, readonly tune: SlotTuning, readonly arc: boolean) {}

  /** Mark the slot an already-fighting attacker stands in, so nobody else is sent there. */
  occupy(attacker: Point, attackerRadius: number, ring: number) {
    this.taken.add(slotKey(ring, this.preferred(attacker, ringOf(this.target, attackerRadius, ring, this.tune)).index));
  }

  /** `usable` returns where a slot can really be stood in (a point moved out from the ring over blocked ground, as at a Keep behind its wall) or undefined when nobody can stand or strike there, so the claim goes on to the next one. */
  claim(attacker: Point, attackerRadius: number, usable?: (point: Point, ring: number) => Point | undefined): Slot {
    const found = this.tryClaim(attacker, attackerRadius, usable);
    if (found) return found;
    // Every ring is full: stand at the outermost ring on the attacker's own bearing and let separation sort it out.
    const ring = this.tune.maxRings, places = ringOf(this.target, attackerRadius, ring, this.tune);
    const { index } = this.preferred(attacker, places);
    return { ring, index, count: places.count, point: places.at(index) };
  }

  /** Like `claim`, but only up to ring `maxRing` (0: a place to swing from), and undefined when none of those is free (#140). */
  tryClaim(attacker: Point, attackerRadius: number, usable?: (point: Point, ring: number) => Point | undefined, maxRing = this.tune.maxRings): Slot | undefined {
    for (let ring = 0; ring <= Math.min(maxRing, this.tune.maxRings); ring++) {
      const places = ringOf(this.target, attackerRadius, ring, this.tune), count = places.count;
      const { index, side } = this.preferred(attacker, places);
      // A building is surrounded on every open side; a Gate or a classic Keep only on the arc toward the attacker.
      const reach = this.arc && !this.target.box ? Math.min(Math.floor(count / 2), Math.ceil(count * this.tune.structureArc)) : Math.floor(count / 2);
      for (let offset = 0; offset <= reach; offset++) {
        for (const sign of offset === 0 ? [1] : [side, -side]) {
          const candidate = ((index + sign * offset) % count + count) % count;
          const key = slotKey(ring, candidate);
          if (this.taken.has(key)) continue;
          let point = places.at(candidate);
          if (usable) { const placed = usable(point, ring); if (!placed) continue; point = placed; }
          this.taken.add(key);
          return { ring, index: candidate, count, point };
        }
      }
    }
    return undefined;
  }

  private preferred(attacker: Point, places: { count: number; position: (p: Point) => number }) {
    const position = places.position(attacker), index = Math.round(position) % places.count;
    return { index, side: position - Math.round(position) >= 0 ? 1 : -1 };
  }
}
