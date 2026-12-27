import type { Point } from '../core';
import type { MapDefinition } from './maps';
import type { Obstacle, ObstacleFile } from './obstacles';

/**
 * The fence on the rim of the merchant's safe area in a Kingdom match (ADR 0016, #240). It is part of the level: the Unreal build
 * writes its pieces into the Map's obstacles file and draws them at the same places, by the rule written down in
 * docs/trading-post-fence.md. This is that rule in code: tests build the fence with it, and the ways through the openings
 * (kingdom/merchant-ground.ts) read `fenceOpenings`.
 */
export const FENCE_PREFIX = 'merchant-fence-';
/** The merchant's own building in an obstacles file. It stands by `map.merchant`, and in Kingdom at `kingdomMerchant` when the Map has one. */
export const TRADING_POST_ID = 'trading-post';

/** In metres: the width of an opening and the most a piece is long and thick (Balance `kingdom.trade.fence`). */
export interface FenceRules { opening: number; piece: number; thickness: number }

const TURN = 2 * Math.PI;
/** What the openings of a Map's fence lie toward: the points it gives for them (`kingdomFenceOpenings`), else every start, taken or not. */
export const fenceToward = (map: Pick<MapDefinition, 'kingdomFenceOpenings'>, starts: readonly Point[]): readonly Point[] => map.kingdomFenceOpenings ?? starts;
/** The bearing of each opening from the middle of the safe area, atan2(z, x) in 0 to 2 pi and in rising order: straight toward each point of `fenceToward`. */
export const fenceOpenings = (merchant: Point, toward: readonly Point[]): number[] =>
  toward.map(point => (Math.atan2(point.z - merchant.z, point.x - merchant.x) + TURN) % TURN).sort((a, b) => a - b);

/** The pieces between the openings, each a box whose middle line is a chord of the rim. An opening is `opening` metres from end to end. */
export function merchantFence(merchant: Point & { radius: number }, toward: readonly Point[], rules: FenceRules): Obstacle[] {
  const { x, z, radius } = merchant, openings = fenceOpenings(merchant, toward), half = Math.asin(rules.opening / 2 / radius), pieces: Obstacle[] = [];
  openings.forEach((bearing, arc) => {
    const next = arc + 1 < openings.length ? openings[arc + 1] : openings[0] + TURN;
    const from = bearing + half, length = next - half - from;
    // Two points in nearly the same direction share one opening.
    if (length <= 0) return;
    const count = Math.ceil(length * radius / rules.piece - 1e-9), step = length / count;
    for (let i = 0; i < count; i++) {
      const at = from + (i + 0.5) * step, out = radius * Math.cos(step / 2);
      pieces.push({ id: `${FENCE_PREFIX}${arc}-${i}`, shape: 'box', x: x + Math.cos(at) * out, z: z + Math.sin(at) * out, hx: radius * Math.sin(step / 2), hz: rules.thickness / 2, yaw: (at + Math.PI / 2) % TURN });
    }
  });
  return pieces;
}

/** The obstacles of a classic match: a Map's file without the fence, which marks the safe area of Kingdom. */
export const classicObstacles = (file: ObstacleFile | undefined): ObstacleFile | undefined =>
  file?.obstacles.some(obstacle => obstacle.id.startsWith(FENCE_PREFIX)) ? { ...file, obstacles: file.obstacles.filter(obstacle => !obstacle.id.startsWith(FENCE_PREFIX)) } : file;
