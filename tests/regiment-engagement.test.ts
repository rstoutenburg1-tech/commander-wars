import assert from 'node:assert/strict';
import test from 'node:test';
import { isEngaged, ENGAGEMENT_LINGER } from '../src/game/combat';
import { commandRegiment, distance, spawn, step } from '../src/game/core';
import { inMerchantZone } from '../src/game/items';
import { Worker } from 'node:worker_threads';
import { engagementWorld, measureEngagement } from './fixtures/engagement-scenario';
import { jitter } from './fixtures/jitter';
import { watchAiFights, type FightReport } from './fixtures/ai-fights';

// #140: when Regiments meet, every soldier who can reach an enemy fights. 20 against 20 on open ground, one case per
// way they stand at the start. "Striking" is an enemy in weapon reach and a blow landed within the last cooldown.

// Knights have 5 s (4 s before #234): at 5 m/s instead of 6.5 the rear ranks take 1.3 times as long to come up.
const SHARE = 0.7;
/** Each case is judged by the mean of this many set-ups (fixtures/jitter.ts). */
const SETUPS = 5;
const peak = (windows: ReturnType<typeof measureEngagement>['windows'], team: number, within: number) => Math.max(0, ...windows.filter(window => window.second <= within).map(window => window.share[team]));

for (const [start, kind, within, gap] of [['broad', 'footman', 6, 40], ['close', 'footman', 6, 40], ['deep', 'footman', 6, 40], ['loose', 'knight', 5, 60]] as const) {
  test(`${start}: at least 70% of the living melee soldiers on each side strike within ${within} s of first contact, and nobody idles for 5 s`, t => {
    const shares: number[] = [], idles: number[] = [];
    for (let run = 0; run < SETUPS; run++) {
      const { world, sides } = engagementWorld(start, kind, 20, gap);
      jitter(sides, run);
      // Both sides alike: an AI player's Regiment engages from three leashes, a human's only what is near it (ADR 0014 amendment 4).
      for (const player of world.players) player.controller = 'ai';
      if (kind === 'knight') for (const regiment of world.regiments.filter(entry => entry.index === 0 && entry.team < 2)) regiment.engagement = 'charge';
      const { contact, windows, worstIdle } = measureEngagement(world, sides, 10);
      assert.ok(contact !== undefined, 'the regiments never met');
      shares.push(peak(windows, 0, within), peak(windows, 1, within)); idles.push(worstIdle.value);
    }
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    t.diagnostic(`best shares ${shares.map(share => (share * 100).toFixed(0)).join(', ')}%, longest idle ${idles.map(idle => idle.toFixed(1)).join(', ')} s`);
    assert.ok(mean(shares) >= SHARE, `best share in ${within} s was ${(mean(shares) * 100).toFixed(0)}% on average`);
    assert.ok(mean(idles) <= 5, `the longest idle was ${mean(idles).toFixed(1)} s on average`);
  });
}

test('charging knights strike with the charge bonus in every rank during the first seconds', () => {
  const { world, sides } = engagementWorld('loose', 'knight', 20, 60);
  for (const regiment of world.regiments.filter(entry => entry.index === 0 && entry.team < 2)) regiment.engagement = 'charge';
  const chargers = new Set<number>(), nearness = new Map(sides[0].map(unit => [unit.id, Math.abs(unit.z - world.units.find(other => other.team === 1)!.z)]));
  let contact: number | undefined;
  for (let tick = 0; tick < 20 * 60 && (contact === undefined || world.time - contact < 4); tick++) {
    step(world, 0.05);
    const regiment = world.regiments.find(entry => entry.team === 0 && entry.index === 0)!;
    if (contact === undefined && regiment.engagedSince !== undefined) contact = regiment.engagedSince;
    for (const effect of world.effects) if (effect.kind === 'charge' && effect.source !== undefined && sides[0].some(unit => unit.id === effect.source)) chargers.add(effect.source);
  }
  assert.ok(contact !== undefined, 'the riders never met');
  const rear = [...sides[0]].sort((a, b) => nearness.get(a.id)! - nearness.get(b.id)!).slice(6);
  assert.ok(rear.filter(unit => chargers.has(unit.id)).length >= rear.length * 0.6, `only ${rear.filter(unit => chargers.has(unit.id)).length} of ${rear.length} rear riders struck with the charge bonus`);
});

