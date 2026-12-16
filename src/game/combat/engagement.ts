import type { Regiment } from '../core';

/**
 * Engagement (#140, ADR 0007). A Regiment is engaged from first contact until no enemy has been within ENGAGEMENT_RANGE
 * of any of its soldiers for ENGAGEMENT_LINGER seconds. While engaged its soldiers fight on their own: they ignore the
 * doctrine's aggro and leash, a melee soldier without an enemy in reach leaves its place and goes to the nearest enemy it can
 * reach, and a ranged soldier closes to range. Plain numbers here, not Balance data: the rule is a rule, not a stat.
 */
export const ENGAGEMENT_RANGE = 25;
export const ENGAGEMENT_LINGER = 3;
/** Seconds after first contact during which every rank of a charging wedge strikes with the charge bonus. */
export const CHARGE_WINDOW = 4;

export const isEngaged = (regiment: Pick<Regiment, 'engagedUntil'> | undefined, time: number) => regiment?.engagedUntil !== undefined && time < regiment.engagedUntil;
export const inChargeWindow = (regiment: Pick<Regiment, 'engagedSince' | 'engagedUntil'> | undefined, time: number) =>
  isEngaged(regiment, time) && regiment!.engagedSince !== undefined && time - regiment!.engagedSince <= CHARGE_WINDOW;

/** Starts, keeps or lets lapse a Regiment's engagement from what its soldiers see this tick. */
export function updateEngagement(regiment: Regiment, time: number, contact: boolean, near: boolean) {
  if (!isEngaged(regiment, time)) {
    if (!contact) return;
    regiment.engagedSince = time;
    regiment.engagedUntil = time + ENGAGEMENT_LINGER;
  } else if (near) regiment.engagedUntil = time + ENGAGEMENT_LINGER;
}
