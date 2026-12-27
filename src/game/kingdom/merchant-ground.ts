import { distance, type Point, type World } from '../core';
import { fenceOpenings, fenceToward } from '../maps';

/** The merchant's safe area in Kingdom (ADR 0016, #240): its fence is part of the level, its openings are where the Map says, else toward the starts. */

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

/** For troops who would stop at `p`, a body of `reach` round it: outside the fence, beside the opening and not in it. A point clear of it all is returned as it is. */
export function outsideMerchant(w: World, p: Point, reach: number): Point {
  const { merchant } = w.map, out = merchant.radius + reach + 1;
  if (distance(p, merchant) >= out) return p;
  const near = nearestOpening(w, p), side = w.balance.kingdom.trade.fence.opening / 2 + reach;
  return near.at(Math.sqrt(Math.max(0, out * out - side * side)), near.side < 0 ? -side : side);
}
