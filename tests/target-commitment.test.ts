import assert from 'node:assert/strict';
import test from 'node:test';
import { isEngaged, isRouting, ringZeroCapacity } from '../src/game/combat';
import { commandRegiment, distance, spawn, step, type Unit } from '../src/game/core';
import { statsFor } from '../src/game/units';
import { engagementWorld, inReach, nearestEnemy } from './fixtures/engagement-scenario';
import type { Start } from './fixtures/places';
import { canReachPlace } from './fixtures/reachable-places';

// A soldier picks an enemy near it, commits to it, walks up and fights it (the Scouring rule). 36 footmen against 20 and
// against 36, the first 25 s after first contact, or until a side breaks: a rout is a chase, not this fight.

const DT = 0.05;
/** Side 0's blows and the enemy's losses in the same 25 s, measured on the rules before the commitment (commit 56e721d), from a line and a wedge. A fight that ends sooner is held to the same rate. */
const BEFORE = {
  'broad 20': { blows: 273, losses: 4 }, 'broad 36': { blows: 325, losses: 6 },
  'loose 20': { blows: 263, losses: 7 }, 'loose 36': { blows: 286, losses: 5 },
  // The close start was a shield wall, whose cover made for longer lives and more blows; without it (ADR 0015) it is held to the line's numbers.
  'close 20': { blows: 273, losses: 4 }, 'close 36': { blows: 325, losses: 6 },
} as const;
/** The block has closed up this long after first contact: until then the rear of a deep block is still walking in. */
const CLOSED_UP = 10;

function fight(start: Start, enemies: number) {
  const { world, sides } = engagementWorld(start, 'footman', 36, 50);
  for (const unit of sides[1].slice(enemies)) unit.hp = 0;
  let contact: number | undefined, blows = 0, samples = 0, far = 0, waitSamples = 0, waiting = 0;
  const last = new Map<number, { x: number; z: number }>();
  const men = new Map<number, { target?: number; x: number; z: number; heading?: number; changes: number; reversals: number }>();
  const timers = new Map<number, number>(), trace: string[] = [];
  for (let tick = 0; tick < 50 / DT; tick++) {
    step(world, DT);
    trace.push(world.units.map(u => `${u.id}:${u.x},${u.z},${u.hp},${u.autoTarget}`).join(';'));
    const mine = sides[0].filter(u => u.hp > 0), theirs = sides[1].filter(u => u.hp > 0);
    if (contact === undefined && mine.some(u => inReach(world, u))) contact = world.time;
    const stood = mine.filter(u => {
      const was = last.get(u.id);
      last.set(u.id, { x: u.x, z: u.z });
      return was && Math.hypot(u.x - was.x, u.z - was.z) / DT < 0.4 && !inReach(world, u);
    });
    if (contact !== undefined && world.time - contact >= 3 && world.time - contact <= 15 && theirs.length && tick % 10 === 0) {
      waitSamples += mine.length;
      waiting += canReachPlace(world, stood).size;
    }
    if (contact === undefined) continue;
    if (world.time - contact > 25 || world.regiments.some(entry => entry.index === 0 && entry.team < 2 && isRouting(entry))) break;
    for (const unit of mine) {
      if (unit.attackTimer > (timers.get(unit.id) ?? 0) + 1e-6) blows++;
      timers.set(unit.id, unit.attackTimer);
      let man = men.get(unit.id);
      if (!man) men.set(unit.id, man = { target: unit.autoTarget, x: unit.x, z: unit.z, changes: 0, reversals: 0 });
      else {
        if (man.target !== undefined && unit.autoTarget !== man.target) man.changes++;
        const dx = unit.x - man.x, dz = unit.z - man.z;
        if (Math.hypot(dx, dz) > 0.05) {
          const heading = Math.atan2(dx, dz);
          if (man.heading !== undefined && Math.cos(heading - man.heading) < 0) man.reversals++;
          man.heading = heading;
        }
        Object.assign(man, { target: unit.autoTarget, x: unit.x, z: unit.z });
      }
      if (theirs.length && world.time - contact >= CLOSED_UP) {
        samples++;
        if (!inReach(world, unit) && distance(unit, nearestEnemy(world, unit)!) > 10) far++;
      }
    }
  }
  assert.ok(contact !== undefined, 'the two sides never met');
  const lasted = Math.min(1, (world.time - contact) / 25);
  const mean = (of: 'changes' | 'reversals') => [...men.values()].reduce((sum, man) => sum + man[of], 0) / men.size;
  return { lasted, waiting: waitSamples ? waiting / waitSamples : 0, changes: mean('changes'), reversals: mean('reversals'), far: samples ? far / samples : 0, blows, losses: enemies - sides[1].filter(u => u.hp > 0).length, trace };
}

const runs = new Map<string, ReturnType<typeof fight>>();
const result = (start: Start, enemies: number) => {
  const key = `${start} ${enemies}`;
  let run = runs.get(key);
  if (!run) runs.set(key, run = fight(start, enemies));
  return run;
};

