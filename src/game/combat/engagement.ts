import type { Regiment } from '../core';

/**
 * Engagement (#140, ADR 0007). A Regiment is engaged from first contact until no enemy has been within ENGAGEMENT_RANGE
 * of any of its soldiers for ENGAGEMENT_LINGER seconds. While engaged its soldiers fight on their own: they ignore the
 * doctrine's aggro and leash, a melee soldier without an enemy in reach leaves its place and goes to the nearest enemy it can
 * reach, and a ranged soldier closes to range. Plain numbers here, not Balance data: the rule is a rule, not a stat.
 */
export const ENGAGEMENT_RANGE = 25;
export const ENGAGEMENT_LINGER = 3;

export const isEngaged = (regiment: Pick<Regiment, 'engagedUntil'> | undefined, time: number) => regiment?.engagedUntil !== undefined && time < regiment.engagedUntil;

/**
 * Starts, keeps or lets lapse a Regiment's engagement from what its soldiers see this tick. True on the tick it ends, unless an order has been given since it began
 * (`engagedSince` is then gone): the men stay where the fight ended (`stayPut`).
 */
export function updateEngagement(regiment: Regiment, time: number, contact: boolean, near: boolean): boolean {
  if (isEngaged(regiment, time)) {
    if (near) regiment.engagedUntil = time + ENGAGEMENT_LINGER;
    return false;
  }
  const ended = regiment.engagedSince !== undefined;
  delete regiment.engagedSince;
  if (!contact) return ended;
  regiment.engagedSince = time;
  regiment.engagedUntil = time + ENGAGEMENT_LINGER;
  return false;
}
