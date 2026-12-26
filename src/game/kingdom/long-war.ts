import type { World } from '../core';
import { isTroopDefinition } from '../units';
import { announce } from './notice';

/**
 * A long war (ADR 0016): from Balance `kingdom.longWar.from` on, the training of troops takes gradually longer for every seat, up to
 * `most` times as long at `full`, and every building takes gradually more damage, up to `wear` times as much, so that a match between
 * equals comes to an end. Prices and builders stay as they are.
 */

export const LONG_WAR_NOTICE = 'This war is a long one: from now on troops take longer and longer to train, and buildings, walls too, are easier and easier to break.';

/** How far the long war has gone, from 0 at `from` to 1 at `full`. */
export function longWarShare(w: World): number { const { from, full } = w.balance.kingdom.longWar; return Math.min(1, Math.max(0, (w.time - from) / Math.max(1, full - from))); }
/** How many times more damage than in Balance a building takes now. */
export const buildingWear = (w: World): number => 1 + (w.balance.kingdom.longWar.wear - 1) * longWarShare(w);
/** How many times longer than in Balance this kind takes to train now. */
export const trainingPace = (w: World, kind: string): number => isTroopDefinition(kind) ? w.trainingPace ?? 1 : 1;
/** The seconds a recruit of this kind takes who is begun now. */
export const trainingTime = (w: World, kind: string): number =>
  Math.round(w.balance.kingdom.training[kind as 'footman'].time * trainingPace(w, kind) * 10) / 10;

/**
 * The pace goes up by tenths. A recruit in work has what is left of him stretched, not what is done: `done` and `total` stay true
 * seconds, and only `total` grows.
 */
export function stepLongWar(w: World) {
  const { from, most } = w.balance.kingdom.longWar;
  if (w.time < from || most <= 1) return;
  if (w.trainingPace === undefined) { w.trainingPace = 1; announce(w, LONG_WAR_NOTICE); }
  const pace = 1 + Math.floor((most - 1) * longWarShare(w) * 10 + 1e-6) / 10;
  if (pace === w.trainingPace) return;
  const slower = pace / w.trainingPace;
  w.trainingPace = pace;
  for (const u of w.units) if (u.training && u.queue && isTroopDefinition(u.queue[0])) u.training.total = u.training.done + (u.training.total - u.training.done) * slower;
}
