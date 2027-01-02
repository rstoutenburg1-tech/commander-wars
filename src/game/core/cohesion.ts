import { clamp, distance } from './math';
import type { Point, Regiment, World } from './types';

/**
 * Every change of a Regiment's Cohesion goes through `changeCohesion` and names one of these causes (#177, ADR 0010).
 * The list is closed: a new drain needs a new cause here, and tests/cohesion-ledger.test.ts holds that nothing else writes it.
 */
export const COHESION_CAUSES = ['casualty', 'heroDeath', 'charge', 'flankHit', 'rearHit', 'bossSmash', 'recovery', 'ability', 'resupply', 'rout', 'rally'] as const;
export type CohesionCause = typeof COHESION_CAUSES[number];

/** Where a loss came from, for the debug ledger only: the source point and, when it applies, how far from the Regiment it was. */
export interface CohesionNote { from?: Point; distance?: number }

export interface CohesionEntry { time: number; cause: CohesionCause; before: number; after: number; delta: number; note?: CohesionNote }

/** The debug ledger: one list per Regiment, keyed `team:index`. Present on a World only after `enableCohesionLedger`. */
export type CohesionLedger = Map<string, CohesionEntry[]>;
export const ledgerKey = (r: Pick<Regiment, 'team' | 'index'>) => `${r.team}:${r.index}`;

/** Starts the per-Regiment ledger for this World (debug and test runs). A normal World has none and pays one `undefined` test per change. */
export function enableCohesionLedger(w: World): CohesionLedger { return w.cohesionLedger ??= new Map(); }

/**
 * The only function that writes `Regiment.cohesion`. `by` adds (clamped to 0..100), `to` sets (clamped). `note` is a function
 * so that a normal run, with no ledger, never builds it.
 *
 * Recovery happens every tick for every Regiment, so consecutive recovery entries are merged into one. A change of nothing is
 * not recorded, except a `rout` or `rally`, which mark the moment even when the number does not move.
 *
 * A Kingdom match has no Cohesion (ADR 0017): nothing changes it there, so every Regiment keeps the value it began with.
 */
export function changeCohesion(w: World, r: Regiment, cause: CohesionCause, change: { by: number } | { to: number }, note?: () => CohesionNote | undefined) {
  if (w.kingdom) return;
  const before = r.cohesion;
  r.cohesion = clamp('by' in change ? before + change.by : change.to, 0, 100);
  const ledger = w.cohesionLedger;
  if (!ledger) return;
  const after = r.cohesion;
  if (after === before && cause !== 'rout' && cause !== 'rally') return;
  const key = ledgerKey(r);
  let entries = ledger.get(key);
  if (!entries) ledger.set(key, entries = []);
  const last = entries[entries.length - 1];
  if (cause === 'recovery' && last?.cause === 'recovery') { last.after = after; last.delta = after - last.before; last.time = w.time; return; }
  entries.push({ time: w.time, cause, before, after, delta: after - before, note: note?.() });
}

/** Distance from a Regiment's anchor to a point, for ledger notes. */
export const noteFrom = (r: Regiment, from: Point): CohesionNote => ({ from: { x: from.x, z: from.z }, distance: distance(r.anchor, from) });