test('archers in range stay put and shoot, archers out of range close to range', () => {
  const { world, sides } = engagementWorld('broad', 'archer', 8, 70);
  const start = new Map(sides[0].map(unit => [unit.id, { x: unit.x, z: unit.z }]));
  let shots = 0;
  for (let tick = 0; tick < 20 * 30; tick++) {
    step(world, 0.05);
    for (const effect of world.effects) if (effect.kind === 'arrow' && effect.life === effect.duration) shots++;
  }
  assert.ok(shots > 0, 'no arrow was loosed');
  assert.ok(sides[0].some(unit => distance(unit, start.get(unit.id)!) > 5), 'out of range archers did not close');
});

test('the regiment stays engaged until no enemy has been within 25 m for 3 s, then no longer', () => {
  const { world, sides } = engagementWorld('broad', 'footman', 10, 20);
  const regiment = world.regiments.find(entry => entry.team === 0 && entry.index === 0)!;
  for (let tick = 0; tick < 20 * 20 && !isEngaged(regiment, world.time); tick++) step(world, 0.05);
  assert.ok(isEngaged(regiment, world.time), 'never engaged');
  for (const unit of sides[1]) unit.hp = 0;
  for (let tick = 0; tick < 20 * (ENGAGEMENT_LINGER - 1); tick++) step(world, 0.05);
  assert.ok(isEngaged(regiment, world.time), 'engagement ended before the linger time');
  for (let tick = 0; tick < 20 * 2; tick++) step(world, 0.05);
  assert.equal(isEngaged(regiment, world.time), false);
});

test('in the large-fights watch a soldier inside the merchant\'s circle is left out, and one outside it with an enemy is held to the limits (#225)', () => {
  // 4 footmen against 8, fighting beside the circle, and one more of the smaller side who neither moves nor strikes.
  const watch = (inside: boolean) => {
    const { world, sides } = engagementWorld('broad', 'footman', 8, 6);
    const { x, z, radius } = world.map.merchant;
    const across = (away: number) => ({ x: x - radius - away, z });
    for (const unit of sides.flat()) { const at = across(9); unit.x += at.x + 40; unit.z += at.z; unit.goal = { x: unit.x, z: unit.z }; unit.hp = unit.maxHp = 1e6; }
    for (const unit of sides[0].slice(4)) unit.hp = 0;
    for (const team of [0, 1]) commandRegiment(world, team, 0, 'advance', across(9));
    const idler = spawn(world, 0, 'footman', across(inside ? -1 : 1.5), 0);
    Object.assign(idler, { speed: 0, attackTimer: 1e9, hp: 1e6, maxHp: 1e6 });
    assert.equal(inMerchantZone(idler, world.map), inside);
    const [fight] = watchAiFights([0, 1, 2, 3], 1, 30, 0.05, world);
    assert.ok(fight, 'the fight was watched');
    return fight;
  };
  const outside = watch(false), within = watch(true);
  assert.ok(outside.worstIdle > 5, `outside the circle he idled ${outside.worstIdle.toFixed(1)} s`);
  assert.ok(within.worstIdle <= 5, `inside it ${within.worstIdle.toFixed(1)} s were counted`);
  assert.ok(Math.max(...within.shares) > Math.max(...outside.shares), `striking share ${within.shares} with him inside, ${outside.shares} with him outside`);
});

// The same rule in a seeded four-seat AI match. "Seeds" are alliance layouts, as in match-pacing: the rules are deterministic,
// so a layout fixes the match. A large fight is three or more engaged melee soldiers on each of two hostile sides within 25 m;
// the first three found in each layout are watched from the first blow. The share is that of the smaller side among the soldiers
// within 12 m of an enemy (a side that outnumbers the other cannot all reach it); soldiers on a Move or Retreat order are not counted.
const LAYOUTS: number[][] = [[0, 1, 2, 3], [0, 0, 1, 1], [0, 1, 1, 0]];
const fights = Promise.all(LAYOUTS.map(alliance => new Promise<{ alliance: number[]; fights: FightReport[] }>((resolve, reject) => {
  const worker = new Worker(new URL('./fixtures/ai-fights-worker.ts', import.meta.url), { workerData: { alliance, limitSeconds: 900 } });
  worker.once('message', resolve); worker.once('error', reject);
})));

