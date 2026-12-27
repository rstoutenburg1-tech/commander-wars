import assert from 'node:assert/strict';
import test from 'node:test';
import { cast } from '../src/game/abilities';
import { createWorld, defaultSettings, spawn, step, type Unit, type World } from '../src/game/core';
import { refreshStats } from '../src/game/units';
import { SnapshotDecoder, SnapshotEncoder } from '../src/network/delta';
import { lit } from './fixtures/lit';

// The owner's rule for a new hero in Kingdom (#244, ADR 0016): with no gear, training or abilities he beats three footmen and falls to five, and his Sweeping Strike does fixed damage. Classic keeps the hero it had.

type Mode = 'classic' | 'kingdom';
const heroOf = (w: World, team = 0) => w.units.find(u => u.team === team && u.kind === 'hero')!;
/** The hero of seat 0 alone on open ground, with only the Keeps and Gates of the match besides him. */
function field(mode: Mode): { w: World; hero: Unit } {
  const w = lit(createWorld({ ...defaultSettings(), mode })), hero = heroOf(w);
  w.aiEnabled = false;
  for (const p of w.players) p.controller = 'human';
  w.units = w.units.filter(u => u === hero || u.kind === 'base' || u.kind === 'gate');
  Object.assign(hero, { x: 0, z: 30, goal: { x: 0, z: 30 }, order: 'hold' });
  return { w, hero };
}
/** Numbers in [0, 1) from a seed. */
function numbers(seed: number) {
  let s = seed;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** `count` fresh footmen set on the hero from 8 to 14 m away, from one side or all round; who is left. */
function heroFights(count: number, seed: number): 'hero' | 'men' | 'both' {
  const { w, hero } = field('kingdom'), next = numbers(seed * 7919 + count);
  const side = next() * 2 * Math.PI, spread = next() < 0.5 ? 0.5 : 3.1;
  const men = Array.from({ length: count }, () => {
    const angle = side + (next() * 2 - 1) * spread, out = 8 + next() * 6;
    const man = spawn(w, 1, 'footman', { x: Math.cos(angle) * out, z: 30 + Math.sin(angle) * out }, 0);
    return Object.assign(man, { attackTimer: next(), order: 'attack', target: hero.id, tactical: true, goal: { x: hero.x, z: hero.z } });
  });
  // Now and then the last footman stops a hand's breadth out of reach and both stand for good: neither has won.
  while (hero.hp > 0 && men.some(u => u.hp > 0) && w.time < 90) step(w, 0.05);
  return hero.hp <= 0 ? 'men' : men.some(u => u.hp > 0) ? 'both' : 'hero';
}

test('Kingdom: a new hero beats three footmen, and five beat him in most fights', t => {
  const SEEDS = 12, count = (men: number, who: 'hero' | 'men') => Array.from({ length: SEEDS }, (_, seed) => heroFights(men, seed)).filter(left => left === who).length;
  const three = count(3, 'hero'), four = count(4, 'hero'), five = count(5, 'men');
  t.diagnostic(`he won ${three} of ${SEEDS} against three, ${four} against four, and fell in ${five} to five`);
  assert.equal(three, SEEDS);
  assert.ok(five >= SEEDS * 2 / 3, `he fell in ${five} of ${SEEDS} to five`);
});

test('a new hero has 135 damage and 1800 health in Classic, 100 and 240 in Kingdom, and a level adds a fortieth of that', () => {
  for (const [mode, damage, health] of [['classic', 135, 1800], ['kingdom', 100, 240]] as const) {
    const { w, hero } = field(mode);
    assert.deepEqual([hero.meleeDamage, hero.maxHp, hero.hp], [damage, health, health], mode);
    w.players[0].level = 5; refreshStats(w, 0);
    near(hero.meleeDamage, damage * 1.1); near(hero.maxHp, health * 1.1);
  }
});

/** One Sweeping Strike at this rank against footmen this far from the hero's middle, all round him: what each lost. */
function sweep(rank: number, away: readonly number[], grow?: (w: World) => void) {
  const { w, hero } = field('kingdom'), p = w.players[0];
  p.skills.cleave = rank; p.mana = 1000;
  grow?.(w);
  const men = away.map((d, i) => spawn(w, 1, 'footman', { x: d * Math.cos(i * 2 * Math.PI / away.length), z: 30 + d * Math.sin(i * 2 * Math.PI / away.length) }, 0));
  // Facing him: what a Regiment takes more from behind is another rule.
  men.forEach(u => { u.facing = Math.atan2(hero.x - u.x, hero.z - u.z); });
  assert.equal(cast(w, 0, 'cleave'), true);
  return { w, hero, men, lost: men.map(u => u.maxHp - u.hp) };
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a}, wanted ${b}`);

test('Kingdom: Sweeping Strike does a fixed number a rank, 80 to 120, the same for a fully grown hero', () => {
  for (const [i, damage] of [80, 90, 100, 110, 120].entries()) {
    for (const lost of sweep(i + 1, [2, 2, 2]).lost) near(lost, damage);
    const grown = sweep(i + 1, [2, 2, 2], w => {
      Object.assign(w.players[0], { level: 30, tier: 3, equipment: { melee: 'kingsblade' }, items: { kingsblade: true }, training: { warfare: 5, vitality: 5, command: 0 } });
      w.players[0].skills.martial = 5;
      refreshStats(w, 0);
      assert.ok(heroOf(w).meleeDamage > 300, `${heroOf(w).meleeDamage}`);
    });
    for (const lost of grown.lost) near(lost, damage);
  }
});

test('Kingdom: Sweeping Strike hits all round him as far as his blows reach, and one kills no fresh footman', () => {
  const { footman } = createWorld().balance.stats;
  const reach = 2.5 + footman.radius, { men, lost } = sweep(1, Array.from({ length: 10 }, (_, i) => i % 2 ? reach + 0.1 : reach - 0.1));
  lost.forEach((hurt, i) => near(hurt, i % 2 ? 0 : 80));
  assert.ok(men.every(u => u.hp > 0));
});

test('Kingdom: the moment and reach of the strike go over the wire as its effect', () => {
  const { w, hero } = sweep(1, [2]), encoder = new SnapshotEncoder();
  encoder.next(w);
  const seen = new SnapshotDecoder().full(JSON.parse(encoder.full(w)), encoder.seq).effects.filter(e => e.kind === 'cleave');
  assert.deepEqual(seen.map(e => [e.source, e.x, e.z, e.radius, e.life, e.duration]), [[hero.id, hero.x, hero.z, 2.5, 0.9, 0.9]]);
  assert.equal(w.balance.tuning.combat.meleeReach, 2.5);
});

test('Classic keeps its Sweeping Strike: everyone within 6 m, for 1.6 and 0.4 a rank times his own blow', () => {
  const { w, hero } = field('classic');
  w.players[0].skills.cleave = 2; w.players[0].mana = 1000;
  const [close, far] = [5.9, 6.1].map(d => { const u = spawn(w, 1, 'hero', { x: d, z: 30 }); return u; });
  Object.assign(close, { hp: 1000, maxHp: 1000 });
  assert.equal(cast(w, 0, 'cleave'), true);
  near(1000 - close.hp, hero.meleeDamage * 2.4);
  assert.equal(far.hp, far.maxHp);
  assert.equal(w.effects.find(e => e.kind === 'cleave')!.radius, 6);
});
