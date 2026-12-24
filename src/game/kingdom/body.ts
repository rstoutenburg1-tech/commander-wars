import { boxDistance, distance, unitFootprint, type GroundBox, type Point, type Unit, type World } from '../core';
import { isStructureUnit, statsFor } from '../units';

/**
 * The ground a Kingdom building stands on: what is struck, shot at and worked on is its turned footprint, not a circle round its
 * middle. Undefined for every other Unit and in a classic match, whose Keep and Gate are fought as circles of their radius.
 */
export function buildingBox(w: World, unit: Unit): GroundBox | undefined {
  if (!w.kingdom || !isStructureUnit(unit.kind)) return undefined;
  const footprint = unitFootprint(unit);
  return footprint && { x: unit.x, z: unit.z, halfWidth: footprint.halfWidth, halfDepth: footprint.halfDepth, yaw: footprint.yaw ?? 0 };
}

/** How far `from` is from what can be hit of `target`: a Kingdom building's footprint, else the circle of its radius. */
export function targetGap(w: World, from: Point, target: Unit): number {
  const box = buildingBox(w, target);
  return box ? boxDistance(from, box) : distance(from, target) - statsFor(w, target.kind).radius;
}