// A siege (#212, owner decision 2026-12-19): soldiers whose nearest enemy is behind a shut Gate cannot reach it, so they are not counted, and a fight
// with fewer than 3 soldiers left on its smaller side is a siege across a shut Gate: its share is not scored and its soldiers are not held to the idle
// limit. Nothing else changed: the 50% floor, the 5 s limit for every other fight, STANDING_FIGHTS and the three layouts stand.
//
// A fight in which a Regiment of either side is ordered to Retreat or routs (#150) while it is measured is a pursuit, not a
// standing fight: one side runs and the other chases without landing blows, so its share is not scored (ai-fights.ts). Its
// idle limit still holds. So that the test cannot pass with nothing scored, at least STANDING_FIGHTS standing fights must be
// scored across the three layouts. Two, not three, from what the matches contain (joined with routing and siege engines, 2026-12-16):
// in 900 s the three layouts hold five large fights (0123 none; watching up to six a layout finds no more), and three of them are
// pursuits (0011 at 314 s, 0110 at 444 s and 474 s), leaving two standing fights (0011 at 416 s: 100%; 0110 at 281 s: 69%).
// Before routing (4f23dc3) the five were 0011 at 314 s: 100%, 0011 at 344 s: 100%, 0110 at 281 s: 69%, 0110 at 444 s: 36% (already a
// pursuit: the enemy Regiment is ordered to Retreat) and 0110 at 474 s: 100%.
// Measured on the code of #212 (2026-12-19), 900 s, three layouts: 0011 at 314 s (pursuit), 0011 at 346 s (pursuit), 0011 at 379 s (pursuit),
// 0110 at 281 s: 64%, 0110 at 428 s (siege: a shut Gate between the sides; a besieger waiting for a place idles 13.7 s), 0110 at 470 s: 100%.
// So two standing fights are scored (0110 at 281 s and 470 s); 0123 holds none.
const STANDING_FIGHTS = 2;

test('in a seeded four-seat AI match the large fights are fought: half of the smaller side strikes within 10 s of first blow and nobody idles for 5 s', async () => {
  const found = (await fights).flatMap(entry => entry.fights.map(fight => ({ ...fight, layout: entry.alliance.join('') })));
  assert.ok(found.length >= 1, 'no large fight happened in any layout');
  const list = found.map(fight => `${fight.layout} at ${fight.start.toFixed(0)} s: ${(Math.max(...fight.shares) * 100).toFixed(0)}%${fight.pursuit ? ' (pursuit)' : ''}${fight.siege ? ' (siege)' : ''}${fight.safe ? ' (in the merchant\'s circle)' : ''}`).join(', ');
  const standing = found.filter(fight => !fight.pursuit && !fight.siege && !fight.safe);
  assert.ok(standing.length >= STANDING_FIGHTS, `only ${standing.length} standing fights were scored (${list})`);
  for (const fight of standing) {
    // Measured (peak of the smaller side's share in 10 s, default Map without bridges): 100, 100, 100, 57, 100, 100 percent; the 57 is soldiers walking past a nearby footman to reach ranged priority targets or archers that step back. Real fights are messier than 20 against 20 (reinforcements
    // arrive from 20 m, ranged soldiers kite), so the floor here is half, not the 70% of the controlled cases above.
    const best = Math.max(...fight.shares);
    assert.ok(best >= 0.5, `layout ${fight.layout}, fight at ${fight.start.toFixed(0)} s (${fight.soldiers} soldiers): best share in 10 s was ${(best * 100).toFixed(0)}% (${list})`);
  }
  for (const fight of found.filter(fight => !fight.siege)) assert.ok(fight.worstIdle <= 5, `layout ${fight.layout}, fight at ${fight.start.toFixed(0)} s${fight.pursuit ? ' (pursuit)' : ''}: a soldier idled ${fight.worstIdle.toFixed(1)} s`);
});
