import { distance, type Point, type World } from '../core';
import { crossesYard, fenceOpenings, fenceToward, safeAreaGap, yardGround, type MerchantYard, type YardGate } from '../maps';

/** The merchant's safe area in Kingdom (ADR 0016, #240): its fence is part of the level, its openings are where the Map says, else toward the starts. On a Map that gives him one it is a yard with gates. */

/** How a point lies to the opening nearest to it: `along` metres from the merchant toward its middle, `side` metres off that line. */
export function nearestOpening(w: World, p: Point) {
  const { merchant } = w.map, dx = p.x - merchant.x, dz = p.z - merchant.z;
  let best: { bearing: number; along: number; side: number } | undefined;
  for (const bearing of fenceOpenings(merchant, fenceToward(w.map, w.kingdom!.starts))) {
    const along = dx * Math.cos(bearing) + dz * Math.sin(bearing), side = dz * Math.cos(bearing) - dx * Math.sin(bearing);
    if (!best || along > best.along) best = { bearing, along, side };
  }
  const { bearing } = best!;
  return { ...best!, at: (along: number, side: number): Point => ({ x: merchant.x + along * Math.cos(bearing) - side * Math.sin(bearing), z: merchant.z + along * Math.sin(bearing) + side * Math.cos(bearing) }) };
}

/** The gate of a yard nearest to p. */
const nearestGate = (yard: MerchantYard, p: Point) => yardGround(yard).gates.reduce((best, gate) => distance(gate.at, p) < distance(best.at, p) ? gate : best);
/** Outside a gate of the yard and beside it, on the side nearer to `p`, for a body of `reach` all round. */
export function besideGate(w: World, { at, side }: YardGate, p: Point, reach: number): Point {
  const off = w.balance.kingdom.trade.fence.opening / 2 + reach, hand = (p.x - at.x) * side.along.x + (p.z - at.z) * side.along.z < 0 ? -off : off, out = reach + 1.01;
  return { x: at.x + side.along.x * hand + side.out.x * out, z: at.z + side.along.z * hand + side.out.z * out };
}

/** For troops who would stop at `p`, a body of `reach` round it: outside the fence, beside the opening and not in it. A point clear of it all is returned as it is. */
export function outsideMerchant(w: World, p: Point, reach: number): Point {
  const { merchant } = w.map, out = merchant.radius + reach + 1;
  if (merchant.yard) return safeAreaGap(merchant, p) >= reach + 1 ? p : besideGate(w, nearestGate(merchant.yard, p), p, reach);
  if (distance(p, merchant) >= out) return p;
  const near = nearestOpening(w, p), side = w.balance.kingdom.trade.fence.opening / 2 + reach;
  return near.at(Math.sqrt(Math.max(0, out * out - side * side)), near.side < 0 ? -side : side);
}

/** Where men at `from`, a body of `reach` round their middle, go next on their way to `to`, so that they walk round the yard and not through it: `to` itself, or a corner to go by first. */
export function roundYard(yard: MerchantYard, from: Point, to: Point, reach: number): Point {
  if (!crossesYard(yard, from, to)) return to;
  const { sides } = yardGround(yard), room = reach + 1;
  // Each corner, moved out from both the sides that meet there.
  const corners = sides.map(({ from: corner, out }, i) => {
    const before = sides[(i + sides.length - 1) % sides.length].out, by = room / (1 + before.x * out.x + before.z * out.z);
    return { x: corner.x + (before.x + out.x) * by, z: corner.z + (before.z + out.z) * by };
  });
  let best = to, least = Infinity;
  for (const turn of [1, -1]) corners.forEach((first, start) => {
    if (crossesYard(yard, from, first)) return;
    let length = distance(from, first), at = first;
    for (let i = 0; i < corners.length; i++) {
      if (!crossesYard(yard, at, to)) { if (length + distance(at, to) < least) { least = length + distance(at, to); best = first; } return; }
      const next = corners[(start + turn * (i + 1) + corners.length * 2) % corners.length];
      length += distance(at, next); at = next;
    }
  });
  return best;
}