const CASES = (['broad', 'loose', 'close'] as const).flatMap(start => ([20, 36] as const).map(enemies => ({ start, enemies, key: `${start} ${enemies}` as keyof typeof BEFORE })));
const total = <T>(of: (item: T) => number, items: readonly T[]) => items.reduce((sum, item) => sum + of(item), 0);

test('over the six cases, no fewer blows struck and enemy losses than before the commitment', () => {
  const blows = total(c => result(c.start, c.enemies).blows, CASES), losses = total(c => result(c.start, c.enemies).losses, CASES);
  const before = (of: 'blows' | 'losses') => total(c => BEFORE[c.key][of] * result(c.start, c.enemies).lasted, CASES);
  assert.ok(blows >= before('blows'), `${blows} blows against ${before('blows').toFixed(0)}`);
  assert.ok(losses >= before('losses'), `${losses} enemy losses against ${before('losses').toFixed(1)}`);
});

for (const start of ['broad', 'loose', 'close'] as const) for (const enemies of [20, 36] as const) {
  const name = `${start} 36 v ${enemies}`, key = `${start} ${enemies}` as keyof typeof BEFORE;
  test(`${name}: at most 8 target changes per man, and at most 5% of soldier time over 10 m from every enemy once closed up`, () => {
    const run = result(start, enemies);
    assert.ok(run.changes <= 8, `${run.changes.toFixed(1)} target changes per man`);
    assert.ok(run.far <= 0.05, `${(run.far * 100).toFixed(1)}% over 10 m from every enemy`);
  });
  test(`${name}: at most 6 direction reversals per man`, () => {
    const run = result(start, enemies);
    assert.ok(run.reversals <= 6, `${run.reversals.toFixed(1)} reversals per man`);
  });
  test(`${name}: at least 90% of the blows struck before the commitment`, () => {
    const run = result(start, enemies), before = BEFORE[key];
    assert.ok(run.blows >= before.blows * run.lasted * 0.9, `blows ${run.blows} (before ${(before.blows * run.lasted).toFixed(0)} in the same time)`);
  });
  if (start !== 'loose') test(`${name}: 3 to 15 s after contact at most 20% of soldier time is spent standing while a free place could be walked to`, () => {
    const run = result(start, enemies);
    assert.ok(run.waiting <= 0.2, `${(run.waiting * 100).toFixed(1)}%`);
  });
  test(`${name}: two identical runs agree tick for tick`, () => {
    assert.deepEqual(fight(start, enemies).trace, result(start, enemies).trace);
  });
}

// An ordered Attack on the boss surrounds it. Nobody can die: the boss does no harm and is healed every tick.
for (const start of ['broad', 'loose', 'close'] as const) {
  test(`${start}: 32 footmen ordered onto the boss fill its ring within 12 s of first contact and stay for 10 s`, () => {
    const { world, sides } = engagementWorld(start, 'footman', 32, 60);
    for (const unit of sides[1]) unit.hp = 0;
    const boss = world.units.find(u => u.kind === 'boss') ?? spawn(world, 4, 'boss', { x: world.map.boss.x, z: world.map.boss.z });
    const radius = statsFor(world, 'boss').radius, t = world.balance.tuning.combat;
    const places = ringZeroCapacity(radius, statsFor(world, 'footman').radius,
      { gap: t.slotGap, pitch: t.slotPitch, ringSpacing: t.slotRingSpacing, maxRings: t.slotMaxRings, structureArc: t.slotStructureArc });
    const needed = Math.min(12, places);
    commandRegiment(world, 0, 0, 'attack', boss, boss.id);
    const regiment = world.regiments.find(entry => entry.team === 0 && entry.index === 0)!;
    const reaching = (u: Unit) => u.hp > 0 && distance(u, boss) - radius <= u.range + 0.05;
    let contact: number | undefined, filled: number | undefined;
    for (let tick = 0; tick < 90 / DT; tick++) {
      boss.hp = boss.maxHp; boss.damage = 0; boss.meleeDamage = 0;
      for (const unit of sides[0]) unit.hp = unit.maxHp;
      step(world, DT);
      assert.equal(isEngaged(regiment, world.time), false, 'the boss does not make a Regiment Engaged');
      const count = sides[0].filter(reaching).length;
      if (contact === undefined && count) contact = world.time;
      if (contact === undefined) continue;
      if (filled === undefined && count >= needed) filled = world.time;
      if (filled === undefined) assert.ok(world.time - contact <= 12, `only ${count} of ${needed} in reach after 12 s`);
      else {
        assert.ok(count >= needed, `fell to ${count} of ${needed} in reach ${(world.time - filled).toFixed(1)} s after filling`);
        if (world.time - filled >= 10) return;
      }
    }
    assert.fail('the soldiers never reached the boss');
  });
}
