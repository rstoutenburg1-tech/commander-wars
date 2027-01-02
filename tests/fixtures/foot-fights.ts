import assert from 'node:assert/strict';
import { bodyFits, commandRegiment, createWorld, defaultSettings, spawn, step, type Unit, type World } from '../../src/game/core';
import { hasUnitFlag, makeElite, statsFor, type Kind } from '../../src/game/units';
import { lit } from './lit';
import { startPlaces, type Start } from './places';

/** Kingdom fights of one Regiment against another on open ground, at equal training price (ADR 0018). */

/** Gold + wood + ore each side spends: a whole number of every troop costing 50, 60, 80, 100 or 120. */
export const PURSE = 1200;
export const priceOf = (w: World, kind: Kind) => {
  const { gold, wood, ore } = w.balance.kingdom.training[kind as 'footman'].cost;
  return gold + wood + ore;
};

/** `elite`: his men are a level 3 building's (ADR 0018). */
export interface Side { kind: Kind; count: number; elite?: boolean }
/** Twelve set-ups: two ways of standing, three distances with a step to the side, and each side at each end. */
export interface SetUp { start: Start; gap: number; aside: number; swapped: boolean }
export const SET_UPS: readonly SetUp[] = (['broad', 'close'] as const).flatMap(start =>
  [{ gap: 24, aside: 0 }, { gap: 32, aside: 3 }, { gap: 40, aside: -5 }].flatMap(place => [false, true].map(swapped => ({ start, ...place, swapped }))));

const CENTRE = { x: 0, z: 30 };

/** A Kingdom World with nothing but the Keeps and Gates of the match, playing with the registered Balance `balance`. */
export function field(balance = 'default'): World {
  const w = lit(createWorld({ ...defaultSettings(), mode: 'kingdom', balance }));
  for (const p of w.players) p.controller = 'human';
  w.units = w.units.filter(u => u.kind === 'base' || u.kind === 'gate');
  return w;
}
/** `count` men of `kind` for `team` in Regiment 0, their front at `at`, looking along `facing`. */
export function formation(w: World, team: number, { kind, count, elite }: Side, start: Start, at: { x: number; z: number }, facing: number): Unit[] {
  return startPlaces(start, count, facing).map(place => {
    const point = { x: at.x + place.x, z: at.z + place.z };
    assert.ok(bodyFits(point, statsFor(w, kind).radius, w.map, w.structures, w.units), `${kind} has no room at ${point.x}, ${point.z}`);
    const unit = spawn(w, team, kind, point, 0);
    if (elite) makeElite(w, unit);
    return Object.assign(unit, { ...point, facing, goal: { ...point } });
  });
}
/** Riders charge: the order a player gives them. */
export const chargeIfMounted = (w: World, team: number, kind: Kind) => {
  if (hasUnitFlag(kind, 'cavalry')) w.regiments.find(r => r.team === team && r.index === 0)!.engagement = 'charge';
};

export type Winner = 'first' | 'second' | 'neither';
/** Fights until one side is gone, or for `seconds`. */
export function fightOut(w: World, first: readonly Unit[], second: readonly Unit[], seconds = 150): Winner {
  const left = (side: readonly Unit[]) => side.some(u => u.hp > 0);
  while (left(first) && left(second) && w.time < seconds) step(w, 0.05);
  return left(first) && !left(second) ? 'first' : left(second) && !left(first) ? 'second' : 'neither';
}

/** Which of the two sides are elite; neither when absent. */
export type Elites = readonly [boolean, boolean];

/** Both sides spend the purse and advance on each other. */
export function duel(first: Kind, second: Kind, setUp: SetUp, elites?: Elites, balance?: string): Winner {
  const w = field(balance), count = (kind: Kind) => Math.floor(PURSE / priceOf(w, kind));
  const end = setUp.swapped ? -1 : 1;
  const at = [-1, 1].map(side => ({ x: CENTRE.x + side * end * setUp.aside / 2, z: CENTRE.z + side * end * setUp.gap / 2 }));
  const sides = [first, second].map((kind, team) => formation(w, team, { kind, count: count(kind), elite: elites?.[team] }, setUp.start, at[team], at[team].z < CENTRE.z ? 0 : Math.PI));
  [first, second].forEach((kind, team) => {
    chargeIfMounted(w, team, kind);
    commandRegiment(w, team, 0, 'advance', at[1 - team]);
  });
  return fightOut(w, sides[0], sides[1]);
}

/** Wins of each over the twelve set-ups. */
export function record(first: Kind, second: Kind, setUps: readonly SetUp[] = SET_UPS, elites?: Elites, balance?: string): { first: number; second: number; neither: number } {
  const out = { first: 0, second: 0, neither: 0 };
  for (const setUp of setUps) out[duel(first, second, setUp, elites, balance)]++;
  return out;
}

/**
 * Footmen or swordsmen who hold, looking north, and as much silver in horsemen (knights unless `rider` says) who charge them:
 * the side they come from is `bearing`, 0 the front, a right angle a flank, a half turn the rear.
 */
export function chargeOnto(held: Kind, bearing: number, setUp: SetUp, rider: Kind = 'knight', elites?: Elites, balance?: string): Winner {
  const w = field(balance), count = (kind: Kind) => Math.floor(PURSE / priceOf(w, kind)), end = setUp.swapped ? -1 : 1;
  const foot = formation(w, 0, { kind: held, count: count(held), elite: elites?.[0] }, setUp.start, CENTRE, 0);
  commandRegiment(w, 0, 0, 'advance', CENTRE);
  const toward = bearing * end, far = setUp.gap / 2 + 4, depth = -3;
  const at = { x: CENTRE.x + Math.sin(toward) * far + Math.cos(toward) * setUp.aside / 2, z: CENTRE.z + depth + Math.cos(toward) * far - Math.sin(toward) * setUp.aside / 2 };
  const riders = formation(w, 1, { kind: rider, count: count(rider), elite: elites?.[1] }, setUp.start, at, toward + Math.PI);
  chargeIfMounted(w, 1, rider);
  commandRegiment(w, 1, 0, 'advance', { x: CENTRE.x, z: CENTRE.z + depth });
  return fightOut(w, foot, riders);
}
export function chargeRecord(held: Kind, bearing: number, rider: Kind = 'knight', elites?: Elites, balance?: string) {
  const out = { first: 0, second: 0, neither: 0 };
  for (const setUp of SET_UPS) out[chargeOnto(held, bearing, setUp, rider, elites, balance)]++;
  return out;
}
