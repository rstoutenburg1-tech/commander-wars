import assert from 'node:assert/strict';
import test from 'node:test';
import { command, commandRegiment, distance, spawn, step, type Unit } from '../src/game/core';
import { statsFor } from '../src/game/units';
import { engagementWorld, inReach, nearestEnemy } from './fixtures/engagement-scenario';
import type { Start } from './fixtures/places';

// ADR 0015: the hero always gets through his own troops. He walks at his own speed, between and through them, takes his place at an enemy ahead of any soldier, and they are pushed off him where he stops.

const DT = 0.05;
const centre = (men: readonly Unit[]) => ({ x: men.reduce((s, u) => s + u.x, 0) / men.length, z: men.reduce((s, u) => s + u.z, 0) / men.length });

/** The hero stands 8 m behind `count` of his own footmen who advance on 36 enemies 45 m off (`alone`: with nobody of his own on the field). */
function assault(start: Start, count: number, how: 'alone' | 'behind' | 'together') {
  const { world: w, sides: [mine, theirs] } = engagementWorld(start, 'footman', 36, 45), men = mine.slice(0, count), from = centre(men), enemy = centre(theirs);
  for (const u of how === 'alone' ? mine : mine.slice(count)) u.hp = 0;
  const hero = spawn(w, 0, 'hero', { x: from.x, z: from.z - Math.sign(enemy.z - from.z) * 8 });
  if (how !== 'alone') commandRegiment(w, 0, 0, 'advance', enemy);
  for (let i = 0; i < 20; i++) step(w, DT);
  command(w, new Set(how === 'together' ? [hero.id, ...men.map(u => u.id)] : [hero.id]), 'advance', enemy);
  let reached: number | undefined, near = 0, striking = 0, slow = 0, overlap = 0, stood = 0;
  for (let i = 1; i <= 45 / DT && hero.hp > 0; i++) {
    const before = { x: hero.x, z: hero.z };
    step(w, DT);
    const foe = nearestEnemy(w, hero);
    if (reached === undefined && foe && distance(hero, foe) > 3 && distance(hero, before) < 0.95 * hero.speed * DT) slow++;
    if (inReach(w, hero)) reached ??= i * DT;
    if (foe && distance(hero, foe) <= 25 && !w.regiments.find(r => r.team === 1 && r.index === 0)!.routing) { near++; if (inReach(w, hero)) striking++; }
    // Where he has stood for a second nobody of his own stands in him.
    stood = distance(hero, before) < 0.02 ? stood + DT : 0;
    if (stood >= 1) for (const u of w.units) if (u.team === 0 && u.id !== hero.id && u.hp > 0 && u.kind === 'footman') overlap = Math.max(overlap, 1 - distance(u, hero) / (statsFor(w, 'hero').radius + statsFor(w, u.kind).radius));
  }
  return { reached: reached ?? Infinity, share: striking / Math.max(1, near), slow, overlap };
}

for (const start of ['broad', 'close'] as const) for (const count of [16, 36]) for (const how of ['behind', 'together'] as const) {
  test(`${start}: a hero ${how === 'behind' ? 'behind' : 'ordered together with'} ${count} own footmen reaches the enemy as fast as on open ground and stays in reach`, t => {
    const open = assault(start, count, 'alone'), run = assault(start, count, how);
    t.diagnostic(`in reach after ${run.reached.toFixed(1)} s (open ground ${open.reached.toFixed(1)} s), ${(run.share * 100).toFixed(0)}% of the time`);
    assert.ok(run.reached <= 1.5 * open.reached, `${run.reached.toFixed(1)} s against ${open.reached.toFixed(1)} s`);
    assert.ok(run.share >= 0.6, `in reach ${(run.share * 100).toFixed(0)}% of the time`);
    assert.ok(run.slow <= 5, `slower than his own speed in ${run.slow} steps`);
    assert.ok(run.overlap <= 0.15, `a soldier stands in him by ${(run.overlap * 100).toFixed(0)}%`);
  });
}

test('the hero comes to a stop among his own men and they make room for him; solid ground holds him as it holds all', () => {
  const { world: w, sides: [mine, theirs] } = engagementWorld('close', 'footman', 30, 80), hero = spawn(w, 0, 'hero', { x: centre(mine).x, z: centre(mine).z - 12 });
  for (const u of theirs) u.hp = 0;
  commandRegiment(w, 0, 0, 'hold');
  for (let i = 0; i < 20; i++) step(w, DT);
  const to = centre(mine);
  command(w, new Set([hero.id]), 'move', to);
  for (let i = 0; i < 8 / DT; i++) step(w, DT);
  assert.ok(distance(hero, to) < 1, 'he stands where he was sent');
  for (const u of mine) assert.ok(distance(u, hero) >= 0.9 * (statsFor(w, 'hero').radius + statsFor(w, 'footman').radius), `soldier ${u.id} stands in the hero`);
});
