import test from 'node:test';
import assert from 'node:assert/strict';
import { commandRegiment, distance, step, type Point } from '../src/game/core/index';
import { dealWalks } from '../src/game/combat/index';
import { engagementWorld, inReach } from './fixtures/engagement-scenario';

/** A small repeatable number source; the rules themselves use none. */
function numbers(seed: number) { let s = seed >>> 0; return () => { s = Math.imul(s ^ s >>> 15, 0x2c1b3c6d) + 0x9e3779b9 >>> 0; return (s ^ s >>> 13) / 2 ** 32 % 1; }; }

test('a deal in a crowd always ends: every walk leads from its man to the place he was given, and no place is given twice', () => {
  let dealt = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const next = numbers(seed), spot = (x: number, z: number, wide: number, deep: number): Point => ({ x: x + (next() - 0.5) * wide, z: z + (next() - 0.5) * deep });
    const men = Array.from({ length: 24 }, (_, id) => ({ ...spot(0, -5, 14, 8), id }));
    const foes = Array.from({ length: 16 }, (_, i) => ({ ...spot(0, 3, 14, 8), id: 100 + i }));
    const seats = foes.flatMap(foe => Array.from({ length: 6 }, (_, i) => ({ point: { x: foe.x + Math.sin(i * Math.PI / 3) * 1.3, z: foe.z + Math.cos(i * Math.PI / 3) * 1.3 }, enemy: foe.id, bias: seed % 3 && foe.id % 5 === 0 ? 6 : 0 })));
    const bodies = [...men, ...foes].map(body => ({ ...body, keep: 0.8 }));
    const walks = dealWalks(men, seats, bodies, 0.9, () => true, () => {}, () => true);
    dealt += walks.length;
    assert.equal(new Set(walks.map(walk => walk.walker)).size, walks.length, `seed ${seed}: a man was dealt twice`);
    for (const [i, a] of walks.entries()) {
      assert.ok(distance(a.points[0] ?? seats[a.seat].point, men[a.walker]) < 3, `seed ${seed}: a walk does not start at its man`);
      for (const b of walks.slice(i + 1)) assert.ok(distance(seats[a.seat].point, seats[b.seat].point) >= 0.9, `seed ${seed}: two men share a place`);
    }
  }
  assert.ok(dealt > 1000, `only ${dealt} walks were dealt`);
});

test('a column of 32 ordered out of a fight and caught again fights on (its deal of places once never ended)', () => {
  const { world, sides } = engagementWorld('deep', 'footman', 32, 40), living = () => sides[0].filter(u => u.hp > 0);
  for (let i = 0; i < 1200 && !living().some(u => inReach(world, u)); i++) step(world, 0.05);
  for (let i = 0; i < 80; i++) step(world, 0.05);
  const z = living().reduce((sum, u) => sum + u.z, 0) / living().length;
  commandRegiment(world, 0, 0, 'move', { x: -40, z: z - 40 });
  for (let i = 0; i < 480; i++) step(world, 0.05);
  assert.ok(living().length > 0);
});

test('a warmed-up fight of 2 x 36 has no step of 25 ms, the deal of places at first contact included', t => {
  const play = () => {
    const { world } = engagementWorld('broad', 'footman', 36, 50), times: number[] = [];
    for (let i = 0; i < 400; i++) { const from = performance.now(); step(world, 0.05); times.push(performance.now() - from); }
    return times;
  };
  for (let i = 0; i < 2; i++) play();
  // The runs are identical, so the least time of a step is its own cost; what is over it is the machine's.
  const runs = Array.from({ length: 4 }, play), worst = Math.max(...runs[0].map((_, i) => Math.min(...runs.map(run => run[i]))));
  t.diagnostic(`worst step ${worst.toFixed(1)} ms`);
  assert.ok(worst < 25, `worst step ${worst.toFixed(1)} ms`);
});
