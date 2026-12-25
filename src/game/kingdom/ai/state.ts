import type { Point, World } from '../../core';

/**
 * What the computer player of a Kingdom seat keeps between its thinks. It is part of the World (`World.kingdomAi`), so that a replay
 * reproduces it, and is never sent to a client. Everything else it reads from the World anew at each think, so it goes on from
 * whatever stands when it takes over a seat.
 */
export interface Price { gold: number; wood: number; ore: number }
export const FREE: Price = { gold: 0, wood: 0, ore: 0 };

export interface RingLine { from: Point; to: Point }
export interface RingGate extends Point { yaw: number; noTower?: true; failed?: number }
export interface Ring {
  center: Point;
  radius: number;
  gates: RingGate[];
  /** The stretches of wall wanted between the gates, rock and water. */
  lines: RingLine[];
  /** Why the ring is not whole, when it is not: what a player would be told. */
  reason?: string;
  /** Why it is not closed yet. */
  waiting?: string;
  /** A Gate of it has been placed. */
  begun?: true;
  /** Set once every line stands and the ways out have been looked at. */
  checked?: true;
}
/** A way that is kept clear of buildings, and through which the ring gets a Gate. */
export interface Lane { id: string; points: Point[] }

export interface KingdomAiState {
  /** World time of the next think. */
  next: number;
  /** No new step of the list before this time (the difficulty's delay). */
  gapUntil: number;
  /** Steps of the list put off, by index, until this time. */
  deferred: Record<number, number>;
  /** Where the search for a site goes on, by what is searched for, and how often it has run out. */
  cursor: Record<string, number>;
  exhausted: Record<string, number>;
  /** Sites found at one think and built on at a later one, so that no think both searches and builds. */
  found: Record<string, { point: Point; yaw: number }>;
  /** What the step waited for costs: training leaves it alone. */
  saving: Price;
  /** Where the lanes were worked out from, and the lanes. */
  anchor?: Point;
  lanes: Lane[];
  ring?: Ring;
  /** Since when each Cart has found no way, and sites where a building shut one in: nothing is put there again. */
  jam: Record<number, number>;
  bad: { x: number; z: number; yaw: number }[];
  /** How often a builder has been sent to this unfinished building. */
  sent: Record<number, number>;
  /** Builders sent to look at ground out of sight before they build there (`Unit.plan`), by id. */
  looking: Record<number, { building: string; kind: string; point: Point; yaw: number }>;
  /** The step last worked on, and why it is waiting: for reports and tests. */
  step?: number;
  waiting?: string;
  /** An action of its own refused, how often in a row, and the longest such row. */
  refused?: { key: string; count: number };
  worstRefused: number;
}

export function kingdomAiState(w: World, seat: number): KingdomAiState {
  const states = w.kingdomAi ??= {};
  return states[seat] ??= {
    // The seats think on different ticks.
    next: w.time + seat * 0.35, gapUntil: 0, deferred: {}, cursor: {}, exhausted: {}, found: {}, saving: { ...FREE }, lanes: [], sent: {}, looking: {}, jam: {}, bad: [], worstRefused: 0,
  };
}
