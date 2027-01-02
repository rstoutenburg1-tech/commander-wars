import assert from 'node:assert/strict';
import test from 'node:test';
import { observeAiActions } from '../src/game/ai';
import { createWorld, defaultSettings, distance, home, placeUnit, spawn, step, type GameAction, type Point, type Unit, type World } from '../src/game/core';
import type { Kind } from '../src/game/units';

// Kingdom mode (#270): the computer player's hero calls its army with Summon. Small scenes: seat 0 is the computer, the others stand idle.

const FOE = 1;
const MELEE = 5, RANGED = 6, SIEGE = 7;

function scene(first = Infinity): World {
  const settings = defaultSettings();
  settings.mode = 'kingdom';
  settings.slots.forEach((slot, seat) => { slot.controller = seat === 0 ? 'ai' : 'human'; });
  const w = createWorld(settings), ai = w.balance.kingdom.ai as unknown as { order: unknown[]; difficulty: Record<string, { attack: Record<string, number>; raid: Record<string, number> }> };
  ai.order = [];
  const eats = w.balance.kingdom.food.eats as Record<string, number>;
  for (const kind of Object.keys(eats)) eats[kind] = 0;
  Object.assign(ai.difficulty.normal.attack, { first, size: 10, guard: 0, rest: 20 });
  ai.difficulty.normal.raid.from = Infinity;
  for (const seat of [0, FOE]) Object.assign(w.players[seat], { gold: 0, wood: 0, ore: 0, tier: 2 });
  return w;
}
function men(w: World, team: number, kind: Kind, count: number, at: Point, regiment = 0): Unit[] {
  return Array.from({ length: count }, (_, i) => {
    const u = spawn(w, team, kind, { x: at.x + (i % 5) * 2.2 - 4.4, z: at.z + Math.floor(i / 5) * 2.2 }, regiment);
    placeUnit(w, u, u); u.goal = { x: u.x, z: u.z };
    return u;
  });
}
const put = (w: World, u: Unit, at: Point) => { placeUnit(w, u, at); u.goal = { x: u.x, z: u.z }; };
const heroOf = (w: World) => w.units.find(u => u.team === 0 && u.kind === 'hero')!;
const keepOf = (w: World, team: number) => w.units.find(u => u.team === team && u.kind === 'base')!;
const war = (w: World) => w.kingdomAi![0].war;
const middle = (units: readonly Point[]) => ({ x: units.reduce((s, u) => s + u.x, 0) / units.length, z: units.reduce((s, u) => s + u.z, 0) / units.length });
/** A point this far from `from` on the way to `to`. */
const toward = (from: Point, to: Point, metres: number): Point => { const gap = distance(from, to); return { x: from.x + (to.x - from.x) / gap * metres, z: from.z + (to.z - from.z) / gap * metres }; };

/** The Regiments summoned while `body` runs; every Summon must have been accepted. */
function summons(body: () => void): number[] {
  const called: number[] = [];
  const stop = observeAiActions((seat, action: GameAction, accepted) => { if (seat === 0 && action.type === 'summon') { assert.ok(accepted); called.push(action.regiment!); } });
  try { body(); } finally { stop(); }
  return called;
}
const run = (w: World, seconds: number) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) step(w, 0.05); };

/** The army of seat 0 is in this phase, out in the field, on the way to seat 1. */
function out(w: World, phase: 'fight' | 'return') {
  w.aiEnabled = true;
  run(w, 0.05);
  Object.assign(war(w), { phase, target: FOE, chosen: w.time, since: w.time, limit: w.time + 600, won: w.time, way: [home(w, FOE).base], leg: 0, start: 1, weak: 0 });
}

test('the army that gathers is called to the hero who is there before it', () => {
  const w = scene(1), at = home(w, 0).rally;
  men(w, 0, 'footman', 10, at); men(w, 0, 'archer', 6, { x: at.x, z: at.z + 6 }, 1);
  spawn(w, 0, 'hero', keepOf(w, FOE), -1);
  run(w, 0.05);
  w.units.splice(w.units.findIndex(u => u.team === 0 && u.kind === 'hero' && distance(u, keepOf(w, FOE)) < 5), 1);
  for (let i = 0; i < 400 && w.kingdomAi?.[0]?.war.phase !== 'gather'; i++) step(w, 0.05);
  assert.equal(war(w).phase, 'gather');
  const hero = heroOf(w), place = war(w).way[0];
  const called = summons(() => { put(w, hero, place); run(w, 3); });
  assert.deepEqual([...called].sort(), [MELEE, RANGED], 'each army Regiment, once');
  assert.deepEqual(summons(() => run(w, 20)), [], 'not again for this gathering');
});

test('with the town attacked the hero there calls the army that is on its way back', () => {
  const w = scene(), at = home(w, 0).rally, keep = keepOf(w, 0), far = toward(keep, keepOf(w, FOE), 120);
  const army = [...men(w, 0, 'footman', 10, far, MELEE), ...men(w, 0, 'archer', 5, { x: far.x, z: far.z + 8 }, RANGED)];
  const rams = men(w, 0, 'ram', 1, { x: far.x + 10, z: far.z }, SIEGE);
  put(w, heroOf(w), at);
  out(w, 'return');
  const raiders = men(w, FOE, 'footman', 6, toward(keep, at, 14));
  for (const u of raiders) u.hp = u.maxHp = 5000;
  const called = summons(() => run(w, 4));
  assert.ok(called.includes(MELEE) && called.includes(RANGED), `${called}`);
  assert.ok(!called.includes(SIEGE), 'no engine is called');
  const before = distance(middle(army), keep);
  run(w, 15);
  assert.ok(distance(middle(army), keep) < before - 20, 'they come');
  assert.ok(rams.every(u => u.order !== 'advance' || !w.regiments.find(r => r.team === 0 && r.index === SIEGE)!.order?.summon));
});

/** The hero set upon in the field, the army's footmen and archers a way off. `keg`: one footman carries one. */
function setUpon(keg = false) {
  // Open ground on the way from seat 0's start to the merchant.
  const w = scene(), start = w.kingdom!.starts[0], place = toward(start, w.map.merchant, 100), back = toward(start, w.map.merchant, 55);
  put(w, heroOf(w), place);
  out(w, 'fight');
  // After the first think, which would have sent men without a task back to their home Regiments.
  const foot = men(w, 0, 'footman', 10, back, MELEE), archers = men(w, 0, 'archer', 6, { x: back.x, z: back.z + 8 }, RANGED);
  if (keg) foot[0].keg = 'carried';
  men(w, FOE, 'footman', 8, { x: place.x + 5, z: place.z });
  return { w, place, foot, archers };
}

test('a hero set upon in the field calls the men in reach, and they come to him', () => {
  const { w, place, foot } = setUpon();
  const called = summons(() => run(w, 4));
  assert.deepEqual([...called].sort(), [MELEE, RANGED]);
  run(w, 10);
  assert.ok(distance(middle(foot.filter(u => u.hp > 0)), place) < 22, `${distance(middle(foot), place)}`);
});

test('a Regiment with a Powder keg is not called', () => {
  const { w } = setUpon(true);
  assert.deepEqual(summons(() => run(w, 4)), [RANGED]);
});
